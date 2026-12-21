export {
  NativeInkCanvas,
  batchExportPages,
  composeContinuousWindow,
  decomposeContinuousWindow,
  readBodyFileParsed,
  parseNotebookData,
} from "./NativeInkCanvas";
export type {
  NativeInkCanvasProps,
  NativeInkCanvasRef,
} from "./NativeInkCanvas";
export {
  aggregateNotebookBenchmarkResults,
  DEFAULT_NATIVE_INK_RENDER_BACKEND,
} from "./benchmark";
export type {
  NativeInkBenchmarkDistribution,
  NativeInkBenchmarkOptions,
  NativeInkBenchmarkRecordingOptions,
  NativeInkBenchmarkResult,
  NativeInkBenchmarkViewportMetrics,
  NativeInkBenchmarkWorkload,
  NativeInkRenderBackend,
} from "./benchmark";

export {
  ContinuousEnginePool,
} from "./ContinuousEnginePool";
export type {
  ContinuousEnginePoolAssignment,
  ContinuousEnginePoolProps,
  ContinuousEnginePoolRef,
  ContinuousEnginePoolSlotRef,
  ContinuousEnginePoolToolState,
} from "./ContinuousEnginePool";

export { ContinuousDocumentCanvas, DocumentChangedDuringCaptureError, isDocumentCaptureSuperseded, type ContinuousDocumentCanvasRef, type ContinuousDocumentCanvasProps } from "./infinite-ink-canvas/ContinuousDocumentCanvas";
export { InfiniteInkCanvas } from "./InfiniteInkCanvas";
export type {
  InfiniteInkCanvasProps,
  InfiniteInkCanvasRef,
  InfiniteInkViewportTransform,
} from "./InfiniteInkCanvas";

export { default as ZoomableInkViewport } from "./ZoomableInkViewport";
export type {
  TouchExclusionRect,
  ZoomableInkViewportProps,
  ZoomableInkViewportRef,
} from "./ZoomableInkViewport";
export type { InkPageDirection } from "./zoomable-ink-viewport/pagedNavigation";

export { NativeInkPageBackground } from "./NativeInkPageBackground";
export type { NativeInkPageBackgroundProps } from "./NativeInkPageBackground";

export {
  CONTINUOUS_ENGINE_POOL_SIZE,
  getContinuousEnginePoolRange,
} from "./utils/continuousEnginePool";
export {
  resolveContinuousTapCoordinates,
} from "./utils/continuousCanvasCoordinates";
export type {
  ContinuousTapCoordinates,
  ContinuousTapInput,
} from "./utils/continuousCanvasCoordinates";
export {
  buildNotebookFromParsed,
  compositeTextBoxesOnImage,
  deserializeNotebookData,
  reconcilePdfNotebookPageCount,
  serializeNotebookData,
} from "./utils/serialization";
export type {
  DeserializedNotebookData,
  PdfNotebookReconciliationResult,
} from "./utils/serialization";
export type {
  InsertedElement,
  InkTextBox,
  InkSmoothingLevel,
  InkToolType,
  NativeInkDrawingBeginEvent,
  NativeInkPencilDoubleTapEvent,
  NativeInkSelectionChangeEvent,
  NativeSelectionBounds,
  NativeSelectionImage,
  NativeSelectionImageOptions,
  NotebookPage,
  SerializedNotebookData,
  TextBox,
  ToolType,
} from "./types";

export { composeDocument, partitionDocument, projectDocumentPages, splitProjectedPageByLayers } from "./native-ink-canvas/documentBridge";

export { getDocumentRenderViewport } from "./utils/documentViewport";
export { resolveDocumentRenderTarget, MAX_NATIVE_RENDER_SCALE, type DocumentRenderTarget, type DocumentRenderLayout } from "./utils/documentRenderTarget";
export { inkDisplayColor, INK_PAPER_COLORS, type InkDisplayAppearance } from './displayAppearance';
export { resolveInkDisplayAppearance, supportsInkDisplayAppearance } from './native-ink-canvas/nativeModules';

export { createPdfInkProjector, supportsVectorPdfExport, writeVectorPdf } from "./pdfExport";
export type { VectorPdfLayer, VectorPdfPage } from "./pdfExport";

export {
  CHISEL_HIGHLIGHTER_TOOL_TYPE,
  EVEN_PEN_TOOL_TYPE,
  INK_HIGHLIGHTER_TIPS,
  isInkHighlighterTip,
  nativeToolType,
  type InkHighlighterTip,
} from "./utils/highlighterTip";
