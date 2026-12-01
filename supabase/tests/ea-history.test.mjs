import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';
import { createTestDatabase, asUser } from '../../scripts/database-test-utils.mjs';
let db,club,period;
const admin='96000000-0000-4000-8000-000000000001',member='96000000-0000-4000-8000-000000000002',outsider='96000000-0000-4000-8000-000000000003';
const service=action=>db.transaction(async tx=>{await tx.exec('set local role service_role');return action(tx);});
const claim=async()=> (await service(tx=>tx.query('select * from public.claim_ea_history_sync(4)'))).rows;
const read=(user=member,ea=null,type=null)=>asUser(db,user,tx=>tx.query('select public.read_ea_club_history($1,$2,$3,0) as history',[club,ea,type]));
const ingest=(job,matches,snapshots={info:{name:'Wabi Sabi'}},errors=[])=>service(tx=>tx.query('select public.record_ea_history_sync($1,$2,$3,$4,$5,300) as recorded',[job.period_id,job.lease_id,matches,snapshots,errors]));
function match(id,kind='friendlyMatch',goals='2',name='Original',time=Math.floor(Date.now()/1000)-600){return{kind,data:{matchId:id,timestamp:time,clubs:{16306:{score:'3',details:{name:'Wabi'}},42:{score:'0',details:{name:'Relámpago rival'}}},players:{16306:{77:{playername:name,goals,assists:'1',rating:'8.5',mom:'1',passesmade:'20',passattempts:'25',tacklesmade:'2',tackleattempts:'4',redcards:'0',secondsPlayed:'5400'}},42:{88:{playername:'Opponent',goals:'0'}}},aggregate:{extra:'preserved'}}};}
before(async()=>{db=await createTestDatabase();for(const [i,id]of[admin,member,outsider].entries())await db.query('insert into auth.users(id,raw_user_meta_data)values($1,$2)',[id,{username:`History_${i}`}]);
 club=(await db.query("insert into public.clubs(name,created_by,trial_ends_at)values('History club',$1,now()+interval '30 days')returning id",[admin])).rows[0].id;
  await db.query("insert into public.club_feature_entitlements(club_id,lineup_premium_until) select id, now()+interval '30 days' from unnest($1::uuid[]) as id",[[club]]);
 await db.query("insert into public.club_members(club_id,user_id,role)values($1,$2,'admin'),($1,$3,'player')",[club,admin,member]);
 await asUser(db,admin,tx=>tx.query("select public.link_club_ea($1,'16306','Wabi Sabi','common-gen5')",[club]));
 await db.query("update private.ea_history_periods set began_at=now()-interval '1 hour' where club_id=$1",[club]);
 period=(await db.query('select id from private.ea_history_periods where club_id=$1',[club])).rows[0].id;
});after(async()=>{await db?.close();});
test('history jobs are service-only and leases prevent duplicate workers',async()=>{
 await assert.rejects(asUser(db,member,tx=>tx.query('select * from public.claim_ea_history_sync(4)')),e=>e.code==='42501');
 await assert.rejects(asUser(db,null,tx=>tx.query('select public.read_ea_club_history($1)',[club]),'anon'),e=>e.code==='42501');
 await assert.rejects(read(outsider),e=>e.code==='42501');
 await assert.rejects(asUser(db,admin,tx=>tx.query('select * from private.ea_history_matches')),e=>e.code==='42501');
 const [job]=await claim();assert.equal(job.period_id,period);assert.equal((await claim()).length,0);
 const data=[match('1001'),match('1002','leagueMatch'),match('1003','playoffMatch'),match('999','friendlyMatch','99','Before link',Math.floor(Date.now()/1000)-7200)];
 Object.assign(data[1].data.players[16306][77],{passesmade:'0',passattempts:'10',tacklesmade:'0',tackleattempts:'2',redcards:'1',pos:'goalkeeper',saves:'3',cleansheetsgk:'1'});
 Object.assign(data[2].data.players[16306][77],{passesmade:'9',passattempts:'',tacklesmade:null,tackleattempts:'0',redcards:null,pos:'defender',saves:'50',cleansheetsgk:'1'});
 Object.assign(data[0].data.players[42][88],{passesmade:'900',passattempts:'900',tacklesmade:'900',tackleattempts:'900'});
 await ingest(job,data);
 const history=(await read()).rows[0].history;assert.equal(history.totalMatches,3);assert.equal(history.players.length,1);assert.equal(history.players[0].goals,6);assert.equal(history.players[0].assists,3);assert.equal(history.players[0].matches,3);
 const {passes_completed,passes_attempted,pass_accuracy,tackles_attempted,tackles_successful}=history.players[0];
 assert.deepEqual({passes_completed,passes_attempted,pass_accuracy,tackles_attempted,tackles_successful},
  {passes_completed:29,passes_attempted:35,pass_accuracy:57.14,tackles_attempted:6,tackles_successful:2},'rates use the weighted sums of only complete, usable rows');
 assert.equal(history.players[0].expulsions,1);
 assert.equal(history.players[0].minutes_per_goal,45);
 assert.equal(history.players[0].minutes_per_assist,90);
 assert.deepEqual(history.goalkeepers,[{player_id:'77',name:'Original',keeper_matches:1,saves:3,clean_sheets:1}]);
 const friendly=(await read(member,null,'friendlyMatch')).rows[0].history;
 assert.equal(friendly.totalMatches,1);
 assert.equal(friendly.players[0].pass_accuracy,80);assert.equal(friendly.players[0].expulsions,0);assert.deepEqual(friendly.goalkeepers,[]);
 const league=(await read(member,null,'leagueMatch')).rows[0].history.players[0];
 assert.equal(league.pass_accuracy,0);assert.equal(league.tackles_successful,0);
 const playoff=(await read(member,null,'playoffMatch')).rows[0].history.players[0];
 assert.equal(playoff.expulsions,null);assert.equal(playoff.passes_completed,9);assert.equal(playoff.pass_accuracy,null);assert.equal(playoff.tackles_attempted,0);assert.equal(playoff.tackles_successful,null);

 const raw=(await db.query("select payload from private.ea_history_matches where match_id='1001'")).rows[0].payload;assert.equal(raw.aggregate.extra,'preserved');
 assert.equal(history.players[0].goals,6,'rankings use individual goals, not three forfeit goals per team');
});
test('repeated collection updates statistics without double-counting, preserving missing fields and unknown values',async()=>{
 await db.query('update private.ea_history_periods set next_sync_at=now()-interval \'1 minute\' where id=$1',[period]);const[job]=await claim();
 const changed=match('1001','friendlyMatch','4','New name');
 changed.data.players[16306][77].secondsPlayed=null;
 await ingest(job,[changed]);
 let history=(await read()).rows[0].history;assert.equal(history.totalMatches,3);assert.equal(history.players[0].goals,8);assert.equal(history.players[0].name,'New name');assert.equal(history.players[0].minutes_per_goal,null);assert.equal(history.players[0].minutes_per_assist,null);
 assert.equal((await db.query('select count(*)::integer as n from private.ea_history_snapshots')).rows[0].n,1,'unchanged aggregate snapshots are not duplicated');
 const bad={...job,lease_id:'96000000-0000-4000-8000-000000000099'};await ingest(bad,[match('4000')]);assert.equal((await read()).rows[0].history.totalMatches,3);
});
test('unlink closes collection and keeps history; another linked EA club never mixes its totals',async()=>{
 await db.query('update private.ea_history_periods set next_sync_at=now()-interval \'1 minute\' where id=$1',[period]);const[job]=await claim();
 await asUser(db,admin,tx=>tx.query("select public.unlink_club_ea($1,'16306')",[club]));await ingest(job,[match('5000')]);
 let history=(await read()).rows[0].history;assert.equal(history.totalMatches,3);assert.equal(history.active,false);
 await asUser(db,admin,tx=>tx.query("select public.link_club_ea($1,'999','Different EA team','common-gen5')",[club]));
 history=(await read()).rows[0].history;assert.equal(history.eaClubId,'999');assert.equal(history.totalMatches,0);assert.equal(history.sources.length,2);
 assert.equal((await read(member,'16306')).rows[0].history.totalMatches,3);
});

