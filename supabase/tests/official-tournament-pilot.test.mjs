import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { asUser, createTestDatabase } from '../../scripts/database-test-utils.mjs';
import { stageOfficialTournaments } from '../../scripts/stage-official-tournaments.mjs';

test('Wabi Sabi pilot dry-runs and imports idempotently without inferring EA match or player links', async () => {
  const pilot=JSON.parse(await readFile(new URL('./fixtures/wabi-sabi-fc27-tournaments.json',import.meta.url),'utf8'));
  const db=await createTestDatabase();
  const user='aa290000-0000-4000-8000-000000000077';
  const expected={tournaments:5,titles:3,matches:21,wins:16,draws:2,losses:3,goalsFor:43,goalsAgainst:17};
  try {
    await db.query('insert into auth.users(id,raw_user_meta_data) values($1,$2)',[user,{username:'OfficialPilot'}]);
    const newClub=async name=>(await db.query("insert into public.clubs(name,created_by,trial_ends_at) values($1,$2,now()+interval '7 days') returning id",[name,user])).rows[0].id;
    const club=await newClub('Pilot club'), wrong=await newClub('Wrong profile');
  await db.query("insert into public.club_feature_entitlements(club_id,lineup_premium_until) select id, now()+interval '30 days' from unnest($1::uuid[]) as id",[[club]]);
    await db.query("insert into public.club_members(club_id,user_id,role) values($1,$2,'admin')",[club,user]);
    await db.query("insert into public.club_ea_links(club_id,ea_club_id,platform,ea_name) values($1,'16306','common-gen5','Wabi Sabi'),($2,'999','common-gen5','Other club')",[club,wrong]);
    const read=()=>asUser(db,user,async tx=>(await tx.query('select public.read_club_tournament_record($1) as record',[club])).rows[0].record);
    await assert.rejects(stageOfficialTournaments(db,pilot,{clubId:wrong}),/expected active EA link/);
    await assert.rejects(stageOfficialTournaments(db,pilot,{clubId:club,apply:true}),/Explicit review/);
    assert.deepEqual(await stageOfficialTournaments(db,pilot,{clubId:club}),{applied:false,...expected});
    assert.equal((await read()).officialMatches,0);
    const options={clubId:club,apply:true,reviewedProfileUrl:pilot.profileUrl};
    assert.deepEqual(await stageOfficialTournaments(db,pilot,options),{applied:true,...expected});
    assert.deepEqual(await stageOfficialTournaments(db,pilot,options),{applied:true,...expected});
    const record=await read();
    assert.deepEqual([record.titles,record.tournamentCount,record.officialMatches,record.archive.matches,record.archive.linked],[3,5,21,0,0]);
    assert.equal(record.playerMatchCoverage,0);
    assert.deepEqual(record.officialPlayers,[]);
    assert.ok(record.tournaments.every(entry=>entry.matches.every(match=>!match.linked)));
    assert.deepEqual(record.tournaments.filter(entry=>entry.placement===2).map(entry=>entry.name),['Relámpago 1 (12/11)']);
    const repeat=record.tournaments.find(entry=>entry.day==='2026-10-16').matches.filter(match=>match.opponent==='Rex Taurus FC');
    assert.equal(new Set(repeat.map(match=>match.sourceUrl)).size,2);
  } finally { await db.close(); }
});

test('operator SQL rolls back by default and can apply only to the unique confirmed Wabi Sabi link', async () => {
  const { execFileSync } = await import('node:child_process');
  const { fileURLToPath } = await import('node:url');
  const file=fileURLToPath(new URL('../../scripts/render-wabi-sabi-pilot.mjs',import.meta.url));
  const render=(args=[])=>execFileSync(process.execPath,[file,...args],{encoding:'utf8'});
  const dry=render(), apply=render(['--apply-confirmed-wabi-sabi-16306']);
  assert.match(dry,/rollback;\s*$/);
  assert.match(apply,/commit;\s*$/);
  const db=await createTestDatabase();
  const counts=async()=> (await db.query(`select
    (select count(*)::int from private.club_tournament_entries) as tournaments,
    (select count(*)::int from private.club_tournament_results) as matches,
    (select count(*)::int from private.club_tournament_results where ea_archive_id is not null) as linked,
    (select count(*)::int from private.club_vpg_honours) as vpg`)).rows[0];
  const clubWithId=async (name,id)=>(await db.query(
    "insert into public.clubs(name,created_by,trial_ends_at) values($1,$2,now()+interval '7 days') returning id",[name,id])).rows[0].id;
  const attach=(id,ea)=>db.query(`insert into public.club_ea_links(club_id,ea_club_id,platform,ea_name) values($1,$2,'common-gen5','Test EA')`,[id,ea]);
  const user='aa290000-0000-4000-8000-000000000078';
  const rival='aa290000-0000-4000-8000-000000000079';
  try {
    await db.query('insert into auth.users(id,raw_user_meta_data) values($1,$2),($3,$4)',[user,{username:'PilotSql'},rival,{username:'PilotRival'}]);
    const target=await clubWithId('Wabi Sabi',user), other=await clubWithId('Other club',rival);
    await attach(target,'16306');
    await attach(other,'16306');
    await assert.rejects(db.exec(apply),/Expected exactly the confirmed Wabi Sabi EA link/);
    await db.exec('rollback');
    assert.deepEqual(await counts(),{tournaments:0,matches:0,linked:0,vpg:0});
    await db.query("update public.club_ea_links set ea_club_id='999' where club_id=$1",[other]);
    await db.exec(dry);
    assert.deepEqual(await counts(),{tournaments:0,matches:0,linked:0,vpg:0});
    await db.exec(apply);
    await db.exec(apply);
    assert.deepEqual(await counts(),{tournaments:5,matches:21,linked:0,vpg:1});
    assert.equal((await db.query('select count(*)::int as n from private.club_tournament_entries where club_id=$1',[other])).rows[0].n,0);
    await db.query("insert into public.club_members(club_id,user_id,role) values($1,$2,'admin')",[target,user]);
  await db.query("insert into public.club_feature_entitlements(club_id,lineup_premium_until) select id, now()+interval '30 days' from unnest($1::uuid[]) as id",[[target]]);
    const record=await asUser(db,user,async tx=>(await tx.query('select public.read_club_tournament_record($1) as record',[target])).rows[0].record);
    assert.equal(record.titles,4);
    assert.deepEqual(record.vpgHonours,[{id:'36786:quinta-division-d:11',name:'Quinta División D',slug:'quinta-division-d',season:11,played:30,points:66}]);
    assert.equal(record.officialMatches,21);
    assert.equal(record.playerMatchCoverage,0);
  } finally { await db.close(); }
});
