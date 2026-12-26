begin;

-- Install the updated notification worker before enabling this new kind.
alter table public.push_events drop constraint push_events_kind_check;
alter table public.push_events add constraint push_events_kind_check check(kind in
 ('published','pending','reminder','vote','cancelled','evaluation','evaluation_deadline','club_approved','club_join_request','lineup_review','lineup_suggestion','lineup_selected','lineup_not_selected','lineup_instruction','trial_reminder','lineup_missing'));

create function private.lineup_missing_reminder_due(p_call_id uuid,p_club_id uuid,p_start timestamptz,p_at timestamptz)
returns boolean language sql stable set search_path='' as $$
 select exists(select 1 from public.call_ups c where c.id=p_call_id and c.club_id=p_club_id
   and c.status in ('open','closed') and c.starts_at=p_start
   and c.starts_at>p_at and c.starts_at<=p_at+interval '30 minutes' and c.ends_at>p_at
   and not exists(select 1 from public.call_up_lineups l where l.call_up_id=c.id and l.club_id=c.club_id and l.published is not null));
$$;
revoke all on function private.lineup_missing_reminder_due(uuid,uuid,timestamptz,timestamptz) from public,anon,authenticated,service_role;

create function private.claim_missing_lineup_reminder(p_event public.push_events,p_limit integer)
returns setof public.push_deliveries language plpgsql security definer set search_path='' as $$
declare still_due boolean;
begin
 -- Serialize with changes made by lineup publication (which locks the call).
 perform 1 from public.call_ups c where c.id=p_event.call_up_id and c.club_id=p_event.club_id for update;
 still_due:=private.lineup_missing_reminder_due(p_event.call_up_id,p_event.club_id,p_event.scheduled_start,clock_timestamp());
 update public.push_deliveries x set state='skipped' where x.event_id=p_event.id and x.state='pending' and (
   not still_due or not exists(select 1 from public.club_members m where m.club_id=p_event.club_id and m.user_id=x.user_id and m.is_active and m.role='admin')
   or not exists(select 1 from public.push_devices d where d.device_id=x.device_id and d.user_id=x.user_id and d.is_active and d.expo_push_token=x.token_snapshot));
 return query with ready as (select id from public.push_deliveries where event_id=p_event.id and state='pending' order by id limit p_limit for update skip locked)
 update public.push_deliveries x set state='processing',claimed_at=clock_timestamp(),can_vote=false from ready r where x.id=r.id returning x.*;
end; $$;
revoke all on function private.claim_missing_lineup_reminder(public.push_events,integer) from public,anon,authenticated,service_role;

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
 elsif private.retained_available_creation_delivery(v_event,new.user_id) then
   new.can_vote:=false;
 elsif not private.notification_recipient_allowed(new.club_id,v_event.call_up_id,new.user_id,v_event.kind) then return null;
 end if;
 return new;
end; $$;


create or replace function public.claim_push_deliveries(p_event_id uuid,p_limit integer default 100) returns setof public.push_deliveries
language plpgsql security definer set search_path='' as $$
declare event public.push_events; c public.call_ups;
begin
 if p_limit is null or p_limit not between 1 and 100 then raise exception 'Invalid limit' using errcode='22023'; end if;
 select * into event from public.push_events where id=p_event_id for update;
 if not found then return; end if;
 if event.kind='lineup_missing' then
  return query select * from private.claim_missing_lineup_reminder(event,p_limit); return;
 end if;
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

