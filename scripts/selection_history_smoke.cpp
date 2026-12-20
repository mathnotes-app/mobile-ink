// Regression coverage for selection state across undo/redo/clear.
//
// Selection, the object eraser and selection transforms remember strokes by
// their index in the engine's stroke list. Undo/redo/clear rebuild that list,
// so any index kept across them can point at a different stroke or past the
// end. Shipped builds crashed (uncaught std::length_error from a size_t
// underflow in deleteSelection) after: lasso two strokes -> Undo -> Delete,
// and could delete a stroke the user never selected. These assertions drive
// the shared C++ engine directly (raster surfaces, no GPU context).

#include <algorithm>
#include <iostream>
#include <vector>

#include "../cpp/ContinuousDocumentPages.h"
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

// A slightly wavy horizontal stroke, like real pen input.
void drawStroke(SkiaDrawingEngine& engine, float y) {
  engine.setTool("pen");
  engine.touchBegan(100.0f, y, 1.0f);
  for (int i = 1; i <= 20; ++i) {
    engine.touchMoved(100.0f + i * 10.0f, y + ((i % 2) ? 6.0f : -6.0f), 1.0f);
  }
  engine.touchEnded(0);
}

void lasso(SkiaDrawingEngine& engine, float left, float top, float right, float bottom) {
  const float corners[5][2] = {{left, top}, {right, top}, {right, bottom}, {left, bottom}, {left, top}};
  engine.setTool("select");
  engine.touchBegan(corners[0][0], corners[0][1], 1.0f);
  for (int edge = 0; edge < 4; ++edge) {
    for (int step = 1; step <= 40; ++step) {
      const float t = step / 40.0f;
      engine.touchMoved(
          corners[edge][0] + (corners[edge + 1][0] - corners[edge][0]) * t,
          corners[edge][1] + (corners[edge + 1][1] - corners[edge][1]) * t,
          1.0f);
    }
  }
  engine.touchEnded(0);
}

bool strokeAt(SkiaDrawingEngine& engine, float y) {
  const bool hit = engine.selectStrokeAt(150.0f, y);
  engine.clearSelection();
  return hit;
}

void undoThenDeleteDoesNotCrash() {
  SkiaDrawingEngine engine(820, 1061);
  drawStroke(engine, 200.0f);
  drawStroke(engine, 260.0f);
  lasso(engine, 50.0f, 150.0f, 400.0f, 320.0f);
  check(engine.getSelectionCount() == 2, "lasso selects both strokes");

  engine.undo();
  check(engine.getSelectionCount() == 0, "undo drops the selection");

  try {
    engine.deleteSelection();
  } catch (const std::exception& error) {
    std::cerr << "FAIL: deleteSelection threw after undo: " << error.what() << std::endl;
    ++g_failures;
  }
  check(strokeAt(engine, 200.0f), "delete after undo leaves the surviving stroke");
}

void undoNeverRetargetsSelection() {
  SkiaDrawingEngine engine(820, 1061);
  drawStroke(engine, 200.0f);  // A
  drawStroke(engine, 400.0f);  // B
  drawStroke(engine, 600.0f);  // C
  engine.setTool("select");
  engine.selectStrokeAt(150.0f, 200.0f);
  engine.deleteSelection();  // delete A
  engine.selectStrokeAt(150.0f, 600.0f);  // select C (index 1 now)

  engine.undo();  // A returns at index 0; index 1 is now B
  check(engine.getSelectionCount() == 0, "undo drops a selection whose indices shifted");
  engine.deleteSelection();
  check(strokeAt(engine, 200.0f) && strokeAt(engine, 400.0f) && strokeAt(engine, 600.0f),
        "delete after undo never removes an unselected stroke");
}

void redoAndClearDropSelection() {
  SkiaDrawingEngine engine(820, 1061);
  drawStroke(engine, 200.0f);
  drawStroke(engine, 400.0f);
  engine.undo();
  engine.selectStrokeAt(150.0f, 200.0f);
  check(engine.getSelectionCount() == 1, "stroke selected before redo");
  engine.redo();
  check(engine.getSelectionCount() == 0, "redo drops the selection");

  engine.selectStrokeAt(150.0f, 200.0f);
  engine.clear();
  check(engine.getSelectionCount() == 0, "clear drops the selection");
  engine.deleteSelection();
  engine.undo();  // undo the clear, not a phantom delete
  check(strokeAt(engine, 200.0f) && strokeAt(engine, 400.0f), "undo after clear restores every stroke");
}

