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
alter table private.call_up_ea_reviews enable row level security;
alter table private.call_up_ea_matches enable row level security;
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
    select near.id from private.ea_countable_matches near
      where near.club_id=c.club_id and near.played_at>=c.starts_at-interval '1 hour'
        and near.played_at<c.ends_at+interval '1 hour' and near.played_at<=now()
    union
    select saved.match_id from private.call_up_ea_matches saved where saved.call_up_id=c.id
  ) relevant
  join private.ea_countable_matches m on m.id=relevant.id and m.club_id=c.club_id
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
    join private.ea_countable_matches m on m.id=link.match_id and m.club_id=p_club_id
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
          join private.ea_countable_matches m on m.id=link.match_id
          where link.call_up_id=c.id and m.club_id=p_club_id and m.ea_club_id=x.ea_club_id
            and m.platform=x.platform and m.match_type=x.match_type
        )
      order by c.starts_at desc,c.id desc limit 5
    ) ref
    join private.call_up_ea_matches link on link.call_up_id=ref.id
    join private.ea_countable_matches m on m.id=link.match_id and m.club_id=p_club_id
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
    select x.ea_club_id,x.platform,x.match_type,x.id as game,x.played_at,x.call_up_id,x.is_current,p.key as player,
      left(nullif(btrim(regexp_replace(p.value->>'playername','[[:cntrl:]]',' ','g')),''),60) as name,
      private.ea_stat_number(p.value->>'passesmade') as passes,
      private.ea_stat_number(p.value->>'passattempts') as attempts,
      private.ea_stat_number(p.value->>'goals') as goals,
      private.ea_stat_number(p.value->>'assists') as assists,
      private.ea_stat_number(p.value->>'secondsPlayed') as seconds
    from sources x
    cross join lateral jsonb_each(case when jsonb_typeof(x.payload->'players'->x.ea_club_id)='object'
      then x.payload->'players'->x.ea_club_id else '{}'::jsonb end) p
    where jsonb_typeof(p.value)='object' and p.key ~ '^[1-9][0-9]{0,24}$'
  ), participants as (
    select * from player_stats where passes>0 or goals>0 or assists>0 or seconds>0 or attempts>0
  ), passing as (
    select ea_club_id,platform,match_type,count(*) as player_entries,
      count(*) filter(where passes=trunc(passes) and passes>=0) as pass_entries,
      count(distinct game) filter(where passes=trunc(passes) and passes>=0) as matches_with_passes,
      sum(passes) filter(where passes=trunc(passes) and passes>=0) as completed_passes,
      count(*) filter(where passes=trunc(passes) and passes>=0 and attempts=trunc(attempts) and attempts>=passes) as pair_entries,
      count(distinct game) filter(where passes=trunc(passes) and passes>=0 and attempts=trunc(attempts) and attempts>=passes) as pair_matches,
      sum(passes) filter(where passes=trunc(passes) and passes>=0 and attempts=trunc(attempts) and attempts>=passes) as paired_passes,
      sum(attempts) filter(where passes=trunc(passes) and passes>=0 and attempts=trunc(attempts) and attempts>=passes) as paired_attempts
    from participants where is_current group by 1,2,3
  ), previous_passing as (
    -- Compare only paired EA observations from the same five-session cohort.
    -- A session with no positive attempt count is not evidence for a rate.
    select ea_club_id,platform,match_type,
      count(distinct call_up_id) as comparable_call_ups,
      count(distinct game) as comparable_matches,
      sum(passes) as completed,
      sum(attempts) as attempts
    from participants
    where not is_current and passes=trunc(passes) and passes>=0
      and attempts=trunc(attempts) and attempts>=passes and attempts>0
    group by 1,2,3
  ), contributions as (
    select ea_club_id,platform,match_type,player,
      (array_agg(name order by played_at desc,game desc) filter(where name is not null))[1] as name,
      sum(goals) filter(where goals=trunc(goals) and goals>=0) as goals,
      sum(assists) filter(where assists=trunc(assists) and assists>=0) as assists
    from participants where is_current group by 1,2,3,4
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'eaClubId',x.ea_club_id,'platform',x.platform,'mode',x.match_type,'matchCount',x.match_count,
    'scored',coalesce(r.scored,0),'wins',coalesce(r.wins,0),'draws',coalesce(r.draws,0),'losses',coalesce(r.losses,0),
    'goalsFor',r.goals_for,'goalsAgainst',r.goals_against,'previousCallUps',coalesce(r.previous_call_ups,0),
    'previousScored',coalesce(r.previous_scored,0),'previousGoalsFor',r.previous_goals_for,'previousGoalsAgainst',r.previous_goals_against,
    'playerEntries',coalesce(p.player_entries,0),'passEntries',coalesce(p.pass_entries,0),
    'matchesWithPasses',coalesce(p.matches_with_passes,0),'completedPasses',p.completed_passes,
    'passPairCoverage',jsonb_build_object('entries',coalesce(p.pair_entries,0),'matches',coalesce(p.pair_matches,0),'recordedAsMade',p.paired_passes,'attempts',p.paired_attempts),
    'previousPassPairCoverage',jsonb_build_object('callUps',coalesce(pp.comparable_call_ups,0),'matches',coalesce(pp.comparable_matches,0),'recordedAsMade',pp.completed,'attempts',pp.attempts),
    'highlights',coalesce(h.values,'[]'::jsonb)
  ) order by x.ea_club_id,x.platform,x.match_type),'[]'::jsonb)
  from cohorts x
  left join results_by_cohort r using(ea_club_id,platform,match_type)
  left join passing p using(ea_club_id,platform,match_type)
  left join previous_passing pp using(ea_club_id,platform,match_type)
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
  if not private.has_club_premium(p_club_id) then
    raise exception 'Club analytics require Premium' using errcode='42501';
  end if;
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
  'aiDraft',private.chronicle_ai_read(p_club_id,p_call_up_id),
  'chroniclePublished',exists(select 1 from private.club_chronicle_publications x where x.call_id=c.id),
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
  if not private.has_club_premium(p_club_id) then
    raise exception 'Club analytics require Premium' using errcode='42501';
  end if;
  perform 1 from public.clubs where id=p_club_id for update;
  perform private.require_admin(p_club_id);
  if not private.has_club_premium(p_club_id) then
    raise exception 'Club analytics require Premium' using errcode='42501';
  end if;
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

