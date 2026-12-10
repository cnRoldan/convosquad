import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { stripTypeScriptTypes } from 'node:module';
import { createClubReloadOrder } from '../src/features/clubs/reload-order.ts';

const provider = readFileSync(new URL('../src/features/clubs/club-context.tsx', import.meta.url), 'utf8');
const callback = provider.slice(provider.indexOf('async (preferredId?: string)'), provider.indexOf(', [userId, isDemo, isRecovery]'));
const picker = readFileSync(new URL('../src/app/clubs.tsx', import.meta.url), 'utf8');

function fake({ userId = 'account', isDemo = false, isRecovery = false } = {}) {
  const order = createClubReloadOrder();
  const selectionRef = { current: { scope: userId, id: 'old' } };
  let ids = ['old'];
  let error;
  let live;
  let block;
  let loads = 0;
  let saving;
  const reload = runInNewContext('(' + stripTypeScriptTypes(callback) + ')', {
    userId, isDemo, isRecovery, reloadOrder: { current: order }, selectionRef,
    listMyClubs: async () => {
      loads += 1;
      const snapshot = ids.map(id => ({id, name: id}));
      if (block) { const wait = block; block = null; await wait; }
      if (error) throw error;
      return snapshot;
    },
    listMyMemberships: async () => ids.map(club_id => ({club_id, user_id:userId})),
    getMyProfile: async () => ({username:'Test'}),
    AsyncStorage: {getItem: async () => null, setItem: async () => { if (saving) await saving; }},
    setLiveClubs: next => { live = typeof next === 'function' ? next(live) : next; },
    setSelection: () => undefined, ratingVisibility: x => x, t: x => x, backendErrorMessage: e => e.message,
  });
  return {order, reload, clubs: () => Array.from(live?.clubs ?? [], c => c.id), selection: () => selectionRef.current.id,
    fail: e => { error = e; }, setClubs: next => { ids = next; }, loads: () => loads, error: () => live?.error,
    pause: () => { let resume; block = new Promise(resolve => { resume = resolve; }); return resume; },
    pauseSaving: () => { let resume; saving = new Promise(resolve => { resume = resolve; }); return resume; }};
}

test('explicit picker focus refreshes memberships without reloading the active roster', async () => {
  assert.match(picker, /if \(fromPicker && signedIn && !isDemo && !isRecovery\) reloadMemberships\(\)/);
  assert.match(picker, /await reloadClubs\(clubId\);\s*router.replace\('\/home'\)/);
  const x = fake();
  await x.reload();
  x.setClubs(['old','new']);
  await x.reload();
  assert.deepEqual(x.clubs(), ['old','new']);
  assert.equal(x.selection(), 'old');
});

test('passive failure keeps current-account rows, but a successful revocation removes them', async () => {
  const x = fake();
  await x.reload();
  x.fail(new Error('offline'));
  await assert.rejects(x.reload(), /offline/);
  assert.deepEqual(x.clubs(), ['old']);
  assert.equal(x.error(), 'offline');
  x.fail(null);
  x.setClubs([]);
  await x.reload();
  assert.deepEqual(x.clubs(), []);
  assert.equal(x.selection(), null);
});

test('background refresh cannot resolve explicit entry into the wrong club', async () => {
  const x = fake();
  await x.reload();
  x.setClubs(['old','new']);
  const resume = x.pause();
  const entry = x.reload('new');
  await x.reload();
  assert.equal(x.loads(), 2);
  resume();
  await entry;
  assert.equal(x.selection(), 'new');
});

test('an older passive result cannot undo entry, even if it completes last', async () => {
  const x = fake();
  await x.reload();
  const resume = x.pause();
  const passive = x.reload();
  x.setClubs(['old','new']);
  await x.reload('new');
  resume();
  await passive;
  assert.equal(x.selection(), 'new');
  assert.deepEqual(x.clubs(), ['old','new']);
});

test('missing club applies fresh membership data but rejects navigation', async () => {
  const x = fake();
  x.setClubs(['old','new']);
  await x.reload();
  x.setClubs(['old']);
  await assert.rejects(x.reload('new'), /No se pudo cargar/);
  assert.deepEqual(x.clubs(), ['old']);
  assert.equal(x.selection(), 'old');
});

test('scope invalidation rejects old explicit entry before it can apply its rows', async () => {
  const x = fake();
  x.setClubs(['old','new']);
  const resume = x.pause();
  const entry = x.reload('new');
  x.order.invalidate();
  resume();
  await assert.rejects(entry, /No se pudo cargar/);
  assert.deepEqual(x.clubs(), []);
});

test('a session change while saving still prevents explicit navigation', async () => {
  const x = fake();
  const finish = x.pauseSaving();
  const entry = x.reload('old');
  await new Promise(setImmediate);
  x.order.invalidate();
  finish();
  await assert.rejects(entry, /No se pudo cargar/);
});

test('demo and recovery do not perform a membership fetch', async () => {
  for (const flags of [{ isDemo:true }, { isRecovery:true }]) {
    const x = fake(flags);
    await x.reload();
    assert.equal(x.loads(), 0);
  }
});
