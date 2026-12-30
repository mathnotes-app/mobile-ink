import { pageTopTranslateY } from './pagedNavigation';
import { isAtFitScale, widthFitScale, type FitToWidth } from './zoomTargets';

/** A width or height change smaller than this is layout noise, not a resize. */
const RESIZE_EPSILON = 0.5;
/** Both dimensions changing by more than this counts as a rotation. */
const ORIENTATION_DELTA = 200;

export type LayoutRefitInput = {
  fitContentToWidth: FitToWidth;
  isLandscape: boolean;
  contentWidth: number;
  contentPadding: number;
  startingScale: number;
  minScale: number;
  maxScale: number;
  prevWidth: number;
  prevHeight: number;
  width: number;
  height: number;
  scale: number;
  translateY: number;
};

/**
 * What a container layout change does to the viewport transform:
 * - none: keep the current transform.
 * - fit: fit the content width, keeping the same content at the top edge.
 * - reset: a rotation without fit-to-width returns to scale 1, untranslated.
 */
export type LayoutRefit =
  | { kind: 'none' }
  | { kind: 'fit'; scale: number; translateX: number; translateY: number }
  | { kind: 'reset' };

/** The scale that fits the content width in a container `width` wide. */
export const layoutFitScale = (
  input: Pick<LayoutRefitInput, 'fitContentToWidth' | 'isLandscape' | 'contentWidth' | 'startingScale' | 'minScale' | 'maxScale'>,
  width: number,
): number => widthFitScale(input.fitContentToWidth, width, input.contentWidth, input.isLandscape,
  input.minScale, input.maxScale) ?? input.startingScale;

/**
 * Decides how the viewport reacts to a layout change. A software keyboard
 * shrinks only the height, so it never refits or recenters the document and
 * the active text box stays in view. With fitContentToWidth, a viewport that
 * was at fit stays at fit when only its width changes (Split View, Stage
 * Manager, closing a side pane), so the content keeps filling the width.
 * A viewport the user zoomed away from fit keeps its scale.
 */
export const resolveLayoutRefit = (input: LayoutRefitInput): LayoutRefit => {
  const { prevWidth, prevHeight, width, height, fitContentToWidth } = input;
  const hadLayout = prevWidth > 0 && prevHeight > 0;
  const isOrientationChange = hadLayout
    && Math.abs(width - prevWidth) > ORIENTATION_DELTA
    && Math.abs(height - prevHeight) > ORIENTATION_DELTA;
  const nextFit = layoutFitScale(input, width);
  const isFirstLayout = !prevWidth;
  const wasAtFit = hadLayout && isAtFitScale(input.scale, layoutFitScale(input, prevWidth));
  const isWidthResizeAtFit = wasAtFit && Math.abs(width - prevWidth) > RESIZE_EPSILON && nextFit !== input.scale;

  if (fitContentToWidth && ((isFirstLayout && nextFit !== input.startingScale) || isOrientationChange
    || isWidthResizeAtFit)) {
    const oldTop = pageTopTranslateY(input.scale, prevHeight, input.contentPadding, 0, 0);
    const nextTop = pageTopTranslateY(nextFit, height, input.contentPadding, 0, 0);
    const translateY = nextTop + (prevHeight ? (input.translateY - oldTop) * nextFit / input.scale : 0);
    return { kind: 'fit', scale: nextFit, translateX: 0, translateY };
  }
  if (isOrientationChange) return { kind: 'reset' };
  return { kind: 'none' };
};
