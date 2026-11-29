begin;

create function private.read_club_dashboard_records(p_club_id uuid)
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
    from private.ea_history_matches m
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
revoke all on function private.read_club_dashboard_records(uuid) from public,anon,authenticated,service_role;
grant execute on function private.read_club_dashboard_records(uuid) to authenticated;

create function public.read_club_dashboard_records(p_club_id uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  select private.read_club_dashboard_records(p_club_id);
$$;
revoke all on function public.read_club_dashboard_records(uuid) from public,anon,authenticated;
grant execute on function public.read_club_dashboard_records(uuid) to authenticated;
notify pgrst,'reload schema';
commit;