create or replace function public.prepare_due_call_up_reminders(p_limit integer default 100)
returns setof uuid language plpgsql security definer set search_path='' as $$
declare v_row record; v_key text; v_event uuid; v_count integer:=0;
begin
  if p_limit is null or p_limit not between 1 and 100 then raise exception 'Invalid limit' using errcode='22023'; end if;
  -- Missing-XI reminders have a short deadline and run even if voting is closed.
  for v_row in select u.*,c.name as club_name from public.call_ups u join public.clubs c on c.id=u.club_id
    where u.status in ('open','closed') and u.starts_at>now() and u.starts_at<=now()+interval '30 minutes'
      and private.lineup_missing_reminder_due(u.id,u.club_id,u.starts_at,now())
      and exists(select 1 from public.club_members m join public.push_devices d on d.user_id=m.user_id
        where m.club_id=u.club_id and m.is_active and m.role='admin' and d.is_active and d.expo_push_token is not null)
      and not exists(select 1 from public.push_events e where e.club_id=u.club_id and e.event_key=
        'lineup-missing:'||u.id::text||':'||extract(epoch from u.starts_at)::text)
    order by u.starts_at,u.id limit p_limit for update of c,u skip locked
  loop
    v_key:='lineup-missing:'||v_row.id::text||':'||extract(epoch from v_row.starts_at)::text;
    v_event:=null;
    insert into public.push_events(club_id,call_up_id,event_key,kind,club_name_snapshot,scheduled_start)
      values(v_row.club_id,v_row.id,v_key,'lineup_missing',v_row.club_name,v_row.starts_at)
      on conflict(club_id,event_key) do nothing returning id into v_event;
    if v_event is not null then
      insert into public.push_deliveries(event_id,club_id,device_id,user_id,token_snapshot,can_vote)
        select v_event,v_row.club_id,d.device_id,d.user_id,d.expo_push_token,false
        from public.push_devices d join public.club_members m on m.user_id=d.user_id and m.club_id=v_row.club_id and m.is_active and m.role='admin'
        where d.is_active and d.expo_push_token is not null;
      return next v_event;
      v_count:=v_count+1;
    end if;
  end loop;
  for v_row in select u.* from public.call_ups u join public.clubs c on c.id=u.club_id
    where u.last_notice_at is not null and u.status='open' and u.starts_at>now() and u.last_notice_at<=now()
    and not exists(select 1 from public.push_events e where e.club_id=u.club_id and e.event_key='last-notice:'||u.id::text||':'||extract(epoch from u.last_notice_at)::text)
    order by u.last_notice_at,u.id limit (p_limit-v_count) for update of c,u skip locked
  loop
    v_key:='last-notice:'||v_row.id::text||':'||extract(epoch from v_row.last_notice_at)::text;
    return next public.prepare_call_up_push(v_row.club_id,v_row.id,v_key,'reminder');
    v_count:=v_count+1;
  end loop;
  for v_row in select u.*,phase.kind from public.call_ups u join public.clubs c on c.id=u.club_id
    cross join (values ('evaluation',interval '0 hours',interval '19 hours'),
      ('evaluation_deadline',interval '19 hours',interval '24 hours')) phase(kind,opens,closes)
    where u.ends_at>now()-interval '24 hours' and u.ends_at<=now() and private.can_rate_call_up(u.id)
      and u.ends_at+phase.opens<=now() and now()<u.ends_at+phase.closes
      and exists(select 1 from public.call_up_players p where p.call_up_id=u.id)
      and exists(select 1 from public.club_members m where m.club_id=u.club_id and m.role='admin' and m.is_active
        and not exists(select 1 from private.rating_submissions s where s.call_up_id=u.id and s.user_id=m.user_id))
      and not exists(select 1 from public.push_events e where e.club_id=u.club_id and e.event_key=
        phase.kind||':'||u.id::text||':'||extract(epoch from u.evaluation_at)::text||':'||extract(epoch from u.starts_at)::text)
    order by u.ends_at,u.id limit (p_limit-v_count) for update of c,u skip locked
  loop
    v_key:=v_row.kind||':'||v_row.id::text||':'||extract(epoch from v_row.evaluation_at)::text||':'||extract(epoch from v_row.starts_at)::text;
    v_event:=null;
    insert into public.push_events(club_id,call_up_id,event_key,kind,evaluation_at,scheduled_start)
      values(v_row.club_id,v_row.id,v_key,v_row.kind,v_row.evaluation_at,v_row.starts_at)
      on conflict(club_id,event_key) do nothing returning id into v_event;
    if v_event is not null then
      insert into public.push_deliveries(event_id,club_id,device_id,user_id,token_snapshot,can_vote)
        select v_event,v_row.club_id,d.device_id,d.user_id,d.expo_push_token,false
        from public.push_devices d join public.club_members m on m.user_id=d.user_id and m.club_id=v_row.club_id and m.is_active and m.role='admin'
        where d.is_active and d.expo_push_token is not null
          and private.notification_recipient_allowed(v_row.club_id,v_row.id,d.user_id,v_row.kind);
      return next v_event;
    end if;
  end loop;
end;
$$;
notify pgrst,'reload schema';
commit;
