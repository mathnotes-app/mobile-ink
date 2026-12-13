// Ink playback against recorded audio: strokes remember when they were
// started, playback dims ink written after the cursor (display only, and
// redrawn only when the dimmed set changes), and a point on the page maps
// back to the time its ink was written.

#include <chrono>
#include <iostream>
#include <thread>

#include <include/core/SkBitmap.h>
#include <include/core/SkCanvas.h>
#include <include/core/SkSurface.h>

#include "../cpp/SkiaDrawingEngine.h"

using namespace nativedrawing;

namespace {

int g_failures = 0;

void check(bool condition, const char* message) {
  if (!condition) {
    std::cerr << "FAIL: " << message << std::endl;
    ++g_failures;
  }
}

void drawStroke(SkiaDrawingEngine& engine, float y) {
  engine.setTool("pen");
  engine.setStrokeColor(SK_ColorBLACK);
  engine.setStrokeWidth(6.0f);
  engine.touchBegan(100.0f, y, 1.0f);
  for (int i = 1; i <= 20; ++i) engine.touchMoved(100.0f + i * 10.0f, y + ((i % 2) ? 3.0f : -3.0f), 1.0f);
  engine.touchEnded(0);
}

// Black ink on the white page: its strongest coverage in a band around y
// (255 = solid black, 0 = bare paper).
uint8_t inkAlphaAt(SkiaDrawingEngine& engine, float y) {
  auto surface = SkSurfaces::Raster(SkImageInfo::MakeN32Premul(820, 400));
  surface->getCanvas()->clear(SK_ColorTRANSPARENT);
  engine.render(surface->getCanvas());
  SkBitmap bitmap;
  bitmap.allocPixels(SkImageInfo::MakeN32Premul(820, 400));
  if (!surface->readPixels(bitmap, 0, 0)) return 0;
  uint8_t best = 0;
  for (int x = 120; x < 280; ++x)
    for (int dy = -4; dy <= 4; ++dy)
      best = std::max<uint8_t>(best, 255 - SkColorGetR(bitmap.getColor(x, static_cast<int>(y) + dy)));
  return best;
}

// The continuous document renders through cached viewport tiles.
uint8_t tiledInkAt(SkiaDrawingEngine& engine, float y) {
  auto surface = SkSurfaces::Raster(SkImageInfo::MakeN32Premul(820, 400));
  engine.renderVisibleViewport(surface->getCanvas());
  SkBitmap bitmap;
  bitmap.allocPixels(SkImageInfo::MakeN32Premul(820, 400));
  if (!surface->readPixels(bitmap, 0, 0)) return 0;
  uint8_t best = 0;
  for (int x = 120; x < 280; ++x)
    for (int dy = -4; dy <= 4; ++dy)
      best = std::max<uint8_t>(best, 255 - SkColorGetR(bitmap.getColor(x, static_cast<int>(y) + dy)));
  return best;
}

void inkIsUntimedUnlessRecording() {
  SkiaDrawingEngine engine(820, 400);
  drawStroke(engine, 100.0f);
  check(engine.strokeTimeAt(150.0f, 100.0f, 8.0f) == -1, "ink written without recording carries no time");
}

void tiledViewportRedrawsWhenTheCursorCrossesInk() {
  SkiaDrawingEngine engine(820, 400, true);
  engine.setRecordStrokeTimes(true);
  const int64_t start = wallClockMs();
  drawStroke(engine, 100.0f);
  std::this_thread::sleep_for(std::chrono::milliseconds(20));
  const int64_t between = wallClockMs();
  std::this_thread::sleep_for(std::chrono::milliseconds(20));
  drawStroke(engine, 250.0f);
  const int64_t end = wallClockMs();
  const uint8_t solid = tiledInkAt(engine, 250.0f);  // warms the tile cache
  check(solid > 200, "tiled ink renders solid");
  engine.setInkPlayback(true, start, end, between);
  check(tiledInkAt(engine, 250.0f) < solid / 2, "cached tiles are redrawn when playback dims ink");
  engine.setInkPlayback(true, start, end, end);
  check(tiledInkAt(engine, 250.0f) > 200, "cached tiles are redrawn when the cursor reveals ink");
}

}  // namespace

int main() {
  inkIsUntimedUnlessRecording();
  tiledViewportRedrawsWhenTheCursorCrossesInk();
  SkiaDrawingEngine engine(820, 400);
  engine.setRecordStrokeTimes(true);
  const int64_t before = wallClockMs();
  drawStroke(engine, 100.0f);
  std::this_thread::sleep_for(std::chrono::milliseconds(20));
  const int64_t between = wallClockMs();
  std::this_thread::sleep_for(std::chrono::milliseconds(20));
  drawStroke(engine, 250.0f);
  const int64_t after = wallClockMs();

  const int64_t first = engine.strokeTimeAt(150.0f, 100.0f, 8.0f);
  const int64_t second = engine.strokeTimeAt(150.0f, 250.0f, 8.0f);
  check(first >= before && first <= between, "first stroke records when it was started");
  check(second >= between && second <= after, "second stroke records when it was started");
  check(engine.strokeTimeAt(600.0f, 380.0f, 8.0f) == -1, "no ink means no time");

  const uint8_t solid = inkAlphaAt(engine, 250.0f);
  check(solid > 200, "ink renders opaque without playback");

  engine.setInkPlayback(true, before, after, between);
  check(inkAlphaAt(engine, 100.0f) > 200, "ink written before the cursor stays solid");
  const uint8_t dimmed = inkAlphaAt(engine, 250.0f);
  check(dimmed < solid / 2 && dimmed > 0, "ink written after the cursor is dimmed but visible");

  engine.setInkPlayback(true, before, after, after);
  check(inkAlphaAt(engine, 250.0f) > 200, "moving the cursor past the stroke reveals it");

  engine.setInkPlayback(true, between, after, between);
  check(inkAlphaAt(engine, 100.0f) > 200, "ink outside the recording window is never dimmed");

  engine.setInkPlayback(false, 0, 0, 0);
  check(inkAlphaAt(engine, 250.0f) > 200, "ending playback restores all ink");

  if (g_failures) {
    std::cerr << g_failures << " ink playback check(s) failed" << std::endl;
    return 1;
  }
  std::cout << "Ink playback smoke tests passed" << std::endl;
  return 0;
}