-- A captain's review always wins, including deliberately empty selections. For
-- unreviewed dates accept only canonical, in-window matches that cannot also
-- belong to another call; an out-of-window candidate triggers captain review.
create function private.chronicle_ai_matchset(p_club uuid,p_call uuid)
returns table(revision uuid,ids uuid[]) language sql stable set search_path='' as $$
  with reviewed as (select r.revision from private.call_up_ea_reviews r where r.call_up_id=p_call),
  options as (select * from private.call_up_ea_candidates(p_club,p_call)),
  picked as (
    select array_agg(o.id order by o.id) as ids from options o
    where case when exists(select 1 from reviewed) then o.selected else o.suggested end
  )
  select md5(array_to_string(picked.ids,','))::uuid,picked.ids
  from picked where cardinality(picked.ids) between 1 and 16 and (exists(select 1 from reviewed) or (
    not exists(select 1 from options where not suggested)
    and not exists (
      select 1 from options o join public.call_ups c on c.club_id=p_club and c.id<>p_call
      where c.status in ('open','closed') and o.played_at>=c.starts_at and o.played_at<c.ends_at
    )
  ))
$$;
revoke all on function private.chronicle_ai_matchset(uuid,uuid) from public,anon,authenticated,service_role;

create table private.club_chronicle_preferences (
  club_id uuid primary key references public.clubs(id) on delete cascade,
  publication text not null check(publication in ('manual','automatic')),
  editorial_notes text not null check(char_length(editorial_notes)<=600),
  version int not null check(version>0)
);
alter table private.club_chronicle_preferences enable row level security;
revoke all on private.club_chronicle_preferences from public,anon,authenticated,service_role;

