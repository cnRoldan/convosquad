import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { asUser } from '../../scripts/database-test-utils.mjs';

test('la migración recupera una sola sustitución inequívoca y no ensancha la prueba', async () => {
  const db = new PGlite();
  try {
    await db.exec(await readFile(new URL('./auth-fixture.sql', import.meta.url), 'utf8'));
    const dir = new URL('../migrations/', import.meta.url);
    const files = (await readdir(dir)).filter(name => name.endsWith('.sql')).sort();
    const migration = '20261203122338_preserve_club_trial_after_recreation.sql';
    for (const name of files.slice(0, files.indexOf(migration))) await db.exec(await readFile(new URL(name, dir), 'utf8'));
    const [unique, ambiguous, expired, intact] = [1, 2, 3, 4].map(n => `18100000-0000-4000-8000-00000000000${n}`);
    const call = (user, sql, args) => asUser(db, user, tx => tx.query(sql, args));
    const create = async (user, name) => (await call(user, 'select * from public.create_club($1)', [name])).rows[0];
    const trial = async club => (await db.query('select trial_ends_at from public.clubs where id = $1', [club.id])).rows[0].trial_ends_at;
    for (const [i,user] of [unique, ambiguous, expired, intact].entries()) {
      await db.query('insert into auth.users(id,raw_user_meta_data) values($1,$2)', [user, {username:`Trial_Fixture_${i}`}]);
    }
    const originals = await Promise.all([unique, ambiguous, expired, intact].map((user,i) => create(user,`Original ${i}`)));
    for (const [i,user] of [unique,ambiguous,expired].entries()) await call(user, 'select public.delete_club($1)', [originals[i].id]);
    await db.query("update public.club_trial_claims set claimed_at = now() - interval '11 days' where user_id = $1", [expired]);
    const replacement = await create(unique, 'Sustituto único');
    const ambiguousClub = await create(ambiguous, 'Sustituto múltiple A');
    await create(ambiguous, 'Sustituto múltiple B');
    const expiredClub = await create(expired, 'Sustituto caducado');
    await db.exec(await readFile(new URL(migration, dir), 'utf8'));
    const result = await db.query('select user_id,first_club_id,expires_at,claimed_at from public.club_trial_claims order by user_id');
    assert.deepEqual(result.rows.map(row => row.first_club_id), [replacement.id, null, null, originals[3].id]);
    assert.equal(Number(await trial(replacement)), Number(result.rows[0].expires_at));
    assert.equal(Number(result.rows[0].expires_at) - Number(result.rows[0].claimed_at), 10 * 86400000);
    assert.equal(Number(await trial(ambiguousClub)), Number(ambiguousClub.trial_ends_at));
    assert.equal(Number(await trial(expiredClub)), Number(expiredClub.trial_ends_at));
    assert.equal(Number(await trial(originals[3])), Number(originals[3].trial_ends_at));

    // The rollout extends existing free trials and eligible deleted-club
    // claims from the original start, without reopening expired or paid clubs.
    await db.query("insert into public.club_feature_entitlements (club_id, club_activated_at) values ($1, now()) on conflict (club_id) do update set club_activated_at=now()", [originals[3].id]);
    const rollout = files.find(name => name.endsWith('_extend_club_trial_to_thirty_days.sql'));
    assert.ok(rollout);
    await db.exec(await readFile(new URL(rollout, dir), 'utf8'));
    const extended = (await db.query('select user_id,first_club_id,expires_at,claimed_at from public.club_trial_claims order by user_id')).rows;
    assert.equal(Number(extended[0].expires_at) - Number(extended[0].claimed_at), 30 * 86400000);
    assert.equal(Number(await trial(replacement)), Number(extended[0].expires_at));
    assert.equal(Number(extended[1].expires_at) - Number(extended[1].claimed_at), 30 * 86400000);
    assert.equal(extended[1].first_club_id, null);
    assert.equal(Number(await trial(ambiguousClub)), Number(ambiguousClub.trial_ends_at));
    assert.equal(Number(extended[2].expires_at), Number(result.rows[2].expires_at));
    assert.equal(Number(extended[3].expires_at), Number(result.rows[3].expires_at));
    assert.equal(Number(await trial(originals[3])), Number(originals[3].trial_ends_at));
  } finally { await db.close(); }
});
