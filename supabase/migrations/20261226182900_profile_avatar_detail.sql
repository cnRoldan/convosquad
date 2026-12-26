begin;
set local lock_timeout='3s';

-- Keep the existing 128px thumbnail and its existing bound for all roster reads.
-- Detail is an optional larger crop, fetched only when the teammate opens it.
-- It inherits the same ownership, club-sharing RLS and account-delete cascade.
alter table public.profile_avatars add column detail_jpeg_base64 text;
alter table public.profile_avatars add constraint profile_avatars_detail_jpeg check (
  detail_jpeg_base64 is null or (
    octet_length(detail_jpeg_base64) between 8 and 393216
    and octet_length(detail_jpeg_base64) % 4 = 0
    and detail_jpeg_base64 like '/9j/%'
    and detail_jpeg_base64 ~ '^[A-Za-z0-9+/]+={0,2}$'
  )
);

-- Old clients may replace only the thumbnail. Never show the previous photo
-- enlarged after a thumbnail-only update.
create function private.clear_stale_avatar_detail() returns trigger
language plpgsql set search_path='' as $$
begin
  if old.jpeg_base64 is distinct from new.jpeg_base64
    and old.detail_jpeg_base64 is not distinct from new.detail_jpeg_base64 then
    new.detail_jpeg_base64:=null;
  end if;
  return new;
end;
$$;
revoke all on function private.clear_stale_avatar_detail() from public,anon,authenticated,service_role;
create trigger profile_avatar_clear_stale_detail before update of jpeg_base64
  on public.profile_avatars for each row execute function private.clear_stale_avatar_detail();

notify pgrst,'reload schema';
commit;
