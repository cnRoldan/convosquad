import assert from 'node:assert/strict';
import test from 'node:test';
import { asUser,createTestDatabase } from '../../scripts/database-test-utils.mjs';

test('Twitch link is captain/player scoped, rejects replay and preserves unlink',async()=>{
 const db=await createTestDatabase();
 const a='ee900000-0000-4000-8000-000000000011', b='ee900000-0000-4000-8000-000000000012', c='ee900000-0000-4000-8000-000000000013';
 const call=(name,args)=>db.transaction(async tx=>{
  await tx.exec('set local role service_role');
  return (await tx.query('select public.'+name+'('+args.map((_,i)=>'$'+(i+1)).join(',')+') result',args)).rows[0].result;
 });
 try {
  for(const [i,id] of [a,b,c].entries()) await db.query('insert into auth.users(id,raw_user_meta_data) values($1,$2)',[id,{username:'TwitchPilot'+i}]);
  const club=(await asUser(db,a,tx=>tx.query("select id from public.create_club('Twitch club')"))).rows[0].id;
  const other=(await asUser(db,b,tx=>tx.query("select id from public.create_club('Other club')"))).rows[0].id;
  await db.query("insert into public.club_members(club_id,user_id,role)values($1,$2,'player')",[club,c]);
  await db.query("insert into public.players(club_id,ea_id,position,user_id) values($1,'captain','DC',$2),($1,'player','DC',$3)",[club,a,c]);
  await assert.rejects(call('begin_twitch_identity_link',[club,c]),{code:'42501'});
  await assert.rejects(call('begin_twitch_identity_link',[club,b]),{code:'42501'});
  await assert.rejects(call('begin_twitch_identity_link',[other,b]),{code:'42501'}); // no player ficha
  await assert.rejects(asUser(db,a,tx=>tx.query('select public.begin_twitch_identity_link($1,$2)',[club,a])),{code:'42501'});
  const first=await call('begin_twitch_identity_link',[club,a]);
  const state=await call('begin_twitch_identity_link',[club,a]);
  assert.notEqual(state,first);
  assert.equal(await call('claim_twitch_identity_link',[first]),null);
  assert.equal(await call('finish_twitch_identity_link',[state,'12345','captain']),false);
  assert.deepEqual(await call('claim_twitch_identity_link',[state]),{club_id:club});
  assert.equal(await call('claim_twitch_identity_link',[state]),null);
  assert.equal(await call('finish_twitch_identity_link',[state,'12345','captain']),true);
  assert.equal(await call('finish_twitch_identity_link',[state,'99999','different']),false);
  assert.deepEqual(await call('read_twitch_identity_links',[club,a]),[{twitch_login:'captain',player_name:'captain',mine:true}]);
  assert.deepEqual(await call('read_twitch_identity_links',[club,c]),[{twitch_login:'captain',player_name:'captain',mine:false}]);
  await assert.rejects(call('read_twitch_identity_links',[club,b]),{code:'42501'});
  assert.equal(await call('unlink_twitch_identity',[club,c]),false);
  const late=await call('begin_twitch_identity_link',[club,a]);
  assert.deepEqual(await call('claim_twitch_identity_link',[late]),{club_id:club});
  assert.equal(await call('unlink_twitch_identity',[club,a]),true);
  assert.equal(await call('finish_twitch_identity_link',[late,'12345','captain']),false);
  assert.deepEqual(await call('read_twitch_identity_links',[club,a]),[]);
  const expired=await call('begin_twitch_identity_link',[club,a]);
  await db.query("update private.twitch_link_intents set expires_at=now()-interval '1 second' where state=$1",[expired]);
  assert.equal(await call('claim_twitch_identity_link',[expired]),null);
 } finally {await db.close();}
});
