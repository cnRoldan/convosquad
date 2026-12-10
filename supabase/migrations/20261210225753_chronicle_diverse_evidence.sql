begin;

-- Keep existing private drafts on their original evidence fingerprint.
alter table private.chronicle_ai_jobs add column evidence_version smallint not null default 1 check(evidence_version in (1,2));

create function private.chronicle_ai_samples_v2(p_club uuid,p_call uuid,p_ids uuid[])
returns jsonb language sql stable set search_path='' set timezone='UTC' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'playerKey',player.key,'displayName',left(player.value->>'playername',60),
    'archiveContext',m.ea_club_id||':'||m.platform,'scope',m.match_type,'position',player.value->>'pos',
    'matchId',m.id,'callId',p_call,'playedAt',m.played_at,
    'seconds',private.ea_stat_number(player.value->>'secondsPlayed'),
    'goals',private.ea_stat_number(player.value->>'goals'),'assists',private.ea_stat_number(player.value->>'assists'),
    'passesMade',private.ea_stat_number(player.value->>'passesmade'),
    'passesAttempted',private.ea_stat_number(player.value->>'passattempts'),
    'shots',private.ea_stat_number(player.value->>'shots'),
    'saves',private.ea_stat_number(player.value->>'saves'),
    'redCards',private.ea_stat_number(player.value->>'redcards'),
    'tacklesMade',private.ea_stat_number(player.value->>'tacklesmade'),
    'tacklesAttempted',private.ea_stat_number(player.value->>'tackleattempts')
  ) order by m.played_at,m.id,player.key),'[]'::jsonb)
  from private.ea_countable_matches m
  cross join lateral jsonb_each(case when jsonb_typeof(m.payload->'players'->m.ea_club_id)='object'
    then m.payload->'players'->m.ea_club_id else '{}'::jsonb end) player
  where m.club_id=p_club and m.id=any(p_ids) and player.key ~ '^[1-9][0-9]{0,24}$'
    and player.value->>'pos' in ('goalkeeper','defender','midfielder','forward')
    and private.ea_stat_number(player.value->>'secondsPlayed')>0
$$;
revoke all on function private.chronicle_ai_samples_v2(uuid,uuid,uuid[]) from public,anon,authenticated,service_role;

create function private.chronicle_ai_evidence_v2(p_club uuid,p_call uuid,p_starts timestamptz,p_ids uuid[])
returns table(current_data jsonb,previous_data jsonb,evidence_hash text)
language sql stable set search_path='' as $$
  with current_sample as materialized (
    select private.chronicle_ai_samples_v2(p_club,p_call,p_ids) as items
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
      dense_rank() over(partition by j->>'playerKey',j->>'archiveContext',j->>'scope',j->>'position' order by r.starts_at desc,r.id desc) as rank
    from recent r cross join lateral private.chronicle_ai_matchset(p_club,r.id) m
    cross join lateral jsonb_array_elements(private.chronicle_ai_samples_v2(p_club,r.id,m.ids)) j
    where exists(select 1 from subjects b where b.context=j->>'archiveContext'
      and b.mode=j->>'scope' and b.role=j->>'position' and (j->>'playedAt')::timestamptz<b.first_played
      and (b.player=j->>'playerKey' or not exists(select 1 from subjects present where present.player=j->>'playerKey')))
  ), bounded as (
    select *,dense_rank() over(partition by j->>'archiveContext',j->>'scope',j->>'position'
      order by (not exists(select 1 from subjects b where b.player=j->>'playerKey')),j->>'playerKey') as player_rank
    from comparable where rank<=5
  ), historical as (
    select coalesce(jsonb_agg(j order by starts_at,id,j->>'playedAt',j->>'matchId',j->>'playerKey'),'[]'::jsonb) as items
    from bounded where player_rank<=16 or exists(select 1 from subjects b where b.player=j->>'playerKey')
  )
  select c.items,h.items,md5(jsonb_build_array(c.items,h.items)::text)
  from current_sample c cross join historical h
$$;
revoke all on function private.chronicle_ai_evidence_v2(uuid,uuid,timestamptz,uuid[]) from public,anon,authenticated,service_role;


create function private.chronicle_job_hash(p_club uuid,p_call uuid,p_starts timestamptz,p_ids uuid[],p_version smallint)
returns text language plpgsql stable set search_path='' as $$
begin
  if p_version=2 then
    return (select e.evidence_hash from private.chronicle_ai_evidence_v2(p_club,p_call,p_starts,p_ids) e);
  end if;
  return (select e.evidence_hash from private.chronicle_ai_evidence(p_club,p_call,p_starts,p_ids) e);
end;
$$;
revoke all on function private.chronicle_job_hash(uuid,uuid,timestamptz,uuid[],smallint) from public,anon,authenticated,service_role;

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
      'callId',c.id,'endsAt',c.ends_at,'status',c.status,'premium',true,'revision',c.revision,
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

create or replace function private.chronicle_ai_read(p_club uuid,p_call uuid)
returns jsonb language sql stable set search_path='' as $$
  select j.draft||jsonb_build_object('evidenceKey',j.evidence_hash) from public.call_ups c
    cross join lateral private.chronicle_ai_matchset(p_club,p_call) m
    join private.chronicle_ai_jobs j on j.call_id=c.id and j.revision=m.revision
    where c.club_id=p_club and c.id=p_call and c.status in ('open','closed') and j.state='draft'
      and private.chronicle_job_hash(c.club_id,c.id,c.starts_at,m.ids,j.evidence_version)=j.evidence_hash
$$;
revoke all on function private.chronicle_ai_read(uuid,uuid) from public,anon,authenticated,service_role;

commit;
