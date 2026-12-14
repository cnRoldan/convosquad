import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createTestDatabase } from '../../scripts/database-test-utils.mjs';
import { requestChronicleDraft } from '../functions/_shared/chronicle-ai.ts';

async function seed(db, { clubs, missing = 0, sameEnd = false, beforeCutoff = false }) {
  const author = 'bf000000-0000-4000-8000-000000000001';
  await db.query("insert into auth.users(id,raw_user_meta_data) values($1,'{\"username\":\"QueueFixture\"}')",[author]);
  const { rows } = await db.query(`
    with fixture as materialized (
      select n, gen_random_uuid() as club, gen_random_uuid() as period,
        gen_random_uuid() as call, gen_random_uuid() as match,
        now() - (case when $5::boolean then interval '119 minutes' else interval '121 minutes' end)
        - (case when $4::boolean then interval '0' else ($2::int-n)*interval '1 minute' end) as ends
      from generate_series(1,$2::int) as n
    ), clubs as (
      insert into public.clubs(id,name,created_by,trial_ends_at) select club,'Cola ficticia '||n,$1,now()+interval '1 day' from fixture returning id
    ), entitlements as (
      insert into public.club_feature_entitlements(club_id,lineup_premium_until)
      select club,now()+interval '1 day' from fixture join clubs on clubs.id=fixture.club
    ), rollout as (
      insert into private.club_chronicle_rollout(club_id,enabled_from)
      select club,now()-interval '1 day' from fixture join clubs on clubs.id=fixture.club
    ), calls as (
      insert into public.call_ups(id,club_id,starts_at,ends_at,local_date,timezone,status,created_by)
      select call,club,ends-interval '3 hours',ends,(ends-interval '3 hours')::date,'UTC','closed',$1
      from fixture join clubs on clubs.id=fixture.club
    ), periods as (
      insert into private.ea_history_periods(id,club_id,ea_club_id,ea_name,platform,began_at)
      select period,club,'111','Fixture','common-gen5',now()-interval '1 day'
      from fixture join clubs on clubs.id=fixture.club returning id
    ), matches as (
      insert into private.ea_history_matches(id,club_id,period_id,ea_club_id,platform,match_id,match_type,played_at,payload)
      select match,club,period,'111','common-gen5',(10000+n)::text,'leagueMatch',ends-interval '1 hour',
        jsonb_build_object('clubs','{"111":{"score":"2"},"999":{"score":"1"}}'::jsonb,
          'players',case when n>$3::int then '{"111":{"7":{"playername":"Ficticio","pos":"defender","secondsPlayed":"1200","passesmade":"8","passattempts":"10"}}}'::jsonb
            else '{}'::jsonb end)
      from fixture join periods on periods.id=fixture.period
    ) select * from fixture order by n`,[author,clubs,missing,sameEnd,beforeCutoff]);
  return rows;
}

const claim = async db => (await db.query('select public.claim_chronicle_ai() as job')).rows[0].job;
const claims = async db => Number((await db.query('select count(*) as n from private.chronicle_ai_jobs')).rows[0].n);

test('incomplete accepted match sets cannot starve the next eligible call or spend attempts', async () => {
  const db = await createTestDatabase();
  try {
    const rows = await seed(db,{clubs:11,missing:10});
    const {rows:[{n}]} = await db.query(`
      select count(*) as n from public.call_ups c
        cross join lateral private.chronicle_ai_matchset(c.club_id,c.id)
    `);
    assert.equal(Number(n),11,'all eleven canonical match sets are accepted');
    assert.equal((await claim(db))?.session.callId,rows[10].call,'the first tick skips ten incomplete sets');
    assert.equal(await claims(db),1,'the empty sets reserve no attempts');
    assert.equal(await claim(db),null,'nothing ready remains');
    await db.query(`
      update private.ea_history_matches set payload=jsonb_set(payload,'{players}',
        '{"111":{"7":{"playername":"Ficticio","pos":"defender","secondsPlayed":"1200","passesmade":"8","passattempts":"10"}}}'::jsonb)
      where id=$1`,[rows[0].match]);
    assert.equal((await claim(db))?.session.callId,rows[0].call,'late player rows become eligible without backfill or reset');
    assert.equal(await claims(db),2);
  } finally { await db.close(); }
});

test('25 simultaneous clubs reserve at most 25 attempts, never before the five-hour floor', async () => {
  const db = await createTestDatabase();
  try {
    const rows = await seed(db,{clubs:26,sameEnd:true,beforeCutoff:true});
    assert.equal(await claim(db),null);
    assert.equal(await claims(db),0);
    // Cross the threshold in a controlled fixture without sleeping two minutes.
    await db.exec("update public.call_ups set starts_at=starts_at-interval '2 minutes', ends_at=ends_at-interval '2 minutes'");
    const ids = new Set();
    let modelInvocations = 0;
    for (let i=0;i<25;i++) {
      const job = await claim(db);
      assert.ok(job);
      assert.equal(ids.has(job.session.callId),false);
      ids.add(job.session.callId);
      const result = await requestChronicleDraft(job.session,Date.now(),async () => {
        modelInvocations++;
        return {headline:'Circulación',observations:[{scope:'leagueMatch',text:'P1 intervino.',evidenceIds:['E1']}]};
      });
      assert.equal(result.state,'draft');
    }
    assert.equal(ids.size,25);
    assert.ok(rows.some(x=>!ids.has(x.call)));
    assert.equal(await claims(db),25);
    assert.equal(modelInvocations,25);
    assert.equal(await claim(db),null,'the 26th ready job cannot exceed the UTC cap');
  } finally { await db.close(); }
});

test('the offline 25-club estimate uses the actual optional cron cadence', async () => {
  const schedule = await readFile(new URL('../setup/chronicle-ai-cron.sql',import.meta.url),'utf8');
  const minutes = Number(schedule.match(/cron\.schedule\('[^']+','\*\/(\d+) \* \* \* \*'/)?.[1]);
  assert.ok(minutes > 0);
  const last = (25-1)*minutes;
  assert.equal(last,240,'current 10-minute staging cadence: last claim at +4h');
  assert.equal((25-1)*2,48,'candidate 2-minute cadence, not enabled: last claim at +48m');
  assert.equal(25-1,24,'candidate 1-minute cadence, not enabled: last claim at +24m');
});
