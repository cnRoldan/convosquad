begin;
set local lock_timeout='3s';

-- Account-owned thumbnails, not public paths or fields embedded in player rows.
-- Keeping these small in Postgres makes account deletion an actual cascade, with
-- no orphaned storage object and no signed URL that survives a membership change.
create table public.profile_avatars (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  jpeg_base64 text not null,
  constraint profile_avatars_small_jpeg check (
    octet_length(jpeg_base64) between 8 and 32768
    and octet_length(jpeg_base64) % 4 = 0
    and jpeg_base64 like '/9j/%'
    and jpeg_base64 ~ '^[A-Za-z0-9+/]+={0,2}$'
  )
);

alter table public.profile_avatars enable row level security;
revoke all on public.profile_avatars from public, anon, authenticated;
grant select, insert, update, delete on public.profile_avatars to authenticated;

create policy profile_avatars_read_shared on public.profile_avatars for select to authenticated
  using (user_id = (select auth.uid()) or private.shares_club(user_id));
create policy profile_avatars_insert_own on public.profile_avatars for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy profile_avatars_update_own on public.profile_avatars for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy profile_avatars_delete_own on public.profile_avatars for delete to authenticated
  using (user_id = (select auth.uid()));

notify pgrst,'reload schema';
commit;
