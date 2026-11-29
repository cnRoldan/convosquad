begin;

-- Published schedules are not official results. Keep them out of Palmarés and player totals.
create table private.club_relay_schedules (
  club_id uuid not null references public.clubs(id) on delete cascade,
  ea_club_id text not null check (ea_club_id ~ '^[1-9][0-9]{0,19}$'),
  platform text not null check (platform in ('common-gen5', 'common-gen4')),
  source_url text not null check (source_url ~ '^https://transferplay[.]app/en/organizations/[a-z0-9-]+/leagues/[a-z0-9-]+/[a-z0-9-]+$'),
  source_club_id uuid not null,
  tournament text not null check (char_length(trim(tournament)) between 1 and 120),
  organizer text not null check (char_length(trim(organizer)) between 1 and 120),
  event_day date not null,
  group_name text check (char_length(trim(group_name)) between 1 and 32),
  semifinal_at timestamptz,
  final_at timestamptz,
  primary key (club_id, source_url)
);
create table private.club_relay_fixtures (
  club_id uuid not null,
  source_url text not null,
  fixture_id uuid not null,
  opponent text not null check (char_length(trim(opponent)) between 1 and 120),
  kickoff_at timestamptz not null,
  primary key (club_id, source_url, fixture_id),
  foreign key (club_id, source_url) references private.club_relay_schedules on delete cascade
);
alter table private.club_relay_schedules enable row level security;
alter table private.club_relay_fixtures enable row level security;
revoke all on private.club_relay_schedules, private.club_relay_fixtures from public, anon, authenticated, service_role;

create function public.read_club_relay_schedules(p_club_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  perform private.require_user();
  if not private.is_member(p_club_id) then
    raise exception 'Not authorized' using errcode='42501';
  end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'name',s.tournament, 'organizer',s.organizer, 'day',s.event_day,
      'sourceUrl',s.source_url, 'groupName',s.group_name, 'semifinalAt',s.semifinal_at, 'finalAt',s.final_at,
      'fixtures',coalesce((
        select jsonb_agg(jsonb_build_object('id',f.fixture_id,'opponent',f.opponent,'kickoffAt',f.kickoff_at)
          order by f.kickoff_at,f.fixture_id)
        from private.club_relay_fixtures f where f.club_id=s.club_id and f.source_url=s.source_url
      ),'[]'::jsonb)
    ) order by s.event_day desc,s.source_url),'[]'::jsonb)
    from (
      select x.* from private.club_relay_schedules x
      join public.club_ea_links l on l.club_id=x.club_id and l.ea_club_id=x.ea_club_id and l.platform=x.platform
      where x.club_id=p_club_id order by x.event_day desc,x.source_url limit 25
    ) s
  );
end;
$$;
revoke all on function public.read_club_relay_schedules(uuid) from public, anon, authenticated, service_role;
grant execute on function public.read_club_relay_schedules(uuid) to authenticated;
notify pgrst,'reload schema';
commit;
