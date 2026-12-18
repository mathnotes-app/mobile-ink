import { Gesture } from 'react-native-gesture-handler';
import { runOnJS } from 'react-native-reanimated';
import type { SharedValue } from 'react-native-reanimated';
import { clamp, type TranslationBounds } from './geometry';
import { resolveDoubleTapZoom } from './zoomTargets';

// RNGH PointerType.STYLUS.
export const STYLUS_POINTER = 1;
const DOUBLE_TAP_MAX_DELAY_MS = 260;
const DOUBLE_TAP_MAX_DISTANCE = 24;

type DoubleTapZoomParams = {
  enabled: boolean;
  zoomFactor: number;
  maxScale: number;
  scale: SharedValue<number>;
  translateX: SharedValue<number>;
  translateY: SharedValue<number>;
  containerWidth: SharedValue<number>;
  containerHeight: SharedValue<number>;
  fitScale: SharedValue<number>;
  inkInputActive: SharedValue<boolean>;
  isPageTransitioning: SharedValue<boolean>;
  isTouchBlocked: (x: number, y: number) => boolean;
  boundsFor: (currentScale: number) => TranslationBounds;
  isHorizontalLocked: (currentScale: number) => boolean;
  notifyZoomTarget: (scale: number, translateX: number, translateY: number) => void;
};

/**
 * Finger double tap toggling between fit and a zoomed view. Stylus touches,
 * touches on host overlays, active ink input and page turns all fail the
 * gesture so it can never steal a stroke, a selection or an image tap.
 */
export function createDoubleTapZoomGesture(params: DoubleTapZoomParams) {
  const {
    enabled, zoomFactor, maxScale, scale, translateX, translateY, containerWidth, containerHeight,
    fitScale, inkInputActive, isPageTransitioning, isTouchBlocked, boundsFor, isHorizontalLocked, notifyZoomTarget,
  } = params;
  return Gesture.Tap()
    .enabled(enabled)
    .numberOfTaps(2)
    .maxDelay(DOUBLE_TAP_MAX_DELAY_MS)
    .maxDistance(DOUBLE_TAP_MAX_DISTANCE)
    .onTouchesDown((event, stateManager) => {
      'worklet';
      const touch = event.allTouches[0];
      if (event.pointerType === STYLUS_POINTER || event.numberOfTouches > 1 || inkInputActive.value ||
          isPageTransitioning.value || (touch && isTouchBlocked(touch.x, touch.y))) {
        stateManager.fail();
      }
    })
    .onEnd((event, success) => {
      'worklet';
      if (!success || inkInputActive.value || isPageTransitioning.value) return;
      const target = resolveDoubleTapZoom(scale.value, translateX.value, translateY.value, event.x, event.y,
        containerWidth.value, containerHeight.value, fitScale.value, zoomFactor, maxScale);
      if (!target) return;
      const bounds = boundsFor(target.scale);
      const nextX = isHorizontalLocked(target.scale) ? 0 : clamp(target.translateX, bounds.minX, bounds.maxX);
      const nextY = clamp(target.translateY, bounds.minY, bounds.maxY);
      runOnJS(notifyZoomTarget)(target.scale, nextX, nextY);
    });
}
