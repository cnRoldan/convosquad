begin;
-- EMPTY by default: explicitly enable the club in a separate reviewed action.
create table private.twitch_discovery_rollout (
 club_id uuid primary key references public.clubs(id) on delete cascade,
 enabled_from timestamptz not null default clock_timestamp()
);
create table private.twitch_discovery_jobs (
 call_id uuid not null references public.call_ups(id) on delete cascade,
 club_id uuid not null references public.clubs(id) on delete cascade,
 twitch_user_id text not null check(twitch_user_id ~ '^[0-9]{1,30}$'),
 player_id uuid not null,
 user_id uuid not null references public.profiles(id) on delete cascade,
 linked_at timestamptz not null,
 lineup_revision integer not null,
 scan_start timestamptz not null,
 scan_end timestamptz not null,
 token uuid not null unique default gen_random_uuid(),
 attempts integer not null default 1 check(attempts between 1 and 3),
 claimed_at timestamptz not null default clock_timestamp(),
 next_attempt_at timestamptz not null default clock_timestamp(),
 state text not null default 'claimed' check(state in ('claimed','retry','found','empty','partial','exhausted','cancelled')),
 last_result text check(last_result in ('found','empty','partial','error')),
 primary key(call_id,twitch_user_id)
);
-- One archive metadata row per club/VOD, independent of how many convocatoria
-- windows overlap it. Associations are candidates only, not verified match IDs.
create table private.twitch_archive_candidates (
 club_id uuid not null references public.clubs(id) on delete cascade,
 video_id text not null check(video_id ~ '^[0-9]{1,30}$'),
 twitch_user_id text not null check(twitch_user_id ~ '^[0-9]{1,30}$'),
 stream_id text not null check(stream_id ~ '^[0-9]{1,30}$'),
 title text not null check(char_length(title)<=512),
 created_at timestamptz not null,
 estimated_end_at timestamptz not null check(estimated_end_at>created_at and estimated_end_at-created_at<=interval '14 days'),
 football_title_hint boolean not null,
 status text not null default 'needs_club_and_match_verification' check(status='needs_club_and_match_verification'),
 discovered_at timestamptz not null default clock_timestamp(),
 primary key(club_id,video_id)
);
create table private.twitch_archive_call_candidates (
 call_id uuid not null references public.call_ups(id) on delete cascade,
 club_id uuid not null,
 video_id text not null,
 primary key(call_id,video_id),
 foreign key(club_id,video_id) references private.twitch_archive_candidates(club_id,video_id) on delete cascade
);
alter table private.twitch_discovery_rollout enable row level security;
alter table private.twitch_discovery_jobs enable row level security;
alter table private.twitch_archive_candidates enable row level security;
alter table private.twitch_archive_call_candidates enable row level security;
revoke all on private.twitch_discovery_rollout,private.twitch_discovery_jobs,
 private.twitch_archive_candidates,private.twitch_archive_call_candidates from public,anon,authenticated,service_role;

create function private.twitch_discovery_eligible(p_call uuid,p_club uuid,p_channel text,p_player uuid,p_user uuid,
 p_linked timestamptz,p_revision integer,p_start timestamptz,p_end timestamptz)
returns boolean language sql stable set search_path='' as $$
 select exists(
  select 1 from public.call_ups c
  join private.twitch_discovery_rollout rollout on rollout.club_id=c.club_id
  join public.call_up_lineups l on l.call_up_id=c.id and l.club_id=c.club_id
  join private.twitch_channel_links t on t.club_id=c.club_id
  where c.id=p_call and c.club_id=p_club and c.status in ('open','closed')
   and c.starts_at>=rollout.enabled_from and c.ends_at+interval '2 hours'<=now()
   and c.ends_at>=now()-interval '36 hours'
   and c.starts_at=p_start and c.ends_at+interval '2 hours'=p_end and p_end-p_start<=interval '2 days'
   and l.published_at<=c.ends_at and l.revision=p_revision
   and t.twitch_user_id=p_channel and t.player_id=p_player and t.user_id=p_user
   and t.linked_at=p_linked and t.linked_at<=c.starts_at
   and private.twitch_active_captain_player(c.club_id,t.user_id)=t.player_id
   and exists(select 1 from jsonb_array_elements(case when jsonb_typeof(l.published->'slots')='array'
    then l.published->'slots' else '[]'::jsonb end) s where s->>'playerId'=t.player_id::text)
 );
