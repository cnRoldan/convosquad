begin;
-- Only usage counters; no prompt, answer, video or provider data in this table.
create table private.analyst_ai_usage (
  bucket date not null, member_id uuid not null, calls integer not null check(calls between 1 and 8),
  primary key(bucket,member_id)
);
alter table private.analyst_ai_usage enable row level security;
revoke all on private.analyst_ai_usage from public,anon,authenticated,service_role;
create function public.reserve_analyst_ai_request(p_club_id uuid,p_user_id uuid) returns text
language plpgsql security definer set search_path='' as $$
declare day_utc date:=(now() at time zone 'UTC')::date;
begin
  if p_club_id is distinct from '48cd1cb9-52e7-4486-aa75-15479d2c407f'::uuid
    or not exists(select 1 from public.club_members where club_id=p_club_id and user_id=p_user_id and is_active and role='admin')
    or not private.has_club_premium(p_club_id) then return 'forbidden'; end if;
  perform pg_advisory_xact_lock(61732461,190028);
  if (select coalesce(sum(calls),0) from private.analyst_ai_usage where bucket=day_utc)>=8
    or (select coalesce(sum(calls),0) from private.analyst_ai_usage where bucket=day_utc and member_id=p_user_id)>=5
    or (select coalesce(sum(calls),0) from private.analyst_ai_usage where bucket>=date_trunc('month',day_utc)::date)>=120 then return 'quota';end if;
  delete from private.analyst_ai_usage where bucket<day_utc-45;
  insert into private.analyst_ai_usage(bucket,member_id,calls) values(day_utc,p_user_id,1)
  on conflict(bucket,member_id) do update set calls=private.analyst_ai_usage.calls+1;
  return 'reserved';
end;
$$;
revoke all on function public.reserve_analyst_ai_request(uuid,uuid) from public,anon,authenticated;
grant execute on function public.reserve_analyst_ai_request(uuid,uuid) to service_role;
-- Narrow match-detail feed, using the same canonical EA archive and only
-- confirmed links to published chronicles. No raw payload or account details.
create function public.read_analyst_scoped_archive(p_club_id uuid,p_match_ids text[])
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  perform private.require_admin(p_club_id);
  if p_club_id is distinct from '48cd1cb9-52e7-4486-aa75-15479d2c407f'::uuid or not private.has_club_premium(p_club_id)
    then raise exception 'Analyst unavailable' using errcode='42501';end if;
  if p_match_ids is null or cardinality(p_match_ids)>12 or exists(select 1 from unnest(p_match_ids) i where i is null or i !~ '^[0-9]{1,30}$')
    then raise exception 'Invalid scope' using errcode='22023';end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
    'id',m.match_id,'at',m.played_at,'type',m.match_type,'rival',o.rival,
    'score',jsonb_build_array(private.ea_stat_number(coalesce(m.payload->'clubs'->m.ea_club_id->>'score',m.payload->'clubs'->m.ea_club_id->>'goals')),o.score),
    'players',coalesce(v.players,'[]'::jsonb),
    'teamVideo',coalesce((select jsonb_agg(jsonb_build_object('stage',tv.stage,'metrics',tv.metrics,'sourceId',tv.source_id)) from private.ea_history_team_video_evidence tv where tv.match_row_id=m.id),'[]'::jsonb),
    'chronicle',case when pub.call_id is not null then jsonb_build_object('id',pub.call_id,'startsAt',c.starts_at,'body',pub.body) end
  ) order by m.played_at,m.match_id)
  from private.ea_countable_matches m
  left join lateral (select coalesce(r.value#>>'{details,name}',r.value->>'name') rival,
    private.ea_stat_number(coalesce(r.value->>'score',r.value->>'goals')) score
    from jsonb_each(case when jsonb_typeof(m.payload->'clubs')='object' then m.payload->'clubs' else '{}'::jsonb end) r
    where r.key<>m.ea_club_id and jsonb_typeof(m.payload->'clubs')='object'
      and (select count(*) from jsonb_object_keys(case when jsonb_typeof(m.payload->'clubs')='object' then m.payload->'clubs' else '{}'::jsonb end))=2 limit 1) o on true
  left join lateral (select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('name',left(p.value->>'playername',120),'position',left(p.value->>'pos',20),
      'stats',jsonb_strip_nulls(jsonb_build_object(
      'goles',private.ea_stat_number(p.value->>'goals'),'asistencias',private.ea_stat_number(p.value->>'assists'),
      'tiros',private.ea_stat_number(p.value->>'shots'),'pases',private.ea_stat_number(p.value->>'passattempts'),
      'pases_completados',private.ea_stat_number(p.value->>'passesmade'),'entradas',private.ea_stat_number(p.value->>'tackleattempts'),
      'entradas_ganadas_ea',private.ea_stat_number(p.value->>'tacklesmade'),'valoracion_ea',private.ea_stat_number(p.value->>'rating'),
      'paradas',private.ea_stat_number(p.value->>'saves'),'expulsiones_ea',private.ea_stat_number(p.value->>'redcards'),
      'segundos_ea',private.ea_stat_number(p.value->>'secondsPlayed')
    )))) order by p.key) players
    from jsonb_each(case when jsonb_typeof(m.payload->'players'->m.ea_club_id)='object' then m.payload->'players'->m.ea_club_id else '{}'::jsonb end) p
    where jsonb_typeof(p.value)='object' and p.key~'^[1-9][0-9]{0,24}$'
    and (private.ea_stat_number(p.value->>'secondsPlayed')>0 or private.ea_stat_number(p.value->>'goals')>0 or private.ea_stat_number(p.value->>'assists')>0
      or private.ea_stat_number(p.value->>'passattempts')>0 or private.ea_stat_number(p.value->>'passesmade')>0)
  ) v on true
  left join private.call_up_ea_matches link on link.match_id=m.id
  left join public.call_ups c on c.id=link.call_up_id and c.club_id=p_club_id and c.status in ('open','closed') and c.ends_at<=now()
  left join private.club_chronicle_publications pub on pub.call_id=c.id
  where m.club_id=p_club_id and m.match_id=any(p_match_ids)
  ),'[]'::jsonb);
end;
$$;
revoke all on function public.read_analyst_scoped_archive(uuid,text[]) from public,anon,authenticated,service_role;
grant execute on function public.read_analyst_scoped_archive(uuid,text[]) to authenticated;
notify pgrst,'reload schema';
commit;
