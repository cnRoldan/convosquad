import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { asUser, createTestDatabase } from '../../scripts/database-test-utils.mjs';

const member = 'aa290000-0000-4000-8000-000000000021';
const stranger = 'aa290000-0000-4000-8000-000000000022';
const daemon = 'https://transferplay.app/en/organizations/daemon-legends-1/leagues/relampagos-daemon/relampago-1-2611';
const match = 'https://transferplay.app/en/matches/190d711c-5322-4231-bd59-186a86a3e76e';
let db, club, other, official, archived, foreign;
const one = async (sql, args) => (await db.query(sql, args)).rows[0].id;
const read = (user, cid=club, ea=null, role='authenticated') => asUser(db, user, async tx =>
  (await tx.query('select public.read_club_tournament_record($1,$2) as record',[cid,ea])).rows[0].record, role);
const result = (cid, entry, id, number, rival, gf, ga, source, link) => db.query(
  `insert into private.club_tournament_results(club_id,entry_id,ea_club_id,platform,match_key,sequence,opponent,goals_for,goals_against,source_url,ea_archive_id)
   values($1,$2,'16306','common-gen5',$3,$4,$5,$6,$7,$8,$9)`,[cid,entry,id,number,rival,gf,ga,source,link]);

before(async () => {
  db=await createTestDatabase();
  await db.query('insert into auth.users(id,raw_user_meta_data) values($1,$2),($3,$4)',
    [member,{username:'TournamentUser'},stranger,{username:'TournamentStranger'}]);
  const createClub = (name,user) => one("insert into public.clubs(name,created_by,trial_ends_at) values($1,$2,now()+interval '7 days') returning id",[name,user]);
  club=await createClub('Wabi Sabi test',member);
  other=await createClub('Other club test',stranger);
  await db.query("insert into public.club_feature_entitlements(club_id,lineup_premium_until) select id, now()+interval '30 days' from unnest($1::uuid[]) as id",[[club,other]]);
  await db.query("insert into public.club_members(club_id,user_id,role) values ($1,$2,'admin'),($3,$4,'admin')",[club,member,other,stranger]);
  const archive = async (cid,mid,score) => {
    const period = (await db.query(`select id from private.ea_history_periods where club_id=$1`,[cid])).rows[0]?.id ??
      await one(`insert into private.ea_history_periods(club_id,ea_club_id,ea_name,platform,began_at) values($1,'16306','Test EA','common-gen5','2026-11-23') returning id`,[cid]);
    return one(`insert into private.ea_history_matches(club_id,period_id,ea_club_id,platform,match_type,match_id,played_at,payload)
      values($1,$2,'16306','common-gen5','friendlyMatch',$3,'2026-11-26T22:00Z',$4) returning id`,[cid,period,mid,
      {clubs:{16306:{score},42:{score:'1'}},players:{16306:{7:{playername:'Fixture player',goals:2,secondsPlayed:3000},8:{playername:'Placeholder',goals:0,secondsPlayed:0},9:{playername:'With passes',passattempts:'1'}},42:{7:{playername:'Opposing player',goals:8,secondsPlayed:3000}}}}]);
  };
  archived=await archive(club,'existing-ea-match','2');
  await archive(club,'unrelated-match','1');
  foreign=await archive(other,'foreign-ea-match','8');
  official=await one(`insert into private.club_tournament_entries(club_id,ea_club_id,platform,edition,organizer,tournament,played_on,placement,source_url)
    values($1,'16306','common-gen5',27,'DAEMON LEGENDS','Relámpago 1 (26/11)','2026-11-26',1,$2) returning id`,[club,daemon]);
  await db.query(`insert into private.club_tournament_entries(club_id,ea_club_id,platform,edition,organizer,tournament,played_on,placement,source_url)
    values($1,'16306','common-gen5',27,'Comunidad AST','Relámpago 7/10','2026-10-07',null,$2),
          ($1,'999','common-gen5',26,'Antigua','Otra edición','2026-09-15',1,$3)`,
    [club,'https://transferplay.app/en/organizations/comunidad-ast-relampago-y-liga/leagues/relampago-fc27/relampago-710',
      'https://transferplay.app/en/organizations/comunidad-ast-relampago-y-liga/leagues/relampago/relampago-antiguo']);
  await result(club,official,'game-1',1,'Le Cuajta Madle',0,1,null,null);
  await result(club,official,'game-2',2,'GOLLDAMM FC',1,0,null,null);
  await result(club,official,'game-3',3,'PIJADORES FC',3,1,match,archived);
});
after(async () => db?.close());

test('championships, official statistics and a confirmed EA match each count at their own level', async () => {
  const d=await read(member);
  assert.equal(d.eaClubId,'16306');
  assert.equal(d.titles,1);
  assert.equal(d.tournamentCount,2);
  assert.deepEqual([d.officialMatches,d.officialWins,d.officialDraws,d.officialLosses,d.officialGoalsFor,d.officialGoalsAgainst],[3,2,0,1,4,2]);
  assert.deepEqual(d.archive,{matches:2,scored:2,wins:1,draws:1,losses:0,goalsFor:4,goalsAgainst:2,linked:1});
  assert.deepEqual(d.tournaments[0].matches.map(x=>x.linked),[false,false,true]);
  assert.equal(d.tournaments[0].matches[2].sourceUrl,match);
  assert.equal(d.tournaments[1].placement,null);
  assert.equal(d.playerMatchCoverage,1);
  assert.deepEqual(d.officialPlayers,[
    {id:'7',name:'Fixture player',edition:27,platform:'common-gen5',appearances:1,goals:2,assists:null},
    {id:'9',name:'With passes',edition:27,platform:'common-gen5',appearances:1,goals:null,assists:null},
  ]);
  const raw=(await db.query("select payload->'clubs'->'16306'->>'score' as score from private.ea_history_matches where id=$1",[archived])).rows[0];
  assert.equal(raw.score,'2','the official 3–1 is an overlay, not a mutation of EA telemetry');
  const old=await read(member,club,'999');
  assert.deepEqual(old.tournaments.map(x=>x.edition),[26]);
});
test('guards the read path and refuses duplicate or cross-club matches', async () => {
  await assert.rejects(read(stranger),{code:'42501'});
  await assert.rejects(read(null,club,null,'anon'),{code:'42501'});
  await assert.rejects(asUser(db,member,tx=>tx.query('select * from private.club_tournament_results')),{code:'42501'});
  await assert.rejects(result(club,official,'duplicate-ea',4,'Duplicate',3,1,null,archived),{code:'23505'});
  await assert.rejects(result(club,official,'duplicate-source',4,'Duplicate',3,1,match,null),{code:'23505'});
  await assert.rejects(result(club,official,'cross-club',4,'Other Club',8,2,null,foreign),{code:'23503'});
  await assert.rejects(result(club,official,'unsafe',4,'Other Club',8,2,'https://untrusted.example/foo',null),{code:'23514'});
});
