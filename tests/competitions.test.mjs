import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadVpg } from '../netlify/functions/vpg.mjs';
import { calendarGroups, fixturesForPeriod } from '../src/features/competitions/model.ts';
import { isVpgLogoUrl, teamInitials, vpgLogoUrl } from '../src/features/competitions/vpg-logo.mjs';

test('strict Hoy, next full scheduled day, and the next Monday–Sunday week use the club clock', () => {
  const fixture=(id,date,status='scheduled',round=null)=>({id,date,status,round});
  const matches=[
    fixture(1,'2026-11-28T22:00Z','complete'),fixture(2,'2026-11-29T19:00Z','complete'),
    fixture(3,'2026-11-30T21:20Z','scheduled',17),fixture(4,'2026-11-30T21:40Z','scheduled',3),
    fixture(5,'2026-12-01T21:20Z','scheduled',1),fixture(6,'2026-12-06T22:59Z'),fixture(7,'2026-12-06T23:00Z'),
    fixture(8,'2026-11-30T20:00Z','cancelled'),
  ];
  const now=new Date('2026-11-29T04:30Z');
  const ids=(period,zone='Europe/Madrid')=>fixturesForPeriod(matches,period,now,zone).map(m=>m.id);
  assert.deepEqual(ids('today'),[2]);
  assert.deepEqual(ids('today','America/New_York'),[1]);
  assert.deepEqual(ids('next'),[3,4]);
  assert.deepEqual(ids('week'),[8,3,4,5,6]);
  assert.deepEqual(ids('all').slice(0,3),[5,4,3]);
  assert.deepEqual(calendarGroups(matches).map(group=>group.round),[1,3,17,null]);
  assert.deepEqual(fixturesForPeriod(matches.filter(m=>m.id>2),'today',now,'Europe/Madrid'),[]);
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


test('VPG logos use official object IDs, fill the same opponent across feeds, and require no extra API requests', async () => {
  const paths = [];
  const commonMatch = { datetime: '2026-11-30T22:00:00Z', home_id: 1, away_id: 2, home_name: 'Wabi', away_name: 'Same name', home_slug: 'wabi', away_slug: 'rival', league_slug: 'normal', season: 12 };
  const data = await loadVpg('wabi', async url => {
    const parsed = new URL(url); paths.push(parsed.pathname + parsed.search);
    if (parsed.pathname.endsWith('/teams/wabi/')) return Response.json({ id: 1, name: 'Wabi', logo_id: 'wabi_7' });
    if (parsed.pathname.endsWith('/teams/wabi/matches/')) return Response.json({
      data: parsed.searchParams.get('match_status') === 'scheduled' ? [
        { ...commonMatch, id: 1, status: 'scheduled', away_logo: 'rival-id' },
        { ...commonMatch, id: 2, status: 'scheduled', away_id: 3, away_slug: 'table-only', away_logo: 'https://attacker.invalid/badge.png' },
        { ...commonMatch, id: 3, status: 'scheduled', away_id: 4, away_slug: 'no-logo' },
      ] : [{ ...commonMatch, id: 1, status: 'complete' }],
    });
    return Response.json([
      { team_name: 'Wabi', team_slug: 'wabi' },
      { team_name: 'Same name', team_slug: 'rival' },
      { team_name: 'Same name', team_slug: 'table-only', team_logo: 'team-badges/example.png' },
      { team_name: 'Same name', team_slug: 'no-logo', team_logo: '../outside' },
    ]);
  });
  const [first, second, missing] = data.matches;
  assert.equal(first.status, 'complete');
  assert.equal(data.team.logoUrl, 'https://virtualprogaming.com/cdn-cgi/imagedelivery/cl8ocWLdmZDs72LEaQYaYw/wabi_7/smThumb');
  assert.equal(first.homeLogoUrl, data.team.logoUrl, 'club detail fills an omitted home logo');
  assert.equal(first.awayLogoUrl, vpgLogoUrl('rival-id'), 'deduplication preserves the first feed’s valid logo');
  assert.equal(second.awayLogoUrl, vpgLogoUrl('team-badges/example.png'), 'table fills the match’s untrusted logo');
  assert.equal(missing.awayLogoUrl, null, 'same display name is not manual identity matching');
  assert.deepEqual(data.competitions[0].table.map(row => row.logoUrl), [
    data.team.logoUrl, first.awayLogoUrl, second.awayLogoUrl, null,
  ]);
  assert.equal(paths.length, 4, 'uses only the club, two match feeds, and standings');
});

test('only canonical VPG image URLs render and otherwise the badge uses readable initials', () => {
  for (const input of [null, '', '../../outside', 'team/../outside', '//evil.test/x', 'https://evil.test/pixel', 'a?tracking=1', 'a#fragment', 'a%2Fb', 'a' + String.fromCharCode(92) + 'b', 'a' + String.fromCharCode(10), {}]) {
    assert.equal(vpgLogoUrl(input), null);
  }
  const crest = vpgLogoUrl('team_123');
  assert.equal(isVpgLogoUrl(crest), true);
  for (const input of [
    crest.replace('https:', 'http:'), crest.replace('virtualprogaming.com/', 'virtualprogaming.com.evil.test/'),
    crest.replace('virtualprogaming.com/', 'virtualprogaming.com@evil.test/'), crest + '?campaign=test',
    crest.replace('team_123', '../other'), crest.replace('smThumb', 'public'),
  ]) {
    assert.equal(isVpgLogoUrl(input), false);
  }
  assert.equal(teamInitials('  WABI SABI  '), 'WS');
  assert.equal(teamInitials('Águilas'), 'ÁG');
  assert.equal(teamInitials('R10 ESPORTS'), 'RE');
  assert.equal(teamInitials('★★'), '—');
});
