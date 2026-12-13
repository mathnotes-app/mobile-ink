import type { ReactNode, RefObject } from "react";
import type { View, ViewStyle } from "react-native";

export interface ZoomableInkViewportRef {
  resetZoom: () => void;
  resetZoomAnimated: () => void;
  isZoomed: () => boolean;
  getScale: () => number;
  /** Scale that reset, rotation and page jumps return to (1 unless fitting width). */
  getRestScale: () => number;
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
  }) => void;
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
  /**
   * Scale content up to fill the container width when the container is wider
   * than the content (e.g. a tablet in landscape). That fit scale becomes the
   * rest scale used by reset, rotation and resize. Never scales below 1x.
   */
  fitContentWidth?: boolean;
  /**
   * Pull past the end of the content: reported progress (0..1) while
   * dragging past the bottom bound with a finger, and a callback when the
   * drag is released at full progress. The view rubber-bands back.
   */
  onPullPastEndProgress?: (progress: number) => void;
  onPullPastEnd?: () => void;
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
  /** Short finger taps reported in untransformed content coordinates. */
  onContentTap?: (event: {
    nativeEvent: {
      locationX: number;
      locationY: number;
      isZoomableContentTap: true;
    };
  }) => void;
}