create function public.read_club_chronicle_preferences(p_club_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  perform private.require_admin(p_club_id);
  if not private.has_club_premium(p_club_id) then
    raise exception 'Club analytics require Premium' using errcode='42501';
  end if;
  return coalesce((select jsonb_build_object('publication',p.publication,'notes',p.editorial_notes,'version',p.version)
    from private.club_chronicle_preferences p where p.club_id=p_club_id),
    jsonb_build_object('publication','manual','notes','','version',0));
end;
$$;
revoke all on function public.read_club_chronicle_preferences(uuid) from public,anon,authenticated;
grant execute on function public.read_club_chronicle_preferences(uuid) to authenticated;

create function public.save_club_chronicle_preferences(p_club_id uuid,p_publication text,p_notes text,p_version int)
returns jsonb language plpgsql security definer set search_path='' as $$
declare saved private.club_chronicle_preferences; notes text:=btrim(p_notes);
begin
  perform private.require_admin(p_club_id);
  if not private.has_club_premium(p_club_id) then
    raise exception 'Club analytics require Premium' using errcode='42501';
  end if;
  if p_publication is null or p_publication not in ('manual','automatic') or notes is null
    or char_length(notes)>600 or p_version is null or p_version<0
    or notes ~* '(https?://|www[.]|[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+|[0-9]{7,})'
  then raise exception 'Invalid chronicle preferences' using errcode='22023'; end if;
  -- Same-row updates for a club are serialized with the auto-publish decision.
  perform 1 from public.clubs where id=p_club_id for update;
  insert into private.club_chronicle_preferences as p(club_id,publication,editorial_notes,version)
    select p_club_id,p_publication,notes,1 where p_version=0
    on conflict(club_id) do nothing returning * into saved;
  if not found and p_version>0 then
    update private.club_chronicle_preferences p
    set publication=p_publication,editorial_notes=notes,version=p.version+1
    where p.club_id=p_club_id and p.version=p_version returning * into saved;
  end if;
  if saved.club_id is null then raise exception 'Preferences changed' using errcode='P0062'; end if;
  return jsonb_build_object('publication',saved.publication,'notes',saved.editorial_notes,'version',saved.version);
end;
$$;
revoke all on function public.save_club_chronicle_preferences(uuid,text,text,int) from public,anon,authenticated;
grant execute on function public.save_club_chronicle_preferences(uuid,text,text,int) to authenticated;

create table private.chronicle_ai_jobs (
  call_id uuid not null references public.call_ups(id) on delete cascade,
  revision uuid not null,
  evidence_hash text not null,
  preference_version int not null default 0,
  token uuid not null unique default pg_catalog.gen_random_uuid(),
  claimed_at timestamptz not null default clock_timestamp(),
  state text not null default 'claimed' check(state in ('claimed','draft','quota','failed')),
  draft jsonb,
  primary key(call_id,revision)
);
alter table private.chronicle_ai_jobs enable row level security;
revoke all on private.chronicle_ai_jobs from public,anon,authenticated,service_role;
create index chronicle_ai_jobs_claimed on private.chronicle_ai_jobs(claimed_at desc);

create function private.chronicle_ai_samples(p_club uuid,p_call uuid,p_ids uuid[])
returns jsonb language sql stable set search_path='' set timezone='UTC' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'playerKey',player.key,'displayName',left(player.value->>'playername',60),
    'archiveContext',m.ea_club_id||':'||m.platform,'scope',m.match_type,'position',player.value->>'pos',
    'matchId',m.id,'callId',p_call,'playedAt',m.played_at,
    'seconds',private.ea_stat_number(player.value->>'secondsPlayed'),
    'goals',private.ea_stat_number(player.value->>'goals'),'assists',private.ea_stat_number(player.value->>'assists'),
    'passesMade',private.ea_stat_number(player.value->>'passesmade'),
    'passesAttempted',private.ea_stat_number(player.value->>'passattempts')
  ) order by m.played_at,m.id,player.key),'[]'::jsonb)
  from private.ea_countable_matches m
  cross join lateral jsonb_each(case when jsonb_typeof(m.payload->'players'->m.ea_club_id)='object'
    then m.payload->'players'->m.ea_club_id else '{}'::jsonb end) player
  where m.club_id=p_club and m.id=any(p_ids) and player.key ~ '^[1-9][0-9]{0,24}$'
    and player.value->>'pos' in ('goalkeeper','defender','midfielder','forward')
    and private.ea_stat_number(player.value->>'secondsPlayed')>0
$$;
revoke all on function private.chronicle_ai_samples(uuid,uuid,uuid[]) from public,anon,authenticated,service_role;

