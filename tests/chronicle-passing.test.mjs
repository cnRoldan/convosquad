import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chroniclePassingComparison } from '../src/features/call-ups/chronicle-passing.ts';

const sample = { recordedAsMade: 10, attempts: 20, matches: 4, callUps: 3 };

test('compares by total attempts, and an observed zero is a valid percentage', () => {
  assert.deepEqual(chroniclePassingComparison({ recordedAsMade: 12, attempts: 17 }, sample), {
    currentRate: 12 / 17, previousRate: .5, sessions: 3, matches: 4,
  });
  assert.equal(chroniclePassingComparison({ recordedAsMade: 0, attempts: 5 }, sample).currentRate, 0);
});

test('suppresses missing, impossible, and too-small samples instead of reporting zero', () => {
  for (const counts of [undefined, { recordedAsMade: 0, attempts: 0 }, { recordedAsMade: null, attempts: 6 },
    { recordedAsMade: 7, attempts: 6 }, { recordedAsMade: -1, attempts: 6 }]) {
    assert.equal(chroniclePassingComparison(counts, sample), null);
  }
  assert.equal(chroniclePassingComparison(sample, { ...sample, callUps: 2 }), null);
  assert.equal(chroniclePassingComparison(sample, { ...sample, matches: 2 }), null);
  assert.equal(chroniclePassingComparison(sample, undefined), null);
});
