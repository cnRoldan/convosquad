begin;

create table private.call_up_ea_reviews (
  call_up_id uuid primary key references public.call_ups(id) on delete cascade,
  revision uuid not null,
  reviewed_at timestamptz not null default now()
);
create table private.call_up_ea_matches (
  match_id uuid primary key references private.ea_history_matches(id) on delete cascade,
  call_up_id uuid not null references private.call_up_ea_reviews(call_up_id) on delete cascade
);
create index call_up_ea_matches_call on private.call_up_ea_matches(call_up_id);
create index ea_history_matches_club_played_at on private.ea_history_matches(club_id,played_at desc);
revoke all on private.call_up_ea_reviews,private.call_up_ea_matches from public,anon,authenticated,service_role;

-- Both entry points use the same rule, based on saved instants rather than
-- local calendar days. The extra hour on either side is for captain review only.
create function private.call_up_ea_candidates(p_club_id uuid,p_call_up_id uuid)
returns table(id uuid,played_at timestamptz,match_type text,suggested boolean,selected boolean,
              opponent text,goals_for numeric,goals_against numeric)
language sql stable set search_path='' as $$
  select m.id,m.played_at,m.match_type,
         m.played_at>=c.starts_at and m.played_at<c.ends_at,l.call_up_id is not null,
         coalesce(nullif(o.data#>>'{details,name}',''),nullif(o.data->>'name','')),
         private.ea_stat_number(coalesce(m.payload->'clubs'->m.ea_club_id->>'score',m.payload->'clubs'->m.ea_club_id->>'goals')),
         private.ea_stat_number(coalesce(o.data->>'score',o.data->>'goals'))
  from public.call_ups c
  cross join lateral (
    select near.id from private.ea_history_matches near
      where near.club_id=c.club_id and near.played_at>=c.starts_at-interval '1 hour'
        and near.played_at<c.ends_at+interval '1 hour' and near.played_at<=now()
    union
    select saved.match_id from private.call_up_ea_matches saved where saved.call_up_id=c.id
  ) relevant
  join private.ea_history_matches m on m.id=relevant.id and m.club_id=c.club_id
  join private.ea_history_periods p on p.id=m.period_id and p.club_id=c.club_id
    and m.played_at>=date_trunc('second',p.began_at) and (p.ended_at is null or m.played_at<p.ended_at)
  left join private.call_up_ea_matches l on l.match_id=m.id
  left join lateral (select x.value as data from jsonb_each(
    case when jsonb_typeof(m.payload->'clubs')='object' then m.payload->'clubs' else '{}'::jsonb end
  ) x where x.key<>m.ea_club_id order by x.key limit 1) o on true
  where c.id=p_call_up_id and c.club_id=p_club_id
    and coalesce(l.call_up_id,c.id)=c.id
$$;
revoke all on function private.call_up_ea_candidates(uuid,uuid) from public,anon,authenticated,service_role;

-- Return only aggregates, never match payloads or player IDs. Historical
-- reference cohorts are per EA identity/platform and per competition mode.
create function private.call_up_ea_chronicle(p_club_id uuid,p_call_up_id uuid)
returns jsonb language sql stable set search_path='' as $$
  with target as (
    select c.starts_at from public.call_ups c
      where c.id=p_call_up_id and c.club_id=p_club_id
  ), selected as (
    select m.id,m.ea_club_id,m.platform,m.match_type,m.payload,m.played_at
    from private.call_up_ea_matches link
    join private.ea_history_matches m on m.id=link.match_id and m.club_id=p_club_id
    where link.call_up_id=p_call_up_id
  ), cohorts as (
    select ea_club_id,platform,match_type,count(*) as match_count from selected group by 1,2,3
  ), sources as (
    select m.*,p_call_up_id as call_up_id,true as is_current from selected m
    union all
    select m.id,m.ea_club_id,m.platform,m.match_type,m.payload,m.played_at,ref.id,false
    from cohorts x cross join target t
    cross join lateral (
      select c.id
      from public.call_ups c
      where c.club_id=p_club_id and c.status in ('open','closed') and c.ends_at<=t.starts_at
        and exists (
          select 1 from private.call_up_ea_matches link
          join private.ea_history_matches m on m.id=link.match_id
          where link.call_up_id=c.id and m.club_id=p_club_id and m.ea_club_id=x.ea_club_id
            and m.platform=x.platform and m.match_type=x.match_type
        )
      order by c.starts_at desc,c.id desc limit 5
    ) ref
    join private.call_up_ea_matches link on link.call_up_id=ref.id
    join private.ea_history_matches m on m.id=link.match_id and m.club_id=p_club_id
      and m.ea_club_id=x.ea_club_id and m.platform=x.platform and m.match_type=x.match_type
  ), result_raw as (
    select x.*,
      private.ea_stat_number(coalesce(x.payload->'clubs'->x.ea_club_id->>'score',x.payload->'clubs'->x.ea_club_id->>'goals')) as gf,
      private.ea_stat_number(coalesce(o.data->>'score',o.data->>'goals')) as ga
    from sources x
    left join lateral (
      select rival.value as data
      from jsonb_each(case when jsonb_typeof(x.payload->'clubs')='object' then x.payload->'clubs' else '{}'::jsonb end) rival
      where rival.key<>x.ea_club_id order by rival.key limit 1
    ) o on jsonb_typeof(x.payload->'clubs')='object'
      and (select count(*)=2 from jsonb_object_keys(case when jsonb_typeof(x.payload->'clubs')='object' then x.payload->'clubs' else '{}'::jsonb end))
  ), results as (
    select * from result_raw where gf=trunc(gf) and ga=trunc(ga) and gf>=0 and ga>=0
  ), results_by_cohort as (
    select ea_club_id,platform,match_type,
      count(*) filter(where is_current) as scored,
      count(*) filter(where is_current and gf>ga) as wins,
      count(*) filter(where is_current and gf=ga) as draws,
      count(*) filter(where is_current and gf<ga) as losses,
      sum(gf) filter(where is_current) as goals_for,
      sum(ga) filter(where is_current) as goals_against,
      count(distinct call_up_id) filter(where not is_current) as previous_call_ups,
      count(*) filter(where not is_current) as previous_scored,
      sum(gf) filter(where not is_current) as previous_goals_for,
      sum(ga) filter(where not is_current) as previous_goals_against
    from results group by 1,2,3
  ), player_stats as (
    select x.ea_club_id,x.platform,x.match_type,x.id as game,x.played_at,p.key as player,
      left(nullif(btrim(regexp_replace(p.value->>'playername','[[:cntrl:]]',' ','g')),''),60) as name,
      private.ea_stat_number(p.value->>'passesmade') as passes,
      private.ea_stat_number(p.value->>'passattempts') as pass_attempts,
      private.ea_stat_number(p.value->>'goals') as goals,
      private.ea_stat_number(p.value->>'assists') as assists,
      private.ea_stat_number(p.value->>'secondsPlayed') as seconds
    from selected x
    cross join lateral jsonb_each(case when jsonb_typeof(x.payload->'players'->x.ea_club_id)='object'
      then x.payload->'players'->x.ea_club_id else '{}'::jsonb end) p
    where jsonb_typeof(p.value)='object' and p.key ~ '^[1-9][0-9]{0,24}$'
  ), participants as (
    select *,passes=trunc(passes) and passes>=0 and pass_attempts=trunc(pass_attempts)
      and pass_attempts>=passes as valid_pass_pair
    from player_stats where passes>0 or pass_attempts>0 or goals>0 or assists>0 or seconds>0
  ), passing as (
    select ea_club_id,platform,match_type,count(*) as player_entries,
      count(*) filter(where passes=trunc(passes) and passes>=0) as pass_entries,
      count(distinct game) filter(where passes=trunc(passes) and passes>=0) as matches_with_passes,
      sum(passes) filter(where passes=trunc(passes) and passes>=0) as completed_passes,
      count(*) filter(where valid_pass_pair) as paired_entries,
      count(distinct game) filter(where valid_pass_pair) as paired_matches,
      sum(pass_attempts) filter(where valid_pass_pair) as paired_attempts,
      sum(passes) filter(where valid_pass_pair) as paired_made
    from participants group by 1,2,3
  ), contributions as (
    select ea_club_id,platform,match_type,player,
      (array_agg(name order by played_at desc,game desc) filter(where name is not null))[1] as name,
      sum(goals) filter(where goals=trunc(goals) and goals>=0) as goals,
      sum(assists) filter(where assists=trunc(assists) and assists>=0) as assists
    from participants group by 1,2,3,4
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'eaClubId',x.ea_club_id,'platform',x.platform,'mode',x.match_type,'matchCount',x.match_count,
    'scored',coalesce(r.scored,0),'wins',coalesce(r.wins,0),'draws',coalesce(r.draws,0),'losses',coalesce(r.losses,0),
    'goalsFor',r.goals_for,'goalsAgainst',r.goals_against,'previousCallUps',coalesce(r.previous_call_ups,0),
    'previousScored',coalesce(r.previous_scored,0),'previousGoalsFor',r.previous_goals_for,'previousGoalsAgainst',r.previous_goals_against,
    'playerEntries',coalesce(p.player_entries,0),'passEntries',coalesce(p.pass_entries,0),
    'matchesWithPasses',coalesce(p.matches_with_passes,0),'completedPasses',p.completed_passes,
    -- Coverage diagnostics, not a claim about failed passes or team possession.
    'passPairCoverage',jsonb_build_object('entries',coalesce(p.paired_entries,0),'matches',coalesce(p.paired_matches,0),
      'attempts',p.paired_attempts,'recordedAsMade',p.paired_made),
    'highlights',coalesce(h.values,'[]'::jsonb)
  ) order by x.ea_club_id,x.platform,x.match_type),'[]'::jsonb)
  from cohorts x
  left join results_by_cohort r using(ea_club_id,platform,match_type)
  left join passing p using(ea_club_id,platform,match_type)
  left join lateral (
    select jsonb_agg(jsonb_build_object('name',a.name,'goals',a.goals,'assists',a.assists) order by a.position) as values
    from (
      select c.*,row_number() over(order by coalesce(c.goals,0)+coalesce(c.assists,0) desc,c.name,c.player) as position
      from contributions c where c.ea_club_id=x.ea_club_id and c.platform=x.platform and c.match_type=x.match_type
        and c.name is not null and coalesce(c.goals,0)+coalesce(c.assists,0)>0
      order by position limit 3
    ) a
  ) h on true
