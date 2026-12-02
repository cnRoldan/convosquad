import assert from 'node:assert/strict';
import { test } from 'node:test';
import { asUser, createTestDatabase } from '../../scripts/database-test-utils.mjs';

const regulation = ({score=3, duration=5532, won=true, counts=[11,11]}={}) => {
  const keys=['111','999'];
  const clubScores=won ? [3,0] : [0,3];
  return {
    clubs: Object.fromEntries(keys.map((key,i)=>[key,{score:String(clubScores[i]),goals:String(clubScores[i]),
      goalsAgainst:String(clubScores[1-i]),winnerByDnf:'0',details:{name:'Fixture'}}])),
    players: Object.fromEntries(keys.map((key,i)=>[key,Object.fromEntries(Array.from({length:counts[i]},(_,n)=>[
      String(n+1),{ SCORE:String(score), secondsPlayed:String(duration), playername:`Fixture ${i}-${n}`,
        passattempts:n===0 ? '3' : '0', goals:n===0 ? (i===0 ? '2' : '1') : '0', assists:n===0 ? '1' : '0' },
    ]))])),
    aggregate: Object.fromEntries(keys.map((key,i)=>[key,{SCORE:String(counts[i]*score)}])),
  };
};

test('EA regulation draw requires consistent full-time evidence, never individual goal totals',async()=>{
  const db=await createTestDatabase();
  try {
    const score=async(p,type='friendlyMatch')=>(await db.query("select private.ea_regulation_draw_score($1,'111',$2) as score",[p,type])).rows[0].score;
    assert.equal(await score(regulation()),3);
    assert.equal(await score(regulation({score:2,duration:5561,won:false,counts:[7,9]}),'leagueMatch'),2);
    assert.equal(await score(regulation(),'playoffMatch'),null);
    assert.equal(await score(regulation({duration:5399})),null);
    assert.equal(await score(regulation({duration:6200})),null);
    assert.equal(await score(regulation({counts:[11,3]})),null);
    const cases=[
      p=>p.clubs['111'].winnerByDnf=true,
      p=>delete p.clubs['999'].winnerByDnf,
      p=>p.clubs['999'].goals='2',
      p=>p.clubs['999'].goalsAgainst='2',
      p=>p.clubs['222']={score:'3',winnerByDnf:'0'},
      p=>p.clubs['999'].score='3',
      p=>delete p.players['111']['4'].SCORE,
      p=>p.players['111']['4'].SCORE='2',
      p=>p.players['111']['4'].SCORE='4.5',
      p=>p.players['111']['4'].secondsPlayed='5533',
      p=>p.players['111']['1'].passattempts='0',
      p=>delete p.aggregate['111'].SCORE,
      p=>p.aggregate['111'].SCORE='32',
      p=>{ for(const player of Object.values(p.players['999'])) player.SCORE='0'; p.aggregate['999'].SCORE='0'; },
      p=>{ for(const player of Object.values(p.players['999'])) player.SCORE='2'; p.aggregate['999'].SCORE='22'; },
    ];
    for(const mutate of cases) {
      const fixture=regulation(); mutate(fixture);
      assert.equal(await score(fixture),null,String(mutate));
    }
  } finally { await db.close(); }
});

test('EA history and totals use an effective draw retroactively, without updating EA rows or attributing goals',async()=>{
  const db=await createTestDatabase();
  const user='57200000-0000-4000-8000-000000000033';
  try {
    await db.query("insert into auth.users(id,raw_user_meta_data)values($1,'{\"username\":\"RegulationFixture\"}')",[user]);
    const club=(await db.query("insert into public.clubs(name,created_by,trial_ends_at)values('Regulation fixture',$1,now()+interval '1 day')returning id",[user])).rows[0].id;
    await db.query("insert into public.club_members(club_id,user_id,role)values($1,$2,'admin')",[club,user]);
    await asUser(db,user,tx=>tx.query("select public.link_club_ea($1,'111','Fixture','common-gen5')",[club]));
    const period=(await db.query("update private.ea_history_periods set began_at=now()-interval '1 day' where club_id=$1 returning id",[club])).rows[0].id;
    const fixture=regulation();
    const recordedAt=Math.floor(Date.now()/1000)-300;
    const id=(await db.query(`insert into private.ea_history_matches(club_id,period_id,ea_club_id,platform,match_id,match_type,played_at,payload)
      values($1,$2,'111','common-gen5','3001','friendlyMatch',to_timestamp($3::double precision),$4) returning id`,[club,period,recordedAt,fixture])).rows[0].id;
    await db.query(`insert into private.ea_history_matches(club_id,period_id,ea_club_id,platform,match_id,match_type,played_at,payload,exclusion_reason)
      values($1,$2,'111','common-gen5','3002','friendlyMatch',to_timestamp($3::double precision),$4,'ea_dnf')`,[club,period,recordedAt,fixture]);
    const read=async fn=>(await asUser(db,user,tx=>tx.query(`select ${fn}($1) as value`,[club]))).rows[0].value;
    const history=await read('public.read_ea_club_history');
    assert.equal(history.totalMatches,1);
    const m=history.matches[0];
    assert.equal(m.id,'3001');
    assert.deepEqual([m.club.score,m.club.goals,m.club.goalsAgainst,m.opponents[0].score,m.opponents[0].goals,m.opponents[0].goalsAgainst],Array(6).fill('3'));
    assert.equal(m.opponents[0].details.name,'Fixture');
    assert.equal(history.players.reduce((sum,p)=>sum+p.goals,0),2);
    assert.equal(history.players.reduce((sum,p)=>sum+p.assists,0),1);
    assert.equal((await read('public.read_club_dashboard_records')).leaders.goals.value,2);
    const raw=(await db.query('select payload from private.ea_history_matches where id=$1',[id])).rows[0].payload;
    assert.deepEqual(raw,fixture);
    const projected=(await db.query('select payload from private.ea_countable_matches where id=$1',[id])).rows[0].payload;
    assert.deepEqual(projected.players,fixture.players);
    assert.deepEqual(projected.aggregate,fixture.aggregate);
    assert.deepEqual((await read('public.read_club_tournament_record')).archive,
      {matches:1,scored:1,wins:0,draws:1,losses:0,goalsFor:3,goalsAgainst:3,linked:0});
    const tournament=(await db.query(`insert into private.club_tournament_entries(club_id,ea_club_id,platform,edition,organizer,tournament,played_on,source_url)
       values($1,'111','common-gen5',27,'Fixture','Cup','2026-11-30','https://transferplay.app/en/organizations/fixture/leagues/season/cup') returning id`,[club])).rows[0].id;
    await db.query(`insert into private.club_tournament_results(club_id,entry_id,ea_club_id,platform,match_key,sequence,opponent,goals_for,goals_against,source_url,ea_archive_id)
       values($1,$2,'111','common-gen5','official-123',1,'Rival',2,1,'https://transferplay.app/en/matches/190d711c-5322-4231-bd59-186a86a3e76e',$3)`,[club,tournament,id]);
    const official=await read('public.read_club_tournament_record');
    assert.equal(official.officialMatches,1);
    assert.equal(official.officialPlayers.find(p=>p.id==='1').goals,2);
    assert.deepEqual(official.archive,{matches:1,scored:1,wins:1,draws:0,losses:0,goalsFor:2,goalsAgainst:1,linked:1});
    await assert.rejects(asUser(db,user,tx=>tx.query('select * from private.ea_countable_matches')),{code:'42501'});
  } finally { await db.close(); }
});
