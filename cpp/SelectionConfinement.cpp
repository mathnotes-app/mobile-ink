#include "SelectionConfinement.h"

#include <algorithm>
#include <cmath>
#include <limits>

namespace nativedrawing {

SelectionConfinement selectionConfinementFromInt(int value) {
    switch (value) {
        case 1: return SelectionConfinement::Canvas;
        case 2: return SelectionConfinement::Page;
        default: return SelectionConfinement::None;
    }
}

SkRect selectionConfinementArea(SelectionConfinement mode, int pageCount,
                                float canvasWidth, float canvasHeight, const SkRect& selection) {
    if (mode == SelectionConfinement::None || !(canvasWidth > 0.0f) || !(canvasHeight > 0.0f)) {
        return SkRect::MakeEmpty();
    }
    if (mode == SelectionConfinement::Canvas || pageCount <= 1) {
        return SkRect::MakeWH(canvasWidth, canvasHeight);
    }
    const float pageHeight = canvasHeight / static_cast<float>(pageCount);
    const float centerY = std::isfinite(selection.centerY()) ? selection.centerY() : 0.0f;
    // Clamp before converting: a float outside int's range is undefined to cast.
    const float page = std::clamp(std::floor(centerY / pageHeight), 0.0f, static_cast<float>(pageCount - 1));
    return SkRect::MakeXYWH(0.0f, page * pageHeight, canvasWidth, pageHeight);
}

namespace {

// Offsets along one axis keeping [low, high] inside [areaLow, areaHigh],
// widened to include 0 so an out-of-area selection does not jump.
void axisRange(float low, float high, float areaLow, float areaHigh, float& outMin, float& outMax) {
    outMin = std::min(areaLow - low, 0.0f);
    outMax = std::max(areaHigh - high, 0.0f);
}

}  // namespace

SelectionOffsetRange selectionOffsetRange(const SkRect& selection, const SkRect& area) {
    constexpr float kUnbounded = std::numeric_limits<float>::infinity();
    if (area.isEmpty() || !selection.isFinite()) {
        return {-kUnbounded, kUnbounded, -kUnbounded, kUnbounded};
    }
    SelectionOffsetRange range{};
    axisRange(selection.fLeft, selection.fRight, area.fLeft, area.fRight, range.minDx, range.maxDx);
    axisRange(selection.fTop, selection.fBottom, area.fTop, area.fBottom, range.minDy, range.maxDy);
    return range;
}

SkRect selectedPointBounds(const std::vector<Stroke>& strokes, const std::unordered_set<size_t>& selected) {
    SkRect bounds = SkRect::MakeEmpty();
    bool hasPoint = false;
    for (size_t index : selected) {
        if (index >= strokes.size()) continue;
        for (const auto& point : strokes[index].points) {
            if (!hasPoint) {
                bounds = SkRect::MakeLTRB(point.x, point.y, point.x, point.y);
                hasPoint = true;
            } else {
                bounds.fLeft = std::min(bounds.fLeft, point.x);
                bounds.fTop = std::min(bounds.fTop, point.y);
                bounds.fRight = std::max(bounds.fRight, point.x);
                bounds.fBottom = std::max(bounds.fBottom, point.y);
            }
        }
    }
    return bounds;
}

SkPoint clampPointToArea(float x, float y, const SkRect& area) {
    if (area.isEmpty()) return SkPoint::Make(x, y);
    return SkPoint::Make(std::clamp(x, area.fLeft, area.fRight), std::clamp(y, area.fTop, area.fBottom));
}

}  // namespace nativedrawing
