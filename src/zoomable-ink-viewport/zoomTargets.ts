import { clamp, viewportPointToContent } from './geometry';

export type ZoomTarget = { scale: number; translateX: number; translateY: number };

/** Default magnification, relative to fit, for a double tap at fit. */
export const DEFAULT_DOUBLE_TAP_ZOOM_FACTOR = 2;
/** Tolerance within which the viewport counts as being at fit. */
const FIT_TOLERANCE = 0.02;

/** true fits only viewports wider than the content; 'always' also shrinks it into narrower ones. */
export type FitToWidth = boolean | 'always';

/**
 * The scale that fits the content width, or null when this viewport does not
 * fit to width and rests at its reset scale instead.
 */
export const widthFitScale = (
  fitContentToWidth: FitToWidth,
  containerW: number,
  contentWidth: number,
  isLandscape: boolean,
  minScale: number,
  maxScale: number,
): number | null => {
  'worklet';
  if (!fitContentToWidth || !isLandscape || !(contentWidth > 0) || !(containerW > 0)) return null;
  if (containerW <= contentWidth && fitContentToWidth !== 'always') return null;
  return clamp(containerW / contentWidth, minScale, maxScale);
};

/** The scale the viewport fits content at: the content width, or the reset scale of 1. */
export const resolveFitScale = (
  fitContentToWidth: FitToWidth,
  containerW: number,
  contentWidth: number,
  isLandscape: boolean,
  minScale: number,
  maxScale: number,
): number => {
  'worklet';
  return widthFitScale(fitContentToWidth, containerW, contentWidth, isLandscape, minScale, maxScale)
    ?? clamp(1, minScale, maxScale);
};

export const isAtFitScale = (currentScale: number, fitScale: number): boolean => {
  'worklet';
  return Math.abs(currentScale - fitScale) <= fitScale * FIT_TOLERANCE;
};

/**
 * Translation that keeps a content point at a screen point after scaling.
 * The viewport transforms content around the container center.
 */
export const translationPlacingContentAt = (
  contentX: number,
  contentY: number,
  screenX: number,
  screenY: number,
  nextScale: number,
  containerW: number,
  containerH: number,
): { translateX: number; translateY: number } => {
  'worklet';
  const centerX = containerW / 2;
  const centerY = containerH / 2;
  return {
    translateX: screenX - centerX - nextScale * (contentX - centerX),
    translateY: screenY - centerY - nextScale * (contentY - centerY),
  };
};

/**
 * Double tap: away from fit it returns to fit, keeping the tapped content
 * under the finger. At fit it zooms by `zoomFactor` and centers the tapped
 * content. Returns null when zooming cannot change the scale. The caller
 * clamps the translation to its pan bounds.
 */
export const resolveDoubleTapZoom = (
  currentScale: number,
  translateX: number,
  translateY: number,
  tapX: number,
  tapY: number,
  containerW: number,
  containerH: number,
  fitScale: number,
  zoomFactor: number,
  maxScale: number,
): ZoomTarget | null => {
  'worklet';
  const content = viewportPointToContent(tapX, tapY, currentScale, translateX, translateY, containerW, containerH);
  if (!isAtFitScale(currentScale, fitScale)) {
    return { scale: fitScale, ...translationPlacingContentAt(content.x, content.y, tapX, tapY, fitScale, containerW, containerH) };
  }
  const factor = Number.isFinite(zoomFactor) && zoomFactor > 1 ? zoomFactor : DEFAULT_DOUBLE_TAP_ZOOM_FACTOR;
  const nextScale = Math.min(maxScale, fitScale * factor);
  if (nextScale <= currentScale * (1 + FIT_TOLERANCE)) return null;
  return {
    scale: nextScale,
    ...translationPlacingContentAt(content.x, content.y, containerW / 2, containerH / 2, nextScale, containerW, containerH),
  };
};

/** Zoom to a scale while keeping the content at the viewport center in place. */
export const resolveCenteredZoom = (
  currentScale: number,
  translateX: number,
  translateY: number,
  nextScale: number,
  containerW: number,
  containerH: number,
): ZoomTarget => {
  'worklet';
  const centerX = containerW / 2;
  const centerY = containerH / 2;
  const content = viewportPointToContent(centerX, centerY, currentScale, translateX, translateY, containerW, containerH);
  return { scale: nextScale, ...translationPlacingContentAt(content.x, content.y, centerX, centerY, nextScale, containerW, containerH) };
};
