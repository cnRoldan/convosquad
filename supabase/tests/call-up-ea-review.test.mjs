import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { asUser, createTestDatabase } from '../../scripts/database-test-utils.mjs';

const [captain, member, otherCaptain] = [1, 2, 3].map(n => `aa290000-0000-4000-8000-${String(n).padStart(12,'0')}`);
let db, club, otherClub, call, next, createdFuture, cancelled;
const matches={};
const read=(user, which=call, target=club, role='authenticated')=>asUser(db,user,async tx =>
  (await tx.query('select public.read_call_up_ea_review($1,$2) as review',[target,which])).rows[0].review,role);
const save=(user, ids, revision=null, which=call, target=club)=>asUser(db,user,async tx =>
  (await tx.query('select public.save_call_up_ea_review($1,$2,$3,$4) as review',[target,which,ids,revision])).rows[0].review);

before(async ()=>{
  db=await createTestDatabase();
  for (const [index,id] of [captain,member,otherCaptain].entries())
    await db.query('insert into auth.users(id,raw_user_meta_data) values($1,$2)',[id,{username:`Chronicle${index}`}]);
  const createClub=async (name,user)=>(await db.query(
    "insert into public.clubs(name,created_by,trial_ends_at)values($1,$2,now()+interval '7 days')returning id",[name,user])).rows[0].id;
  club=await createClub('Chronicle club',captain);
  otherClub=await createClub('Other chronicle club',otherCaptain);
  await db.query("insert into public.club_members(club_id,user_id,role) values ($1,$2,'admin'),($1,$3,'player'),($4,$5,'admin')",
    [club,captain,member,otherClub,otherCaptain]);
  const createCall=async (start,end,day,status='closed')=>(await db.query(`insert into public.call_ups
    (club_id,starts_at,ends_at,local_date,timezone,status,created_by)
    values($1,$2,$3,$4,'Europe/Madrid',$5,$6) returning id`,[club,start,end,day,status,captain])).rows[0].id;
  call=await createCall('2026-11-15T22:30Z','2026-11-15T23:50Z','2026-11-15');
  next=await createCall('2026-11-15T23:55Z','2026-11-16T01:00Z','2026-11-16');
  createdFuture=await createCall('2035-01-01T22:00Z','2035-01-01T23:30Z','2035-01-01','open');
  cancelled=await createCall('2026-11-17T22:00Z','2026-11-17T23:30Z','2026-11-17','cancelled');
  const periodFor=async (c,ea)=>(await db.query(`insert into private.ea_history_periods
    (club_id,ea_club_id,ea_name,platform,began_at,ended_at)
    values($1,$2,'Club EA','common-gen5','2026-11-12','2026-11-18') returning id`,[c,ea])).rows[0].id;
  const period=await periodFor(club,'111');
  const otherPeriod=await periodFor(otherClub,'222');
  for(const [name,at,c,p,ea] of [
    ['early','2026-11-15T22:05Z',club,period,'111'],
    ['beforeMidnight','2026-11-15T22:45Z',club,period,'111'],
    ['afterMidnight','2026-11-15T23:15Z',club,period,'111'],
    ['atEnd','2026-11-15T23:50Z',club,period,'111'],
    ['notNear','2026-11-16T04:00Z',club,period,'111'],
    ['foreign','2026-11-15T23:10Z',otherClub,otherPeriod,'222'],
  ]) {
    const payload={secret_not_exposed:'fixture',clubs:{[ea]:{score:'3'},999:{score:'1',details:{name:'Rival de prueba'}}}};
    matches[name]=(await db.query(`insert into private.ea_history_matches
      (club_id,period_id,ea_club_id,platform,match_id,match_type,played_at,payload)
      values($1,$2,$3,'common-gen5',$4,'friendlyMatch',$5,$6) returning id`,[c,p,ea,name,at,payload])).rows[0].id;
  }
});
after(async()=>db?.close());

test('suggests games across midnight and shows nearby games without auto-linking or exposing raw data',async()=>{
  const review=await read(captain);
  assert.equal(review.hasCoverage,true);
  assert.equal(review.revision,null);
  assert.deepEqual(review.matches.map(m=>[m.id,m.suggested,m.selected]),[
    [matches.early,false,false],[matches.beforeMidnight,true,false],[matches.afterMidnight,true,false],[matches.atEnd,false,false],
  ]);
  assert.equal(review.matches[0].opponent,'Rival de prueba');
  assert.equal(review.matches[0].goals_for,3);
  assert.equal(review.matches[0].goals_against,1);
  assert.equal(Object.hasOwn(review.matches[0],'payload'),false);
  assert.equal((await db.query('select count(*)::int as n from private.call_up_ea_matches')).rows[0].n,0);
});
test('restricts reading and saving to the right captain on eligible finished call-ups',async()=>{
  for(const person of [member,otherCaptain]) {
    await assert.rejects(read(person),{code:'42501'});
    await assert.rejects(save(person,[]),{code:'42501'});
  }
  await assert.rejects(read(null,call,club,'anon'),{code:'42501'});
  await assert.rejects(read(otherCaptain,call,otherClub),{code:'22023'});
  await assert.rejects(read(captain,createdFuture),{code:'22023'});
  await assert.rejects(save(captain,[],null,cancelled),{code:'22023'});
});
test('persists corrected selections, rejects stale reviews and prevents double attribution',async()=>{
  for(const id of [matches.foreign,matches.notNear])
    await assert.rejects(save(captain,[id]),{code:'P0061'});
  await assert.rejects(save(captain,[matches.afterMidnight,matches.afterMidnight]),{code:'P0061'});
  const saved=await save(captain,[matches.early,matches.afterMidnight]);
  assert.ok(saved.revision);
  assert.deepEqual(saved.matches.filter(m=>m.selected).map(m=>m.id),[matches.early,matches.afterMidnight]);
  assert.equal((await read(captain)).revision,saved.revision);
  await assert.rejects(save(captain,[matches.beforeMidnight]),{code:'P0060'});
  await assert.rejects(save(captain,[matches.afterMidnight],null,next),{code:'P0061'});
  const cleared=await save(captain,[],saved.revision);
  assert.notEqual(cleared.revision,saved.revision);
  assert.equal(cleared.matches.some(m=>m.selected),false);
  assert.equal((await save(captain,[matches.afterMidnight],null,next)).matches.some(m=>m.selected),true);
});

