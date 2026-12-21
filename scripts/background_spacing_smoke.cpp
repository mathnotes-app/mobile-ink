#include "../cpp/BackgroundRenderer.h"
#include <include/core/SkImageInfo.h>
#include <include/core/SkPixmap.h>
#include <include/core/SkSurface.h>
#include <cmath>
#include <iostream>
#include <string>
#include <vector>
#include <stdexcept>

static int countLines(const char* type, int scale = 1) {
  const int width = 820 * scale, height = 1061 * scale;
  auto surface = SkSurfaces::Raster(SkImageInfo::MakeN32Premul(width, height));
  if (!surface) throw std::runtime_error("Could not create raster surface");
  nativedrawing::BackgroundRenderer renderer;
  renderer.drawBackground(surface->getCanvas(), type, width, height);
  SkPixmap pixels;
  if (!surface->peekPixels(&pixels)) throw std::runtime_error("Could not read raster pixels");
  int count = 0;
  bool previous = false;
  for (int y = 1; y < height - 1; ++y) {
    const bool line = SkColorGetR(pixels.getColor(width / 2, y)) < 250;
    if (line && !previous) ++count;
    previous = line;
  }
  return count;
}

static int failures = 0;

static void check(bool condition, const std::string& message) {
  if (condition) return;
  std::cerr << "FAIL: " << message << '\n';
  ++failures;
}

struct Page { int width; int height; const char* name; };

static sk_sp<SkSurface> paint(const char* type, int width, int height, float offset = 0) {
  auto surface = SkSurfaces::Raster(SkImageInfo::MakeN32Premul(width, height));
  if (!surface) throw std::runtime_error("Could not create raster surface");
  nativedrawing::BackgroundRenderer().drawBackground(surface->getCanvas(), type, width, height, nullptr, offset);
  return surface;
}

// Centers of the inked runs met while walking along one row or column.
static std::vector<float> marks(const sk_sp<SkSurface>& surface, bool horizontal, int at) {
  SkPixmap pixels;
  if (!surface->peekPixels(&pixels)) throw std::runtime_error("Could not read raster pixels");
  const int length = horizontal ? pixels.width() : pixels.height();
  std::vector<float> found;
  int start = -1;
  for (int i = 0; i <= length; ++i) {
    const bool ink = i < length &&
      SkColorGetR(horizontal ? pixels.getColor(i, at) : pixels.getColor(at, i)) < 250;
    if (ink && start < 0) start = i;
    if (!ink && start >= 0) { found.push_back((start + i) / 2.0f); start = -1; }
  }
  return found;
}

static void checkSquares(const char* type, const Page& page, float across, int scale) {
  const int width = page.width * scale, height = page.height * scale;
  const auto surface = paint(type, width, height);
  const float cell = width / across;
  const std::string label = std::string(type) + " on " + page.name + " at " + std::to_string(scale) + "x";
  // Walk half way between two lines so only the crossing lines are met.
  const auto rowsAt = marks(surface, false, 2), columnsAt = marks(surface, true, 2);
  for (const auto& lines : {rowsAt, columnsAt}) {
    check(lines.size() > 5, label + " draws lines");
    if (lines.size() <= 5) return;
    for (size_t i = 1; i < lines.size(); ++i)
      check(std::fabs(lines[i] - lines[i - 1] - cell) < 1.6f, label + " keeps squares square");
  }
  const auto margins = [&](const std::vector<float>& lines, float length) {
    const float head = lines.front(), tail = length - lines.back();
    check(std::fabs(head - tail) < 2.0f || std::string(type).rfind("graph", 0) == 0, label + " is centered");
    check(head > cell * 0.28f && tail > cell * 0.28f, label + " leaves no sliver at the page edge");
    check(head < cell * 1.05f && tail < cell * 1.05f, label + " fills the page");
  };
  margins(columnsAt, width);
  margins(rowsAt, height);
}

static int pixelDifferences(const char* a, const char* b) {
  SkPixmap first, second;
  const auto x = paint(a, 820, 1061), y = paint(b, 820, 1061);
  x->peekPixels(&first);
  y->peekPixels(&second);
  int count = 0;
  for (int row = 0; row < 1061; ++row)
    for (int column = 0; column < 820; ++column)
      count += first.getColor(column, row) != second.getColor(column, row);
  return count;
}

