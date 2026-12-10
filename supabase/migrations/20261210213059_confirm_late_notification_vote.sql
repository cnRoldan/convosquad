begin;

create or replace function public.respond_from_notification(p_club_id uuid,p_call_up_id uuid,p_availability public.availability_status,p_action_id text)
returns public.call_up_players language plpgsql security definer set search_path='' as $$
declare v_user uuid:=private.require_user(); v_entry public.call_up_players; v_action private.push_response_actions; v_call public.call_ups;
begin
  if p_action_id is null or char_length(p_action_id) not between 1 and 200 then raise exception 'Invalid action' using errcode='22023'; end if;
  perform 1 from public.clubs where id=p_club_id for update;
  if not private.is_member(p_club_id) then raise exception 'Not a member' using errcode='42501'; end if;
  -- Use the same lock order as respond_to_call_up. The availability RPC
  -- intentionally allows late withdrawals when requested from the app.
  select * into v_call from public.call_ups where id=p_call_up_id and club_id=p_club_id for update;
  select * into v_entry from public.call_up_players where call_up_id=p_call_up_id and club_id=p_club_id and user_id=v_user for update;
  if not found then raise exception 'No linked player' using errcode='42501'; end if;
  select * into v_action from private.push_response_actions where user_id=v_user and action_id=p_action_id;
  if found then
    if v_action.call_up_id<>p_call_up_id or v_action.availability<>p_availability then raise exception 'Action key reused' using errcode='22023'; end if;
    return v_entry;
  end if;
  if v_call.status not in ('open','closed') or v_call.ends_at<=clock_timestamp() then
    raise exception 'Call-up is no longer active' using errcode='42501';
  end if;
  if p_availability is not null and p_availability in ('available','unavailable','backup')
    and (v_call.status='closed' or v_call.closes_at<=clock_timestamp()) then
    if p_availability='available' then raise exception 'Voting deadline passed' using errcode='P0031'; end if;
    if p_availability<>v_entry.availability then
      raise exception 'Open the call-up to confirm a late change' using errcode='P0064';
    end if;
  end if;
  select * into v_entry from public.respond_to_call_up(v_entry.id,p_availability);
  insert into private.push_response_actions(user_id,action_id,call_up_id,availability) values(v_user,p_action_id,p_call_up_id,p_availability);
  return v_entry;
end;
$$;

commit;
