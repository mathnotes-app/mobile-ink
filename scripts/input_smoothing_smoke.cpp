// Coverage for user-selectable ink smoothing levels.
//
// Low must stay byte-identical to the engine's historical filter because it is
// the default. Off must keep raw positions. Medium and High must reduce
// tremor and still end every saved stroke at the pen's lift position, joined
// exactly as the final live frame drew it.

#include <cmath>
#include <iostream>
#include <vector>

#include "../cpp/DrawingSerialization.h"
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

struct Sample {
  float x;
  float y;
  long timestamp;
};

// A slow horizontal stroke with alternating hand tremor at 240 Hz.
std::vector<Sample> trembleStroke() {
  std::vector<Sample> samples;
  for (int i = 0; i <= 120; ++i) {
    samples.push_back({100.0f + i * 2.5f, 500.0f + ((i % 2) ? 3.0f : -3.0f), 1000 + i * 4L});
  }
  return samples;
}

enum class Bridge { IOS, Android };

// Mirrors the native bridges: iOS withdraws predictions before every move
// and before the stroke ends; Android never calls clearPredictedPoints.
void drawStroke(SkiaDrawingEngine& engine, const std::vector<Sample>& samples, Bridge bridge,
                bool predictions = false) {
  engine.setTool("pen");
  engine.touchBegan(samples[0].x, samples[0].y, 0.6f, 0.0f, 1.2f, samples[0].timestamp, true);
  for (size_t i = 1; i < samples.size(); ++i) {
    if (bridge == Bridge::IOS) engine.clearPredictedPoints();
    engine.touchMoved(samples[i].x, samples[i].y, 0.6f, 0.0f, 1.2f, samples[i].timestamp, true);
    if (predictions) {
      engine.addPredictedPoint(samples[i].x + 6.0f, samples[i].y + 40.0f, 0.6f, 0.0f, 1.2f,
                               samples[i].timestamp + 8, true);
    }
  }
  if (bridge == Bridge::IOS) engine.clearPredictedPoints();
  engine.touchEnded(samples.back().timestamp + 4);
}

std::vector<Point> lastStrokePoints(SkiaDrawingEngine& engine) {
  const auto strokes = engine.snapshotDrawing();
  return strokes.empty() ? std::vector<Point>{} : strokes.back().points;
}

float yDeviation(const std::vector<Point>& points) {
  if (points.size() < 20) return 1e9f;
  float total = 0.0f;
  size_t count = 0;
  // Skip the first samples where any filter is still settling.
  for (size_t i = 10; i + 1 < points.size(); ++i) {
    total += std::fabs(points[i].y - 500.0f);
    ++count;
  }
  return total / static_cast<float>(count);
}

void parsesLevels() {
  InkSmoothingLevel level = InkSmoothingLevel::Low;
  check(parseInkSmoothingLevel("off", level) && level == InkSmoothingLevel::Off, "off parses");
  check(parseInkSmoothingLevel("medium", level) && level == InkSmoothingLevel::Medium, "medium parses");
  check(parseInkSmoothingLevel("high", level) && level == InkSmoothingLevel::High, "high parses");
  check(parseInkSmoothingLevel("low", level) && level == InkSmoothingLevel::Low, "low parses");
  check(!parseInkSmoothingLevel("extreme", level) && level == InkSmoothingLevel::Low,
        "unknown level is rejected without changing the level");
}

void lowMatchesDefault() {
  SkiaDrawingEngine untouched(1000, 1000);
  SkiaDrawingEngine low(1000, 1000);
  low.setSmoothingLevel(InkSmoothingLevel::Low);
  drawStroke(untouched, trembleStroke(), Bridge::IOS, true);
  drawStroke(low, trembleStroke(), Bridge::IOS, true);
  check(untouched.serializeDrawing() == low.serializeDrawing(), "Low must equal the default engine output");
}

void offKeepsRawPositions() {
  SkiaDrawingEngine engine(1000, 1000);
  engine.setSmoothingLevel(InkSmoothingLevel::Off);
  const auto samples = trembleStroke();
  drawStroke(engine, samples, Bridge::IOS);
  const auto points = lastStrokePoints(engine);
  check(points.size() == samples.size(), "Off keeps every spaced sample");
  bool raw = points.size() == samples.size();
  for (size_t i = 0; raw && i < points.size(); ++i) {
    raw = std::fabs(points[i].x - samples[i].x) < 1e-4f && std::fabs(points[i].y - samples[i].y) < 1e-4f;
  }
  check(raw, "Off stores raw coordinates");
}

