import { useEffect, type RefObject } from 'react';
import type { ScrollView } from 'react-native';

const pullDistance = 72;

export function useWebPullToRefresh(scroll: RefObject<ScrollView | null>, refresh: (() => void) | undefined, refreshing: boolean) {
  useEffect(() => {
    const node = scroll.current?.getScrollableNode() as HTMLElement | null | undefined;
    if (!node || !refresh) return;
    const target = node;
    const originalOverscroll = target.style.overscrollBehaviorY;
    target.style.overscrollBehaviorY = 'contain';
    let start: { x: number; y: number; id: number } | undefined;

    function begin(event: TouchEvent) {
      const touch = event.touches[0];
      start = touch && event.touches.length === 1 && target.scrollTop <= 0
        ? { x: touch.clientX, y: touch.clientY, id: touch.identifier } : undefined;
    }
    function cancel() { start = undefined; }
    function end(event: TouchEvent) {
      const initial = start;
      cancel();
      if (!initial || refreshing || event.touches.length || target.scrollTop > 1) return;
      const touch = event.changedTouches[0];
      if (!touch || touch.identifier !== initial.id) return;
      const down = touch.clientY - initial.y;
      if (down >= pullDistance && down > Math.abs(touch.clientX - initial.x) * 1.5) refresh?.();
    }

    target.addEventListener('touchstart', begin, { passive: true });
    target.addEventListener('touchend', end, { passive: true });
    target.addEventListener('touchcancel', cancel, { passive: true });
    return () => {
      target.style.overscrollBehaviorY = originalOverscroll;
      target.removeEventListener('touchstart', begin);
      target.removeEventListener('touchend', end);
      target.removeEventListener('touchcancel', cancel);
    };
  }, [scroll, refresh, refreshing]);
}