-- Keep the match-set key for billing deduplication. Recompute this separate,
-- ordered fingerprint when accepting and reading a draft. Hash only the typed
-- evidence used by the narrator, never the full or volatile EA payload.
create function private.chronicle_ai_evidence(p_club uuid,p_call uuid,p_starts timestamptz,p_ids uuid[])
returns table(current_data jsonb,previous_data jsonb,evidence_hash text)
language sql stable set search_path='' as $$
  with current_sample as materialized (
    select private.chronicle_ai_samples(p_club,p_call,p_ids) as items
  ), subjects as (
    select j->>'playerKey' player,j->>'archiveContext' context,j->>'scope' mode,j->>'position' role,
      min((j->>'playedAt')::timestamptz) as first_played
    from current_sample cross join lateral jsonb_array_elements(items) j group by 1,2,3,4
  ), recent as materialized (
    select c.id,c.starts_at
    from public.call_ups c where c.club_id=p_club and c.status in ('open','closed')
      and c.ends_at<=p_starts and c.ends_at>p_starts-interval '60 days'
    order by c.starts_at desc,c.id desc limit 60
  ), comparable as (
    select r.id,r.starts_at,j,
      dense_rank() over(partition by b.player,b.context,b.mode,b.role order by r.starts_at desc,r.id desc) as rank
    from recent r cross join lateral private.chronicle_ai_matchset(p_club,r.id) m
    cross join lateral jsonb_array_elements(private.chronicle_ai_samples(p_club,r.id,m.ids)) j
    join subjects b on b.player=j->>'playerKey' and b.context=j->>'archiveContext'
      and b.mode=j->>'scope' and b.role=j->>'position' and (j->>'playedAt')::timestamptz<b.first_played
  ), historical as (
    select coalesce(jsonb_agg(j order by starts_at,id,j->>'playedAt',j->>'matchId',j->>'playerKey'),'[]'::jsonb) as items
    from comparable where rank<=5
  )
  select c.items,h.items,md5(jsonb_build_array(c.items,h.items)::text)
  from current_sample c cross join historical h
$$;
revoke all on function private.chronicle_ai_evidence(uuid,uuid,timestamptz,uuid[]) from public,anon,authenticated,service_role;

-- Closed by default. Launch only explicitly enabled clubs and only new
-- convocatorias at or after their cutoff. Keep a pilot manual at finish too.
create table private.club_chronicle_rollout (
  club_id uuid primary key references public.clubs(id) on delete cascade,
  enabled_from timestamptz not null,
  manual_only boolean not null default true
);
alter table private.club_chronicle_rollout enable row level security;
revoke all on private.club_chronicle_rollout from public,anon,authenticated,service_role;

create function public.claim_chronicle_ai()
returns jsonb language plpgsql security definer set search_path='' as $$
declare c record; e record; attempt uuid; pref private.club_chronicle_preferences;
begin
  if not pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtextextended('chronicle_ai_quota_v1',0)) then return null; end if;
  if (select count(*) from private.chronicle_ai_jobs j where j.claimed_at>=date_trunc('day',now(),'UTC'))>=25
    or exists(select 1 from private.chronicle_ai_jobs j where j.state='quota' and j.claimed_at>=date_trunc('day',now(),'UTC')) then
    return null;
  end if;
  for c in
    select s.id,s.club_id,s.starts_at,s.ends_at,s.status,m.revision,m.ids
    from public.call_ups s cross join lateral private.chronicle_ai_matchset(s.club_id,s.id) m
    where s.status in ('open','closed') and s.ends_at<=now()-interval '2 hours'
      and (s.ends_at>=now()-interval '36 hours' or (
        s.ends_at>=now()-interval '7 days' and exists(
          select 1 from private.call_up_ea_reviews r where r.call_up_id=s.id and r.reviewed_at>=now()-interval '36 hours'
        )
      ))
      and private.has_club_premium(s.club_id)
      and exists(select 1 from private.club_chronicle_rollout enabled
        where enabled.club_id=s.club_id and s.starts_at>=enabled.enabled_from)
      and not exists(select 1 from private.chronicle_ai_jobs j where j.call_id=s.id and j.revision=m.revision
        and not (j.state='quota' and j.claimed_at<date_trunc('day',now(),'UTC')))
    order by s.ends_at,s.id limit 10
  loop
    select * into e from private.chronicle_ai_evidence(c.club_id,c.id,c.starts_at,c.ids);
    if e.current_data='[]'::jsonb then continue; end if;
    select * into pref from private.club_chronicle_preferences where club_id=c.club_id;
    insert into private.chronicle_ai_jobs as j(call_id,revision,evidence_hash,preference_version)
      values(c.id,c.revision,e.evidence_hash,coalesce(pref.version,0))
      on conflict(call_id,revision) do update set token=excluded.token,claimed_at=excluded.claimed_at,
        evidence_hash=excluded.evidence_hash,preference_version=excluded.preference_version,state='claimed',draft=null
      where j.state='quota' and j.claimed_at<date_trunc('day',now(),'UTC') returning token into attempt;
    if attempt is null then continue; end if;
    return jsonb_build_object('token',attempt,'session',jsonb_build_object(
      'callId',c.id,'endsAt',c.ends_at,'status',c.status,'premium',true,'revision',c.revision,
      'current',e.current_data,'previous',e.previous_data,'editorialNotes',coalesce(pref.editorial_notes,'')));
  end loop;
  return null;
