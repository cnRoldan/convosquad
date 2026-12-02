import assert from 'node:assert/strict';
import test from 'node:test';
import { clubSwipeTarget, clubTabPaths, createClubTabSwipe } from '../src/components/club-menu-swipe.ts';

const allow = () => true;
test('uses visible tab order and opens the menu only to the right of Inicio', () => {
  for (const [index, path] of clubTabPaths.entries()) {
    assert.equal(clubSwipeTarget(path, 'right'), index === 0 ? 'menu' : clubTabPaths[index-1]);
    assert.equal(clubSwipeTarget(path, 'left'), clubTabPaths[index+1]);
  }
});

test('accepts a deliberate swipe in either direction and works near the screen edge', () => {
  const swipe = createClubTabSwipe();
  for (const [x, sign] of [[1, 1],[110, 1],[220, 1],[318, -1],[220, -1]]) {
    swipe.begin(x, 200, 1);
    assert.equal(swipe.move(x + 8*sign, 202, 1, allow), false);
    assert.equal(swipe.move(x + 20*sign, 204, 1, allow), true);
    assert.equal(swipe.finish(x + 78*sign, 209), sign===1?'right':'left');
    assert.equal(swipe.finish(x + 78*sign, 209), null);
  }
});

test('rejects vertical intent or a direction with no destination even if they turn later', () => {
  const swipe = createClubTabSwipe();
  for (const [x, firstX, firstY] of [[145, 148, 220], [145, 119, 201]]) {
    swipe.begin(x, 200, 1);
    const rightOnly = dir=>dir==='right';
    assert.equal(swipe.move(firstX, firstY, 1, rightOnly), false);
    assert.equal(swipe.move(260, 201, 1, rightOnly), false);
    assert.equal(swipe.finish(270, 202), null);
  }
});

test('short, turned, reversed, cancelled and multi-touch gestures do not navigate', () => {
  const swipe = createClubTabSwipe();
  for (const [x, y, cancel] of [[60, 200, null], [100, 280, null], [-70, 200, null], [100, 201, () => swipe.cancel()], [100, 201, () => swipe.move(85, 204, 2, allow)]]) {
    swipe.begin(18, 200, 1);
    assert.equal(swipe.move(38, 203, 1, allow), true);
    cancel?.();
    assert.equal(swipe.finish(x, y), null);
  }
});
