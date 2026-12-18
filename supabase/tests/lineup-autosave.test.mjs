import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTestDatabase, asUser } from '../../scripts/database-test-utils.mjs';
import { preset } from '../../src/features/lineups/model.ts';

test('club drafts have isolated edit leases, silent autosaves, self-votes and one published snapshot',async()=>{
 const db=await createTestDatabase();
 const uid=n=>`d5200000-0000-4000-8000-${String(n).padStart(12,'0')}`;
 const [a,b,player]=[uid(1),uid(2),uid(3)];
 const rpc=async (user,sql,args=[]) => (await asUser(db,user,tx=>tx.query(sql,args))).rows[0]?.value;
 const get=async (sql,args=[]) => (await db.query(sql,args)).rows;
 try {
  for(const [index,user] of [a,b,player].entries()) await db.query('insert into auth.users(id,raw_user_meta_data) values($1,$2)',[user,{username:`LeaseCaptain${index}`}]);
  const club=await rpc(a,"select id value from public.create_club('Shared dressing room')");
  await db.query("insert into public.club_members(club_id,user_id,role)values($1,$2,'admin'),($1,$3,'player')",[club,b,player]);
  const players=[];
  for(let i=0;i<12;i++) players.push(await rpc(a,"select id value from public.add_or_restore_player($1,$2,'midfielders')",[club,`SharedPlayer${i}`]));
  const call=await rpc(a,"select id value from public.create_call_up($1,'2035-09-01T20:00:00Z','open')",[club]);
  const other=await rpc(a,"select id value from public.create_call_up($1,'2035-09-02T20:00:00Z','open')",[club]);
  for(const id of [call,other]) await rpc(a,"select public.activate_lineup_access($1) value",[id]);
  for(const [index,user] of [a,b,player].entries()) await rpc(user,"select public.register_push_device($1,$2,'ios') value",[uid(100+index),`ExpoPushToken[Lease${index}]`]);
  const doc={formation:'4-3-3',slots:preset('4-3-3').map(s=>({...s,playerId:players[s.id]})),bench:[players[11]],availabilityOverrideIds:[]};
  const moved={...doc,slots:doc.slots.map((s,i)=>i===1?{...s,x:0.31}:s)};
  const read=(user,id=call)=>rpc(user,'select public.read_lineup_workspace($1) value',[id]);
  const readPublic=()=>rpc(player,'select public.read_published_lineup($1) value',[call]);
  const edit=(user,id=null,token=null,seed=null,target=call)=>rpc(user,'select public.edit_lineup_workspace($1,$2,$3,$4) value',[target,id,token,seed]);
  const release=(user,lease)=>rpc(user,'select public.release_lineup_workspace($1,$2) value',[lease.id,lease.token]);
  const save=(user,lease,rev,document=doc,notes={})=>rpc(user,'select public.autosave_lineup_workspace($1,$2,$3,$4,$5,$6) value',[call,lease.id,lease.token,rev,document,notes]);
  const publish=(user,lease,rev)=>rpc(user,'select public.publish_lineup_workspace($1,$2,$3,$4) value',[call,lease.id,lease.token,rev]);
  const vote=(user,id,value)=>rpc(user,'select public.vote_lineup_workspace($1,$2,$3) value',[call,id,value]);
  const rev=(space,id)=>space.drafts.find(x=>x.id===id).revision;

  assert.deepEqual((await read(b)).drafts,[]);
  await assert.rejects(read(player),{code:'42501'});
  await assert.rejects(edit(player,null,null,doc),{code:'42501'});
  const unopened=await rpc(a,"select id value from public.create_call_up($1,'2035-09-03T20:00:00Z','open')",[club]);
  await assert.rejects(edit(a,null,null,doc,unopened),{code:'42501'});
  const first=await edit(a,null,null,doc);
  assert.equal(first.workspace.drafts[0].editorName,'LeaseCaptain0');
  assert.equal((await read(b)).drafts[0].editorName,'LeaseCaptain0');
  assert.equal(JSON.stringify(await read(b)).includes(first.token),false);
  assert.equal((await edit(a,first.id,first.token)).token,first.token);
  await assert.rejects(edit(a,first.id),{code:'P0066'},'another device on the same account has no edit token');
  await assert.rejects(edit(b,first.id),{code:'P0066'});
  await assert.rejects(edit(b,first.id,first.token),{code:'P0066'},'a token is not transferable');
  assert.equal(await release(b,first),false);

  const alternative=await edit(b,null,null,moved);
  assert.notEqual(alternative.id,first.id);
  assert.equal((await read(a)).drafts.length,2);
  assert.equal((await vote(a,first.id,true)).drafts[0].myVote,true,'the author can vote');
  assert.equal((await vote(b,first.id,false)).drafts[0].downVotes,1);
  await assert.rejects(vote(player,first.id,true),{code:'42501'});
  await assert.rejects(edit(b,first.id,null,null,other),{code:'22023'});

  const prior=rev(first.workspace,first.id);
  await assert.rejects(save(b,first,prior,moved),{code:'P0066'});
  const saved=await save(a,first,prior,moved,{[players[0]]:'Cierra el segundo palo'});
  assert.equal(saved.drafts[0].upVotes,1);assert.equal(saved.drafts[0].downVotes,1);
  assert.equal((await read(b)).drafts[0].document.slots[1].x,0.31);
  assert.equal((await readPublic()).snapshot,null);
  assert.deepEqual(await get("select id from public.push_events where call_up_id=$1 and kind like 'lineup_%'",[call]),[]);
  await assert.rejects(save(a,first,prior,doc),{code:'40001'});
  await assert.rejects(publish(a,first,prior),{code:'40001'});
  const posted=await publish(a,first,rev(saved,first.id));
  assert.equal(posted.drafts[0].editorName,null);
  assert.deepEqual((await readPublic()).snapshot.lineup,moved);
  assert.equal((await save(b,alternative,rev(alternative.workspace,alternative.id),doc)).drafts.length,2);
  assert.deepEqual((await readPublic()).snapshot.lineup,moved,'saving the other draft does not publish it');

  const reedit=await edit(a,first.id);
  const note=(await get('select id from public.lineup_instructions where call_up_id=$1',[call]))[0];
  await assert.rejects(rpc(b,'select public.delete_lineup_instruction($1) value',[note.id]),{code:'P0066'});
  await db.query("update private.lineup_edit_leases set expires_at=clock_timestamp()-interval '1 second' where draft_id=$1",[reedit.id]);
  assert.equal((await read(b)).drafts[0].editorName,null);
  await assert.rejects(edit(a,reedit.id,reedit.token),{code:'P0066'},'an expired heartbeat may not reclaim the draft');
  const takeover=await edit(b,first.id);
  assert.notEqual(takeover.token,reedit.token);
  await assert.rejects(save(a,reedit,rev(takeover.workspace,first.id),doc),{code:'P0066'});
  assert.equal(await release(a,reedit),false);
  assert.equal(await release(b,takeover),true);
  const raced=await Promise.allSettled([edit(a,first.id),edit(b,first.id)]);
  assert.equal(raced.filter(row=>row.status==='fulfilled').length,1);
  assert.equal(raced.find(row=>row.status==='rejected').reason.code,'P0066');

  await assert.rejects(rpc(a,"select public.save_lineup_draft($1,null,0,'Otra alineación',$2) value",[call,doc]),{code:'P0066'});
  await assert.rejects(rpc(a,'select public.publish_lineup_draft($1) value',[first.id]),{code:'P0066'});
  await assert.rejects(rpc(a,'select public.save_lineup($1,1,$2,true) value',[call,doc]),{code:'P0066'});
  await assert.rejects(rpc(a,'select public.delete_lineup_draft($1) value',[first.id]),{code:'P0066'});
  await rpc(a,"select public.save_lineup_draft($1,null,0,'Flujo antiguo',$2) value",[other,doc]);
  assert.equal((await read(b,other)).drafts.length,1);
 } finally {await db.close();}
});
