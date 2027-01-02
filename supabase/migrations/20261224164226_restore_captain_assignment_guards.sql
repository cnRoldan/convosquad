begin;
-- The captain-quota replacement omitted two guards that the app still enforces.
-- Restore them at the RPC boundary, without changing entitlement or member data.
create or replace function public.set_club_member(p_club_id uuid, p_user_id uuid, p_role public.club_role, p_is_active boolean)
returns public.club_members language plpgsql security definer set search_path = '' as $$
declare v_member public.club_members; v_owner uuid;
begin
  select created_by into v_owner from public.clubs where id = p_club_id for update;
  perform private.require_admin(p_club_id);
  select * into v_member from public.club_members where club_id = p_club_id and user_id = p_user_id for update;
  if not found then raise exception 'Member not found' using errcode = '22023'; end if;
  if p_user_id = v_owner and (p_role is distinct from 'admin' or p_is_active is distinct from true) then
    raise exception 'Club creator must remain captain' using errcode = '23514';
  end if;
  if p_role = 'admin' and p_is_active and (v_member.role <> 'admin' or not v_member.is_active)
    and p_user_id is distinct from v_owner
    and (not v_member.is_active or not exists(select 1 from public.players
      where club_id=p_club_id and user_id=p_user_id and is_active)) then
    raise exception 'An active registered player is required' using errcode='23514';
  end if;
  if v_member.role = 'admin' and v_member.is_active and (p_role <> 'admin' or not p_is_active)
    and (select count(*) from public.club_members where club_id = p_club_id and role = 'admin' and is_active) = 1 then
    raise exception 'Cannot remove the last active admin' using errcode = '23514';
  end if;
  if p_role = 'admin' and p_is_active and (v_member.role <> 'admin' or not v_member.is_active)
    and not private.has_club_premium(p_club_id)
    and (select count(*) from public.club_members where club_id = p_club_id and role = 'admin' and is_active) >= 2 then
    raise exception 'Premium is required for more than two captains' using errcode = 'P0001';
  end if;
  update public.club_members set role = p_role, is_active = p_is_active where id = v_member.id returning * into v_member;
  return v_member;
end;
$$;
commit;
