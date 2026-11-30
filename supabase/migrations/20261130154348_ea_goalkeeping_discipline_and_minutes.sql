begin;

-- Extend the existing archive read without rewriting EA match payloads.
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
  select * from private.ea_history_matches where club_id=p_club_id and ea_club_id=target and (p_match_type is null or match_type=p_match_type)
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
revoke all on function public.read_ea_club_history(uuid,text,text,integer) from public,anon;
grant execute on function public.read_ea_club_history(uuid,text,text,integer) to authenticated;
notify pgrst,'reload schema';
commit;
