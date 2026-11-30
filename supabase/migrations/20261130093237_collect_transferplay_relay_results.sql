-- Verified provider bindings are configuration, never copied from a club name.
-- All results are collected by the server worker from the public organizer page.
create table private.club_transferplay_sources (
  club_id uuid primary key references public.clubs(id) on delete cascade,
  ea_club_id text not null check (ea_club_id ~ '^[1-9][0-9]{0,19}$'),
  platform text not null check (platform in ('common-gen5','common-gen4')),
  source_club_id uuid not null,
  profile_slug text not null check (profile_slug ~ '^[a-z0-9-]{1,90}$'),
  edition smallint not null check (edition between 24 and 99),
  sync_from date not null,
  sync_through date not null check (sync_through >= sync_from),
  next_sync_at timestamptz not null default now(),
  lease_id uuid,
  last_success_at timestamptz,
  last_error text,
  unique(source_club_id,edition)
);
alter table private.club_transferplay_sources enable row level security;
revoke all on private.club_transferplay_sources from public,anon,authenticated,service_role;
create index club_transferplay_sync_due on private.club_transferplay_sources(next_sync_at);
create table private.club_transferplay_event_checks (
  club_id uuid not null references private.club_transferplay_sources(club_id) on delete cascade,
  source_url text not null,
  retry_at timestamptz not null,
  primary key(club_id,source_url)
);
alter table private.club_transferplay_event_checks enable row level security;
revoke all on private.club_transferplay_event_checks from public,anon,authenticated,service_role;

-- The captain confirmed this FC27 profile. Derive the club and EA identity
-- from the pre-existing independently verified schedule, not from a name.
insert into private.club_transferplay_sources(club_id,ea_club_id,platform,source_club_id,profile_slug,edition,sync_from,sync_through)
select s.club_id,s.ea_club_id,s.platform,s.source_club_id,'wabi-sabi-1',27,date '2026-10-01',date '2027-08-31'
from private.club_relay_schedules s
join public.club_ea_links l on (l.club_id,l.ea_club_id,l.platform)=(s.club_id,s.ea_club_id,s.platform)
where s.source_url='https://transferplay.app/en/organizations/daemon-legends-1/leagues/relampagos-daemon/relampago-2-2911'
 and s.source_club_id='43a3ce33-b360-4eb6-8dd5-38eaaa0625f5' and s.ea_club_id='16306'
 and s.platform='common-gen5' and s.event_day=date '2026-11-29'
on conflict(club_id) do nothing;

create function public.claim_transferplay_relay_sync()
returns jsonb language sql security definer set search_path='' as $$
  with candidate as (
    select s.club_id,c.timezone from private.club_transferplay_sources s
    join public.club_ea_links l on (l.club_id,l.ea_club_id,l.platform)=(s.club_id,s.ea_club_id,s.platform)
    join public.clubs c on c.id=s.club_id
    where s.next_sync_at<=now() and (now() at time zone c.timezone)::date between s.sync_from and s.sync_through
    order by s.next_sync_at,s.club_id limit 1 for update of s skip locked
  ), leased as (
    update private.club_transferplay_sources s set lease_id=gen_random_uuid(),next_sync_at=now()+interval '10 minutes'
    from candidate c where s.club_id=c.club_id returning s.*,c.timezone
  )
  select to_jsonb(l) || jsonb_build_object(
    'scheduled',coalesce((select jsonb_agg(s.source_url order by s.event_day desc) from (
       select x.source_url,x.event_day from private.club_relay_schedules x
       where (x.club_id,x.ea_club_id,x.platform,x.source_club_id)=(l.club_id,l.ea_club_id,l.platform,l.source_club_id)
         and x.event_day between l.sync_from and l.sync_through and x.event_day<=(now() at time zone l.timezone)::date
       order by x.event_day desc limit 4
    ) s),'[]'::jsonb),
    'known',coalesce((select jsonb_agg(s.source_url) from (
       select x.source_url from private.club_tournament_entries x where (x.club_id,x.ea_club_id,x.platform,x.edition)=(l.club_id,l.ea_club_id,l.platform,l.edition)
       union
       select c.source_url from private.club_transferplay_event_checks c where c.club_id=l.club_id and c.retry_at>now()
    ) s),'[]'::jsonb)
  ) from leased l
$$;

create function public.record_transferplay_relay_sync(p_club_id uuid,p_lease_id uuid,p_events jsonb,p_status text default 'ok',p_checks jsonb default '[]',p_more boolean default false)
returns integer language plpgsql security definer set search_path='' as $$
declare
  checked jsonb;
  src private.club_transferplay_sources; ev jsonb; fixture jsonb; eid uuid;
  season_url text; local_day date; zone text; seq integer; saved integer:=0;
