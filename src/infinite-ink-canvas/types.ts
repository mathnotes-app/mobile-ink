import type { ReactNode } from "react";
import type { StyleProp, ViewStyle } from "react-native";
import type { ContinuousEnginePoolToolState } from "../ContinuousEnginePool";
import type {
  NativeInkBenchmarkOptions,
  NativeInkBenchmarkRecordingOptions,
  NativeInkBenchmarkResult,
  NativeInkRenderBackend,
} from "../benchmark";
import type {
  NativeInkPencilDoubleTapEvent,
  NativeSelectionBounds,
  NotebookPage,
  SerializedNotebookData,
} from "../types";

export type InfiniteInkViewportTransform = {
  scale: number;
  translateX: number;
  translateY: number;
  containerWidth: number;
  containerHeight: number;
};

export type InfiniteInkCanvasRef = {
  getNotebookData: () => Promise<SerializedNotebookData>;
  loadNotebookData: (data: SerializedNotebookData | string) => Promise<void>;
  addPage: (options?: { force?: boolean; scroll?: boolean }) => Promise<void>;
  undo: () => void;
  redo: () => void;
  clearCurrentPage: () => void;
  setTool: (toolState: ContinuousEnginePoolToolState) => void;
  resetViewport: (animated?: boolean) => void;
  getCurrentPageIndex: () => number;
  scrollToPage: (pageIndex: number, animated?: boolean) => void;
  /** Scroll just enough to place a point on a page in the comfortable typing area. */
  revealPagePosition: (pageIndex: number, pageY: number, animated?: boolean) => void;
  runBenchmark?: (options?: NativeInkBenchmarkOptions) => Promise<NativeInkBenchmarkResult>;
  startBenchmarkRecording?: (options?: NativeInkBenchmarkRecordingOptions) => Promise<boolean>;
  stopBenchmarkRecording?: () => Promise<NativeInkBenchmarkResult>;
};

export type InfiniteInkCanvasProps = {
  displayAppearance?: import('../displayAppearance').InkDisplayAppearance;
  style?: StyleProp<ViewStyle>;
  initialData?: SerializedNotebookData | string;
  initialPageCount?: number;
  pageWidth?: number;
  pageHeight?: number;
  backgroundType?: string;
  renderBackend?: NativeInkRenderBackend;
  pdfBackgroundBaseUri?: string;
  fingerDrawingEnabled?: boolean;
  holdToShapeEnabled?: boolean;
  toolState: ContinuousEnginePoolToolState;
  minScale?: number;
  maxScale?: number;
  contentPadding?: number;
  showPageLabels?: boolean;
  /**
   * Optional app-owned content rendered inside the UI-thread transformed
   * viewport. Use this for overlays that must stay synchronized with ink
   * while the canvas pans or zooms.
   */
  overlay?: ReactNode;
  /**
   * Append a blank page after a pen stroke on the last page. Defaults to
   * true. When false, pages are added with `addPage` (e.g. from
   * `onPullPastEnd`).
   */
  autoAppendPages?: boolean;
  /**
   * Fill the viewport width when it is wider than a page (e.g. a tablet in
   * landscape). The fit scale is the rest scale for reset, rotation and
   * `scrollToPage`. Never scales below 1x.
   */
  fitToWidth?: boolean;
  /** Progress (0..1) of a finger drag past the end of the document. */
  onPullPastEndProgress?: (progress: number) => void;
  /** A drag past the end of the document was released at full progress. */
  onPullPastEnd?: () => void;
  /** A short finger tap in untransformed viewport-content coordinates. */
  onContentTap?: (event: { nativeEvent: { locationX: number; locationY: number; isZoomableContentTap: true } }) => void;
  onReady?: () => void;
  /** A page could not be safely saved/reassigned. Dirty ink remains in its slot. */
  onError?: (error: Error) => void;
  onDrawingChange?: (pageId: string) => void;
  onSelectionChange?: (
    pageId: string,
    count: number,
    bounds: NativeSelectionBounds | null,
  ) => void;
  onCurrentPageChange?: (pageIndex: number) => void;
  onPagesChange?: (pages: NotebookPage[]) => void;
  onMotionStateChange?: (isMoving: boolean) => void;
  onPencilDoubleTap?: (event: NativeInkPencilDoubleTapEvent) => void;
  onTransformChange?: (transform: InfiniteInkViewportTransform) => void;
  /**
   * Minimum time between JS viewport transform notifications.
   *
   * The canvas itself still scrolls on the UI thread. Lower this when app-side
   * overlays need to stay visually attached to the transformed page. Defaults
   * to 16ms.
   */
  transformNotificationMinIntervalMs?: number;
};