void undoCancelsInFlightTransform() {
  SkiaDrawingEngine engine(820, 1061);
  drawStroke(engine, 200.0f);
  drawStroke(engine, 600.0f);
  engine.selectStrokeAt(150.0f, 200.0f);
  engine.beginSelectionTransform(0);
  engine.updateSelectionTransform(400.0f, 450.0f);
  engine.undo();  // removes the second stroke; the uncommitted transform must not leak
  check(engine.getSelectionCount() == 0, "undo during a transform drops the selection");
  check(strokeAt(engine, 200.0f), "undo during a transform restores the stroke's original geometry");
  check(!strokeAt(engine, 600.0f), "undo during a transform still reverts the last change");
}

void undoDropsPendingObjectErase() {
  SkiaDrawingEngine engine(820, 1061);
  drawStroke(engine, 200.0f);  // A
  drawStroke(engine, 400.0f);  // B
  engine.selectStrokeAt(150.0f, 200.0f);
  engine.deleteSelection();  // strokes: [B]

  engine.setToolWithParams("eraser", 20.0f, 0x000000, "object");
  engine.touchBegan(150.0f, 400.0f, 1.0f);
  engine.touchMoved(160.0f, 400.0f, 1.0f);  // B (index 0) marked for deletion
  engine.undo();  // A returns at index 0
  engine.touchEnded(0);
  check(strokeAt(engine, 200.0f), "object erase pending across undo never removes another stroke");
}

void objectEraseDropsLiveSelection() {
  SkiaDrawingEngine engine(820, 1061);
  drawStroke(engine, 200.0f);  // A
  drawStroke(engine, 400.0f);  // B
  engine.selectStrokeAt(150.0f, 400.0f);  // select B (index 1)

  // A host that keeps the selection while object-erasing A shifts B to 0.
  engine.setToolWithParams("eraser", 20.0f, 0x000000, "object");
  engine.touchBegan(150.0f, 200.0f, 1.0f);
  engine.touchMoved(160.0f, 200.0f, 1.0f);
  engine.touchEnded(0);
  check(engine.getSelectionCount() == 0, "object erase drops a selection whose indices shifted");
  engine.deleteSelection();
  check(strokeAt(engine, 400.0f), "delete after object erase never removes an unselected stroke");
}

void externalEditsShareInkHistory() {
  SkiaDrawingEngine engine(820, 1061);
  drawStroke(engine, 200.0f);
  const auto firstInk = engine.serializeDrawing();
  engine.selectStrokeAt(150.0f, 200.0f);
  engine.beginSelectionTransform(0);
  check(!engine.commitExternalEdit("before selection", "after selection"), "cannot commit an overlay during an ink transform");
  engine.cancelSelectionTransform();
  engine.clearSelection();
  check(engine.commitExternalEdit("before image", "after image"), "records an asset edit");
  check(engine.serializeDrawing() == firstInk, "recording overlay history does not change persisted ink");
  drawStroke(engine, 400.0f);
  const auto bothInk = engine.serializeDrawing();
  check(engine.undo().empty(), "latest ink undoes before earlier asset");
  check(engine.serializeDrawing() == firstInk, "ink undo preserves first stroke");
  check(engine.undo() == "before image", "next undo returns exact asset before patch");
  check(engine.serializeDrawing() == firstInk, "asset undo leaves ink unchanged");
  check(engine.redo() == "after image", "redo returns exact asset after patch");
  check(engine.redo().empty(), "ink redoes after asset");
  check(engine.serializeDrawing() == bothInk, "combined redo restores original ink bytes");
  engine.undo();
  check(engine.commitExternalEdit("before next", "after next"), "new asset edit after ink undo");
  check(!engine.canRedo(), "new asset edit discards ink redo branch");
  check(engine.undo() == "before next", "new asset edit is next undo");
  check(engine.undo() == "before image", "earlier asset history survives branch edit");
  check(engine.deserializeDrawing(bothInk), "reload accepts ink bytes");
  check(!engine.canUndo() && !engine.canRedo(), "reload clears session-only overlay history");
}

void externalHistoryIsBoundedAndRejectsInvalidCommits() {
  SkiaDrawingEngine engine(820, 1061);
  check(!engine.commitExternalEdit("", "after"), "empty external patch rejected");
  check(!engine.commitExternalEdit("same", "same"), "unchanged external patch rejected");
  engine.touchBegan(100, 100, 1);
  check(!engine.commitExternalEdit("before", "after"), "cannot interleave an external edit inside an unfinished stroke");
  engine.touchEnded();
  for (int i = 0; i < 25; ++i) {
    check(engine.commitExternalEdit("before" + std::to_string(i), "after" + std::to_string(i)), "records bounded external history");
  }
  for (int i = 24; i >= 5; --i) {
    check(engine.undo() == "before" + std::to_string(i), "external undo order matches native bounded stack");
  }
  check(!engine.canUndo(), "external entries obey native20 entry cap");
  for (int i = 5; i <= 24; ++i) {
    check(engine.redo() == "after" + std::to_string(i), "external redo order matches native bounded stack");
  }
  check(!engine.canRedo(), "redo stack exhausted exactly once");
}

