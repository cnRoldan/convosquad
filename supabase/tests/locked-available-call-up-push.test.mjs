import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTestDatabase, asUser } from '../../scripts/database-test-utils.mjs';
import { pushMessage } from '../functions/_shared/push-event.ts';
import { readNotificationResponse, notificationActions } from '../../src/features/notifications/actions.ts';

test('initial creation alerts every retained lock once; red mutes vote notices, without changing device or roster rules', async () => {
  const db = await createTestDatabase();
  const labels = ['captain','green','red','backup','muted','rotated','reserve','unlocked','removed','foreign'];
  const ids = Object.fromEntries(labels.map((label,i)=>[label,`2da00000-0000-4000-8000-${String(i+1).padStart(12,'0')}`]));
  const device = label => ids[label].replace('2da00000','2db00000');
  const query = (label,sql,args=[]) => asUser(db,ids[label], tx => tx.query(sql,args));
  const row = async (...args) => (await query(...args)).rows[0];
  const worker = (sql,args=[]) => db.transaction(async tx => {
    await tx.exec('set local role service_role');
    return tx.query(sql,args);
  });
  const register = (label, suffix='initial') => query(label,"select public.register_push_device($1,$2,'ios')",[device(label),`ExpoPushToken[locked_${label}_${suffix}]`]);
  const claim = async id => (await worker('select * from public.claim_push_deliveries($1)',[id])).rows;
  const event = async (call, kind, newest=false) => (await db.query('select * from public.push_events where call_up_id=$1 and kind=$2 order by call_status_version '+(newest?'desc':'asc')+' nulls last',[call.id,kind])).rows[0];
  try {
    for (const label of labels) {
      await db.query('insert into auth.users(id,raw_user_meta_data) values($1,$2)',[ids[label],{username:`Lock_${label}`}]);
      await register(label);
    }
    const club = await row('captain',"select * from public.create_club('Locked push fixture',null,'UTC')");
    const create = (day,status='open') => row('captain','select * from public.create_call_up($1,$2,$3)',[club.id,`2038-01-${String(day).padStart(2,'0')}T20:00:00Z`,status]);
    const entry = (call,label) => row('captain','select * from public.call_up_players where call_up_id=$1 and user_id=$2',[call.id,ids[label]]);
    for (const label of labels.filter(x => !['captain','foreign'].includes(x))) {
      await db.query('insert into public.club_members(club_id,user_id) values($1,$2)',[club.id,ids[label]]);
      const p=await row('captain','insert into public.players(club_id,ea_id,category) values($1,$2,$3) returning id',[club.id,`Lock_${label}`,label==='reserve'?'backups':'midfielders']);
      await query('captain','select * from public.link_player_account($1,$2)',[p.id,ids[label]]);
    }
    const original = await create(1);
    for(const [label,status] of [['green','available'],['red','unavailable'],['backup','backup'],['muted','available'],['rotated','available'],['reserve','available'],['removed','available']]) {
      const current = await entry(original,label);
      await query(label,'select public.respond_to_call_up($1,$2)',[current.id,status]);
      await query(label,'select public.set_club_decision_lock($1,true,$2)',[club.id,current.id]);
    }
    const next = await create(2);
    assert.deepEqual((await entry(next,'green')).availability,'available');
    assert.equal((await entry(next,'green')).auto_response,true);
    const created = await event(next,'published');
    const before = (await db.query('select user_id,can_vote from public.push_deliveries where event_id=$1',[created.id])).rows;
    assert.ok(before.some(d=>d.user_id===ids.green&&!d.can_vote),'green retained delivers an informational notification at enqueue');
    assert.ok(before.some(d=>d.user_id===ids.red&&!d.can_vote),'red lock receives informational opening');
    assert.ok(before.some(d=>d.user_id===ids.backup&&!d.can_vote),'retained backup decision receives informational opening');
    assert.ok(before.every(d=>![ids.reserve,ids.foreign,ids.captain].includes(d.user_id)));
    await query('muted','select public.deactivate_push_device($1)',[device('muted')]);
    await register('rotated','rotated');
    await query('captain',"select * from public.set_club_member($1,$2,'player',false)",[club.id,ids.removed]);
    const deliveries = await claim(created.id);
    assert.deepEqual(new Set(deliveries.map(d=>d.user_id)),new Set([ids.green,ids.red,ids.backup,ids.unlocked]));
    const retainedDelivery=deliveries.find(d=>d.user_id===ids.green);
    const unlockedDelivery=deliveries.find(d=>d.user_id===ids.unlocked);
    assert.equal(retainedDelivery.can_vote,false);
    assert.equal(unlockedDelivery.can_vote,true);
    assert.equal(deliveries.find(d=>d.user_id===ids.red).can_vote,false);
    assert.equal(deliveries.find(d=>d.user_id===ids.backup).can_vote,false);
    assert.equal((await claim(created.id)).length,0,'worker cannot claim the same event/device twice');

    const payload={clubId:club.id,callUpId:next.id,eventKey:created.event_key,kind:'published'};
    const display=pushMessage(payload,retainedDelivery.token_snapshot,retainedDelivery.user_id,retainedDelivery.can_vote,'es');
    assert.equal(display.title,'Nueva convocatoria');
    assert.equal(display.categoryId,undefined);
    assert.ok(!display.body.includes('Mantén pulsada'));
    assert.equal(readNotificationResponse(display.data,'default','notification','default').response,undefined,'tap opens call-up without submitting any vote');
    assert.ok(pushMessage(payload,unlockedDelivery.token_snapshot,unlockedDelivery.user_id,unlockedDelivery.can_vote,'es').categoryId);
    assert.ok(notificationActions.length>0);

    const pending = (await worker("select public.prepare_call_up_push($1,$2,'pending:lock-test','pending') as id",[club.id,next.id])).rows[0].id;
    assert.ok((await claim(pending)).every(d=>d.user_id!==ids.green));
    const reminder = (await db.query("select private.notification_recipient_allowed($1,$2,$3,'reminder') as eligible",[club.id,next.id,ids.green])).rows[0];
    assert.equal(reminder.eligible,false);
    const manual = (await worker("select public.prepare_call_up_push($1,$2,'published:duplicate-attempt','published') as id",[club.id,next.id])).rows[0].id;
    assert.ok((await claim(manual)).every(d=>d.user_id!==ids.green),'ad hoc published events do not bypass the lock');
    assert.equal((await entry(next,'green')).availability,'available');
    assert.equal((await entry(next,'green')).auto_response,true);
    assert.equal((await entry(next,'red')).availability,'unavailable');
    assert.equal((await entry(next,'backup')).availability,'backup');

    const unlockedEntry=await entry(next,'unlocked');
    await query('unlocked','select public.respond_to_call_up($1,$2)',[unlockedEntry.id,'available']);
    const vote=(await db.query("select * from public.push_events where call_up_id=$1 and kind='vote' and actor_user_id=$2",[next.id,ids.unlocked])).rows[0];
    assert.ok(vote);
    const voteDeliveries=await claim(vote.id);
    assert.ok(voteDeliveries.some(d=>d.user_id===ids.green),'green keeps receiving vote notices');
    assert.ok(voteDeliveries.every(d=>d.user_id!==ids.red),'red mutes vote notices');
    const beforeVote=(await db.query('select user_id from public.push_deliveries where event_id=$1',[vote.id])).rows;
    assert.ok(beforeVote.every(d=>d.user_id!==ids.red),'red is excluded at enqueue, not merely claim');
    const initialDraft = await create(3,'draft');
    assert.equal(await event(initialDraft,'published'),undefined);
    const changeStatus = (call,status) => row('captain','select * from public.update_call_up($1,$2,$3)',[call.id,call.starts_at,status]);
    await changeStatus(initialDraft,'open');
    const draftDelivery=(await claim((await event(initialDraft,'published')).id)).find(d=>d.user_id===ids.green);
    assert.equal(draftDelivery.can_vote,false,'first opening an initial draft is a new-call notification');
    await changeStatus(initialDraft,'cancelled');
    await changeStatus(initialDraft,'open');
    assert.ok((await claim((await event(initialDraft,'published',true)).id)).every(d=>d.user_id!==ids.green),'reopening an already published call is unchanged');
  } finally { await db.close(); }
});
