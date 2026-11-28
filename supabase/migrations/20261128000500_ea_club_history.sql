begin;
create table private.ea_history_periods (
 id uuid primary key default gen_random_uuid(),club_id uuid not null references public.clubs(id) on delete cascade,
 ea_club_id text not null,ea_name text not null,platform text not null,began_at timestamptz not null,ended_at timestamptz,
 next_sync_at timestamptz not null default now(),lease_id uuid,lease_until timestamptz,last_attempt_at timestamptz,last_success_at timestamptz,
 error_count integer not null default 0,coverage_warning boolean not null default false,last_errors jsonb not null default '[]'
);
create unique index ea_history_one_active on private.ea_history_periods(club_id) where ended_at is null;
create index ea_history_due on private.ea_history_periods(next_sync_at) where ended_at is null;
create table private.ea_history_matches (
 id uuid primary key default gen_random_uuid(),club_id uuid not null references public.clubs(id) on delete cascade,
 period_id uuid not null references private.ea_history_periods(id) on delete cascade,ea_club_id text not null,platform text not null,
 match_id text not null,match_type text not null check(match_type in ('leagueMatch','friendlyMatch','playoffMatch')),
 played_at timestamptz not null,payload jsonb not null,first_seen_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 unique(club_id,platform,ea_club_id,match_id)
);
create index ea_history_club_date on private.ea_history_matches(club_id,ea_club_id,played_at desc);
create table private.ea_history_snapshots (
 id uuid primary key default gen_random_uuid(),period_id uuid not null references private.ea_history_periods(id) on delete cascade,
 endpoint text not null,payload jsonb not null,captured_at timestamptz not null default now()
);
create index ea_snapshot_latest on private.ea_history_snapshots(period_id,endpoint,captured_at desc);
revoke all on private.ea_history_periods,private.ea_history_matches,private.ea_history_snapshots from public,anon,authenticated,service_role;

create function private.track_ea_history_link() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='UPDATE' and new.ea_club_id=old.ea_club_id and new.platform=old.platform then
  update private.ea_history_periods set ea_name=new.ea_name where club_id=new.club_id and ended_at is null; return new;
 end if;
 update private.ea_history_periods set ended_at=clock_timestamp(),lease_id=null,lease_until=null where club_id=coalesce(new.club_id,old.club_id) and ended_at is null;
 if tg_op<>'DELETE' then
  insert into private.ea_history_periods(club_id,ea_club_id,ea_name,platform,began_at)
   values(new.club_id,new.ea_club_id,new.ea_name,new.platform,new.linked_at);
  return new;
 end if;
 return old;
end;$$;
revoke all on function private.track_ea_history_link() from public,anon,authenticated,service_role;
create trigger track_ea_history_link after insert or update or delete on public.club_ea_links for each row execute function private.track_ea_history_link();
insert into private.ea_history_periods(club_id,ea_club_id,ea_name,platform,began_at,coverage_warning)
 select club_id,ea_club_id,ea_name,platform,linked_at,linked_at<now()-interval '10 minutes' from public.club_ea_links;

create function public.claim_ea_history_sync(p_limit integer default 4)
returns table(period_id uuid,club_id uuid,ea_club_id text,platform text,began_at timestamptz,lease_id uuid)
language plpgsql security definer set search_path='' as $$
begin
 return query with due as (
  select p.id from private.ea_history_periods p where p.ended_at is null and p.next_sync_at<=now()
   and (p.lease_until is null or p.lease_until<now()) order by p.next_sync_at for update skip locked limit least(greatest(p_limit,1),5)
 ), claimed as (
  update private.ea_history_periods p set lease_id=gen_random_uuid(),lease_until=now()+interval '2 minutes',last_attempt_at=now()
  from due where p.id=due.id returning p.*
 ) select c.id,c.club_id,c.ea_club_id,c.platform,c.began_at,c.lease_id from claimed c;
end;$$;

