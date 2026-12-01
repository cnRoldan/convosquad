import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { asUser, createTestDatabase } from '../../scripts/database-test-utils.mjs';

test('verified relay schedule is member-scoped, idempotent and never counts as a result', async () => {
  const db = await createTestDatabase();
  const member = 'aa290000-0000-4000-8000-000000000085';
  const outsider = 'aa290000-0000-4000-8000-000000000086';
  const captain = 'aa290000-0000-4000-8000-000000000087';
  const seed = await readFile(new URL('../maintenance/wabi-sabi-daemon-nov29-schedule.sql', import.meta.url), 'utf8');
  try {
    await db.query("insert into auth.users(id,raw_user_meta_data) values($1,$2),($3,$4),($5,$6)", [member,{username:'RelayMember'},outsider,{username:'RelayOutsider'},captain,{username:'RelayCaptain'}]);
    const makeClub = async (name,user) => (await db.query("insert into public.clubs(name,created_by,trial_ends_at) values($1,$2,now()+interval '7 days') returning id", [name,user])).rows[0].id;
    const target = await makeClub('Wabi Sabi',captain);
    const other = await makeClub('Otro club',outsider);
  await db.query("insert into public.club_feature_entitlements(club_id,lineup_premium_until) select id, now()+interval '30 days' from unnest($1::uuid[]) as id",[[target,other]]);
    await db.query("insert into public.club_members(club_id,user_id,role) values($1,$2,'player'),($3,$4,'admin'),($1,$5,'admin')", [target,member,other,outsider,captain]);
    await db.query("insert into public.club_ea_links(club_id,ea_club_id,platform,ea_name) values($1,'16306','common-gen5','Wabi Sabi'),($2,'16306','common-gen5','Club sin verificar')", [target,other]);
    await db.query(`insert into private.club_tournament_entries(club_id,ea_club_id,platform,edition,organizer,tournament,played_on,source_url)
      values($1,'16306','common-gen5',27,'DAEMON','Old relay','2026-11-26','https://transferplay.app/en/organizations/daemon-legends-1/leagues/relampagos-daemon/relampago-1-2611')`, [target]);
    const read = (user,club) => asUser(db,user,async tx=>(await tx.query('select public.read_club_relay_schedules($1) as schedules',[club])).rows[0].schedules);
    await db.exec(seed); await db.exec(seed);
    const rows = await read(member,target);
    assert.equal(rows.length,1);
    assert.equal(rows[0].groupName,'B');
    assert.deepEqual(rows[0].fixtures.map(f=>[f.opponent,new Date(f.kickoffAt).toISOString()]),[
      ['Zenithf Fc','2026-11-29T21:20:00.000Z'],
      ['Sinsajo IMP','2026-11-29T21:40:00.000Z'],
      ['Birmingham CB','2026-11-29T22:00:00.000Z'],
    ]);
    assert.deepEqual(await read(outsider,other),[]);
    await assert.rejects(read(outsider,target),/Not authorized/);
    await assert.rejects(asUser(db,member,tx=>tx.query('select * from private.club_relay_fixtures')),/permission denied/);
    const history = await asUser(db,member,async tx=>(await tx.query('select public.read_club_tournament_record($1) as record',[target])).rows[0].record);
    assert.deepEqual([history.tournamentCount,history.officialMatches,history.titles,history.playerMatchCoverage],[1,0,0,0]);
    await db.query("update public.club_ea_links set ea_club_id='999' where club_id=$1",[target]);
    assert.deepEqual(await read(member,target),[]);
  } finally { await db.close(); }
});
