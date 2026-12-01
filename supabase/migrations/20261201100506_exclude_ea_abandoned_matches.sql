begin;

-- Keep the provider's raw signal separate from an intentionally narrow fallback.
-- Missing metrics are not zero, and 3–0 on its own is never evidence.
create function private.ea_abandonment_reason(p_payload jsonb,p_ea_club_id text)
returns text language plpgsql immutable set search_path='' as $$
declare sides jsonb:=p_payload->'clubs'; leader text; loser text; score numeric;
  team record; side_score numeric; played numeric; rows_seen integer; covered integer;
  passers integer; attempts numeric; shots numeric; tackles numeric;
begin
  if jsonb_typeof(sides) is distinct from 'object' or not (sides ? p_ea_club_id) then return null; end if;
  if (select count(*) from jsonb_object_keys(sides))<>2 then return null; end if;
  if exists(select 1 from jsonb_each(sides) as side where lower(side.value->>'winnerByDnf') in ('1','true')) then
    return 'ea_dnf';
  end if;
  for team in select key,value from jsonb_each(sides) loop
    score:=private.ea_stat_number(coalesce(team.value->>'score',team.value->>'goals'));
    if score=3 then leader:=team.key; elsif score=0 then loser:=team.key; else return null; end if;
  end loop;
  if leader is null or loser is null then return null; end if;

  -- Unflagged administrative 3–0s observed in EA have very short or
  -- incomplete play and a losing team filled with placeholder player rows.
  if jsonb_typeof(p_payload->'players'->loser) is distinct from 'object'
    or jsonb_typeof(p_payload->'players'->leader) is distinct from 'object' then return null; end if;
  select max(private.ea_stat_number(p.value->>'secondsPlayed')) into played
  from jsonb_each(p_payload->'players'->leader) p;
  if played is null or played<=0 or played>4200 then return null; end if;

  select count(*), count(*) filter(where seconds is not null and attempted is not null and made is not null
     and shot is not null and tackle is not null),
    count(*) filter(where attempted>0 or made>0), sum(attempted), sum(shot), sum(tackle), max(seconds)
  into rows_seen,covered,passers,attempts,shots,tackles,side_score
  from (
    select private.ea_stat_number(p.value->>'secondsPlayed') seconds,
      private.ea_stat_number(p.value->>'passattempts') attempted,private.ea_stat_number(p.value->>'passesmade') made,
      private.ea_stat_number(p.value->>'shots') shot,private.ea_stat_number(p.value->>'tackleattempts') tackle
    from jsonb_each(p_payload->'players'->loser) p
  ) t;
  if rows_seen>=4 and covered=rows_seen and side_score=played and passers<=1 and attempts<=15 and shots=0 and tackles=0 then
    return 'administrative_3_0';
  end if;
  return null;
end;
$$;
revoke all on function private.ea_abandonment_reason(jsonb,text) from public,anon,authenticated,service_role;

-- Historical exclusions are reversible; keep the old source evidence private.
-- New excluded arrivals are not inserted into the archive.
alter table private.ea_history_matches add column exclusion_reason text
  check (exclusion_reason in ('ea_dnf','administrative_3_0'));
update private.ea_history_matches set exclusion_reason=private.ea_abandonment_reason(payload,ea_club_id)
  where private.ea_abandonment_reason(payload,ea_club_id) is not null;

create view private.ea_countable_matches with (security_invoker=true) as
  select * from private.ea_history_matches where exclusion_reason is null;
revoke all on private.ea_countable_matches from public,anon,authenticated,service_role;


