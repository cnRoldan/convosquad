begin;

-- Wait five hours from kick-off, and never start while the call-up is ongoing.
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
        s.ends_at>=now()-interval '7 days' and exists(
          select 1 from private.call_up_ea_reviews r where r.call_up_id=s.id and r.reviewed_at>=now()-interval '36 hours'
        )
      ))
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

create or replace function public.read_latest_club_chronicle(p_club_id uuid)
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
        and u.ends_at<=now() and u.starts_at<=now()-interval '5 hours'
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

create or replace function public.publish_club_chronicle(p_club_id uuid,p_call_id uuid,p_evidence_key text)
returns text language plpgsql security definer set search_path='' as $$
declare report jsonb;
begin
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

commit;
