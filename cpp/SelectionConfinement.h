#pragma once

#include <include/core/SkPoint.h>
#include <include/core/SkRect.h>

#include <cstddef>
#include <unordered_set>
#include <vector>

#include "DrawingTypes.h"

namespace nativedrawing {

// Where a moved or resized selection may go. None leaves it unconfined.
// Canvas keeps it on the canvas. Page keeps it on the page it started on,
// where pages split the canvas height into equal bands.
enum class SelectionConfinement { None = 0, Canvas = 1, Page = 2 };

// Converts a platform value; unknown values mean None.
SelectionConfinement selectionConfinementFromInt(int value);

// The area a selection with `selection` bounds may occupy, or an empty rect
// when unconfined. Page mode uses the page holding the selection's center.
SkRect selectionConfinementArea(SelectionConfinement mode, int pageCount,
                                float canvasWidth, float canvasHeight, const SkRect& selection);

struct SelectionOffsetRange {
    float minDx;
    float maxDx;
    float minDy;
    float maxDy;
};

// Offsets that keep `selection` inside `area`. An empty area allows any
// offset. A selection already past an edge may not move further out, and
// one larger than the area cannot move along that axis, so it never jumps.
SelectionOffsetRange selectionOffsetRange(const SkRect& selection, const SkRect& area);

// Bounds of the selected strokes' points, or an empty rect without points.
SkRect selectedPointBounds(const std::vector<Stroke>& strokes, const std::unordered_set<size_t>& selected);

// Clamps a point into `area`; an empty area leaves it unchanged.
SkPoint clampPointToArea(float x, float y, const SkRect& area);

}  // namespace nativedrawing
