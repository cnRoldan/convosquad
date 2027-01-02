-- Preserve manual selection revisions and publication guards while retaining the Wabi video/score pilot.
-- Re-selecting an earlier set creates a new job, never resurrects its discarded draft.
-- Previous revisions remain identical when no manual generation was assigned.
begin;
CREATE OR REPLACE FUNCTION private.chronicle_ai_base_matchset(p_club uuid, p_call uuid)
 RETURNS TABLE(revision uuid, ids uuid[])
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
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
  )) || coalesce((
    select '|sport-score:'||md5(jsonb_agg(jsonb_build_object('id',m.id,'scores',(select jsonb_object_agg(t.key,t.value->>'goals') from jsonb_each(m.payload->'clubs') t)) order by m.id)::text)
    from private.ea_countable_matches m join private.ea_history_matches raw on raw.id=m.id
    where m.id=any(picked.ids) and m.club_id=p_club and exists(select 1 from private.ea_score_resolution_pilot p where p.club_id=p_club)
      and (m.payload->'clubs') is distinct from (private.ea_resolved_history_payload(raw.payload,raw.ea_club_id,raw.match_type)->'clubs')
    having count(*)>0
  ),''))::uuid,picked.ids
  from (select ids from legacy union all select ids from extended) picked
  where cardinality(picked.ids) between 1 and 16
$function$;
CREATE OR REPLACE FUNCTION private.chronicle_ai_read(p_club uuid, p_call uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select j.draft||jsonb_build_object('evidenceKey',case when exists(select 1 from private.call_up_ea_reviews r where r.call_up_id=p_call and r.chronicle_generation is not null)
      then md5(j.evidence_hash||':'||j.token::text)
      when j.revision=b.revision then j.evidence_hash else md5(j.evidence_hash||':'||j.revision::text) end) from public.call_ups c
    cross join lateral private.chronicle_ai_matchset(p_club,p_call) m
    cross join lateral private.chronicle_ai_base_matchset(p_club,p_call) b
    join private.chronicle_ai_jobs j on j.call_id=c.id and (j.revision=m.revision or
      (p_club='48cd1cb9-52e7-4486-aa75-15479d2c407f'::uuid and m.revision<>b.revision and j.revision=b.revision))
    where c.club_id=p_club and c.id=p_call and c.status in ('open','closed') and j.state='draft'
      and private.chronicle_job_hash(c.club_id,c.id,c.starts_at,m.ids,j.evidence_version)=j.evidence_hash
    order by (j.revision=m.revision) desc limit 1
$function$;
CREATE OR REPLACE FUNCTION public.claim_chronicle_ai()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c record; e record; attempt uuid; pref private.club_chronicle_preferences;
begin
  if not pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtextextended('chronicle_ai_quota_v1',0)) then return null; end if;
  if (select coalesce(sum(1+j.retry_count),0) from private.chronicle_ai_jobs j where j.claimed_at>=date_trunc('day',now(),'UTC'))>=25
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
      and private.has_club_premium(s.club_id)
      and not exists(select 1 from private.club_chronicle_publications p where p.call_id=s.id)
      and exists(select 1 from private.club_chronicle_rollout enabled
        where enabled.club_id=s.club_id and s.starts_at>=enabled.enabled_from)
      and not exists(select 1 from private.chronicle_ai_jobs j where j.call_id=s.id and j.revision=m.revision
        and not ((j.state='quota' and j.claimed_at<date_trunc('day',now(),'UTC')) or (j.state='failed' and j.retry_count=0 and j.claimed_at>=now()-interval '36 hours'
          and s.club_id='48cd1cb9-52e7-4486-aa75-15479d2c407f'::uuid
          and not exists(select 1 from private.club_chronicle_publications p where p.call_id=s.id))))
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
        evidence_hash=excluded.evidence_hash,preference_version=excluded.preference_version,evidence_version=excluded.evidence_version,state='claimed',draft=null,
        retry_count=case when j.state='failed' then j.retry_count+1 else j.retry_count end,
        first_claimed_at=case when j.state='failed' then coalesce(j.first_claimed_at,j.claimed_at) else j.first_claimed_at end
      where (j.state='quota' and j.claimed_at<date_trunc('day',now(),'UTC')) or (j.state='failed' and j.retry_count=0 and j.claimed_at>=now()-interval '36 hours'
          and c.club_id='48cd1cb9-52e7-4486-aa75-15479d2c407f'::uuid
          and not exists(select 1 from private.club_chronicle_publications p where p.call_id=c.id)) returning token into attempt;
    if attempt is null then continue; end if;
    return jsonb_build_object('token',attempt,'clubId',c.club_id,'session',jsonb_build_object(
      'callId',c.id,'startsAt',c.starts_at,'endsAt',c.ends_at,'status',c.status,'premium',true,'revision',c.revision,
      'current',e.current_data,'previous',e.previous_data,'editorialNotes',coalesce(pref.editorial_notes,'')));
  end loop;
  return null;
end;
$function$;
commit;
