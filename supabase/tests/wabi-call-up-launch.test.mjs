import test from 'node:test';
import assert from 'node:assert/strict';
import { createTestDatabase, asUser } from '../../scripts/database-test-utils.mjs';

test('Wabi Sabi history and player totals exclude only call-ups starting before public launch', async () => {
  const db = await createTestDatabase();
  try {
    const cap='9b000000-0000-4000-8000-000000000001';
    const member='9b000000-0000-4000-8000-000000000002';
    const wabi='48cd1cb9-52e7-4486-aa75-15479d2c407f';
    const other='9b000000-0000-4000-8000-000000000003';
    await db.query("insert into auth.users(id,raw_user_meta_data) values($1,$2),($3,$4)",[cap,{username:'HistoryLaunchCap'},member,{username:'HistoryLaunchMember'}]);
    for (const [club,name] of [[wabi,'Wabi launch fixture'],[other,'Other launch fixture']]) {
      await db.query("insert into public.clubs(id,name,created_by,trial_ends_at) values($1,$2,$3,now()+interval '1 day')",[club,name,cap]);
      await db.query("insert into public.club_members(club_id,user_id,role) values($1,$2,'admin'),($1,$3,'player')",[club,cap,member]);
      const {rows:[player]}=await db.query("insert into public.players(club_id,ea_id,category,position) values($1,'Launch fixture','midfielders','MC') returning id",[club]);
      const calls=[];
      for (const [start,availability,seconds] of [['2026-11-26T22:59:59Z','unavailable',1200],['2026-11-26T23:00:00Z','available',60]]) {
        const {rows:[call]}=await db.query(`insert into public.call_ups(club_id,starts_at,ends_at,created_at,local_date,timezone,status,created_by)
          values($1,$2::timestamptz,$2::timestamptz+interval '2 hours',$2::timestamptz-interval '1 day',($2::timestamptz at time zone 'Europe/Madrid')::date,'Europe/Madrid','closed',$3) returning id`,[club,start,cap]);
        calls.push(call.id);
        await db.query(`insert into public.call_up_players(club_id,call_up_id,source_player_id,ea_id_snapshot,category_snapshot,position_snapshot,availability,responded_at)
          values($1,$2,$3,'Launch fixture','midfielders','MC',$4,$5::timestamptz-interval '1 day'+$6::integer*interval '1 second')`,[club,call.id,player.id,availability,start,seconds]);
      }
      const history=tx=>tx.query('select id from public.list_call_up_history($1)',[club]);
      const totals=tx=>tx.query('select * from public.get_call_up_player_totals($1)',[club]);
      assert.deepEqual((await asUser(db,cap,history)).rows.map(x=>x.id),club===wabi?[calls[1]]:[calls[1],calls[0]]);
      const {rows:[total]}=await asUser(db,cap,totals);
      assert.equal(Number(total.total_call_ups),club===wabi?1:2);
      assert.equal(Number(total.unavailable_count),club===wabi?0:1);
      assert.equal(Number(total.longest_unavailable_streak),club===wabi?0:1);
      assert.equal(Number(total.average_response_seconds),club===wabi?60:630);
      await assert.rejects(asUser(db,member,history),{code:'42501'});
      await assert.rejects(asUser(db,member,totals),{code:'42501'});
      assert.equal(Number((await db.query('select count(*) from public.call_ups where club_id=$1',[club])).rows[0].count),2);
    }
  } finally { await db.close(); }
});
