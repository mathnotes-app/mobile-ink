import type {
  NativeInkBenchmarkOptions,
  NativeInkBenchmarkRecordingOptions,
  NativeInkBenchmarkResult,
  NativeInkRenderBackend,
} from "../benchmark";
import type {
  NativeInkCanvasProps,
  NativeInkCanvasRef,
} from "../NativeInkCanvas";
import type { InkSmoothingLevel, NativeSelectionBounds, NotebookPage, ToolType } from "../types";
import type { InkHighlighterTip } from "../utils/highlighterTip";

export type ContinuousEnginePoolAssignment = {
  page: NotebookPage;
  pageIndex: number;
};

export type ContinuousEnginePoolToolState = {
  toolType: ToolType;
  width: number;
  color: string;
  eraserMode: string;
  /** Highlighter nib; ignored by other tools. Defaults to "round". */
  tip?: InkHighlighterTip;
  /** Pen only: constant width and opacity whatever the pressure or tilt. Defaults to false. */
  evenWidth?: boolean;
};

export type ContinuousEnginePoolSlotRef = {
  getBase64Data: () => Promise<string>;
  getPreviewData: (scale?: number) => Promise<string | null>;
  isLoaded: () => boolean;
  setTool: (
    toolType: string,
    width: number,
    color: string,
    eraserMode: string,
  ) => void;
  clear: () => void;
  undo: () => void;
  redo: () => void;
  performCopy: () => void;
  performPaste: () => void;
  performDelete: () => void;
  runBenchmark?: (options?: NativeInkBenchmarkOptions) => Promise<NativeInkBenchmarkResult>;
  startBenchmarkRecording?: (options?: NativeInkBenchmarkRecordingOptions) => Promise<boolean>;
  stopBenchmarkRecording?: () => Promise<NativeInkBenchmarkResult>;
};

export type ContinuousEnginePoolRef = {
  assignPages: (assignments: ContinuousEnginePoolAssignment[]) => Promise<void>;
  applyToolState: (toolState: ContinuousEnginePoolToolState) => void;
  startBenchmarkRecording: (options?: NativeInkBenchmarkRecordingOptions) => Promise<boolean>;
  stopBenchmarkRecording: () => Promise<NativeInkBenchmarkResult[]>;
  release: () => Promise<void>;
};

export type ContinuousEnginePoolProps = {
  displayAppearance?: import('../displayAppearance').InkDisplayAppearance;
  pageWidth: number;
  canvasHeight: number;
  contentPadding: number;
  viewportTransform: {
    scale: number;
    translateX: number;
    translateY: number;
    containerWidth: number;
    containerHeight: number;
  } | null;
  renderScale: number;
  backgroundType: string;
  renderBackend?: NativeInkRenderBackend;
  pdfBackgroundBaseUri: string | undefined;
  fingerDrawingEnabled: boolean;
  holdToShapeEnabled?: boolean;
  smoothingLevel?: InkSmoothingLevel;
  getToolState: () => ContinuousEnginePoolToolState;
  onCanvasReady: () => void;
  onAssignmentReady?: (assignmentKey: string) => void;
  onPageAssignmentReady?: (
    pageId: string,
    pageIndex: number,
    assignmentKey: string,
  ) => void;
  onPerPageDrawingChange: (pageId: string) => void;
  onPerPageSelectionChange?: (
    pageId: string,
    count: number,
    bounds: NativeSelectionBounds | null,
  ) => void;
  onDrawingBegin?: () => void;
  onPencilDoubleTap?: NativeInkCanvasProps["onPencilDoubleTap"];
  registerPerPageSlot: (
    pageId: string,
    ref: ContinuousEnginePoolSlotRef | null,
    sourceRef?: ContinuousEnginePoolSlotRef,
  ) => void;
  shouldCaptureBeforeReassign: (pageId: string) => boolean;
  /**
   * Also render a PNG preview of a page captured before its slot is
   * reassigned (passed as `previewUri` to onSlotCaptureBeforeUnmount).
   * Defaults to true. Set false when previews are not used, to skip a
   * native render and PNG encode on every page shift.
   */
  capturePreviewOnReassign?: boolean;
  onSlotCaptureBeforeUnmount: (
    pageId: string,
    data: string,
    previewUri?: string,
  ) => void | Promise<void>;
};

export type PooledCanvasSlotAssignOptions = {
  assignment: ContinuousEnginePoolAssignment | null;
  assignmentKey: string;
  canvasHeight: number;
  backgroundType: string;
  pdfBackgroundBaseUri?: string;
};

export type PooledCanvasSlotHandle = {
  assign: (options: PooledCanvasSlotAssignOptions) => Promise<void>;
  getLoadedPageId: () => string | null;
  applyToolState: (toolState: ContinuousEnginePoolToolState) => void;
  startBenchmarkRecording: (options?: NativeInkBenchmarkRecordingOptions) => Promise<boolean>;
  stopBenchmarkRecording: () => Promise<NativeInkBenchmarkResult | null>;
  release: () => Promise<void>;
};

export type PooledCanvasSlotProps = {
  displayAppearance?: import('../displayAppearance').InkDisplayAppearance;
  poolIndex: number;
  pageWidth: number;
  canvasHeight: number;
  contentPadding: number;
  viewportTransform: ContinuousEnginePoolProps["viewportTransform"];
  renderScale: number;
  backgroundType: string;
  renderBackend?: NativeInkRenderBackend;
  pdfBackgroundBaseUri?: string;
  drawingPolicy: "anyinput" | "pencilonly";
  holdToShapeEnabled?: boolean;
  smoothingLevel?: InkSmoothingLevel;
  getToolState: () => ContinuousEnginePoolToolState;
  onCanvasReady?: () => void;
  onSlotLoaded: (
    poolIndex: number,
    assignmentKey: string,
    pageId: string,
    pageIndex: number,
  ) => void;
  onDrawingChange: (pageId: string) => void;
  onSelectionChange?: (
    pageId: string,
    count: number,
    bounds: NativeSelectionBounds | null,
  ) => void;
  onDrawingBegin?: () => void;
  onPencilDoubleTap?: NativeInkCanvasProps["onPencilDoubleTap"];
  registerRef: (
    pageId: string,
    ref: ContinuousEnginePoolSlotRef | null,
    sourceRef?: ContinuousEnginePoolSlotRef,
  ) => void;
  shouldCaptureBeforeReassign: (pageId: string) => boolean;
  capturePreviewOnReassign: boolean;
  onCaptureBeforeReassign: (
    pageId: string,
    data: string,
    previewUri?: string,
  ) => void | Promise<void>;
};

export type NativeCanvasRef = NativeInkCanvasRef;
