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

namespace {

// The page holding `y`, for pages of `pageHeight` splitting the canvas.
float pageIndexForY(float y, float pageHeight, int pageCount) {
    const float finiteY = std::isfinite(y) ? y : 0.0f;
    // Clamp before converting: a float outside int's range is undefined to cast.
    return std::clamp(std::floor(finiteY / pageHeight), 0.0f, static_cast<float>(pageCount - 1));
}

bool confinementApplies(SelectionConfinement mode, float canvasWidth, float canvasHeight) {
    return mode != SelectionConfinement::None && canvasWidth > 0.0f && canvasHeight > 0.0f;
}

// Keeps [start, start + size] inside [low, high]; size never exceeds the span.
float clampSpanStart(float start, float size, float low, float high) {
    return std::clamp(start, low, std::max(low, high - size));
}

}  // namespace

SkRect selectionConfinementArea(SelectionConfinement mode, int pageCount,
                                float canvasWidth, float canvasHeight, const SkRect& selection) {
    if (!confinementApplies(mode, canvasWidth, canvasHeight)) {
        return SkRect::MakeEmpty();
    }
    if (mode == SelectionConfinement::Canvas || pageCount <= 1) {
        return SkRect::MakeWH(canvasWidth, canvasHeight);
    }
    const float pageHeight = canvasHeight / static_cast<float>(pageCount);
    const float page = pageIndexForY(selection.centerY(), pageHeight, pageCount);
    return SkRect::MakeXYWH(0.0f, page * pageHeight, canvasWidth, pageHeight);
}

PastePlacement confinedPastePlacement(SelectionConfinement mode, int pageCount, int targetPage,
                                      float canvasWidth, float canvasHeight, const SkRect& copied,
                                      float offsetX, float offsetY) {
    const PastePlacement plain{copied.fLeft, copied.fTop, 1.0f, offsetX, offsetY};
    if (!confinementApplies(mode, canvasWidth, canvasHeight) || !copied.isFinite() ||
        copied.fRight < copied.fLeft || copied.fBottom < copied.fTop) {
        return plain;
    }

    // Where the copies would land unconfined, moved onto the target page.
    SkRect desired = copied.makeOffset(offsetX, offsetY);
    SkRect area = SkRect::MakeWH(canvasWidth, canvasHeight);
    if (mode == SelectionConfinement::Page && pageCount > 1) {
        const float pageHeight = canvasHeight / static_cast<float>(pageCount);
        const float sourcePage = pageIndexForY(copied.centerY(), pageHeight, pageCount);
        const float page = targetPage >= 0 && targetPage < pageCount ? static_cast<float>(targetPage) : sourcePage;
        desired.offset(0.0f, (page - sourcePage) * pageHeight);
        area = SkRect::MakeXYWH(0.0f, page * pageHeight, canvasWidth, pageHeight);
    }

    float scale = 1.0f;
    if (copied.width() > area.width()) scale = std::min(scale, area.width() / copied.width());
    if (copied.height() > area.height()) scale = std::min(scale, area.height() / copied.height());
    const float left = clampSpanStart(desired.fLeft, copied.width() * scale, area.fLeft, area.fRight);
    const float top = clampSpanStart(desired.fTop, copied.height() * scale, area.fTop, area.fBottom);
    return {copied.fLeft, copied.fTop, scale, left - copied.fLeft, top - copied.fTop};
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

SkRect inkPointBounds(const std::vector<Stroke>& strokes) {
    SkRect bounds = SkRect::MakeLTRB(std::numeric_limits<float>::max(), std::numeric_limits<float>::max(),
        std::numeric_limits<float>::lowest(), std::numeric_limits<float>::lowest());
    for (const auto& stroke : strokes) {
        if (stroke.isEraser) continue;
        for (const auto& point : stroke.points) {
            bounds.fLeft = std::min(bounds.fLeft, point.x);
            bounds.fTop = std::min(bounds.fTop, point.y);
            bounds.fRight = std::max(bounds.fRight, point.x);
            bounds.fBottom = std::max(bounds.fBottom, point.y);
        }
    }
    return bounds;
}

void scaleStrokeCopies(std::vector<Stroke>& copies, const PastePlacement& placement) {
    if (placement.scale == 1.0f) return;
    const float scale = placement.scale;
    auto scaled = [&](float value, float pivot) { return pivot + (value - pivot) * scale; };
    for (auto& stroke : copies) {
        for (auto& point : stroke.points) {
            point.x = scaled(point.x, placement.pivotX);
            point.y = scaled(point.y, placement.pivotY);
        }
        for (auto& circle : stroke.erasedBy) {
            circle.x = scaled(circle.x, placement.pivotX);
            circle.y = scaled(circle.y, placement.pivotY);
            circle.radius *= scale;
        }
        stroke.pathLength *= scale;
        stroke.cachedEraserCount = 0;
    }
}

}  // namespace nativedrawing
