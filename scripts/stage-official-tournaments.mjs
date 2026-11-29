const source = 'https://transferplay.app/en';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const dayPattern = /^\d{4}-\d{2}-\d{2}$/;
const bounded = value => typeof value === 'string' && value.trim().length > 0 && value.trim().length <= 120;
const integer = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;

function validate(pilot, clubId) {
  if (!uuid.test(clubId ?? '') || !pilot || typeof pilot.eaClubId !== 'string' || !/^[1-9][0-9]{0,19}$/.test(pilot.eaClubId)
    || !['common-gen4','common-gen5'].includes(pilot.platform) || !integer(pilot.edition,24,99)
    || !/^https:\/\/transferplay\.app\/en\/clubs\/[a-z0-9-]+$/.test(pilot.profileUrl)
    || !Array.isArray(pilot.tournaments) || !integer(pilot.tournaments.length,1,25)) {
    throw new Error('Invalid tournament pilot or ConvoSquad club ID');
  }
  const tournaments = new Set(), matches = new Set();
  for (const entry of pilot.tournaments) {
    if (!bounded(entry.organizer) || !bounded(entry.name) || !dayPattern.test(entry.day)
      || (entry.placement !== null && !integer(entry.placement,1,999))
      || !/^https:\/\/transferplay\.app\/en\/organizations\/[a-z0-9-]+\/leagues\/[a-z0-9-]+\/[a-z0-9-]+$/.test(entry.sourceUrl)
      || tournaments.has(entry.sourceUrl) || !Array.isArray(entry.matches) || !integer(entry.matches.length,1,999)) {
      throw new Error('Invalid or repeated tournament');
    }
    tournaments.add(entry.sourceUrl);
    for (const item of entry.matches) {
      const id = typeof item.sourceUrl === 'string' && item.sourceUrl.startsWith(source + '/matches/') ? item.sourceUrl.slice((source + '/matches/').length) : '';
      if (!uuid.test(id) || matches.has(id) || !bounded(item.opponent) || !integer(item.goalsFor,0,999)
        || !integer(item.goalsAgainst,0,999) || Object.hasOwn(item,'eaArchiveId')) {
        throw new Error('Invalid or repeated official match; EA links are reviewed separately');
      }
      matches.add(id);
    }
  }
}

class Preview extends Error {
  constructor(summary) { super('Roll back tournament dry run'); this.summary=summary; }
}

// An explicit database handle is required. This module has no production connection, CLI,
// scheduled path or automatic importer. Run fixture tests to exercise the default rollback.
export async function stageOfficialTournaments(database, pilot, { clubId, apply=false, reviewedProfileUrl }={}) {
  validate(pilot, clubId);
  if (apply && reviewedProfileUrl !== pilot.profileUrl) throw new Error('Explicit review of the TransferPlay and EA club identities required');
  try {
    return await database.transaction(async tx => {
      await tx.query('select 1 from public.clubs where id=$1 for update',[clubId]);
      const link = (await tx.query('select ea_club_id,platform from public.club_ea_links where club_id=$1',[clubId])).rows[0];
      if (link?.ea_club_id !== pilot.eaClubId || link.platform !== pilot.platform) {
        throw new Error('The ConvoSquad club no longer has the expected active EA link');
      }
      const summary={tournaments:0,titles:0,matches:0,wins:0,draws:0,losses:0,goalsFor:0,goalsAgainst:0};
      for (const entry of pilot.tournaments) {
        const { rows } = await tx.query(`insert into private.club_tournament_entries
          (club_id,ea_club_id,platform,edition,organizer,tournament,played_on,placement,source_url)
          values($1,$2,$3,$4,$5,$6,$7,$8,$9)
          on conflict(club_id,source_url) do update set organizer=excluded.organizer,tournament=excluded.tournament,
            played_on=excluded.played_on,placement=excluded.placement
          where club_tournament_entries.ea_club_id=excluded.ea_club_id and club_tournament_entries.platform=excluded.platform
            and club_tournament_entries.edition=excluded.edition returning id`,
          [clubId,pilot.eaClubId,pilot.platform,pilot.edition,entry.organizer,entry.name,entry.day,entry.placement,entry.sourceUrl]);
        if (!rows.length) throw new Error('A tournament is already assigned to a different EA identity');
        summary.tournaments++;
        if (entry.placement===1) summary.titles++;
        for (const [ix,item] of entry.matches.entries()) {
          await tx.query(`insert into private.club_tournament_results
            (club_id,entry_id,ea_club_id,platform,match_key,opponent,sequence,goals_for,goals_against,source_url)
            values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
            on conflict(entry_id,match_key) do update set opponent=excluded.opponent,
              goals_for=excluded.goals_for,goals_against=excluded.goals_against`,
            [clubId,rows[0].id,pilot.eaClubId,pilot.platform,item.sourceUrl.split('/').at(-1),item.opponent,ix+1,item.goalsFor,item.goalsAgainst,item.sourceUrl]);
          summary.matches++;
          summary.goalsFor+=item.goalsFor; summary.goalsAgainst+=item.goalsAgainst;
          if (item.goalsFor>item.goalsAgainst) summary.wins++;
          else if (item.goalsFor<item.goalsAgainst) summary.losses++;
          else summary.draws++;
        }
      }
      if (!apply) throw new Preview(summary);
      return { applied:true,...summary };
    });
  } catch (error) {
    if (error instanceof Preview) return { applied:false,...error.summary };
    throw error;
  }
}
