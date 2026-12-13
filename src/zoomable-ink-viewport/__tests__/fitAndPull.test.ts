import {
  PULL_PAST_END_LIMIT,
  PULL_PAST_END_TRIGGER,
  fitScaleForWidth,
  getTranslationBounds,
  rubberBand,
  shouldLockHorizontalTranslation,
  translateYForContentY,
  viewportPointToContent,
} from '../geometry';

describe('fit to width', () => {
  it('fills a wide container and never shrinks below 1x', () => {
    expect(fitScaleForWidth(1376, 820, 16)).toBeCloseTo(1376 / 852);
    expect(fitScaleForWidth(390, 820, 16)).toBe(1);
    expect(fitScaleForWidth(0, 820, 16)).toBe(1);
    expect(fitScaleForWidth(1000, 0, 0)).toBe(1);
  });

  it('keeps horizontal pan locked at the fit scale so the page cannot drift sideways', () => {
    const scale = fitScaleForWidth(1376, 820, 16);
    expect(shouldLockHorizontalTranslation(scale, 820, 1376, true, true)).toBe(true);
  });

  it('places the requested content y at the requested screen y at any scale', () => {
    for (const scale of [1, 1.3, 1.6, 2.4]) {
      const translateY = translateYForContentY(1077, scale, 1000, 0);
      expect(viewportPointToContent(0, 0, scale, 0, translateY, 1376, 1000).y).toBeCloseTo(1077);
    }
    // The document top at 1x keeps the historical translateY of 0.
    expect(translateYForContentY(16, 1, 1000, 16)).toBe(0);
  });

  it('maps the screen edges of a fitted page back to the page edges in content coordinates', () => {
    // Hosts lay out overlays in unscaled content coordinates (page centered in the container).
    const containerWidth = 1376, pageWidth = 820, pad = 16;
    const scale = fitScaleForWidth(containerWidth, pageWidth, pad);
    const pageLeft = (containerWidth - pageWidth) / 2;
    const left = viewportPointToContent(pad * scale, 0, scale, 0, 0, containerWidth, 1000).x;
    const right = viewportPointToContent(containerWidth - pad * scale, 0, scale, 0, 0, containerWidth, 1000).x;
    expect(left).toBeCloseTo(pageLeft);
    expect(right).toBeCloseTo(pageLeft + pageWidth);
  });

  it('the fitted document top sits at the top pan bound', () => {
    const scale = fitScaleForWidth(1376, 820, 16);
    const bounds = getTranslationBounds(scale, 1376, 1000, 820, 1061 * 3, 16, true);
    expect(translateYForContentY(16, scale, 1000, 16)).toBeCloseTo(bounds.maxY);
  });
});

describe('pull past end', () => {
  it('rubber-bands with resistance and never exceeds the limit', () => {
    expect(rubberBand(0, 140)).toBe(0);
    expect(rubberBand(-20, 140)).toBe(0);
    const small = rubberBand(20, 140);
    expect(small).toBeGreaterThan(0);
    expect(small).toBeLessThan(20);
    expect(rubberBand(200, 140)).toBeGreaterThan(rubberBand(100, 140));
    expect(rubberBand(1e6, 140)).toBeLessThan(140);
  });

  it('reaches the add-page trigger after a deliberate, not accidental, drag', () => {
    expect(rubberBand(60, PULL_PAST_END_LIMIT)).toBeLessThan(PULL_PAST_END_TRIGGER);
    expect(rubberBand(160, PULL_PAST_END_LIMIT)).toBeGreaterThanOrEqual(PULL_PAST_END_TRIGGER);
  });
});
