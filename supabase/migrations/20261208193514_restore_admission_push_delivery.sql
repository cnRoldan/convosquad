-- Restore the admission branch dropped by lineup-draft delivery routing.
-- Keep the existing private function, ownership, permissions and other push paths.
do $guard$
begin
 if (select md5(pg_get_functiondef('private.claim_push_deliveries_before_instructions(uuid,integer)'::regprocedure))) is distinct from 'ed4518afd9ae55896c6e89e85609c6fb' then raise exception 'admission dispatcher changed; stop'; end if;
 if exists (select 1 from public.push_deliveries d join public.push_events e on e.id=d.event_id where e.kind in ('club_join_request','club_approved') and d.state in ('pending','processing')) then raise exception 'admission delivery in flight; stop'; end if;
end
$guard$;
create or replace function private.claim_push_deliveries_before_instructions(p_event_id uuid,p_limit integer default 100)
returns setof public.push_deliveries language plpgsql security definer set search_path='' as $$
declare v_event public.push_events; v_call public.call_ups;
begin
 if p_limit is null or p_limit not between 1 and 100 then raise exception 'Invalid limit' using errcode='22023'; end if;
 select * into v_event from public.push_events where id=p_event_id for update;
 if not found then return; end if;
 if v_event.kind in ('club_approved','club_join_request') then
  update public.push_deliveries x set state='skipped' where event_id=p_event_id and state='pending' and (
    (v_event.kind='club_approved' and (x.user_id is distinct from v_event.recipient_user_id
      or not exists(select 1 from public.join_requests r where r.id=v_event.admission_request_id and r.club_id=v_event.club_id and r.user_id=x.user_id and r.status='approved')))
    or (v_event.kind='club_join_request' and (
      not exists(select 1 from public.join_requests r where r.id=v_event.admission_request_id and r.club_id=v_event.club_id and r.status='pending')
      or not exists(select 1 from public.club_members m where m.club_id=v_event.club_id and m.user_id=x.user_id and m.is_active and m.role='admin')))
    or not exists(select 1 from public.club_members m where m.club_id=v_event.club_id and m.user_id=x.user_id and m.is_active)
    or not exists(select 1 from public.push_devices d where d.device_id=x.device_id and d.user_id=x.user_id and d.is_active and d.expo_push_token=x.token_snapshot)
  );
  return query with ready as(select id from public.push_deliveries where event_id=p_event_id and state='pending' order by id limit p_limit for update skip locked)
  update public.push_deliveries x set state='processing',claimed_at=now(),can_vote=false from ready r where x.id=r.id returning x.*;
  return;
 end if;
 if v_event.kind not in ('lineup_review','lineup_suggestion','lineup_selected','lineup_not_selected') then
   return query select * from private.claim_call_up_push_deliveries(p_event_id,p_limit); return;
 end if;
 select * into v_call from public.call_ups where id=v_event.call_up_id and club_id=v_event.club_id;
 update public.push_deliveries x set state='skipped' where event_id=p_event_id and state='pending' and (
   v_call.id is null or v_call.status not in ('open','closed') or v_call.ends_at<=clock_timestamp()
   or x.user_id=v_event.actor_user_id
   or not exists(select 1 from public.push_devices d where d.device_id=x.device_id and d.user_id=x.user_id and d.is_active and d.expo_push_token=x.token_snapshot)
   or not exists(select 1 from public.club_members m where m.club_id=v_event.club_id and m.user_id=x.user_id and m.is_active)
   or (v_event.kind in ('lineup_review','lineup_suggestion') and not exists(select 1 from public.club_members m where m.club_id=v_event.club_id and m.user_id=x.user_id and m.is_active and m.role='admin'))
 );
 return query with ready as (select id from public.push_deliveries where event_id=p_event_id and state='pending' order by id limit p_limit for update skip locked)
 update public.push_deliveries x set state='processing',claimed_at=now(),can_vote=false from ready r where x.id=r.id returning x.*;
end;
$$;

revoke all on function private.claim_push_deliveries_before_instructions(uuid,integer)
 from public,anon,authenticated,service_role;
