import { readFile } from 'node:fs/promises';

const args=process.argv.slice(2);
const apply=args.length===1 && args[0]==='--apply-confirmed-wabi-sabi-16306';
if (args.length && !apply) throw new Error('Use no arguments for a rollback-only preview, or --apply-confirmed-wabi-sabi-16306 for the reviewed load');
const pilot=JSON.parse(await readFile(new URL('../supabase/tests/fixtures/wabi-sabi-fc27-tournaments.json',import.meta.url),'utf8'));
if (pilot.eaClubId!=='16306' || pilot.platform!=='common-gen5' || pilot.edition!==27 ||
    pilot.profileUrl!=='https://transferplay.app/en/clubs/wabi-sabi-1') throw new Error('Unexpected pilot identity');
const payload=JSON.stringify(pilot.tournaments);
const count=pilot.tournaments.reduce((n,t)=>n+t.matches.length,0);
if (payload.includes('$pilot$') || payload.includes('$load$') || pilot.tournaments.length!==5 || count!==21) throw new Error('Unexpected pilot manifest');

process.stdout.write(`begin;
set local lock_timeout='5s';
set local statement_timeout='20s';

do $load$
declare
  input constant jsonb := $pilot$${payload}$pilot$::jsonb;
  candidate uuid;
  target uuid;
  candidate_count integer := 0;
  entry jsonb;
  result record;
  entry_id uuid;
  loaded integer := 0;
  titles integer := 0;
  wins integer := 0;
  draws integer := 0;
  losses integer := 0;
  gf integer := 0;
  ga integer := 0;
  result_for integer;
  result_against integer;
begin
  -- Same club lock as the link editor; recheck the active identity after the lock.
  for candidate in
    select c.id from public.clubs c join public.club_ea_links l on l.club_id=c.id
    where l.ea_club_id='16306' and l.platform='common-gen5' order by c.id for update of c
  loop
    target := candidate;
    candidate_count := candidate_count+1;
  end loop;
  if candidate_count<>1 or not exists (
    select 1 from public.clubs c join public.club_ea_links l on l.club_id=c.id
    where c.id=target and lower(trim(c.name))='wabi sabi'
      and l.ea_club_id='16306' and l.platform='common-gen5'
    for share of l
  ) then
    raise exception 'Expected exactly the confirmed Wabi Sabi EA link (16306, common-gen5)';
  end if;

  for entry in select value from jsonb_array_elements(input) loop
    insert into private.club_tournament_entries
      (club_id,ea_club_id,platform,edition,organizer,tournament,played_on,placement,source_url)
    values(target,'16306','common-gen5',27,entry->>'organizer',entry->>'name',(entry->>'day')::date,
      (entry->>'placement')::smallint,entry->>'sourceUrl')
    on conflict (club_id,source_url) do update set organizer=excluded.organizer,tournament=excluded.tournament,
      played_on=excluded.played_on,placement=excluded.placement
    where club_tournament_entries.ea_club_id=excluded.ea_club_id and club_tournament_entries.platform=excluded.platform
      and club_tournament_entries.edition=excluded.edition
    returning id into entry_id;
    if not found then raise exception 'Existing tournament belongs to another EA identity or edition'; end if;
    if (entry->>'placement')::integer=1 then titles := titles+1; end if;

    for result in select value,ordinality from jsonb_array_elements(entry->'matches') with ordinality loop
      result_for := (result.value->>'goalsFor')::integer;
      result_against := (result.value->>'goalsAgainst')::integer;
      insert into private.club_tournament_results
        (club_id,entry_id,ea_club_id,platform,match_key,opponent,sequence,goals_for,goals_against,source_url)
      values(target,entry_id,'16306','common-gen5',split_part(result.value->>'sourceUrl','/',6),
        result.value->>'opponent',result.ordinality,result_for,result_against,result.value->>'sourceUrl')
      on conflict on constraint club_tournament_results_pkey do update set opponent=excluded.opponent,
        goals_for=excluded.goals_for,goals_against=excluded.goals_against;
      loaded := loaded+1;
      gf := gf+result_for; ga := ga+result_against;
      if result_for>result_against then wins := wins+1;
      elsif result_for<result_against then losses := losses+1;
      else draws := draws+1; end if;
    end loop;
  end loop;
  if (titles,loaded,wins,draws,losses,gf,ga) is distinct from (3,21,16,2,3,43,17) then
    raise exception 'Pilot totals do not match the reviewed results';
  end if;
  -- VPG's completed season 11 table and provider team 36786 were independently checked.
  insert into private.club_vpg_honours(club_id,vpg_team_id,league_slug,league_name,season,played,points)
  values(target,36786,'quinta-division-d','Quinta División D',11,30,66)
  on conflict(club_id,vpg_team_id,league_slug,season) do update
    set league_name=excluded.league_name,played=excluded.played,points=excluded.points;
  raise notice 'VPG España: champion, Quinta Division D season 11 (66 points, 30 played).';
  raise notice 'Wabi Sabi FC27: 5 tournaments, % titles, % results; % wins, % draws, % losses; %-% goals.',
    titles,loaded,wins,draws,losses,gf,ga;
end;
$load$;

${apply?'commit':'rollback'};
`);
