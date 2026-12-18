import { clamp, viewportPointToContent, type TranslationBounds } from './geometry';

/**
 * How pages are navigated. "vertical" is the continuous scroll every canvas
 * has always used. "horizontal" shows one page at a time and turns pages with
 * a left/right swipe; document coordinates stay vertically stacked, so ink,
 * overlays, selection and export are unchanged.
 */
export type InkPageDirection = 'vertical' | 'horizontal';

/** Distance, as a fraction of the viewport width, that turns a page on release. */
export const PAGE_SWIPE_DISTANCE_FRACTION = 0.22;
/** Release velocity (points per second) that turns a page regardless of distance. */
export const PAGE_SWIPE_VELOCITY = 450;
/** Movement (points) before a gesture commits to a page swipe or a scroll. */
export const PAGE_SWIPE_AXIS_SLOP = 10;
/** Drag resistance past the first or last page. */
export const PAGE_EDGE_RESISTANCE = 0.3;

/** Content-space top of a page inside the padded, vertically stacked document. */
export const pageContentTop = (padding: number, pageIndex: number, pageHeight: number): number => {
  'worklet';
  return padding + pageIndex * pageHeight;
};

/**
 * translateY that puts the top of a page at the padded top edge of the
 * viewport at the given scale. Scaling is about the viewport center.
 */
export const pageTopTranslateY = (
  currentScale: number,
  containerH: number,
  padding: number,
  pageIndex: number,
  pageHeight: number,
): number => {
  'worklet';
  const centerY = containerH / 2;
  return padding - centerY - currentScale * (pageContentTop(padding, pageIndex, pageHeight) - centerY);
};

/**
 * Pan bounds that keep a single page of the stacked document in view. A page
 * taller than the viewport scrolls between its top and bottom edges; a shorter
 * page stays pinned to its top, exactly like the first page of a document.
 */
export const getPageBandTranslationBounds = (
  currentScale: number,
  containerW: number,
  containerH: number,
  contentWidth: number,
  padding: number,
  pageIndex: number,
  pageHeight: number,
): TranslationBounds => {
  'worklet';
  const scaledContentW = contentWidth * currentScale;
  const maxX = containerW > 0 && scaledContentW > 0 ? Math.abs(scaledContentW - containerW) / 2 : 0;
  const centerY = containerH / 2;
  const top = pageContentTop(padding, pageIndex, pageHeight);
  const topPinnedY = pageTopTranslateY(currentScale, containerH, padding, pageIndex, pageHeight);
  const bottomPinnedY = containerH - padding - centerY - currentScale * (top + pageHeight - centerY);
  const fits = bottomPinnedY >= topPinnedY;
  return {
    minX: -maxX,
    maxX,
    minY: fits ? topPinnedY : bottomPinnedY,
    maxY: topPinnedY,
  };
};

/** Screen-space top and bottom edges of a page, used to mask its neighbors. */
export const getPageBandScreenEdges = (
  currentScale: number,
  translateY: number,
  containerH: number,
  padding: number,
  pageIndex: number,
  pageHeight: number,
): { top: number; bottom: number } => {
  'worklet';
  const centerY = containerH / 2;
  const top = centerY + translateY + currentScale * (pageContentTop(padding, pageIndex, pageHeight) - centerY);
  return { top, bottom: top + currentScale * pageHeight };
};

/** Page whose band contains the viewport center; used when callers give no page. */
export const pageIndexAtViewportCenter = (
  currentScale: number,
  translateX: number,
  translateY: number,
  containerW: number,
  containerH: number,
  padding: number,
  pageHeight: number,
  pageCount: number,
): number => {
  'worklet';
  const center = viewportPointToContent(containerW / 2, containerH / 2, currentScale,
    translateX, translateY, containerW, containerH);
  if (!(pageHeight > 0) || pageCount <= 0) return 0;
  return clamp(Math.floor((center.y - padding) / pageHeight), 0, pageCount - 1);
};

export type PageSwipeResolution =
  | { kind: 'turn'; targetPage: number; direction: 1 | -1 }
  | { kind: 'pull' }
  | { kind: 'cancel' };

/**
 * Decides what a released horizontal swipe does. Swiping left (negative
 * offset) moves to the next page. Past the last page it asks the host for a
 * new page when it accepts one; otherwise the page settles back.
 */
export const resolvePageSwipe = (
  offsetX: number,
  velocityX: number,
  containerW: number,
  pageIndex: number,
  pageCount: number,
  canPullPage: boolean,
): PageSwipeResolution => {
  'worklet';
  if (!(containerW > 0) || offsetX === 0 || !Number.isFinite(offsetX)) return { kind: 'cancel' };
  const fast = Math.abs(velocityX) >= PAGE_SWIPE_VELOCITY;
  if (fast && Math.sign(velocityX) !== Math.sign(offsetX)) return { kind: 'cancel' };
  if (!fast && Math.abs(offsetX) < containerW * PAGE_SWIPE_DISTANCE_FRACTION) return { kind: 'cancel' };
  const direction: 1 | -1 = offsetX < 0 ? 1 : -1;
  const targetPage = pageIndex + direction;
  if (targetPage >= 0 && targetPage < pageCount) return { kind: 'turn', targetPage, direction };
  if (direction === 1 && targetPage === pageCount && canPullPage) return { kind: 'pull' };
  return { kind: 'cancel' };
};

/** Visual drag offset; resisted when there is no page in that direction. */
export const resolvePageSlideOffset = (
  translationX: number,
  pageIndex: number,
  pageCount: number,
  canPullPage: boolean,
): number => {
  'worklet';
  const towardNext = translationX < 0;
  const hasDestination = towardNext ? pageIndex < pageCount - 1 || canPullPage : pageIndex > 0;
  return hasDestination ? translationX : translationX * PAGE_EDGE_RESISTANCE;
};

/** Pages turn only while the page fits the viewport width, i.e. no horizontal pan is possible. */
export const canSwipePages = (
  horizontalLocked: boolean,
  currentScale: number,
  contentWidth: number,
  containerW: number,
): boolean => {
  'worklet';
  return horizontalLocked || contentWidth * currentScale <= containerW + 0.5;
};
