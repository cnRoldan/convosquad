begin;

-- One authoritative gate for legacy/new rating writes, incident creation,
-- the rating-call list, reminder scheduling and queued-push revalidation.
-- A draft is not evidence that the call-up took place. Preserve old records.
create or replace function private.can_rate_call_up(p_call_up_id uuid,p_at timestamptz default now()) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.call_ups c where c.id=p_call_up_id
    and c.status in ('open','closed') and c.evaluation_at<=p_at and c.ends_at<=p_at
    and p_at<c.ends_at+interval '24 hours'
    and exists(select 1 from public.call_up_lineups l
      where l.call_up_id=c.id and l.club_id=c.club_id and l.published is not null)
    and c.id=(select latest.id from public.call_ups latest where latest.club_id=c.club_id
      and latest.status in ('open','closed') and latest.ends_at<=p_at
      order by latest.ends_at desc,latest.starts_at desc,latest.id desc limit 1));
$$;
revoke all on function private.can_rate_call_up(uuid,timestamptz) from public,anon,authenticated,service_role;

commit;
