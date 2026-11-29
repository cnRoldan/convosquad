import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { asUser, createTestDatabase } from '../../scripts/database-test-utils.mjs';

const [captain, oldAccount, newAccount, outsider, inactiveAccount] = [1, 2, 3, 4, 5]
  .map(n => `99290000-0000-4000-8000-${String(n).padStart(12, '0')}`);
let db, club, otherClub, player, inactivePlayer;
const calls = {};
const row = async (user, sql, args = [], role = 'authenticated') =>
  (await asUser(db, user, tx => tx.query(sql, args), role)).rows[0];
const unlink = (user, card, options = {}) => row(user, 'select * from public.unlink_player_account($1,$2,$3,$4)', [
  options.clubId ?? club.id, card.id,
  Object.hasOwn(options, 'userId') ? options.userId : card.user_id,
  Object.hasOwn(options, 'version') ? options.version : card.account_link_version,
], options.role);
const link = (card, user) => row(captain, 'select * from public.link_player_account($1,$2)', [card.id, user]);
const snapshot = async (name, card = player) =>
  (await db.query('select * from public.call_up_players where call_up_id=$1 and source_player_id=$2', [calls[name].id, card.id])).rows[0];
const recordedSnapshot = async (name, card) => {
  // This is a live indicator of the club preference, not part of the vote history.
  const { decision_locked, ...recorded } = await snapshot(name, card);
  return recorded;
};
const state = async card =>
  (await db.query('select * from public.players where id=$1', [card.id])).rows[0];

before(async () => {
  db = await createTestDatabase();
  for (const [i, id] of [captain, oldAccount, newAccount, outsider, inactiveAccount].entries()) {
    await db.query('insert into auth.users(id,raw_user_meta_data) values($1,$2)', [id, {username:`Unlink${i}`}]);
  }
  club = await row(captain, "select * from public.create_club('Unlink Club',null,'UTC')");
  otherClub = await row(outsider, "select * from public.create_club('Other Club',null,'UTC')");
  for (const id of [oldAccount, newAccount, inactiveAccount]) {
    await db.query('insert into public.club_members(club_id,user_id) values($1,$2)', [club.id, id]);
  }
  player = (await db.query("insert into public.players(club_id,ea_id,nickname,jersey_number,category,user_id) values($1,'Player Key','Nickname',42,'midfielders',$2) returning *", [club.id, oldAccount])).rows[0];
  inactivePlayer = (await db.query("insert into public.players(club_id,ea_id,category,user_id) values($1,'Inactive Key','attackers',$2) returning *", [club.id, inactiveAccount])).rows[0];
  for (const [name, date, status] of [
    ['open', '2034-02-01', 'open'],
    ['draft', '2034-02-02', 'draft'],
    ['closed', '2034-02-03', 'closed'],
    ['cancelled', '2034-02-04', 'cancelled'],
    ['endedOpen', '2020-02-01', 'open'],
    ['endedDraft', '2020-02-02', 'draft'],
    ['endedClosed', '2020-02-03', 'closed'],
  ]) {
    const c = calls[name] = await row(captain, "select * from public.create_call_up($1,$2,'open')", [club.id, `${date}T20:00:00Z`]);
    if (status !== 'open') await db.query('update public.call_ups set status=$2 where id=$1', [c.id, status]);
  }
  // Simulate regular and automatic votes, including one captured before an
  // administrator deactivated the second card and in the older draft data.
  await db.query("update public.call_up_players set availability='backup',responded_at=clock_timestamp() where source_player_id in ($1,$2)", [player.id, inactivePlayer.id]);
  await db.query("update public.call_up_players set auto_response=true where source_player_id in ($1,$2) and call_up_id=$3", [player.id, inactivePlayer.id, calls.open.id]);
  await db.query("insert into public.club_decision_locks(club_id,user_id,availability) values($1,$2,'backup')", [club.id,oldAccount]);
  await db.query('update public.players set is_active=false where id=$1', [inactivePlayer.id]);
});
after(async () => db?.close());

test('only a captain of the right club can read the exact linked username', async () => {
  const read = (user, card, clubId=club.id, version=card.account_link_version, role='authenticated') =>
    row(user, 'select public.read_player_linked_account($1,$2,$3) as username', [clubId,card.id,version],role);
  assert.equal((await read(captain, player)).username, 'Unlink1');
  assert.equal((await read(captain, inactivePlayer)).username, 'Unlink4');
  assert.equal((await read(captain, player, club.id, inactivePlayer.account_link_version)).username, null);
  await assert.rejects(read(oldAccount, player), {code:'42501'});
  await assert.rejects(read(null, player, club.id, player.account_link_version, 'anon'), {code:'42501'});
  assert.equal((await read(outsider, player, otherClub.id)).username, null);
});

