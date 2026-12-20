#pragma once

#include <string>
#include <include/core/SkPath.h>

namespace nativedrawing {

/** Tool type stored on chisel-tip highlighter strokes. */
inline constexpr const char* kChiselHighlighterToolType = "highlighter-chisel";

bool isChiselHighlighterToolType(const std::string& toolType);

/**
 * Fill path of a flat chisel nib dragged along `centerline`.
 *
 * The nib is a rectangle `width` tall (its broad edge is vertical) and
 * `width * kChiselThicknessRatio` wide, held at a fixed angle: horizontal
 * strokes are full height with square ends, vertical strokes are narrow. The
 * result is a union of convex sweeps that must be filled with the returned
 * winding fill type in one draw, so overlaps never darken a multiply blend.
 */
SkPath buildChiselNibPath(const SkPath& centerline, float width);

inline constexpr float kChiselThicknessRatio = 0.25f;

}  // namespace nativedrawing