void cancelledLassoAllowsOverlayHistory() {
  SkiaDrawingEngine engine(820, 1061);
  drawStroke(engine, 200.0f);
  const auto beforeInk = engine.serializeDrawing();
  engine.setTool("select");
  engine.touchBegan(100, 100, 1);
  check(!engine.commitExternalEdit("before", "after"), "an active lasso blocks concurrent overlay edits");
  engine.cancelLasso();
  check(engine.commitExternalEdit("before", "after"), "a cancelled lasso permits overlay history");
  check(engine.undo() == "before", "overlay edit remains undoable after cancellation");
  check(engine.serializeDrawing() == beforeInk, "cancelling a lasso preserves ink");
  engine.cancelLasso();
  engine.setTool("pen");
  engine.touchBegan(50, 50, 1);
  engine.cancelLasso();
  check(!engine.commitExternalEdit("before2", "after2"), "cancelling an inactive lasso does not end a pen stroke");
  engine.touchEnded();
}

bool isPng(const std::vector<uint8_t>& bytes) {
  static const uint8_t signature[8] = {0x89, 'P', 'N', 'G', '\r', '\n', 0x1a, '\n'};
  return bytes.size() > 8 && std::equal(signature, signature + 8, bytes.begin());
}

void selectionImageRendersOnlyTheSelection() {
  SkiaDrawingEngine engine(820, 1061);
  float bounds[4] = {0, 0, 0, 0};
  drawStroke(engine, 200.0f);
  check(engine.renderSelectionPng(2.0f, 8.0f, 0xFFFFFFFF, bounds).empty(), "no selection yields no image");

  drawStroke(engine, 600.0f);
  lasso(engine, 50.0f, 150.0f, 400.0f, 250.0f);
  check(engine.getSelectionCount() == 1, "lasso selects one stroke");
  const auto white = engine.renderSelectionPng(2.0f, 8.0f, 0xFFFFFFFF, bounds);
  check(isPng(white), "selection image is a PNG");
  check(bounds[0] <= 100.0f && bounds[2] >= 300.0f, "image bounds span the selected stroke horizontally");
  check(bounds[1] <= 194.0f && bounds[3] >= 206.0f && bounds[3] < 600.0f,
        "image bounds cover the selected stroke and exclude the unselected one");

  const auto clear = engine.renderSelectionPng(2.0f, 8.0f, 0x00000000, bounds);
  check(isPng(clear) && clear != white, "a transparent background differs from paper");

  engine.setInkDisplayTransform(true, false);
  const auto darkDisplay = engine.renderSelectionPng(2.0f, 8.0f, 0xFFFFFFFF, bounds);
  check(darkDisplay == white, "dark paper presentation never changes copied colors");
  check(engine.getSelectionCount() == 1, "rendering keeps the selection");

  check(engine.renderSelectionPng(0.0f, 8.0f, 0xFFFFFFFF, bounds).empty(), "an invalid scale is rejected");
}

}  // namespace

// A continuous document is one engine; pages are partitions by each stroke's
// first point. Dragging a lasso selection past a page seam must hand the
// strokes to the destination page in one undoable step.
void lassoMoveAcrossPageSeamTransfersOwnership() {
  constexpr float kPageHeight = 1061.0f;
  SkiaDrawingEngine engine(820, static_cast<int>(kPageHeight * 2), true);
  drawStroke(engine, 900.0f);
  drawStroke(engine, 300.0f);
  auto owners = [&] {
    const auto pages = partitionContinuousDocument(engine.snapshotDrawing(), 2, kPageHeight);
    return std::make_pair(pages[0].strokes.size(), pages[1].strokes.size());
  };
  check(owners() == std::make_pair<size_t, size_t>(2, 0), "both strokes start on page 1");

  lasso(engine, 80.0f, 870.0f, 320.0f, 930.0f);
  check(engine.getSelectionCount() == 1, "lasso selects the stroke near the page bottom");
  engine.moveSelection(0.0f, 200.0f);
  engine.moveSelection(0.0f, 100.0f);
  engine.finalizeMove();
  const auto moved = partitionContinuousDocument(engine.snapshotDrawing(), 2, kPageHeight);
  check(moved[0].strokes.size() == 1 && moved[1].strokes.size() == 1, "the moved stroke now belongs to page 2");
  if (moved[1].strokes.size() == 1) {
    const float localY = moved[1].strokes[0].points.front().y;
    check(localY > 100.0f && localY < 160.0f, "page 2 stores the moved stroke in page-local coordinates");
  }

  engine.undo();
  check(owners() == std::make_pair<size_t, size_t>(2, 0), "one undo returns the moved stroke to page 1");
  engine.redo();
  check(owners() == std::make_pair<size_t, size_t>(1, 1), "redo moves it back to page 2");
}

