import type { ReactNode } from "react";
import type { FitToWidth } from '../zoomable-ink-viewport/zoomTargets';
import type { StyleProp, ViewStyle } from "react-native";
import type { ContinuousEnginePoolToolState } from "../ContinuousEnginePool";
import type { InkPageDirection } from "../zoomable-ink-viewport/pagedNavigation";
import type {
  NativeInkBenchmarkOptions,
  NativeInkBenchmarkRecordingOptions,
  NativeInkBenchmarkResult,
  NativeInkRenderBackend,
} from "../benchmark";
import type {
  InkSmoothingLevel,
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
  /**
   * Appends a page. `ContinuousDocumentCanvas` gives it the paper of the last
   * page unless `paperType` names another one; null means the document's own.
   */
  addPage: (options?: { force?: boolean; scroll?: boolean; paperType?: string | null }) => Promise<void>;
  undo: () => void;
  redo: () => void;
  clearCurrentPage: () => void;
  setTool: (toolState: ContinuousEnginePoolToolState) => void;
  resetViewport: (animated?: boolean) => void;
  getCurrentPageIndex: () => number;
  scrollToPage: (pageIndex: number, animated?: boolean) => void;
  /** Scroll just enough to place a point on a page in the comfortable typing area. */
  revealPagePosition: (pageIndex: number, pageY: number, animated?: boolean) => void;
  /**
   * Zoom to an absolute scale (clamped to minScale/maxScale) or to fit,
   * keeping the content at the viewport center in place. Animated by default.
   */
  zoomTo: (scale: number | 'fit', options?: { animated?: boolean }) => void;
  /** Scale at which a page fits the viewport (see `fitPageToWidth`). */
  getFitScale: () => number;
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
  /** Live ink stabilization; defaults to "low", the historical filter. */
  smoothingLevel?: InkSmoothingLevel;
  toolState: ContinuousEnginePoolToolState;
  minScale?: number;
  maxScale?: number;
  /**
   * "horizontal" shows one page at a time and turns pages with a left/right
   * swipe (two fingers in finger-drawing mode). Defaults to "vertical"
   * continuous scrolling. Saved data is identical in both modes.
   */
  pageDirection?: InkPageDirection;
  /**
   * A finger double tap returns to fit when zoomed and otherwise zooms in by
   * `doubleTapZoomFactor`, centered on the tap. Never fires for Apple Pencil,
   * while ink input is active, or in finger-drawing mode. Content taps then
   * wait for the double-tap window. Defaults to false.
   */
  doubleTapZoomEnabled?: boolean;
  /** Magnification relative to fit for a double tap at fit. Defaults to 2. */
  doubleTapZoomFactor?: number;
  /**
   * Fit the page width to a wider landscape viewport on first layout and on
   * rotation, and keep the current zoom when scrolling to a page. 'always'
   * also shrinks the page into a narrower viewport, such as a split view pane,
   * down to `minScale`. Defaults to false (reset to 1x).
   */
  fitPageToWidth?: FitToWidth;
  /**
   * Called when the user drags deliberately past the end of the last page
   * (or swipes past it in horizontal paging) to ask for another page. When
   * provided, the document canvas no longer appends a page automatically
   * after drawing on the last page.
   */
  onPullPage?: () => void;
  /**
   * Show only the page paper or PDF page: ink, images and text are hidden and
   * every editing input (Pencil, finger drawing, overlay taps, Pencil
   * double-tap, pull-to-add-page) is ignored. Pan, zoom and page turns keep
   * working, and the document data is untouched. Defaults to false.
   */
  annotationsHidden?: boolean;
  contentPadding?: number;
  showPageLabels?: boolean;
  /**
   * Optional app-owned content rendered inside the UI-thread transformed
   * viewport. Use this for overlays that must stay synchronized with ink
   * while the canvas pans or zooms.
   */
  overlay?: ReactNode;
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
