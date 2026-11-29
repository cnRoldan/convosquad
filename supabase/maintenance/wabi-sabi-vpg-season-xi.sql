-- Manually apply once after the awards schema. Does not import aliases into player accounts.
begin;
do $$
declare target uuid;
begin
  select h.club_id into strict target
  from private.club_vpg_honours h
  join public.club_ea_links l on l.club_id=h.club_id and l.ea_club_id='16306' and l.platform='common-gen5'
  where h.vpg_team_id=36786 and h.league_slug='quinta-division-d' and h.season=11;

  insert into private.club_vpg_player_awards(club_id,vpg_team_id,league_slug,league_name,season,kind,period_key,players,source_url)
    values(target,36786,'quinta-division-d','Quinta División D',11,'season_xi','season',
      array['MANOLIKO91','K1MBOWX','JD1EGOO','LADEUNQUERA'],'https://pbs.twimg.com/media/HVVNVnXW4AEntZZ.jpg')
    on conflict(club_id,vpg_team_id,league_slug,season,kind,period_key) do nothing;
end;
$$;
commit;
