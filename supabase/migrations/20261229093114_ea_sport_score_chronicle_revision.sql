CREATE OR REPLACE FUNCTION private.chronicle_ai_matchset(p_club uuid, p_call uuid)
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
  select md5(array_to_string(picked.ids,',') || coalesce((
    select '|sport-score:'||md5(jsonb_agg(jsonb_build_object('id',m.id,'scores',(select jsonb_object_agg(t.key,t.value->>'goals') from jsonb_each(m.payload->'clubs') t)) order by m.id)::text)
    from private.ea_countable_matches m join private.ea_history_matches raw on raw.id=m.id
    where m.id=any(picked.ids) and m.club_id=p_club and exists(select 1 from private.ea_score_resolution_pilot p where p.club_id=p_club)
      and (m.payload->'clubs') is distinct from (private.ea_resolved_history_payload(raw.payload,raw.ea_club_id,raw.match_type)->'clubs')
    having count(*)>0
  ),''))::uuid,picked.ids
  from (select ids from legacy union all select ids from extended) picked
  where cardinality(picked.ids) between 1 and 16
$function$
