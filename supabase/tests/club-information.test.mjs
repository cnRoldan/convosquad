import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createTestDatabase, asUser } from '../../scripts/database-test-utils.mjs';
const [owner, captain, player, other] = [1, 2, 3, 4].map(n => `76000000-0000-4000-8000-${String(n).padStart(12, '0')}`);
let db, club, call;
const query = (user, sql, args = []) => asUser(db, user, tx => tx.query(sql, args));
before(async () => {
  db = await createTestDatabase();
  for (const [i, id] of [owner, captain, player, other].entries()) await db.query('insert into auth.users(id,raw_user_meta_data) values($1,$2)', [id, { username: `Information_${i}` }]);
  club = (await query(owner, "select * from public.create_club('Original',null,'Europe/Madrid',true)")).rows[0];
  for (const [user, role] of [[captain, 'admin'], [player, 'player']]) await db.query('insert into public.club_members(club_id,user_id,role) values($1,$2,$3)', [club.id, user, role]);
  call = (await query(owner, "select * from public.create_call_up($1,'2035-06-01T22:30:00Z','open')", [club.id])).rows[0];
});
after(async () => { await db?.close(); });
test('capitán edita información y directorio; el nombre requiere Prémium', async () => {
  await assert.rejects(query(captain, "update public.clubs set name='Actualizado' where id=$1", [club.id]), e => e.code === '42501');
  const result = await query(captain, "update public.clubs set description='Descripción',timezone='Atlantic/Canary' where id=$1 returning *", [club.id]);
  assert.equal(result.rows[0].timezone, 'Atlantic/Canary');
  await db.query("insert into public.club_feature_entitlements(club_id,lineup_premium_until) values($1,'infinity')", [club.id]);
  await query(captain, "update public.clubs set name='Actualizado' where id=$1", [club.id]);
  const directory = (await db.query('select * from public.club_directory where club_id=$1', [club.id])).rows[0];
  assert.equal(directory.name, 'Actualizado'); assert.equal(directory.description, 'Descripción');
  assert.deepEqual((await db.query('select * from public.call_ups where id=$1', [call.id])).rows[0], call);
  const next = (await query(captain, "select * from public.create_call_up($1,'2035-06-04T22:30:00Z','open')", [club.id])).rows[0];
  assert.equal(next.timezone, 'Atlantic/Canary'); assert.equal(next.local_date.toISOString().slice(0, 10), '2035-06-04');
  await assert.rejects(query(captain, "select * from public.create_call_up($1,'2035-06-02T10:00:00Z','open')", [club.id]), e => e.code === '23505');
  await query(captain, 'update public.clubs set is_public=false where id=$1', [club.id]);
  assert.equal((await db.query('select * from public.club_directory where club_id=$1', [club.id])).rows.length, 0);
});
test('RLS impide editar a jugadores y otros clubes; solo creador elimina; zona inválida rechazada', async () => {
  for (const user of [player, other]) assert.equal((await query(user, "update public.clubs set name='Intruso' where id=$1 returning *", [club.id])).rows.length, 0);
  await assert.rejects(query(captain, "update public.clubs set timezone='Invalid/Zone' where id=$1", [club.id]), e => e.code === '22023');
  await assert.rejects(query(captain, 'select public.delete_club($1)', [club.id]), e => e.code === '42501');
  await assert.rejects(query(player, 'select public.delete_club($1)', [club.id]), e => e.code === '42501');
  assert.equal((await db.query('select name from public.clubs where id=$1', [club.id])).rows[0].name, 'Actualizado');
});
test('la prueba es única por creador y al vencer bloquea nuevas convocatorias', async () => {
  const second = (await query(owner, "select * from public.create_club('Segundo club')")).rows[0];
  const access = (await query(owner, 'select public.read_club_activation($1) access', [second.id])).rows[0].access;
  assert.equal(access.canCreateCallUps, false);
  await assert.rejects(query(owner, "select * from public.create_call_up($1,'2035-07-01T20:00:00Z','open')", [second.id]), e => e.code === 'P0045');
  const expiring = (await query(other, "select * from public.create_club('Club de prueba')")).rows[0];
  await db.query("update public.clubs set trial_ends_at=clock_timestamp()-interval '1 minute' where id=$1", [expiring.id]);
  await assert.rejects(query(other, "select * from public.create_call_up($1,'2035-07-02T20:00:00Z','open')", [expiring.id]), e => e.code === 'P0045');
});

test('al borrar y recrear un club se conserva exactamente el plazo original', async () => {
  const newcomer = '76000000-0000-4000-8000-000000000005';
  await db.query('insert into auth.users(id,raw_user_meta_data) values($1,$2)', [newcomer, { username: 'New_Club_Owner' }]);
  const first = (await query(newcomer, "select * from public.create_club('Primer vestuario')")).rows[0];
  const access = (await query(newcomer, 'select public.read_club_activation($1) as access', [first.id])).rows[0].access;
  assert.equal(access.activated, false);
  assert.equal(access.canCreateCallUps, true);
  assert.ok(Date.parse(access.trialEndsAt) - Number(first.created_at) >= 10 * 86400000 - 1000);
  const created = await query(newcomer, "select * from public.create_call_up($1,'2035-08-03T22:30:00Z','open')", [first.id]);
  assert.equal(created.rows.length, 1);
  // Simulate arriving in the last few hours of the original trial.
  await db.query("update public.club_trial_claims set claimed_at = now() - interval '9 days 22 hours', expires_at = now() + interval '2 hours' where user_id=$1", [newcomer]);
  await query(newcomer, 'select public.delete_club($1)', [first.id]);
  const second = (await query(newcomer, "select * from public.create_club('Vestuario sustituto')")).rows[0];
  const trial = (await db.query('select first_club_id, expires_at from public.club_trial_claims where user_id=$1', [newcomer])).rows[0];
  assert.equal(trial.first_club_id, second.id);
  assert.equal(Number(second.trial_ends_at), Number(trial.expires_at));
  assert.ok(Number(second.trial_ends_at) - Number(second.created_at) < 3 * 3600000);
  const replacementAccess = (await query(newcomer, 'select public.read_club_activation($1) as access', [second.id])).rows[0].access;
  assert.equal(replacementAccess.canCreateCallUps, true);
  assert.equal((await query(newcomer, "select * from public.create_call_up($1,'2035-08-03T22:30:00Z','open')", [second.id])).rows.length, 1);
  const parallel = (await query(newcomer, "select * from public.create_club('No comparte la prueba')")).rows[0];
  assert.equal(Number(parallel.trial_ends_at), Number(parallel.created_at));
  await query(newcomer, 'select public.delete_club($1)', [second.id]);
  const third = (await query(newcomer, "select * from public.create_club('Tercera versión')")).rows[0];
  assert.equal(Number(third.trial_ends_at), Number(trial.expires_at));
  await db.query("update public.club_trial_claims set expires_at = now() - interval '1 minute' where user_id=$1", [newcomer]);
  await query(newcomer, 'select public.delete_club($1)', [third.id]);
  const afterExpiry = (await query(newcomer, "select * from public.create_club('Después de vencer')")).rows[0];
  assert.equal(Number(afterExpiry.trial_ends_at), Number(afterExpiry.created_at));
  await assert.rejects(query(newcomer, "select * from public.create_call_up($1,'2035-08-03T22:30:00Z','open')", [afterExpiry.id]), e => e.code === 'P0045');
});
