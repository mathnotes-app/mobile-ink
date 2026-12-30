import type { ReactNode, RefObject } from "react";
import type { FitToWidth } from './zoomTargets';
import type { View, ViewStyle } from "react-native";
import type { InkPageDirection } from "./pagedNavigation";

export type { InkPageDirection } from "./pagedNavigation";

export interface ZoomableInkViewportRef {
  resetZoom: () => void;
  resetZoomAnimated: () => void;
  isZoomed: () => boolean;
  getScale: () => number;
  getTransform: () => {
    scale: number;
    translateX: number;
    translateY: number;
    containerWidth: number;
    containerHeight: number;
  };
  setTransform: (nextTransform: {
    scale?: number;
    translateX?: number;
    translateY?: number;
    animated?: boolean;
    /**
     * Horizontal paging only: the page the transform shows. Defaults to the
     * page at the center of the requested transform. A different page turns
     * with the swipe animation when `animated`.
     */
    pageIndex?: number;
  }) => void;
  /** Scale at which content fits; see `fitContentToWidth`. */
  getFitScale: () => number;
  /**
   * Zoom to an absolute scale (clamped to the zoom limits) or to fit, keeping
   * the content at the viewport center in place.
   */
  zoomTo: (scale: number | 'fit', options?: { animated?: boolean }) => void;
  /** Horizontal paging only: the page currently shown. */
  getPageIndex: () => number;
  /**
   * Marks native ink input as active so finger navigation gestures such as
   * double-tap zoom stay out of the way while the user writes.
   */
  setInkInputActive: (active: boolean) => void;
}

export interface TouchExclusionRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface ZoomableInkViewportProps {
  children: ReactNode;
  style?: ViewStyle;
  /** Identifies the actual gesture surface, excluding sibling toolbars. */
  testID?: string;
  minScale?: number;
  maxScale?: number;
  /** Mount-time zoom, clamped to the zoom limits. Reset still returns to 1x. */
  initialScale?: number;
  enabled?: boolean;
  onZoomChange?: (scale: number) => void;
  /** Called when gesture state changes - use to block canvas touches */
  onGestureStateChange?: (isGesturing: boolean) => void;
  /** Called when viewport movement starts or stops, including decay/clamp animation. */
  onMotionStateChange?: (isMoving: boolean) => void;
  /** Content width - used to calculate pan bounds in landscape */
  contentWidth?: number;
  /** Content height - used to calculate pan bounds in landscape */
  contentHeight?: number;
  /** Padding around content (e.g., from canvasShell) - affects pan bounds */
  contentPadding?: number;
  /** Whether device is in landscape orientation - affects pan bounds alignment */
  isLandscape?: boolean;
  /** When true (finger mode), pan requires 2 fingers. When false (pencil mode), 1-finger pan is enabled. */
  fingerDrawingEnabled?: boolean;
  /** Width of edge zones (px) where 1-finger touches are rejected to allow page swipe */
  edgeExclusionWidth?: number;
  /** Ref attached to the clip container for viewport capture (snipping) */
  viewportRef?: RefObject<View | null>;
  /** Finger-only interactive regions that should block navigation gestures. */
  blockedTouchRects?: TouchExclusionRect[];
  /** When true, pan gestures continue with inertial decay after release. */
  enableMomentumScroll?: boolean;
  /** When false, pinch stays available but one/two-finger content pan is disabled. */
  panEnabled?: boolean;
  /** In Pencil mode, keep one-finger movement on the child canvas while a native object is selected. */
  singleFingerPanBlocked?: boolean;
  /** Locks small horizontal drift while continuous content is near fit scale. */
  lockHorizontalPanNearFit?: boolean;
  /** Reports viewport transform changes for virtualized layouts. */
  onTransformChange?: (transform: {
    scale: number;
    translateX: number;
    translateY: number;
    containerWidth: number;
    containerHeight: number;
  }) => void;
  /** Minimum time between JS transform notifications; UI-thread scrolling remains unthrottled. */
  transformNotificationMinIntervalMs?: number;
  /**
   * Fits the content width to a wider landscape viewport on first layout and
   * on rotation, instead of resetting to 1x. 'always' also shrinks the content
   * into a narrower viewport, such as a split view pane. Defaults to false.
   */
  fitContentToWidth?: FitToWidth;
  /**
   * Called when the user drags deliberately past the end of the content (or,
   * in horizontal paging, swipes past the last page) to ask for a new page.
   */
  onPullPage?: () => void;
  /**
   * "horizontal" shows one page of the vertically stacked content at a time
   * and turns pages with a left/right swipe. Requires `pageHeight` and
   * `pageCount`. Defaults to "vertical" continuous scrolling.
   */
  pageDirection?: InkPageDirection;
  /** Height of one page in content coordinates, excluding `contentPadding`. */
  pageHeight?: number;
  /** Number of stacked pages. */
  pageCount?: number;
  /** Horizontal paging only: reports the page shown after every page turn. */
  onPageIndexChange?: (pageIndex: number) => void;
  /** Color behind the shown page that hides its neighbors in horizontal paging. */
  pageBackdropColor?: string;
  /**
   * Finger double tap toggles between fit and a zoomed-in view centered on
   * the tap. Never fires for Apple Pencil, while ink input is active, or in
   * finger-drawing mode. Single content taps then wait for the double-tap
   * window. Defaults to false.
   */
  doubleTapZoomEnabled?: boolean;
  /** Magnification relative to fit for a double tap at fit. Defaults to 2. */
  doubleTapZoomFactor?: number;
  /**
   * Called when two or three fingers double tap the content. The recognizer
   * only watches, so it never delays or cancels drawing, scrolling, pinching
   * or the one-finger double tap. It ignores Apple Pencil and stylus contact
   * and the moments after it, movement, long presses and `blockedTouchRects`.
   */
  onMultiFingerDoubleTap?: (fingers: 2 | 3) => void;
  /** Short finger taps reported in untransformed content coordinates. */
  onContentTap?: (event: {
    nativeEvent: {
      locationX: number;
      locationY: number;
      isZoomableContentTap: true;
    };
  }) => void;
}
