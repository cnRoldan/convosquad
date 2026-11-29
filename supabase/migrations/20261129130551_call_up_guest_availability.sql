begin;

-- Keep guest availability separate from member ballots, private notes and notification targeting.
alter table public.call_up_trials add constraint call_up_trials_call_entry_key unique(call_up_id,id);
alter table public.call_up_aids add constraint call_up_aids_call_entry_key unique(call_up_id,id);
create table public.call_up_guest_votes (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null,
  call_up_id uuid not null,
  trial_id uuid unique,
  aid_id uuid unique,
  available boolean not null,
  constraint call_up_guest_votes_one_entry check (num_nonnulls(trial_id,aid_id)=1),
  foreign key (club_id,call_up_id) references public.call_ups(club_id,id) on delete cascade,
  foreign key (call_up_id,trial_id) references public.call_up_trials(call_up_id,id) on delete cascade,
  foreign key (call_up_id,aid_id) references public.call_up_aids(call_up_id,id) on delete cascade
);
create index call_up_guest_votes_call on public.call_up_guest_votes(call_up_id);
alter table public.call_up_guest_votes enable row level security;
revoke all on public.call_up_guest_votes from public,anon,authenticated;
grant select on public.call_up_guest_votes to authenticated;
create policy call_up_guest_votes_read on public.call_up_guest_votes for select to authenticated
  using (exists (select 1 from public.call_ups c
    where c.id=call_up_guest_votes.call_up_id and c.club_id=call_up_guest_votes.club_id));

create function public.set_call_up_guest_availability(p_call_up_id uuid,p_kind text,p_entry_id uuid,p_available boolean,p_local_date date)
returns void language plpgsql security definer set search_path='' as $$
declare v_club uuid; v_call public.call_ups; v_now timestamptz;
begin
  select club_id into v_club from public.call_ups where id=p_call_up_id;
  if v_club is null then raise exception 'Call-up unavailable' using errcode='42501'; end if;
  perform private.require_admin(v_club);
  perform 1 from public.clubs where id=v_club for update;
  perform private.require_admin(v_club);
  select * into v_call from public.call_ups where id=p_call_up_id and club_id=v_club for update;
  v_now:=clock_timestamp();
  if not found or v_call.status not in ('draft','open','closed') or v_call.ends_at<=v_now or v_call.local_date is distinct from p_local_date then
    raise exception 'Call-up unavailable' using errcode='42501';
  end if;
  if p_available is null or p_entry_id is null or p_kind is null or p_kind not in ('trial','aid') then
    raise exception 'Invalid guest vote' using errcode='22023';
  end if;
  if p_kind='trial' then
    if not exists(select 1 from public.call_up_trials where id=p_entry_id and call_up_id=v_call.id and club_id=v_club) then
      raise exception 'Trial mismatch' using errcode='42501';
    end if;
    insert into public.call_up_guest_votes as vote(club_id,call_up_id,trial_id,available)
      values(v_club,v_call.id,p_entry_id,p_available)
      on conflict(trial_id) do update set available=excluded.available where vote.available is distinct from excluded.available;
  else
    if not exists(select 1 from public.call_up_aids where id=p_entry_id and call_up_id=v_call.id and club_id=v_club) then
      raise exception 'Aid mismatch' using errcode='42501';
    end if;
    insert into public.call_up_guest_votes as vote(club_id,call_up_id,aid_id,available)
      values(v_club,v_call.id,p_entry_id,p_available)
      on conflict(aid_id) do update set available=excluded.available where vote.available is distinct from excluded.available;
  end if;
end;
$$;

-- A captain may include an existing roster entry in this call only, without refreshing the whole roster.
create function public.include_roster_trial_in_call_up(p_call_up_id uuid,p_trial_id uuid)
returns void language plpgsql security definer set search_path='' as $$
declare v_club uuid; v_call public.call_ups; v_trial public.club_trials;
begin
  select club_id into v_club from public.call_ups where id=p_call_up_id;
  if v_club is null then raise exception 'Call-up unavailable' using errcode='42501'; end if;
  perform private.require_admin(v_club);
  perform 1 from public.clubs where id=v_club for update;
  perform private.require_admin(v_club);
  select * into v_call from public.call_ups where id=p_call_up_id and club_id=v_club for update;
  if not found or v_call.status not in ('open','draft','closed') or v_call.ends_at<=clock_timestamp() then
    raise exception 'Call-up unavailable' using errcode='42501';
  end if;
  select * into v_trial from public.club_trials where id=p_trial_id and club_id=v_club and status='active';
  if not found then raise exception 'Trial mismatch' using errcode='42501'; end if;
  delete from public.call_up_trial_exclusions where club_id=v_club and call_up_id=v_call.id and source_trial_id=v_trial.id;
  insert into public.call_up_trials(club_id,call_up_id,source_trial_id,ea_id_snapshot,jersey_number_snapshot,position_snapshot,sort_order_snapshot,trial_created_at)
    values(v_club,v_call.id,v_trial.id,v_trial.ea_id,v_trial.jersey_number,v_trial.position,v_trial.sort_order,v_trial.created_at)
    on conflict(call_up_id,source_trial_id) do nothing;
