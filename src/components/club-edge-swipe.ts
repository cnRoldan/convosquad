// Keep the gesture near the edge; never claim ordinary vertical scrolling.
const edgeWidth = 30;
const directionSlop = 12;
const distance = 64;

type Point = { x: number; y: number };

export function createClubEdgeSwipe() {
  let start: Point | null = null;
  let claimed = false;
  function cancel() { start = null; claimed = false; }
  return {
    begin(x: number, y: number, touches: number) {
      cancel();
      if (touches === 1 && x >= 0 && x <= edgeWidth) start = { x, y };
    },
    move(x: number, y: number, touches: number) {
      if (touches !== 1) { cancel(); return false; }
      if (!start) return false;
      if (claimed) return true;
      const dx = x - start.x, dy = Math.abs(y - start.y);
      if (Math.max(Math.abs(dx), dy) < directionSlop) return false;
      if (dx >= directionSlop && dx >= 1.6 * dy) { claimed = true; return true; }
      cancel();
      return false;
    },
    finish(x: number, y: number) {
      const dx = start ? x - start.x : 0, dy = start ? Math.abs(y - start.y) : 0;
      const open = claimed && dx >= distance && dx >= 1.6 * dy;
      cancel();
      return open;
    },
    cancel,
  };
}
