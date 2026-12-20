#include "ChiselNib.h"

#include <algorithm>
#include <array>
#include <cmath>
#include <vector>

#include <include/core/SkPathMeasure.h>

namespace nativedrawing {

namespace {

// Sampling step along the centerline. Each step contributes one convex sweep,
// so a straight run is exact and curves are approximated to well under a
// pixel at this spacing.
constexpr float kSampleStep = 2.0f;

float cross(const SkPoint& o, const SkPoint& a, const SkPoint& b) {
    return (a.fX - o.fX) * (b.fY - o.fY) - (a.fY - o.fY) * (b.fX - o.fX);
}

// Andrew's monotone chain. Returns the hull in counter-clockwise order (in a
// y-down space this is visually clockwise); every sweep uses the same
// orientation so the winding union never cancels.
std::vector<SkPoint> convexHull(std::vector<SkPoint> points) {
    std::sort(points.begin(), points.end(), [](const SkPoint& a, const SkPoint& b) {
        return a.fX < b.fX || (a.fX == b.fX && a.fY < b.fY);
    });
    points.erase(std::unique(points.begin(), points.end()), points.end());
    if (points.size() < 3) return points;
    std::vector<SkPoint> hull(points.size() * 2);
    size_t k = 0;
    for (const auto& p : points) {
        while (k >= 2 && cross(hull[k - 2], hull[k - 1], p) <= 0) --k;
        hull[k++] = p;
    }
    for (size_t i = points.size() - 1, lower = k + 1; i > 0; --i) {
        const auto& p = points[i - 1];
        while (k >= lower && cross(hull[k - 2], hull[k - 1], p) <= 0) --k;
        hull[k++] = p;
    }
    hull.resize(k - 1);
    return hull;
}

std::array<SkPoint, 4> nibCorners(const SkPoint& center, float halfBroad, float halfThin) {
    return {{
        {center.fX - halfThin, center.fY - halfBroad},
        {center.fX + halfThin, center.fY - halfBroad},
        {center.fX + halfThin, center.fY + halfBroad},
        {center.fX - halfThin, center.fY + halfBroad},
    }};
}

void addPolygon(SkPath& path, const std::vector<SkPoint>& polygon) {
    if (polygon.size() < 3) return;
    path.moveTo(polygon[0]);
    for (size_t i = 1; i < polygon.size(); ++i) path.lineTo(polygon[i]);
    path.close();
}

void addSweep(SkPath& path, const SkPoint& from, const SkPoint& to, float halfBroad, float halfThin) {
    const auto a = nibCorners(from, halfBroad, halfThin);
    const auto b = nibCorners(to, halfBroad, halfThin);
    std::vector<SkPoint> corners(a.begin(), a.end());
    corners.insert(corners.end(), b.begin(), b.end());
    addPolygon(path, convexHull(std::move(corners)));
}

}  // namespace

bool isChiselHighlighterToolType(const std::string& toolType) {
    return toolType == kChiselHighlighterToolType;
}

SkPath buildChiselNibPath(const SkPath& centerline, float width) {
    SkPath result;
    result.setFillType(SkPathFillType::kWinding);
    if (!std::isfinite(width) || width <= 0 || centerline.isEmpty()) return result;
    const float halfBroad = width * 0.5f;
    const float halfThin = std::max(0.75f, width * kChiselThicknessRatio * 0.5f);

    SkPathMeasure measure(centerline, false);
    bool anyContour = false;
    do {
        const float length = measure.getLength();
        SkPoint previous;
        if (!measure.getPosTan(0, &previous, nullptr)) continue;
        anyContour = true;
        if (!(length > 0)) {
            addSweep(result, previous, previous, halfBroad, halfThin);
            continue;
        }
        const int steps = std::max(1, static_cast<int>(std::ceil(length / kSampleStep)));
        for (int step = 1; step <= steps; ++step) {
            SkPoint next;
            if (!measure.getPosTan(length * step / steps, &next, nullptr)) break;
            addSweep(result, previous, next, halfBroad, halfThin);
            previous = next;
        }
    } while (measure.nextContour());

    if (!anyContour) {
        // A tap: the path holds a point but no measurable contour.
        const SkRect bounds = centerline.getBounds();
        const SkPoint center = {bounds.centerX(), bounds.centerY()};
        addSweep(result, center, center, halfBroad, halfThin);
    }
    return result;
}

}  // namespace nativedrawing
