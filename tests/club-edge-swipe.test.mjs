import assert from 'node:assert/strict';
import test from 'node:test';
import { createClubEdgeSwipe } from '../src/components/club-edge-swipe.ts';

test('opens only after a deliberate single-finger right swipe near the edge', () => {
  const swipe = createClubEdgeSwipe();
  swipe.begin(18, 200, 1);
  assert.equal(swipe.move(26, 202, 1), false);
  assert.equal(swipe.move(38, 204, 1), true);
  assert.equal(swipe.finish(96, 209), true);
  assert.equal(swipe.finish(96, 209), false);
});

test('rejects vertical intent, swipes starting away from the edge and leftward motion', () => {
  const swipe = createClubEdgeSwipe();
  for (const [x, firstX, firstY] of [[18, 21, 220], [95, 140, 202], [18, 3, 201]]) {
    swipe.begin(x, 200, 1);
    assert.equal(swipe.move(firstX, firstY, 1), false);
    assert.equal(swipe.move(260, 201, 1), false);
    assert.equal(swipe.finish(270, 202), false);
  }
});

test('short, turned, cancelled and multi-touch gestures do not open', () => {
  const swipe = createClubEdgeSwipe();
  for (const [x, y, cancel] of [[60, 200, null], [100, 280, null], [100, 201, () => swipe.cancel()], [100, 201, () => swipe.move(85, 204, 2)]]) {
    swipe.begin(18, 200, 1);
    assert.equal(swipe.move(38, 203, 1), true);
    cancel?.();
    assert.equal(swipe.finish(x, y), false);
  }
});
