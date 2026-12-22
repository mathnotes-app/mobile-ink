import type { ZoomableInkViewportProps } from './types';

export type ViewportCallbacks = Pick<ZoomableInkViewportProps,
  'onZoomChange' | 'onGestureStateChange' | 'onMotionStateChange' | 'onTransformChange' | 'onContentTap' |
  'onPageIndexChange' | 'onPullPage' | 'onMultiFingerDoubleTap'> & {
  /** Internal: animates the viewport to a double-tap zoom target. */
  applyZoomTarget?: (scale: number, translateX: number, translateY: number) => void;
};

/** Keep native-held functions outside the render closure that owns notebook data. */
export function createViewportCallbacks() {
  let current: ViewportCallbacks | null = null;
  return {
    update(next: ViewportCallbacks | null) { current = next; },
    notifyZoomChange: (scale: number) => current?.onZoomChange?.(scale),
    notifyGestureStart: () => current?.onGestureStateChange?.(true),
    notifyGestureEnd: () => current?.onGestureStateChange?.(false),
    notifyMotionChange: (moving: boolean) => current?.onMotionStateChange?.(moving),
    notifyTransformChange: (scale: number, translateX: number, translateY: number,
      containerWidth: number, containerHeight: number) => current?.onTransformChange?.({
        scale, translateX, translateY, containerWidth, containerHeight,
      }),
    notifyContentTap: (locationX: number, locationY: number) => current?.onContentTap?.({
      nativeEvent: { locationX, locationY, isZoomableContentTap: true },
    }),
    notifyPageIndexChange: (pageIndex: number) => current?.onPageIndexChange?.(pageIndex),
    notifyPullPage: () => current?.onPullPage?.(),
    notifyMultiFingerDoubleTap: (fingers: number) => current?.onMultiFingerDoubleTap?.(fingers === 3 ? 3 : 2),
    notifyZoomTarget: (scale: number, translateX: number, translateY: number) =>
      current?.applyZoomTarget?.(scale, translateX, translateY),
  };
}