test('local call-up rankings count published starters independently of EA players and club deletion cleans private history',async()=>{
 await db.query("update private.ea_history_periods set began_at=now()-interval '1 hour' where club_id=$1 and ea_club_id='999'",[club]);
 const ids=[];for(let i=0;i<11;i++)ids.push((await db.query("insert into public.players(club_id,ea_id,position,category)values($1,$2,'MC','midfielders')returning id",[club,'Local_'+i])).rows[0].id);
 const call=(await db.query("insert into public.call_ups(club_id,starts_at,ends_at,local_date,timezone,status,created_by)values($1,now()-interval '30 minutes',now()-interval '10 minutes',current_date,'UTC','closed',$2)returning id",[club,admin])).rows[0].id;
 const doc={formation:'4-3-3',slots:ids.map((id,i)=>({id:i,x:.5,y:.5,playerId:id})),bench:[]};
 await db.query('insert into public.call_up_lineups(call_up_id,club_id,draft,published)values($1,$2,$3,$3)',[call,club,doc]);
 const history=(await read()).rows[0].history;assert.equal(history.players.length,0);assert.equal(history.callUps.length,11);assert.ok(history.callUps.every(p=>p.calls===1&&p.starts===1&&p.bench===0));
 await db.query('delete from public.clubs where id=$1',[club]);assert.equal((await db.query('select count(*)::int as n from private.ea_history_periods where club_id=$1',[club])).rows[0].n,0);assert.equal((await db.query('select count(*)::int as n from private.ea_history_matches where club_id=$1',[club])).rows[0].n,0);
});