end;
$$;
create function public.include_roster_aid_in_call_up(p_call_up_id uuid,p_guest_id uuid)
returns void language plpgsql security definer set search_path='' as $$
declare v_club uuid; v_call public.call_ups; v_name text;
begin
  select club_id into v_club from public.call_ups where id=p_call_up_id;
  if v_club is null then raise exception 'Call-up unavailable' using errcode='42501'; end if;
  perform private.require_admin(v_club);
  perform 1 from public.clubs where id=v_club for update;
  perform private.require_admin(v_club);
  select * into v_call from public.call_ups where id=p_call_up_id and club_id=v_club for update;
  if not found or v_call.status not in ('open','draft','closed') or v_call.ends_at<=clock_timestamp() then
    raise exception 'Call-up unavailable' using errcode='42501';
  end if;
  select name into v_name from public.lineup_guests where id=p_guest_id and club_id=v_club and kind='aid' and retained;
  if not found then raise exception 'Aid mismatch' using errcode='42501'; end if;
  if not exists(select 1 from public.call_up_aids where call_up_id=v_call.id and lineup_guest_id=p_guest_id) then
    insert into public.call_up_aids(club_id,call_up_id,body,lineup_guest_id) values(v_club,v_call.id,v_name,p_guest_id);
  end if;
end;
$$;
revoke all on function public.set_call_up_guest_availability(uuid,text,uuid,boolean,date),public.include_roster_trial_in_call_up(uuid,uuid),public.include_roster_aid_in_call_up(uuid,uuid) from public,anon,authenticated;
grant execute on function public.set_call_up_guest_availability(uuid,text,uuid,boolean,date),public.include_roster_trial_in_call_up(uuid,uuid),public.include_roster_aid_in_call_up(uuid,uuid) to authenticated;

create function private.clear_rescheduled_guest_votes() returns trigger language plpgsql security definer set search_path='' as $$
begin
  delete from public.call_up_guest_votes where call_up_id=new.id;
  return null;
end;
$$;
revoke all on function private.clear_rescheduled_guest_votes() from public,anon,authenticated;
create trigger clear_rescheduled_guest_votes after update on public.call_ups for each row
  when (old.local_date is distinct from new.local_date) execute function private.clear_rescheduled_guest_votes();

create or replace function public.restart_call_up(p_call_up_id uuid, p_expected_version integer)
returns public.call_ups language plpgsql security definer set search_path = '' as $$
declare v_club uuid; v_call public.call_ups;
begin
  select club_id into v_club from public.call_ups where id=p_call_up_id;
  perform private.require_admin(v_club);
  perform 1 from public.clubs where id=v_club for update;
  select * into v_call from public.call_ups where id=p_call_up_id and club_id=v_club for update;
  if not found or v_call.ends_at<=clock_timestamp() then
    raise exception 'Call-up unavailable' using errcode='42501';
  end if;
  if p_expected_version is null or p_expected_version<>v_call.status_version then
    raise exception 'Call-up changed' using errcode='40001';
  end if;

  update public.push_deliveries d set state='skipped'
    from public.push_events e where d.event_id=e.id and e.call_up_id=v_call.id
      and e.club_id=v_club and d.state='pending';

  update public.call_ups set status='draft' where id=v_call.id;
  perform public.refresh_call_up_roster(v_call.id,false);
  update public.call_up_players set availability='unanswered',responded_at=null,
    availability_version=availability_version+1,updated_at=clock_timestamp()
    where club_id=v_club and call_up_id=v_call.id;
  delete from public.call_up_guest_votes where club_id=v_club and call_up_id=v_call.id;
  update public.call_ups set status='open',updated_at=clock_timestamp()
    where id=v_call.id returning * into v_call;
  return v_call;
end;
$$;

do $$
begin
  if exists(select 1 from pg_publication where pubname='supabase_realtime' and not puballtables) then
    alter publication supabase_realtime add table public.call_up_guest_votes;
  end if;
end;
$$;
notify pgrst,'reload schema';
commit;
