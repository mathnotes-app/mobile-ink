// Even-width pen: width and opacity ignore pressure and tilt. The choice is
// recorded in the points of an ordinary pen stroke, so it survives reload,
// history and export, and the default pen is untouched.

#include <cmath>
#include <iostream>
#include <string>
#include <vector>

#include <include/core/SkCanvas.h>
#include <include/core/SkPixmap.h>
#include <include/core/SkSurface.h>

#include "../cpp/DrawingSerialization.h"
#include "../cpp/SkiaDrawingEngine.h"

using namespace nativedrawing;

namespace {

int g_failures = 0;

void check(bool condition, const std::string& message) {
  if (condition) return;
  std::cerr << "FAIL: " << message << std::endl;
  ++g_failures;
}

constexpr float kWidth = 6.0f;
constexpr uint32_t kInk = 0xFF202020;
constexpr float kUpright = 1.5707963f;

struct Touch { float pressure; float altitude; bool pencil; };

// A stroke whose pressure and tilt swing around `touch` the whole way.
void draw(SkiaDrawingEngine& engine, const char* tool, float y, const Touch& touch, bool predict = false) {
  engine.setToolWithParams(tool, kWidth, kInk, "pixel");
  engine.touchBegan(40, y, touch.pressure, 0.3f, touch.altitude, 1, touch.pencil);
  for (int i = 1; i <= 60; ++i) {
    const float swing = 0.5f + 0.5f * std::sin(i * 0.4f);
    engine.touchMoved(40 + i * 5.0f, y + 6 * std::sin(i * 0.2f), touch.pressure * swing, 0.3f,
                      touch.altitude * (0.4f + 0.6f * swing), 1 + i * 8, touch.pencil);
    if (predict) engine.addPredictedPoint(44 + i * 5.0f, y, 0.02f, 0.3f, 0.2f, 5 + i * 8, touch.pencil);
  }
  engine.touchEnded(0);
}

std::vector<Stroke> saved(SkiaDrawingEngine& engine) {
  std::vector<Stroke> strokes;
  check(DrawingSerialization().deserialize(engine.serializeDrawing(), strokes), "payload deserializes");
  return strokes;
}

const std::vector<Touch> kTouches = {
  {0.02f, kUpright, true}, {0.5f, 0.4f, true}, {1.0f, kUpright, true},
  {0.1f, 0.3f, false}, {1.0f, kUpright, false},
};

void widthIgnoresPressureAndTilt() {
  for (const InkSmoothingLevel level : {InkSmoothingLevel::Off, InkSmoothingLevel::Low, InkSmoothingLevel::Medium, InkSmoothingLevel::High}) {
    SkiaDrawingEngine engine(400, 400);
    engine.setSmoothingLevel(level);
    float y = 40;
    for (const Touch& touch : kTouches) draw(engine, kEvenPenToolType, y += 50, touch, true);
    const auto strokes = saved(engine);
    check(strokes.size() == kTouches.size(), "every even stroke is saved");
    for (const Stroke& stroke : strokes) {
      check(stroke.toolType == "pen", "an even stroke is saved as an ordinary pen stroke");
      check(stroke.originalAlphaMod == 1.0f, "an even stroke is fully opaque");
      check(stroke.paint.getStrokeWidth() == kWidth, "an even stroke keeps the chosen width");
      for (const Point& point : stroke.points) {
        check(point.calculatedWidth == kWidth, "every point has the chosen width");
        check(std::fabs(point.pressure - 1.0f) < 1e-4f && std::fabs(point.altitude - kUpright) < 1e-4f,
              "points carry no pressure or tilt");
        if (g_failures) return;
      }
    }
  }
}

int inkHeight(SkiaDrawingEngine& engine, const Stroke& stroke, int x) {
  auto surface = SkSurfaces::Raster(SkImageInfo::MakeN32Premul(400, 400));
  surface->getCanvas()->clear(SK_ColorWHITE);
  engine.renderExportStroke(surface->getCanvas(), stroke);
  SkPixmap pixels;
  surface->peekPixels(&pixels);
  int rows = 0;
  for (int y = 0; y < 400; ++y) rows += SkColorGetR(pixels.getColor(x, y)) < 128;
  return rows;
}

void renderedWidthIsTheSameForLightAndHeavyHands() {
  SkiaDrawingEngine engine(400, 400);
  draw(engine, kEvenPenToolType, 100, {0.05f, 0.4f, true});
  draw(engine, kEvenPenToolType, 200, {1.0f, kUpright, true});
  draw(engine, "pen", 300, {0.05f, kUpright, true});
  draw(engine, "pen", 360, {1.0f, kUpright, true});
  const auto strokes = saved(engine);
  check(strokes.size() == 4, "all strokes are saved");
  if (strokes.size() != 4) return;
  int pressureChanges = 0;
  for (int x = 80; x <= 320; x += 20) {
    check(inkHeight(engine, strokes[0], x) == inkHeight(engine, strokes[1], x), "light and heavy even strokes render alike");
    pressureChanges += inkHeight(engine, strokes[2], x) != inkHeight(engine, strokes[3], x);
  }
  check(pressureChanges > 8, "the default pen still responds to pressure");
}

void defaultPenIsUnchanged() {
  for (const Touch& touch : kTouches) {
    SkiaDrawingEngine fresh(400, 400), switched(400, 400);
    draw(fresh, "pen", 100, touch, true);
    // Selecting the even pen, even mid-session, leaves nothing behind.
    switched.setToolWithParams(kEvenPenToolType, 12, kInk, "pixel");
    draw(switched, "pen", 100, touch, true);
    check(fresh.serializeDrawing() == switched.serializeDrawing(), "default pen payload is byte-identical");
  }
}

void changingToolMidStrokeKeepsTheStrokeEven() {
  SkiaDrawingEngine engine(400, 400);
  engine.setToolWithParams(kEvenPenToolType, kWidth, kInk, "pixel");
  engine.touchBegan(40, 100, 0.1f, 0, 0.5f, 1, true);
  engine.touchMoved(80, 100, 0.2f, 0, 0.5f, 10, true);
  engine.setToolWithParams("pen", kWidth, kInk, "pixel");
  engine.touchMoved(140, 100, 0.9f, 0, 0.5f, 20, true);
  engine.touchEnded(0);
  for (const Stroke& stroke : saved(engine))
    for (const Point& point : stroke.points)
      check(point.calculatedWidth == kWidth, "a stroke keeps the pen it started with");
}

void historyAndErasingKeepTheWidth() {
  SkiaDrawingEngine engine(400, 400);
  draw(engine, kEvenPenToolType, 200, {0.1f, 0.5f, true});
  const auto before = engine.serializeDrawing();
  engine.undo();
  check(engine.isEmpty(), "undo removes the stroke");
  engine.redo();
  check(engine.serializeDrawing() == before, "redo restores the same bytes");
  engine.setToolWithParams("eraser", 20, kInk, "pixel");
  engine.touchBegan(200, 150, 1);
  engine.touchMoved(200, 250, 1);
  engine.touchEnded(0);
  engine.undo();
  check(engine.serializeDrawing() == before, "undoing an erase restores the same bytes");

  SkiaDrawingEngine reopened(400, 400);
  check(reopened.deserializeDrawing(before), "payload reopens");
  check(reopened.serializeDrawing() == before, "a reopened stroke saves the same bytes");
}

}  // namespace

int main(int argc, char** argv) {
  if (argc > 1) {
    // Prints the default pen's payload so two engine versions can be compared.
    SkiaDrawingEngine engine(400, 400);
    float y = 40;
    for (const Touch& touch : kTouches) draw(engine, "pen", y += 50, touch, true);
    for (const uint8_t byte : engine.serializeDrawing()) std::cout << int(byte) << ' ';
    return 0;
  }
  widthIgnoresPressureAndTilt();
  renderedWidthIsTheSameForLightAndHeavyHands();
  defaultPenIsUnchanged();
  changingToolMidStrokeKeepsTheStrokeEven();
  historyAndErasingKeepTheWidth();
  if (g_failures) return 1;
  std::cout << "Even-width pen smoke tests passed" << std::endl;
  return 0;
}