end;
$$;
revoke all on function public.claim_chronicle_ai() from public,anon,authenticated;
grant execute on function public.claim_chronicle_ai() to service_role;

create function public.finish_chronicle_ai(p_token uuid,p_state text,p_draft jsonb default null)
returns boolean language plpgsql security definer set search_path='' as $$
declare target_call uuid; target_club uuid; used_version int;
begin
  if p_state is null or p_state not in ('draft','failed','quota')
    or (p_state='draft' and (p_draft is null or jsonb_typeof(p_draft)<>'object' or octet_length(p_draft::text)>8192))
    or (p_state<>'draft' and p_draft is not null) then return false; end if;
  if p_state='draft' then
    select c.club_id into target_club from private.chronicle_ai_jobs j join public.call_ups c on c.id=j.call_id
      where j.token=p_token and j.state='claimed';
    if not found then return false; end if;
    perform 1 from public.clubs where id=target_club for update;
  end if;
  update private.chronicle_ai_jobs j set state=p_state,draft=p_draft
    from public.call_ups c
    where j.token=p_token and j.state='claimed' and j.call_id=c.id
      and (p_state<>'draft' or (c.status in ('open','closed') and private.has_club_premium(c.club_id)
        and exists(select 1 from private.chronicle_ai_matchset(c.club_id,c.id) m
          cross join lateral private.chronicle_ai_evidence(c.club_id,c.id,c.starts_at,m.ids) e
          where m.revision=j.revision and e.evidence_hash=j.evidence_hash)))
    returning j.call_id,j.preference_version into target_call,used_version;
  if not found then return false; end if;
  if p_state='draft' and exists(select 1 from private.club_chronicle_preferences p
      join private.club_chronicle_rollout enabled on enabled.club_id=p.club_id
      join public.call_ups c on c.club_id=p.club_id and c.id=target_call
      where p.club_id=target_club and p.version=used_version and p.publication='automatic'
        and not enabled.manual_only and c.starts_at>=enabled.enabled_from) then
    insert into private.club_chronicle_publications(call_id,body,published_by)
      values(target_call,private.render_chronicle(p_draft),null) on conflict (call_id) do nothing;
  end if;
  return true;