create or replace function public.record_ea_history_sync(p_period_id uuid,p_lease_id uuid,p_matches jsonb,p_snapshots jsonb,p_errors jsonb,p_retry_seconds integer default 300)
returns integer language plpgsql security definer set search_path='' as $$
declare period private.ea_history_periods; item jsonb; kind text; raw jsonb; at_time timestamptz; saved integer:=0; changed integer; endpoint_name text; previous jsonb; exclusion text;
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
  exclusion:=private.ea_abandonment_reason(raw,period.ea_club_id);
  if exclusion is not null then
   -- An already archived ID can be reclassified if EA corrects it later.
   update private.ea_history_matches set exclusion_reason=exclusion,updated_at=now()
    where club_id=period.club_id and ea_club_id=period.ea_club_id and platform=period.platform
      and match_id=raw->>'matchId' and exclusion_reason is distinct from exclusion;
   continue;
  end if;
  insert into private.ea_history_matches(club_id,period_id,ea_club_id,platform,match_id,match_type,played_at,payload)
   values(period.club_id,period.id,period.ea_club_id,period.platform,raw->>'matchId',kind,at_time,raw-'timeAgo')
  on conflict(club_id,platform,ea_club_id,match_id) do update set payload=excluded.payload,exclusion_reason=null,updated_at=now()
   where private.ea_history_matches.payload is distinct from excluded.payload or private.ea_history_matches.exclusion_reason is not null;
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

