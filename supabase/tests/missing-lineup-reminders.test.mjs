import assert from 'node:assert/strict';
import { before, after, afterEach, test } from 'node:test';
import { createTestDatabase, asUser, publishTestRatingLineup, activateTestClub } from '../../scripts/database-test-utils.mjs';
const [owner,captain,member,outsider,inactive]=Array.from({length:5},(_,i)=>`99090000-0000-4000-8000-${String(i+1).padStart(12,'0')}`);
let db, seq=0;
const query=(user,sql,args=[])=>asUser(db,user,tx=>tx.query(sql,args));
const server=(sql,args=[])=>db.transaction(async tx=>{await tx.exec('set local role service_role');return tx.query(sql,args);});
const prepare=async(limit=100)=>(await server('select * from public.prepare_due_call_up_reminders($1)',[limit])).rows.map(r=>Object.values(r)[0]);
const claim=async(id)=>(await server('select * from public.claim_push_deliveries($1)',[id])).rows;
async function fixture(minutes=20,status='open'){
 const club=(await query(owner,'select * from public.create_club($1)',[`Missing XI ${++seq}`])).rows[0];
 await activateTestClub(db,club.id);
 for(const [user,role,active] of [[captain,'admin',true],[member,'player',true],[inactive,'admin',false]])await db.query('insert into public.club_members(club_id,user_id,role,is_active) values($1,$2,$3,$4)',[club.id,user,role,active]);
 await query(owner,"insert into public.players(club_id,ea_id,category) values($1,'Player A','midfielders')",[club.id]);
 const call=(await query(owner,"select * from public.create_call_up_with_end($1,now()+$2*interval '1 minute',now()+interval '2 hours',null,'open',null,false)",[club.id,minutes])).rows[0];
 await db.query('update public.call_ups set status=$2 where id=$1',[call.id,status]);
 return {club,call};
}
before(async()=>{
 db=await createTestDatabase();
 for(const [i,user] of [owner,captain,member,outsider,inactive].entries()){
  await db.query('insert into auth.users(id,raw_user_meta_data) values($1,$2)',[user,{username:`MissingXI${i}`}]);
  await query(user,'select public.register_push_device($1,$2,$3)',[`99090000-1111-4000-8000-${String(i+1).padStart(12,'0')}`,`ExpoPushToken[MissingXI${i}]`,'ios']);
 }
});
afterEach(async()=>db.query("update public.call_ups set status='cancelled'"));
after(async()=>db?.close());
test('30-minute window: only active captains, even without player profiles, closed voting and saved draft',async()=>{
 const {club,call}=await fixture(20,'closed');
 await publishTestRatingLineup(db,call);
 await db.query('update public.call_up_lineups set published=null,published_at=null where call_up_id=$1',[call.id]);
 const bounds=(await db.query("select private.lineup_missing_reminder_due(id,club_id,starts_at,starts_at-interval '30 minutes 1 millisecond') too_early,private.lineup_missing_reminder_due(id,club_id,starts_at,starts_at-interval '30 minutes') opens,private.lineup_missing_reminder_due(id,club_id,starts_at,starts_at) expired from public.call_ups where id=$1",[call.id])).rows[0];
 assert.deepEqual(bounds,{too_early:false,opens:true,expired:false});
 await fixture(31);await fixture(-1);await fixture(10,'cancelled');await fixture(10,'draft');
 const published=await fixture(10);await publishTestRatingLineup(db,published.call);
 await assert.rejects(query(member,'select * from public.prepare_due_call_up_reminders()'),{code:'42501'});
 const events=await prepare();assert.equal(events.length,1);assert.deepEqual(await prepare(),[]);
 const event=(await db.query('select * from public.push_events where id=$1',[events[0]])).rows[0];
 assert.equal(event.kind,'lineup_missing');assert.equal(event.call_up_id,call.id);assert.equal(event.club_id,club.id);
 const deliveries=await claim(event.id);
 assert.deepEqual(deliveries.map(d=>d.user_id).sort(),[owner,captain].sort());
 assert.ok(deliveries.every(d=>!d.can_vote));assert.equal((await claim(event.id)).length,0);
});
test('revalidate publication, cancellation, reschedule, elapsed kickoff, role and active push device at claim',async()=>{
 for(const mode of ['published','cancelled','retime','started','demote','device']){
  const {club,call}=await fixture();
  const events=await prepare();assert.equal(events.length,1,mode);
  if(mode==='published')await publishTestRatingLineup(db,call);
  if(mode==='cancelled')await db.query("update public.call_ups set status='cancelled' where id=$1",[call.id]);
  if(mode==='retime')await db.query("update public.call_ups set starts_at=now()+interval '25 minutes' where id=$1",[call.id]);
  if(mode==='started')await db.query("update public.call_ups set starts_at=now()-interval '1 second' where id=$1",[call.id]);
  if(mode==='demote')await db.query("update public.club_members set role='player' where club_id=$1 and user_id=$2",[club.id,captain]);
  if(mode==='device')await db.query("update public.push_devices set is_active=false where user_id=$1",[captain]);
  const deliveries=await claim(events[0]);
  assert.deepEqual(deliveries.map(d=>d.user_id),['demote','device'].includes(mode)?[owner]:[],mode);
  if(mode==='device')await db.query("update public.push_devices set is_active=true where user_id=$1",[captain]);
  await db.query("update public.call_ups set status='cancelled' where id=$1",[call.id]);
 }
});
test('batch limit leaves other due events for subsequent execution and rescheduled kickoff can get a new reminder',async()=>{
 const a=await fixture(10), b=await fixture(20);
 const first=await prepare(1);assert.equal(first.length,1);
 const second=await prepare(1);assert.equal(second.length,1);
 assert.notEqual(first[0],second[0]);assert.deepEqual(await prepare(),[]);
 await db.query("update public.call_ups set starts_at=now()+interval '25 minutes' where id=$1",[a.call.id]);
 const moved=await prepare();assert.equal(moved.length,1);
 assert.equal((await db.query('select call_up_id from public.push_events where id=$1',[moved[0]])).rows[0].call_up_id,a.call.id);
 assert.deepEqual(await claim(first[0]),[]);
 assert.equal((await claim(moved[0])).length,2);
});
