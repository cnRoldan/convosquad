begin;

-- The tournament card and the score are curated official records, not EA telemetry.
create table private.club_tournament_entries (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs(id) on delete cascade,
  ea_club_id text not null check (ea_club_id ~ '^[1-9][0-9]{0,19}$'),
  platform text not null check (platform in ('common-gen5', 'common-gen4')),
  edition smallint not null check (edition between 24 and 99),
  organizer text not null check (char_length(trim(organizer)) between 1 and 120),
  tournament text not null check (char_length(trim(tournament)) between 1 and 120),
  played_on date not null,
  placement smallint check (placement between 1 and 999),
  source_url text not null check (source_url ~ '^https://transferplay[.]app/en/organizations/[a-z0-9-]+/leagues/[a-z0-9-]+/[a-z0-9-]+$'),
  unique (club_id, source_url),
  unique (club_id, id, ea_club_id, platform)
);
create index club_tournament_entries_recent on private.club_tournament_entries (club_id, ea_club_id, played_on desc, id desc);
-- Permit a scoped FK so a cross-club, cross-platform, or cross-EA-ID link cannot be stored.
alter table private.ea_history_matches
  add constraint ea_history_scoped_archive_id unique (club_id, ea_club_id, platform, id);
create table private.club_tournament_results (
  club_id uuid not null,
  entry_id uuid not null,
  ea_club_id text not null,
  platform text not null,
  match_key text not null check (char_length(trim(match_key)) between 1 and 120),
  opponent text not null check (char_length(trim(opponent)) between 1 and 120),
  sequence smallint not null check (sequence between 1 and 999),
  goals_for smallint not null check (goals_for between 0 and 999),
  goals_against smallint not null check (goals_against between 0 and 999),
  source_url text check (source_url ~ '^https://transferplay[.]app/en/matches/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  ea_archive_id uuid,
  primary key (entry_id, match_key),
  unique (entry_id, sequence),
  unique (club_id, source_url),
  unique (club_id, ea_archive_id),
  foreign key (club_id, entry_id, ea_club_id, platform)
    references private.club_tournament_entries(club_id, id, ea_club_id, platform) on delete cascade,
  foreign key (club_id, ea_club_id, platform, ea_archive_id)
    references private.ea_history_matches(club_id, ea_club_id, platform, id) on delete set null (ea_archive_id)
);
alter table private.club_tournament_entries enable row level security;
alter table private.club_tournament_results enable row level security;
revoke all on private.club_tournament_entries, private.club_tournament_results from public, anon, authenticated, service_role;

-- VPG honours are tied to the continuing club, not a particular EA edition.
create table private.club_vpg_honours (
  club_id uuid not null references public.clubs(id) on delete cascade,
  vpg_team_id integer not null check (vpg_team_id>0),
  league_slug text not null check (league_slug ~ '^[a-z0-9-]{1,80}$'),
  league_name text not null check (char_length(trim(league_name)) between 1 and 120),
  season smallint not null check (season between 1 and 999),
  played smallint not null check (played>0),
  points smallint not null check (points>=0),
  primary key (club_id,vpg_team_id,league_slug,season)
);
alter table private.club_vpg_honours enable row level security;
revoke all on private.club_vpg_honours from public,anon,authenticated,service_role;

create function public.read_club_tournament_record(p_club_id uuid, p_ea_club_id text default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare target text;
begin
  perform private.require_user();
  if not private.is_member(p_club_id) then
    raise exception 'Not authorized' using errcode='42501';
  end if;
  target := p_ea_club_id;
  if target is null then
    select ea_club_id into target from public.club_ea_links where club_id=p_club_id;
    if target is null then
      select ea_club_id into target from private.ea_history_periods
        where club_id=p_club_id order by began_at desc limit 1;
    end if;
  end if;
  return (
    with entries as (
      select * from private.club_tournament_entries
       where club_id=p_club_id and ea_club_id=target
    ), results as (
      select r.* from private.club_tournament_results r join entries e on e.id=r.entry_id
    ), archive as (
      select
        coalesce(r.goals_for, private.ea_stat_number(coalesce(m.payload->'clubs'->m.ea_club_id->>'score',m.payload->'clubs'->m.ea_club_id->>'goals'))) as gf,
        coalesce(r.goals_against, opp.score) as ga,
        r.ea_archive_id is not null as linked
      from private.ea_history_matches m left join results r on r.ea_archive_id=m.id
      left join lateral (
        select case when count(*)=1 then max(private.ea_stat_number(coalesce(o.value->>'score',o.value->>'goals'))) end as score
        from jsonb_each(case when jsonb_typeof(m.payload->'clubs')='object' then m.payload->'clubs' else '{}'::jsonb end) o
        where o.key<>m.ea_club_id
      ) opp on r.ea_archive_id is null
      where m.club_id=p_club_id and m.ea_club_id=target
    ), participants as (
      select e.edition,m.platform,m.played_at,m.id,p.key as player_id,p.value as stats
      from results r join entries e on e.id=r.entry_id
      join private.ea_history_matches m on m.id=r.ea_archive_id
      cross join lateral jsonb_each(case when jsonb_typeof(m.payload->'players'->m.ea_club_id)='object'
        then m.payload->'players'->m.ea_club_id else '{}'::jsonb end) p
      where p.key ~ '^[1-9][0-9]{0,19}$' and (
        private.ea_stat_number(p.value->>'secondsPlayed')>0
        or private.ea_stat_number(p.value->>'passesmade')>0
        or private.ea_stat_number(p.value->>'passattempts')>0
        or private.ea_stat_number(p.value->>'goals')>0
        or private.ea_stat_number(p.value->>'assists')>0
        or private.ea_stat_number(p.value->>'saves')>0
      )
    ), player_totals as (
      select edition,platform,player_id,count(*) as appearances,
        sum(private.ea_stat_number(stats->>'goals')) as goals,sum(private.ea_stat_number(stats->>'assists')) as assists,
        (array_agg(nullif(left(trim(stats->>'playername'),100),'') order by played_at desc,id desc)
          filter(where nullif(trim(stats->>'playername'),'') is not null))[1] as name
      from participants
      group by edition,platform,player_id
    ), recent_players as (
      select * from player_totals order by edition desc,appearances desc,goals desc nulls last,platform,player_id limit 50
    ), recent as (
      select e.*, coalesce((select jsonb_agg(jsonb_build_object('id',r.match_key,'opponent',r.opponent,
        'goalsFor',r.goals_for,'goalsAgainst',r.goals_against,'sourceUrl',r.source_url,'linked',r.ea_archive_id is not null)
        order by r.sequence) from results r where r.entry_id=e.id),'[]') as matches
      from (select * from entries order by played_on desc,id desc limit 25) e
    )
    select jsonb_build_object(
      'eaClubId',target,
      'titles',(select count(*) from entries where placement=1)+(select count(*) from private.club_vpg_honours where club_id=p_club_id),
      'tournamentCount',(select count(*) from entries),
      'vpgHonours',coalesce((select jsonb_agg(jsonb_build_object('id',concat(h.vpg_team_id,':',h.league_slug,':',h.season),
        'name',h.league_name,'slug',h.league_slug,'season',h.season,'played',h.played,'points',h.points)
        order by h.season desc,h.league_slug,h.vpg_team_id) from private.club_vpg_honours h where h.club_id=p_club_id),'[]'),
      'officialMatches',(select count(*) from results),
      'officialWins',(select count(*) from results where goals_for>goals_against),
      'officialDraws',(select count(*) from results where goals_for=goals_against),
      'officialLosses',(select count(*) from results where goals_for<goals_against),
      'officialGoalsFor',(select coalesce(sum(goals_for),0) from results),
      'officialGoalsAgainst',(select coalesce(sum(goals_against),0) from results),
      'playerMatchCoverage',(select count(distinct id) from participants),
      'officialPlayers',coalesce((select jsonb_agg(jsonb_build_object('id',player_id,'name',name,'edition',edition,
        'platform',platform,'appearances',appearances,'goals',goals,'assists',assists)
        order by edition desc,appearances desc,goals desc nulls last,platform,player_id) from recent_players),'[]'),
      'archive',(select jsonb_build_object('matches',count(*),'scored',count(*) filter(where gf is not null and ga is not null),
        'wins',count(*) filter(where gf>ga),'draws',count(*) filter(where gf=ga),'losses',count(*) filter(where gf<ga),
        'goalsFor',sum(gf) filter(where ga is not null),'goalsAgainst',sum(ga) filter(where gf is not null),
        'linked',count(*) filter(where linked)) from archive),
      'tournaments',coalesce((select jsonb_agg(jsonb_build_object('id',id,'edition',edition,'organizer',organizer,
         'name',tournament,'day',played_on,'placement',placement,'sourceUrl',source_url,'matches',matches)
         order by played_on desc,id desc) from recent),'[]')
    )
  );
end;
$$;
revoke all on function public.read_club_tournament_record(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.read_club_tournament_record(uuid,text) to authenticated;
notify pgrst,'reload schema';
commit;
