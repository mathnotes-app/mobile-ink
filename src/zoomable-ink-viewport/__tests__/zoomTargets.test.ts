import { viewportPointToContent } from '../geometry';
import { isAtFitScale, resolveCenteredZoom, resolveDoubleTapZoom, resolveFitScale } from '../zoomTargets';

const W = 1180, H = 760;

describe('fit scale', () => {
  it('fits a narrower page to a landscape viewport only when asked', () => {
    expect(resolveFitScale(true, W, 820, true, 0.25, 5)).toBeCloseTo(W / 820);
    expect(resolveFitScale(false, W, 820, true, 0.25, 5)).toBe(1);
    expect(resolveFitScale(true, 700, 820, true, 0.25, 5)).toBe(1);
    expect(resolveFitScale(true, W, 820, true, 0.25, 1.2)).toBe(1.2);
    expect(resolveFitScale(false, W, 820, true, 1.5, 5)).toBe(1.5);
  });
});

describe('double tap zoom', () => {
  it('zooms in from fit and centers the tapped content', () => {
    const target = resolveDoubleTapZoom(1, 0, -300, 900, 200, W, H, 1, 2, 5)!;
    expect(target.scale).toBe(2);
    const tapped = viewportPointToContent(900, 200, 1, 0, -300, W, H);
    const centered = viewportPointToContent(W / 2, H / 2, target.scale, target.translateX, target.translateY, W, H);
    expect(centered.x).toBeCloseTo(tapped.x);
    expect(centered.y).toBeCloseTo(tapped.y);
  });

  it('returns to fit from any zoom and keeps the tapped content under the finger', () => {
    for (const scale of [0.5, 3]) {
      const target = resolveDoubleTapZoom(scale, -120, -900, 400, 500, W, H, 1.44, 2, 5)!;
      expect(target.scale).toBe(1.44);
      const before = viewportPointToContent(400, 500, scale, -120, -900, W, H);
      const after = viewportPointToContent(400, 500, target.scale, target.translateX, target.translateY, W, H);
      expect(after.x).toBeCloseTo(before.x);
      expect(after.y).toBeCloseTo(before.y);
    }
  });

  it('caps the zoom at maxScale and does nothing when fit is already the maximum', () => {
    expect(resolveDoubleTapZoom(2, 0, 0, 10, 10, W, H, 2, 4, 5)!.scale).toBe(5);
    expect(resolveDoubleTapZoom(5, 0, 0, 10, 10, W, H, 5, 2, 5)).toBeNull();
  });

  it('treats a scale within two percent of fit as fit', () => {
    expect(isAtFitScale(1.01, 1)).toBe(true);
    expect(isAtFitScale(1.05, 1)).toBe(false);
  });
});

it('zooms around the viewport center', () => {
  const target = resolveCenteredZoom(1.5, 30, -400, 3, W, H);
  const before = viewportPointToContent(W / 2, H / 2, 1.5, 30, -400, W, H);
  const after = viewportPointToContent(W / 2, H / 2, 3, target.translateX, target.translateY, W, H);
  expect(after.x).toBeCloseTo(before.x);
  expect(after.y).toBeCloseTo(before.y);
});
