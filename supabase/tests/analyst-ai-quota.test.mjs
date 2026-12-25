import test from 'node:test';
import assert from 'node:assert/strict';
import {createTestDatabase,asUser} from '../../scripts/database-test-utils.mjs';
import {pilotClub} from '../functions/_shared/analyst-ai.ts';

test('scoped archive is captain-only, excludes other clubs and returns selected fields only; quota is service-only and bounded',async()=>{
 const db=await createTestDatabase();
 const a='bb000000-0000-4000-8000-000000000001', b='bb000000-0000-4000-8000-000000000002', c='bb000000-0000-4000-8000-000000000003';
 const one=async(s,args=[])=> (await db.query(s,args)).rows[0];
 try{
  for(const [id,n] of [[a,'CaptainFixture'],[b,'MemberFixture'],[c,'OtherCaptain']])await db.query("insert into auth.users(id,raw_user_meta_data) values($1,$2)",[id,{username:n}]);
  await db.query("insert into public.clubs(id,name,created_by,trial_ends_at) values($1,'Analyst fixture',$2,now()+interval '1 day')",[pilotClub,a]);
  await db.query("insert into public.club_members(club_id,user_id,role,is_active) values($1,$2,'admin',true) on conflict do nothing",[pilotClub,a]);
  await db.query("insert into public.club_members(club_id,user_id,role,is_active) values($1,$2,'player',true)",[pilotClub,b]);
  // Another captain shares the same club, ordinary member never reserves.
  await db.query("insert into public.club_members(club_id,user_id,role,is_active) values($1,$2,'admin',true)",[pilotClub,c]);
  await db.query("insert into public.club_feature_entitlements(club_id,club_activated_at,lineup_premium_until) values($1,now(),'infinity') on conflict(club_id) do update set club_activated_at=now(),lineup_premium_until='infinity'",[pilotClub]);
  const period=(await one("insert into private.ea_history_periods(club_id,ea_club_id,ea_name,platform,began_at) values($1,'111','Fixture','common-gen5',now()-interval '10 days') returning id",[pilotClub])).id;
  await db.query("insert into private.ea_history_matches(club_id,period_id,ea_club_id,platform,match_id,match_type,played_at,payload) values($1,$2,'111','common-gen5','123','friendlyMatch',now()-interval '1 minute',$3)",[pilotClub,period,{
    clubs:{111:{score:'2'},999:{score:'0',details:{name:'RivalFixture'}}},players:{111:{7:{playername:'TestEA',pos:'defender',secondsPlayed:'1200',goals:'0',passesmade:'8',passattempts:'10',secret:'must_not_escape'}},999:{8:{playername:'OtherTeam',secondsPlayed:'1200'}}},
  }]);
  const get=(uid,ids)=>asUser(db,uid,async tx=>(await tx.query("select public.read_analyst_scoped_archive($1,$2::text[]) as rows",[pilotClub,ids])).rows[0].rows);
  const rows=await get(a,['123']);
  assert.equal(rows.length,1);assert.equal(rows[0].players[0].stats.pases_completados,8);
  assert.equal(rows[0].players[0].stats.goles,0);assert.equal(rows[0].players[0].stats.tiros,undefined);
  assert.doesNotMatch(JSON.stringify(rows),/secret|OtherTeam|must_not_escape/);
  assert.deepEqual(await get(a,['999']),[]);
  await assert.rejects(get(b,['123']),/Not authorized/i);
  await assert.rejects(asUser(db,a,tx=>tx.query("select public.reserve_analyst_ai_request($1,$2)",[pilotClub,a])),/permission denied/i);
  const reserve=async(uid,club=pilotClub)=>db.transaction(async tx=>{await tx.exec('set local role service_role');return (await tx.query('select public.reserve_analyst_ai_request($1,$2) as state',[club,uid])).rows[0].state;});
  assert.equal(await reserve(b),'forbidden');
  for(let i=0;i<5;i++)assert.equal(await reserve(a),'reserved');
  assert.equal(await reserve(a),'quota');
  for(let i=0;i<3;i++)assert.equal(await reserve(c),'reserved');
  assert.equal(await reserve(c),'quota');
 } finally {await db.close();}
});
