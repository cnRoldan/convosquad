import assert from 'node:assert/strict';
import { test } from 'node:test';
import { searchEaClubs, discoverVpg } from '../netlify/functions/ea-clubs.mjs';

test('EA search preserves distinct clubs; invalid queries do not fetch', async () => {
  const result = await searchEaClubs('Wabi', async () => Response.json([{ clubId: '16306', clubName: 'Wabi Sabi', clubInfo: { customKit: { stadName: 'Siempre Wabi' } } }, { clubId: '55', clubName: 'Wabi Sabi FC' }]));
  assert.deepEqual(result.clubs.map(c => c.id), ['16306', '55']);
  assert.equal(result.clubs[0].stadium, 'Siempre Wabi');
  let fetched = false;
  for (const query of ['ab', 'a'.repeat(61), 'abc\u0000']) await assert.rejects(searchEaClubs(query, () => { fetched = true; }), /INVALID_QUERY/);
  assert.equal(fetched, false);
});
test('VPG discovery only accepts the matching EA identifier and EA name, never a similar team name alone', async () => {
  const fake = async url => {
    const path = new URL(url).pathname;
    if (path.endsWith('/clubs/info')) return Response.json({ 16306: { name: 'Wabi Sabi' } });
    if (path.includes('/rankings/')) return Response.json({ data: [{ slug: 'correct' }, { slug: 'same-name' }, { slug: 'reused-id' }] });
    if (path.includes('/correct/')) return Response.json({ id: 1, name: 'WABI SABI', ea_club_id: 16306, ea_club_name: 'Wabi Sabi' });
    if (path.includes('/same-name/')) return Response.json({ id: 2, name: 'WABI SABI', ea_club_id: 99, ea_club_name: 'Wabi Sabi' });
    return Response.json({ id: 3, name: 'Another club', ea_club_id: 16306, ea_club_name: 'Another club' });
  };
  const found = await discoverVpg('16306', fake);
  assert.deepEqual(found.teams.map(t => t.slug), ['correct']);
  assert.equal(found.incomplete, false);
  await assert.rejects(discoverVpg('../admin', fake), /INVALID_ID/);
});
test('partial provider failures are identified and do not invent a matching club', async () => {
  const fake = async url => {
    if (url.includes('/clubs/info')) return Response.json({ 16306: { name: 'Wabi Sabi' } });
    if (url.includes('/rankings/')) return Response.json({ data: [{ slug: 'unavailable' }] });
    return new Response('private upstream detail', { status: 502 });
  };
  assert.deepEqual((await discoverVpg('16306', fake)).teams, []);
  assert.equal((await discoverVpg('16306', fake)).incomplete, true);
});

test('when EA is unavailable the fallback is explicitly labelled and uses only published EA identities', async () => {
  const fake = async url => {
    if (url.startsWith('https://proclubs.ea.com/')) return new Response('blocked upstream', { status: 403 });
    if (url.includes('/rankings/')) return Response.json({ data: [{ slug: 'correct' }, { slug: 'no-ea-id' }] });
    return Response.json(url.includes('/correct/') ? { id: 1, name: 'WABI SABI', ea_club_id: 16306, ea_club_name: 'Wabi Sabi' } : { id: 2, name: 'Another club', ea_club_id: null });
  };
  const search = await searchEaClubs('Wabi', fake);
  assert.equal(search.source, 'vpg'); assert.equal(search.eaUnavailable, true);
  assert.deepEqual(search.clubs.map(club => club.id), ['16306']);
  const discovery = await discoverVpg('16306', fake, 'Wabi Sabi');
  assert.equal(discovery.source, 'vpg'); assert.deepEqual(discovery.teams.map(team => team.slug), ['correct']);
  await assert.rejects(discoverVpg('16306', fake), /SOURCE_UNAVAILABLE/);
});

test('EA metadata follows its crest-selection rule and preserves exact region codes', async () => {
  const { eaClubMetadata } = await import('../netlify/functions/ea-clubs.mjs');
  const customized = eaClubMetadata({ teamId: 260, regionId: 1397052723, customKit: { selectedKitType: '1', crestAssetId: '99160628' } });
  assert.ok(customized.crestUrl.endsWith('/l99160628.png'));
  assert.equal(customized.regionCode, 'SEU3');
  assert.equal(customized.regionId, '1397052723');
  assert.ok(eaClubMetadata({ teamId: 260, customKit: { selectedKitType: '0', crestAssetId: '99160628' } }).crestUrl.endsWith('/l260.png'));
  assert.equal(eaClubMetadata({ teamId: '../unsafe', regionId: -1 }).crestUrl, null);
  assert.equal(eaClubMetadata({ regionId: null }).regionCode, null);
  assert.equal(eaClubMetadata({ regionId: 5457237 }).regionCode, 'SEU');
});

test('EA identity remains available if VPG discovery fails', async () => {
  const result = await discoverVpg('16306', async url => url.includes('/clubs/info')
    ? Response.json({ 16306: { name: 'Wabi Sabi', teamId: 260, regionId: 1397052723, customKit: { stadName: 'Siempre Wabi' } } })
    : new Response('unavailable', { status: 503 }));
  assert.equal(result.club.regionCode, 'SEU3'); assert.equal(result.club.stadium, 'Siempre Wabi');
  assert.equal(result.incomplete, true); assert.deepEqual(result.teams, []);
});
