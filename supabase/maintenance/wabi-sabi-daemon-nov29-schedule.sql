-- Verified seasons and fixture identifiers from the published TransferPlay calendar.
begin;
do $$
declare
  target uuid;
  season_url constant text := 'https://transferplay.app/en/organizations/daemon-legends-1/leagues/relampagos-daemon/relampago-2-2911';
begin
  select distinct e.club_id into strict target
    from private.club_tournament_entries e
    join public.club_ea_links l on (l.club_id,l.ea_club_id,l.platform)=(e.club_id,e.ea_club_id,e.platform)
    where e.ea_club_id='16306' and e.platform='common-gen5' and e.edition=27
      and e.source_url='https://transferplay.app/en/organizations/daemon-legends-1/leagues/relampagos-daemon/relampago-1-2611';

  insert into private.club_relay_schedules(club_id,ea_club_id,platform,source_url,source_club_id,tournament,organizer,event_day,group_name,semifinal_at,final_at)
    values(target,'16306','common-gen5',season_url,'43a3ce33-b360-4eb6-8dd5-38eaaa0625f5',
      'Relámpago 2 (29/11)','DAEMON LEGENDS',date '2026-11-29','B','2026-11-29 22:20:00+00','2026-11-29 22:40:00+00')
    on conflict(club_id,source_url) do nothing;

  insert into private.club_relay_fixtures(club_id,source_url,fixture_id,opponent,kickoff_at) values
    (target,season_url,'fb17d5f8-f682-4cb3-97b4-f2a084ff4284','Zenithf Fc','2026-11-29 21:20:00+00'),
    (target,season_url,'f2f65ec4-63b6-4e58-a5ff-4f93964cb20b','Sinsajo IMP','2026-11-29 21:40:00+00'),
    (target,season_url,'864ad7b8-db2a-43d4-bca1-11e51726f13b','Birmingham CB','2026-11-29 22:00:00+00')
    on conflict(club_id,source_url,fixture_id) do nothing;
end;
$$;
commit;
