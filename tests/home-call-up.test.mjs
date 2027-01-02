import test from 'node:test';
import assert from 'node:assert/strict';
import { homeCallUpPosition } from '../src/features/call-ups/home-call-up.ts';

const call = {timezone:'Europe/Madrid',startsAt:'2026-12-10T23:15:00+01:00',endsAt:'2026-12-11T00:45:00+01:00'};
const position = (date, candidate=call) => homeCallUpPosition(candidate,Date.parse(date));

test('uses the club local day for a call-up due later today, not the UTC date', () => {
  assert.equal(position('2026-12-09T22:59:59Z'),'upcoming');
  assert.equal(position('2026-12-09T23:00:00Z'),'today');
});

test('keeps ongoing call-ups across midnight and removes them at the actual end', () => {
  assert.equal(position('2026-12-11T00:10:00+01:00'),'today');
  assert.equal(position('2026-12-11T00:45:00+01:00'),'ended');
});

test('an old call with no end cannot displace the empty state', () => {
  assert.equal(position('2026-12-11T00:10:00+01:00',{...call,endsAt:null}),'ended');
});

test('home counts confirmed trials and aids separately, never duplicates or removed entries',async()=>{
 const {summarizeHomeGuests}=await import('../src/features/call-ups/home-call-up.ts');
 const trials=[{id:'t1'},{id:'t2'}],aids=[{id:'a1'}];
 const votes=[{trial_id:'t1',aid_id:null},{trial_id:'t1',aid_id:null},{trial_id:'removed',aid_id:null},{trial_id:null,aid_id:'a1'}];
 assert.deepEqual(summarizeHomeGuests(trials,aids,votes),{trials:{available:1,total:2},aids:{available:1,total:1}});
 assert.deepEqual(summarizeHomeGuests(trials,aids,[]),{trials:{available:0,total:2},aids:{available:0,total:1}});
});