begin
  select c.timezone into zone from public.clubs c where c.id=p_club_id for update;
  select s.* into src from private.club_transferplay_sources s
  join public.club_ea_links l on (l.club_id,l.ea_club_id,l.platform)=(s.club_id,s.ea_club_id,s.platform)
  where s.club_id=p_club_id and s.lease_id=p_lease_id and s.next_sync_at>now() for update of s;
  if not found then return 0; end if;
  if p_status is null or p_status not in ('ok','source_error','rate_limited') or jsonb_typeof(p_events) is distinct from 'array'
     or jsonb_array_length(p_events)>4 or jsonb_typeof(p_checks) is distinct from 'array' or jsonb_array_length(p_checks)>4 then raise exception 'Invalid relay batch'; end if;
  for ev in select value from jsonb_array_elements(p_events) loop
    season_url:=ev->>'sourceUrl'; local_day:=(ev->>'day')::date;
    if local_day is null or local_day not between src.sync_from and src.sync_through
       or local_day>(now() at time zone zone)::date or season_url is null
       or season_url !~ '^https://transferplay[.]app/en/organizations/[a-z0-9-]{1,90}/leagues/[a-z0-9-]{1,90}/[a-z0-9-]{1,90}$'
       or jsonb_typeof(ev->'matches') is distinct from 'array' or jsonb_array_length(ev->'matches') not between 1 and 35
       then raise exception 'Invalid relay event'; end if;
    -- Fail closed if the organizer response omits a fixture already confirmed
    -- for this event, or contradicts the date of a known schedule.
    if exists(select 1 from private.club_relay_schedules s where s.club_id=p_club_id and s.source_url=season_url
      and (s.event_day<>local_day or (s.ea_club_id,s.platform,s.source_club_id)<>(src.ea_club_id,src.platform,src.source_club_id)))
      or exists(select 1 from private.club_relay_fixtures f where f.club_id=p_club_id and f.source_url=season_url
      and not exists(select 1 from jsonb_array_elements(ev->'matches') m where m->>'id'=f.fixture_id::text))
      then raise exception 'Relay results do not cover confirmed fixtures'; end if;
    eid:=null;
    insert into private.club_tournament_entries(club_id,ea_club_id,platform,edition,organizer,tournament,played_on,placement,source_url)
      values(p_club_id,src.ea_club_id,src.platform,src.edition,ev->>'organizer',ev->>'name',local_day,null,season_url)
      on conflict(club_id,source_url) do nothing returning id into eid;
    -- Reviewed historic rows are never overwritten by automatic ingestion.
    if eid is null then continue; end if;
    seq:=0;
    for fixture in select value from jsonb_array_elements(ev->'matches') loop
      seq:=seq+1;
      if (fixture->>'at')::timestamptz > clock_timestamp()
        or ((fixture->>'at')::timestamptz at time zone zone)::date not between local_day and local_day+1
        then raise exception 'Unexpected relay kickoff'; end if;
      insert into private.club_tournament_results(club_id,entry_id,ea_club_id,platform,match_key,opponent,sequence,goals_for,goals_against,source_url)
        values(p_club_id,eid,src.ea_club_id,src.platform,(fixture->>'id')::uuid::text,fixture->>'opponent',seq,
          (fixture->>'goalsFor')::smallint,(fixture->>'goalsAgainst')::smallint,'https://transferplay.app/en/matches/'||(fixture->>'id')::uuid::text);
    end loop;
    update private.club_relay_schedules set semifinal_at=null, final_at=null
    where club_id=p_club_id and source_url=season_url;
    saved:=saved+seq;
  end loop;
  for checked in select value from jsonb_array_elements(p_checks) loop
    if checked->>'url' is not null and checked->>'url' ~ '^https://transferplay[.]app/en/organizations/[a-z0-9-]{1,90}/leagues/[a-z0-9-]{1,90}/[a-z0-9-]{1,90}$'
      and checked->>'state' in ('pending','ignored','retry') then
      insert into private.club_transferplay_event_checks(club_id,source_url,retry_at)
      values(p_club_id,checked->>'url',case checked->>'state' when 'ignored' then 'infinity'::timestamptz
        when 'pending' then now()+interval '30 minutes' else now()+interval '12 hours' end)
      on conflict(club_id,source_url) do update set retry_at=excluded.retry_at;
    end if;
  end loop;
  if p_status='rate_limited' then
    update private.club_transferplay_sources set next_sync_at=greatest(next_sync_at,now()+interval '1 hour')
      where club_id<>p_club_id and lease_id is null;
  end if;
  update private.club_transferplay_sources
    set lease_id=null,last_error=nullif(p_status,'ok'),last_success_at=case when p_status='ok' then now() else last_success_at end,
      next_sync_at=now()+case when p_status='rate_limited' then interval '1 hour' when p_more then interval '1 minute' when p_status='source_error' then interval '30 minutes' else interval '15 minutes' end
    where club_id=p_club_id;
  return saved;
end;
$$;
revoke all on function public.claim_transferplay_relay_sync(),public.record_transferplay_relay_sync(uuid,uuid,jsonb,text,jsonb,boolean) from public,anon,authenticated;
grant execute on function public.claim_transferplay_relay_sync(),public.record_transferplay_relay_sync(uuid,uuid,jsonb,text,jsonb,boolean) to service_role;
