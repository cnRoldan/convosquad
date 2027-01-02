-- Conservative pilot: work on sporting scores, not official administrative decisions.
create table if not exists private.ea_score_resolution_pilot (
  club_id uuid primary key references public.clubs(id) on delete cascade
);
alter table private.ea_score_resolution_pilot enable row level security;
revoke all on private.ea_score_resolution_pilot from public,anon,authenticated;
create or replace function private.ea_verified_sport_score(p_payload jsonb,p_ea_club_id text,p_match_type text)
returns jsonb language plpgsql immutable set search_path to '' as $$
declare sides jsonb:=p_payload->'clubs'; side record; players jsonb; n integer;
  scored integer; min_score integer; max_score integer; max_seconds numeric;
  active integer; goals numeric; parsed_goals integer; previous_seconds numeric;
  score_map jsonb:='{}'; admin_scores text[]:='{}'; active_majority boolean:=false;
begin
  -- Friendly sport scores only; official league/playoff decisions are not rewritten.
  if p_match_type is distinct from 'friendlyMatch' or jsonb_typeof(sides) is distinct from 'object'
    or not (sides ? p_ea_club_id) then return null; end if;
  if (select count(*) from jsonb_object_keys(sides))<>2 then return null; end if;
  for side in select key,value from jsonb_each(sides) loop
    if coalesce(side.value->>'score','') not in ('0','3')
      or coalesce(side.value->>'goals','')<>side.value->>'score'
      or coalesce(side.value->>'goalsAgainst','')<>(case side.value->>'score' when '3' then '0' else '3' end)
      or coalesce(side.value->>'winnerByDnf','') not in ('0','false') then return null; end if;
    admin_scores:=array_append(admin_scores,side.value->>'score');
    players:=p_payload->'players'->side.key;
    if jsonb_typeof(players) is distinct from 'object' then return null; end if;
    select count(*),count(p.sc),min(p.sc),max(p.sc),max(p.seconds),
      count(*) filter(where p.passes>0 and p.seconds>=3600),sum(p.goals),count(p.goals)
      into n,scored,min_score,max_score,max_seconds,active,goals,parsed_goals
    from (
      select substring(value->>'SCORE' from '^(0|[1-9][0-9]?)$')::integer sc,
        private.ea_stat_number(value->>'secondsPlayed') seconds,
        private.ea_stat_number(value->>'passattempts') passes,
        substring(value->>'goals' from '^(0|[1-9][0-9]?)$')::integer goals
      from jsonb_each(players)
    ) p;
    -- The scoreboard must agree across the individual sheet and aggregate;
    -- each side has real recorded play and an overlapping terminal clock.
    if n not between 4 and 11 or scored<>n or min_score is distinct from max_score
      or max_seconds is null or max_seconds not between 3600 and 5700 or active<1
      or parsed_goals<>n or goals is distinct from min_score::numeric
      or private.ea_stat_number(p_payload->'aggregate'->side.key->>'goals') is distinct from goals
      or private.ea_stat_number(p_payload->'aggregate'->side.key->>'SCORE') is distinct from (n*min_score)::numeric
      or (previous_seconds is not null and abs(previous_seconds-max_seconds)>2) then return null; end if;
    active_majority:=active_majority or (active*3>=n*2);
    previous_seconds:=max_seconds;
    score_map:=score_map||jsonb_build_object(side.key,min_score);
  end loop;
  if admin_scores[1]=admin_scores[2] or not active_majority
    or (select count(distinct value) from jsonb_each_text(score_map))<>2 then return null; end if;
  -- Match-level result stays unchanged if the telemetry confirms the raw 3–0.
  if not exists(select 1 from jsonb_each_text(score_map) s where s.value is distinct from sides->s.key->>'goals')
    then return null; end if;
  return score_map;