create function public.record_ea_history_sync(p_period_id uuid,p_lease_id uuid,p_matches jsonb,p_snapshots jsonb,p_errors jsonb,p_retry_seconds integer default 300)
returns integer language plpgsql security definer set search_path='' as $$
declare period private.ea_history_periods; item jsonb; kind text; raw jsonb; at_time timestamptz; saved integer:=0; changed integer; endpoint_name text; previous jsonb;
begin
 select * into period from private.ea_history_periods where id=p_period_id for update;
 if period.id is null or period.ended_at is not null or period.lease_id is distinct from p_lease_id or period.lease_until<now() then return 0; end if;
 if jsonb_typeof(p_matches) is distinct from 'array' or jsonb_array_length(p_matches)>300
  or jsonb_typeof(p_snapshots) is distinct from 'object' or jsonb_typeof(p_errors) is distinct from 'array' then raise exception 'Invalid history batch' using errcode='22023'; end if;
 for item in select value from jsonb_array_elements(p_matches) loop
  kind:=item->>'kind';raw:=item->'data';
  if kind is null or kind not in ('leagueMatch','friendlyMatch','playoffMatch') or raw->>'matchId' !~ '^[1-9][0-9]{0,19}$'
   or raw->>'matchId' is null or raw->>'timestamp' is null or jsonb_typeof(raw->'clubs') is distinct from 'object'
   or raw->>'timestamp' !~ '^[0-9]{1,11}$' or not (coalesce(raw->'clubs','{}') ? period.ea_club_id) then continue; end if;
  at_time:=to_timestamp((raw->>'timestamp')::numeric);
  if at_time<date_trunc('second',period.began_at) or at_time>clock_timestamp()+interval '5 minutes' then continue; end if;
  insert into private.ea_history_matches(club_id,period_id,ea_club_id,platform,match_id,match_type,played_at,payload)
   values(period.club_id,period.id,period.ea_club_id,period.platform,raw->>'matchId',kind,at_time,raw-'timeAgo')
  on conflict(club_id,platform,ea_club_id,match_id) do update set payload=excluded.payload,updated_at=now()
   where private.ea_history_matches.payload is distinct from excluded.payload;
  get diagnostics changed = row_count; saved:=saved+changed;
 end loop;
 for endpoint_name,raw in select key,value from jsonb_each(p_snapshots) loop
  if endpoint_name not in ('info','overall','members','career','achievements') then continue; end if;
  select s.payload into previous from private.ea_history_snapshots s where s.period_id=period.id and s.endpoint=endpoint_name order by s.captured_at desc limit 1;
  if not found or previous is distinct from raw then
   insert into private.ea_history_snapshots(period_id,endpoint,payload) values(period.id,endpoint_name,raw);
  end if;
 end loop;
 update private.ea_history_periods set lease_id=null,lease_until=null,
  next_sync_at=greatest(next_sync_at,now()+make_interval(secs=>least(greatest(coalesce(p_retry_seconds,300),60),86400))),
  last_success_at=case when jsonb_array_length(p_errors)=0 then now() else last_success_at end,
  error_count=case when jsonb_array_length(p_errors)=0 then 0 else error_count+1 end,last_errors=p_errors,
  coverage_warning=coverage_warning or jsonb_array_length(p_errors)>0 or (last_success_at is not null and last_success_at<now()-interval '20 minutes')
 where id=period.id;
 return saved;
end;$$;
revoke all on function public.claim_ea_history_sync(integer),public.record_ea_history_sync(uuid,uuid,jsonb,jsonb,jsonb,integer) from public,anon,authenticated;
grant execute on function public.claim_ea_history_sync(integer),public.record_ea_history_sync(uuid,uuid,jsonb,jsonb,jsonb,integer) to service_role;

create function public.pause_ea_history_sync(p_seconds integer) returns void language sql security definer set search_path='' as $$
 update private.ea_history_periods set next_sync_at=greatest(next_sync_at,now()+make_interval(secs=>least(greatest(coalesce(p_seconds,1800),60),86400))) where ended_at is null;
$$;
revoke all on function public.pause_ea_history_sync(integer) from public,anon,authenticated;
grant execute on function public.pause_ea_history_sync(integer) to service_role;

create function private.ea_stat_number(p_value text) returns numeric language sql immutable set search_path='' as $$
 select case when p_value ~ '^[0-9]{1,9}(\.[0-9]{1,2})?$' then p_value::numeric else null end;
