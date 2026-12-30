begin;

set local lock_timeout='3s';

-- A new convocatoria notifies all eligible roster players, including every retained lock.
-- Initial draft opening is considered creation; later reopens and ad hoc events stay unchanged.
create or replace function private.retained_lock_creation_delivery(p_event public.push_events,p_user_id uuid)
returns boolean language sql stable set search_path='' as $$
  select coalesce(p_event.kind='published' and p_event.call_status_version in (1,2)
    and p_event.event_key='published:'||p_event.call_up_id::text||':'||p_event.call_status_version::text
    and not exists(select 1 from public.push_events earlier
      where earlier.club_id=p_event.club_id and earlier.call_up_id=p_event.call_up_id
        and earlier.kind='published' and earlier.call_status_version<p_event.call_status_version)
    and exists(
      select 1 from public.call_up_players p
      join public.club_decision_locks l on l.club_id=p.club_id and l.user_id=p.user_id
      where p.club_id=p_event.club_id and p.call_up_id=p_event.call_up_id and p.user_id=p_user_id
        and p.category_snapshot<>'backups'
    ),false);
$$;
revoke all on function private.retained_lock_creation_delivery(public.push_events,uuid)
  from public,anon,authenticated,service_role;

create or replace function private.filter_push_recipient() returns trigger language plpgsql security definer set search_path='' as $$
declare v_event public.push_events;
begin
 select * into v_event from public.push_events where id=new.event_id and club_id=new.club_id;
 if not found then return new; end if;
 if v_event.kind='lineup_instruction' then
   if new.user_id is distinct from v_event.recipient_user_id
     or not exists(select 1 from public.club_members m where m.club_id=v_event.club_id and m.user_id=new.user_id and m.is_active)
     or not exists(select 1 from public.lineup_instructions i where i.id=v_event.lineup_instruction_id and i.call_up_id=v_event.call_up_id and i.club_id=v_event.club_id and i.recipient_user_id=new.user_id) then return null; end if;
 elsif v_event.kind='club_join_request' then
   if not exists(select 1 from public.club_members m where m.club_id=v_event.club_id and m.user_id=new.user_id and m.is_active and m.role='admin')
     or not exists(select 1 from public.join_requests r where r.id=v_event.admission_request_id and r.club_id=v_event.club_id and r.status='pending') then return null; end if;
 elsif v_event.kind='club_approved' then
   if new.user_id is distinct from v_event.recipient_user_id or not exists(select 1 from public.club_members m where m.club_id=v_event.club_id and m.user_id=new.user_id and m.is_active) then return null; end if;
 elsif v_event.kind in ('lineup_review','lineup_suggestion') then
   if new.user_id=v_event.actor_user_id or not exists(select 1 from public.club_members m where m.club_id=v_event.club_id and m.user_id=new.user_id and m.is_active and m.role='admin') then return null; end if;
 elsif v_event.kind in ('lineup_selected','lineup_not_selected') then
   if new.user_id=v_event.actor_user_id or not exists(select 1 from public.club_members m where m.club_id=v_event.club_id and m.user_id=new.user_id and m.is_active) then return null; end if;
 elsif v_event.kind='lineup_missing' then
   if not private.lineup_missing_reminder_due(v_event.call_up_id,v_event.club_id,v_event.scheduled_start,clock_timestamp())
     or not exists(select 1 from public.club_members m where m.club_id=v_event.club_id and m.user_id=new.user_id and m.is_active and m.role='admin') then return null; end if;
   new.can_vote:=false;
 elsif v_event.kind='trial_reminder' then
   if not exists(select 1 from public.club_members m where m.club_id=v_event.club_id and m.user_id=new.user_id and m.is_active and m.role='admin') then return null; end if;
 elsif private.retained_lock_creation_delivery(v_event,new.user_id) then
   new.can_vote:=false;
 elsif not private.notification_recipient_allowed(new.club_id,v_event.call_up_id,new.user_id,v_event.kind) then return null;
 end if;
 return new;
end; $$;