test('compares only confirmed prior matches from the same EA team, platform and mode', async () => {
  const createCall = async (day, status='closed') => (await db.query(
    `insert into public.call_ups(club_id,starts_at,ends_at,local_date,timezone,status,created_by)
     values($1,$2,$3,$4,'Europe/Madrid',$5,$6) returning id`, [club,`2026-10-${day}T19:00Z`,`2026-10-${day}T23:00Z`,`2026-10-${day}`,status,captain]
  )).rows[0].id;
  const period = async ea => (await db.query(`insert into private.ea_history_periods
    (club_id,ea_club_id,ea_name,platform,began_at,ended_at)
    values($1,$2,'Test archived identity','common-gen5','2026-10-01','2026-10-31') returning id`,[club,ea])).rows[0].id;
  const ids = {111:await period('111'), 222:await period('222')};
  const append = async (day, name, { mode='friendlyMatch', gf='2', ga='1', ea='111', players={} }={}) =>
    (await db.query(`insert into private.ea_history_matches
      (club_id,period_id,ea_club_id,platform,match_id,match_type,played_at,payload)
      values($1,$2,$3,'common-gen5',$4,$5,$6,$7) returning id`,[club,ids[ea],ea,name,mode,`2026-10-${day}T20:00Z`,{
        clubs:{[ea]:{score:gf},999:{score:ga}}, players:{[ea]:players,999:{91:{playername:'Opponent',passesmade:'500'}}}, private_detail:'not exposed',
      }])).rows[0].id;
  for (const i of [12,13,14,15,16,17]) {
    const c = await createCall(i);
    const m = await append(i,`previous-${i}`,{gf:i===12?'90':String(i-12)});
    await save(captain,[m],null,c);
  }
  for (const [day, mode, ea] of [[18,'leagueMatch','111'],[19,'friendlyMatch','222']]) {
    const c = await createCall(day);
    const m = await append(day,`not-comparable-${day}`,{mode,ea,gf:'90'});
    await save(captain,[m],null,c);
  }
  const c = await createCall(20);
  const m = await append(20,'complete',{
    gf:'4', ga:'0', players: {
      7:{playername:'Goal scorer', goals:'2', assists:'1', secondsPlayed:'4000', passesmade:'12', passattempts:'17'},
      8:{playername:'Incomplete pass data', goals:'0', assists:'1', secondsPlayed:'3000'},
      9:{playername:'Placeholder', goals:'0', assists:'0', secondsPlayed:'0', passesmade:'0', passattempts:'0'},
      10:{playername:'Active with no passes', secondsPlayed:'3500', passesmade:'0', passattempts:'0'},
      11:{playername:'Inconsistent pair', secondsPlayed:'3500', passesmade:'6', passattempts:'4'},
      12:{playername:'Fractional attempt', secondsPlayed:'3500', passesmade:'0', passattempts:'2.5'},
    },
  });
  const partial = await append(20,'missing-score',{gf:null,ga:'1'});
  await append(20,'not-selected',{gf:'90'});
  assert.deepEqual((await read(captain,c)).chronicle,[]);
  const { chronicle } = await save(captain,[m,partial],null,c);
  assert.deepEqual(chronicle,[{
    eaClubId:'111',platform:'common-gen5',mode:'friendlyMatch',matchCount:2,
    scored:1,wins:1,draws:0,losses:0,goalsFor:4,goalsAgainst:0,previousCallUps:5,previousScored:5,
    previousGoalsFor:15,previousGoalsAgainst:5,playerEntries:5,passEntries:4,matchesWithPasses:1,completedPasses:18,
    passPairCoverage:{entries:2,matches:1,attempts:17,recordedAsMade:12},
    highlights:[{name:'Goal scorer',goals:2,assists:1},{name:'Incomplete pass data',goals:0,assists:1}],
  }]);
  assert.equal(JSON.stringify(chronicle).includes('Opponent'),false);
  assert.equal(JSON.stringify(chronicle).includes('not exposed'),false);
  await assert.rejects(asUser(db,captain,tx=>tx.query('select private.call_up_ea_chronicle($1,$2)',[club,c])),{code:'42501'});
});
