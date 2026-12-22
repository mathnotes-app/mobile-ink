import { CHISEL_HIGHLIGHTER_TOOL_TYPE, EVEN_PEN_TOOL_TYPE, isInkHighlighterTip, nativeToolType } from '../highlighterTip';

it('keeps every tool and the round highlighter on their historical native names', () => {
  for (const tool of ['pen', 'highlighter', 'eraser', 'select', 'crayon', 'calligraphy']) {
    expect(nativeToolType(tool)).toBe(tool);
    expect(nativeToolType(tool, 'round')).toBe(tool);
  }
});

it('maps only the chisel highlighter to its stroke tool type', () => {
  expect(nativeToolType('highlighter', 'chisel')).toBe(CHISEL_HIGHLIGHTER_TOOL_TYPE);
  expect(nativeToolType('pen', 'chisel')).toBe('pen');
  expect(nativeToolType('eraser', 'chisel')).toBe('eraser');
});

it('maps only an even-width pen to its tool name', () => {
  expect(nativeToolType('pen', undefined, true)).toBe(EVEN_PEN_TOOL_TYPE);
  expect(nativeToolType('pen', undefined, false)).toBe('pen');
  expect(nativeToolType('highlighter', 'round', true)).toBe('highlighter');
  expect(nativeToolType('highlighter', 'chisel', true)).toBe(CHISEL_HIGHLIGHTER_TOOL_TYPE);
  expect(nativeToolType('calligraphy', undefined, true)).toBe('calligraphy');
});

it('validates stored tip values', () => {
  expect(isInkHighlighterTip('round')).toBe(true);
  expect(isInkHighlighterTip('chisel')).toBe(true);
  for (const value of ['square', '', null, undefined, 1, {}]) expect(isInkHighlighterTip(value)).toBe(false);
});