create or replace function private.claim_call_up_push_deliveries(p_event_id uuid,p_limit integer default 100)
returns setof public.push_deliveries language plpgsql security definer set search_path='' as $$
declare v_event public.push_events; v_call public.call_ups;
begin
  if p_limit is null or p_limit not between 1 and 100 then raise exception 'Invalid limit' using errcode='22023'; end if;
  select * into v_event from public.push_events where id=p_event_id for update;
  if not found then return; end if;
  select * into v_call from public.call_ups where id=v_event.call_up_id and club_id=v_event.club_id;
  update public.push_deliveries x set state='skipped' where event_id=p_event_id and state='pending' and (
    (not private.notification_recipient_allowed(v_event.club_id,v_event.call_up_id,x.user_id,v_event.kind)
      and not private.retained_lock_creation_delivery(v_event,x.user_id))
    or (v_event.kind='cancelled' and (v_call.status<>'cancelled' or v_call.status_version is distinct from v_event.call_status_version))
    or (v_event.kind='vote' and (v_call.status not in ('open','closed') or v_call.ends_at<=clock_timestamp()))
    or (v_event.kind not in ('cancelled','evaluation','evaluation_deadline','vote') and (v_call.status<>'open' or v_call.closes_at<=clock_timestamp() or v_call.ends_at<=clock_timestamp()))
    or (v_event.kind in ('evaluation','evaluation_deadline') and (
      not private.can_rate_call_up(v_call.id,clock_timestamp())
      or v_call.evaluation_at is distinct from v_event.evaluation_at
      or v_call.starts_at is distinct from v_event.scheduled_start))
    or (v_event.kind='published' and v_event.call_status_version is not null and v_call.status_version<>v_event.call_status_version)
    or (v_event.kind='reminder' and (v_call.starts_at<=now() or v_call.starts_at is distinct from v_event.scheduled_start or v_call.last_notice_at is distinct from v_event.notice_at))
    or (v_event.kind='vote' and (x.user_id=v_event.actor_user_id or exists(select 1 from public.notification_preferences n where n.user_id=x.user_id and not n.vote_notifications)))
    or not exists(select 1 from public.push_devices d where d.device_id=x.device_id and d.user_id=x.user_id and d.is_active and d.expo_push_token=x.token_snapshot)
    or not exists(select 1 from public.club_members m where m.club_id=v_event.club_id and m.user_id=x.user_id and m.is_active)
    or (v_event.kind not in ('published','cancelled','evaluation','evaluation_deadline') and not exists(select 1 from public.call_up_players p where p.call_up_id=v_event.call_up_id and p.user_id=x.user_id and (v_event.kind not in ('pending','reminder') or p.availability='unanswered')))
  );
  if v_event.kind='published' then
    update public.push_deliveries x set can_vote=not private.retained_lock_creation_delivery(v_event,x.user_id)
      and exists(select 1 from public.call_up_players p where p.call_up_id=v_event.call_up_id and p.club_id=v_event.club_id and p.user_id=x.user_id)
      where event_id=p_event_id and state='pending';
  end if;
  return query with ready as (select id from public.push_deliveries where event_id=p_event_id and state='pending' order by id limit p_limit for update skip locked)
    update public.push_deliveries x set state='processing',claimed_at=now() from ready r where x.id=r.id returning x.*;
end;
$$;

CREATE OR REPLACE FUNCTION private.notification_recipient_allowed(p_club_id uuid, p_call_up_id uuid, p_user_id uuid, p_kind text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select case when p_kind in ('evaluation','evaluation_deadline') then exists(
    select 1 from public.club_members m join public.call_ups c on c.club_id=m.club_id
    where m.club_id=p_club_id and m.user_id=p_user_id and m.role='admin' and m.is_active and c.id=p_call_up_id
      and private.can_rate_call_up(c.id)
      and (p_kind<>'evaluation_deadline' or c.ends_at+interval '19 hours'<=now())
      and (p_kind<>'evaluation' or now()<c.ends_at+interval '19 hours')
      and not exists(select 1 from private.rating_submissions s where s.call_up_id=c.id and s.user_id=p_user_id)
  ) else p_kind in ('published','pending','reminder','vote','cancelled') and exists(
    select 1 from public.call_up_players p
    where p.club_id=p_club_id and p.call_up_id=p_call_up_id and p.user_id=p_user_id
    and (
      (p.category_snapshot<>'backups' and (p_kind not in ('pending','reminder') or p.availability='unanswered')
        and (p_kind<>'published' or not exists(select 1 from public.club_decision_locks l where l.club_id=p_club_id and l.user_id=p_user_id))
        and (p_kind<>'vote' or not exists(select 1 from public.club_decision_locks l
          where l.club_id=p_club_id and l.user_id=p_user_id and l.availability='unavailable')))
      or (p.category_snapshot='backups' and p_kind='cancelled' and p.availability<>'unanswered')
    )
  ) end;
$function$;

commit;
