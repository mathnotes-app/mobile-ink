import { parseSelectionImage, selectionImageArguments } from '../selectionImage';

describe('selection image bridge', () => {
  it('defaults to a transparent 2x image without padding', () => {
    expect(selectionImageArguments({})).toEqual([2, 0, 'transparent']);
    expect(selectionImageArguments({ scale: 3, padding: 12, background: '#FFFFFF' })).toEqual([3, 12, '#FFFFFF']);
  });

  it('rejects options the native renderer cannot honor', () => {
    expect(() => selectionImageArguments({ scale: 0 })).toThrow();
    expect(() => selectionImageArguments({ scale: 9 })).toThrow();
    expect(() => selectionImageArguments({ padding: -1 })).toThrow();
    expect(() => selectionImageArguments({ background: 'white' })).toThrow();
    expect(() => selectionImageArguments({ background: '#FFFFFF80' })).toThrow();
  });

  it('parses images, empty selections and native errors', () => {
    const image = { uri: 'data:image/png;base64,AA==', x: 1, y: 2, width: 3, height: 4 };
    expect(parseSelectionImage(image)).toEqual(image);
    expect(parseSelectionImage({ empty: true })).toBeNull();
    expect(() => parseSelectionImage({ error: 'boom' })).toThrow('boom');
    expect(() => parseSelectionImage(null)).toThrow();
    expect(() => parseSelectionImage({ ...image, uri: 'file:///x.png' })).toThrow();
    expect(() => parseSelectionImage({ ...image, width: 0 })).toThrow();
  });
});
