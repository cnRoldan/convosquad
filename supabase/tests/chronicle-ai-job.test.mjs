import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTestDatabase, asUser } from '../../scripts/database-test-utils.mjs';
import { appendChronicleProgress, requestChronicleDraft } from '../functions/_shared/chronicle-ai.ts';
import { workersAiChronicle } from '../functions/_shared/chronicle-workers-ai.ts';

// Opt-in: provide the absolute ESM entry for embedded-postgres installed outside the repo.
async function testDatabase() {
  if (!process.env.CHRONICLE_EMBEDDED_PG) return createTestDatabase();
  const { mkdtemp, readdir, readFile, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { pathToFileURL } = await import('node:url');
  const { default: Embedded } = await import(pathToFileURL(process.env.CHRONICLE_EMBEDDED_PG).href);
  const temp=await mkdtemp(join(tmpdir(),'chronicle-race-'));
  const server=new Embedded({databaseDir:join(temp,'data'),port:56571,user:'chronicle_fixture',password:'chronicle_fixture_only',
    persistent:true,postgresFlags:['-c','listen_addresses=127.0.0.1','-c','unix_socket_directories='],onLog:m=>{if(process.env.CHRONICLE_PG_VERBOSE) console.error(m);},onError:console.error});
  let pool, started=false;
  async function close() {
    try { if (pool) await pool.end(); }
    finally { try { if (started) await server.stop(); } finally { await rm(temp,{recursive:true,force:true}); } }
  }
  try {
    await server.initialise(); await server.start(); started=true;
    const { createRequire } = await import('node:module');
    const pg=createRequire(process.env.CHRONICLE_EMBEDDED_PG)('pg');
    pool=new pg.Pool({host:'127.0.0.1',port:56571,user:'chronicle_fixture',password:'chronicle_fixture_only',database:'postgres'});
    const fixture=new URL('./auth-fixture.sql',import.meta.url);
    await pool.query(await readFile(fixture,'utf8'));
    const migrations=new URL('../migrations/',import.meta.url);
    for(const file of (await readdir(migrations)).filter(x=>x.endsWith('.sql')).sort()) {
      await pool.query(await readFile(new URL(file,migrations),'utf8'));
    }
    const query=(...args)=>pool.query(...args);
    return { native:true, query, exec:query, close, transaction:async action=>{
      const c=await pool.connect();
      try {
        await c.query('begin');
        const result=await action({query:(...args)=>c.query(...args),exec:(...args)=>c.query(...args)});
        await c.query('commit');
        return result;
      } catch(e) { await c.query('rollback'); throw e; }
      finally { c.release(); }
    }};
  } catch(e) { await close(); throw e ?? new Error('Embedded PostgreSQL failed to start'); }
}

test('from an eligible canonical EA match to a draft only captains can read, with no second claim', async () => {
  const db = await testDatabase();
  const cap = 'bb000000-0000-4000-8000-000000000001', member = 'bb000000-0000-4000-8000-000000000002', otherCap = 'bb000000-0000-4000-8000-000000000004';
  const one = async (q, args=[]) => (await db.query(q,args)).rows[0];
  const claim = async () => (await one('select public.claim_chronicle_ai() as job')).job;
  try {
    await db.query("insert into auth.users(id,raw_user_meta_data) values($1,'{\"username\":\"AICaptain\"}'),($2,'{\"username\":\"AIMember\"}')",[cap,member]);
    await db.query("insert into auth.users(id,raw_user_meta_data) values($1,$2)",[otherCap,{username:'AISecondCaptain'}]);
    const club=(await one("insert into public.clubs(name,created_by,trial_ends_at) values('AI fixture',$1,now()+interval '1 day') returning id",[cap])).id;
    const call=(await one(`insert into public.call_ups(club_id,starts_at,ends_at,local_date,timezone,status,created_by)
     values($1,now()-interval '4 hours',now()-interval '1 hour',((now()-interval '4 hours') at time zone 'UTC')::date,'UTC','closed',$2) returning id`,[club,cap])).id;
    const period=(await one(`insert into private.ea_history_periods(club_id,ea_club_id,ea_name,platform,began_at)
      values($1,'111','Fixture','common-gen5',now()-interval '10 days') returning id`,[club])).id;
    const add=async (label, interval)=>one(`insert into private.ea_history_matches(club_id,period_id,ea_club_id,platform,match_id,match_type,played_at,payload)
      values($1,$2,'111','common-gen5',$3,'leagueMatch',now()-$4::interval,$5) returning id`,[club,period,label,interval,{
        clubs:{111:{score:'2'},999:{score:'1'}},players:{111:{7:{playername:'Capitán ficticio',pos:'midfielder',secondsPlayed:'1200',goals:'1',passesmade:'8',passattempts:'10'}}},
      }]);
    const historical=[];
    for (let i=1;i<=7;i++) {
      const t=`${i+1} days`;
      const earlier=await one(`insert into public.call_ups(club_id,starts_at,ends_at,local_date,timezone,status,created_by)
       values($1,now()-$3::interval-interval '1 hour',now()-$3::interval+interval '1 hour',(now()-$3::interval-interval '1 hour')::date,'UTC','closed',$2)
       returning id`,[club,cap,t]);
      const old=await add(`hist-${i}`,t);
      if (![1,3,6,7].includes(i)) {
        await db.query("update private.ea_history_matches set payload=jsonb_set(payload,'{players,111,7,pos}',to_jsonb('defender'::text)) where id=$1",[old.id]);
      }
      await db.query("update private.ea_history_matches set payload=jsonb_set(payload,'{players,111,8}',$2::jsonb) where id=$1",[old.id,{
        playername:'Referencia anterior',pos:'midfielder',secondsPlayed:'1200',passesmade:'9',passattempts:'12',tacklesmade:'1',tackleattempts:'3',
      }]);
      historical.push({ call:earlier.id, match:old.id });
    }
    const match=(await add('current','3 hours')).id;
    await db.query("insert into public.club_members(club_id,user_id,role) values($1,$2,'admin'),($1,$3,'player')",[club,cap,member]);
    await db.query("insert into public.club_members(club_id,user_id,role) values($1,$2,'admin')",[club,otherCap]);
    const published=async (user, clubId=club, role='authenticated')=>asUser(db,user,async tx=>(await tx.query(
      'select public.read_latest_published_club_chronicle($1) as report',[clubId])).rows[0].report,role);
    const publish=async (user,key)=>asUser(db,user,async tx=>(await tx.query(
      'select public.publish_club_chronicle($1,$2,$3) as result',[club,call,key])).rows[0].result);
    await assert.rejects(asUser(db,cap,tx=>tx.query('select public.claim_chronicle_ai()')),{code:'42501'});
    const latest=async (user, clubId=club, role='authenticated')=>asUser(db,user,async tx=>(await tx.query(
      'select public.read_latest_club_chronicle($1) as report',[clubId])).rows[0].report,role);
    await assert.rejects(latest(cap),{code:'42501'});
    assert.equal(await claim(),null,'non-Premium');
    await db.query("insert into public.club_feature_entitlements(club_id,lineup_premium_until) values($1,now()+interval '1 month')",[club]);
    assert.equal(await claim(),null,'before five hours from the start');
    assert.equal(await latest(cap),null,'no Home report before generation');
    await db.query("update public.call_ups set starts_at=now()-interval '5 hours 1 minute', ends_at=now()-interval '2 hours 1 minute' where id=$1",[call]);
    const prestart=(await add('prestart','5 hours 25 minutes')).id;
    const matchset=()=>one('select ids from private.chronicle_ai_matchset($1,$2)',[club,call]);
    assert.deepEqual((await matchset()).ids,[match],'a pre-start EA match neither enters nor blocks generation');
    // Match timestamps are stored to the second; the boundary itself is inclusive.
    await db.query('update private.ea_history_matches set played_at=(select starts_at from public.call_ups where id=$1) where id=$2',[call,prestart]);
    assert.deepEqual(new Set((await matchset()).ids),new Set([match,prestart]),'a match at the start is included');
    await db.query('update private.ea_history_matches set played_at=(select starts_at from public.call_ups where id=$1)-interval \'1 second\' where id=$2',[call,prestart]);
    const late=await add('late-inside-window','21 minutes');
    const beyond=await add('beyond-window','30 seconds');
    assert.deepEqual(new Set((await matchset()).ids),new Set([match,late.id]),'includes a match after the first hour but not one past the two-hour boundary');
    await db.query("update private.ea_history_matches set played_at=(select ends_at from public.call_ups where id=$1)+interval '2 hours' where id=$2",[call,beyond.id]);
    assert.deepEqual(new Set((await matchset()).ids),new Set([match,late.id,beyond.id]),'two hours after closing is inclusive');
    await db.query('delete from private.ea_history_matches where id=any($1::uuid[])',[[late.id,beyond.id]]);
    assert.equal(await claim(),null,'an otherwise eligible club is disabled until explicitly enabled');
    await db.query("insert into private.club_chronicle_rollout(club_id,enabled_from) values($1,now())",[club]);
    assert.equal(await claim(),null,'a call-up before the rollout cutoff is not silently backfilled');
    await db.query("update private.club_chronicle_rollout set enabled_from=now()-interval '10 days' where club_id=$1",[club]);
    let job=await claim();
    assert.equal(job.session.callId,call);
    assert.equal(job.session.current[0].matchId,match);
    assert.deepEqual(new Set(job.session.previous.filter(row=>row.playerKey==='7').map(row=>row.matchId)),
      new Set([0,2,5,6].map(i=>historical[i].match)), 'rank only comparable sessions, even when sparse among the newest matches');
    assert.equal(job.session.previous.filter(r=>r.playerKey==='8').length,5);
    assert.ok(job.session.previous.filter(r=>r.playerKey==='8').every(r=>r.tacklesAttempted===3));
    assert.equal((await one('select evidence_version from private.chronicle_ai_jobs where token=$1',[job.token])).evidence_version,2);
    const readProgress = token => one('select public.read_chronicle_team_progress($1) as progress',[token]);
    const progress = (await readProgress(job.token)).progress;
    assert.equal(progress.scope,'leagueMatch');
    assert.deepEqual(progress.current,{date:null,games:1,wins:1,draws:0,losses:0,gf:2,ga:1});
    assert.equal(progress.previous.games,1);
    assert.equal(progress.previous.gf,2);
    assert.equal((await readProgress('00000000-0000-0000-0000-000000000000')).progress,null);
    for (const role of ['anon','authenticated']) {
      await assert.rejects(asUser(db,cap,tx=>tx.query('select public.read_chronicle_team_progress($1)',[job.token]),role),{code:'42501'});
    }
    assert.equal(await claim(),null,'already claimed');
    const exhausted=await one("select public.finish_chronicle_ai($1,'quota') as done",[job.token]);
    assert.equal(exhausted.done,true);
    assert.equal(await claim(),null,'do not run again after daily quota is exhausted');
    await db.query("update private.chronicle_ai_jobs set claimed_at=now()-interval '1 day' where token=$1",[job.token]);
    const oldToken=job.token;
    job=await claim();
    assert.notEqual(job.token,oldToken,'retry only on the following UTC day');
    let called=0;
    const writer=workersAiChronicle({mode:'workers-free',accountId:'0123456789abcdef0123456789abcdef',token:'fake'},async (_, req)=>{
      called++;
      assert.equal(req.body.includes('Capitán ficticio'),false);
      return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify({
        headline:'P1 aprovechó sus minutos',
        observations:[{scope:'leagueMatch',text:'P1 tuvo 20 minutos para influir.',evidenceIds:['E1'],goalEvidenceId:'E1'}],
      })}}]});
    });
    const output=await requestChronicleDraft(job.session,Date.now(),writer);
    assert.equal(output.state,'draft');
    assert.equal(called,1);
    assert.match(output.draft.headline,/Capitán ficticio/);
    assert.match(output.draft.observations[0].text,/^Liga EA: .*1 gol registrado/);
    const finish=async (state,draft)=> (await one('select public.finish_chronicle_ai($1,$2,$3) as done',[job.token,state,draft])).done;
    const correct=async (id,to)=>db.query("update private.ea_history_matches set payload=jsonb_set(payload,'{players,111,7,passesmade}',to_jsonb($2::text)) where id=$1",[id,to]);
    await correct(match,'7');
    assert.equal(await finish('draft',output.draft),false,'a correction during inference rejects the stale draft');
    assert.equal(await claim(),null,'a provider correction is not a second paid attempt');
    await correct(match,'8');
    const draftWithProgress = appendChronicleProgress(output.draft,job.session,progress);
    assert.match(draftWithProgress.observations.at(-1).text,/Conclusión.*Balance de resultados igual/);
    assert.equal(await finish('draft',draftWithProgress),true);
    assert.equal((await readProgress(job.token)).progress,null,'completed token cannot read team data');

    assert.equal(await finish('draft',output.draft),false);
    const read=async user=>asUser(db,user,async tx=>(await tx.query('select public.read_call_up_ea_review($1,$2) as review',[club,call])).rows[0].review);
    let displayed=(await read(cap)).aiDraft;
    const preview=await latest(cap);
    assert.deepEqual(Object.keys(preview).sort(),['callId','excerpt','headline','startsAt','timezone']);
    assert.equal(preview.callId,call);
    assert.equal(await published(member),null,'member cannot view the unpublished report');
    await assert.rejects(publish(member,displayed.evidenceKey),{code:'42501'});
    await assert.rejects(published(null,club,'anon'),{code:'42501'});
    await assert.rejects(published(cap,'bb000000-0000-4000-8000-000000000003'),{code:'42501'});
    await assert.rejects(asUser(db,member,tx=>tx.query('select body from private.club_chronicle_publications')),{code:'42501'});
    assert.equal(await publish(cap,'outdated'), 'source_changed');
    assert.equal(await published(member),null);
    assert.equal(preview.headline,displayed.headline);
    assert.equal(preview.excerpt,displayed.observations[0].text);
    await assert.rejects(latest(member),{code:'42501'});
    await assert.rejects(latest(null,club,'anon'),{code:'42501'});
    await assert.rejects(latest(cap,'bb000000-0000-4000-8000-000000000003'),{code:'42501'});
    assert.match(displayed.evidenceKey,/^[a-f0-9]{32}$/);
    assert.deepEqual(displayed,{ ...draftWithProgress,evidenceKey:displayed.evidenceKey });
    const v1Hash=(await one(`select e.evidence_hash from public.call_ups c
      cross join lateral private.chronicle_ai_matchset(c.club_id,c.id) m
      cross join lateral private.chronicle_ai_evidence(c.club_id,c.id,c.starts_at,m.ids) e where c.id=$1`,[call])).evidence_hash;
    await db.query('update private.chronicle_ai_jobs set evidence_version=1,evidence_hash=$2 where token=$1',[job.token,v1Hash]);
    assert.deepEqual((await read(cap)).aiDraft,{...draftWithProgress,evidenceKey:v1Hash},'already saved v1 drafts still read');
    await db.query('update private.chronicle_ai_jobs set evidence_version=2,evidence_hash=$2 where token=$1',[job.token,displayed.evidenceKey]);
    await db.exec("set timezone='Pacific/Honolulu'");
    assert.deepEqual((await read(cap)).aiDraft,displayed,'connection timezone does not change the evidence fingerprint');
    await db.exec("set timezone='UTC'");
    await correct(historical[0].match,'6');
    assert.equal((await read(cap)).aiDraft,null,'changed historical evidence invalidates the displayed draft');
    assert.equal(await latest(cap),null,'Home also hides an invalidated report');
    assert.equal(await claim(),null,'a revised baseline does not constantly trigger new inference');
    await correct(historical[0].match,'8');
    assert.deepEqual((await read(cap)).aiDraft,displayed);
    await assert.rejects(read(member),{code:'42501'});
    const confirmed=await asUser(db,cap,tx=>tx.query('select public.save_call_up_ea_review($1,$2,$3) as review',[club,call,[match]]));
    assert.deepEqual(confirmed.rows[0].review.aiDraft,displayed,'same set reviewed by the captain keeps the existing draft');
    assert.equal(await claim(),null,'do not regenerate to reconfirm identical evidence');
    const saveReview = (ids, revision) => asUser(db,cap,async tx => (await tx.query(
      'select public.save_call_up_ea_review($1,$2,$3,$4) as review',[club,call,ids,revision])).rows[0].review);
    const oldKey=displayed.evidenceKey;
    const cleared=await saveReview([],confirmed.rows[0].review.revision);
    assert.equal(cleared.aiDraft,null);
    assert.equal((await one('select draft from private.chronicle_ai_jobs where token=$1',[job.token])).draft,null);
    assert.equal(await publish(otherCap,oldKey),'source_changed');
    assert.equal(await claim(),null,'an empty review does not generate a draft');
    const restored=await saveReview([match],cleared.revision);
    assert.equal(restored.aiDraft,null,'restoring an earlier selection cannot revive the superseded draft');
    await db.query("update private.club_chronicle_rollout set manual_only=false where club_id=$1",[club]);
    await asUser(db,cap,tx=>tx.query(
      'select public.save_club_chronicle_preferences($1,$2,$3,$4)',[club,'automatic','',0]));
    const replacement=await claim();
    assert.equal(replacement.session.callId,call);
    assert.notEqual(replacement.token,job.token);
    assert.equal((await one("select public.finish_chronicle_ai($1,'draft',$2) as done",[replacement.token,output.draft])).done,true);
    assert.equal(await published(member),null,'a replacement remains a draft even if automatic publication is enabled');
    await db.query('delete from private.club_chronicle_preferences where club_id=$1',[club]);
    await db.query("update private.club_chronicle_rollout set manual_only=true where club_id=$1",[club]);
    displayed=(await read(cap)).aiDraft;
    assert.notEqual(displayed.evidenceKey,oldKey);
    assert.equal(await publish(otherCap,oldKey),'source_changed','an old confirmation cannot publish the new draft');
    let outcomes;
    if (db.native) {
      // Hold the first INSERT uncommitted. The other backend must reach PostgreSQL's
      // transaction lock, not merely run after the first request has finished.
      const gate=Promise.withResolvers(), inserted=Promise.withResolvers(), pid=Promise.withResolvers();
      const publishSql='select public.publish_club_chronicle($1,$2,$3) as result';
      const params=[club,call,displayed.evidenceKey];
      const first=asUser(db,cap,async tx=>{
        const result=(await tx.query(publishSql,params)).rows[0].result;
        inserted.resolve();
        await gate.promise;
        return result;
      }).catch(e=>{ inserted.reject(e); throw e; });
      const second=asUser(db,otherCap,async tx=>{
        pid.resolve((await tx.query('select pg_backend_pid() as pid')).rows[0].pid);
        await inserted.promise;
        return (await tx.query(publishSql,params)).rows[0].result;
      }).catch(e=>{ pid.reject(e); throw e; });
      const edit = inserted.promise.then(() => saveReview([],restored.revision));
      const editRejected = assert.rejects(edit,{code:'P0065'});
      // Start the competing transaction only once the first has inserted.
      // Delay its actual RPC until that barrier, while retaining a separate connection.
      try {
        await inserted.promise;
        const secondPid=await pid.promise;
        let blocked=false;
        for(let i=0;i<100&&!blocked;i++) {
          blocked=(await one("select wait_event_type='Lock' as blocked from pg_stat_activity where pid=$1",[secondPid]))?.blocked;
          if(!blocked) await new Promise(resolve=>setTimeout(resolve,20));
        }
        assert.equal(blocked,true,'second request overlaps the first uncommitted insert');
        assert.equal(await published(member),null,'publication is not visible until commit');
      } finally { gate.resolve(); outcomes=await Promise.allSettled([first,second]); }
      await editRejected;
      outcomes=outcomes.map(row=>{ if(row.status==='rejected') throw row.reason; return row.value; });
    } else {
      outcomes=await Promise.all([publish(cap,displayed.evidenceKey),publish(otherCap,displayed.evidenceKey)]);
    }
    assert.deepEqual(outcomes.sort(),['already_published','published'],'two captain submissions can create only one publication');
    const publicText=[displayed.headline,...displayed.observations.map(row=>row.text)].join('\n\n');
    const visible=await published(member);
    assert.equal(visible.body,publicText,'only the exact stored AI text can be published');
    assert.equal(visible.callId,call);
    const row=await one('select body,published_by,published_at from private.club_chronicle_publications where call_id=$1',[call]);
    if(db.native) assert.equal(row.published_by,cap,'the second request cannot replace the first captain');
    else assert.ok([cap,otherCap].includes(row.published_by));
    assert.equal(await publish(otherCap,displayed.evidenceKey),'already_published');
    assert.deepEqual(await one('select body,published_by,published_at from private.club_chronicle_publications where call_id=$1',[call]),row);
    assert.equal(await latest(cap),null,'published report is no longer listed as private');
    assert.equal((await read(cap)).chroniclePublished,true);
    await db.query('update public.club_members set is_active=false where club_id=$1 and user_id=$2',[club,member]);
    await assert.rejects(published(member),{code:'42501'});
    await db.query('update public.club_members set is_active=true where club_id=$1 and user_id=$2',[club,member]);
    await assert.rejects(saveReview([],restored.revision),{code:'P0065'});
    assert.equal((await read(cap)).revision,restored.revision);
    assert.deepEqual((await read(cap)).aiDraft,displayed,'publication locks the saved selection');
    assert.equal((await published(member)).body,publicText);
    assert.equal(await claim(),null);
    const preferences=(user)=>asUser(db,user,async tx=>(await tx.query(
      'select public.read_club_chronicle_preferences($1) as pref',[club])).rows[0].pref);
    const setPref=(user,mode,notes,version)=>asUser(db,user,async tx=>(await tx.query(
      'select public.save_club_chronicle_preferences($1,$2,$3,$4) as pref',[club,mode,notes,version])).rows[0].pref);
    assert.deepEqual(await preferences(cap),{publication:'manual',notes:'',version:0});
    await assert.rejects(preferences(member),{code:'42501'});
    await assert.rejects(setPref(member,'automatic','',0),{code:'42501'});
    await assert.rejects(setPref(cap,'manual','Escribe a test@example.com',0),{code:'22023'});
    const notes='Sé directo con el rendimiento defensivo, sin etiquetas personales.';
    const auto=await setPref(cap,'automatic',notes,0);
    assert.deepEqual(auto,{publication:'automatic',notes,version:1});
    await assert.rejects(setPref(otherCap,'manual','',0),{code:'P0062'});
    async function reviewOld(index) {
      await asUser(db,cap,tx=>tx.query('select public.save_call_up_ea_review($1,$2,$3)',
        [club,historical[index].call,[historical[index].match]]));
      return claim();
    }
    const pilot=await reviewOld(2);
    assert.equal(pilot.session.callId,historical[2].call);
    assert.equal((await one("select public.finish_chronicle_ai($1,'draft',$2) as done",[pilot.token,output.draft])).done,true);
    assert.equal(await one('select body from private.club_chronicle_publications where call_id=$1',[historical[2].call]),undefined,
      'a manual-only pilot cannot auto-publish even with matching automatic club preferences');
    assert.equal((await latest(cap)).callId,historical[2].call);
    await db.query("update private.club_chronicle_rollout set manual_only=false where club_id=$1",[club]);
    const automatic=await reviewOld(0);
    assert.equal(automatic.session.callId,historical[0].call,'fresh captain confirmation may trigger a bounded later generation');
    assert.equal(automatic.session.editorialNotes,notes);
    assert.equal((await one("select public.finish_chronicle_ai($1,'draft',$2) as done",[automatic.token,output.draft])).done,true);
    const automaticRow=await one('select body,published_by from private.club_chronicle_publications where call_id=$1',[historical[0].call]);
    assert.deepEqual(automaticRow,{body:[output.draft.headline,...output.draft.observations.map(o=>o.text)].join('\n\n'),published_by:null},'explicit auto opt-in publishes the exact stored text');
    const changedDuring=await reviewOld(1);
    assert.equal(changedDuring.session.callId,historical[1].call);
    await setPref(otherCap,'manual','',auto.version);
    assert.equal((await one("select public.finish_chronicle_ai($1,'draft',$2) as done",[changedDuring.token,output.draft])).done,true);
    assert.equal(await one('select body from private.club_chronicle_publications where call_id=$1',[historical[1].call]),undefined,
      'going manual during generation prevents an automatic release');
    assert.equal((await latest(cap)).callId,historical[1].call);
    await setPref(cap,'automatic',notes,2);
    assert.equal(await one('select body from private.club_chronicle_publications where call_id=$1',[historical[1].call]),undefined,
      'enabling automatic publication never backfills an already-generated private report');
    assert.equal(await reviewOld(6),null,'a fresh confirmation does not backfill matches over seven days old');
    await db.query(`with c as (
      insert into public.call_ups(club_id,starts_at,ends_at,local_date,timezone,status,created_by)
      select $1,now()-n*interval '1 day',now()-n*interval '1 day'+interval '1 hour',
        (now()-n*interval '1 day')::date,'UTC','closed',$2 from generate_series(15,36) n returning id
    ) insert into private.club_chronicle_publications(call_id,body) select id,'Crónica histórica ficticia' from c`,[club,cap]);
    const history=async (user,clubId=club)=>asUser(db,user,async tx=>(await tx.query(
      'select public.list_published_club_chronicles($1) as reports',[clubId])).rows[0].reports);
    const reports=await history(member);
    assert.equal(reports.length,20);
    assert.equal(reports[0].callId,call);
    assert.equal(reports[1].callId,historical[0].call);
    assert.equal(reports.some(r=>r.callId===historical[1].call),false,'private chronicle excluded');
    assert.ok(reports.every((r,i)=>i===0||Date.parse(r.startsAt)<Date.parse(reports[i-1].startsAt)));
    await assert.rejects(history(cap,'bb000000-0000-4000-8000-000000000003'),{code:'42501'});
    // A separate club keeps the cutoff independent of the earlier reports.
    const cutoffClub=(await one("insert into public.clubs(name,created_by,trial_ends_at) values('History cutoff',$1,now()+interval '1 day') returning id",[cap])).id;
    await db.query("insert into public.club_members(club_id,user_id,role) values($1,$2,'admin'),($1,$3,'player')",[cutoffClub,cap,member]);
    await db.query("insert into public.club_feature_entitlements(club_id,lineup_premium_until) values($1,now()+interval '1 month')",[cutoffClub]);
    const seedPublished=async (first,last,body)=>db.query(`with c as (
      insert into public.call_ups(club_id,starts_at,ends_at,local_date,timezone,status,created_by)
      select $1,now()-n*interval '1 day'-interval '20 minutes',now()-n*interval '1 day',
        (now()-n*interval '1 day'-interval '20 minutes')::date,'UTC','closed',$2
        from generate_series($3::int,$4::int) n returning id
    ) insert into private.club_chronicle_publications(call_id,body) select id,$5 from c returning call_id`,[cutoffClub,cap,first,last,body]);
    await seedPublished(1,19,'Crónica más reciente');
    const beforeLate=(await published(member,cutoffClub)).callId;
    // The production RPC's exact snapshot write was tested above. Seed its
    // output here so an older match can simulate a delayed publication.
    const lateCall=(await seedPublished(30,30,publicText)).rows[0].call_id;
    const atCutoff=await history(member,cutoffClub);
    assert.equal(atCutoff.length,20);
    assert.equal(atCutoff[19].callId,lateCall,'19 newer convocatorias leave the last visible slot');
    assert.equal(atCutoff[19].body,publicText);
    assert.equal((await published(member,cutoffClub)).callId,beforeLate);
    await seedPublished(20,20,'Crónica más reciente');
    const outside=await history(member,cutoffClub);
    assert.equal(outside.length,20);
    assert.ok(outside.every(row=>row.callId!==lateCall),'20 newer convocatorias hide the late publication');
    assert.equal((await published(member,cutoffClub)).callId,beforeLate);
    assert.equal((await one('select body from private.club_chronicle_publications where call_id=$1',[lateCall])).body,publicText,
      'the visibility limit does not delete or rewrite the publication');

  } finally { await db.close(); }
});
