import { useMemo, type RefObject } from 'react';
import { PanResponder, type View } from 'react-native';
import { createClubMenuSwipe } from './club-menu-swipe';

export function useClubMenuSwipe(_view: RefObject<View | null>, openMenu: RefObject<(() => void) | null>, enabled: boolean) {
  return useMemo(() => {
    if (!enabled) return {};
    const swipe = createClubMenuSwipe();
    return PanResponder.create({
      onStartShouldSetPanResponderCapture: ({ nativeEvent: e }) => {
        if (openMenu.current) swipe.begin(e.pageX, e.pageY, e.touches.length);
        return false;
      },
      onMoveShouldSetPanResponderCapture: ({ nativeEvent: e }) =>
        Boolean(openMenu.current) && swipe.move(e.pageX, e.pageY, e.touches.length),
      onPanResponderStart: ({ nativeEvent: e }) => { if (e.touches.length !== 1) swipe.cancel(); },
      onPanResponderMove: ({ nativeEvent: e }) => { if (e.touches.length !== 1) swipe.cancel(); },
      onPanResponderRelease: ({ nativeEvent: e }) => {
        if (swipe.finish(e.pageX, e.pageY)) openMenu.current?.();
      },
      onPanResponderReject: swipe.cancel,
      onPanResponderTerminate: swipe.cancel,
    }).panHandlers;
  }, [enabled, openMenu]);
}
