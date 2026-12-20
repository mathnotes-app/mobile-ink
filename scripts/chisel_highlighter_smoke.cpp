// Chisel-tip highlighter: the tip is stored per stroke through its tool type,
// survives serialization, and renders with square ends and a fixed-angle flat
// nib through the shared geometry used by live drawing, tiles, thumbnails and
// the Quartz PDF canvas. Round highlighters and older payloads stay round.

#include <iostream>
#include <string>
#include <vector>

#include <include/core/SkCanvas.h>
#include <include/core/SkColor.h>
#include <include/core/SkImage.h>
#include <include/core/SkPixmap.h>
#include <include/core/SkSurface.h>

#include "../cpp/ChiselNib.h"
#include "../cpp/DrawingSerialization.h"
#include "../cpp/ShapeRecognition.h"
#include "../cpp/SkiaDrawingEngine.h"

using namespace nativedrawing;

namespace {

int g_failures = 0;

void check(bool condition, const std::string& message) {
  if (!condition) {
    std::cerr << "FAIL: " << message << std::endl;
    ++g_failures;
  }
}

constexpr float kWidth = 24.0f;
// Dark gray, so the check holds whichever red/blue channel order a path uses.
constexpr uint32_t kInk = 0xFF202020;

void drawLine(SkiaDrawingEngine& engine, const char* tool, float x0, float y0, float x1, float y1) {
  engine.setToolWithParams(tool, kWidth, kInk, "pixel");
  engine.touchBegan(x0, y0, 1.0f);
  for (int i = 1; i <= 40; ++i) {
    const float t = i / 40.0f;
    engine.touchMoved(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, 1.0f);
  }
  engine.touchEnded(0);
}

std::vector<Stroke> roundTrip(SkiaDrawingEngine& engine) {
  std::vector<Stroke> strokes;
  DrawingSerialization serializer;
  check(serializer.deserialize(engine.serializeDrawing(), strokes), "payload deserializes");
  return strokes;
}

// Renders strokes through the export path (the PDF and thumbnail renderer).
sk_sp<SkImage> renderExport(SkiaDrawingEngine& engine, const std::vector<Stroke>& strokes) {
  auto surface = SkSurfaces::Raster(SkImageInfo::MakeN32Premul(400, 400));
  surface->getCanvas()->clear(SK_ColorWHITE);
  for (const auto& stroke : strokes) engine.renderExportStroke(surface->getCanvas(), stroke);
  return surface->makeImageSnapshot();
}

bool inked(const sk_sp<SkImage>& image, int x, int y) {
  SkPixmap pixels;
  if (!image || !image->peekPixels(&pixels)) {
    check(false, "snapshot pixels are readable");
    return false;
  }
  const SkColor color = pixels.getColor(x, y);
  return SkColorGetR(color) < 200 && SkColorGetG(color) < 200 && SkColorGetB(color) < 200;
}

void chiselToolTypeIsSerializedPerStroke() {
  SkiaDrawingEngine engine(400, 400);
  drawLine(engine, "highlighter", 60, 100, 300, 100);
  drawLine(engine, kChiselHighlighterToolType, 60, 250, 300, 250);
  const auto strokes = roundTrip(engine);
  check(strokes.size() == 2, "both highlighter strokes round-trip");
  if (strokes.size() != 2) return;
  check(strokes[0].toolType == "highlighter", "round highlighter keeps its tool type");
  check(strokes[1].toolType == kChiselHighlighterToolType, "chisel highlighter keeps its tool type");
  check(isCenterlineStrokedToolType(strokes[1].toolType), "chisel uses constant-width highlighter rendering");
}

// The engine scales the tool width by its pressure profile; geometry checks
// use the width actually stored on the stroke.
float nibWidth(const Stroke& stroke) { return averageCalculatedWidth(stroke.points); }

void chiselHasSquareEndsAndRoundDoesNot() {
  SkiaDrawingEngine engine(400, 400);
  drawLine(engine, "highlighter", 100, 100, 300, 100);
  drawLine(engine, kChiselHighlighterToolType, 100, 250, 300, 250);
  const auto strokes = roundTrip(engine);
  const auto image = renderExport(engine, strokes);
  const float roundHalf = nibWidth(strokes[0]) / 2;
  const float half = nibWidth(strokes[1]) / 2;
  check(inked(image, 200, 100), "round highlighter is drawn");
  // Just inside the corner of the stroke's bounding box: outside a round cap,
  // inside a square end.
  check(!inked(image, 100 - roundHalf * 0.8f, 100 - roundHalf * 0.8f), "round highlighter end stays round");
  check(inked(image, 100, 250 - half * 0.9f), "chisel highlighter end is square at the top corner");
  check(inked(image, 100, 250 + half * 0.9f), "chisel highlighter end is square at the bottom corner");
  check(!inked(image, 100 - half * 0.8f, 250), "chisel end is the nib's narrow edge, not a round cap");
  check(inked(image, 200, 250 - half + 1), "chisel horizontal stroke is full nib height");
  check(!inked(image, 200, 250 - half - 2), "chisel stroke does not exceed the nib height");
}

void chiselIsNarrowOnVerticalStrokes() {
  SkiaDrawingEngine engine(400, 400);
  drawLine(engine, "highlighter", 100, 60, 100, 340);
  drawLine(engine, kChiselHighlighterToolType, 300, 60, 300, 340);
  const auto strokes = roundTrip(engine);
  const auto image = renderExport(engine, strokes);
  const float half = nibWidth(strokes[1]) / 2;
  check(inked(image, 100 + nibWidth(strokes[0]) * 0.4f, 200), "round highlighter is full width on vertical strokes");
  check(inked(image, 300, 200), "chisel vertical stroke is drawn");
  check(!inked(image, 300 + half * 0.5f, 200), "chisel vertical stroke is the nib's narrow edge");
}

void liveSnapshotMatchesExport() {
  SkiaDrawingEngine engine(400, 400);
  drawLine(engine, kChiselHighlighterToolType, 100, 250, 300, 250);
  const float half = nibWidth(roundTrip(engine)[0]) / 2;
  const auto live = engine.makeSnapshot();
  check(inked(live, 100, 250 - half * 0.9f), "live chisel rendering has square ends");
  check(inked(live, 200, 250 - half + 1), "live chisel rendering is full nib height");
  check(!inked(live, 200, 250 - half - 2), "live chisel rendering matches the nib height");
}

void nibPathUsesWindingUnionAndHandlesTaps() {
  SkPath line;
  line.moveTo(10, 10);
  line.lineTo(110, 10);
  const SkPath nib = buildChiselNibPath(line, 20);
  check(nib.getFillType() == SkPathFillType::kWinding, "nib path fills by winding so overlaps do not stack");
  check(nib.contains(10, 1), "nib covers the square start corner");
  check(nib.contains(110, 19), "nib covers the square end corner");
  check(!nib.contains(60, 21), "nib does not exceed its broad edge");
  SkPath tap;
  tap.moveTo(50, 50);
  const SkPath dot = buildChiselNibPath(tap, 20);
  check(dot.contains(50, 41) && !dot.contains(50 + 4, 50), "a tap leaves one nib impression");
  check(buildChiselNibPath(line, 0).isEmpty(), "a zero width produces no geometry");
}

}  // namespace

int main() {
  chiselToolTypeIsSerializedPerStroke();
  chiselHasSquareEndsAndRoundDoesNot();
  chiselIsNarrowOnVerticalStrokes();
  liveSnapshotMatchesExport();
  nibPathUsesWindingUnionAndHandlesTaps();
  if (g_failures) return 1;
  std::cout << "Chisel highlighter smoke tests passed" << std::endl;
  return 0;
}
