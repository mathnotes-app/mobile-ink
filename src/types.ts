import type { NativeSyntheticEvent } from "react-native";

export type InkToolType =
  | "pen"
  | "highlighter"
  | "eraser"
  | "select"
  | "crayon"
  | "calligraphy"
  | "text"
  | "insert"
  | "snip"
  | "mark";

export type ToolType = InkToolType;

/**
 * Live ink stabilization. "low" is the historical filter and the default.
 * "off" keeps raw positions; "medium" and "high" smooth harder while keeping
 * the stroke joined to the pen tip, and the saved stroke matches the last
 * frame drawn. Applies from the next stroke.
 */
export type InkSmoothingLevel = 'off' | 'low' | 'medium' | 'high';

export type NativeSelectionBounds = {
  x: number;
  y: number;
  width: number;
  height: number;
};

/** Options for rendering the lasso selection to an image. */
export type NativeSelectionImageOptions = {
  /** Output pixels per document point. Defaults to 2, at most 8. */
  scale?: number;
  /** Document points of margin around the selected ink. Defaults to 0. */
  padding?: number;
  /** "transparent" (default) or an opaque "#RRGGBB" paper color. */
  background?: string;
};

/** The selected strokes as a PNG and the document rect it covers, in points. */
export type NativeSelectionImage = {
  uri: string;
  x: number;
  y: number;
  width: number;
  height: number;
};

export type InkTextBox = {
  id: string;
  x: number;
  y: number;
  width: number;
  height?: number;
  content: string;
  color: string;
  fontSize?: number;
  isEditing?: boolean;
  layerOrder?: number;
};

export type InsertedElement = {
  id: string;
  type: string;
  x: number;
  y: number;
  width?: number;
  height?: number;
  rotation?: number;
  locked?: boolean;
  zIndex?: number;
  /** Global ordering relative to ink; absent on legacy images. */
  layerOrder?: number;
  createdAt?: string;
  updatedAt?: string;
  sourceUri?: string;
  aspectRatio?: number;
  cropRect?: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  caption?: string;
  tikzCode?: string;
  renderedImageUri?: string;
  renderStatus?: string;
  renderError?: string;
  templateId?: string;
  shapeType?: string;
  strokeColor?: string;
  fillColor?: string;
  strokeWidth?: number;
  cornerRadius?: number;
  arrowHeadSize?: number;
  endPoint?: { x: number; y: number };
  xRange?: [number, number];
  yRange?: [number, number];
  showGridLines?: boolean;
  showAxisLabels?: boolean;
  gridSpacing?: number;
  axisColor?: string;
  gridColor?: string;
  axisWidth?: number;
  expressions?: string[];
  boundingBox?: [number, number, number, number];
  showGrid?: boolean;
  showAxis?: boolean;
  interactive?: boolean;
};

export type NotebookPage = {
  id: string;
  title: string;
  data?: string;
  dataSignature?: string;
  previewUri?: string;
  previewDataSignature?: string;
  rotation: number;
  textBoxes?: InkTextBox[];
  insertedElements?: InsertedElement[];
  pdfPageNumber?: number;
  pageType?: string;
  /** Host-defined paper of this page; missing means the document's background. */
  paperType?: string;
  graphState?: unknown;
};

export type TextBox = InkTextBox;

export interface SerializedNotebookData {
  version: "1.0";
  pages: NotebookPage[];
  originalCanvasWidth?: number;
}

export type NativeInkSelectionChangeEvent = {
  nativeEvent: {
    count: number;
    bounds?: NativeSelectionBounds | null;
  };
};

export type NativeInkDrawingBeginEvent = NativeSyntheticEvent<{
  x: number;
  y: number;
}>;

export type NativeInkPencilDoubleTapEvent = NativeSyntheticEvent<{
  sequence: number;
  timestamp: number;
}>;
