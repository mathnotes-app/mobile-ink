import React, { forwardRef, useImperativeHandle, useCallback, useMemo } from 'react';
import { StyleSheet, View, LayoutChangeEvent } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  runOnUI,
  useAnimatedStyle,
  useSharedValue,
} from 'react-native-reanimated';
import type {
  TouchExclusionRect,
  ZoomableInkViewportProps,
  ZoomableInkViewportRef,
} from './zoomable-ink-viewport/types';
import {
  clamp,
  getTranslationBounds,
  shouldLockHorizontalTranslation as shouldLockHorizontalTranslationForLayout,
} from './zoomable-ink-viewport/geometry';
import {
  getPageBandTranslationBounds,
  pageIndexAtViewportCenter,
} from './zoomable-ink-viewport/pagedNavigation';
import {
  DEFAULT_DOUBLE_TAP_ZOOM_FACTOR,
  resolveCenteredZoom,
  resolveFitScale,
} from './zoomable-ink-viewport/zoomTargets';
import { PageBandMasks } from './zoomable-ink-viewport/PageBandMasks';
import { useViewportTransition } from './zoomable-ink-viewport/useViewportTransition';
import { useZoomableViewportGestures } from './zoomable-ink-viewport/useZoomableViewportGestures';

export type {
  InkPageDirection,
  TouchExclusionRect,
  ZoomableInkViewportProps,
  ZoomableInkViewportRef,
} from './zoomable-ink-viewport/types';

const DEFAULT_PAGE_BACKDROP_COLOR = '#F4F6F8';

/**
 * ZoomableInkViewport - Wraps content with pinch-to-zoom and pan gestures
 *
 * Behavior varies by drawing mode:
 * - Finger mode (fingerDrawingEnabled=true):
 *     Two-finger pinch to zoom, two-finger pan. Single finger draws.
 * - Pencil mode (fingerDrawingEnabled=false):
 *     Two-finger pinch to zoom, one-or-two-finger pan (center area only).
 *     Edge-zone finger touches fall through to page swipe. Stylus draws.
 */
