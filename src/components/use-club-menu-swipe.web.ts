import { useEffect, useMemo, type RefObject } from 'react';
import type { ScrollView, View } from 'react-native';
import { createClubTabSwipe, type ClubSwipeDirection } from './club-menu-swipe';

function ownHorizontalGesture(target: Element, root: HTMLElement) {
  if (target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="slider"], [role="dialog"]')) return true;
  for (let element: Element | null = target; element && element !== root; element = element.parentElement) {
    if (element.scrollWidth > element.clientWidth + 1 && /^(auto|scroll|overlay)$/.test(getComputedStyle(element).overflowX)) return true;
  }
  return false;
}

// Keep browser styles and pointer capture scoped to the mounted screen.
function bindClubSwipe(
  node: HTMLElement, scroller: HTMLElement | null | undefined, swipe: ReturnType<typeof createClubTabSwipe>,
  canSwipe: (direction: ClubSwipeDirection) => boolean, onSwipe: (direction: ClubSwipeDirection) => void,
) {
  const html = document.documentElement;
  // Prevent browser overscroll history navigation when supported. Reserve x
  // on the main scroller, not on nested horizontal scrollers such as VPG.
  const originalOverscroll = html.style.overscrollBehaviorX;
  const originalTouchAction = node.style.touchAction;
  const originalScrollTouchAction = scroller?.style.touchAction;
  html.style.overscrollBehaviorX = 'none';
  node.style.touchAction = 'pan-y pinch-zoom';
  if (scroller) scroller.style.touchAction = 'pan-y pinch-zoom';
  let finger: number | null = null;
  const cancel = () => {
    if (finger !== null && node.hasPointerCapture?.(finger)) node.releasePointerCapture(finger);
    finger = null;
    swipe.cancel();
  };
  const start = (event: PointerEvent) => {
    if (event.pointerType !== 'touch') return;
    cancel();
    if (!event.isPrimary || !(event.target instanceof Element) || !node.contains(event.target) ||
      ownHorizontalGesture(event.target, node)) return;
    finger = event.pointerId;
    swipe.begin(event.clientX, event.clientY, 1);
  };
  const move = (event: PointerEvent) => {
    if (event.pointerId !== finger || !swipe.move(event.clientX, event.clientY, 1, canSwipe)) return;
    // Keep tracking if a live refresh replaces the touched child during the drag.
    if (node.setPointerCapture && !node.hasPointerCapture(event.pointerId)) node.setPointerCapture(event.pointerId);
    if (event.cancelable) event.preventDefault();
  };
  const end = (event: PointerEvent) => {
    if (event.pointerId !== finger) return;
    const direction = swipe.finish(event.clientX, event.clientY);
    cancel();
    if (direction) {
      if (event.cancelable) event.preventDefault();
      onSwipe(direction);
    }
  };
  const interrupted = (event: PointerEvent) => { if (event.pointerId === finger) cancel(); };
  document.addEventListener('pointerdown', start, true);
  document.addEventListener('pointermove', move, true);
  document.addEventListener('pointerup', end, true);
  document.addEventListener('pointercancel', interrupted, true);
  return () => {
    cancel();
    document.removeEventListener('pointerdown', start, true);
    document.removeEventListener('pointermove', move, true);
    document.removeEventListener('pointerup', end, true);
    document.removeEventListener('pointercancel', interrupted, true);
    html.style.overscrollBehaviorX = originalOverscroll;
    node.style.touchAction = originalTouchAction;
    if (scroller && originalScrollTouchAction !== undefined) scroller.style.touchAction = originalScrollTouchAction;
  };
}

export function useClubMenuSwipe(
  view: RefObject<View | null>, scroll: RefObject<ScrollView | null>,
  enabled: boolean, canSwipe: (direction: ClubSwipeDirection) => boolean, onSwipe: (direction: ClubSwipeDirection) => void,
) {
  const swipe = useMemo(() => createClubTabSwipe(), []);
  useEffect(() => {
    const node = view.current as unknown as HTMLElement | null;
    if (!enabled || !node) return;
    const scroller = scroll.current?.getScrollableNode() as unknown as HTMLElement | null | undefined;
    return bindClubSwipe(node, scroller, swipe, canSwipe, onSwipe);
  }, [enabled, canSwipe, onSwipe, view, scroll, swipe]);
  return { handlers: {}, cancel: swipe.cancel };
}
