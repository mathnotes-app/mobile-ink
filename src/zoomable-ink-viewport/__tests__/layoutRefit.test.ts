import { viewportPointToContent } from '../geometry';
import { resolveLayoutRefit, type LayoutRefitInput } from '../layoutRefit';

const PAGE = 852, PAD = 16, H = 760;
const base: LayoutRefitInput = {
  fitContentToWidth: true, isLandscape: true, contentWidth: PAGE, contentPadding: PAD, startingScale: 1, minScale: 0.25,
  maxScale: 5, prevWidth: 590, prevHeight: H, width: 1180, height: H, scale: 1, translateY: -2400,
};
const contentAtTopEdge = (scale: number, translateY: number, width: number, height: number) =>
  viewportPointToContent(0, PAD, scale, 0, translateY, width, height).y;

describe('width-only resize', () => {
  it('refits a viewport at fit when Split View widens from 590 to 1180 and keeps the top content', () => {
    const refit = resolveLayoutRefit(base);
    expect(refit.kind).toBe('fit');
    if (refit.kind !== 'fit') return;
    expect(refit.scale).toBeCloseTo(1180 / PAGE);
    expect(refit.translateX).toBe(0);
    expect(contentAtTopEdge(refit.scale, refit.translateY, 1180, H))
      .toBeCloseTo(contentAtTopEdge(1, base.translateY, 590, H));
  });

  it('refits back down when the pane narrows again', () => {
    const wide = 1180 / PAGE;
    const refit = resolveLayoutRefit({ ...base, prevWidth: 1180, width: 590, scale: wide, translateY: -3300 });
    expect(refit).toMatchObject({ kind: 'fit', scale: 1, translateX: 0 });
    if (refit.kind !== 'fit') return;
    expect(contentAtTopEdge(1, refit.translateY, 590, H)).toBeCloseTo(contentAtTopEdge(wide, -3300, 1180, H));
  });

  it('tracks a live resize from one fit width to the next', () => {
    const refit = resolveLayoutRefit({ ...base, prevWidth: 1000, width: 1100, scale: 1000 / PAGE });
    expect(refit).toMatchObject({ kind: 'fit', scale: 1100 / PAGE });
  });

  it('keeps a zoomed viewport at its scale', () => {
    expect(resolveLayoutRefit({ ...base, scale: 2 })).toEqual({ kind: 'none' });
    expect(resolveLayoutRefit({ ...base, scale: 0.6 })).toEqual({ kind: 'none' });
  });

  it('leaves the transform alone without fitContentToWidth', () => {
    expect(resolveLayoutRefit({ ...base, fitContentToWidth: false })).toEqual({ kind: 'none' });
  });

  it('ignores sub-pixel width noise and widths whose fit does not change', () => {
    expect(resolveLayoutRefit({ ...base, prevWidth: 1180, width: 1180.3, scale: 1180 / PAGE })).toEqual({ kind: 'none' });
    expect(resolveLayoutRefit({ ...base, prevWidth: 500, width: 700, translateY: -50 })).toEqual({ kind: 'none' });
  });
});

describe('other layout changes keep their behavior', () => {
  it('does not move the document for a keyboard (height-only) change', () => {
    expect(resolveLayoutRefit({ ...base, prevWidth: 1180, width: 1180, scale: 1180 / PAGE, height: 400 }))
      .toEqual({ kind: 'none' });
  });

  it('fits on first layout only when the fit differs from the starting scale', () => {
    expect(resolveLayoutRefit({ ...base, prevWidth: 0, prevHeight: 0, translateY: 0 }))
      .toMatchObject({ kind: 'fit', scale: 1180 / PAGE });
    expect(resolveLayoutRefit({ ...base, prevWidth: 0, prevHeight: 0, width: 700, translateY: 0 }))
      .toEqual({ kind: 'none' });
  });

  it('refits on rotation with fit-to-width, even when zoomed, and resets without it', () => {
    const rotation = { ...base, prevWidth: 820, prevHeight: 1180, width: 1180, height: 820, scale: 3 };
    expect(resolveLayoutRefit(rotation)).toMatchObject({ kind: 'fit', scale: 1180 / PAGE });
    expect(resolveLayoutRefit({ ...rotation, fitContentToWidth: false })).toEqual({ kind: 'reset' });
  });
});
