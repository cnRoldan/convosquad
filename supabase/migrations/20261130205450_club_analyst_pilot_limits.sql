begin;

-- Keep only bounded usage counters, never questions, answers or provider IDs.
create table private.club_analyst_usage (
  scope text not null check (scope in ('global_month','club_month','member_day')),
  bucket date not null,
  club_id uuid not null,
  member_id uuid not null,
  calls integer not null check (calls between 1 and 1800),
  primary key (scope,bucket,club_id,member_id)
);
alter table private.club_analyst_usage enable row level security;
revoke all on private.club_analyst_usage from public, anon, authenticated, service_role;

create function public.reserve_club_analyst_request(p_club_id uuid,p_user_id uuid)
returns text language plpgsql security definer set search_path='' as $$
declare
  utc_day date := (now() at time zone 'UTC')::date;
  utc_month date := date_trunc('month',utc_day)::date;
  empty_id constant uuid := '00000000-0000-0000-0000-000000000000';
begin
  if not exists (
    select 1 from public.club_members
    where club_id=p_club_id and user_id=p_user_id and is_active
  ) then return 'forbidden'; end if;

  -- Serialize the small reservation transaction across concurrent Edge requests.
  perform pg_advisory_xact_lock(61732461, 190027);
  if not private.has_club_premium(p_club_id) then return 'forbidden'; end if;
  if exists (
    select 1 from private.club_analyst_usage u
    where (u.scope='global_month' and u.bucket=utc_month and u.calls>=1800)
       or (u.scope='club_month' and u.bucket=utc_month and u.club_id=p_club_id and u.calls>=1500)
       or (u.scope='member_day' and u.bucket=utc_day and u.club_id=p_club_id and u.member_id=p_user_id and u.calls>=20)
  ) then return 'quota'; end if;

  delete from private.club_analyst_usage where bucket<utc_day-45;
  insert into private.club_analyst_usage(scope,bucket,club_id,member_id,calls) values
    ('global_month',utc_month,empty_id,empty_id,1),
    ('club_month',utc_month,p_club_id,empty_id,1),
    ('member_day',utc_day,p_club_id,p_user_id,1)
  on conflict (scope,bucket,club_id,member_id) do update set calls=private.club_analyst_usage.calls+1;
  return 'reserved';
end;
$$;
revoke all on function public.reserve_club_analyst_request(uuid,uuid) from public, anon, authenticated;
grant execute on function public.reserve_club_analyst_request(uuid,uuid) to service_role;
notify pgrst,'reload schema';
commit;
