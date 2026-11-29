begin;

-- Verified publications are historical club records, not EA player identity links.
create table private.club_vpg_player_awards (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs(id) on delete cascade,
  vpg_team_id integer not null check (vpg_team_id > 0),
  league_name text not null check (char_length(btrim(league_name)) between 1 and 120),
  league_slug text not null check (league_slug ~ '^[a-z0-9-]{1,80}$'),
  season smallint not null check (season between 1 and 999),
  kind text not null check (kind in ('season_xi', 'month_xi', 'week_xi')),
  period_key text not null check (period_key ~ '^[a-z0-9-]{1,30}$'),
  players text[] not null check (cardinality(players) between 1 and 11),
  source_url text not null check (
    source_url ~ '^https://pbs[.]twimg[.]com/media/[A-Za-z0-9_-]{1,100}[.](jpg|png)$'
    or source_url ~ '^https://x[.]com/VPG_Spain/status/[0-9]{1,25}$'
  ),
  unique (club_id, vpg_team_id, league_slug, season, kind, period_key)
);
alter table private.club_vpg_player_awards enable row level security;
revoke all on private.club_vpg_player_awards from public,anon,authenticated,service_role;

create function private.read_club_vpg_awards(p_club_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  perform private.require_user();
  if not private.is_member(p_club_id) then raise exception 'Not authorized' using errcode='42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id',a.id,'kind',a.kind,'league',a.league_name,'season',a.season,
      'period',a.period_key,'players',a.players,'source',a.source_url)
      order by a.season desc,a.league_slug,a.kind,a.period_key,a.id)
    from private.club_vpg_player_awards a where a.club_id=p_club_id
  ),'[]'::jsonb);
end;
$$;
revoke all on function private.read_club_vpg_awards(uuid) from public,anon,authenticated,service_role;
grant execute on function private.read_club_vpg_awards(uuid) to authenticated;

create function public.read_club_vpg_awards(p_club_id uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  select private.read_club_vpg_awards(p_club_id);
$$;
revoke all on function public.read_club_vpg_awards(uuid) from public,anon,authenticated;
grant execute on function public.read_club_vpg_awards(uuid) to authenticated;

notify pgrst,'reload schema';
commit;