static void checkSizedPaper() {
  const Page letter{820, 1061, "Letter"}, a4{820, 1160, "A4"};
  for (int scale : {1, 2}) {
    checkSquares("grid-42", a4, 42, scale);
    checkSquares("grid-34", letter, 34, scale);
    checkSquares("graph-42", a4, 42, scale);
    checkSquares("graph-34", letter, 34, scale);
    checkSquares("grid-43.18", letter, 43.18f, scale);
    checkSquares("grid-33.071", a4, 33.071f, scale);
    checkSquares("graph-21", a4, 21, scale);
  }
  // Letter holds exactly 34 x 44 quarter-inch squares.
  const auto quarter = paint("grid-34", 1640, 2122);
  check(marks(quarter, true, 2).size() == 33, "Letter has 34 squares across");
  check(marks(quarter, false, 2).size() == 43, "Letter has 44 squares down");

  // Dots: a full page of them, each inside the page.
  const auto dots = paint("dotted-34", 1640, 2122);
  const int row = static_cast<int>(1640 / 34.0f * 0.5f);
  check(marks(dots, true, row).size() == 34, "dots fill the row");
  check(marks(dots, true, row * 2).empty(), "nothing is drawn between dot rows");

  // Every fifth graph line is a darker major line.
  const auto graph = paint("graph-42", 1640, 2320);
  SkPixmap pixels;
  graph->peekPixels(&pixels);
  int majors = 0, minors = 0;
  for (float x : marks(graph, true, 3)) {
    int darkest = 255;
    for (int i = -2; i <= 2; ++i) darkest = std::min(darkest, int(SkColorGetR(pixels.getColor(int(x) + i, 3))));
    (darkest < 215 ? majors : minors)++;
  }
  check(majors == 9 && minors == 32, "graph paper has centered major lines: " + std::to_string(majors) + "/" + std::to_string(minors));

  // A later page of a stacked document or PDF starts its pattern afresh.
  check(marks(paint("grid-42", 820, 1160), false, 2) == marks(paint("grid-42", 820, 1160, 3 * 1160), false, 2),
        "every page repeats the same pattern");

  // Malformed sizes are plain paper, and unsized names keep the old pattern.
  for (const char* bad : {"grid-", "grid-7", "grid-201", "grid-4x", "grid--42", "grid-42.", "grid-42.1234", "grid-.5", "grid-42.5.1", "lined-42", "grid-0042"})
    check(pixelDifferences(bad, "plain") == 0, std::string(bad) + " is rejected");
  for (const char* type : {"grid", "dotted", "graph"}) {
    check(pixelDifferences(type, "plain") > 0, std::string(type) + " still draws");
    check(pixelDifferences(type, (std::string(type) + "-42").c_str()) > 0, std::string(type) + " keeps its own spacing");
  }
  // 1061 / round(1061 / 60) units, as every notebook before this option.
  const auto old = marks(paint("grid", 820, 1061), true, 30);
  check(old.size() == 14, "unsized grid keeps 14 columns, found " + std::to_string(old.size()));
}

int main() {
  checkSizedPaper();
  const int standard = countLines("lined");
  const int narrow = countLines("lined-narrow");
  const int compact = countLines("lined-compact");
  const int plain = countLines("plain");
  std::cout << "Line counts: standard=" << standard << " narrow=" << narrow
            << " compact=" << compact << " plain=" << plain << '\n';
  const int narrow2x = countLines("lined-narrow", 2);
  const int compact2x = countLines("lined-compact", 2);
  const int custom = countLines("lined-custom-47");
  const int custom2x = countLines("lined-custom-47", 2);
  return failures == 0 && standard > 0 && standard < narrow && narrow < compact && plain == 0 &&
    narrow == narrow2x && compact == compact2x && custom == 46 && custom == custom2x &&
    countLines("lined-custom-99") == 0 && countLines("lined-custom-1x") == 0 ? 0 : 1;
}
