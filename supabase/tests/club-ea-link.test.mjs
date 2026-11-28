import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';
import { createTestDatabase, asUser } from '../../scripts/database-test-utils.mjs';
let db, club, otherClub;
const captain = '97000000-0000-4000-8000-000000000001';
const player = '97000000-0000-4000-8000-000000000002';
const outsider = '97000000-0000-4000-8000-000000000003';
before(async () => {
  db = await createTestDatabase();
  for (const [index, id] of [captain, player, outsider].entries()) await db.query('insert into auth.users(id,raw_user_meta_data) values($1,$2)', [id, { username: `Link_${index}` }]);
  club = (await db.query("insert into public.clubs(name,created_by,trial_ends_at) values('EA linked club',$1,now()+interval '30 days') returning id", [captain])).rows[0].id;
  otherClub = (await db.query("insert into public.clubs(name,created_by,trial_ends_at) values('Other EA club',$1,now()+interval '30 days') returning id", [outsider])).rows[0].id;
  await db.query("insert into public.club_members(club_id,user_id,role) values($1,$2,'admin'),($1,$3,'player'),($4,$5,'admin')", [club, captain, player, otherClub, outsider]);
});
after(async () => { await db?.close(); });
const read = (who, id = club) => asUser(db, who, tx => tx.query('select public.read_club_ea_link($1) as link', [id]));
const link = (who, id = '16306', expected = null, platform = 'common-gen5') => asUser(db, who, tx => tx.query('select public.link_club_ea($1,$2,$3,$4,$5) as link', [club, id, 'Wabi Sabi', platform, expected]));
test('captain creates a shared link; members can read it and another club stays unlinked', async () => {
  assert.equal((await read(player)).rows[0].link, null);
  const result = (await link(captain)).rows[0].link;
  assert.equal(result.ea_club_id, '16306'); assert.equal(result.linked_by, captain);
  assert.deepEqual((await read(player)).rows[0].link, result);
  assert.equal((await read(outsider, otherClub)).rows[0].link, null);
});
test('players, outsiders, anonymous callers and direct writes cannot modify links', async () => {
  for (const who of [player, outsider]) await assert.rejects(link(who, '999', '16306'), e => e.code === '42501');
  await assert.rejects(read(outsider), e => e.code === '42501');
  await assert.rejects(asUser(db, null, tx => tx.query('select public.read_club_ea_link($1)', [club]), 'anon'), e => e.code === '42501');
  await assert.rejects(asUser(db, player, tx => tx.query("update public.club_ea_links set ea_name='Forged' where club_id=$1", [club])), e => e.code === '42501');
  assert.equal((await asUser(db, outsider, tx => tx.query('select * from public.club_ea_links where club_id=$1', [club]))).rows.length, 0);
});
test('invalid IDs and platforms fail; stale confirmations cannot replace a newer link', async () => {
  for (const id of ['0', '-1', 'abc', '', null]) await assert.rejects(link(captain, id, '16306'), e => e.code === '22023');
  await assert.rejects(link(captain, '999', '16306', 'unknown'), e => e.code === '22023');
  await assert.rejects(link(captain, '999'), e => e.code === 'P4201');
  const before = (await read(captain)).rows[0].link;
  const same = (await link(captain, '16306', '16306')).rows[0].link;
  assert.equal(same.linked_at, before.linked_at);
  await link(captain, '999', '16306');
  await assert.rejects(link(captain, '777', '16306'), e => e.code === 'P4201');
  assert.equal((await read(player)).rows[0].link.ea_club_id, '999');
});

test('unlink is captain-only, rejects stale confirmations and preserves the local club', async () => {
  const unlink = (who, expected = '999') => asUser(db, who, tx => tx.query('select public.unlink_club_ea($1,$2) as removed', [club, expected]));
  await assert.rejects(unlink(player), e => e.code === '42501');
  await assert.rejects(unlink(outsider), e => e.code === '42501');
  await assert.rejects(asUser(db, null, tx => tx.query('select public.unlink_club_ea($1,$2)', [club, '999']), 'anon'), e => e.code === '42501');
  await assert.rejects(asUser(db, captain, tx => tx.query('delete from public.club_ea_links where club_id=$1', [club])), e => e.code === '42501');
  await assert.rejects(unlink(captain, '16306'), e => e.code === 'P4201');
  assert.equal((await read(player)).rows[0].link.ea_club_id, '999');
  const before = (await db.query('select to_jsonb(c) as club from public.clubs c where id=$1', [club])).rows[0].club;
  assert.equal((await unlink(captain)).rows[0].removed, true);
  assert.equal((await read(player)).rows[0].link, null);
  assert.deepEqual((await db.query('select to_jsonb(c) as club from public.clubs c where id=$1', [club])).rows[0].club, before);
  assert.equal((await db.query('select count(*)::int as n from public.club_members where club_id=$1', [club])).rows[0].n, 2);
  assert.equal((await unlink(captain)).rows[0].removed, false);
  await link(captain, '16306');
  assert.equal((await read(player)).rows[0].link.ea_club_id, '16306');
});
