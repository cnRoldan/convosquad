import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTestDatabase, asUser } from '../../scripts/database-test-utils.mjs';

test('Analyst quotas are private, active-member only and reserve before sending a request', async () => {
  const db = await createTestDatabase();
  const user = '48000000-0000-4000-8000-000000000002';
  const outsider = '48000000-0000-4000-8000-000000000003';
  try {
    await db.query("insert into auth.users(id,raw_user_meta_data) values($1,'{\"username\":\"AnalystFixture\"}'),($2,'{\"username\":\"OutsiderFixture\"}')",[user,outsider]);
    const club = (await db.query("insert into public.clubs(name,created_by,trial_ends_at)values('Analyst fixture',$1,now()+interval '1 day')returning id",[user])).rows[0].id;
    await db.query("insert into public.club_members(club_id,user_id,role)values($1,$2,'admin')",[club,user]);
    const query = 'select public.reserve_club_analyst_request($1,$2) as reservation';
    await assert.rejects(asUser(db,user,tx=>tx.query(query,[club,user])),{code:'42501'});
    await assert.rejects(asUser(db,null,tx=>tx.query(query,[club,user]),'anon'),{code:'42501'});
    const reserve = who => db.transaction(async tx => {
      await tx.exec('set local role service_role');
      return (await tx.query(query,[club,who])).rows[0].reservation;
    });
    assert.equal(await reserve(outsider),'forbidden');
    assert.equal(await reserve(user),'forbidden');
    await db.query("insert into public.club_feature_entitlements(club_id,lineup_premium_until)values($1,now()+interval '1 day')",[club]);
    for(let i=0;i<20;i++) assert.equal(await reserve(user),'reserved');
    assert.equal(await reserve(user),'quota');
    assert.deepEqual((await db.query('select calls from private.club_analyst_usage order by scope')).rows.map(x=>x.calls),[20,20,20]);
    await db.query("update private.club_analyst_usage set calls=1800 where scope='global_month'");
    await db.query("delete from private.club_analyst_usage where scope='member_day'");
    assert.equal(await reserve(user),'quota');
    await db.query("insert into public.club_members(club_id,user_id,role)values($1,$2,'admin')",[club,outsider]);
    await db.query("update public.club_members set is_active=false where club_id=$1 and user_id=$2",[club,user]);
    assert.equal(await reserve(user),'forbidden');
  } finally { await db.close(); }
});
