begin;
set local lock_timeout='3s';

alter table public.club_trials add column scheduled_on date
  check (scheduled_on between date '2000-01-01' and date '2100-12-31');
create index club_trials_scheduled_idx on public.club_trials(scheduled_on,club_id) where status='active' and scheduled_on is not null;

-- Reuse the captain-only save as a single transaction. Legacy clients preserve the date.
create function public.save_scheduled_club_trial(p_club_id uuid,p_name text,p_notes text default null,
 p_phone text default null,p_trial_id uuid default null,p_scheduled_on date default null)
returns public.club_trials language plpgsql security definer set search_path='' as $$
declare saved public.club_trials;
begin
 saved:=public.save_club_trial_with_contact(p_club_id,p_name,p_notes,p_phone,p_trial_id);
 update public.club_trials set scheduled_on=p_scheduled_on where id=saved.id and club_id=p_club_id returning * into saved;
 return saved;
end;
$$;
revoke all on function public.save_scheduled_club_trial(uuid,text,text,text,uuid,date) from public,anon,authenticated;
grant execute on function public.save_scheduled_club_trial(uuid,text,text,text,uuid,date) to authenticated;

alter table public.push_events add column trial_id uuid, add column trial_scheduled_on date,
 add constraint push_events_trial_club_fkey foreign key (club_id,trial_id) references public.club_trials(club_id,id) on delete cascade,
 add constraint push_events_trial_metadata_check check (kind='trial_reminder' or (trial_id is null and trial_scheduled_on is null));
create index push_events_trial_idx on public.push_events(club_id,trial_id) where trial_id is not null;

alter table public.push_events drop constraint push_events_kind_check;
alter table public.push_events add constraint push_events_kind_check check(kind in
 ('published','pending','reminder','vote','cancelled','evaluation','evaluation_deadline','club_approved','club_join_request','lineup_review','lineup_suggestion','lineup_selected','lineup_not_selected','lineup_instruction','trial_reminder'));
alter table public.push_events drop constraint push_events_scope_check;
alter table public.push_events add constraint push_events_scope_check check(
 (kind='club_approved' and call_up_id is null and admission_request_id is not null and recipient_user_id is not null and club_name_snapshot is not null)
 or (kind='club_join_request' and call_up_id is null and admission_request_id is not null and recipient_user_id is null and club_name_snapshot is not null)
 or (kind='lineup_instruction' and call_up_id is not null and admission_request_id is null and recipient_user_id is not null and lineup_instruction_id is not null and club_name_snapshot is not null)
 or (kind in ('lineup_review','lineup_suggestion','lineup_selected','lineup_not_selected') and call_up_id is not null and admission_request_id is null and recipient_user_id is null and club_name_snapshot is not null)
 or (kind='trial_reminder' and call_up_id is null and admission_request_id is null and recipient_user_id is null
   and club_name_snapshot is not null and trial_id is not null and trial_scheduled_on is not null)
 or (kind not in ('club_approved','club_join_request','lineup_review','lineup_suggestion','lineup_selected','lineup_not_selected','lineup_instruction','trial_reminder') and call_up_id is not null and admission_request_id is null and recipient_user_id is null));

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
 elsif v_event.kind='trial_reminder' then
   if not exists(select 1 from public.club_members m where m.club_id=v_event.club_id and m.user_id=new.user_id and m.is_active and m.role='admin') then return null; end if;
 elsif not private.notification_recipient_allowed(new.club_id,v_event.call_up_id,new.user_id,v_event.kind) then return null;
 end if;
 return new;
end; $$;


-- The existing minute worker calls this. Use an explicit time in the private
-- function for DST/expiry tests; production callers cannot supply that value.
create function private.prepare_due_trial_reminders(p_limit integer,p_now timestamptz)
returns setof uuid language plpgsql security definer set search_path='' as $$
declare trial record; event_id uuid;
begin
 if p_limit is null or p_limit not between 1 and 100 then raise exception 'Invalid limit' using errcode='22023'; end if;
 for trial in
  select t.id,t.club_id,t.ea_id,t.scheduled_on,c.name
  from public.club_trials t join public.clubs c on c.id=t.club_id
  cross join lateral (select p_now at time zone c.timezone as local_now) z
  where t.status='active' and t.scheduled_on between (p_now at time zone 'UTC')::date-1 and (p_now at time zone 'UTC')::date+1
    and t.scheduled_on=z.local_now::date and z.local_now::time>=time '09:00' and z.local_now::time<time '12:00'
    and not exists(select 1 from public.push_events e where e.club_id=t.club_id and e.event_key='trial-reminder:'||t.id||':'||t.scheduled_on)
  order by t.scheduled_on,t.id limit p_limit for update of t skip locked
 loop
  event_id:=null;
  insert into public.push_events(club_id,event_key,kind,club_name_snapshot,actor_ea_id,trial_id,trial_scheduled_on)
  values(trial.club_id,'trial-reminder:'||trial.id||':'||trial.scheduled_on,'trial_reminder',trial.name,trial.ea_id,trial.id,trial.scheduled_on)
  on conflict(club_id,event_key) do nothing returning id into event_id;
  if event_id is not null then
   insert into public.push_deliveries(event_id,club_id,device_id,user_id,token_snapshot,can_vote)
   select event_id,trial.club_id,d.device_id,d.user_id,d.expo_push_token,false from public.push_devices d
   join public.club_members m on m.user_id=d.user_id and m.club_id=trial.club_id
   where d.is_active and d.expo_push_token is not null and m.is_active and m.role='admin';
   return next event_id;
  end if;
 end loop;
