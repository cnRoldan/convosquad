import assert from 'node:assert/strict';
import test from 'node:test';
import { createClubMenuSwipe } from '../src/components/club-menu-swipe.ts';

test('opens after a deliberate single-finger right swipe regardless of its starting x', () => {
  const swipe = createClubMenuSwipe();
  for (const x of [18, 110, 220]) {
    swipe.begin(x, 200, 1);
    assert.equal(swipe.move(x + 8, 202, 1), false);
    assert.equal(swipe.move(x + 20, 204, 1), true);
    assert.equal(swipe.finish(x + 78, 209), true);
    assert.equal(swipe.finish(x + 78, 209), false);
  }
});

test('rejects vertical intent and leftward motion even if they turn later', () => {
  const swipe = createClubMenuSwipe();
  for (const [x, firstX, firstY] of [[145, 148, 220], [145, 119, 201]]) {
    swipe.begin(x, 200, 1);
    assert.equal(swipe.move(firstX, firstY, 1), false);
    assert.equal(swipe.move(260, 201, 1), false);
    assert.equal(swipe.finish(270, 202), false);
  }
});

test('short, turned, cancelled and multi-touch gestures do not open', () => {
  const swipe = createClubMenuSwipe();
  for (const [x, y, cancel] of [[60, 200, null], [100, 280, null], [100, 201, () => swipe.cancel()], [100, 201, () => swipe.move(85, 204, 2)]]) {
    swipe.begin(18, 200, 1);
    assert.equal(swipe.move(38, 203, 1), true);
    cancel?.();
    assert.equal(swipe.finish(x, y), false);
  }
});