create or replace function public.read_ea_club_history(p_club_id uuid,p_ea_club_id text default null,p_match_type text default null,p_offset integer default 0)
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
  select * from private.ea_countable_matches where club_id=p_club_id and ea_club_id=target and (p_match_type is null or match_type=p_match_type)
 ), players as (
  select m.played_at,m.updated_at,p.key as player_id,p.value as stats from records m
   cross join lateral jsonb_each(case when jsonb_typeof(m.payload->'players'->target)='object' then m.payload->'players'->target else '{}' end) p
  where p.key ~ '^[1-9][0-9]{0,19}$'
 ), player_counts as (
  select p.*,
   substring(stats->>'passesmade' from '^[0-9]{1,9}$')::integer as passes_completed,
   substring(stats->>'passattempts' from '^[0-9]{1,9}$')::integer as passes_attempted,
   substring(stats->>'tackleattempts' from '^[0-9]{1,9}$')::integer as tackles_attempted,
   substring(stats->>'tacklesmade' from '^[0-9]{1,9}$')::integer as tackles_successful,
   substring(stats->>'secondsPlayed' from '^[0-9]{1,9}$')::integer as played_seconds,
   substring(stats->>'goals' from '^[0-9]{1,9}$')::integer as goals_count,
   substring(stats->>'assists' from '^[0-9]{1,9}$')::integer as assists_count,
   substring(stats->>'redcards' from '^[0-9]{1,9}$')::integer as red_cards,
   substring(stats->>'saves' from '^[0-9]{1,9}$')::integer as saves,
   case when stats->>'cleansheetsgk' in ('0','1') then (stats->>'cleansheetsgk')::integer end as goalkeeper_clean_sheet
  from players p
 ), observed_counts as (
  select p.*,
   (private.ea_stat_number(stats->>'secondsPlayed')>0 or private.ea_stat_number(stats->>'goals')>0
     or private.ea_stat_number(stats->>'assists')>0 or passes_completed>0 or passes_attempted>0
     or tackles_successful>0 or tackles_attempted>0 or red_cards>0 or saves>0) as observed_play,
   (stats->>'pos'='goalkeeper' and played_seconds>0) as played_in_goal,
   (passes_attempted>0 and passes_completed between 0 and passes_attempted) as paired_passes
  from player_counts p
 ), ranks as (
  select player_id,(array_agg(coalesce(stats->>'playername',player_id) order by played_at desc,updated_at desc))[1] as name,
   count(*)::integer as records,
   count(*) filter(where private.ea_stat_number(stats->>'secondsPlayed')>0 or private.ea_stat_number(stats->>'passesmade')>0 or private.ea_stat_number(stats->>'goals')>0)::integer as matches,
   sum(private.ea_stat_number(stats->>'goals')) as goals,sum(private.ea_stat_number(stats->>'assists')) as assists,
   count(*) filter(where private.ea_stat_number(stats->>'mom')=1)::integer as mvp,
   round(avg(case when private.ea_stat_number(stats->>'rating') between 0 and 10 and (private.ea_stat_number(stats->>'secondsPlayed')>0 or private.ea_stat_number(stats->>'passesmade')>0 or private.ea_stat_number(stats->>'goals')>0) then private.ea_stat_number(stats->>'rating') end),2) as rating,
   sum(passes_completed) filter(where observed_play and (passes_attempted is null or passes_completed<=passes_attempted)) as passes_completed,
   sum(passes_attempted) filter(where observed_play) as passes_attempted,
   round(100::numeric * (sum(passes_completed) filter(where paired_passes))
     / nullif(sum(passes_attempted) filter(where paired_passes),0),2) as pass_accuracy,
   sum(tackles_attempted) filter(where observed_play) as tackles_attempted,
   sum(tackles_successful) filter(where observed_play and (tackles_attempted is null or tackles_successful<=tackles_attempted)) as tackles_successful,
   sum(red_cards) filter(where observed_play) as expulsions,
   -- A rate is withheld if an observed appearance is missing its time or the relevant event count.
   case when not bool_or(observed_play and (coalesce(played_seconds,0)<=0 or goals_count is null))
     then round((sum(played_seconds) filter(where observed_play))::numeric / 60 / nullif(sum(goals_count) filter(where observed_play),0),1)
   end as minutes_per_goal,
   case when not bool_or(observed_play and (coalesce(played_seconds,0)<=0 or assists_count is null))
     then round((sum(played_seconds) filter(where observed_play))::numeric / 60 / nullif(sum(assists_count) filter(where observed_play),0),1)
   end as minutes_per_assist,
   count(*) filter(where played_in_goal) as keeper_matches,
   sum(saves) filter(where played_in_goal) as keeper_saves,
   sum(goalkeeper_clean_sheet) filter(where played_in_goal) as keeper_clean_sheets
  from observed_counts group by player_id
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
  'players',coalesce((select jsonb_agg((to_jsonb(r)-'keeper_matches'-'keeper_saves'-'keeper_clean_sheets') order by r.goals desc nulls last,r.assists desc nulls last,r.player_id) from ranks r),'[]'),
  'goalkeepers',coalesce((select jsonb_agg(to_jsonb(g) order by g.clean_sheets desc nulls last,g.saves desc nulls last,g.player_id) from
    (select player_id,name,keeper_matches,keeper_saves as saves,keeper_clean_sheets as clean_sheets
     from ranks where keeper_matches>0 and (keeper_saves is not null or keeper_clean_sheets is not null)
     order by keeper_clean_sheets desc nulls last,keeper_saves desc nulls last,player_id limit 50) g),'[]'),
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

create or replace function public.read_club_tournament_record(p_club_id uuid, p_ea_club_id text default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare target text;
begin
  perform private.require_user();
  if not private.is_member(p_club_id) then
    raise exception 'Not authorized' using errcode='42501';
  end if;
  target := p_ea_club_id;
  if target is null then
    select ea_club_id into target from public.club_ea_links where club_id=p_club_id;
    if target is null then
      select ea_club_id into target from private.ea_history_periods
        where club_id=p_club_id order by began_at desc limit 1;
    end if;
  end if;
  return (
    with entries as (
      select * from private.club_tournament_entries
       where club_id=p_club_id and ea_club_id=target
    ), results as (
      select r.* from private.club_tournament_results r join entries e on e.id=r.entry_id
    ), archive as (
      select
        coalesce(r.goals_for, private.ea_stat_number(coalesce(m.payload->'clubs'->m.ea_club_id->>'score',m.payload->'clubs'->m.ea_club_id->>'goals'))) as gf,
        coalesce(r.goals_against, opp.score) as ga,
        r.ea_archive_id is not null as linked
      from private.ea_countable_matches m left join results r on r.ea_archive_id=m.id
      left join lateral (
        select case when count(*)=1 then max(private.ea_stat_number(coalesce(o.value->>'score',o.value->>'goals'))) end as score
        from jsonb_each(case when jsonb_typeof(m.payload->'clubs')='object' then m.payload->'clubs' else '{}'::jsonb end) o
        where o.key<>m.ea_club_id
      ) opp on r.ea_archive_id is null
      where m.club_id=p_club_id and m.ea_club_id=target
    ), participants as (
      select e.edition,m.platform,m.played_at,m.id,p.key as player_id,p.value as stats
      from results r join entries e on e.id=r.entry_id
      join private.ea_countable_matches m on m.id=r.ea_archive_id
      cross join lateral jsonb_each(case when jsonb_typeof(m.payload->'players'->m.ea_club_id)='object'
        then m.payload->'players'->m.ea_club_id else '{}'::jsonb end) p
      where p.key ~ '^[1-9][0-9]{0,19}$' and (
        private.ea_stat_number(p.value->>'secondsPlayed')>0
        or private.ea_stat_number(p.value->>'passesmade')>0
        or private.ea_stat_number(p.value->>'passattempts')>0
        or private.ea_stat_number(p.value->>'goals')>0
        or private.ea_stat_number(p.value->>'assists')>0
        or private.ea_stat_number(p.value->>'saves')>0
      )
    ), player_totals as (
      select edition,platform,player_id,count(*) as appearances,
        sum(private.ea_stat_number(stats->>'goals')) as goals,sum(private.ea_stat_number(stats->>'assists')) as assists,
        (array_agg(nullif(left(trim(stats->>'playername'),100),'') order by played_at desc,id desc)
          filter(where nullif(trim(stats->>'playername'),'') is not null))[1] as name
      from participants
      group by edition,platform,player_id
    ), recent_players as (
      select * from player_totals order by edition desc,appearances desc,goals desc nulls last,platform,player_id limit 50
    ), recent as (
      select e.*, coalesce((select jsonb_agg(jsonb_build_object('id',r.match_key,'opponent',r.opponent,
        'goalsFor',r.goals_for,'goalsAgainst',r.goals_against,'sourceUrl',r.source_url,'linked',exists(select 1 from private.ea_countable_matches m where m.id=r.ea_archive_id))
        order by r.sequence) from results r where r.entry_id=e.id),'[]') as matches
      from (select * from entries order by played_on desc,id desc limit 25) e
    )
    select jsonb_build_object(
      'eaClubId',target,
      'titles',(select count(*) from entries where placement=1)+(select count(*) from private.club_vpg_honours where club_id=p_club_id),
      'tournamentCount',(select count(*) from entries),
      'vpgHonours',coalesce((select jsonb_agg(jsonb_build_object('id',concat(h.vpg_team_id,':',h.league_slug,':',h.season),
        'name',h.league_name,'slug',h.league_slug,'season',h.season,'played',h.played,'points',h.points)
        order by h.season desc,h.league_slug,h.vpg_team_id) from private.club_vpg_honours h where h.club_id=p_club_id),'[]'),
      'officialMatches',(select count(*) from results),
      'officialWins',(select count(*) from results where goals_for>goals_against),
      'officialDraws',(select count(*) from results where goals_for=goals_against),
      'officialLosses',(select count(*) from results where goals_for<goals_against),
      'officialGoalsFor',(select coalesce(sum(goals_for),0) from results),
      'officialGoalsAgainst',(select coalesce(sum(goals_against),0) from results),
      'playerMatchCoverage',(select count(distinct id) from participants),
      'officialPlayers',coalesce((select jsonb_agg(jsonb_build_object('id',player_id,'name',name,'edition',edition,
        'platform',platform,'appearances',appearances,'goals',goals,'assists',assists)
        order by edition desc,appearances desc,goals desc nulls last,platform,player_id) from recent_players),'[]'),
      'archive',(select jsonb_build_object('matches',count(*),'scored',count(*) filter(where gf is not null and ga is not null),
        'wins',count(*) filter(where gf>ga),'draws',count(*) filter(where gf=ga),'losses',count(*) filter(where gf<ga),
        'goalsFor',sum(gf) filter(where ga is not null),'goalsAgainst',sum(ga) filter(where gf is not null),
        'linked',count(*) filter(where linked)) from archive),
      'tournaments',coalesce((select jsonb_agg(jsonb_build_object('id',id,'edition',edition,'organizer',organizer,
         'name',tournament,'day',played_on,'placement',placement,'sourceUrl',source_url,'matches',matches)
         order by played_on desc,id desc) from recent),'[]')
    )
  );
end;
$$;

create or replace function private.read_club_dashboard_records(p_club_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare target text; target_platform text; since_time timestamptz; covered_partially boolean; result jsonb;
begin
  perform private.require_user();
  if not private.is_member(p_club_id) then raise exception 'Not authorized' using errcode='42501'; end if;

  select ea_club_id,platform into target,target_platform from public.club_ea_links where club_id=p_club_id;
  if target is null then
    select ea_club_id,platform into target,target_platform from private.ea_history_periods
      where club_id=p_club_id order by began_at desc,id desc limit 1;
  end if;
  select min(began_at),coalesce(bool_or(coverage_warning),false) into since_time,covered_partially
    from private.ea_history_periods where club_id=p_club_id and ea_club_id=target and platform=target_platform;

  with player_rows as (
    select m.played_at,m.match_id,p.key as player_id,
      left(nullif(btrim(regexp_replace(p.value->>'playername','[[:cntrl:]]',' ','g')),''),60) as name,
      private.ea_stat_number(p.value->>'goals') as goals,
      private.ea_stat_number(p.value->>'assists') as assists,
      p.value->>'pos'='goalkeeper' and private.ea_stat_number(p.value->>'secondsPlayed')>0 as played_in_goal,
      private.ea_stat_number(p.value->>'cleansheetsgk') as clean_sheet
    from private.ea_countable_matches m
    cross join lateral jsonb_each(case when jsonb_typeof(m.payload->'players'->target)='object'
      then m.payload->'players'->target else '{}'::jsonb end) p
    where m.club_id=p_club_id and m.ea_club_id=target and m.platform=target_platform
      and p.key ~ '^[1-9][0-9]{0,19}$' and jsonb_typeof(p.value)='object'
  ), ea_players as (
    select player_id,(array_agg(name order by played_at desc,match_id desc) filter(where name is not null))[1] as name,
      sum(goals) filter(where goals>=0 and goals=trunc(goals)) as goals,
      sum(assists) filter(where assists>=0 and assists=trunc(assists)) as assists,
      count(*) filter(where played_in_goal and clean_sheet in (0,1)) as keeper_matches,
      count(*) filter(where played_in_goal and clean_sheet=1) as clean_sheets
    from player_rows group by player_id
  ), published_calls as (
    select c.id,l.published from public.call_ups c
    join public.call_up_lineups l on l.call_up_id=c.id and l.club_id=p_club_id
    where c.club_id=p_club_id and c.status in ('open','closed') and c.ends_at<=now() and l.published is not null
  ), selected as (
    select c.id,s->>'playerId' as player_id from published_calls c
      cross join lateral jsonb_array_elements(case when jsonb_typeof(c.published->'slots')='array' then c.published->'slots' else '[]'::jsonb end) s
    union
    select c.id,b from published_calls c
      cross join lateral jsonb_array_elements_text(case when jsonb_typeof(c.published->'bench')='array' then c.published->'bench' else '[]'::jsonb end) b
  ), local_counts as (
    select p.id,p.ea_id as name,count(*) as value from selected s
    join public.players p on p.club_id=p_club_id and p.id::text=s.player_id
    group by p.id,p.ea_id
  ), metrics as (
    select 'goals' as metric,player_id as id,name,goals as value from ea_players where goals>0
    union all select 'assists',player_id,name,assists from ea_players where assists>0
    union all select 'calls',id::text,name,value from local_counts
    union all select 'cleanSheets',player_id,name,clean_sheets from ea_players where clean_sheets>0
  ), ranked as (
    select *,dense_rank() over(partition by metric order by value desc) as rank from metrics
  ), leaders as (
    select metric,max(value) as value,jsonb_agg(name order by name,id) as names
    from ranked where rank=1 group by metric
  )
  select jsonb_build_object('eaClubId',target,'since',since_time,'coverageWarning',covered_partially,
    'leaders',coalesce((select jsonb_object_agg(metric,jsonb_build_object('value',value,'names',names)) from leaders),'{}'::jsonb),
    'goalkeepers',coalesce((select jsonb_agg(to_jsonb(g) order by g.clean_sheets desc,g.player_id) from
      (select player_id,name,keeper_matches,clean_sheets from ea_players where keeper_matches>0 order by clean_sheets desc,player_id limit 50) g),'[]'::jsonb),
    'callRank',coalesce((select jsonb_agg(to_jsonb(c) order by c.value desc,c.id) from
      (select id,name,value from local_counts order by value desc,id limit 50) c),'[]'::jsonb))
    into result;
  return result;
end;
$$;

notify pgrst,'reload schema';

commit;
