-- Guard both the initial RPC and subsequent automatic publications without
-- changing existing call-ups, votes, automation cadence, or date semantics.
create function private.recurring_has_previous_live_call(p_club_id uuid,p_date date,p_now timestamptz)
returns boolean language sql stable set search_path='' as $$
 select exists(
   select 1 from public.call_ups c
   where c.club_id=p_club_id and c.local_date<p_date
     and c.status in ('open','closed') and c.ends_at>p_now
 )
$$;
revoke all on function private.recurring_has_previous_live_call(uuid,date,timestamptz) from public,anon,authenticated;

create or replace function private.create_recurring_occurrence(r public.recurring_call_ups,p_date date)
returns public.call_ups language plpgsql security definer set search_path='' as $$
declare starts timestamptz; ends timestamptz; notice timestamptz; closing timestamptz; c public.call_ups;
begin
 -- The caller holds the club lock. Future dates may be prepared only after
 -- the earlier published session has actually finished, not at voting close.
 if private.recurring_has_previous_live_call(r.club_id,p_date,clock_timestamp()) then
  raise exception 'Previous call-up has not finished' using errcode='P0051';
 end if;
 starts:=private.recurring_local_instant(p_date,r.start_time,r.timezone);
 ends:=private.recurring_local_instant(p_date+case when r.end_time<=r.start_time then 1 else 0 end,r.end_time,r.timezone);
 if r.notice_time is not null then notice:=private.recurring_local_instant(p_date,r.notice_time,r.timezone); end if;
 if r.closing_time is not null then closing:=private.recurring_local_instant(p_date,r.closing_time,r.timezone); end if;
 select * into c from public.create_call_up_with_end(r.club_id,starts,ends,notice,'open',closing,r.ratings_enabled);
 return c;
end;
$$;

create or replace function private.generate_recurring_call_ups()
returns integer language plpgsql security definer set search_path='' as $$
declare r public.recurring_call_ups; today date; target date; made integer:=0; prior text:=current_setting('request.jwt.claim.sub',true); code text;
begin
 for r in select * from public.recurring_call_ups where enabled and next_date<=(clock_timestamp() at time zone timezone)::date+1 order by next_date,id limit 1000 loop
  -- Use the same lock order as captain management and the existing creation functions.
  perform 1 from public.clubs where id=r.club_id for update;
  select * into r from public.recurring_call_ups where id=r.id and enabled for update;
  if not found then continue; end if;
  if not exists(select 1 from public.clubs c where c.id=r.club_id and c.timezone=r.timezone) then
   update public.recurring_call_ups set enabled=false,last_error='timezone_changed',updated_at=now() where id=r.id; continue;
  end if;
  today:=(clock_timestamp() at time zone r.timezone)::date;
  if r.next_date>today+1 then continue; end if;
  if r.created_by is null or not exists(select 1 from public.club_members m where m.club_id=r.club_id and m.user_id=r.created_by and m.role='admin' and m.is_active) then
   update public.recurring_call_ups set enabled=false,last_error='captain_unavailable',updated_at=now() where id=r.id; continue;
  end if;
  target:=greatest(r.next_date,today);
  if not (extract(isodow from target)::integer=any(r.weekdays)) then target:=private.recurring_next_date(target,r.weekdays); end if;
  -- Leave the date queued while the earlier occasion is active. This avoids
  -- creating player votes or push events for two simultaneous occasions.
  if target<=today+1 and not exists(select 1 from public.call_ups c where c.club_id=r.club_id and c.local_date=target)
    and private.recurring_has_previous_live_call(r.club_id,target,clock_timestamp()) then continue; end if;
  update public.recurring_call_ups set next_date=case when target<=today+1 then private.recurring_next_date(target,r.weekdays) else target end,updated_at=now() where id=r.id;
  if target>today+1 or exists(select 1 from public.call_ups c where c.club_id=r.club_id and c.local_date=target) then continue; end if;
  begin
   if private.recurring_local_instant(target,r.start_time,r.timezone)<=clock_timestamp() then continue; end if;
   -- A late worker must not publish an already closed voting session.
   if r.closing_time is not null and private.recurring_local_instant(target,r.closing_time,r.timezone)<=clock_timestamp() then continue; end if;
   perform set_config('request.jwt.claim.sub',r.created_by::text,true);
   perform private.create_recurring_occurrence(r,target);
   made:=made+1;
   update public.recurring_call_ups set last_error=null where id=r.id;
  exception when others then
   get stacked diagnostics code=returned_sqlstate;
   update public.recurring_call_ups set last_error=case when code='P0045' then 'activation_required' else 'creation_failed' end,
    enabled=case when code='P0045' then false else enabled end,
    next_date=case when code in ('40001','40P01','55P03','57014') then target else next_date end,updated_at=now() where id=r.id;
  end;
  perform set_config('request.jwt.claim.sub',coalesce(prior,''),true);
 end loop;
 perform set_config('request.jwt.claim.sub',coalesce(prior,''),true);
 return made;
end;
$$;