$$;
revoke all on function private.call_up_ea_chronicle(uuid,uuid) from public,anon,authenticated,service_role;

create function public.read_call_up_ea_review(p_club_id uuid,p_call_up_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare c public.call_ups; v_revision uuid;
begin
  perform private.require_admin(p_club_id);
  select * into c from public.call_ups where id=p_call_up_id and club_id=p_club_id;
  if not found or c.status not in ('open','closed') or c.ends_at>now() then
    raise exception 'Call-up is not available for match review' using errcode='22023';
  end if;
  select revision into v_revision from private.call_up_ea_reviews where call_up_id=c.id;
  return jsonb_build_object('revision',v_revision,'matches',coalesce((
    select jsonb_agg(to_jsonb(x) order by x.played_at,x.id) from
      (select * from private.call_up_ea_candidates(p_club_id,p_call_up_id)
       order by selected desc,suggested desc,played_at,id limit 64) x
  ),'[]'::jsonb),
  'truncated',(select count(*)>64 from private.call_up_ea_candidates(p_club_id,p_call_up_id)),
  'chronicle',case when v_revision is null then '[]'::jsonb else private.call_up_ea_chronicle(p_club_id,p_call_up_id) end,
  'hasCoverage',exists(
    select 1 from private.ea_history_periods p where p.club_id=p_club_id
      and p.began_at<c.ends_at and (p.ended_at is null or p.ended_at>c.starts_at)
  ));
end;
$$;
revoke all on function public.read_call_up_ea_review(uuid,uuid) from public,anon,authenticated;
grant execute on function public.read_call_up_ea_review(uuid,uuid) to authenticated;

create function public.save_call_up_ea_review(
  p_club_id uuid,p_call_up_id uuid,p_match_ids uuid[],p_expected_revision uuid default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare c public.call_ups; v_revision uuid;
begin
  perform private.require_admin(p_club_id);
  perform 1 from public.clubs where id=p_club_id for update;
  perform private.require_admin(p_club_id);
  select * into c from public.call_ups where id=p_call_up_id and club_id=p_club_id for update;
  if not found or c.status not in ('open','closed') or c.ends_at>now() then
    raise exception 'Call-up is not available for match review' using errcode='22023';
  end if;
  select revision into v_revision from private.call_up_ea_reviews where call_up_id=c.id;
  if v_revision is distinct from p_expected_revision then
    raise exception 'The match review has changed' using errcode='P0060';
  end if;
  if p_match_ids is null or cardinality(p_match_ids)>64 or
    (select count(*) from private.call_up_ea_candidates(p_club_id,p_call_up_id) m where m.id=any(p_match_ids))<>cardinality(p_match_ids) then
    raise exception 'One or more EA matches are no longer available' using errcode='P0061';
  end if;
  insert into private.call_up_ea_reviews(call_up_id,revision) values(c.id,pg_catalog.gen_random_uuid())
    on conflict(call_up_id) do update set revision=excluded.revision,reviewed_at=now();
  delete from private.call_up_ea_matches where call_up_id=c.id;
  insert into private.call_up_ea_matches(match_id,call_up_id) select distinct unnest(p_match_ids),c.id;
  return public.read_call_up_ea_review(p_club_id,p_call_up_id);
end;
$$;
revoke all on function public.save_call_up_ea_review(uuid,uuid,uuid[],uuid) from public,anon,authenticated;
grant execute on function public.save_call_up_ea_review(uuid,uuid,uuid[],uuid) to authenticated;
notify pgrst,'reload schema';
commit;
