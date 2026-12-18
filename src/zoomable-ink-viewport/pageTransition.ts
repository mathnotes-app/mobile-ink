import { cancelAnimation, Easing, runOnJS, withDelay, withTiming } from 'react-native-reanimated';
import type { SharedValue } from 'react-native-reanimated';
import { clamp, type TranslationBounds } from './geometry';

const SLIDE_OUT_MS = 170;
const SLIDE_IN_MS = 210;
// Lets the native canvas render the newly shown page while it is still off
// screen, so ink never slides in blank.
const SLIDE_IN_DELAY_MS = 40;

type PageTransitionParams = {
  scale: SharedValue<number>;
  translateX: SharedValue<number>;
  translateY: SharedValue<number>;
  savedScale: SharedValue<number>;
  savedTranslateX: SharedValue<number>;
  savedTranslateY: SharedValue<number>;
  containerWidth: SharedValue<number>;
  pageIndex: SharedValue<number>;
  pageSlideX: SharedValue<number>;
  isPageTransitioning: SharedValue<boolean>;
  pageTransitionToken: SharedValue<number>;
  boundsForPage: (currentScale: number, page: number) => TranslationBounds;
  isHorizontalLocked: (currentScale: number) => boolean;
  syncMotionState: () => void;
  flushTransformChange: () => void;
  notifyPageIndexChange: (pageIndex: number) => void;
};

/**
 * Turns horizontal pages. The current page slides out, the viewport moves to
 * the top of the target page while it is off screen, and the target slides in
 * from the opposite side. Only a visual offset animates; the reported
 * transform jumps once, so native ink re-renders once per page turn.
 */
export function createPageTransition(params: PageTransitionParams) {
  const {
    scale, translateX, translateY, savedScale, savedTranslateX, savedTranslateY, containerWidth,
    pageIndex, pageSlideX, isPageTransitioning, pageTransitionToken,
    boundsForPage, isHorizontalLocked, syncMotionState, flushTransformChange, notifyPageIndexChange,
  } = params;

  {
    const land = (target: number, translateYOverride: number | null) => {
      'worklet';
      pageIndex.value = target;
      const currentScale = scale.value;
      const bounds = boundsForPage(currentScale, target);
      translateY.value = translateYOverride === null
        ? bounds.maxY
        : clamp(translateYOverride, bounds.minY, bounds.maxY);
      translateX.value = isHorizontalLocked(currentScale) ? 0 : clamp(translateX.value, bounds.minX, bounds.maxX);
      savedScale.value = currentScale;
      savedTranslateX.value = translateX.value;
      savedTranslateY.value = translateY.value;
      // Publish the jump immediately; the throttled reaction may skip it.
      flushTransformChange();
      runOnJS(notifyPageIndexChange)(target);
    };

    /**
     * @param direction 1 when the target follows the current page.
     * @param translateYOverride Vertical position within the target page, or
     *   null for its top.
     */
    const turnToPage = (target: number, direction: 1 | -1, animated: boolean, translateYOverride: number | null) => {
      'worklet';
      const token = pageTransitionToken.value + 1;
      pageTransitionToken.value = token;
      cancelAnimation(pageSlideX);
      const width = containerWidth.value;
      if (!animated || !(width > 0)) {
        pageSlideX.value = 0;
        land(target, translateYOverride);
        isPageTransitioning.value = false;
        syncMotionState();
        return;
      }
      isPageTransitioning.value = true;
      syncMotionState();
      const easing = Easing.out(Easing.cubic);
      pageSlideX.value = withTiming(-direction * width, { duration: SLIDE_OUT_MS, easing }, () => {
        'worklet';
        if (pageTransitionToken.value !== token) return;
        land(target, translateYOverride);
        pageSlideX.value = direction * width;
        pageSlideX.value = withDelay(SLIDE_IN_DELAY_MS, withTiming(0, { duration: SLIDE_IN_MS, easing }, () => {
          'worklet';
          if (pageTransitionToken.value !== token) return;
          isPageTransitioning.value = false;
          syncMotionState();
        }));
      });
    };

    /** Returns a released drag to the current page. */
    const settlePageSlide = () => {
      'worklet';
      if (isPageTransitioning.value || pageSlideX.value === 0) return;
      const token = pageTransitionToken.value + 1;
      pageTransitionToken.value = token;
      isPageTransitioning.value = true;
      syncMotionState();
      pageSlideX.value = withTiming(0, { duration: SLIDE_IN_MS, easing: Easing.out(Easing.cubic) }, () => {
        'worklet';
        if (pageTransitionToken.value !== token) return;
        isPageTransitioning.value = false;
        syncMotionState();
      });
    };

    return { turnToPage, settlePageSlide };
  }
}