end $$;
create or replace function private.ea_short_scoreless_restart(p_payload jsonb,p_ea_club_id text,p_match_type text)
returns boolean language plpgsql immutable set search_path to '' as $$
declare sides jsonb:=p_payload->'clubs'; side record; players jsonb; n integer; good integer; secs numeric; passes numeric;
begin
  if p_match_type is distinct from 'friendlyMatch' or jsonb_typeof(sides) is distinct from 'object'
    or not (sides ? p_ea_club_id) then return false; end if;
  if (select count(*) from jsonb_object_keys(sides))<>2 then return false; end if;
  for side in select key,value from jsonb_each(sides) loop
    if coalesce(side.value->>'goals','') not in ('0','3') then return false; end if;
    players:=p_payload->'players'->side.key;
    if jsonb_typeof(players) is distinct from 'object' then return false; end if;
    select count(*),count(*) filter(where value->>'SCORE'='0' and value->>'goals'='0'
      and private.ea_stat_number(value->>'secondsPlayed') between 0 and 120 and private.ea_stat_number(value->>'passattempts') is not null),
      max(private.ea_stat_number(value->>'secondsPlayed')),sum(private.ea_stat_number(value->>'passattempts'))
    into n,good,secs,passes from jsonb_each(players);
    if n not between 4 and 11 or good<>n or secs is null or secs>120 or passes is null or passes>12
      or (p_payload->'aggregate'->side.key->>'goals') is distinct from '0' then return false; end if;
  end loop;
  return true;
end $$;
create or replace function private.ea_apply_sport_score(p_payload jsonb,p_scores jsonb)
returns jsonb language sql immutable set search_path to '' as $$
 select case when p_scores is null then p_payload else jsonb_set(p_payload,'{clubs}',
   (select jsonb_object_agg(t.key,t.value||jsonb_build_object(
      'score',p_scores->>t.key,'goals',p_scores->>t.key,
      'goalsAgainst',(select value from jsonb_each_text(p_scores) s where s.key<>t.key)))
    from jsonb_each(p_payload->'clubs') t)) end
$$;
revoke execute on function private.ea_verified_sport_score(jsonb,text,text) from public,anon,authenticated;
revoke execute on function private.ea_short_scoreless_restart(jsonb,text,text) from public,anon,authenticated;
revoke execute on function private.ea_apply_sport_score(jsonb,jsonb) from public,anon,authenticated;

-- The next well-played meeting is corroboration for a short restart,
-- not merely a second fixture against the same team.
create or replace view private.ea_countable_matches as
select m.id,m.club_id,m.period_id,m.ea_club_id,m.platform,m.match_id,m.match_type,m.played_at,
  case when pilot.club_id is not null and verified.scores is not null
     and not exists (
       select 1 from private.ea_history_matches later
       where later.club_id=m.club_id and later.ea_club_id=m.ea_club_id
         and later.platform=m.platform and later.match_type=m.match_type
         and later.played_at>m.played_at and later.played_at<=m.played_at+interval '35 minutes'
         and later.exclusion_reason is null
         and (later.payload->'clubs') ?& array(select jsonb_object_keys(case when jsonb_typeof(m.payload->'clubs')='object' then m.payload->'clubs' else '{}'::jsonb end))
         and exists (select 1 from jsonb_each(
           case when jsonb_typeof(later.payload->'players'->later.ea_club_id)='object'
           then later.payload->'players'->later.ea_club_id else '{}'::jsonb end) p
           where private.ea_stat_number(p.value->>'secondsPlayed')>=3600 and private.ea_stat_number(p.value->>'passattempts')>0)
     )
    then private.ea_apply_sport_score(m.payload,verified.scores)
    else private.ea_resolved_history_payload(m.payload,m.ea_club_id,m.match_type) end as payload,
  m.first_seen_at,m.updated_at,m.exclusion_reason
from private.ea_history_matches m
left join private.ea_score_resolution_pilot pilot on pilot.club_id=m.club_id
left join lateral (select case when pilot.club_id is not null
   then private.ea_verified_sport_score(m.payload,m.ea_club_id,m.match_type) end as scores) verified on true
where m.exclusion_reason is null
  and not (pilot.club_id is not null
    and private.ea_short_scoreless_restart(m.payload,m.ea_club_id,m.match_type)
    and exists (
       select 1 from private.ea_history_matches later
       where later.club_id=m.club_id and later.ea_club_id=m.ea_club_id
         and later.platform=m.platform and later.match_type=m.match_type
         and later.played_at>m.played_at and later.played_at<=m.played_at+interval '35 minutes'
         and later.exclusion_reason is null
         and (later.payload->'clubs') ?& array(select jsonb_object_keys(case when jsonb_typeof(m.payload->'clubs')='object' then m.payload->'clubs' else '{}'::jsonb end))
         and exists (select 1 from jsonb_each(
           case when jsonb_typeof(later.payload->'players'->later.ea_club_id)='object'
           then later.payload->'players'->later.ea_club_id else '{}'::jsonb end) p
           where private.ea_stat_number(p.value->>'secondsPlayed')>=3600 and private.ea_stat_number(p.value->>'passattempts')>0)
    ));