$$;
revoke all on function private.ea_stat_number(text) from public,anon,authenticated,service_role;
create function public.read_ea_club_history(p_club_id uuid,p_ea_club_id text default null,p_match_type text default null,p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare target text; result jsonb; since_time timestamptz;
begin
 perform private.require_user();
 if not private.is_member(p_club_id) then raise exception 'Not authorized' using errcode='42501'; end if;
 if p_match_type is not null and p_match_type not in ('leagueMatch','friendlyMatch','playoffMatch') then raise exception 'Invalid match type' using errcode='22023'; end if;
 target:=p_ea_club_id;
 if target is null then
  select ea_club_id into target from public.club_ea_links where club_id=p_club_id;
  if target is null then select ea_club_id into target from private.ea_history_periods where club_id=p_club_id order by began_at desc limit 1; end if;
 end if;
 select min(began_at) into since_time from private.ea_history_periods where club_id=p_club_id and ea_club_id=target;
 with records as (
  select * from private.ea_history_matches where club_id=p_club_id and ea_club_id=target and (p_match_type is null or match_type=p_match_type)
 ), players as (
  select m.played_at,m.updated_at,p.key as player_id,p.value as stats from records m
   cross join lateral jsonb_each(case when jsonb_typeof(m.payload->'players'->target)='object' then m.payload->'players'->target else '{}' end) p
  where p.key ~ '^[1-9][0-9]{0,19}$'
 ), ranks as (
  select player_id,(array_agg(coalesce(stats->>'playername',player_id) order by played_at desc,updated_at desc))[1] as name,
   count(*)::integer as records,
   count(*) filter(where private.ea_stat_number(stats->>'secondsPlayed')>0 or private.ea_stat_number(stats->>'passesmade')>0 or private.ea_stat_number(stats->>'goals')>0)::integer as matches,
   sum(private.ea_stat_number(stats->>'goals')) as goals,sum(private.ea_stat_number(stats->>'assists')) as assists,
   count(*) filter(where private.ea_stat_number(stats->>'mom')=1)::integer as mvp,
   round(avg(case when private.ea_stat_number(stats->>'rating') between 0 and 10 and (private.ea_stat_number(stats->>'secondsPlayed')>0 or private.ea_stat_number(stats->>'passesmade')>0 or private.ea_stat_number(stats->>'goals')>0) then private.ea_stat_number(stats->>'rating') end),2) as rating
  from players group by player_id
 ), selected_calls as (
  select distinct c.id as call_id,s->>'playerId' as player_id,'starter' as kind from public.call_up_lineups l join public.call_ups c on c.id=l.call_up_id
   cross join lateral jsonb_array_elements(coalesce(l.published->'slots','[]')) s
   where c.club_id=p_club_id and c.starts_at>=since_time and c.ends_at<=now() and c.status<>'cancelled' and exists(select 1 from private.ea_history_periods e where e.club_id=p_club_id and e.ea_club_id=target and c.starts_at>=e.began_at and (e.ended_at is null or c.starts_at<e.ended_at)) and s->>'playerId' is not null
  union
  select distinct c.id,b as player_id,'bench' from public.call_up_lineups l join public.call_ups c on c.id=l.call_up_id
   cross join lateral jsonb_array_elements_text(coalesce(l.published->'bench','[]')) b
   where c.club_id=p_club_id and c.starts_at>=since_time and c.ends_at<=now() and c.status<>'cancelled' and exists(select 1 from private.ea_history_periods e where e.club_id=p_club_id and e.ea_club_id=target and c.starts_at>=e.began_at and (e.ended_at is null or c.starts_at<e.ended_at))
 ), call_ranks as (
  select s.player_id,coalesce(max(p.ea_id),(select max(x.ea_id_snapshot) from public.call_up_players x where x.club_id=p_club_id and x.source_player_id::text=s.player_id)) as name,
   count(distinct s.call_id)::integer as calls,count(distinct s.call_id) filter(where s.kind='starter')::integer as starts,
   count(distinct s.call_id) filter(where s.kind='bench')::integer as bench
  from selected_calls s left join public.players p on p.id::text=s.player_id and p.club_id=p_club_id group by s.player_id
 ) select jsonb_build_object(
  'eaClubId',target,'since',since_time,'totalMatches',(select count(*) from records),
  'players',coalesce((select jsonb_agg(to_jsonb(r) order by r.goals desc nulls last,r.assists desc nulls last,r.player_id) from ranks r),'[]'),
  'callUps',coalesce((select jsonb_agg(to_jsonb(c) order by c.calls desc,c.player_id) from call_ranks c),'[]'),
  'matches',coalesce((select jsonb_agg(jsonb_build_object('id',x.match_id,'type',x.match_type,'at',x.played_at,'club',x.payload->'clubs'->target,
   'opponents',(select jsonb_agg(value) from jsonb_each(x.payload->'clubs') where key<>target)) order by x.played_at desc)
   from (select * from records order by played_at desc,match_id limit 50 offset greatest(p_offset,0)) x),'[]'),
  'sources',coalesce((select jsonb_agg(s) from(select ea_club_id as id,(array_agg(ea_name order by began_at desc))[1] as name,min(began_at) as since from private.ea_history_periods where club_id=p_club_id group by ea_club_id)s),'[]'),
  'lastSync',(select max(last_success_at) from private.ea_history_periods where club_id=p_club_id and ea_club_id=target),
  'warning',coalesce((select bool_or(coverage_warning) from private.ea_history_periods where club_id=p_club_id and ea_club_id=target),false),
  'active',exists(select 1 from public.club_ea_links where club_id=p_club_id and ea_club_id=target)
 ) into result;
 return result;
end;$$;
revoke all on function public.read_ea_club_history(uuid,text,text,integer) from public,anon;
grant execute on function public.read_ea_club_history(uuid,text,text,integer) to authenticated;
notify pgrst,'reload schema';
commit;
