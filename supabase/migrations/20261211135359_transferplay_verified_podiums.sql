begin;

-- Keep scheduled rechecks bounded and preserve reviewed results.
alter table private.club_tournament_entries add column podium_checked_at timestamptz;

create or replace function public.claim_transferplay_relay_sync()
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
    'podium',coalesce((select jsonb_agg(p.source_url) from (
       select e.source_url from private.club_tournament_entries e
       where (e.club_id,e.ea_club_id,e.platform,e.edition)=(l.club_id,l.ea_club_id,l.platform,l.edition)
         and e.placement is null and e.podium_checked_at is null
         and e.played_on between l.sync_from and l.sync_through
         and not exists(select 1 from private.club_transferplay_event_checks t
           where t.club_id=l.club_id and t.source_url=e.source_url and t.retry_at>now())
       order by e.played_on desc,e.source_url limit 1
    ) p),'[]'::jsonb),
    'known',coalesce((select jsonb_agg(s.source_url) from (
       select x.source_url from private.club_tournament_entries x where (x.club_id,x.ea_club_id,x.platform,x.edition)=(l.club_id,l.ea_club_id,l.platform,l.edition)
       union
       select c.source_url from private.club_transferplay_event_checks c where c.club_id=l.club_id and c.retry_at>now()
    ) s),'[]'::jsonb)
  ) from leased l
$$;

create or replace function public.record_transferplay_relay_sync(p_club_id uuid,p_lease_id uuid,p_events jsonb,p_status text default 'ok',p_checks jsonb default '[]',p_more boolean default false)
returns integer language plpgsql security definer set search_path='' as $$
declare
  checked jsonb;
  src private.club_transferplay_sources; ev jsonb; fixture jsonb; eid uuid;
  season_url text; local_day date; zone text; seq integer; saved integer:=0; rank smallint; podium_confirmed boolean;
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
    podium_confirmed:=jsonb_exists(ev,'placement') and (ev->'placement'='null'::jsonb
      or (jsonb_typeof(ev->'placement')='number' and ev->>'placement' in ('1','2','3')));
    rank:=case when podium_confirmed then (ev->>'placement')::smallint end;
    eid:=null;
    insert into private.club_tournament_entries(club_id,ea_club_id,platform,edition,organizer,tournament,played_on,placement,source_url,podium_checked_at)
      values(p_club_id,src.ea_club_id,src.platform,src.edition,ev->>'organizer',ev->>'name',local_day,rank,season_url,case when podium_confirmed then now() end)
      on conflict(club_id,source_url) do nothing returning id into eid;
    -- Only fill a previously unknown place on the exact historical match set.
    -- If the organizer evidence disagrees, do not change scores or old medals.
    if eid is null then
      if podium_confirmed then
        update private.club_tournament_entries e set placement=rank,podium_checked_at=now()
          where e.club_id=p_club_id and e.source_url=season_url and e.placement is null and e.podium_checked_at is null
            and (e.ea_club_id,e.platform,e.edition,e.played_on)=(src.ea_club_id,src.platform,src.edition,local_day)
            and (select count(*) from private.club_tournament_results r where r.entry_id=e.id)=jsonb_array_length(ev->'matches')
            and not exists(select 1 from private.club_tournament_results r where r.entry_id=e.id and not exists(
              select 1 from jsonb_array_elements(ev->'matches') f where f->>'id'=r.match_key
                and f->>'goalsFor'=r.goals_for::text and f->>'goalsAgainst'=r.goals_against::text));
        if not found then
          insert into private.club_transferplay_event_checks(club_id,source_url,retry_at) values(p_club_id,season_url,now()+interval '12 hours')
            on conflict(club_id,source_url) do update set retry_at=excluded.retry_at;
        end if;
      end if;
      continue;
    end if;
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
commit;
