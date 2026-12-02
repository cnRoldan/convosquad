import { useMemo, type RefObject } from 'react';
import { PanResponder, type ScrollView, type View } from 'react-native';
import { createClubTabSwipe, type ClubSwipeDirection } from './club-menu-swipe';

export function useClubMenuSwipe(
  _view: RefObject<View | null>, _scroll: RefObject<ScrollView | null>,
  enabled: boolean, canSwipe: (direction: ClubSwipeDirection) => boolean, onSwipe: (direction: ClubSwipeDirection) => void,
) {
  return useMemo(() => {
    const swipe = createClubTabSwipe();
    if (!enabled) return { handlers: {}, cancel: swipe.cancel };
    return {
      cancel: swipe.cancel,
      handlers: PanResponder.create({
        onStartShouldSetPanResponderCapture: ({ nativeEvent: e }) => {
          swipe.begin(e.pageX, e.pageY, e.touches.length);
          return false;
        },
        onMoveShouldSetPanResponderCapture: ({ nativeEvent: e }) =>
          swipe.move(e.pageX, e.pageY, e.touches.length, canSwipe),
        onPanResponderStart: ({ nativeEvent: e }) => { if (e.touches.length !== 1) swipe.cancel(); },
        onPanResponderMove: ({ nativeEvent: e }) => { if (e.touches.length !== 1) swipe.cancel(); },
        onPanResponderRelease: ({ nativeEvent: e }) => {
          const direction = swipe.finish(e.pageX, e.pageY);
          if (direction) onSwipe(direction);
        },
        onPanResponderReject: swipe.cancel,
        onPanResponderTerminate: swipe.cancel,
      }).panHandlers,
    };
  }, [enabled, canSwipe, onSwipe]);
}