end;
$$;
revoke all on function private.prepare_due_trial_reminders(integer,timestamptz) from public,anon,authenticated,service_role;

create function public.prepare_due_trial_reminders(p_limit integer default 100)
returns setof uuid language sql security definer set search_path='' as $$
 select * from private.prepare_due_trial_reminders(p_limit,clock_timestamp());
$$;
revoke all on function public.prepare_due_trial_reminders(integer) from public,anon,authenticated;
grant execute on function public.prepare_due_trial_reminders(integer) to service_role;

create function private.claim_trial_reminder_deliveries(p_event public.push_events,p_limit integer,p_now timestamptz)
returns setof public.push_deliveries language plpgsql security definer set search_path='' as $$
declare still_current boolean;
begin
 select exists(select 1 from public.club_trials t join public.clubs c on c.id=t.club_id
   where t.id=p_event.trial_id and t.club_id=p_event.club_id and t.status='active'
     and t.scheduled_on=p_event.trial_scheduled_on and t.ea_id=p_event.actor_ea_id
     and (p_now at time zone c.timezone)::date=t.scheduled_on
     and (p_now at time zone c.timezone)::time>=time '09:00' and (p_now at time zone c.timezone)::time<time '12:00') into still_current;
 update public.push_deliveries x set state='skipped' where x.event_id=p_event.id and x.state='pending' and (
   not still_current
   or not exists(select 1 from public.club_members m where m.club_id=p_event.club_id and m.user_id=x.user_id and m.is_active and m.role='admin')
   or not exists(select 1 from public.push_devices d where d.device_id=x.device_id and d.user_id=x.user_id and d.is_active and d.expo_push_token=x.token_snapshot));
 return query with ready as (select id from public.push_deliveries where event_id=p_event.id and state='pending' order by id limit p_limit for update skip locked)
 update public.push_deliveries x set state='processing',claimed_at=clock_timestamp(),can_vote=false from ready r where x.id=r.id returning x.*;
end;
$$;
revoke all on function private.claim_trial_reminder_deliveries(public.push_events,integer,timestamptz) from public,anon,authenticated,service_role;

create or replace function public.claim_push_deliveries(p_event_id uuid,p_limit integer default 100) returns setof public.push_deliveries
language plpgsql security definer set search_path='' as $$
declare event public.push_events; c public.call_ups;
begin
 if p_limit is null or p_limit not between 1 and 100 then raise exception 'Invalid limit' using errcode='22023'; end if;
 select * into event from public.push_events where id=p_event_id for update;
 if not found then return; end if;
 if event.kind='trial_reminder' then
  return query select * from private.claim_trial_reminder_deliveries(event,p_limit,clock_timestamp()); return;
 end if;
 if event.kind<>'lineup_instruction' then return query select * from private.claim_push_deliveries_before_instructions(p_event_id,p_limit); return; end if;
 select * into c from public.call_ups where id=event.call_up_id and club_id=event.club_id;
 update public.push_deliveries x set state='skipped' where x.event_id=p_event_id and x.state='pending' and (
  c.id is null or c.status not in ('open','closed') or c.ends_at<=clock_timestamp() or x.user_id is distinct from event.recipient_user_id
  or not exists(select 1 from public.lineup_instructions i where i.id=event.lineup_instruction_id and i.recipient_user_id=x.user_id and i.call_up_id=c.id and i.club_id=c.club_id)
  or not exists(select 1 from public.club_members m where m.club_id=event.club_id and m.user_id=x.user_id and m.is_active)
  or not exists(select 1 from public.push_devices pd where pd.device_id=x.device_id and pd.user_id=x.user_id and pd.is_active and pd.expo_push_token=x.token_snapshot));
 return query with ready as (select id from public.push_deliveries where event_id=p_event_id and state='pending' order by id limit p_limit for update skip locked)
 update public.push_deliveries x set state='processing',claimed_at=clock_timestamp(),can_vote=false from ready r where x.id=r.id returning x.*;
end; $$;

notify pgrst,'reload schema';
commit;
