begin;

-- Return only the sign-in ID for the exact roster link the captain is viewing,
-- including links to inactive memberships. Never accept a standalone account ID.
create function public.read_player_linked_account(
  p_club_id uuid, p_player_id uuid, p_expected_link_version uuid
) returns text language plpgsql stable security definer set search_path='' as $$
declare v_username text;
begin
  perform private.require_admin(p_club_id);
  select a.username into v_username
    from public.players p join public.profiles a on a.id=p.user_id
    where p.club_id=p_club_id and p.id=p_player_id
      and p.account_link_version=p_expected_link_version;
  return v_username;
end;
$$;
revoke all on function public.read_player_linked_account(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.read_player_linked_account(uuid,uuid,uuid) to authenticated;
notify pgrst,'reload schema';
commit;