test('guards exact club, current captain, linked account and confirmation revision', async () => {
  for (const user of [oldAccount, outsider]) await assert.rejects(unlink(user, player), {code:'42501'});
  await assert.rejects(unlink(null, player, {role:'anon'}), {code:'42501'});
  await assert.rejects(unlink(null, player), {code:'42501'});
  await assert.rejects(unlink(outsider, player, {clubId:otherClub.id}), {code:'P0059'});
  await assert.rejects(unlink(captain, player, {userId:newAccount}), {code:'P0059'});
  await assert.rejects(unlink(captain, player, {userId:null}), {code:'P0059'});
  await assert.rejects(unlink(captain, player, {version:null}), {code:'P0059'});
  await assert.rejects(row(captain, 'update public.players set account_link_version=$1 where id=$2', [club.id, player.id]), {code:'42501'});
  assert.equal((await state(player)).user_id, oldAccount);
  assert.equal((await snapshot('open')).availability, 'backup');
  assert.equal((await snapshot('open')).auto_response, true);
});

test('unlinks an active card without changing membership, history, or unrelated votes; new account starts clean', async () => {
  const historical = await Promise.all(['cancelled','endedOpen','endedDraft','endedClosed'].map(name => recordedSnapshot(name)));
  const unrelated = await snapshot('open', inactivePlayer);
  const openBefore = await snapshot('open');
  const changed = await unlink(captain, player);
  assert.deepEqual(changed, {...player, user_id:null, account_link_version:changed.account_link_version});
  assert.notEqual(changed.account_link_version, player.account_link_version);
  for (const name of ['open','draft','closed']) {
    const entry = await snapshot(name);
    assert.equal(entry.user_id, null);
    assert.equal(entry.availability, 'unanswered');
    assert.equal(entry.responded_at, null);
    assert.equal(entry.auto_response, false);
    assert.equal(entry.decision_locked, false);
  }
  assert.equal((await db.query('select count(*) from public.club_decision_locks where club_id=$1 and user_id=$2', [club.id, oldAccount])).rows[0].count,0);
  await assert.rejects(row(oldAccount, "select * from public.respond_to_call_up($1,'unavailable')", [(await snapshot('closed')).id]), {code:'42501'});
  assert.equal((await snapshot('open')).id, openBefore.id);
  assert.deepEqual(await snapshot('open', inactivePlayer), unrelated);
  assert.deepEqual(await Promise.all(['cancelled','endedOpen','endedDraft','endedClosed'].map(name => recordedSnapshot(name))), historical);
  assert.equal((await db.query('select is_active from public.club_members where club_id=$1 and user_id=$2', [club.id, oldAccount])).rows[0].is_active, true);
  await assert.rejects(row(oldAccount, "select * from public.respond_to_call_up($1,'available')", [openBefore.id]), {code:'42501'});
  const replacement = await link(player, newAccount);
  assert.equal(replacement.id, player.id);
  for (const name of ['open','draft']) {
    const entry = await snapshot(name);
    assert.equal(entry.user_id, newAccount);
    assert.equal(entry.availability, 'unanswered');
  }
  assert.equal((await row(newAccount, "select * from public.respond_to_call_up($1,'available')", [openBefore.id])).availability, 'available');
  assert.deepEqual(await Promise.all(['cancelled','endedOpen','endedDraft','endedClosed'].map(name => recordedSnapshot(name))), historical);
});

test('unlinks an inactive card and stops stale confirmation after unlinking and linking the same account again', async () => {
  const historical = await snapshot('endedClosed', inactivePlayer);
  const changed = await unlink(captain, inactivePlayer);
  assert.equal(changed.is_active, false);
  assert.equal(changed.user_id, null);
  for (const name of ['open','draft','closed']) {
    const entry = await snapshot(name, inactivePlayer);
    assert.equal(entry.user_id, null);
    assert.equal(entry.availability, 'unanswered');
    assert.equal(entry.responded_at, null);
    assert.equal(entry.auto_response, false);
    assert.equal(entry.decision_locked, false);
  }
  assert.deepEqual(await snapshot('endedClosed', inactivePlayer), historical);
  const relinked = await link(inactivePlayer, inactiveAccount);
  assert.notEqual(relinked.account_link_version, inactivePlayer.account_link_version);
  await assert.rejects(unlink(captain, inactivePlayer), {code:'P0059'});
  assert.equal((await state(inactivePlayer)).user_id, inactiveAccount);
});
