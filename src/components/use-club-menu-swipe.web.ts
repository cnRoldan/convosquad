import { useEffect, type RefObject } from 'react';
import type { View } from 'react-native';
import { createClubEdgeSwipe } from './club-edge-swipe';

export function useClubMenuSwipe(view: RefObject<View | null>, openMenu: RefObject<(() => void) | null>, enabled: boolean) {
  useEffect(() => {
    const node = view.current as unknown as HTMLElement | null;
    if (!enabled || !node) return;
    const swipe = createClubEdgeSwipe();
    let finger: number | null = null;
    const cancel = () => { finger = null; swipe.cancel(); };
    const start = (event: TouchEvent) => {
      cancel();
      const touch = event.touches[0];
      if (!openMenu.current || !touch || event.touches.length !== 1 ||
        (event.target instanceof Element && event.target.closest('input, textarea, [contenteditable="true"]'))) return;
      finger = touch.identifier;
      swipe.begin(touch.clientX, touch.clientY, 1);
    };
    const move = (event: TouchEvent) => {
      const touch = event.touches[0];
      if (!touch || event.touches.length !== 1 || touch.identifier !== finger) { cancel(); return; }
      if (swipe.move(touch.clientX, touch.clientY, 1) && event.cancelable) event.preventDefault();
    };
    const end = (event: TouchEvent) => {
      const touch = event.changedTouches[0];
      if (touch && touch.identifier === finger && event.touches.length === 0 && swipe.finish(touch.clientX, touch.clientY)) {
        if (event.cancelable) event.preventDefault();
        openMenu.current?.();
      }
      cancel();
    };
    node.addEventListener('touchstart', start, { passive: true });
    node.addEventListener('touchmove', move, { passive: false });
    node.addEventListener('touchend', end, { passive: false });
    node.addEventListener('touchcancel', cancel, { passive: true });
    return () => {
      node.removeEventListener('touchstart', start);
      node.removeEventListener('touchmove', move);
      node.removeEventListener('touchend', end);
      node.removeEventListener('touchcancel', cancel);
    };
  }, [enabled, openMenu, view]);
  return {};
}
