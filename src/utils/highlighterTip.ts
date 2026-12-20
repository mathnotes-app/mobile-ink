/**
 * Highlighter nib shape. "round" is the historical highlighter. "chisel" is a
 * flat nib held at a fixed angle: square ends, full height on horizontal
 * strokes and a narrow line on vertical ones.
 */
export type InkHighlighterTip = 'round' | 'chisel';

export const INK_HIGHLIGHTER_TIPS: readonly InkHighlighterTip[] = ['round', 'chisel'];

/** Native and serialized tool type of a chisel-tip highlighter stroke. */
export const CHISEL_HIGHLIGHTER_TOOL_TYPE = 'highlighter-chisel';

export const isInkHighlighterTip = (value: unknown): value is InkHighlighterTip =>
  value === 'round' || value === 'chisel';

/**
 * The tool name sent to the native engine. The tip is stored with each stroke
 * through its tool type, so strokes keep the nib they were drawn with and
 * notebooks saved before this option stay round.
 */
export function nativeToolType(toolType: string, tip?: InkHighlighterTip): string {
  return toolType === 'highlighter' && tip === 'chisel' ? CHISEL_HIGHLIGHTER_TOOL_TYPE : toolType;
}
