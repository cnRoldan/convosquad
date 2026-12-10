import {test} from 'node:test';
import assert from 'node:assert/strict';
import {addToBench,manualBenchCandidates,applyLayout,inheritLineup,assignPlayer,layoutFromLineup,moveSlot,removeFromBench,sendToBench,preset,reconcileLineup,refreshDraftAvailability} from '../src/features/lineups/model.ts';
test('seven previous starters retain exact coordinates; eight others remain on bench',()=>{
 const candidates=Array.from({length:15},(_,i)=>({id:String(i),name:String(i),active:true,eligible:true}));
 const previous={formation:'4-3-3',slots:preset('4-3-3').map((s,i)=>({...s,playerId:i<7?String(i):'old'+i})),bench:['7']};
 const inherited=inheritLineup(previous,candidates);
 assert.equal(inherited.slots.filter(s=>s.playerId!==null).length,7);assert.equal(inherited.bench.length,8);
 assert.deepEqual(inherited.slots[6],previous.slots[6]);
 const swapped=assignPlayer(inherited,0,'7');assert.equal(swapped.slots[0].playerId,'7');assert.ok(swapped.bench.includes('0'));
 const moved=assignPlayer(swapped,1,'7');assert.equal(moved.slots[0].playerId,'1');assert.equal(moved.slots[1].playerId,'7');
 assert.deepEqual(moveSlot(moved,0,0.1,0.1),moved);
 assert.ok(sendToBench(moved,1).bench.includes('7'));
 const removed=removeFromBench(inherited,'7');assert.ok(!removed.bench.includes('7'));assert.ok(removed.excludedIds.includes('7'));
 assert.ok(!reconcileLineup(removed,candidates).bench.includes('7'));
 const layout=layoutFromLineup(moved);layout.slots[1].x=0.12;
 const customized=applyLayout(moved,layout);assert.equal(customized.slots[1].x,0.12);assert.equal(customized.slots[1].playerId,moved.slots[1].playerId);
});
test('unavailable players leave vacant slots while explicit manual selections survive',()=>{
 const candidates=[{id:'a',name:'A',active:true,eligible:false},{id:'b',name:'B',active:true,eligible:true}];
 const lineup={formation:'4-3-3',slots:preset('4-3-3').map((s,i)=>({...s,playerId:i===1?'a':null})),bench:[]};
 assert.equal(reconcileLineup(lineup,candidates).slots[1].playerId,null);
 assert.equal(reconcileLineup({...lineup,manualIds:['a']},candidates).slots[1].playerId,'a');
 assert.deepEqual(reconcileLineup(lineup,candidates).bench,['b']);
});

test('a saved draft keeps formation and exclusions while new votes update the bench', () => {
 const lineup={formation:'4-3-3',slots:preset('4-3-3').map((s,i)=>({...s,playerId:i===0?'absent':i===1?'stays':null})),bench:['guest'],manualIds:['absent','guest'],excludedIds:['excluded']};
 const candidates=[
   {id:'absent',active:true,eligible:false,unavailable:true}, {id:'stays',active:true,eligible:true},
   {id:'new',active:true,eligible:true}, {id:'guest',active:true,eligible:false}, {id:'excluded',active:true,eligible:true},
 ].map(p=>({...p,name:p.id}));
 const adjusted=refreshDraftAvailability(lineup,candidates);
 assert.equal(adjusted.slots[0].playerId,null);
 assert.deepEqual(adjusted.slots[1],lineup.slots[1]);
 assert.deepEqual(adjusted.bench,['guest','new']);
 assert.deepEqual(adjusted.manualIds,['guest']);
 assert.deepEqual(adjusted.excludedIds,['excluded']);
 assert.strictEqual(refreshDraftAvailability(adjusted,candidates),adjusted);
 assert.equal(lineup.slots[0].playerId,'absent','the saved input is never mutated');
});

test('captains can manually bench and align an unavailable active player without auto-selecting them', () => {
 const candidates=[
   {id:'yes',name:'A',active:true,eligible:true},
   {id:'no',name:'B',active:true,eligible:false,unavailable:true},
   {id:'inactive',name:'C',active:false,eligible:false,unavailable:true},
 ];
 const initial=inheritLineup(null,candidates);
 assert.deepEqual(initial.bench,['yes']);
 assert.deepEqual(manualBenchCandidates(initial,candidates).map(p=>p.id),['no']);
 const explicit=addToBench(initial,candidates,['unknown','no','no','inactive']);
 assert.deepEqual(explicit.bench,['yes','no']);
 assert.deepEqual(explicit.availabilityOverrideIds,['no']);
 assert.deepEqual(explicit.manualIds,['no']);
 const moved=assignPlayer(explicit,0,'no');
 assert.strictEqual(refreshDraftAvailability(moved,candidates),moved);
 assert.equal(refreshDraftAvailability(moved,candidates.filter(p=>p.id!=='no')).slots[0].playerId,null);
 assert.ok(!inheritLineup(moved,candidates).slots.some(slot=>slot.playerId==='no'));
 const accepted=candidates.map(p=>p.id==='no'?{...p,unavailable:false,eligible:true}:p);
 const noLongerOverridden=refreshDraftAvailability(moved,accepted);
 assert.equal(noLongerOverridden.slots[0].playerId,'no');
 assert.equal(noLongerOverridden.availabilityOverrideIds,undefined);
 assert.equal(refreshDraftAvailability(noLongerOverridden,candidates).slots[0].playerId,null);
 assert.ok(!refreshDraftAvailability(removeFromBench(explicit,'no'),candidates).bench.includes('no'));
});
