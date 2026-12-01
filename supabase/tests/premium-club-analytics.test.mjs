import assert from 'node:assert/strict';
import { test } from 'node:test';
import { asUser, createTestDatabase } from '../../scripts/database-test-utils.mjs';

test('club analytics require current club subscription, including at the underlying readers', async () => {
  const db = await createTestDatabase();
  try {
    const [captain, member, outsider] = [1,2,3].map(n => `59200000-0000-4000-8000-00000000000${n}`);
    for (const [i, id] of [captain, member, outsider].entries()) await db.query('insert into auth.users(id,raw_user_meta_data) values($1,$2)', [id, { username: `PremiumStatsFixture${i}` }]);
    const club = (await db.query("insert into public.clubs(name,created_by,trial_ends_at)values('Premium fixture',$1,now()+interval '1 year')returning id", [captain])).rows[0].id;
    const free = (await db.query("insert into public.clubs(name,created_by,trial_ends_at)values('Free fixture',$1,now()+interval '1 year')returning id", [captain])).rows[0].id;
    await db.query("insert into public.club_members(club_id,user_id,role)values($1,$3,'admin'),($1,$4,'player'),($2,$3,'admin'),($2,$4,'player')",[club,free,captain,member]);
    const endpointNames = ['public.read_ea_club_history','public.read_club_tournament_record','public.read_club_relay_schedules',
      'public.read_club_dashboard_records','public.read_club_vpg_awards','private.read_club_dashboard_records','private.read_club_vpg_awards'];
    const read = (who, target, fn, role='authenticated') => asUser(db,who,tx=>tx.query(`select ${fn}($1) as value`,[target]),role);
    const deny = {code:'42501'};
    for (const fn of endpointNames) await assert.rejects(read(member,club,fn),deny);
    await db.query("insert into public.club_feature_entitlements(club_id,lineup_premium_until)values($1,now()+interval '1 day')",[club]);
    for (const fn of endpointNames) {
      assert.ok((await read(member,club,fn)).rows[0].value);
      assert.ok((await read(captain,club,fn)).rows[0].value);
      await assert.rejects(read(member,free,fn),deny);
      await assert.rejects(read(outsider,club,fn),deny);
      await assert.rejects(read(null,club,fn,'anon'),deny);
    }
    await db.query("update public.club_feature_entitlements set lineup_premium_until=now()-interval '1 minute' where club_id=$1",[club]);
    for (const fn of endpointNames) await assert.rejects(read(member,club,fn),deny);
    assert.ok(await read(member,club,'public.read_club_ea_link'));
  } finally { await db.close(); }
});
