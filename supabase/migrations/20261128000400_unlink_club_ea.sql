begin;
create function public.unlink_club_ea(p_club_id uuid,p_expected_ea_id text)
returns boolean language plpgsql security definer set search_path='' as $$
declare current_id text;
begin
  perform private.require_admin(p_club_id);
  if p_expected_ea_id is null or p_expected_ea_id !~ '^[1-9][0-9]{0,19}$' then
    raise exception 'Invalid EA club' using errcode='22023';
  end if;
  -- Use the same lock as linking so an old confirmation cannot remove a newer club.
  perform 1 from public.clubs where id=p_club_id for update;
  select ea_club_id into current_id from public.club_ea_links where club_id=p_club_id;
  if current_id is null then return false; end if;
  if current_id is distinct from p_expected_ea_id then
    raise exception 'Club link changed; reload' using errcode='P4201';
  end if;
  delete from public.club_ea_links where club_id=p_club_id;
  return true;
end;
$$;
revoke all on function public.unlink_club_ea(uuid,text) from public,anon;
grant execute on function public.unlink_club_ea(uuid,text) to authenticated;
notify pgrst,'reload schema';
commit;
