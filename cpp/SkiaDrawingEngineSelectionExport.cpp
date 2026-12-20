#include "SkiaDrawingEngine.h"

#include "DrawingSelection.h"

#include <algorithm>
#include <cmath>
#include <vector>

#include <include/core/SkColorFilter.h>
#include <include/core/SkData.h>
#include <include/core/SkImage.h>
#include <include/core/SkImageInfo.h>
#include <include/core/SkSurface.h>
#include <include/encode/SkPngEncoder.h>

namespace nativedrawing {

namespace {

// Hosts copy selections to other apps; a selection larger than this is
// rendered at a reduced scale instead of allocating an unbounded bitmap.
constexpr int kMaxSelectionImageDimension = 4096;

}  // namespace

std::vector<uint8_t> SkiaDrawingEngine::renderSelectionPng(
    float outputScale,
    float padding,
    uint32_t backgroundArgb,
    float outBounds[4]
) {
    std::lock_guard<std::recursive_mutex> lock(stateMutex_);

    if (selectedIndices_.empty() || !std::isfinite(outputScale) || outputScale <= 0.0f ||
        !std::isfinite(padding) || padding < 0.0f) {
        return {};
    }
    const std::vector<float> bounds = selection_->getSelectionBounds(strokes_, selectedIndices_);
    if (bounds.size() != 4) return {};
    const float left = bounds[0] - padding;
    const float top = bounds[1] - padding;
    const float width = bounds[2] - bounds[0] + padding * 2.0f;
    const float height = bounds[3] - bounds[1] + padding * 2.0f;
    if (!std::isfinite(left) || !std::isfinite(top) || !std::isfinite(width) || !std::isfinite(height) ||
        width <= 0.0f || height <= 0.0f) {
        return {};
    }

    const float limit = static_cast<float>(kMaxSelectionImageDimension);
    const float scale = std::min(outputScale, std::min(limit / width, limit / height));
    const int pixelWidth = std::max(1, static_cast<int>(std::ceil(width * scale)));
    const int pixelHeight = std::max(1, static_cast<int>(std::ceil(height * scale)));
    sk_sp<SkSurface> surface = SkSurfaces::Raster(SkImageInfo::MakeN32Premul(pixelWidth, pixelHeight));
    if (!surface) return {};

    SkCanvas* canvas = surface->getCanvas();
    canvas->clear(static_cast<SkColor>(backgroundArgb));
    canvas->scale(scale, scale);
    canvas->translate(-left, -top);

    // Copies carry authored colors, never the on-screen dark-paper
    // presentation. Suspend the display filter without invalidating caches.
    const sk_sp<SkColorFilter> displayFilter = displayInkFilter_;
    displayInkFilter_ = nullptr;
    std::vector<size_t> ordered(selectedIndices_.begin(), selectedIndices_.end());
    std::sort(ordered.begin(), ordered.end());
    for (size_t index : ordered) {
        if (index >= strokes_.size()) continue;
        const Stroke& stroke = strokes_[index];
        if (stroke.isEraser) continue;
        renderExportStroke(canvas, stroke);
    }
    displayInkFilter_ = displayFilter;

    sk_sp<SkImage> snapshot = surface->makeImageSnapshot();
    if (!snapshot) return {};
    sk_sp<SkData> png = SkPngEncoder::Encode(nullptr, snapshot.get(), {});
    if (!png || png->size() == 0) return {};
    if (outBounds) {
        outBounds[0] = left;
        outBounds[1] = top;
        outBounds[2] = left + width;
        outBounds[3] = top + height;
    }
    const uint8_t* bytes = static_cast<const uint8_t*>(png->data());
    return std::vector<uint8_t>(bytes, bytes + png->size());
}

} // namespace nativedrawing