$$;
revoke all on function private.twitch_discovery_eligible(uuid,uuid,text,uuid,uuid,timestamptz,integer,timestamptz,timestamptz)
 from public,anon,authenticated,service_role;

create function public.claim_twitch_archive_discovery(p_club uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare row_data record; booked private.twitch_discovery_jobs;
begin
 if not exists(select 1 from private.twitch_discovery_rollout where club_id=p_club and enabled_from<=now()) then return null; end if;
 if not pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtextextended('twitch_archive_discovery:'||p_club::text,0)) then return null; end if;
 update private.twitch_discovery_jobs j set state='exhausted'
 where j.club_id=p_club and j.state='claimed' and j.claimed_at<=now()-interval '15 minutes' and j.attempts>=3;
 -- One in-flight request per club and no repeated scan until its retry delay.
 if exists(select 1 from private.twitch_discovery_jobs j where j.club_id=p_club and j.state='claimed'
  and j.claimed_at>now()-interval '15 minutes') then return null; end if;
 for row_data in
  select c.id,c.club_id,c.starts_at,c.ends_at,t.twitch_user_id,t.player_id,t.user_id,t.linked_at,l.revision
  from public.call_ups c join public.call_up_lineups l on l.call_up_id=c.id and l.club_id=c.club_id
  join private.twitch_channel_links t on t.club_id=c.club_id
  left join private.twitch_discovery_jobs j on j.call_id=c.id and j.twitch_user_id=t.twitch_user_id
  where c.club_id=p_club and private.twitch_discovery_eligible(c.id,c.club_id,t.twitch_user_id,t.player_id,t.user_id,
   t.linked_at,l.revision,c.starts_at,c.ends_at+interval '2 hours')
  and (j.token is null or (j.attempts<3 and ((j.state='retry' and j.next_attempt_at<=now())
     or (j.state='claimed' and j.claimed_at<=now()-interval '15 minutes'))))
  order by c.ends_at,c.id,t.twitch_user_id limit 10
 loop
  insert into private.twitch_discovery_jobs as j(call_id,club_id,twitch_user_id,player_id,user_id,linked_at,lineup_revision,scan_start,scan_end)
  values(row_data.id,row_data.club_id,row_data.twitch_user_id,row_data.player_id,row_data.user_id,row_data.linked_at,
   row_data.revision,row_data.starts_at,row_data.ends_at+interval '2 hours')
  on conflict(call_id,twitch_user_id) do update set token=gen_random_uuid(),attempts=j.attempts+1,
   claimed_at=clock_timestamp(),next_attempt_at=clock_timestamp(),state='claimed',
   player_id=excluded.player_id,user_id=excluded.user_id,linked_at=excluded.linked_at,lineup_revision=excluded.lineup_revision,
   scan_start=excluded.scan_start,scan_end=excluded.scan_end
  where j.attempts<3 and ((j.state='retry' and j.next_attempt_at<=now()) or
   (j.state='claimed' and j.claimed_at<=now()-interval '15 minutes'))
  returning * into booked;
  if found then
   return jsonb_build_object('token',booked.token,'channelId',booked.twitch_user_id,
    'start',booked.scan_start,'end',booked.scan_end,'attempts',booked.attempts);
  end if;
 end loop;
 return null;
end;
$$;

