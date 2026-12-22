import type { NativeSyntheticEvent, ViewStyle } from "react-native";
import type {
  NativeInkBenchmarkOptions,
  NativeInkBenchmarkRecordingOptions,
  NativeInkBenchmarkResult,
  NativeInkRenderBackend,
} from "../benchmark";
import type { InkSmoothingLevel, NativeSelectionBounds, NativeSelectionImage, NativeSelectionImageOptions } from "../types";

export type NativeSelectionConfinement = "none" | "canvas" | "page";

export interface NativeInkCanvasProps {
  style?: ViewStyle;
  onDrawingChange?: (event?: NativeSyntheticEvent<{ historyAction?: "undo" | "redo"; externalEdit?: { payload: string }; completedStrokeTool?: string; strokeDiscarded?: boolean }>) => void;
  onDrawingBegin?: (event: NativeSyntheticEvent<{ x: number; y: number }>) => void;
  onSelectionChange?: (event: { nativeEvent: { count: number; bounds?: NativeSelectionBounds | null } }) => void;
  onCanvasReady?: () => void;
  backgroundType?: string;
  documentImageLayersJSON?: string;
  onImageLayersError?: (event: NativeSyntheticEvent<{ message: string }>) => void;
  onImageLayersReady?: (event: NativeSyntheticEvent<{ json: string }>) => void;
  /** Presentation only; persistence and exports retain authored colors. */
  displayAppearance?: import('../displayAppearance').InkDisplayAppearance;
  pdfBackgroundUri?: string;
  renderSuspended?: boolean;
  /** iOS only: Chooses the native render path for A/B performance tests. */
  renderBackend?: NativeInkRenderBackend;
  /** Native raster scale bucket used to keep ink sharp after zoom settles. */
  renderScale?: number;
  /** Continuous document mode; fixed for the lifetime of this canvas. */
  continuousDocument?: boolean;
  /** Visible page rect, expressed as normalized page-space ratios. */
  renderViewportLeftRatio?: number;
  renderViewportTopRatio?: number;
  renderViewportWidthRatio?: number;
  renderViewportHeightRatio?: number;
  /** Internal iOS hint for preparing a sharp continuous-document viewport. */
  zoomPreparationTarget?: string;
  onZoomPreparationReady?: (event: NativeSyntheticEvent<{ json: string }>) => void;
  /** iOS only: Controls whether fingers or only Apple Pencil can draw */
  drawingPolicy?: "default" | "anyinput" | "pencilonly";
  /** iOS only: hide the built-in Copy/Paste/Delete bar so the host can draw its own. */
  selectionToolbarHidden?: boolean;
  /**
   * Drop a finger stroke that has barely begun when a second finger lands, so
   * two- and three-finger taps leave no ink. Defaults to false.
   */
  multiFingerTapsEnabled?: boolean;
  /** Whether holding a stroke converts it to a recognized shape. Defaults to true. */
  holdToShapeEnabled?: boolean;
  /** Live ink stabilization; defaults to "low", the historical filter. */
  smoothingLevel?: InkSmoothingLevel;
  /**
   * Where a moved, resized or pasted lasso selection may go: "none" (default)
   * leaves it unconfined, "canvas" keeps it on the canvas, and "page" keeps it
   * on its page, with selectionConfinementPageCount equal pages splitting the
   * canvas height. Pastes that would cross the area's edge move inside it and
   * shrink to fit when larger.
   */
  selectionConfinement?: NativeSelectionConfinement;
  selectionConfinementPageCount?: number;
  /**
   * With "page" confinement, the page pastes land on (the page the host
   * shows), at the copy's spot within its page. -1 (default) pastes onto the
   * page the copy came from.
   */
  selectionConfinementPage?: number;
  /** Reuse cached ink at an approximate resolution while the viewport moves. */
  viewportMotionActive?: boolean;
  /** iOS only: Fired when Apple Pencil barrel is double-tapped (2nd gen+) */
  onPencilDoubleTap?: (event: NativeSyntheticEvent<{ sequence: number; timestamp: number }>) => void;
}

