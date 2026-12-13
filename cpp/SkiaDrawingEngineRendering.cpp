#include "SkiaDrawingEngine.h"

#include "ActiveStrokeRenderer.h"
#include "BackgroundRenderer.h"
#include "BatchExporter.h"
#include "DrawingSelection.h"
#include "DisplayAppearance.h"
#include "PathRenderer.h"
#include "ShapeRecognition.h"

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <utility>

#include <include/core/SkData.h>
#include <include/core/SkImageInfo.h>
#include <include/core/SkRRect.h>
#include <include/core/SkSamplingOptions.h>
#include <include/encode/SkPngEncoder.h>

namespace nativedrawing {

void SkiaDrawingEngine::setInkDisplayTransform(bool dark, bool swapRedBlue) {
    std::lock_guard<std::recursive_mutex> lock(stateMutex_);
    if (dark == displayInkDark_ && swapRedBlue == displayInkSwap_) return;
    displayInkDark_ = dark;
    displayInkSwap_ = swapRedBlue;
    displayInkFilter_ = makeDisplayColorFilter(dark, swapRedBlue);
    displayInkColors_.clear();
    activeStrokeRenderer_->reset();
    markStrokeCachesDirty();
}

SkPaint SkiaDrawingEngine::displayInkPaint(const SkPaint& original) {
    if (!displayInkFilter_) return original;
    const SkColor color = original.getColor();
    auto found = displayInkColors_.find(color);
    if (found == displayInkColors_.end()) {
        const auto converted = displayInkFilter_->filterColor4f(SkColor4f::FromColor(color), nullptr, nullptr).toSkColor();
        found = displayInkColors_.emplace(color, converted).first;
    }
    SkPaint paint = original;
    paint.setColor(found->second);
    return paint;
}

namespace {


SkColor swapRedBlueChannels(SkColor color) {
    return SkColorSetARGB(
        SkColorGetA(color),
        SkColorGetB(color),
        SkColorGetG(color),
        SkColorGetR(color)
    );
}

void normalizeStrokeColorsForRasterExport(std::vector<Stroke>& strokes) {
    for (auto& stroke : strokes) {
        if (stroke.isEraser) {
            continue;
        }

        stroke.paint.setColor(swapRedBlueChannels(stroke.paint.getColor()));
    }
}

}  // namespace

void SkiaDrawingEngine::setBackgroundType(const char* backgroundType) {
    std::lock_guard<std::recursive_mutex> lock(stateMutex_);

    backgroundType_ = backgroundType ? backgroundType : "plain";
}

std::string SkiaDrawingEngine::getBackgroundType() const {
    std::lock_guard<std::recursive_mutex> lock(stateMutex_);
    return backgroundType_;
}

void SkiaDrawingEngine::setPdfBackgroundImage(sk_sp<SkImage> image) {
    std::lock_guard<std::recursive_mutex> lock(stateMutex_);

    pdfBackgroundImage_ = image;
}

void SkiaDrawingEngine::renderImageLayer(SkCanvas* canvas, const ImageLayer& layer) {
    if (!canvas || layer.hidden || !layer.image || layer.bounds.isEmpty() || layer.crop.isEmpty()) return;
    const float fullWidth = layer.bounds.width() / layer.crop.width();
    const float fullHeight = layer.bounds.height() / layer.crop.height();
    const float coverScale = std::max(fullWidth / layer.image->width(), fullHeight / layer.image->height());
    if (!std::isfinite(coverScale) || coverScale <= 0) return;
    const float sourceWidth = fullWidth / coverScale, sourceHeight = fullHeight / coverScale;
    const SkRect source = SkRect::MakeXYWH((layer.image->width() - sourceWidth) / 2,
        (layer.image->height() - sourceHeight) / 2, sourceWidth, sourceHeight);
    const SkRect target = SkRect::MakeXYWH(layer.bounds.left() - layer.crop.left() * fullWidth,
        layer.bounds.top() - layer.crop.top() * fullHeight, fullWidth, fullHeight);
    canvas->save();
    canvas->rotate(layer.rotation, layer.bounds.centerX(), layer.bounds.centerY());
    canvas->clipRRect(SkRRect::MakeRectXY(layer.bounds, layer.cornerRadius, layer.cornerRadius), SkClipOp::kIntersect, true);
    canvas->drawImageRect(layer.image, source, target, SkSamplingOptions(SkFilterMode::kLinear), nullptr,
        SkCanvas::kStrict_SrcRectConstraint);
    canvas->restore();
}

bool SkiaDrawingEngine::isPlaybackDimmed(const Stroke& stroke) const {
    return playbackActive_ && !stroke.isEraser && stroke.createdAtMs > playbackCursorMs_ &&
        stroke.createdAtMs <= playbackEndMs_ && stroke.createdAtMs >= playbackStartMs_;
}

size_t SkiaDrawingEngine::countPlaybackDimmed() const {
    if (!playbackActive_) return 0;
    size_t count = 0;
    for (const auto& stroke : strokes_) if (isPlaybackDimmed(stroke)) ++count;
    return count;
}

void SkiaDrawingEngine::setInkPlayback(bool active, int64_t startMs, int64_t endMs, int64_t cursorMs) {
    std::lock_guard<std::recursive_mutex> lock(stateMutex_);
    const bool windowChanged = active != playbackActive_ || startMs != playbackStartMs_ || endMs != playbackEndMs_;
    playbackActive_ = active;
    playbackStartMs_ = startMs;
    playbackEndMs_ = endMs;
    playbackCursorMs_ = cursorMs;
    // For a fixed window the dimmed set shrinks monotonically with the cursor,
    // so its size identifies it. Redraw only when it changes, not every tick.
    const size_t dimmed = countPlaybackDimmed();
    if (!windowChanged && dimmed == playbackDimmedCount_) return;
    playbackDimmedCount_ = dimmed;
    markStrokeCachesDirty();
}

void SkiaDrawingEngine::setRecordStrokeTimes(bool enabled) {
    std::lock_guard<std::recursive_mutex> lock(stateMutex_);
    recordStrokeTimes_ = enabled;
}

int64_t SkiaDrawingEngine::strokeTimeAt(float x, float y, float radius) const {
    std::lock_guard<std::recursive_mutex> lock(stateMutex_);
    for (size_t i = strokes_.size(); i-- > 0;) {
        const auto& stroke = strokes_[i];
        if (stroke.isEraser || stroke.createdAtMs <= 0 || stroke.points.empty() || !stroke.cachedHasVisiblePoints) continue;
        const float reach = radius + stroke.paint.getStrokeWidth() / 2;
        SkRect bounds = stroke.path.getBounds();
        bounds.outset(reach, reach);
        if (!bounds.contains(x, y)) continue;
        const float reachSquared = reach * reach;
        for (size_t p = 0; p < stroke.points.size(); ++p) {
            const auto& a = stroke.points[p];
            const auto& b = stroke.points[p + 1 < stroke.points.size() ? p + 1 : p];
            const float dx = b.x - a.x, dy = b.y - a.y;
            const float lengthSquared = dx * dx + dy * dy;
            const float t = lengthSquared > 0 ? std::clamp(((x - a.x) * dx + (y - a.y) * dy) / lengthSquared, 0.0f, 1.0f) : 0.0f;
            const float cx = a.x + t * dx - x, cy = a.y + t * dy - y;
            if (cx * cx + cy * cy <= reachSquared) return stroke.createdAtMs;
        }
    }
    return -1;
}

SkPaint SkiaDrawingEngine::strokeDisplayPaint(const Stroke& stroke, const SkPaint& paint) {
    SkPaint displayPaint = displayInkPaint(paint);
    if (isPlaybackDimmed(stroke)) displayPaint.setAlphaf(displayPaint.getAlphaf() * kPlaybackDimAlpha);
    return displayPaint;
}

void SkiaDrawingEngine::renderStrokeGeometry(SkCanvas* canvas, const Stroke& stroke, const SkPaint& paint) {
    if (!canvas) {
        return;
    }

    const SkPaint displayPaint = strokeDisplayPaint(stroke, paint);
    if (isRecognizedShapeToolType(stroke.toolType)) {
        SkPath shapePath = stroke.path;
        if (shapePath.isEmpty()) {
            buildRecognizedShapePath(stroke.toolType, stroke.points, shapePath);
        }

        if (shapePath.isEmpty()) {
            return;
        }

        SkPaint shapePaint = displayPaint;
        shapePaint.setStyle(SkPaint::kStroke_Style);
        shapePaint.setStrokeWidth(averageCalculatedWidth(stroke.points));
        shapePaint.setStrokeJoin(stroke.toolType == "shape-line"
            ? SkPaint::kRound_Join
            : SkPaint::kMiter_Join);
        shapePaint.setStrokeCap(stroke.toolType == "shape-line"
            ? SkPaint::kRound_Cap
            : SkPaint::kButt_Cap);
        canvas->drawPath(shapePath, shapePaint);
        return;
    }

    if (isCenterlineStrokedToolType(stroke.toolType)) {
        drawCenterlineStrokePath(canvas, stroke.points, stroke.path, displayPaint);
        return;
    }

    if (stroke.toolType == "crayon") {
        pathRenderer_->drawCrayonPath(canvas, stroke.points, displayPaint, false);
    } else if (stroke.toolType == "calligraphy") {
        pathRenderer_->drawCalligraphyPath(canvas, stroke.points, displayPaint, false);
    } else {
        pathRenderer_->drawVariableWidthPath(canvas, stroke.points, displayPaint, false);
    }
}

void SkiaDrawingEngine::renderExportStroke(SkCanvas* canvas, const Stroke& stroke) {
    SkPaint paint = stroke.paint;
    if (!stroke.isEraser) {
        paint.setColor(swapRedBlueChannels(paint.getColor()));
        paint.setAlpha(static_cast<uint8_t>(paint.getAlpha() * stroke.originalAlphaMod));
    }
    canvas->save();
    if (!stroke.erasedBy.empty()) {
        stroke.ensureEraserCacheValid();
        if (!stroke.cachedEraserPath.isEmpty()) {
            canvas->clipPath(stroke.cachedEraserPath, SkClipOp::kDifference);
        }
    }
    renderStrokeGeometry(canvas, stroke, paint);
    canvas->restore();
}

void SkiaDrawingEngine::redrawStrokes() {
    if (!needsStrokeRedraw_ || !strokeSurface_) return;

    SkCanvas* canvas = strokeSurface_->getCanvas();
    canvas->clear(SK_ColorTRANSPARENT);

    // Helper to render a single stroke with per-stroke eraser clipping
    auto renderStroke = [&](size_t i) {
        const auto& stroke = strokes_[i];
        SkPaint strokePaint = stroke.paint;

        if (!stroke.isEraser) {
            uint8_t baseAlpha = stroke.paint.getAlpha();
            strokePaint.setAlpha(static_cast<uint8_t>(baseAlpha * stroke.originalAlphaMod));
        }

        if (pendingDeleteIndices_.count(i) > 0) {
            strokePaint.setAlpha(strokePaint.getAlpha() * 0.3);
        }

        // Apply per-stroke eraser clipping if this stroke has been erased
        bool needsClipRestore = false;
        if (!stroke.erasedBy.empty()) {
            // Ensure cache is up-to-date (builds smooth capsule shapes between circles)
            stroke.ensureEraserCacheValid();
            if (!stroke.cachedEraserPath.isEmpty()) {
                // Clip out the erased regions (kDifference = draw everywhere EXCEPT cached path)
                canvas->save();
                canvas->clipPath(stroke.cachedEraserPath, SkClipOp::kDifference);
                needsClipRestore = true;
            }
        }

        // Render stroke (curves unchanged - clipping handles pixel-perfect erasure)
        renderStrokeGeometry(canvas, stroke, strokePaint);

        if (needsClipRestore) {
            canvas->restore();
        }
    };

    // Render all strokes - eraser effect applied via per-stroke clipping
    for (size_t strokeIdx = 0; strokeIdx < strokes_.size(); ++strokeIdx) {
        renderStroke(strokeIdx);
    }

    // All strokes are now in strokeSurface_
    maxAffectedStrokeIndex_ = strokes_.size();

    // Cache snapshot for fast rendering (avoid makeImageSnapshot every frame)
    cachedStrokeSnapshot_ = strokeSurface_->makeImageSnapshot();

    needsStrokeRedraw_ = false;
}

void SkiaDrawingEngine::drawCenterlineStrokePath(
    SkCanvas* canvas,
    const std::vector<Point>& points,
    const SkPath& cachedPath,
    const SkPaint& paint
) {
    SkPath centerPath = cachedPath;
    if (centerPath.isEmpty()) {
        smoothPath(points, centerPath);
    }
    if (centerPath.isEmpty()) {
        return;
    }

    SkPaint strokePaint = paint;
    strokePaint.setStyle(SkPaint::kStroke_Style);
    strokePaint.setStrokeWidth(averageCalculatedWidth(points));
    strokePaint.setStrokeCap(SkPaint::kRound_Cap);
    strokePaint.setStrokeJoin(SkPaint::kRound_Join);
    canvas->drawPath(centerPath, strokePaint);
}

void SkiaDrawingEngine::renderActiveContent(SkCanvas* canvas) {
    if (hasActiveShapePreview_ && !activeShapePreviewPoints_.empty()) {
        Stroke previewStroke;
        previewStroke.points = activeShapePreviewPoints_;
        previewStroke.paint = currentPaint_;
        previewStroke.path = activeShapePreviewPath_;
        previewStroke.toolType = activeShapePreviewToolType_;

        SkPaint previewPaint = currentPaint_;
        if (!isCenterlineStrokedToolType(currentTool_)) {
            const float pressureAlphaMod = 0.85f + (averagePressure(currentPoints_) * 0.15f);
            previewPaint.setAlpha(static_cast<uint8_t>(previewPaint.getAlpha() * pressureAlphaMod));
        }

        renderStrokeGeometry(canvas, previewStroke, previewPaint);
    } else if (currentPoints_.size() >= 2 && currentTool_ != "select" && currentTool_ != "eraser") {
        if (isCenterlineStrokedToolType(currentTool_)) {
            // Full redraw each frame. Multiply blend is neutralized for the
            // preview: the stroke is drawn over the composited canvas here,
            // whereas the finished stroke multiplies only against other
            // strokes on the transparent stroke layer.
            SkPaint previewPaint = displayInkPaint(currentPaint_);
            if (previewPaint.asBlendMode() == SkBlendMode::kMultiply) {
                previewPaint.setBlendMode(SkBlendMode::kSrcOver);
            }
            drawCenterlineStrokePath(canvas, currentPoints_, SkPath(), previewPaint);
        } else {
            ActiveStrokeViewport viewport;
            viewport.scale = renderScale_;
            viewport.left = visibleLeft_;
            viewport.top = visibleTop_;
            viewport.width = visibleWidth_;
            viewport.height = visibleHeight_;
            activeStrokeRenderer_->renderIncremental(
                canvas,
                currentPoints_,
                displayInkPaint(currentPaint_),
                currentTool_,
                viewport,
                predictedPointCount_
            );
        }
    }
}

void SkiaDrawingEngine::render(SkCanvas* canvas) {
    std::lock_guard<std::recursive_mutex> lock(stateMutex_);

    const bool useScaleAwarePath = viewportOnly_ || std::fabs(renderScale_ - 1.0f) > 0.01f;

    if (useScaleAwarePath) {
        if (backgroundType_ == "pdf") {
            if (pdfBackgroundImage_) {
                canvas->clear(SK_ColorWHITE);
            } else {
                canvas->clear(SK_ColorTRANSPARENT);
            }
        } else {
            canvas->clear(SK_ColorWHITE);
        }

        canvas->save();
        canvas->scale(renderScale_, renderScale_);
        if (backgroundType_ != "pdf" || pdfBackgroundImage_) {
            backgroundRenderer_->drawBackground(
                canvas,
                backgroundType_,
                width_,
                height_,
                pdfBackgroundImage_,
                backgroundOriginY_
            );
        }
        canvas->restore();

        // During a pixel-erase drag the stroke tiles are stale (metadata is
        // committed at pen-up), so clip the erased circles out of the stroke
        // layer; the background drawn above shows through, whatever its type.
        const bool livePixelErase = currentTool_ == "eraser"
            && eraserMode_ == "pixel"
            && !pendingPixelEraserPath_.isEmpty();
        if (livePixelErase) {
            SkPath deviceEraserPath = pendingPixelEraserPath_;
            deviceEraserPath.transform(SkMatrix::Scale(renderScale_, renderScale_));
            canvas->save();
            canvas->clipPath(deviceEraserPath, SkClipOp::kDifference, true);
        }
        renderScaleAwareStrokes(canvas);
        if (livePixelErase) {
            canvas->restore();
        }

        canvas->save();
        canvas->scale(renderScale_, renderScale_);
        renderActiveContent(canvas);

        if (showEraserCursor_ && eraserCursorRadius_ > 0) {
            SkPaint cursorPaint;
            cursorPaint.setStyle(SkPaint::kStroke_Style);
            cursorPaint.setColor(SkColorSetARGB(180, 128, 128, 128));
            cursorPaint.setStrokeWidth(2.0f);
            cursorPaint.setAntiAlias(true);
            canvas->drawCircle(eraserCursorX_, eraserCursorY_, eraserCursorRadius_, cursorPaint);
        }

        if (currentTool_ == "select") {
            selection_->renderLasso(canvas);
        }

        if (isDraggingSelection_ && selectionHighlightSnapshot_) {
            canvas->drawImage(selectionHighlightSnapshot_, selectionOffsetX_, selectionOffsetY_);
        } else {
            if (viewportOnly_ && isDraggingSelection_) {
                canvas->translate(selectionOffsetX_, selectionOffsetY_);
            }
            selection_->renderSelection(canvas, strokes_, selectedIndices_, displayInkSwap_);
        }
        canvas->restore();
        return;
    }

    // OPTIMIZATION: When dragging selection, use all cached snapshots - pure O(1) per frame
    if (!selectedIndices_.empty() && isDraggingSelection_) {
        // Draw cached background - O(1)
        if (dragBackgroundSnapshot_) {
            canvas->drawImage(dragBackgroundSnapshot_, 0, 0);
        }

        // Draw cached non-selected strokes - O(1)
        if (nonSelectedSnapshot_) {
            canvas->drawImage(nonSelectedSnapshot_, 0, 0);
        }

        // Draw cached selected strokes with offset - O(1)
        if (selectedSnapshot_) {
            canvas->drawImage(selectedSnapshot_, selectionOffsetX_, selectionOffsetY_);
        }
    } else {
        // Normal path: draw background
        if (backgroundType_ == "pdf") {
            if (pdfBackgroundImage_) {
                canvas->clear(SK_ColorWHITE);
                backgroundRenderer_->drawBackground(
                    canvas,
                    backgroundType_,
                    width_,
                    height_,
                    pdfBackgroundImage_,
                    backgroundOriginY_
                );
            } else {
                canvas->clear(SK_ColorTRANSPARENT);
            }
        } else {
            canvas->clear(SK_ColorWHITE);
            backgroundRenderer_->drawBackground(
                canvas,
                backgroundType_,
                width_,
                height_,
                pdfBackgroundImage_,
                backgroundOriginY_
            );
        }

        // Draw strokes
        if (!selectedIndices_.empty() && !needsStrokeRedraw_) {
            // Selection exists but not actively dragging - render all strokes directly
            for (size_t i = 0; i < strokes_.size(); ++i) {
                const auto& stroke = strokes_[i];
                SkPaint strokePaint = stroke.paint;

                if (!stroke.isEraser) {
                    uint8_t baseAlpha = stroke.paint.getAlpha();
                    strokePaint.setAlpha(static_cast<uint8_t>(baseAlpha * stroke.originalAlphaMod));
                }

                bool needsClipRestore = false;
                if (!stroke.erasedBy.empty()) {
                    stroke.ensureEraserCacheValid();
                    if (!stroke.cachedEraserPath.isEmpty()) {
                        canvas->save();
                        canvas->clipPath(stroke.cachedEraserPath, SkClipOp::kDifference);
                        needsClipRestore = true;
                    }
                }

                renderStrokeGeometry(canvas, stroke, strokePaint);

                if (needsClipRestore) {
                    canvas->restore();
                }
            }
        } else {
            // Normal path: use cached surface
            redrawStrokes();

            // OPTIMIZATION: If object eraser is active, clip out pending-delete strokes
            if (!pendingDeleteIndices_.empty() && cachedStrokeSnapshot_) {
                SkPath excludePath;
                for (size_t idx : pendingDeleteIndices_) {
                    if (idx >= strokes_.size()) continue;
                    SkRect bounds = strokes_[idx].path.getBounds();
                    bounds.outset(strokes_[idx].paint.getStrokeWidth(), strokes_[idx].paint.getStrokeWidth());
                    excludePath.addRect(bounds);
                }

                canvas->save();
                canvas->clipPath(excludePath, SkClipOp::kDifference);
                canvas->drawImage(cachedStrokeSnapshot_, 0, 0);
                canvas->restore();

                for (size_t idx : pendingDeleteIndices_) {
                    if (idx >= strokes_.size()) continue;
                    const auto& stroke = strokes_[idx];

                    SkPaint dimPaint = stroke.paint;
                    uint8_t baseAlpha = stroke.paint.getAlpha();
                    dimPaint.setAlpha(static_cast<uint8_t>(baseAlpha * stroke.originalAlphaMod * 0.3f));

                    bool needsClipRestore = false;
                    if (!stroke.erasedBy.empty()) {
                        stroke.ensureEraserCacheValid();
                        if (!stroke.cachedEraserPath.isEmpty()) {
                            canvas->save();
                            canvas->clipPath(stroke.cachedEraserPath, SkClipOp::kDifference);
                            needsClipRestore = true;
                        }
                    }

                    renderStrokeGeometry(canvas, stroke, dimPaint);

                    if (needsClipRestore) {
                        canvas->restore();
                    }
                }
            } else if (cachedStrokeSnapshot_) {
                canvas->drawImage(cachedStrokeSnapshot_, 0, 0);
            } else if (strokeSurface_) {
                strokeSurface_->draw(canvas, 0, 0);
            }
        }
    }

    // 4. Draw active stroke incrementally (O(1) per frame instead of O(n))
    renderActiveContent(canvas);

    // Draw eraser cursor for pixel eraser
    if (showEraserCursor_ && eraserCursorRadius_ > 0) {
        SkPaint cursorPaint;
        cursorPaint.setStyle(SkPaint::kStroke_Style);
        cursorPaint.setColor(SkColorSetARGB(180, 128, 128, 128));
        cursorPaint.setStrokeWidth(2.0f);
        cursorPaint.setAntiAlias(true);

        canvas->drawCircle(eraserCursorX_, eraserCursorY_, eraserCursorRadius_, cursorPaint);
    }

    // Draw lasso path if active (during selection drag)
    if (currentTool_ == "select") {
        selection_->renderLasso(canvas);
    }

    // Draw selection highlight if strokes are selected
    if (isDraggingSelection_ && selectionHighlightSnapshot_) {
        // During drag, use cached highlight with offset - O(1)
        canvas->drawImage(selectionHighlightSnapshot_, selectionOffsetX_, selectionOffsetY_);
    } else {
        selection_->renderSelection(canvas, strokes_, selectedIndices_, displayInkSwap_);
    }
}

void SkiaDrawingEngine::renderForExport(SkCanvas* canvas) {
    std::lock_guard<std::recursive_mutex> lock(stateMutex_);

    const float originalRenderScale = renderScale_;
    const float originalVisibleLeft = visibleLeft_;
    const float originalVisibleTop = visibleTop_;
    const float originalVisibleWidth = visibleWidth_;
    const float originalVisibleHeight = visibleHeight_;

    renderScale_ = 1.0f;
    visibleLeft_ = 0.0f;
    visibleTop_ = 0.0f;
    visibleWidth_ = static_cast<float>(width_);
    visibleHeight_ = static_cast<float>(height_);
    render(canvas);

    renderScale_ = originalRenderScale;
    visibleLeft_ = originalVisibleLeft;
    visibleTop_ = originalVisibleTop;
    visibleWidth_ = originalVisibleWidth;
    visibleHeight_ = originalVisibleHeight;
}

sk_sp<SkImage> SkiaDrawingEngine::makeSnapshot() {
    std::lock_guard<std::recursive_mutex> lock(stateMutex_);

    SkImageInfo info = SkImageInfo::MakeN32Premul(width_, height_);
    sk_sp<SkSurface> surface = SkSurfaces::Raster(info);
    if (!surface) return nullptr;
    const float originalRenderScale = renderScale_;
    const float originalVisibleLeft = visibleLeft_;
    const float originalVisibleTop = visibleTop_;
    const float originalVisibleWidth = visibleWidth_;
    const float originalVisibleHeight = visibleHeight_;
    renderScale_ = 1.0f;
    visibleLeft_ = 0.0f;
    visibleTop_ = 0.0f;
    visibleWidth_ = static_cast<float>(width_);
    visibleHeight_ = static_cast<float>(height_);
    render(surface->getCanvas());
    renderScale_ = originalRenderScale;
    visibleLeft_ = originalVisibleLeft;
    visibleTop_ = originalVisibleTop;
    visibleWidth_ = originalVisibleWidth;
    visibleHeight_ = originalVisibleHeight;
    return surface->makeImageSnapshot();
}

std::vector<std::string> SkiaDrawingEngine::batchExportPages(
    const std::vector<std::vector<uint8_t>>& pagesData,
    const std::vector<std::string>& backgroundTypes,
    const std::vector<sk_sp<SkImage>>& pdfBackgrounds,
    const std::vector<int>& pageIndices,
    float scale
) {
    std::lock_guard<std::recursive_mutex> lock(stateMutex_);

    std::vector<std::string> results;
    results.reserve(pagesData.size());

    int scaledWidth = static_cast<int>(width_ * scale);
    int scaledHeight = static_cast<int>(height_ * scale);
    SkImageInfo info = SkImageInfo::MakeN32Premul(scaledWidth, scaledHeight);
    sk_sp<SkSurface> exportSurface = SkSurfaces::Raster(info);

    if (!exportSurface) {
        printf("[C++] batchExportPages: Failed to create export surface\n");
        return results;
    }

    // Save original state
    auto originalStrokes = strokes_;
    auto originalEraserCircles = eraserCircles_;
    auto originalPdfBackground = pdfBackgroundImage_;
    auto originalBackgroundType = backgroundType_;
    float originalBackgroundOriginY = backgroundOriginY_;
    auto originalUndoStack = undoStack_;
    auto originalRedoStack = redoStack_;
    const float originalRenderScale = renderScale_;
    const float originalVisibleLeft = visibleLeft_;
    const float originalVisibleTop = visibleTop_;
    const float originalVisibleWidth = visibleWidth_;
    const float originalVisibleHeight = visibleHeight_;

    renderScale_ = 1.0f;
    visibleLeft_ = 0.0f;
    visibleTop_ = 0.0f;
    visibleWidth_ = static_cast<float>(width_);
    visibleHeight_ = static_cast<float>(height_);

    for (size_t i = 0; i < pagesData.size(); ++i) {
        SkCanvas* canvas = exportSurface->getCanvas();
        canvas->clear(SK_ColorTRANSPARENT);
        canvas->save();
        canvas->scale(scale, scale);

        backgroundType_ = (i < backgroundTypes.size() && !backgroundTypes[i].empty())
            ? backgroundTypes[i] : "plain";
        pdfBackgroundImage_ = (i < pdfBackgrounds.size()) ? pdfBackgrounds[i] : nullptr;
        int pageIndex = (i < pageIndices.size()) ? pageIndices[i] : static_cast<int>(i);
        backgroundOriginY_ = std::max(0, pageIndex) * static_cast<float>(height_);

        if (!pagesData[i].empty()) {
            if (!deserializeDrawing(pagesData[i])) {
                strokes_.clear();
                eraserCircles_.clear();
            }
        } else {
            strokes_.clear();
            eraserCircles_.clear();
        }

        normalizeStrokeColorsForRasterExport(strokes_);

        markStrokeCachesDirty();
        render(canvas);
        canvas->restore();

        sk_sp<SkImage> snapshot = exportSurface->makeImageSnapshot();
        if (snapshot) {
            sk_sp<SkData> pngData = SkPngEncoder::Encode(nullptr, snapshot.get(), {});
            if (pngData) {
                results.push_back("data:image/png;base64," +
                    BatchExporter::encodeBase64(pngData->data(), pngData->size()));
            } else {
                results.push_back("");
            }
        } else {
            results.push_back("");
        }
    }

    // Restore original state
    strokes_ = originalStrokes;
    eraserCircles_ = originalEraserCircles;
    pdfBackgroundImage_ = originalPdfBackground;
    backgroundType_ = originalBackgroundType;
    backgroundOriginY_ = originalBackgroundOriginY;
    undoStack_ = std::move(originalUndoStack);
    redoStack_ = std::move(originalRedoStack);
    renderScale_ = originalRenderScale;
    visibleLeft_ = originalVisibleLeft;
    visibleTop_ = originalVisibleTop;
    visibleWidth_ = originalVisibleWidth;
    visibleHeight_ = originalVisibleHeight;
    markStrokeCachesDirty();

    return results;
}

void SkiaDrawingEngine::setEraserCursor(float x, float y, float radius, bool visible) {
    std::lock_guard<std::recursive_mutex> lock(stateMutex_);

    eraserCursorX_ = x;
    eraserCursorY_ = y;
    eraserCursorRadius_ = radius;
    showEraserCursor_ = visible;
}

bool SkiaDrawingEngine::isEraserCursorVisible() const {
    std::lock_guard<std::recursive_mutex> lock(stateMutex_);
    return showEraserCursor_;
}

} // namespace nativedrawing
