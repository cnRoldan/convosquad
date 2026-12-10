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
