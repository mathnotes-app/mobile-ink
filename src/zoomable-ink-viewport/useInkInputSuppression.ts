import { useCallback, useEffect, useRef, type RefObject } from 'react';
import type { ZoomableInkViewportRef } from './types';

// Longest a stroke may suppress finger navigation without reporting its end.
const INK_INPUT_RELEASE_MS = 8000;

/**
 * Tells the viewport while native ink input is in progress so finger
 * navigation such as double-tap zoom never fires mid-stroke. Lasso and
 * selection gestures end without a drawing change, so callers also release on
 * selection changes, and a timer recovers if a platform never reports an end.
 */
export function useInkInputSuppression(viewport: RefObject<ZoomableInkViewportRef | null>) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const setInkInputActive = useCallback((active: boolean) => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    viewport.current?.setInkInputActive(active);
    if (active) {
      timer.current = setTimeout(() => {
        timer.current = null;
        viewport.current?.setInkInputActive(false);
      }, INK_INPUT_RELEASE_MS);
    }
  }, [viewport]);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  return setInkInputActive;
}
