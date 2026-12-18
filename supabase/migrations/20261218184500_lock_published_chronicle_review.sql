begin;

alter table private.call_up_ea_reviews add column chronicle_generation uuid,
  add column chronicle_manual_replacement boolean not null default false;

create or replace function private.chronicle_ai_matchset(p_club uuid,p_call uuid)
returns table(revision uuid,ids uuid[]) language sql stable set search_path='' as $$
  with session as (
    select c.*, c.starts_at>=timestamptz '2026-12-13 20:50:00+00' as extended
    from public.call_ups c where c.id=p_call and c.club_id=p_club
  ), reviewed as (
    select 1 from private.call_up_ea_reviews r where r.call_up_id=p_call
  ), legacy_options as (
    select m.* from session s cross join lateral private.call_up_ea_candidates(p_club,p_call) m
    where not s.extended and m.played_at>=s.starts_at
  ), legacy as (
    select array_agg(o.id order by o.id) as ids from legacy_options o
    where (case when exists(select 1 from reviewed) then o.selected else o.suggested end)
      and (exists(select 1 from reviewed) or (
        not exists(select 1 from legacy_options x where not x.suggested)
        and not exists(select 1 from legacy_options x join public.call_ups c
          on c.club_id=p_club and c.id<>p_call where c.status in ('open','closed')
          and x.played_at>=c.starts_at and x.played_at<c.ends_at)
      ))
  ), extended as (
    select array_agg(m.id order by m.id) as ids
    from session s
    join private.ea_countable_matches m on m.club_id=s.club_id
      and m.played_at>=s.starts_at and m.played_at<=s.ends_at+interval '2 hours'
    join private.ea_history_periods p on p.id=m.period_id and p.club_id=s.club_id
      and m.played_at>=date_trunc('second',p.began_at)
      and (p.ended_at is null or m.played_at<p.ended_at)
    left join private.call_up_ea_matches a on a.match_id=m.id
    where s.extended and s.ends_at+interval '2 hours'<=now()
      and (case when exists(select 1 from reviewed) then a.call_up_id=s.id
        else coalesce(a.call_up_id,s.id)=s.id
          -- A later call-up takes precedence over the earlier one's extra time.
          and not exists(select 1 from public.call_ups later where later.club_id=s.club_id
            and later.status in ('open','closed') and (later.starts_at,later.id)>(s.starts_at,s.id)
            and later.starts_at<=m.played_at and m.played_at<=later.ends_at+interval '2 hours')
        end)
  )
  select md5(concat_ws(':',array_to_string(picked.ids,','),(
    select r.chronicle_generation::text from private.call_up_ea_reviews r where r.call_up_id=p_call
  )))::uuid,picked.ids
  from (select ids from legacy union all select ids from extended) picked
  where cardinality(picked.ids) between 1 and 16
$$;

create or replace function private.chronicle_ai_read(p_club uuid,p_call uuid)
returns jsonb language sql stable set search_path='' as $$
  select j.draft||jsonb_build_object('evidenceKey',
    case when exists(select 1 from private.call_up_ea_reviews r where r.call_up_id=p_call and r.chronicle_generation is not null)
      then md5(j.evidence_hash||':'||j.token::text) else j.evidence_hash end) from public.call_ups c
    cross join lateral private.chronicle_ai_matchset(p_club,p_call) m
    join private.chronicle_ai_jobs j on j.call_id=c.id and j.revision=m.revision
    where c.club_id=p_club and c.id=p_call and c.status in ('open','closed') and j.state='draft'
      and private.chronicle_job_hash(c.club_id,c.id,c.starts_at,m.ids,j.evidence_version)=j.evidence_hash
$$;

