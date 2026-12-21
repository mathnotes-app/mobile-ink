// Regression coverage for confining moved and resized lasso selections.
//
// In horizontal paging only one page shows; the pages above and below are
// masked. A selection dragged past the shown page's edge used to slide under
// the mask, and past the first or last page it left the document, where no
// page renders, exports or can select it again. Page confinement stops it at
// the page edge; canvas confinement still lets continuous scrolling move ink
// across a page seam but never off the document.

#include <iostream>
#include <utility>

#include "../cpp/ContinuousDocumentPages.h"
#include "../cpp/SkiaDrawingEngine.h"

using namespace nativedrawing;

namespace {

int g_failures = 0;
constexpr float kPageWidth = 820.0f;
constexpr float kPageHeight = 1061.0f;

void check(bool condition, const char* message) {
  if (!condition) {
    std::cerr << "FAIL: " << message << std::endl;
    ++g_failures;
  }
}

void drawStroke(SkiaDrawingEngine& engine, float x, float y) {
  engine.setTool("pen");
  engine.touchBegan(x, y, 1.0f);
  for (int i = 1; i <= 20; ++i) engine.touchMoved(x + i * 10.0f, y + ((i % 2) ? 6.0f : -6.0f), 1.0f);
  engine.touchEnded(0);
}

// A straight lasso crossing the stroke drawn at (x, y).
void selectStroke(SkiaDrawingEngine& engine, float x, float y) {
  engine.setTool("select");
  engine.touchBegan(x + 100.0f, y - 60.0f, 1.0f);
  for (int step = 1; step <= 40; ++step) engine.touchMoved(x + 100.0f, y - 60.0f + step * 3.0f, 1.0f);
  engine.touchEnded(0);
}

SkiaDrawingEngine makeDocument(int pages) {
  return SkiaDrawingEngine(static_cast<int>(kPageWidth), static_cast<int>(kPageHeight * pages), true);
}

std::pair<size_t, size_t> owners(SkiaDrawingEngine& engine) {
  const auto pages = partitionContinuousDocument(engine.snapshotDrawing(), 2, kPageHeight);
  return {pages[0].strokes.size(), pages[1].strokes.size()};
}

// Every point of every stroke lies inside [left, right] x [top, bottom].
bool inkInside(SkiaDrawingEngine& engine, float left, float top, float right, float bottom) {
  for (const auto& stroke : engine.snapshotDrawing()) {
    for (const auto& point : stroke.points) {
      if (point.x < left - 0.01f || point.x > right + 0.01f || point.y < top - 0.01f || point.y > bottom + 0.01f) {
        return false;
      }
    }
  }
  return true;
}

void pageConfinementStopsAtThePageEdge() {
  auto engine = makeDocument(2);
  engine.setSelectionConfinement(SelectionConfinement::Page, 2);
  drawStroke(engine, 300.0f, 900.0f);
  selectStroke(engine, 300.0f, 900.0f);
  check(engine.getSelectionCount() == 1, "the lasso selects the stroke near the page bottom");
  engine.moveSelection(0.0f, 300.0f);
  engine.moveSelection(900.0f, 0.0f);
  const auto live = engine.getSelectionBounds();
  check(live.size() == 4 && live[3] <= kPageHeight + 20.01f, "the live selection stops at the page bottom");
  engine.finalizeMove();
  check(owners(engine) == std::make_pair<size_t, size_t>(1, 0), "a page-confined drag keeps the ink on its page");
  check(inkInside(engine, 0.0f, 0.0f, kPageWidth, kPageHeight), "no point leaves the page");
  check(engine.selectStrokeAt(kPageWidth - 20.0f, kPageHeight - 6.0f), "the ink rests against the page corner");
}

void pageConfinementRejoinsTheFinger() {
  auto engine = makeDocument(2);
  engine.setSelectionConfinement(SelectionConfinement::Page, 2);
  drawStroke(engine, 300.0f, 900.0f);
  selectStroke(engine, 300.0f, 900.0f);
  engine.moveSelection(0.0f, 400.0f);
  engine.moveSelection(0.0f, -500.0f);
  engine.finalizeMove();
  check(engine.selectStrokeAt(350.0f, 800.0f), "moving back follows the finger, not the clamped edge");
}

void pageConfinementUsesTheSelectionsPage() {
  auto engine = makeDocument(2);
  engine.setSelectionConfinement(SelectionConfinement::Page, 2);
  drawStroke(engine, 300.0f, kPageHeight + 100.0f);
  selectStroke(engine, 300.0f, kPageHeight + 100.0f);
  engine.moveSelection(0.0f, -400.0f);
  engine.finalizeMove();
  check(owners(engine) == std::make_pair<size_t, size_t>(0, 1), "ink on page 2 cannot be dragged up onto page 1");
  check(inkInside(engine, 0.0f, kPageHeight, kPageWidth, kPageHeight * 2), "page 2 ink stays on page 2");
}

void canvasConfinementCrossesSeamsButNotTheDocumentEnd() {
  auto engine = makeDocument(2);
  engine.setSelectionConfinement(SelectionConfinement::Canvas, 2);
  drawStroke(engine, 300.0f, 900.0f);
  selectStroke(engine, 300.0f, 900.0f);
  engine.moveSelection(0.0f, 300.0f);
  engine.finalizeMove();
  check(owners(engine) == std::make_pair<size_t, size_t>(0, 1), "continuous scrolling still moves ink onto the next page");

  selectStroke(engine, 300.0f, 1200.0f);
  check(engine.getSelectionCount() == 1, "the moved stroke can be selected on page 2");
  engine.moveSelection(-900.0f, 5000.0f);
  engine.finalizeMove();
  check(inkInside(engine, 0.0f, 0.0f, kPageWidth, kPageHeight * 2), "ink never leaves the document");
}

void resizeHandlesStayOnThePage() {
  auto engine = makeDocument(2);
  engine.setSelectionConfinement(SelectionConfinement::Page, 2);
  drawStroke(engine, 300.0f, 900.0f);
  selectStroke(engine, 300.0f, 900.0f);
  engine.beginSelectionTransform(7);  // bottom-right corner
  engine.updateSelectionTransform(1500.0f, 1900.0f);
  engine.finalizeSelectionTransform();
  check(inkInside(engine, 0.0f, 0.0f, kPageWidth, kPageHeight), "a resize handle cannot pull ink off the page");
}

void unconfinedByDefault() {
  auto engine = makeDocument(2);
  drawStroke(engine, 300.0f, 900.0f);
  selectStroke(engine, 300.0f, 900.0f);
  engine.moveSelection(0.0f, 300.0f);
  engine.finalizeMove();
  check(engine.selectStrokeAt(350.0f, 1200.0f), "without confinement a drag moves exactly with the finger");
}

}  // namespace

int main() {
  pageConfinementStopsAtThePageEdge();
  pageConfinementRejoinsTheFinger();
  pageConfinementUsesTheSelectionsPage();
  canvasConfinementCrossesSeamsButNotTheDocumentEnd();
  resizeHandlesStayOnThePage();
  unconfinedByDefault();

  if (g_failures == 0) {
    std::cout << "Selection confinement smoke tests passed" << std::endl;
    return 0;
  }
  std::cerr << g_failures << " selection confinement smoke test(s) failed" << std::endl;
  return 1;
}
