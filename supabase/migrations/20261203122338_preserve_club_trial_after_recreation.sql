begin;

-- Keep the deadline even when the foreign key is cleared by club deletion.
alter table public.club_trial_claims add column expires_at timestamptz;
update public.club_trial_claims as claims
set expires_at = coalesce(
  (select clubs.trial_ends_at from public.clubs where clubs.id = claims.first_club_id),
  claims.claimed_at + interval '10 days'
);
alter table public.club_trial_claims alter column expires_at set not null;

-- Recover an unambiguous replacement created under the old rule. If several
-- live clubs qualify, leave the claim free for the next deliberate creation.
with candidates as (
  select claims.user_id, club.id,
    count(*) over (partition by claims.user_id) as candidate_count
  from public.club_trial_claims as claims
  join public.clubs as club on club.created_by = claims.user_id
  join public.club_members as member on member.club_id = club.id
    and member.user_id = claims.user_id and member.role = 'admin' and member.is_active
  where claims.first_club_id is null
    and claims.expires_at > statement_timestamp()
    and club.created_at > claims.claimed_at
    and club.created_at < claims.expires_at
), assigned as (
  update public.club_trial_claims as claims
  set first_club_id = candidates.id
  from candidates
  where claims.user_id = candidates.user_id and candidates.candidate_count = 1
  returning claims.first_club_id, claims.expires_at
)
update public.clubs as club
set trial_ends_at = assigned.expires_at
from assigned
where club.id = assigned.first_club_id and club.trial_ends_at < assigned.expires_at;

create or replace function public.create_club(p_name text, p_description text default null, p_timezone text default 'Europe/Madrid', p_is_public boolean default false)
returns public.clubs language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := private.require_user();
  v_club public.clubs;
  v_started_at timestamptz := clock_timestamp();
  v_trial_end timestamptz;
begin
  if exists(select 1 from public.clubs where lower(name)=lower(btrim(p_name))) then raise exception 'Club name already in use' using errcode='23505'; end if;
  insert into public.clubs(name, description, timezone, is_public, created_by, created_at, trial_ends_at)
  values (btrim(p_name), nullif(btrim(p_description), ''), p_timezone, p_is_public, v_user, v_started_at, v_started_at)
  returning * into v_club;

  -- The primary key serializes parallel creations: at most one live club owns
  -- the trial. A replacement keeps the exact deadline; it never resets it.
  insert into public.club_trial_claims as claims(user_id, first_club_id, claimed_at, expires_at)
  values (v_user, v_club.id, v_started_at, v_started_at + interval '10 days')
  on conflict (user_id) do update set first_club_id = excluded.first_club_id
  where claims.first_club_id is null and claims.expires_at > clock_timestamp()
  returning expires_at into v_trial_end;

  if v_trial_end is not null then
    update public.clubs set trial_ends_at = v_trial_end where id = v_club.id returning * into v_club;
  end if;
  insert into public.club_members(club_id, user_id, role) values (v_club.id, v_user, 'admin');
  return v_club;
end;
$$;

commit;
