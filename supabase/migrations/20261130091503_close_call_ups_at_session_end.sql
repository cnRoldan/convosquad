-- Keep the existing closure job and its club-first lock order. A published
-- session can have no separate voting deadline, but cannot remain open
-- after its actual end (including sessions that finish after midnight).
create or replace function private.close_due_call_ups() returns integer
language plpgsql security definer set search_path='' as $$
declare
  v_due timestamptz := clock_timestamp();
  v_club uuid;
  v_count integer;
  v_total integer := 0;
begin
  for v_club in
    select c.id from public.clubs c
    where exists (
      select 1 from public.call_ups u where u.club_id=c.id
        and u.status='open' and (u.closes_at<=v_due or u.ends_at<=v_due)
    )
    order by c.id for update of c skip locked
  loop
    update public.call_ups
      set status='closed'
      where club_id=v_club and status='open' and (closes_at<=v_due or ends_at<=v_due);
    get diagnostics v_count=row_count;
    v_total:=v_total+v_count;
  end loop;
  return v_total;
end;
$$;

revoke all on function private.close_due_call_ups() from public,anon,authenticated;