end;
$$;
revoke all on function public.finish_chronicle_ai(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.finish_chronicle_ai(uuid,text,jsonb) to service_role;

create function private.chronicle_ai_read(p_club uuid,p_call uuid)
returns jsonb language sql stable set search_path='' as $$
  select j.draft||jsonb_build_object('evidenceKey',j.evidence_hash) from public.call_ups c
    cross join lateral private.chronicle_ai_matchset(p_club,p_call) m
    join private.chronicle_ai_jobs j on j.call_id=c.id and j.revision=m.revision
    where c.club_id=p_club and c.id=p_call and c.status in ('open','closed') and j.state='draft'
      and exists(select 1 from private.chronicle_ai_evidence(c.club_id,c.id,c.starts_at,m.ids) e
        where e.evidence_hash=j.evidence_hash)
$$;
revoke all on function private.chronicle_ai_read(uuid,uuid) from public,anon,authenticated,service_role;
-- A compact Home preview. Use the same evidence check as the full report.
create function public.read_latest_club_chronicle(p_club_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare c record; report jsonb;
begin
  perform private.require_admin(p_club_id);
  if not private.has_club_premium(p_club_id) then
    raise exception 'Club analytics require Premium' using errcode='42501';
  end if;
  for c in
    select u.id,u.starts_at,u.timezone from public.call_ups u
      where u.club_id=p_club_id and u.status in ('open','closed')
        and u.ends_at<=now()-interval '2 hours'
        and exists(select 1 from private.chronicle_ai_jobs j where j.call_id=u.id and j.state='draft')
        and not exists(select 1 from private.club_chronicle_publications x where x.call_id=u.id)
      order by u.ends_at desc,u.id desc
  loop
    report:=private.chronicle_ai_read(p_club_id,c.id);
    if report is not null then
      return jsonb_build_object('callId',c.id,'startsAt',c.starts_at,'timezone',c.timezone,
        'headline',report->>'headline','excerpt',report#>>'{observations,0,text}');
    end if;
  end loop;
  return null;
end;
$$;
revoke all on function public.read_latest_club_chronicle(uuid) from public,anon,authenticated;
grant execute on function public.read_latest_club_chronicle(uuid) to authenticated;
-- Published text is the exact snapshot the captain approves, never a live AI draft.
create table private.club_chronicle_publications (
  call_id uuid primary key references public.call_ups(id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 4000),
  published_by uuid references auth.users(id) on delete set null,
  published_at timestamptz not null default now()
);
alter table private.club_chronicle_publications enable row level security;
revoke all on private.club_chronicle_publications from public,anon,authenticated,service_role;

create function private.render_chronicle(report jsonb) returns text language sql immutable set search_path='' as $$
  select concat_ws(E'\n\n', report->>'headline', string_agg(x.row->>'text',E'\n\n' order by x.ord))
    from jsonb_array_elements(report->'observations') with ordinality as x(row,ord)
$$;
revoke all on function private.render_chronicle(jsonb) from public,anon,authenticated,service_role;

create function public.publish_club_chronicle(p_club_id uuid,p_call_id uuid,p_evidence_key text)
returns text language plpgsql security definer set search_path='' as $$
declare report jsonb;
begin
  perform private.require_admin(p_club_id);
  if not private.has_club_premium(p_club_id) then
    raise exception 'Club analytics require Premium' using errcode='42501';
  end if;
  if not exists(select 1 from public.call_ups c where c.id=p_call_id and c.club_id=p_club_id
      and c.status in ('open','closed') and c.ends_at<=now()-interval '2 hours') then
    raise exception 'Call-up is not available for publication' using errcode='22023';
  end if;
  if exists(select 1 from private.club_chronicle_publications x where x.call_id=p_call_id) then
    return 'already_published';
  end if;
  report:=private.chronicle_ai_read(p_club_id,p_call_id);
  if report is null or p_evidence_key is null or (report->>'evidenceKey') is distinct from p_evidence_key then
    return 'source_changed';
  end if;
  -- The app cannot submit prose: copy exactly what the captain reviewed.
  -- The primary key is the arbiter across independent concurrent transactions.
  insert into private.club_chronicle_publications(call_id,body,published_by)
    values(p_call_id,private.render_chronicle(report),auth.uid()) on conflict (call_id) do nothing;
  if found then return 'published'; end if;
  return 'already_published';
end;
$$;
revoke all on function public.publish_club_chronicle(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.publish_club_chronicle(uuid,uuid,text) to authenticated;

create function public.read_latest_published_club_chronicle(p_club_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not private.is_member(p_club_id) or not private.has_club_premium(p_club_id) then
    raise exception 'Not authorized' using errcode='42501';
  end if;
  return (select jsonb_build_object('callId',c.id,'startsAt',c.starts_at,'timezone',c.timezone,'body',x.body)
    from private.club_chronicle_publications x join public.call_ups c on c.id=x.call_id
    where c.club_id=p_club_id and c.status in ('open','closed') and c.ends_at<=now()
    order by c.ends_at desc,c.id desc limit 1);
end;
$$;
revoke all on function public.read_latest_published_club_chronicle(uuid) from public,anon,authenticated;
grant execute on function public.read_latest_published_club_chronicle(uuid) to authenticated;
create function public.list_published_club_chronicles(p_club_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not private.is_member(p_club_id) or not private.has_club_premium(p_club_id) then
    raise exception 'Not authorized' using errcode='42501';
  end if;
  return coalesce((select jsonb_agg(r.entry order by r.ends_at desc,r.id desc)
    from (
      select c.id,c.ends_at,jsonb_build_object('callId',c.id,'startsAt',c.starts_at,
        'timezone',c.timezone,'body',x.body) as entry
      from private.club_chronicle_publications x join public.call_ups c on c.id=x.call_id
      where c.club_id=p_club_id and c.status in ('open','closed') and c.ends_at<=now()
      order by c.ends_at desc,c.id desc limit 20
    ) r),'[]'::jsonb);
end;
$$;
revoke all on function public.list_published_club_chronicles(uuid) from public,anon,authenticated;
grant execute on function public.list_published_club_chronicles(uuid) to authenticated;
notify pgrst,'reload schema';
commit;
