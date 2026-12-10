begin;
set local lock_timeout='3s';

-- The existing canonical reader already treats NULL as unknown; a proven
-- nil-nil is a legitimate result. No EA rows or individual stats are edited.
create or replace function private.ea_regulation_draw_score(p_payload jsonb,p_ea_club_id text,p_match_type text)
returns integer language plpgsql immutable set search_path='' as $$
declare
  sides jsonb:=p_payload->'clubs';
  team record;
  score_text text;
  expected_against text;
  administrative_scores text[]:='{}';
  players jsonb;
  player_count integer;
  scored_rows integer;
  min_score integer;
  max_score integer;
  duration numeric;
  passes numeric;
  zero_goal_rows integer;
  full_time_rows integer;
  agreed_score integer;
  agreed_duration numeric;
begin
  if p_match_type is null or p_match_type not in ('friendlyMatch','leagueMatch')
    or jsonb_typeof(sides) is distinct from 'object' or p_ea_club_id is null or not sides ? p_ea_club_id
    then return null; end if;
  if (select count(*) from jsonb_object_keys(sides))<>2 then return null; end if;

  for team in select key,value from jsonb_each(sides) loop
    score_text:=coalesce(team.value->>'score',team.value->>'goals');
    expected_against:=case score_text when '3' then '0' else '3' end;
    if score_text is null or score_text not in ('0','3')
      or coalesce(team.value->>'winnerByDnf','') not in ('0','false')
      or coalesce(team.value->>'goals',score_text)<>score_text
      or coalesce(team.value->>'goalsAgainst',expected_against)<>expected_against
      then return null; end if;
    administrative_scores:=array_append(administrative_scores,score_text);
  end loop;
  if administrative_scores[1]=administrative_scores[2] then return null; end if;

  for team in select key from jsonb_object_keys(sides) as t(key) loop
    players:=p_payload->'players'->team.key;
    if jsonb_typeof(players) is distinct from 'object' then return null; end if;
    select count(*),count(p.score),min(p.score),max(p.score),max(p.seconds_played),sum(p.pass_attempts),
      count(*) filter(where p.reported_goals='0'),
      count(*) filter(where p.seconds_played between 5400 and 5700)
      into player_count,scored_rows,min_score,max_score,duration,passes,zero_goal_rows,full_time_rows
    from (
      select substring(value->>'SCORE' from '^(0|[1-9][0-9]?)$')::integer as score,
        private.ea_stat_number(value->>'secondsPlayed') as seconds_played,
        private.ea_stat_number(value->>'passattempts') as pass_attempts,
        value->>'goals' as reported_goals
      from jsonb_each(players)
    ) p;
    -- Require corroborating, non-placeholder telemetry from both sides and
    -- their common full-time clock, not a short restart or extra-time match.
    if player_count not between 4 and 11 or scored_rows<>player_count
      or min_score is distinct from max_score or coalesce(passes,0)<=0
      or duration is null or duration not between 5400 and 5700
      or private.ea_stat_number(p_payload->'aggregate'->team.key->>'SCORE')
        is distinct from (player_count*min_score)::numeric
      then return null; end if;
    -- Zero can be a placeholder. Require explicit scoreless goal rows and
    -- aggregate, plus a near-full match for at least 2/3 of each roster.
    if min_score=0 and (zero_goal_rows<>player_count
      or (p_payload->'aggregate'->team.key->>'goals') is distinct from '0'
      or full_time_rows*3<player_count*2) then return null; end if;
    if agreed_score is not null and (agreed_score<>min_score or agreed_duration<>duration) then return null; end if;
    agreed_score:=min_score;
    agreed_duration:=duration;
  end loop;
  return agreed_score;
end;
$$;
revoke all on function private.ea_regulation_draw_score(jsonb,text,text) from public,anon,authenticated,service_role;

commit;