create or replace function public.save_call_up_ea_review(
  p_club_id uuid,p_call_up_id uuid,p_match_ids uuid[],p_expected_revision uuid default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare c public.call_ups; v_revision uuid; v_previous_job uuid; v_previous_ids uuid[]; v_next_ids uuid[]; v_new_revision uuid;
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
  if exists(select 1 from private.club_chronicle_publications x where x.call_id=c.id) then
    raise exception 'Published chronicles cannot change their match selection' using errcode='P0065';
  end if;
  select revision into v_revision from private.call_up_ea_reviews where call_up_id=c.id;
  if v_revision is distinct from p_expected_revision then
    raise exception 'The match review has changed' using errcode='P0060';
  end if;
  if p_match_ids is null or cardinality(p_match_ids)>64 or
    (select count(*) from private.call_up_ea_candidates(p_club_id,p_call_up_id) m where m.id=any(p_match_ids))<>cardinality(p_match_ids) then
    raise exception 'One or more EA matches are no longer available' using errcode='P0061';
  end if;
  select m.revision,m.ids into v_previous_job,v_previous_ids
    from private.chronicle_ai_matchset(p_club_id,c.id) m;
  insert into private.call_up_ea_reviews(call_up_id,revision) values(c.id,pg_catalog.gen_random_uuid())
    on conflict(call_up_id) do update set revision=excluded.revision,reviewed_at=now()
    returning revision into v_new_revision;
  delete from private.call_up_ea_matches where call_up_id=c.id;
  insert into private.call_up_ea_matches(match_id,call_up_id) select distinct unnest(p_match_ids),c.id;
  select m.ids into v_next_ids from private.chronicle_ai_matchset(p_club_id,c.id) m;
  if v_previous_ids is distinct from v_next_ids then
    -- A→B→A must generate again, not revive the first A. Keep quota accounting.
    update private.call_up_ea_reviews r
      set chronicle_generation=v_new_revision,
        chronicle_manual_replacement=r.chronicle_manual_replacement or exists(
          select 1 from private.chronicle_ai_jobs j where j.call_id=c.id and j.revision=v_previous_job and j.state='draft')
      where r.call_up_id=c.id;
    update private.chronicle_ai_jobs set state='failed',draft=null
      where call_id=c.id and revision=v_previous_job and state in ('draft','claimed');
  end if;
  return public.read_call_up_ea_review(p_club_id,p_call_up_id);
end;
$$;

create or replace function public.publish_club_chronicle(p_club_id uuid,p_call_id uuid,p_evidence_key text)
returns text language plpgsql security definer set search_path='' as $$
declare report jsonb;
begin
  perform private.require_admin(p_club_id);
  -- Serialize with review saves and the worker's automatic publication.
  perform 1 from public.clubs where id=p_club_id for update;
  perform private.require_admin(p_club_id);
  if not private.has_club_premium(p_club_id) then
    raise exception 'Club analytics require Premium' using errcode='42501';
  end if;
  if not exists(select 1 from public.call_ups c where c.id=p_call_id and c.club_id=p_club_id
      and c.status in ('open','closed') and c.ends_at<=now() and c.starts_at<=now()-interval '5 hours') then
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

create or replace function public.claim_chronicle_ai()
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
    where s.status in ('open','closed') and s.starts_at<=now()-interval '5 hours' and s.ends_at<=now()
      and (s.ends_at>=now()-interval '36 hours' or (
        exists(
          select 1 from private.call_up_ea_reviews r where r.call_up_id=s.id and r.reviewed_at>=now()-interval '36 hours'
            and (r.chronicle_manual_replacement or s.ends_at>=now()-interval '7 days')
        )
      ))
      and not exists(select 1 from private.club_chronicle_publications x where x.call_id=s.id)
      and private.has_club_premium(s.club_id)
      and exists(select 1 from private.club_chronicle_rollout enabled
        where enabled.club_id=s.club_id and s.starts_at>=enabled.enabled_from)
      and not exists(select 1 from private.chronicle_ai_jobs j where j.call_id=s.id and j.revision=m.revision
        and not (j.state='quota' and j.claimed_at<date_trunc('day',now(),'UTC')))
      -- Exclude incomplete EA imports before the candidate limit. Reuse the
      -- canonical current sample, not the historical comparison or its hash.
      -- No job row is reserved; a late player import can make the call eligible.
      and private.chronicle_ai_samples(s.club_id,s.id,m.ids)<>'[]'::jsonb
    order by s.ends_at,s.id limit 10
  loop
    select * into e from private.chronicle_ai_evidence_v2(c.club_id,c.id,c.starts_at,c.ids);
    if e.current_data='[]'::jsonb then continue; end if;
    select * into pref from private.club_chronicle_preferences where club_id=c.club_id;
    insert into private.chronicle_ai_jobs as j(call_id,revision,evidence_hash,preference_version,evidence_version)
      values(c.id,c.revision,e.evidence_hash,coalesce(pref.version,0),2)
      on conflict(call_id,revision) do update set token=excluded.token,claimed_at=excluded.claimed_at,
        evidence_hash=excluded.evidence_hash,preference_version=excluded.preference_version,evidence_version=excluded.evidence_version,state='claimed',draft=null
      where j.state='quota' and j.claimed_at<date_trunc('day',now(),'UTC') returning token into attempt;
    if attempt is null then continue; end if;
    return jsonb_build_object('token',attempt,'session',jsonb_build_object(
      'callId',c.id,'startsAt',c.starts_at,'endsAt',c.ends_at,'status',c.status,'premium',true,'revision',c.revision,
      'current',e.current_data,'previous',e.previous_data,'editorialNotes',coalesce(pref.editorial_notes,'')));
  end loop;
  return null;
end;
$$;

create or replace function public.finish_chronicle_ai(p_token uuid,p_state text,p_draft jsonb default null)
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
          where m.revision=j.revision and private.chronicle_job_hash(c.club_id,c.id,c.starts_at,m.ids,j.evidence_version)=j.evidence_hash)))
    returning j.call_id,j.preference_version into target_call,used_version;
  if not found then return false; end if;
  if p_state='draft'
    and not exists(select 1 from private.call_up_ea_reviews r where r.call_up_id=target_call and r.chronicle_manual_replacement)
    and exists(select 1 from private.club_chronicle_preferences p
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

commit;