export interface NativeInkCanvasRef {
  setNativeProps?: (nativeProps: Record<string, unknown>) => void;
  clear: () => void;
  /** Continuous document only; pageHeight is in native drawing coordinates. */
  clearDocumentPage: (pageIndex: number, pageHeight: number) => void;
  /** Records an opaque overlay patch in the same bounded history as ink. */
  recordExternalEdit: (before: string, after: string) => Promise<boolean>;
  reserveLayerOrder: () => Promise<number>;
  /** Whether undo and redo have anything to act on, external edits included. */
  getHistoryState: () => Promise<{ canUndo: boolean; canRedo: boolean }>;
  undo: () => void;
  redo: () => void;
  setTool: (toolType: string, width: number, color: string, eraserMode?: string) => void;
  getBase64Data: () => Promise<string>;
  loadBase64Data: (base64String: string) => Promise<boolean>;
  loadDocument: (pagePayloads: string[], pageHeight: number) => Promise<boolean>;
  /** Continuous canvases only: persistent page payloads, captured off the UI thread. */
  captureDocument: (pageCount: number, pageHeight: number) => Promise<string[]>;
  /**
   * Eagerly release the heavy native state (~13 MB pixel buffer + the
   * C++ drawing engine + queued JS callbacks) without waiting for ARC.
   * The continuous engine pool calls this only on final pool unmount,
   * never for normal page switching. Optional so tests don't have to
   * mock it; iOS-only.
   */
  releaseEngine?: () => Promise<void>;
  /**
   * Native-side single-page persistence: tells the engine to serialize its
   * current state (one page payload) and write directly to the file at
   * `path`. Body bytes never cross the JS<->native bridge.
   *
   * Useful for paged-mode (Android primary) where one engine = one page.
   * Continuous mode should use persistFullNotebookToFile instead so non-
   * visible pages are preserved.
   */
  persistEngineToFile: (path: string) => Promise<boolean>;
  loadEngineFromFile: (path: string) => Promise<boolean>;
  /**
   * Native-side full-notebook autosave (iOS continuous mode).
   *
   * Reads the existing body file, replaces ONLY the visible window's
   * per-page data with the engine's fresh state, writes back atomically.
   * Body bytes (which can be many MB) never cross the JS<->native bridge:
   * JS only sends the small visible-page-IDs array + lightweight
   * pagesMetadata (no data fields).
   *
   * Returns true on success. Returns false (without throwing) when the
   * native fast-path isn't available (older build) so callers can fall
   * back to the existing slow path.
   */
  persistFullNotebookToFile: (params: {
    visiblePageIds: string[];
    pagesMetadata: Array<Record<string, unknown>>;
    originalCanvasWidth?: number;
    pageHeight: number;
    bodyPath: string;
  }) => Promise<boolean>;
  /**
   * Inverse of persistFullNotebookToFile. Reads the body file in native,
   * loads visible-window pages into the engine, returns just the slim
   * metadata array (no per-page data) plus the originalCanvasWidth.
   *
   * Returns null (without throwing) when the file is missing, malformed,
   * or the native fast-path isn't available.
   */
  loadNotebookForVisibleWindow: (params: {
    bodyPath: string;
    visiblePageIds: string[];
    pageHeight: number;
  }) => Promise<{
    success: boolean;
    pagesMetadata?: Array<Record<string, unknown>>;
    originalCanvasWidth?: number | null;
    reason?: string;
  } | null>;
  stageBase64Data?: (base64String: string) => Promise<boolean>;
  presentDeferredLoad?: () => Promise<boolean>;
  getBase64PngData: (scale?: number) => Promise<string>;
  getBase64JpegData: (scale?: number, compression?: number) => Promise<string>;
  /** The selected strokes as a PNG in authored colors, or null without a selection. */
  getSelectionImage: (options?: NativeSelectionImageOptions) => Promise<NativeSelectionImage | null>;
  performCopy: () => void;
  performPaste: () => void;
  performDelete: () => void;
  simulatePencilDoubleTap?: () => Promise<boolean>;
  runBenchmark?: (options?: NativeInkBenchmarkOptions) => Promise<NativeInkBenchmarkResult>;
  startBenchmarkRecording?: (options?: NativeInkBenchmarkRecordingOptions) => Promise<boolean>;
  stopBenchmarkRecording?: () => Promise<NativeInkBenchmarkResult>;
}
