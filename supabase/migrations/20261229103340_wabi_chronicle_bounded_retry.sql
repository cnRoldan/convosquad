-- Allow one bounded retry of an unpublished failed chronicle for Wabi Sabi only.
-- Preserve the first claim time and count failed retries against the daily guard.
alter table private.chronicle_ai_jobs
  add column if not exists retry_count integer not null default 0 check (retry_count between 0 and 1),
  add column if not exists first_claimed_at timestamptz;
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
        s.ends_at>=now()-interval '7 days' and exists(
          select 1 from private.call_up_ea_reviews r where r.call_up_id=s.id and r.reviewed_at>=now()-interval '36 hours'
        )
      ))
      and private.has_club_premium(s.club_id)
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
