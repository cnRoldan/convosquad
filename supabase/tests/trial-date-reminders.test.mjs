import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { asUser, createTestDatabase } from '../../scripts/database-test-utils.mjs';
const id = n => 'ac220000-0000-4000-8000-'+String(n).padStart(12,'0');
const asDate = value => value == null ? null : new Date(value).toISOString().slice(0,10);
const [captain, deputy, player, outsider] = [1,2,3,4].map(id);
let db, club, second;
const save = (user, clubId, name, date, trialId = null, notes = null, phone = null) =>
  asUser(db,user,tx=>tx.query('select * from public.save_scheduled_club_trial($1,$2,$3,$4,$5,$6)', [clubId,name,notes,phone,trialId,date])).then(r=>r.rows[0]);
const prepare = instant => db.query('select * from private.prepare_due_trial_reminders(100,$1)',[instant]).then(r=>r.rows);
const claim = (eventId, instant) => db.query(`select x.* from public.push_events e
  cross join lateral private.claim_trial_reminder_deliveries(e,100,$2) x where e.id=$1`,[eventId,instant]).then(r=>r.rows);
const event = trial => db.query('select * from public.push_events where trial_id=$1 order by trial_scheduled_on desc limit 1',[trial]).then(r=>r.rows[0]);

before(async()=>{
  db=await createTestDatabase();
  for(const [i,user] of [captain,deputy,player,outsider].entries()) {
    await db.query('insert into auth.users(id,raw_user_meta_data) values($1,$2)',[user,{username:'TrialsFixture_'+i}]);
    await asUser(db,user,tx=>tx.query("select public.register_push_device($1,$2,'ios')",[id(10+i),`ExpoPushToken[Trials_${i}]`]));
  }
  club=(await asUser(db,captain,tx=>tx.query("select id from public.create_club('Scheduled trial fixture')"))).rows[0].id;
  second=(await asUser(db,outsider,tx=>tx.query("select id from public.create_club('Another trial fixture')"))).rows[0].id;
  await db.query("update public.clubs set timezone='Europe/Madrid' where id=$1",[club]);
  await db.query("update public.clubs set timezone='America/New_York' where id=$1",[second]);
  await db.query("insert into public.club_members(club_id,user_id,role)values($1,$2,'admin'),($1,$3,'player')",[club,deputy,player]);
  await db.query('insert into public.notification_preferences(user_id,vote_notifications) values($1,false)',[captain]);
});
after(async()=>await db?.close());

test('captains can schedule, reschedule and clear with private fields and legacy compatibility',async()=>{
  await assert.rejects(save(player,club,'Unauthorized trial','2027-01-03'),{code:'42501'});
  await assert.rejects(save(outsider,club,'Outside trial','2027-01-03'),{code:'42501'});
  const row=await save(captain,club,'Trial on a date','2027-01-03',null,'Private note','+34600123123');
  assert.equal(asDate(row.scheduled_on),'2027-01-03');
  await asUser(db,captain,tx=>tx.query('select public.save_club_trial_with_contact($1,$2,$3,$4,$5)',[club,row.ea_id,'Revised','+34600123123',row.id]));
  assert.equal((await db.query('select scheduled_on::text from public.club_trials where id=$1',[row.id])).rows[0].scheduled_on,'2027-01-03');
  assert.equal(asDate((await save(captain,club,row.ea_id,'2027-01-05',row.id)).scheduled_on),'2027-01-05');
  assert.equal((await save(captain,club,row.ea_id,null,row.id)).scheduled_on,null);
  await assert.rejects(save(captain,club,'Unchanged after invalid date','2201-01-01',row.id),{code:'23514'});
  assert.equal((await db.query('select ea_id from public.club_trials where id=$1',[row.id])).rows[0].ea_id,row.ea_id);
  await assert.rejects(asUser(db,player,tx=>tx.query('select public.prepare_due_trial_reminders(1)')),{code:'42501'});
});

test('one morning reminder in each club timezone, no past/withdrawn trials and only active captains',async()=>{
  const first=await save(captain,club,'Madrid trial','2027-07-14',null,'Never in push','+34600123456');
  const west=await save(outsider,second,'New York trial','2027-07-14');
  const withdrawn=await save(captain,club,'Withdrawn trial','2027-07-14');
  await asUser(db,captain,tx=>tx.query('select public.withdraw_trial($1)',[withdrawn.id]));
  const past=await save(captain,club,'Past trial','2027-07-13');
  assert.equal((await prepare('2027-07-14T06:59:59Z')).length,0);
  assert.equal((await prepare('2027-07-14T07:00:00Z')).length,1);
  assert.equal((await prepare('2027-07-14T07:01:00Z')).length,0);
  const own=await event(first.id);
  assert.equal(own.actor_ea_id,'Madrid trial');
  assert.equal(own.call_up_id,null);
  assert.equal(asDate(own.trial_scheduled_on),'2027-07-14');
  assert.equal(JSON.stringify(own).includes('Never in push'),false);
  assert.equal(JSON.stringify(own).includes('+34600123456'),false);
  assert.equal(await event(withdrawn.id),undefined);
  assert.equal(await event(past.id),undefined);
  assert.equal(await event(west.id),undefined);
  await asUser(db,deputy,tx=>tx.query('select public.deactivate_push_device($1)',[id(11)]));
  const delivered=await claim(own.id,'2027-07-14T07:05:00Z');
  assert.deepEqual(delivered.map(d=>[d.user_id,d.can_vote]),[[captain,false]]);
  assert.equal((await claim(own.id,'2027-07-14T07:05:06Z')).length,0);
  assert.equal((await prepare('2027-07-14T13:00:00Z')).length,1);
  assert.deepEqual((await claim((await event(west.id)).id,'2027-07-14T13:20:00Z')).map(x=>x.user_id),[outsider]);
});

test('edits, changed roles and local noon prevent stale queued pushes',async()=>{
  const stale=await save(captain,club,'Moved date','2027-12-10');
  const elapsed=await save(captain,club,'Noon cutoff','2027-12-10');
  const noLongerCaptain=await save(captain,club,'Changed captain','2027-12-10');
  assert.equal((await prepare('2027-12-10T07:59:59Z')).length,0);
  assert.equal((await prepare('2027-12-10T08:00:00Z')).length,3);
  await save(captain,club,stale.ea_id,'2027-12-11',stale.id);
  assert.equal((await claim((await event(stale.id)).id,'2027-12-10T08:01:00Z')).length,0);
  assert.equal((await claim((await event(elapsed.id)).id,'2027-12-10T11:00:00Z')).length,0);
  await db.query("update public.club_members set role='player' where club_id=$1 and user_id=$2",[club,captain]);
  assert.equal((await claim((await event(noLongerCaptain.id)).id,'2027-12-10T08:01:00Z')).length,0);
});
