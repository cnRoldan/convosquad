begin;

-- A match logged before kickoff is not evidence for this chronicle. Keep the
-- existing captain decision for ambiguous after-end matches and overlapping calls.
CREATE OR REPLACE FUNCTION private.chronicle_ai_matchset(p_club uuid, p_call uuid)
 RETURNS TABLE(revision uuid, ids uuid[])
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with reviewed as (select r.revision from private.call_up_ea_reviews r where r.call_up_id=p_call),
  options as (
    select m.* from private.call_up_ea_candidates(p_club,p_call) m
    join public.call_ups session on session.id=p_call and session.club_id=p_club
    where m.played_at>=session.starts_at
  ),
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
$function$;

commit;
