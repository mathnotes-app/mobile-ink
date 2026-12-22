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
 * Native tool name of a pen whose width and opacity ignore pressure and tilt.
 * Only the tool has this name: finished strokes are saved as ordinary "pen"
 * strokes of constant width, so every engine version draws them the same way.
 */
export const EVEN_PEN_TOOL_TYPE = 'pen-even';

/**
 * The tool name sent to the native engine. The tip is stored with each stroke
 * through its tool type, so strokes keep the nib they were drawn with and
 * notebooks saved before this option stay round. `evenWidth` applies to the
 * pen and is recorded in the points of each stroke.
 */
export function nativeToolType(toolType: string, tip?: InkHighlighterTip, evenWidth?: boolean): string {
  if (toolType === 'pen' && evenWidth) return EVEN_PEN_TOOL_TYPE;
  return toolType === 'highlighter' && tip === 'chisel' ? CHISEL_HIGHLIGHTER_TOOL_TYPE : toolType;
}
