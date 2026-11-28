import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadVpg } from '../netlify/functions/vpg.mjs';
import { fixturesForPeriod, parseTeamLink } from '../src/features/competitions/model.ts';

test('VPG team links reject foreign hosts, non HTTPS and ambiguous paths', () => {
  assert.equal(parseTeamLink('https://virtualprogaming.com/team/wabisabi-eclub'), 'wabisabi-eclub');
  assert.equal(parseTeamLink(' https://www.virtualprogaming.com/team/TEAM-SIGNAL/ '), 'TEAM-SIGNAL');
  for (const link of ['https://virtualprogaming.com.evil.test/team/abc', 'http://virtualprogaming.com/team/abc', 'https://evil.test/team/abc', 'https://virtualprogaming.com/league/abc', 'https://virtualprogaming.com/team/../abc', 'wabisabi-eclub']) assert.equal(parseTeamLink(link), null);
});
test('local day and rolling week include completed matches and use half-open calendar boundaries', () => {
  const now = new Date(2026, 10, 28, 22);
  const fixture = (id, day, hour) => ({ id, date: new Date(2026, 10, day, hour).toISOString(), status: 'complete' });
  const matches = [fixture(3, 29, 0), fixture(1, 27, 23), fixture(2, 28, 0), fixture(4, 35, 0)];
  assert.deepEqual(fixturesForPeriod(matches, 'today', now).map(m => m.id), [2]);
  assert.deepEqual(fixturesForPeriod(matches, 'week', now).map(m => m.id), [2, 3]);
  assert.deepEqual(fixturesForPeriod(matches, 'all', now).map(m => m.id), [1, 2, 3, 4]);
});
function upstream({ thirdLeague = false, tableFailure = false } = {}) {
  const paths = [];
  const match = (id, league, season, status = 'scheduled') => ({ id, datetime: '2026-11-30T22:00:00Z', home_id: 1, away_id: 2, home_name: 'Wabi', away_name: 'Rival', home_slug: 'wabi', away_slug: 'rival', home_score: 0, away_score: 0, status, league_slug: league, league_name: league, community_name: 'VPG', season, match_day: 1 });
  return { paths, fetcher: async url => {
    const parsed = new URL(url); paths.push(parsed.pathname + parsed.search);
    if (parsed.pathname.endsWith('/teams/wabi/')) return Response.json({ id: 1, name: 'Wabi', ea_club_id: 16306 });
    if (parsed.pathname.endsWith('/teams/wabi/matches/')) return Response.json({ data: parsed.searchParams.get('match_status') === 'scheduled' ? [match(1, 'normal', 12), match(2, 'zero', 5), ...(thirdLeague ? [match(3, 'cup-league', 1)] : [])] : [match(1, 'normal', 12), match(4, 'normal', 11, 'complete')] });
    if (tableFailure && parsed.pathname.includes('/zero/')) return new Response('unavailable', { status: 503 });
    return Response.json([{ team_name: 'Wabi', team_slug: 'wabi', played: 4, wins: 2, draws: 1, losses: 1, score_for: 8, score_against: 4, points: 7 }]);
  } };
}
test('discovery separates seasons, deduplicates matches and finds a new competition on the next load', async () => {
  const first = upstream(); const data = await loadVpg('wabi', first.fetcher);
  assert.equal(data.matches.length, 3);
  assert.deepEqual(data.competitions.map(c => c.key), ['normal:12', 'zero:5', 'normal:11']);
  assert.equal(data.matches.find(m => m.id === 1).homeScore, null, 'scheduled zero is not a result');
  assert.ok(first.paths.includes('/public/leagues/normal/table/?season=11'));
  assert.equal(data.competitions[0].table[0].goalsFor, 8);
  const next = upstream({ thirdLeague: true });
  assert.ok((await loadVpg('wabi', next.fetcher)).competitions.some(c => c.key === 'cup-league:1'));
});
test('a failed table does not erase the calendar or other leagues; invalid slugs never fetch', async () => {
  const stub = upstream({ tableFailure: true }); const data = await loadVpg('wabi', stub.fetcher);
  assert.equal(data.competitions.find(c => c.slug === 'zero').tableError, true);
  assert.equal(data.competitions.find(c => c.slug === 'normal').tableError, false);
  assert.equal(data.matches.length, 3);
  let fetched = false;
  await assert.rejects(loadVpg('../admin', async () => { fetched = true; }), /INVALID_TEAM/);
  assert.equal(fetched, false);
});
