export const clubTabPaths = ['/home', '/roster', '/call-up', '/competitions', '/analyst'] as const;
export type ClubTabPath = (typeof clubTabPaths)[number];
export type ClubSwipeDirection = 'left' | 'right';
export type ClubSwipeTarget = ClubTabPath | 'menu';

export function clubSwipeTarget(path: ClubTabPath, direction: ClubSwipeDirection): ClubSwipeTarget | undefined {
  const index = clubTabPaths.indexOf(path);
  if (index === 0 && direction === 'right') return 'menu';
  return clubTabPaths[index + (direction === 'right' ? -1 : 1)];
}

// Lock to the initial axis, and don't move until a deliberate single-finger swipe.
const directionSlop = 12;
const distance = 64;
const minimumRatio = 1.6;
type Point = { x: number; y: number };

export function createClubTabSwipe() {
  let start: Point | null = null;
  let claimed: ClubSwipeDirection | null = null;
  function cancel() { start = null; claimed = null; }
  return {
    begin(x: number, y: number, touches: number) {
      cancel();
      if (touches === 1) start = { x, y };
    },
    move(x: number, y: number, touches: number, canSwipe: (direction: ClubSwipeDirection) => boolean) {
      if (touches !== 1) { cancel(); return false; }
      if (!start) return false;
      if (claimed) return true;
      const dx = x - start.x, dy = Math.abs(y - start.y);
      if (Math.max(Math.abs(dx), dy) < directionSlop) return false;
      const direction = dx > 0 ? 'right' : 'left';
      if (Math.abs(dx) >= directionSlop && Math.abs(dx) >= minimumRatio * dy && canSwipe(direction)) {
        claimed = direction;
        return true;
      }
      cancel();
      return false;
    },
    finish(x: number, y: number) {
      const dx = start ? x - start.x : 0, dy = start ? Math.abs(y - start.y) : 0;
      const signed = claimed === 'right' ? dx : -dx;
      const direction = signed >= distance && signed >= minimumRatio * dy ? claimed : null;
      cancel();
      return direction;
    },
    cancel,
  };
}
