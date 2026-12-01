import assert from 'node:assert/strict';
import test from 'node:test';
import {asUser,createTestDatabase} from '../../scripts/database-test-utils.mjs';

test('scheduled provider lease imports verified fixture IDs once into the member historical aggregate',async()=>{
 const db=await createTestDatabase();
 const user='55000000-0000-4000-8000-000000000001';
 const outsider='55000000-0000-4000-8000-000000000002';
 const season='https://transferplay.app/en/organizations/relays/leagues/relampagos/test-season';
 const provider='55000000-0000-4000-8000-000000000003';
 const id='55000000-0000-4000-8000-000000000004';
 const otherId='55000000-0000-4000-8000-000000000005';
 try{
  for(const [id,username] of [[user,'RelayMember'],[outsider,'RelayOutsider']])
    await db.query('insert into auth.users(id,raw_user_meta_data) values($1,$2)',[id,{username}]);
  const club=(await db.query("insert into public.clubs(name,created_by,trial_ends_at,timezone) values('Relay fixture',$1,now()+interval '7 days','Europe/Madrid') returning id",[user])).rows[0].id;
  await db.query("insert into public.club_feature_entitlements(club_id,lineup_premium_until) select id, now()+interval '30 days' from unnest($1::uuid[]) as id",[[club]]);
  await db.query("insert into public.club_members(club_id,user_id,role) values($1,$2,'admin')",[club,user]);
  await db.query("insert into public.club_ea_links(club_id,ea_club_id,platform,ea_name) values($1,'99','common-gen5','Relay fixture')",[club]);
  const {day,at}=(await db.query("select ((now() at time zone 'Europe/Madrid')::date-1)::text as day, (((now() at time zone 'Europe/Madrid')::date-1)+time '21:20') at time zone 'Europe/Madrid' as at")).rows[0];
  await db.query("insert into private.club_transferplay_sources(club_id,ea_club_id,platform,source_club_id,profile_slug,edition,sync_from,sync_through) values($1,'99','common-gen5',$2,'relay-fixture',27,$3::date,$3::date+30)",[club,provider,day]);
  await db.query("insert into private.club_relay_schedules(club_id,ea_club_id,platform,source_url,source_club_id,tournament,organizer,event_day,semifinal_at,final_at) values($1,'99','common-gen5',$2,$3,'Relámpago de prueba','Fixture',$4,$5,$5)",[club,season,provider,day,at]);
  await db.query("insert into private.club_relay_fixtures(club_id,source_url,fixture_id,opponent,kickoff_at) values($1,$2,$3,'Other',$4)",[club,season,id,at]);
  const call=(sql,args=[])=>db.transaction(async tx=>{await tx.exec('set local role service_role');return (await tx.query(sql,args)).rows[0].v;});
  const claim=()=>call('select public.claim_transferplay_relay_sync() v');
  await assert.rejects(asUser(db,user,tx=>tx.query('select public.claim_transferplay_relay_sync()')));
  const job=await claim();
  assert.equal(job.source_club_id,provider);
  assert.deepEqual(job.scheduled,[season]);
  assert.equal(await claim(),null);
  const event={sourceUrl:season,name:'Relámpago de prueba',organizer:'Fixture',day,matches:[{id,opponent:'Other',at,goalsFor:2,goalsAgainst:1}]};
  const record=(payload,lease=job.lease_id)=>call('select public.record_transferplay_relay_sync($1,$2,$3) v',[club,lease,JSON.stringify(payload)]);
  assert.equal(await record([event],otherId),0);
  await assert.rejects(record([{...event,matches:[{...event.matches[0],id:otherId}]}]),/cover confirmed fixtures/);
  assert.equal(await record([event]),1);
  assert.equal(await record([event]),0);
  const read=(actor)=>asUser(db,actor,async tx=>(await tx.query('select public.read_club_tournament_record($1) v',[club])).rows[0].v);
  const result=await read(user);
  assert.deepEqual([result.officialMatches,result.officialWins,result.officialGoalsFor,result.officialGoalsAgainst,result.playerMatchCoverage],[1,1,2,1,0]);
  assert.equal(result.tournaments[0].placement,null);
  await assert.rejects(read(outsider));
  const schedules=await asUser(db,user,async tx=>(await tx.query('select public.read_club_relay_schedules($1) v',[club])).rows[0].v);
  assert.deepEqual([schedules[0].semifinalAt,schedules[0].finalAt],[null,null]);
  await db.query("update private.club_transferplay_sources set next_sync_at=now() where club_id=$1",[club]);
  const retry=await claim(); assert.deepEqual(retry.known,[season]);
  assert.equal(await record([event],retry.lease_id),0);
  assert.equal((await read(user)).officialMatches,1);
  await db.query("update public.club_ea_links set ea_club_id='98' where club_id=$1",[club]);
  await db.query("update private.club_transferplay_sources set next_sync_at=now() where club_id=$1",[club]);
  assert.equal(await claim(),null);
 }finally{await db.close();}
});
