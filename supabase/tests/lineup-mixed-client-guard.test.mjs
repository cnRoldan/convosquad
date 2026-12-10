import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTestDatabase, asUser } from '../../scripts/database-test-utils.mjs';
import { addToBench, assignPlayer, preset } from '../../src/features/lineups/model.ts';

test('legacy saves cannot silently erase a deliberate pick, but ordinary and explicit edits still work', async () => {
  const db = await createTestDatabase();
  const first = '4a910000-1000-4000-8000-000000000001';
  const second = '4a910000-1000-4000-8000-000000000002';
  const query = (user, sql, args=[]) => asUser(db, user, tx => tx.query(sql,args));
  try {
    await db.query("insert into auth.users(id,raw_user_meta_data) values($1,'{\"username\":\"CaptainNew\"}'),($2,'{\"username\":\"CaptainLegacy\"}')",[first,second]);
    const club=(await query(first,"select * from public.create_club('Mixed lineup fixture')")).rows[0];
    await db.query("insert into public.club_members(club_id,user_id,role) values($1,$2,'admin')",[club.id,second]);
    const add=async name=>(await query(first,"select * from public.add_or_restore_player(p_club_id=>$1,p_ea_id=>$2,p_category=>'midfielders')",[club.id,name])).rows[0];
    const optedOut=await add('Fictional Opted Out');
    const other=await add('Fictional Other Player');
    const call=(await query(first,"select * from public.create_call_up($1,clock_timestamp()+interval '1 hour','open')",[club.id])).rows[0];
    await db.query("update public.call_ups set status='closed' where id=$1",[call.id]);
    await query(first,'select public.activate_lineup_access($1)',[call.id]);
    await db.query("update public.call_up_players set availability='unavailable',responded_at=clock_timestamp() where call_up_id=$1 and source_player_id=$2",[call.id,optedOut.id]);
    const vote=async ()=>(await db.query('select availability from public.call_up_players where call_up_id=$1 and source_player_id=$2',[call.id,optedOut.id])).rows[0].availability;
    let number=0;
    const save=async (user,doc,draft=null)=>(await query(user,'select public.save_lineup_draft_with_instructions($1,$2,$3,$4,$5,false,0,$6) as result',[
      call.id,draft?.id??null,draft?.revision??0,draft?.title??`Borrador mixto ${++number}`,doc,{}
    ])).rows[0].result;
    const stored=async id=>(await db.query('select document,revision from public.call_up_lineup_drafts where id=$1',[id])).rows[0];
    const empty={formation:'4-3-3',slots:preset('4-3-3'),bench:[other.id]};
    const ordinary=await save(first,empty);
    await save(second,assignPlayer(empty,1,other.id),ordinary);
    const explicit=addToBench(empty,[{id:optedOut.id,name:'Fictional',eligible:false,active:true,unavailable:true}],[optedOut.id]);
    for(const doc of [explicit,assignPlayer(explicit,0,optedOut.id)]) {
      const draft=await save(first,doc);
      // The old reconciliation creates a new document without the explicit
      // availability override and drops the negative-vote player.
      const legacyEdit={...assignPlayer(empty,1,other.id),manualIds:[],excludedIds:[]};
      await assert.rejects(save(second,legacyEdit,draft),{code:'P0063'});
      assert.deepEqual(await stored(draft.id),{document:JSON.parse(JSON.stringify(doc)),revision:draft.revision});
      assert.equal(await vote(),'unavailable');
      const removal=await save(first,{...legacyEdit,availabilityOverrideIds:[]},draft);
      assert.deepEqual(removal.document.availabilityOverrideIds,[]);
      assert.equal(removal.revision,draft.revision+1);
      await save(second,legacyEdit,removal);
    }
    assert.equal(await vote(),'unavailable');
  } finally { await db.close(); }
});