const ZoomableInkViewport = forwardRef<ZoomableInkViewportRef, ZoomableInkViewportProps>(
  (props, ref) => {
    const {
      children,
      style,
      testID = 'ink-viewport',
      minScale = 1,
      maxScale = 5,
      initialScale = 1,
      enabled = true,
      onZoomChange,
      onGestureStateChange,
      onMotionStateChange,
      contentWidth = 0,
      contentHeight = 0,
      contentPadding = 0,
      isLandscape = false,
      fingerDrawingEnabled = true,
      edgeExclusionWidth = 0,
      viewportRef,
      blockedTouchRects = [],
      enableMomentumScroll = false,
      panEnabled = true,
      singleFingerPanBlocked = false,
      lockHorizontalPanNearFit = false,
      onTransformChange,
      transformNotificationMinIntervalMs = 16,
      onContentTap,
      fitContentToWidth = false,
      onPullPage,
      pageDirection = 'vertical',
      pageHeight = 0,
      pageCount = 0,
      onPageIndexChange,
      pageBackdropColor = DEFAULT_PAGE_BACKDROP_COLOR,
      doubleTapZoomEnabled = false,
      doubleTapZoomFactor = DEFAULT_DOUBLE_TAP_ZOOM_FACTOR,
    } = props;
    const paged = pageDirection === 'horizontal' && pageHeight > 0 && pageCount > 0;

    // Layout dimensions
    const containerWidth = useSharedValue(0);
    const containerHeight = useSharedValue(0);

    // Content dimensions (from props, stored as shared values for worklets)
    const contentW = useSharedValue(contentWidth);
    const contentH = useSharedValue(contentHeight);
    const contentPad = useSharedValue(contentPadding);
    const isLandscapeMode = useSharedValue(isLandscape);
    const lockHorizontalPanNearFitValue = useSharedValue(lockHorizontalPanNearFit);
    const blockedRects = useSharedValue<TouchExclusionRect[]>(blockedTouchRects);

    // Update content dimensions when props change
    React.useEffect(() => {
      contentW.value = contentWidth;
      contentH.value = contentHeight;
      contentPad.value = contentPadding;
      isLandscapeMode.value = isLandscape;
      // Note: Initial positioning is handled by CSS (flex-start in landscape, center in portrait)
      // translateY starts at 0 and user can pan to see more content
    }, [contentWidth, contentHeight, contentW, contentH, contentPadding, contentPad, isLandscape, isLandscapeMode]);

    React.useEffect(() => {
      blockedRects.value = blockedTouchRects;
    }, [blockedRects, blockedTouchRects]);

    React.useEffect(() => {
      lockHorizontalPanNearFitValue.value = lockHorizontalPanNearFit;
    }, [lockHorizontalPanNearFit, lockHorizontalPanNearFitValue]);

    // Transform state
    const startingScale = Math.min(maxScale, Math.max(minScale,
      Number.isFinite(initialScale) ? initialScale : 1));
    const scale = useSharedValue(startingScale);
    const translateX = useSharedValue(0);
    const translateY = useSharedValue(0);

    // Horizontal paging state. pageSlideX is a visual offset only; it never
    // reaches transform notifications, so native ink is not re-rendered while
    // a page is dragged or slides.
    const pagedMode = useSharedValue(paged);
    const pageIndex = useSharedValue(0);
    const pageHeightValue = useSharedValue(pageHeight);
    const pageCountValue = useSharedValue(pageCount);
    const pageSlideX = useSharedValue(0);
    const isPageTransitioning = useSharedValue(false);
    const pageTransitionToken = useSharedValue(0);
    const pageSwipeAxis = useSharedValue(0);
    const pageSwipeOriginX = useSharedValue(0);
    const pullDistance = useSharedValue(0);
    const fitScale = useSharedValue(resolveFitScale(fitContentToWidth, 0, contentWidth, isLandscape, minScale, maxScale));
    const inkInputActive = useSharedValue(false);

    // Saved state for gesture continuity
    const savedScale = useSharedValue(startingScale);
    const savedTranslateX = useSharedValue(0);
    const savedTranslateY = useSharedValue(0);

    // Focal point for pinch, captured at gesture start.
    // event.focalX/focalY are in screen (GestureDetector view) coords --
    // the GestureDetector wraps a stable, untransformed wrapper, so
    // RNGH does NOT apply an inverse content transform here.
    // Treating these as content coords gives wrong math whenever
    // translateX/Y is non-zero.
    const focalX = useSharedValue(0);
    const focalY = useSharedValue(0);

    // Track if we're currently gesturing (for blocking canvas)
    const isGesturingRef = useSharedValue(false);

    // Track if pinch is *actively scaling* (not just "fingers down").
    // Pan yields to pinch only while the scale is changing this frame
    // -- otherwise a 2-finger drag after a zoom would be permanently
    // suppressed because pinch's onEnd never fires until the fingers
    // lift. We update this every pinch.onUpdate based on the per-frame
    // delta of event.scale.
    const isPinchActive = useSharedValue(false);
    const lastPinchEventScale = useSharedValue(1);
    // Per-frame translation deltas for pan: RNGH gives us cumulative
    // translationX since gesture start, but we need per-frame delta so
    // we don't undo pinch's focal-point translateX adjustments.
    const lastPanTranslationX = useSharedValue(0);
    const lastPanTranslationY = useSharedValue(0);
    const isDecayingX = useSharedValue(false);
    const isDecayingY = useSharedValue(false);
    const isClampingX = useSharedValue(false);
    const isClampingY = useSharedValue(false);
    const isMotionActive = useSharedValue(false);
    const lastTransformNotificationTs = useSharedValue(0);

    const isHorizontalLocked = useCallback((currentScale: number) => shouldLockHorizontalTranslationForLayout(
      currentScale, contentWidth, containerWidth.value, lockHorizontalPanNearFit, isLandscape),
    [containerWidth, contentWidth, isLandscape, lockHorizontalPanNearFit]);

    const bandBounds = useCallback((currentScale: number, page: number, width: number, height: number) =>
      getPageBandTranslationBounds(currentScale, width, height, contentWidth, contentPadding, page, pageHeight),
    [contentPadding, contentWidth, pageHeight]);

    const handleLayout = useCallback((event: LayoutChangeEvent) => {
      const { width, height } = event.nativeEvent.layout;
      const prevWidth = containerWidth.value;
      const prevHeight = containerHeight.value;
      containerWidth.value = width;
      containerHeight.value = height;
      fitScale.value = resolveFitScale(fitContentToWidth, width, contentWidth, isLandscape, minScale, maxScale);

      // On orientation change, reset pan/zoom to defaults. A software keyboard
      // can shrink the viewport height by several hundred pixels too, but it
      // does not rotate the viewport: its width stays stable. Treating that as
      // an orientation change recenters the document and hides the active text
      // box behind the keyboard.
      const isOrientationChange =
        prevWidth > 0 &&
        prevHeight > 0 &&
        Math.abs(width - prevWidth) > 200 &&
        Math.abs(height - prevHeight) > 200;
      const layoutFit = fitContentToWidth && width > contentWidth && contentWidth > 0 && isLandscape
        ? Math.min(maxScale, width / contentWidth) : startingScale;
      if (fitContentToWidth && ((!prevWidth && layoutFit !== startingScale) || isOrientationChange)) {
        // Fit the content width and keep the same content at the top edge.
        const oldTop = (contentPadding - prevHeight / 2) * (1 - scale.value);
        const nextTop = (contentPadding - height / 2) * (1 - layoutFit);
        translateX.value = 0;
        translateY.value = nextTop + (prevHeight ? (translateY.value - oldTop) * layoutFit / scale.value : 0);
        scale.value = layoutFit;
      } else if (isOrientationChange) {
        // Reset to initial state - CSS handles positioning (flex-start in landscape, center in portrait)
        translateX.value = 0;
        translateY.value = 0;
        scale.value = 1;
      } else {
        return;
      }
      if (pagedMode.value) {
        const bounds = bandBounds(scale.value, pageIndex.value, width, height);
        translateY.value = isOrientationChange && !fitContentToWidth
          ? bounds.maxY : clamp(translateY.value, bounds.minY, bounds.maxY);
      }
      savedTranslateX.value = translateX.value;
      savedTranslateY.value = translateY.value;
      savedScale.value = scale.value;
    }, [bandBounds, contentPadding, contentWidth, fitContentToWidth, fitScale, isLandscape, maxScale, minScale,
      pagedMode, pageIndex, startingScale, containerWidth, containerHeight, translateX, translateY,
      savedTranslateX, savedTranslateY, scale, savedScale]);

    React.useEffect(() => {
      fitScale.value = resolveFitScale(fitContentToWidth, containerWidth.value, contentWidth, isLandscape, minScale, maxScale);
    }, [containerWidth, contentWidth, fitContentToWidth, fitScale, isLandscape, maxScale, minScale]);

    const applyTransition = useViewportTransition({
      scale, translateX, translateY, savedScale, savedTranslateX, savedTranslateY,
      containerWidth, containerHeight, isGesturingRef, isDecayingX, isDecayingY,
      isClampingX, isClampingY, isMotionActive,
    }, onMotionStateChange, onTransformChange);

    const applyZoomTarget = useCallback((nextScale: number, nextTranslateX: number, nextTranslateY: number) => {
      applyTransition({ scale: nextScale, translateX: nextTranslateX, translateY: nextTranslateY }, true);
      onZoomChange?.(nextScale);
    }, [applyTransition, onZoomChange]);

    const viewportGestures = useZoomableViewportGestures({
      enabled,
      minScale,
      maxScale,
      onZoomChange,
      onGestureStateChange,
      onMotionStateChange,
      fingerDrawingEnabled,
      edgeExclusionWidth,
      enableMomentumScroll,
      panEnabled,
      singleFingerPanBlocked,
      onTransformChange,
      transformNotificationMinIntervalMs,
      onContentTap,
      onPageIndexChange,
      onPullPage,
      applyZoomTarget,
      doubleTapZoomEnabled,
      doubleTapZoomFactor,
      containerWidth,
      containerHeight,
      contentW,
      contentH,
      contentPad,
      isLandscapeMode,
      lockHorizontalPanNearFitValue,
      blockedRects,
      scale,
      translateX,
      translateY,
      savedScale,
      savedTranslateX,
      savedTranslateY,
      focalX,
      focalY,
      isGesturingRef,
      isPinchActive,
      lastPinchEventScale,
      lastPanTranslationX,
      lastPanTranslationY,
      isDecayingX,
      isDecayingY,
      isClampingX,
      isClampingY,
      isMotionActive,
      lastTransformNotificationTs,
      pagedMode,
      pageIndex,
      pageHeightValue,
      pageCountValue,
      pageSlideX,
      isPageTransitioning,
      pageTransitionToken,
      pageSwipeAxis,
      pageSwipeOriginX,
      pullDistance,
      fitScale,
      inkInputActive,
    });
    const { gesture: composedGesture, pageTransition } = viewportGestures;

    // Entering horizontal paging shows the page at the viewport center; page
    // count changes keep the shown page in range.
    React.useEffect(() => {
      const wasPaged = pagedMode.value;
      pagedMode.value = paged;
      pageHeightValue.value = pageHeight;
      pageCountValue.value = pageCount;
      if (!paged) {
        pageSlideX.value = 0;
        return;
      }
      const lastPage = Math.max(0, pageCount - 1);
      const target = wasPaged
        ? Math.min(pageIndex.value, lastPage)
        : pageIndexAtViewportCenter(scale.value, translateX.value, translateY.value, containerWidth.value,
          containerHeight.value, contentPadding, pageHeight, pageCount);
      if (wasPaged && target === pageIndex.value) return;
      const currentTranslateY = translateY.value;
      runOnUI(pageTransition.turnToPage)(target, -1, false, wasPaged ? null : currentTranslateY);
      // pageTransition is recreated each render; the shared values it drives are stable.
    }, [paged, pageHeight, pageCount, contentPadding]);

    // Reset returns to 1x at the document top, or at the shown page's top in
    // horizontal paging, where the document top belongs to another page.
    const resetTarget = useCallback(() => ({
      scale: 1,
      translateX: 0,
      translateY: paged ? bandBounds(1, pageIndex.value, containerWidth.value, containerHeight.value).maxY : 0,
    }), [bandBounds, containerHeight, containerWidth, pageIndex, paged]);
    const resetZoom = useCallback(() => {
      applyTransition(resetTarget(), false);
    }, [applyTransition, resetTarget]);
    const resetZoomAnimated = useCallback(() => {
      applyTransition(resetTarget(), true);
    }, [applyTransition, resetTarget]);

    const contentFrameStyle = useMemo(() => ({
      height: Math.max(0, contentHeight + contentPadding * 2),
    }), [contentHeight, contentPadding]);

    const isZoomed = useCallback(() => {
      return scale.value > 1.05;
    }, [scale]);

    useImperativeHandle(ref, () => ({
      resetZoom,
      resetZoomAnimated,
      isZoomed,
      getScale: () => scale.value,
      getTransform: () => ({
        scale: scale.value,
        translateX: translateX.value,
        translateY: translateY.value,
        containerWidth: containerWidth.value,
        containerHeight: containerHeight.value,
      }),
      setTransform: ({ scale: nextScale, translateX: nextTranslateX, translateY: nextTranslateY, animated = false,
        pageIndex: requestedPage }) => {
        const resolvedScale = nextScale ?? scale.value;
        const shouldLockResolvedX = isHorizontalLocked(resolvedScale);
        let resolvedTranslateX =
          shouldLockResolvedX
            ? 0
            : nextTranslateX ?? translateX.value;
        let resolvedTranslateY = nextTranslateY ?? translateY.value;

        if (paged) {
          const width = containerWidth.value;
          const height = containerHeight.value;
          const target = clamp(Math.round(requestedPage ?? pageIndexAtViewportCenter(resolvedScale,
            resolvedTranslateX, resolvedTranslateY, width, height, contentPadding, pageHeight, pageCount)), 0, pageCount - 1);
          const bounds = bandBounds(resolvedScale, target, width, height);
          resolvedTranslateY = clamp(resolvedTranslateY, bounds.minY, bounds.maxY);
          if (!shouldLockResolvedX) resolvedTranslateX = clamp(resolvedTranslateX, bounds.minX, bounds.maxX);
          if (target !== pageIndex.value) {
            // Scale first so the page turn lands on the requested position.
            applyTransition({ scale: resolvedScale, translateX: resolvedTranslateX, translateY: translateY.value }, false);
            runOnUI(pageTransition.turnToPage)(target, target > pageIndex.value ? 1 : -1, animated, resolvedTranslateY);
            return;
          }
        }

        applyTransition({
          scale: resolvedScale, translateX: resolvedTranslateX, translateY: resolvedTranslateY,
        }, animated);
      },
      getFitScale: () => fitScale.value,
      zoomTo: (requested, options) => {
        const animated = options?.animated ?? true;
        const target = requested === 'fit'
          ? fitScale.value
          : clamp(Number.isFinite(requested) ? requested : scale.value, minScale, maxScale);
        const width = containerWidth.value;
        const height = containerHeight.value;
        const zoom = resolveCenteredZoom(scale.value, translateX.value, translateY.value, target, width, height);
        const bounds = paged
          ? bandBounds(target, pageIndex.value, width, height)
          : getTranslationBounds(target, width, height, contentWidth, contentHeight, contentPadding, isLandscape);
        applyTransition({
          scale: target,
          translateX: isHorizontalLocked(target) ? 0 : clamp(zoom.translateX, bounds.minX, bounds.maxX),
          translateY: clamp(zoom.translateY, bounds.minY, bounds.maxY),
        }, animated);
        onZoomChange?.(target);
      },
      getPageIndex: () => pageIndex.value,
      setInkInputActive: (active: boolean) => {
        inkInputActive.value = active;
      },
    }), [resetZoom, resetZoomAnimated, isZoomed, scale, translateX, translateY, containerWidth, containerHeight,
      isHorizontalLocked, paged, contentPadding, pageHeight, pageCount, bandBounds, pageIndex, applyTransition,
      pageTransition, fitScale, minScale, maxScale, contentWidth, contentHeight, isLandscape, applyZoomTarget,
      inkInputActive, onZoomChange]);

    const animatedStyle = useAnimatedStyle(() => {
      return {
        transformOrigin: [
          containerWidth.value / 2,
          containerHeight.value / 2,
          0,
        ],
        transform: [
          { translateX: translateX.value + pageSlideX.value },
          { translateY: translateY.value },
          { scale: scale.value },
        ],
      };
    });

    // When disabled, render without gesture handling
    if (!enabled) {
      return (
        <View testID={testID} style={[styles.container, style]} onLayout={handleLayout}>
          <View style={contentFrameStyle}>
            {children}
          </View>
        </View>
      );
    }

    // Attach the gesture handler to an untransformed wrapper, and transform an
    // inner view. Pinch focal coordinates are then measured in stable viewport
    // coordinates instead of a view whose own transform is changing every frame.
    return (
      <View testID={testID} ref={viewportRef} style={[styles.clipContainer, style]} collapsable={false}>
        <GestureDetector gesture={composedGesture}>
          <View style={styles.container} onLayout={handleLayout}>
            <Animated.View
              collapsable={false}
              style={[styles.transformedContent, contentFrameStyle, animatedStyle]}
            >
              {children}
            </Animated.View>
            {paged ? (
              <PageBandMasks color={pageBackdropColor} scale={scale} translateY={translateY}
                containerHeight={containerHeight} contentPadding={contentPad} pageIndex={pageIndex}
                pageHeight={pageHeightValue} />
            ) : null}
          </View>
        </GestureDetector>
      </View>
    );
  }
);

const styles = StyleSheet.create({
  clipContainer: {
    flex: 1,
    overflow: 'hidden', // Clip transformed content
  },
  container: {
    flex: 1,
  },
  transformedContent: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
  },
});

ZoomableInkViewport.displayName = 'ZoomableInkViewport';

export default ZoomableInkViewport;
