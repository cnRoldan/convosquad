import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

// Minimal contract fixture: isolate the added RPC's role/claim/match guards
// from all other unrelated migrations.
test('reviewed video reader requires a service role, live Wabi claim and matching revision/score/catalog',async()=>{
  const db=new PGlite();
  try {
    await db.exec(`create schema private;
create role anon; create role authenticated; create role service_role;
create table public.call_ups(id uuid,club_id uuid,status text);
create table private.chronicle_ai_jobs(token uuid,call_id uuid,state text,revision uuid);
create table private.ea_countable_matches(id uuid,club_id uuid,match_id text,played_at timestamptz,ea_club_id text,payload jsonb,match_type text);
create table private.ea_history_team_video_evidence(match_row_id uuid,stage text,metrics jsonb);
create table private.reviewed_match_video_stats(match_row_id uuid,stage text,catalog_version int,evidence jsonb);
create table private.matchset(call_id uuid,club_id uuid,revision uuid,ids uuid[]);
create function private.chronicle_ai_matchset(uuid,uuid) returns table(revision uuid,ids uuid[]) language sql as 'select revision, ids from private.matchset where club_id=$1 and call_id=$2';
create function private.has_club_premium(uuid) returns boolean language sql as 'select true';
create function private.ea_stat_number(text) returns numeric language sql as 'select case when $1 ~ ''^[0-9]+$'' then $1::numeric else null end';
insert into public.call_ups values('10000000-0000-0000-0000-000000000001','48cd1cb9-52e7-4486-aa75-15479d2c407f','closed');
insert into private.chronicle_ai_jobs values('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','claimed','30000000-0000-0000-0000-000000000001');
insert into private.matchset values('10000000-0000-0000-0000-000000000001','48cd1cb9-52e7-4486-aa75-15479d2c407f','30000000-0000-0000-0000-000000000001',array['40000000-0000-0000-0000-000000000001'::uuid]);
insert into private.ea_countable_matches values('40000000-0000-0000-0000-000000000001','48cd1cb9-52e7-4486-aa75-15479d2c407f','123','2026-12-20 23:17:31+00','111','{"clubs":{"111":{"score":"2"},"222":{"score":"0","details":{"name":"Fixture"}}}}','friendlyMatch');
insert into private.reviewed_match_video_stats values
('40000000-0000-0000-0000-000000000001','full_time',1,'{"score":[2,0]}'),
('40000000-0000-0000-0000-000000000001','full_time',1,'{"score":[3,0]}'),
('40000000-0000-0000-0000-000000000001','half_time',1,'{"score":[0,0]}'),
('40000000-0000-0000-0000-000000000001','half_time',1,'{"score":[0,1]}'),
('40000000-0000-0000-0000-000000000001','full_time',2,'{"score":[2,0]}');
insert into private.ea_history_team_video_evidence values('40000000-0000-0000-0000-000000000001','half_time','{"xg":{"team":1.5,"opponent":0}}');
`);
    await db.exec(await readFile(new URL('../migrations/20261224091533_chronicle_read_reviewed_video.sql',import.meta.url),'utf8'));
    const q="select public.read_chronicle_reviewed_video('20000000-0000-0000-0000-000000000001') as found";
    await db.exec('set role authenticated');
    await assert.rejects(db.query(q),/permission denied/);
    await db.exec('reset role; set role anon');
    await assert.rejects(db.query(q),/permission denied/);
    await db.exec('reset role; set role service_role');
    const r=await db.query(q);
    assert.deepEqual(r.rows[0].found.filter(x=>x.evidence.source_kind!=='team_ocr').map(x=>[x.stage,x.evidence.score]),[['full_time',[2,0]],['half_time',[0,0]]]);
    const ocr=r.rows[0].found.find(x=>x.evidence.source_kind==='team_ocr');
    assert.equal(ocr.stage,'half_time');assert.equal(ocr.evidence.score,null);assert.equal(ocr.evidence.team.xg.team,1.5);
    assert.ok(r.rows[0].found.every(x=>x.match_row_id==='40000000-0000-0000-0000-000000000001'));
    await db.exec("reset role; update private.chronicle_ai_jobs set state='draft'; set role service_role");
    assert.deepEqual((await db.query(q)).rows[0].found,[]);
    await db.exec("reset role; update private.chronicle_ai_jobs set state='claimed',revision=gen_random_uuid(); set role service_role");
    assert.deepEqual((await db.query(q)).rows[0].found,[]);
    await db.exec("reset role; update private.chronicle_ai_jobs set revision='30000000-0000-0000-0000-000000000001'; update public.call_ups set club_id='50000000-0000-0000-0000-000000000001'; update private.matchset set club_id='50000000-0000-0000-0000-000000000001'; update private.ea_countable_matches set club_id='50000000-0000-0000-0000-000000000001'; set role service_role");
    assert.deepEqual((await db.query(q)).rows[0].found,[]);
  } finally { await db.close(); }
});
