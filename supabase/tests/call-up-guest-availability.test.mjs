import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { asUser, createTestDatabase } from '../../scripts/database-test-utils.mjs';

const [captain, member, outsider] = [1, 2, 3].map(id => `90500000-0000-4000-8000-00000000000${id}`);
let db, club, otherClub, today, future, other, old, trial, retainedAid, trialToday, trialFuture, aidToday;
const query = (user, sql, params) => asUser(db, user, tx => tx.query(sql, params));
const row = async (...params) => (await query(...params)).rows[0];
const makeCall = (owner, team, day, status = 'open') => row(owner, 'select * from public.create_call_up($1,$2,$3)', [team.id, day, status]);
const vote = (who, call, kind, entry, available, date = call.local_date.toISOString().slice(0, 10)) =>
  query(who, 'select public.set_call_up_guest_availability($1,$2,$3,$4,$5)', [call.id, kind, entry.id, available, date]);
const trialIn = call => row(captain, 'select * from public.call_up_trials where call_up_id=$1 and source_trial_id=$2', [call.id, trial.id]);
const read = async (who, call) => (await query(who, 'select trial_id,aid_id,available from public.call_up_guest_votes where call_up_id=$1', [call.id])).rows;

before(async () => {
  db = await createTestDatabase();
  for (const [i,id] of [captain, member, outsider].entries()) await db.query('insert into auth.users(id,raw_user_meta_data) values($1,$2)', [id, {username:`GuestVotes${i}`}]);
  club = await row(captain, "select * from public.create_club('RSVP Club',null,'Europe/Madrid',true)");
  otherClub = await row(outsider, "select * from public.create_club('Other RSVP Club')");
  await db.query('insert into public.club_members(club_id,user_id) values($1,$2)', [club.id,member]);
  const day = new Date(Date.now() + 172800000).toISOString().slice(0,10);
  today = await makeCall(captain, club, day+'T20:00Z');
  future = await makeCall(captain, club, '2035-06-03T20:00Z', 'draft');
  old = await makeCall(captain, club, '2020-01-01T20:00Z');
  other = await makeCall(outsider, otherClub, day+'T20:00Z');
  trial = await row(captain, "select * from public.save_club_trial_with_contact($1,'New Trial','Private trial note','+34612345678')",[club.id]);
  retainedAid = (await db.query("insert into public.lineup_guests(club_id,kind,name,retained) values($1,'aid','Roster Aid',true) returning id",[club.id])).rows[0];
});
after(async () => { await db?.close(); });

test('captains can pull existing roster guests into just the selected call-up without a vote or duplicate', async () => {
  const includeTrial = (actor, call) => query(actor,'select public.include_roster_trial_in_call_up($1,$2)',[call.id,trial.id]);
  const includeAid = (actor, call) => query(actor,'select public.include_roster_aid_in_call_up($1,$2)',[call.id,retainedAid.id]);
  await assert.rejects(includeTrial(member,today),{code:'42501'});
  await assert.rejects(includeTrial(captain,old),{code:'42501'});
  await assert.rejects(includeAid(outsider,other),{code:'42501'});
  await assert.rejects(includeTrial(outsider,other),{code:'42501'});
  await includeTrial(captain,today); await includeTrial(captain,today);
  await includeAid(captain,today); await includeAid(captain,today);
  const result = await query(captain,'select * from public.call_up_aids where call_up_id=$1',[today.id]);
  assert.equal(result.rows.length,1); [aidToday] = result.rows;
  assert.equal(aidToday.lineup_guest_id,retainedAid.id);
  trialToday = await trialIn(today);
  assert.equal(trialToday.ea_id_snapshot,'New Trial');
  assert.equal(trialToday.notes_snapshot,null);
  assert.equal((await row(captain,'select notes from public.call_up_trial_notes where trial_id=$1',[trialToday.id])).notes,'Private trial note');
  assert.equal((await row(captain,'select phone from public.call_up_contacts where trial_id=$1',[trialToday.id])).phone,'+34612345678');
  assert.equal(await row(member,'select phone from public.call_up_contacts where trial_id=$1',[trialToday.id]),undefined);
  assert.equal(await trialIn(future),undefined);
  await includeTrial(captain,future); trialFuture=await trialIn(future);
  assert.notEqual(trialFuture.id,trialToday.id);
  assert.deepEqual(await read(captain,today),[]);
});

test('one switch equals one vote; correct date, club and captain are enforced', async () => {
  await assert.rejects(vote(member,today,'trial',trialToday,true),{code:'42501'});
  await assert.rejects(vote(outsider,today,'trial',trialToday,true),{code:'42501'});
  await assert.rejects(vote(captain,future,'trial',trialToday,true),{code:'42501'});
  await assert.rejects(vote(captain,today,'trial',trialToday,true,'2020-01-01'),{code:'42501'});
  await assert.rejects(vote(captain,today,'trial',aidToday,true),{code:'42501'});
  await assert.rejects(vote(captain,today,'player',trialToday,true),{code:'22023'});
  await assert.rejects(query(captain,'insert into public.call_up_guest_votes(club_id,call_up_id,trial_id,available) values($1,$2,$3,true)',[club.id,today.id,trialToday.id]),{code:'42501'});
  await vote(captain,today,'trial',trialToday,true); await vote(captain,today,'trial',trialToday,true);
  await vote(captain,today,'aid',aidToday,true);
  assert.equal((await read(member,today)).filter(v=>v.available).length,2);
  assert.deepEqual(await read(outsider,today),[]);
  await vote(captain,today,'trial',trialToday,false);
  assert.equal((await read(captain,today)).filter(v=>v.available).length,1);
  await vote(captain,future,'trial',trialFuture,true);
  assert.equal((await read(captain,future)).filter(v=>v.available).length,1);
  assert.deepEqual(await read(member,future),[]);
  assert.equal((await row(captain,'select count(*)::int n from public.call_up_players where call_up_id=$1',[today.id])).n,0);
});

test('clears votes on date move or restart, preserves history, and cascades removal', async () => {
  await row(captain,"select * from public.update_call_up($1,$2,'closed')",[today.id,today.starts_at]);
  await vote(captain,today,'trial',trialToday,true); // Guest management is separate from player ballot deadlines.
  const moved=await row(captain,"select * from public.update_call_up($1,'2035-07-01T20:00Z','open')",[today.id]);
  assert.deepEqual(await read(captain,moved),[]);
  await assert.rejects(vote(captain,today,'trial',trialToday,true),{code:'42501'});
  await vote(captain,moved,'trial',trialToday,true); await vote(captain,moved,'aid',aidToday,true);
  await query(captain,'delete from public.call_up_aids where id=$1',[aidToday.id]);
  assert.equal((await read(captain,moved)).length,1);
  await row(captain,'select * from public.refresh_call_up_roster($1,false)',[moved.id]);
  assert.equal((await read(captain,moved)).filter(v=>v.available).length,1);
  await row(captain,'select * from public.restart_call_up($1,$2)',[moved.id,moved.status_version]);
  assert.deepEqual(await read(captain,moved),[]);
  assert.equal((await read(captain,future)).filter(v=>v.available).length,1);
  await row(captain,"select * from public.update_call_up($1,$2,'cancelled')",[moved.id,moved.starts_at]);
  await assert.rejects(vote(captain,moved,'trial',trialToday,true),{code:'42501'});
  await assert.rejects(vote(captain,old,'trial',trialToday,true),{code:'42501'});
});
