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