create function public.finish_twitch_archive_discovery(p_token uuid,p_outcome text,p_candidates jsonb)
returns boolean language plpgsql security definer set search_path='' as $$
declare j private.twitch_discovery_jobs; row_data jsonb; vid text; sid text; title_text text; started timestamptz; ended timestamptz; title_hint boolean;
begin
 if p_outcome not in ('found','empty','partial','error') or p_outcome is null or
  jsonb_typeof(p_candidates) is distinct from 'array' or jsonb_array_length(p_candidates)>100
  or octet_length(p_candidates::text)>100000
  or (p_outcome='found' and p_candidates='[]') or (p_outcome in ('empty','error') and p_candidates<>'[]')
 then return false; end if;
 select * into j from private.twitch_discovery_jobs where token=p_token and state='claimed'
  and claimed_at>now()-interval '15 minutes' for update;
 if not found then return false; end if;
 -- Serialize with unlink, identity replacement, captain/roster changes,
 -- rollout removal and changes to the official XI before accepting metadata.
 perform 1 from private.twitch_discovery_rollout r
  join private.twitch_channel_links t on t.club_id=r.club_id
  join public.players p on p.club_id=t.club_id and p.id=t.player_id
  join public.club_members m on m.club_id=p.club_id and m.user_id=p.user_id
  join public.call_ups c on c.club_id=r.club_id and c.id=j.call_id
  join public.call_up_lineups l on l.club_id=c.club_id and l.call_up_id=c.id
  where r.club_id=j.club_id and t.twitch_user_id=j.twitch_user_id
  for share of r,t,p,m,c,l;
 if not found or not private.twitch_discovery_eligible(j.call_id,j.club_id,j.twitch_user_id,j.player_id,j.user_id,j.linked_at,
  j.lineup_revision,j.scan_start,j.scan_end) then
  update private.twitch_discovery_jobs set state='cancelled' where token=p_token;
  return false;
 end if;
 for row_data in select value from jsonb_array_elements(p_candidates) loop
  if jsonb_typeof(row_data)<>'object'
   or (row_data - 'id' - 'stream_id' - 'title' - 'created_at' - 'estimated_end_at' - 'football_title_hint') <> '{}'::jsonb
   or jsonb_typeof(row_data->'id') is distinct from 'string' or jsonb_typeof(row_data->'stream_id') is distinct from 'string'
   or jsonb_typeof(row_data->'title') is distinct from 'string'
   or jsonb_typeof(row_data->'created_at') is distinct from 'string' or jsonb_typeof(row_data->'estimated_end_at') is distinct from 'string'
   or jsonb_typeof(row_data->'football_title_hint') is distinct from 'boolean'
  then raise exception 'Invalid Twitch metadata' using errcode='22023'; end if;
  vid:=row_data->>'id'; sid:=row_data->>'stream_id'; title_text:=row_data->>'title';
  started:=(row_data->>'created_at')::timestamptz; ended:=(row_data->>'estimated_end_at')::timestamptz;
  title_hint:=(row_data->>'football_title_hint')::boolean;
  if vid !~ '^[0-9]{1,30}$' or sid !~ '^[0-9]{1,30}$' or char_length(title_text)>512
   or started>=j.scan_end or ended<=j.scan_start or ended<=started or ended-started>interval '14 days'
  then raise exception 'Twitch metadata outside scan' using errcode='22023'; end if;
  insert into private.twitch_archive_candidates(club_id,video_id,twitch_user_id,stream_id,title,created_at,estimated_end_at,football_title_hint)
   values(j.club_id,vid,j.twitch_user_id,sid,title_text,started,ended,title_hint)
   on conflict(club_id,video_id) do nothing;
  if not exists(select 1 from private.twitch_archive_candidates a where a.club_id=j.club_id and a.video_id=vid
   and a.twitch_user_id=j.twitch_user_id and a.stream_id=sid)
  then raise exception 'Conflicting Twitch archive identity' using errcode='22023'; end if;
  insert into private.twitch_archive_call_candidates(call_id,club_id,video_id) values(j.call_id,j.club_id,vid)
   on conflict(call_id,video_id) do nothing;
 end loop;
 update private.twitch_discovery_jobs set last_result=p_outcome,
  state=case when p_outcome='found' then 'found' when j.attempts<3 then 'retry'
   when p_outcome='empty' then 'empty' when p_outcome='partial' then 'partial' else 'exhausted' end,
  next_attempt_at=clock_timestamp()+case when p_outcome='error' then interval '2 hours' else interval '1 hour' end
 where token=p_token;
 return true;
end;
$$;

revoke all on function public.claim_twitch_archive_discovery(uuid),public.finish_twitch_archive_discovery(uuid,text,jsonb)
 from public,anon,authenticated,service_role;
grant execute on function public.claim_twitch_archive_discovery(uuid),public.finish_twitch_archive_discovery(uuid,text,jsonb)
 to service_role;
notify pgrst,'reload schema';
commit;
