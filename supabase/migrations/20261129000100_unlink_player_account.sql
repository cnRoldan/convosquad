begin;

-- A confirmation must refer to this exact link, even if the same account was
-- unlinked and linked again while a captain had the dialog open.
alter table public.players add column account_link_version uuid not null default gen_random_uuid();

create function private.refresh_player_account_link_version() returns trigger
language plpgsql set search_path='' as $$
begin
  if new.user_id is distinct from old.user_id then
    new.account_link_version := pg_catalog.gen_random_uuid();
  end if;
  return new;
end;
$$;
create trigger refresh_player_account_link_version before update of user_id on public.players
for each row execute function private.refresh_player_account_link_version();
revoke all on function private.refresh_player_account_link_version() from public,anon,authenticated;

create function public.unlink_player_account(
  p_club_id uuid, p_player_id uuid, p_expected_user_id uuid, p_expected_link_version uuid
) returns public.players language plpgsql security definer set search_path='' as $$
declare v_player public.players; v_cutoff timestamptz;
begin
  -- Same lock order as link, membership management, and scheduled generation.
  perform private.require_admin(p_club_id);
  perform 1 from public.clubs where id=p_club_id for update;
  perform private.require_admin(p_club_id);
  select * into v_player from public.players
    where id=p_player_id and club_id=p_club_id for update;
  if not found or p_expected_user_id is null or v_player.user_id is distinct from p_expected_user_id
    or p_expected_link_version is null or v_player.account_link_version is distinct from p_expected_link_version then
    raise exception 'Player account link has changed' using errcode='P0059';
  end if;

  -- Serialize against updates to call-up status and votes. Clear the old
  -- snapshot identity before the roster sync trigger observes the card change.
  -- Closed call-ups still permit late responses until ends_at.
  perform c.id from public.call_ups c where c.club_id=p_club_id
    and c.status in ('draft','open','closed') and c.ends_at>clock_timestamp()
    order by c.id for update;
  v_cutoff := clock_timestamp();
  update public.call_up_players s
    set user_id=null, availability='unanswered', responded_at=null, auto_response=false, updated_at=v_cutoff
    from public.call_ups c
    where s.club_id=p_club_id and s.source_player_id=p_player_id and s.user_id=p_expected_user_id
      and c.id=s.call_up_id and c.club_id=s.club_id and c.status in ('draft','open','closed') and c.ends_at>v_cutoff;
  update public.players set user_id=null where id=p_player_id and club_id=p_club_id returning * into v_player;
  return v_player;
end;
$$;

revoke all on function public.unlink_player_account(uuid,uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.unlink_player_account(uuid,uuid,uuid,uuid) to authenticated;
notify pgrst,'reload schema';
commit;
