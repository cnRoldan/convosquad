import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mergeSharedWork, samePublishedWork } from '../src/features/lineups/shared-state.ts';

const baseline={document:{formation:'4-3-3',slots:[{id:0,x:0.5,y:0.9,playerId:null},{id:1,x:0.2,y:0.2,playerId:null}],bench:['uno','dos']},instructions:{}};
const clone=()=>structuredClone(baseline);

test('combines different slots, independent bench changes and notes from two captains',()=>{
 const mine=clone(),remote=clone();
 mine.document.slots[0].playerId='uno'; mine.document.bench=['dos']; mine.instructions.uno='Cierra el segundo palo';
 remote.document.slots[1].playerId='dos'; remote.document.bench=[]; remote.document.bench.push('uno');
 remote.instructions.dos='Busca el pase largo';
 const result=mergeSharedWork(baseline,mine,remote);
 assert.deepEqual(result?.document.slots.map(x=>x.playerId),['uno','dos']);
 assert.deepEqual(result?.document.bench,[]);
 assert.deepEqual(result?.instructions,{uno:'Cierra el segundo palo',dos:'Busca el pase largo'});
});

test('refuses overlapping slot edits and the same player placed twice',()=>{
 const mine=clone(),remote=clone();
 mine.document.slots[0].playerId='uno'; mine.document.bench=['dos'];
 remote.document.slots[0].playerId='dos'; remote.document.bench=['uno'];
 assert.equal(mergeSharedWork(baseline,mine,remote),null);
 remote.document.slots[0].playerId=null;
 remote.document.slots[1].playerId='uno'; remote.document.bench=['dos'];
 assert.equal(mergeSharedWork(baseline,mine,remote),null);
});

test('published comparison distinguishes edits while ignoring private bench instructions',()=>{
 const published=clone(), mine=clone();
 mine.document.availabilityOverrideIds=[];
 mine.instructions.uno='Un mensaje para el suplente';
 assert.equal(samePublishedWork(mine,published),true);
 mine.document.slots[0].playerId='uno'; mine.document.bench=['dos'];
 assert.equal(samePublishedWork(mine,published),false);
});
