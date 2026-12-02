begin;
set local lock_timeout='3s';

-- EA can turn an external competition's full-time draw into a club-level 3–0
-- when the players leave before extra time. Uppercase SCORE is the side's
-- repeated score, not an individual goal counter.
create function private.ea_regulation_draw_score(p_payload jsonb,p_ea_club_id text,p_match_type text)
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
    select count(*),count(p.score),min(p.score),max(p.score),max(p.seconds_played),sum(p.pass_attempts)
      into player_count,scored_rows,min_score,max_score,duration,passes
    from (
      select substring(value->>'SCORE' from '^[1-9][0-9]?$')::integer as score,
        private.ea_stat_number(value->>'secondsPlayed') as seconds_played,
        private.ea_stat_number(value->>'passattempts') as pass_attempts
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
    if agreed_score is not null and (agreed_score<>min_score or agreed_duration<>duration) then return null; end if;
    agreed_score:=min_score;
    agreed_duration:=duration;
  end loop;
  return agreed_score;
end;
$$;
revoke all on function private.ea_regulation_draw_score(jsonb,text,text) from public,anon,authenticated,service_role;

create function private.ea_resolved_history_payload(p_payload jsonb,p_ea_club_id text,p_match_type text)
returns jsonb language plpgsql immutable set search_path='' as $$
declare
  score integer:=private.ea_regulation_draw_score(p_payload,p_ea_club_id,p_match_type);
  new_clubs jsonb;
begin
  if score is null then return p_payload; end if;
  select jsonb_object_agg(t.key,t.value||jsonb_build_object('score',score::text,'goals',score::text,'goalsAgainst',score::text))
    into new_clubs from jsonb_each(p_payload->'clubs') t;
  return jsonb_set(p_payload,'{clubs}',new_clubs);
end;
$$;
revoke all on function private.ea_resolved_history_payload(jsonb,text,text) from public,anon,authenticated,service_role;

-- Readers share the effective score. Existing and future matches use the same
-- rule; the archive's raw EA payload, participant statistics and exclusions
-- remain untouched. Existing official-result precedence remains in its RPC.
create or replace view private.ea_countable_matches with (security_invoker=true) as
  select id,club_id,period_id,ea_club_id,platform,match_id,match_type,played_at,
    private.ea_resolved_history_payload(payload,ea_club_id,match_type) as payload,
    first_seen_at,updated_at,exclusion_reason
  from private.ea_history_matches where exclusion_reason is null;

commit;
