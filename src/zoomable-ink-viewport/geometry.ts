export const HORIZONTAL_LOCK_MAX_SCALE = 1.12;

export type TranslationBounds = {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
};

export const clamp = (value: number, min: number, max: number): number => {
  "worklet";
  return Math.min(Math.max(value, min), max);
};

/**
 * Calculates pan bounds from the current content, viewport, zoom, and layout mode.
 */
export const getTranslationBounds = (
  currentScale: number,
  containerW: number,
  containerH: number,
  contentWidth: number,
  contentHeight: number,
  padding: number,
  landscape: boolean
): TranslationBounds => {
  "worklet";
  const scaledContentW = contentWidth * currentScale;
  const scaledContentH = contentHeight * currentScale;
  const scaledPadding = padding * currentScale;
  const totalVisualH = scaledContentH + scaledPadding * 2;

  const maxTxForHorizontalEdges =
    containerW > 0 && scaledContentW > 0
      ? Math.abs(scaledContentW - containerW) / 2
      : 0;

  let minX = -maxTxForHorizontalEdges;
  let maxX = maxTxForHorizontalEdges;
  let minY = 0;
  let maxY = 0;

  if (landscape) {
    if (totalVisualH > containerH) {
      const centerY = containerH / 2;
      const topPinnedY =
        padding - centerY - currentScale * (padding - centerY);
      const bottomPinnedY =
        containerH -
        padding -
        centerY -
        currentScale * (padding + contentHeight - centerY);
      minY = Math.min(bottomPinnedY, topPinnedY);
      maxY = Math.max(bottomPinnedY, topPinnedY);
    }
  } else {
    const overflow = Math.max(0, totalVisualH - containerH);
    minY = -overflow / 2;
    maxY = overflow / 2;
  }

  return { minX, maxX, minY, maxY };
};

export const clampTranslation = (
  tx: number,
  ty: number,
  currentScale: number,
  containerW: number,
  containerH: number,
  contentWidth: number,
  contentHeight: number,
  padding: number,
  landscape: boolean
): { x: number; y: number } => {
  "worklet";
  const bounds = getTranslationBounds(
    currentScale,
    containerW,
    containerH,
    contentWidth,
    contentHeight,
    padding,
    landscape
  );

  return {
    x: clamp(tx, bounds.minX, bounds.maxX),
    y: clamp(ty, bounds.minY, bounds.maxY),
  };
};

export const shouldLockHorizontalTranslation = (
  currentScale: number,
  contentWidth: number,
  containerWidth: number,
  lockHorizontalPanNearFit: boolean,
  isLandscape: boolean,
): boolean => {
  "worklet";
  const scaledContentWidth = contentWidth * currentScale;
  return (
    lockHorizontalPanNearFit &&
    isLandscape &&
    (
      currentScale <= HORIZONTAL_LOCK_MAX_SCALE ||
      scaledContentWidth <= containerWidth
    )
  );
};

/** Invert the centered transform used by ZoomableInkViewport for all touch routing. */
export function viewportPointToContent(x: number, y: number, scale: number,
  translateX: number, translateY: number, width: number, height: number) {
  'worklet';
  const safeScale = scale > 0 ? scale : 1;
  const originX = width / 2;
  const originY = height / 2;
  return {x: (x - originX - translateX) / safeScale + originX,
    y: (y - originY - translateY) / safeScale + originY};
}

/**
 * Rest scale that fits the content (plus its padding) to the container
 * width. Never below 1: narrow screens keep the natural 1x layout.
 */
export function fitScaleForWidth(containerWidth: number, contentWidth: number, padding: number): number {
  'worklet';
  const total = contentWidth + padding * 2;
  if (!(containerWidth > 0) || !(total > 0)) return 1;
  return Math.max(1, containerWidth / total);
}

/** translateY that shows content-frame y `contentY` at screen y `screenY` at `scale`. */
export function translateYForContentY(contentY: number, scale: number, containerHeight: number, screenY = 0): number {
  'worklet';
  const originY = containerHeight / 2;
  return screenY - originY - (contentY - originY) * scale;
}

/**
 * Rubber-band distance for a drag `overscroll` points past a bound: it
 * follows the finger with growing resistance and never exceeds `limit`.
 */
export function rubberBand(overscroll: number, limit: number): number {
  'worklet';
  if (!(overscroll > 0) || !(limit > 0)) return 0;
  return overscroll * limit / (overscroll + limit);
}

/** Largest visual rubber-band distance past the end, in points. */
export const PULL_PAST_END_LIMIT = 140;
/**
 * Visual distance past the end at which releasing triggers onPullPastEnd:
 * about 150pt of finger travel with the rubber band above.
 */
export const PULL_PAST_END_TRIGGER = 72;
