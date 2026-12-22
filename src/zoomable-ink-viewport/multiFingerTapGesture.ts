import { Gesture } from 'react-native-gesture-handler';
import { runOnJS } from 'react-native-reanimated';
import type { SharedValue } from 'react-native-reanimated';
import { STYLUS_POINTER } from './doubleTapZoomGesture';
import { fingersDown, fingersMoved, fingersUp, type MultiFingerTapState } from './multiFingerTap';

type MultiFingerTapParams = {
  enabled: boolean;
  fingerDrawingEnabled: boolean;
  state: SharedValue<MultiFingerTapState>;
  inkInputActive: SharedValue<boolean>;
  isPageTransitioning: SharedValue<boolean>;
  isTouchBlocked: (x: number, y: number) => boolean;
  notifyMultiFingerDoubleTap: (fingers: number) => void;
};

/**
 * Two- and three-finger double taps. The gesture only watches: it never
 * activates, so it cannot delay or cancel drawing, panning, pinching or the
 * one-finger double tap that run alongside it.
 */
export function createMultiFingerTapGesture(params: MultiFingerTapParams) {
  const { enabled, fingerDrawingEnabled, state, inkInputActive, isPageTransitioning, isTouchBlocked,
    notifyMultiFingerDoubleTap } = params;
  return Gesture.Manual()
    .enabled(enabled)
    .onTouchesDown(event => {
      'worklet';
      // In finger-drawing mode the first finger of a tap counts as ink input,
      // so only the timing and travel rules tell a tap from a stroke there.
      const blocked = isPageTransitioning.value || (!fingerDrawingEnabled && inkInputActive.value) ||
        event.changedTouches.some(touch => isTouchBlocked(touch.x, touch.y));
      state.value = fingersDown(state.value, { changed: event.changedTouches.map(({ id, x, y }) => ({ id, x, y })),
        count: event.allTouches.length, stylus: event.pointerType === STYLUS_POINTER, blocked }, Date.now());
    })
    .onTouchesMove(event => {
      'worklet';
      state.value = fingersMoved(state.value, event.changedTouches, event.pointerType === STYLUS_POINTER, Date.now());
    })
    .onTouchesUp((event, stateManager) => {
      'worklet';
      const result = fingersUp(state.value, event.numberOfTouches, Date.now());
      state.value = result.state;
      if (event.numberOfTouches === 0) stateManager.fail();
      if (result.fingers) runOnJS(notifyMultiFingerDoubleTap)(result.fingers);
    });
}
