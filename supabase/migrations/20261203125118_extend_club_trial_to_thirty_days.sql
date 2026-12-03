begin;

-- Keep the original account trial start. Extend only unexpired free trials;
-- do not reopen expired trials or modify paid club entitlements.
with extended as (
  update public.club_trial_claims as claims
  set expires_at = claims.claimed_at + interval '30 days'
  where claims.expires_at > statement_timestamp()
    and claims.expires_at < claims.claimed_at + interval '30 days'
    and (claims.first_club_id is null or not private.has_club_activation(claims.first_club_id))
  returning claims.first_club_id, claims.expires_at
)
update public.clubs as club
set trial_ends_at = extended.expires_at
from extended
where club.id = extended.first_club_id and club.trial_ends_at < extended.expires_at;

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
  values (v_user, v_club.id, v_started_at, v_started_at + interval '30 days')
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