void lassoDeleteIsUndoable() {
  SkiaDrawingEngine engine(820, 1061);
  drawStroke(engine, 200.0f);
  drawStroke(engine, 600.0f);
  lasso(engine, 80.0f, 150.0f, 320.0f, 250.0f);
  check(engine.getSelectionCount() == 1, "lasso selects one stroke for deletion");
  engine.deleteSelection();
  check(!strokeAt(engine, 200.0f) && strokeAt(engine, 600.0f), "lasso delete removes only the selection");
  engine.undo();
  check(strokeAt(engine, 200.0f) && strokeAt(engine, 600.0f), "undo restores lasso-deleted ink");
  engine.redo();
  check(!strokeAt(engine, 200.0f), "redo deletes the lasso selection again");
}

void segment(SkiaDrawingEngine& engine, const char* tool, float x0, float y0, float x1, float y1) {
  engine.setTool(tool);
  engine.touchBegan(x0, y0, 1.0f);
  for (int step = 1; step <= 40; ++step) {
    const float t = step / 40.0f;
    engine.touchMoved(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, 1.0f);
  }
  engine.touchEnded(0);
}

// A straight lasso swipe has zero-height (or zero-width) bounds, and so does
// a perfectly flat stroke. The lasso must still select what it crosses.
void straightLassoSelectsWhatItCrosses() {
  {
    SkiaDrawingEngine engine(820, 1061);
    segment(engine, "pen", 300.0f, 200.0f, 360.0f, 280.0f);
    segment(engine, "select", 250.0f, 240.0f, 410.0f, 240.0f);
    check(engine.getSelectionCount() == 1, "a horizontal lasso selects the diagonal stroke it crosses");
    engine.clearSelection();
    segment(engine, "select", 330.0f, 150.0f, 330.0f, 330.0f);
    check(engine.getSelectionCount() == 1, "a vertical lasso selects the diagonal stroke it crosses");
    engine.clearSelection();
    segment(engine, "select", 250.0f, 330.0f, 410.0f, 330.0f);
    check(engine.getSelectionCount() == 0, "a straight lasso 50 px clear of the stroke selects nothing");
  }
  {
    SkiaDrawingEngine engine(820, 1061);
    segment(engine, "pen", 200.0f, 400.0f, 500.0f, 400.0f);
    segment(engine, "select", 350.0f, 300.0f, 350.0f, 500.0f);
    check(engine.getSelectionCount() == 1, "a straight lasso selects a perfectly flat stroke it crosses");
  }
  {
    SkiaDrawingEngine engine(820, 1061);
    engine.setToolWithParams("highlighter", 40.0f, 0x80FFD60A, "pixel");
    engine.touchBegan(200.0f, 400.0f, 1.0f);
    for (int step = 1; step <= 40; ++step) engine.touchMoved(200.0f + step * 7.5f, 400.0f, 1.0f);
    engine.touchEnded(0);
    // 30 px from the centerline: outside the 15 px tolerance alone, inside
    // it once half the highlighter's width counts.
    segment(engine, "select", 150.0f, 430.0f, 550.0f, 430.0f);
    check(engine.getSelectionCount() == 1, "a lasso crossing the edge of a wide highlighter selects it");
  }
}

int main() {
  straightLassoSelectsWhatItCrosses();
  lassoMoveAcrossPageSeamTransfersOwnership();
  lassoDeleteIsUndoable();
  undoThenDeleteDoesNotCrash();
  undoNeverRetargetsSelection();
  redoAndClearDropSelection();
  undoCancelsInFlightTransform();
  undoDropsPendingObjectErase();
  objectEraseDropsLiveSelection();
  externalEditsShareInkHistory();
  externalHistoryIsBoundedAndRejectsInvalidCommits();
  cancelledLassoAllowsOverlayHistory();
  selectionImageRendersOnlyTheSelection();

  if (g_failures == 0) {
    std::cout << "Selection history smoke tests passed" << std::endl;
    return 0;
  }
  std::cerr << g_failures << " selection history smoke test(s) failed" << std::endl;
  return 1;
}