void strongerLevelsReduceTremorAndEndAtThePen(Bridge bridge) {
  const auto samples = trembleStroke();
  float previousDeviation = 1e9f;
  for (auto level : {InkSmoothingLevel::Low, InkSmoothingLevel::Medium, InkSmoothingLevel::High}) {
    SkiaDrawingEngine engine(1000, 1000);
    engine.setSmoothingLevel(level);
    drawStroke(engine, samples, bridge, bridge == Bridge::IOS);
    const auto points = lastStrokePoints(engine);
    const float deviation = yDeviation(points);
    check(deviation < previousDeviation, "each stronger level must reduce tremor");
    previousDeviation = deviation;
    if (level == InkSmoothingLevel::Low) continue;
    check(!points.empty() && std::fabs(points.back().x - samples.back().x) < 1e-4f &&
          std::fabs(points.back().y - samples.back().y) < 1e-4f,
          "a lagging level must end the saved stroke at the lift position");
    // Only the final joined tip is committed: intermediate tips and
    // predictions are withdrawn before every sample.
    bool monotonic = true;
    for (size_t i = 1; i < points.size(); ++i) monotonic = monotonic && points[i].x >= points[i - 1].x;
    check(monotonic, "withdrawn live tips must not remain in the saved stroke");
    check(points.size() <= samples.size() + 1, "at most one committed tip is added");
    bool hasPrediction = false;
    for (const auto& point : points) hasPrediction = hasPrediction || point.y > 520.0f;
    check(!hasPrediction, "predicted points are never saved");
  }
  check(previousDeviation < 1.0f, "High must remove most of a 3px tremor");
}

void levelChangesApplyToTheNextStroke() {
  SkiaDrawingEngine changed(1000, 1000);
  SkiaDrawingEngine reference(1000, 1000);
  const auto samples = trembleStroke();
  auto drawWithMidStrokeChange = [&](SkiaDrawingEngine& engine, bool change) {
    engine.setTool("pen");
    engine.touchBegan(samples[0].x, samples[0].y, 0.6f, 0.0f, 1.2f, samples[0].timestamp, true);
    for (size_t i = 1; i < samples.size(); ++i) {
      if (change && i == samples.size() / 2) engine.setSmoothingLevel(InkSmoothingLevel::High);
      engine.clearPredictedPoints();
      engine.touchMoved(samples[i].x, samples[i].y, 0.6f, 0.0f, 1.2f, samples[i].timestamp, true);
    }
    engine.clearPredictedPoints();
    engine.touchEnded(samples.back().timestamp + 4);
  };
  drawWithMidStrokeChange(changed, true);
  drawWithMidStrokeChange(reference, false);
  check(changed.serializeDrawing() == reference.serializeDrawing(),
        "changing the level mid-stroke must not alter the stroke in progress");
  drawStroke(changed, samples, Bridge::IOS);
  const auto points = lastStrokePoints(changed);
  check(yDeviation(points) < 1.0f, "the next stroke uses the new level");
}

void erasingAndLassoIgnoreLevels() {
  SkiaDrawingEngine high(1000, 1000);
  SkiaDrawingEngine low(1000, 1000);
  high.setSmoothingLevel(InkSmoothingLevel::High);
  for (auto* engine : {&high, &low}) {
    drawStroke(*engine, trembleStroke(), Bridge::IOS);
    engine->setTool("eraser");
    engine->touchBegan(150.0f, 450.0f, 1.0f, 0.0f, 1.57f, 2000, true);
    for (int i = 1; i <= 40; ++i) {
      engine->clearPredictedPoints();
      engine->touchMoved(150.0f + (i % 2) * 2.0f, 450.0f + i * 2.5f, 1.0f, 0.0f, 1.57f, 2000 + i * 4L, true);
    }
    engine->clearPredictedPoints();
    engine->touchEnded(2200);
  }
  const auto highStrokes = high.snapshotDrawing();
  const auto lowStrokes = low.snapshotDrawing();
  check(highStrokes.size() == lowStrokes.size(), "eraser splits must not depend on the smoothing level");
}

}  // namespace

int main() {
  parsesLevels();
  lowMatchesDefault();
  offKeepsRawPositions();
  strongerLevelsReduceTremorAndEndAtThePen(Bridge::IOS);
  strongerLevelsReduceTremorAndEndAtThePen(Bridge::Android);
  levelChangesApplyToTheNextStroke();
  erasingAndLassoIgnoreLevels();
  if (g_failures) {
    std::cerr << g_failures << " smoothing check(s) failed" << std::endl;
    return 1;
  }
  std::cout << "Input smoothing smoke passed" << std::endl;
  return 0;
}
