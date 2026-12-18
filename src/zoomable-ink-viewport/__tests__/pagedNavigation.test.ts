import {
  canSwipePages,
  getPageBandScreenEdges,
  getPageBandTranslationBounds,
  pageIndexAtViewportCenter,
  pageTopTranslateY,
  resolvePageSlideOffset,
  resolvePageSwipe,
} from '../pagedNavigation';

const W = 1180, H = 760, PAD = 24, PAGE_W = 820, PAGE_H = 1061;

describe('page band bounds', () => {
  it.each([1, 1.44, 2.5])('pins the page top and bottom to the padded viewport edges at %sx', scale => {
    for (const page of [0, 3]) {
      const bounds = getPageBandTranslationBounds(scale, W, H, PAGE_W, PAD, page, PAGE_H);
      const top = getPageBandScreenEdges(scale, bounds.maxY, H, PAD, page, PAGE_H);
      const bottom = getPageBandScreenEdges(scale, bounds.minY, H, PAD, page, PAGE_H);
      expect(top.top).toBeCloseTo(PAD);
      expect(bottom.bottom).toBeCloseTo(H - PAD);
      expect(bounds.minY).toBeLessThan(bounds.maxY);
    }
  });

  it('keeps a page shorter than the viewport pinned to its top', () => {
    const bounds = getPageBandTranslationBounds(0.5, W, H, PAGE_W, PAD, 2, PAGE_H);
    expect(bounds.minY).toBe(bounds.maxY);
    expect(getPageBandScreenEdges(0.5, bounds.maxY, H, PAD, 2, PAGE_H).top).toBeCloseTo(PAD);
  });

  it('allows horizontal panning only when the zoomed page is wider than the viewport', () => {
    expect(getPageBandTranslationBounds(3, W, H, PAGE_W, PAD, 0, PAGE_H).maxX).toBeCloseTo((PAGE_W * 3 - W) / 2);
    expect(canSwipePages(false, 3, PAGE_W, W)).toBe(false);
    expect(canSwipePages(false, W / PAGE_W, PAGE_W, W)).toBe(true);
    expect(canSwipePages(true, 3, PAGE_W, W)).toBe(true);
  });

  it('finds the page at the viewport center', () => {
    const bounds = getPageBandTranslationBounds(1, W, H, PAGE_W, PAD, 4, PAGE_H);
    expect(pageIndexAtViewportCenter(1, 0, bounds.maxY, W, H, PAD, PAGE_H, 10)).toBe(4);
    expect(pageIndexAtViewportCenter(1, 0, 10_000_000, W, H, PAD, PAGE_H, 10)).toBe(0);
    expect(pageIndexAtViewportCenter(1, 0, -10_000_000, W, H, PAD, PAGE_H, 10)).toBe(9);
  });
});

describe('page swipe resolution', () => {
  it('turns forward on a long left drag and back on a long right drag', () => {
    expect(resolvePageSwipe(-W * 0.3, 0, W, 2, 5, false)).toEqual({ kind: 'turn', targetPage: 3, direction: 1 });
    expect(resolvePageSwipe(W * 0.3, 0, W, 2, 5, false)).toEqual({ kind: 'turn', targetPage: 1, direction: -1 });
  });

  it('turns on a quick flick and settles a short or reversed drag', () => {
    expect(resolvePageSwipe(-40, -900, W, 2, 5, false)).toMatchObject({ kind: 'turn', targetPage: 3 });
    expect(resolvePageSwipe(-40, 0, W, 2, 5, false)).toEqual({ kind: 'cancel' });
    expect(resolvePageSwipe(-W * 0.4, 900, W, 2, 5, false)).toEqual({ kind: 'cancel' });
    expect(resolvePageSwipe(0, -900, W, 2, 5, false)).toEqual({ kind: 'cancel' });
  });

  it('asks for a page past the last page only when the host accepts one', () => {
    expect(resolvePageSwipe(-W * 0.5, 0, W, 4, 5, true)).toEqual({ kind: 'pull' });
    expect(resolvePageSwipe(-W * 0.5, 0, W, 4, 5, false)).toEqual({ kind: 'cancel' });
    expect(resolvePageSwipe(W * 0.5, 0, W, 0, 5, true)).toEqual({ kind: 'cancel' });
  });

  it('resists dragging toward a missing page', () => {
    expect(resolvePageSlideOffset(-100, 2, 5, false)).toBe(-100);
    expect(resolvePageSlideOffset(-100, 4, 5, false)).toBeCloseTo(-30);
    expect(resolvePageSlideOffset(-100, 4, 5, true)).toBe(-100);
    expect(resolvePageSlideOffset(100, 0, 5, true)).toBeCloseTo(30);
  });
});

describe('pageTopTranslateY', () => {
  it('places the page top at the padded top edge at any scale', () => {
    for (const scale of [0.5, 1, 1.6, 3]) {
      const translateY = pageTopTranslateY(scale, 900, 24, 2, 1000);
      // Screen y of the page top under a center-origin scale.
      const screenTop = 450 + translateY + scale * (24 + 2 * 1000 - 450);
      expect(screenTop).toBeCloseTo(24);
      expect(translateY).toBeCloseTo((24 - 450) * (1 - scale) - 2 * 1000 * scale);
    }
  });

  it('is the top bound of the page band', () => {
    expect(getPageBandTranslationBounds(1.4, 800, 900, 820, 24, 3, 1061).maxY)
      .toBeCloseTo(pageTopTranslateY(1.4, 900, 24, 3, 1061));
  });
});
