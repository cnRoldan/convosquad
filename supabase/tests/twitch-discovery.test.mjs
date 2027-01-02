import assert from 'node:assert/strict';
import test from 'node:test';
import { asUser,createTestDatabase } from '../../scripts/database-test-utils.mjs';

test('Twitch discovery only claims eligible official XI after two hours, deduplicates, bounds retries and stops on unlink',async()=>{
 const db=await createTestDatabase();
 const a='ee900000-0000-4000-8000-000000000021',b='ee900000-0000-4000-8000-000000000022';
 const call=(name,args)=>db.transaction(async tx=>{
  await tx.exec('set local role service_role');
  return (await tx.query('select public.'+name+'('+args.map((_,i)=>'$'+(i+1)).join(',')+') result',args)).rows[0].result;
 });
 const one=async(sql,args=[])=> (await db.query(sql,args)).rows[0];
 const claim=club=>call('claim_twitch_archive_discovery',[club]);
 const finish=(job,outcome,values)=>call('finish_twitch_archive_discovery',[job.token,outcome,JSON.stringify(values)]);
 try {
  for(const [i,user] of [a,b].entries()) await db.query('insert into auth.users(id,raw_user_meta_data) values($1,$2)',[user,{username:'DiscoverPilot'+i}]);
  const club=(await asUser(db,a,tx=>tx.query("select id from public.create_club('Twitch club')"))).rows[0].id;
  const other=(await asUser(db,b,tx=>tx.query("select id from public.create_club('Other club')"))).rows[0].id;
  await db.query("insert into public.club_members(club_id,user_id,role)values($1,$2,'admin')",[club,b]);
  const starter=(await one("insert into public.players(club_id,ea_id,position,user_id) values($1,'captain','DC',$2) returning id",[club,a])).id;
  const bench=(await one("insert into public.players(club_id,ea_id,position,user_id) values($1,'bench','DC',$2) returning id",[club,b])).id;
  for(const [player,user,channel,login] of [[starter,a,'12345','captain'],[bench,b,'54321','bench']]) await db.query(
   "insert into private.twitch_channel_links(club_id,player_id,user_id,twitch_user_id,twitch_login,linked_at) values($1,$2,$3,$4,$5,now()-interval '40 hours')",
   [club,player,user,channel,login]);
  const newCall=async(startHours,endHours)=>{
   const row=await one("insert into public.call_ups(club_id,starts_at,ends_at,local_date,timezone,status,created_by) values($1,now()-$2::int*interval '1 hour',now()-$3::int*interval '1 hour',current_date,'UTC','closed',$4) returning id,starts_at,ends_at",[club,startHours,endHours,a]);
   const doc={slots:[{playerId:starter}],bench:[bench]};
   await db.query("insert into public.call_up_lineups(call_up_id,club_id,draft,published,published_at) values($1,$2,$3,$3,$4)",[row.id,club,doc,row.starts_at]);
   return row;
  };
  const initial=await newCall(5,1);
  assert.equal(await claim(club),null); // default disabled
  await db.query("insert into private.twitch_discovery_rollout(club_id,enabled_from) values($1,now()-interval '40 hours')",[club]);
  assert.equal(await claim(club),null); // end + 2h not elapsed
  assert.equal(await claim(other),null);
  await assert.rejects(asUser(db,a,tx=>tx.query('select public.claim_twitch_archive_discovery($1)',[club])),{code:'42501'});
  await assert.rejects(asUser(db,a,tx=>tx.query('select * from private.twitch_archive_candidates')),{code:'42501'});
  await db.query("update public.call_ups set ends_at=now()-interval '3 hours' where id=$1",[initial.id]);
  let job=await claim(club);
  assert.equal(job.channelId,'12345'); // not linked captain on bench
  assert.equal(job.attempts,1);
  assert.equal(await claim(club),null); // single in-flight
  const candidate={id:'111',stream_id:'222',title:'entra y saluda 😁',created_at:job.start,
   estimated_end_at:job.end,football_title_hint:false};
  assert.equal(await finish(job,'found',[]),false);
  await assert.rejects(finish(job,'found',[{...candidate,created_at:'2020-01-01T00:00:00Z'}]),{code:'22023'});
  assert.equal(await finish(job,'partial',[candidate,candidate]),true);
  assert.equal(await finish(job,'found',[candidate]),false); // replay rejected
  assert.equal(await claim(club),null); // retry delay
  assert.equal((await one('select count(*)::int as n from private.twitch_archive_candidates')).n,1);
  assert.equal((await one('select count(*)::int as n from private.twitch_archive_call_candidates')).n,1);
  await db.query("update private.twitch_discovery_jobs set next_attempt_at=now()-interval '1 minute'");
  job=await claim(club);
  assert.equal(job.attempts,2);
  assert.equal(await finish(job,'error',[]),true);
  assert.equal(await claim(club),null);
  await db.query("update private.twitch_discovery_jobs set next_attempt_at=now()-interval '1 minute'");
  job=await claim(club);
  assert.equal(job.attempts,3);
  assert.equal(await finish(job,'found',[candidate]),true);
  assert.equal(await claim(club),null); // terminal
  assert.equal((await one('select count(*)::int as n from private.twitch_archive_candidates')).n,1);
  const old=await newCall(29,27);
  job=await claim(club);
  assert.equal(job.channelId,'12345');
  await call('unlink_twitch_identity',[club,a]); // revoke while scan in flight
  assert.equal(await finish(job,'empty',[]),false);
  assert.equal((await one('select state from private.twitch_discovery_jobs where call_id=$1',[old.id])).state,'cancelled');
  assert.equal(await claim(club),null);
 } finally {await db.close();}
});
