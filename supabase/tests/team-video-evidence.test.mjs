import assert from 'node:assert/strict';
import test from 'node:test';
import { asUser,createTestDatabase } from '../../scripts/database-test-utils.mjs';

test('reviewed video team evidence stays club scoped, idempotent and period safe',async()=>{
 const db=await createTestDatabase();
 const a='ee900000-0000-4000-8000-000000000001', b='ee900000-0000-4000-8000-000000000002', c='ee900000-0000-4000-8000-000000000003';
 const param=(n)=>Array.from({length:n},(_,i)=>'$'+(i+1)).join(',');
 const as=(u,fn,args)=>asUser(db,u,tx=>tx.query('select public.'+fn+'('+param(args.length)+') result',args)).then(r=>r.rows[0].result);
 try{
  for(const [i,id] of [a,b,c].entries()) await db.query('insert into auth.users(id,raw_user_meta_data) values($1,$2)',[id,{username:'EvidenceTest'+i}]);
  const club=(await asUser(db,a,tx=>tx.query("select id from public.create_club('Video club')"))).rows[0].id;
  const other=(await asUser(db,b,tx=>tx.query("select id from public.create_club('Other video club')"))).rows[0].id;
  await db.query("insert into public.club_members(club_id,user_id,role)values($1,$2,'player')",[club,c]);
  const period=(await db.query("insert into private.ea_history_periods(club_id,ea_club_id,ea_name,platform,began_at) values($1,'42','Video club','common-gen5','2033-01-01') returning id",[club])).rows[0].id;
  const m=(await db.query("insert into private.ea_history_matches(club_id,period_id,ea_club_id,platform,match_id,match_type,played_at,payload) values($1,$2,'42','common-gen5','999','friendlyMatch','2033-01-14','{}') returning id",[club,period])).rows[0].id;
  const metric={team:2.13,opponent:.20,second:9,panel:'summary'};
  const write=(...args)=>db.transaction(async tx=>{
   await tx.exec('set local role service_role');
   return (await tx.query('select public.record_reviewed_team_video_evidence($1,$2,$3,$4,$5,$6) as result',args)).rows[0].result;
  });
  const read=(user,stage='half_time',type='friendlyMatch')=>as(user,'read_team_video_analytics',[club,stage,type,'2033-01-01','2033-02-01',30]);
  const args=[club,m,'half_time','fixture:123','left',{xg:metric}];
  await assert.rejects(as(a,'record_reviewed_team_video_evidence',args),{code:'42501'});
  await assert.rejects(write(other,...args.slice(1)),{code:'22023'});
  await assert.rejects(write(...args.slice(0,5),{ppda:metric}),{code:'22023'});
  await assert.rejects(write(...args.slice(0,5),{xg:{...metric,team:'2.13'}}),{code:'22023'});
  await assert.rejects(write(...args.slice(0,5),{possession_pct:{...metric,team:70,opponent:31}}),{code:'22023'});
  assert.equal(await write(...args),true);
  assert.equal(await write(...args),false);
  assert.deepEqual((await read(a))[0].metrics,{xg:metric});
  assert.deepEqual(await read(a,'full_time'),[]);
  assert.deepEqual(await read(a,'half_time','leagueMatch'),[]);
  const alternate=[club,m,'half_time','fixture:other','right',{shots:{team:5,opponent:1,second:20,panel:'shots'}}];
  await assert.rejects(write(...alternate),{code:'23505'});
  await assert.rejects(write(...args.slice(0,5),{xg:{...metric,team:3}}),{code:'23505'});
  assert.equal(await write(...args),false);
  assert.equal((await read(a))[0].source_id,'fixture:123');
  assert.deepEqual((await read(a))[0].metrics,{xg:metric});
  const reversed=await db.query("insert into private.ea_history_matches(club_id,period_id,ea_club_id,platform,match_id,match_type,played_at,payload) values($1,$2,'42','common-gen5','998','friendlyMatch','2033-01-15','{}') returning id",[club,period]);
  const m2=reversed.rows[0].id;
  assert.equal(await write(club,m2,...alternate.slice(2)),true);
  await assert.rejects(write(club,m2,...args.slice(2)),{code:'23505'});
  assert.equal(await write(club,m2,...alternate.slice(2)),false);
  assert.deepEqual((await read(a))[0].metrics,alternate[5]);
  await assert.rejects(read(b),{code:'42501'});
  await assert.rejects(read(c),{code:'42501'});
  await assert.rejects(as(a,'read_team_video_analytics',[club,'half_time','friendlyMatch','2033-01-01','2033-08-01',30]),{code:'22023'});
  await assert.rejects(asUser(db,a,tx=>tx.query('select * from private.ea_history_team_video_evidence')),{code:'42501'});
 }finally{await db.close();}
});
