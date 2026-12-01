import assert from 'node:assert/strict';
import { test } from 'node:test';
import { asUser, createTestDatabase } from '../../scripts/database-test-utils.mjs';

const player = (seconds, passes, shots=0, tackles=0) => ({
  secondsPlayed: String(seconds), passattempts: String(passes), passesmade: String(passes),
  shots: String(shots), tackleattempts: String(tackles), goals: '0',
  position: 'defender', playername: 'Fixture',
});
const lineup = (seconds, list) => Object.fromEntries(list.map(([passes,shots,tackles],i)=>[String(i+1),player(seconds,passes,shots,tackles)]));
const match = (seconds, ownWin, dnf = false) => {
  const losing = lineup(seconds, [[0],[0],[0],[0],[seconds < 120 ? 0 : 14]]);
  const winning = lineup(seconds, seconds < 120 ? [[1],[0],[0],[0],[0]] : [[18,1,7],[32,1,4],[12],[0],[12]]);
  const scores = [{ score:'3', winnerByDnf: dnf ? '1' : '0' }, { score:'0', winnerByDnf:'0' }];
  const a = ownWin ? '111' : '999', b = ownWin ? '999' : '111';
  return { clubs: {[a]:scores[0],[b]:scores[1]}, players: {[a]:winning,[b]:losing} };
};

test('EA exclusion separates abandoned games from completed, incomplete and low-participation 3–0s', async () => {
  const db = await createTestDatabase();
  try {
    const classify = async p => (await db.query("select private.ea_abandonment_reason($1,'111') as reason",[p])).rows[0].reason;
    const flagged = match(4305,true,true);
    flagged.clubs['111'].score = '5';
    assert.equal(await classify(flagged), 'ea_dnf');
    assert.equal(await classify(match(14,false)), 'administrative_3_0');
    assert.equal(await classify(match(3764,true)), 'administrative_3_0');
    assert.equal(await classify(match(5526,true)), null, 'a completed 3–0 is not an abandonment even with one player passing');
    const interruptedButPlayed = match(3764,true);
    interruptedButPlayed.players['999']['2'].passattempts='4';
    assert.equal(await classify(interruptedButPlayed),null);
    const sparse = match(300,true);
    delete sparse.players['999']['2'].passattempts;
    assert.equal(await classify(sparse),null,'missing is not zero');
    const otherScore = match(14,false);
    otherScore.clubs['999'].score='2';
    assert.equal(await classify(otherScore),null);
    const badShape = match(14,true);
    badShape.clubs['555']={score:'0'};
    assert.equal(await classify(badShape),null);
  } finally { await db.close(); }
});

test('EA ingestion ignores new abandoned games, backfill excludes old ones, and corrected EA records reappear', async () => {
  const db = await createTestDatabase();
  const user='57200000-0000-4000-8000-000000000001';
  try {
    await db.query("insert into auth.users(id,raw_user_meta_data)values($1,'{\"username\":\"EAArchiveFixture\"}')",[user]);
    const club=(await db.query("insert into public.clubs(name,created_by,trial_ends_at)values('EA archive fixture',$1,now()+interval '1 day')returning id",[user])).rows[0].id;
    await db.query("insert into public.club_members(club_id,user_id,role)values($1,$2,'admin')",[club,user]);
    await db.query("insert into public.club_feature_entitlements(club_id,lineup_premium_until)values($1,now()+interval '1 day')",[club]);
    await asUser(db,user,tx=>tx.query("select public.link_club_ea($1,'111','Fixture','common-gen5')",[club]));
    const period=(await db.query("update private.ea_history_periods set began_at=now()-interval '1 day' where club_id=$1 returning id",[club])).rows[0].id;
    const recordedAt=Math.floor(Date.now()/1000)-300;
    const archive=async (id, payload) => (await db.query(`insert into private.ea_history_matches(club_id,period_id,ea_club_id,platform,match_id,match_type,played_at,payload)
      values($1,$2,'111','common-gen5',$3,'friendlyMatch',to_timestamp($4::double precision),$5) returning id`,[club,period,id,recordedAt,payload])).rows[0].id;
    const excluded=await archive('1001',match(14,true));
    const valid=match(5500,true);
    valid.players['111']['1'].goals='3';
    await archive('1002',valid);
    // Exercise the same backfill statement on a pre-existing record.
    await db.query(`update private.ea_history_matches set exclusion_reason=private.ea_abandonment_reason(payload,ea_club_id)
      where private.ea_abandonment_reason(payload,ea_club_id) is not null`);
    const service=fn=>db.transaction(async tx=>{ await tx.exec('set local role service_role'); return fn(tx); });
    const batch = async entries => {
      await db.query("update private.ea_history_periods set next_sync_at=now() where id=$1",[period]);
      const {rows:[job]}=await service(tx=>tx.query('select * from public.claim_ea_history_sync(1)'));
      return (await service(tx=>tx.query('select public.record_ea_history_sync($1,$2,$3,$4,$5,300) as saved',[job.period_id,job.lease_id,
        entries.map(([matchId,payload])=>({kind:'friendlyMatch',data:{...payload,matchId,timestamp:recordedAt}})),{},[]]))).rows[0].saved;
    };
    const read=async fn=>(await asUser(db,user,tx=>tx.query(`select ${fn}($1) as value`,[club]))).rows[0].value;
    assert.equal(await batch([['1003',match(14,false)]]),0);
    assert.deepEqual((await db.query('select match_id,exclusion_reason from private.ea_history_matches order by match_id')).rows,[
      {match_id:'1001',exclusion_reason:'administrative_3_0'},{match_id:'1002',exclusion_reason:null},
    ]);
    const tournament=(await db.query(`insert into private.club_tournament_entries(club_id,ea_club_id,platform,edition,organizer,tournament,played_on,source_url)
       values($1,'111','common-gen5',27,'Fixture','Cup','2026-11-30','https://transferplay.app/en/organizations/fixture/leagues/season/cup') returning id`,[club])).rows[0].id;
    await db.query(`insert into private.club_tournament_results(club_id,entry_id,ea_club_id,platform,match_key,sequence,opponent,goals_for,goals_against,source_url,ea_archive_id)
       values($1,$2,'111','common-gen5','official-123',1,'Rival',0,1,'https://transferplay.app/en/matches/190d711c-5322-4231-bd59-186a86a3e76e',$3)`,[club,tournament,excluded]);
    const history=await read('public.read_ea_club_history');
    assert.equal(history.totalMatches,1);
    assert.deepEqual(history.matches.map(x=>x.id),['1002']);
    const records=await read('public.read_club_dashboard_records');
    assert.equal(records.leaders.goals.value,3);
    const official=await read('public.read_club_tournament_record');
    assert.deepEqual([official.officialMatches,official.archive.matches,official.playerMatchCoverage],[1,1,0]);
    assert.equal(official.tournaments[0].matches[0].linked,false);
    assert.equal(await batch([['1001',match(5500,true)],['1002',match(5000,false,true)]]),1);
    assert.deepEqual((await read('public.read_ea_club_history')).matches.map(x=>x.id),['1001']);
    await assert.rejects(asUser(db,user,tx=>tx.query('select * from private.ea_countable_matches')),{code:'42501'});
  } finally { await db.close(); }
});
