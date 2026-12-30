# Changelog

All notable changes to `@mathnotes/mobile-ink` will be documented here.

## Unreleased

Additions are opt-in. Defaults change only in the fixes below that say so: `fitPageToWidth` refits after width-only resizes, and `ContinuousDocumentCanvas` keeps moved, resized and pasted selections on the document.

- Add grid, dotted and graph paper with a set square size: `grid-42`, `dotted-34` or `graph-42.5` names how many squares fit across the page (8 to 200, up to three decimals). Squares stay square and any remainder is shared between opposite page edges without slivers, on screen, in thumbnails and in raster and vector exports on iOS and Android. `grid`, `dotted` and `graph` without a number keep their historical spacing.
- Add an even-width pen: set `evenWidth: true` in the canvas `toolState` (or call `setTool` with `nativeToolType('pen', undefined, true)`, `pen-even`). Width and opacity then ignore pressure and tilt. Finished strokes are ordinary `pen` strokes of constant width, so the saved format is unchanged and older engines draw them the same way; the default pen's payloads are byte-identical.
- Add per-page paper to `ContinuousDocumentCanvas`: `NotebookPage.paperType` is a host-defined value carried through save and load, `pageBackgroundType(page, index)` resolves it to a background, and `addPage({ paperType })` sets it. A page added without one takes the paper of the last page. Without these, every page keeps using `backgroundType`.
- Add `onMultiFingerDoubleTap(fingers)` to `ContinuousDocumentCanvas` and `ZoomableInkViewport` for two- and three-finger double taps. The recognizer only watches touches, so it adds no delay to drawing, scrolling, pinching or double-tap zoom, and it ignores movement, resting fingers and stylus contact. While it is set, `NativeInkCanvas` (`multiFingerTapsEnabled`) drops a finger stroke that began less than 200 ms earlier when a second finger lands, so the taps leave no ink in finger-drawing mode. Off by default.
- Add `getHistoryState()` to the `ContinuousDocumentCanvas` and `NativeInkCanvas` refs: whether undo and redo have anything to act on.
- Add a chisel highlighter tip: set `tip: 'chisel'` in the canvas `toolState` (or call `setTool` with `nativeToolType('highlighter', 'chisel')`). The shared C++ engine draws a fixed-angle flat nib with square ends through the one centerline path used by live drawing, tiles, previews, raster export and the iOS vector PDF writer, on iOS and Android. Strokes record the nib through their tool type (`highlighter-chisel`) in the existing v4 format, so round strokes and older notebooks are unchanged, and older engines still open the notebook.
- Exports `nativeToolType`, `isInkHighlighterTip`, `INK_HIGHLIGHTER_TIPS`, `CHISEL_HIGHLIGHTER_TOOL_TYPE` and `InkHighlighterTip`.
- Add regression coverage that a lasso move across a page seam reassigns the strokes to the destination page in one undoable step, and that a lasso delete undoes and redoes.
- Add `getSelectionImage()` to `ContinuousDocumentCanvas` and `NativeInkCanvas` on iOS and Android: a PNG of only the selected strokes, in authored colors and over a transparent or paper background, with its document rect. Rendered by the shared `SkiaDrawingEngine::renderSelectionPng`, which keeps per-stroke eraser clipping and caps images at 4096 px.
- Add `copySelection()`, `pasteSelection()` and `deleteSelection()` to the `ContinuousDocumentCanvas` ref, `nativeSelectionToolbarHidden` to hide the built-in iOS selection bar, so hosts can draw their own selection actions from `onSelectionChange`.
- Fix iOS finger selection in a scrolled continuous document: a press inside a lasso selection, or on one of its handles, was hit-tested against a rect offset by the cropped render viewport, so below the first screen it started a new lasso instead of moving or resizing the selection. Hit tests, `onSelectionChange` bounds and the `getSelectionImage()` rect now use the coordinates touches are read in (document points in a continuous document), as `ContinuousDocumentCanvas` and its docs already expected; the built-in selection bar still lays out in view coordinates.
- Fix lasso selection of crossed strokes when the lasso or the stroke is perfectly straight: their bounds have zero height or width, and the quick rejection treated those empty rects as overlapping nothing, so a straight horizontal or vertical lasso swipe selected nothing and a perfectly flat stroke could not be lassoed by crossing it. The rejection now uses an inclusive overlap of the stroke widened by the 15 px crossing tolerance and half its width, and the crossing test counts the width the same way, so a lasso crossing the edge of a wide highlighter selects it.
- Fix `fitPageToWidth` after a width-only resize: the viewport refit only on first layout and rotation (both dimensions changing by more than 200 pt), so widening an iPad Split View or Stage Manager window, or closing a side pane, for example from 590 to 1180 pt, kept the old scale and the page no longer filled the width. A viewport at fit now refits on any width change, keeping the same content at the top edge. A viewport zoomed away from fit keeps its scale, a height-only change (a software keyboard) still never moves the document, and nothing changes without `fitPageToWidth`.
- Fix lasso selections dragged or resized off the page in `ContinuousDocumentCanvas`. In horizontal paging a selection dragged past the shown page's edge slid under the page mask, and past the first or last page it left the document, where no page renders, exports or can select it. A moved or resized selection now stops at the edge of its page in horizontal paging and at the edge of the document in vertical scrolling, where it still moves across page seams. The clamp follows the finger back once it returns. `NativeInkCanvas` gains `selectionConfinement` (`"none"` by default, `"canvas"` or `"page"`) and `selectionConfinementPageCount`, implemented once in the shared C++ engine for iOS and Android.
- Fix pasted lasso selections landing off the page or the document. A paste always went 50 pt right and down from where the ink was copied, so in horizontal paging a paste near the shown page's edge slid under the next page's mask, a paste after turning to another page landed on the copied page out of sight, and at the document's last corner part of the paste left the document. Pastes now follow the same confinement as moves: with `"page"`, onto the page given by the new `selectionConfinementPage` prop (the page `ContinuousDocumentCanvas` shows) at the copy's spot on its page, or onto the copied page without it; with `"canvas"`, inside the document. A paste that would cross an edge moves inside it, and one larger than the page shrinks uniformly to fit.
- Behavior change for `ContinuousDocumentCanvas` hosts: it now sets `selectionConfinement` itself, `"page"` in horizontal paging and `"canvas"` in vertical scrolling, so moved, resized and pasted selections there stay on the document by default. This is a fix rather than an option, since ink taken off the document was invisible and lost. `NativeInkCanvas` used directly stays unconfined unless the prop is set.
- Fix PDF pages blanking on iOS. The system discards finished background tiles whenever it chooses, which left holes in the page until they were redrawn, and undrawn tiles were white even in dark appearance. Each PDF page now keeps a picture of the whole page under its tiles, and loading the page already on screen no longer redraws them.
- Add `persistentOverlay` to `ContinuousDocumentCanvas`: non-interactive content above the ink that stays visible while `annotationsHidden` is on.
- Add `windowPageBreaks` to `ContinuousDocumentCanvas`: mounts page dividers only near the visible page, so a long document no longer keeps one native view per page. Off by default.

## [0.3.17] - 2026-12-18

- Add `annotationsHidden` to `ContinuousDocumentCanvas`: shows only the page paper or PDF page, hides ink, images, text and the host overlay, and ignores all editing input in vertical and horizontal layouts while pan, zoom and page turns keep working. Replaces host patches that did this.
- Android now supports the 0.3.16 smoothing levels, horizontal paging and double-tap zoom together with the native page paper view below.
- Android: give each stroke to a single pointer, so a resting palm or extra fingers never feed or end it, and a stylus (S Pen, USI) that lands while a finger owns a stroke replaces that stroke.
- Android: add `MobileInkBackgroundView`, the native page paper behind continuous documents. Android previously drew a flat colour, so ruled, grid, dotted and graph paper showed no pattern and imported PDF pages were blank. Patterns match iOS; PDF pages render off the main thread at up to 2048 px, with the iOS dark-mode treatment.
- Android: queue a document load until the drawing engine exists instead of failing it. The engine is created when the TextureView surface becomes available, so reopening a notebook on a slow device left its saved ink unloaded and the canvas read-only. Loads no longer block the UI thread on the GL thread.
- Android: report `onDrawingBegin` coordinates and ink selection bounds in dp, matching iOS points; pixel values attributed strokes to later pages and misplaced selection touch rects.
- Android: discard, instead of committing, strokes that Android 13+ cancels as accidental palm touches (`FLAG_CANCELED`), via a new shared `SkiaDrawingEngine::cancelStroke()`.

## [0.3.16] - 2026-12-18

All additions are opt-in; defaults behave exactly as in 0.3.15.

- Add `smoothingLevel` (`off`, `low`, `medium`, `high`) to the canvases and `NativeInkCanvas`, applied to live input in the shared C++ engine on iOS and Android. `low` is the historical filter and the default. `medium` and `high` adapt to pen speed and keep the live stroke joined to the pen tip; that join becomes the saved stroke's end, so saved ink matches the last frame drawn.
- Add `pageDirection="horizontal"` to `InfiniteInkCanvas`, `ContinuousDocumentCanvas` and `ZoomableInkViewport`: one page at a time with swipe-to-turn and paging snap. Drawing, lasso, erasing, zoom, page add, `scrollToPage`, PDF backgrounds and export use the same document coordinates and saved data as vertical scrolling.
- Add finger double-tap zoom (`doubleTapZoomEnabled`, `doubleTapZoomFactor`) and an imperative `zoomTo(scale | 'fit')` with `getFitScale()`.
- Add `fitPageToWidth` and `onPullPage`, which replace host patches that fit the page width on layout, keep zoom on `scrollToPage`, and add a page when the user pulls past the end.

## [0.3.14] - 2026-11-19

- Render iOS PDF backgrounds in bounded, zoom-aware tiles so detailed vector documents remain legible at higher magnifications.

## [0.3.13] - 2026-11-08

- Support custom ruled spacing from 12 through 60 lines per page for live paper and native export.

## [0.3.12] - 2026-11-08

- Add narrow and extra-narrow lined paper for live drawing and native export, preserving the existing lined-paper spacing.

## [0.3.11] - 2026-11-01

- Clear a cancelled lasso's transient input state so subsequent image and text edits can be recorded and undone.

## [0.3.10] - 2026-11-01

- Improve zoom previews, pen and crayon rendering, selection dragging, and pixel erasing in dense notebooks. iOS prepares sharp zoom tiles in the background and retains cached tiles across viewport changes.
- Add display-only dark paper support and ordered image/ink composition on iOS. Android now preserves the layer-order metadata when opening, editing, and saving these documents.
- Older app versions that do not understand layer-order metadata can open the ink, but may lose image/ink stacking order if they rewrite the note. Existing notes without recorded order keep their legacy ordering.

- Prepare Ganesh contexts and common shader programs on a bounded background queue, then transfer ownership before the first native presentation. Keep loading UI responsive and preserve CPU fallback when preparation fails; closing a canvas settles pending native load callbacks.
- Associate benchmark input samples with their encoded frame and recording session so delayed GPU completion callbacks cannot consume newer input or pollute a restarted recording.

- Decode continuous notebooks once on the iOS background queue and hand prepared geometry to the canvas, avoiding combined-document base64 encoding and main-thread decoding on open.
- Add opt-in native audit reports with independent main-queue heartbeat delays, render timing, and memory counters. Unattended UI tests can set `MOBILE_INK_AUDIT=1`; startup recording begins before native canvas construction; acknowledged gesture windows exclude XCTest accessibility queries without changing timing budgets. Reports contain no drawing or note content.
- Support continuous-document overview rendering down to 25% zoom without truncating later pages at the native drawable limit.
- Collect visible stroke candidates once per tile-render batch, preserving complete cached tiles for subsequent pans instead of scanning the entire notebook for each tile.
- Keep iOS document extent and CPU upload buffers synchronized when a document grows or its crop changes without a Metal drawable-size callback.
- Extend native checks for drawing on new pages, overview live input, partially visible tile reuse, and new strokes received while a dense notebook snapshot is encoded.
- Let continuous-document hosts exclude selected overlay bodies and controls from viewport panning while keeping blank margins available for navigation.

## [0.3.9] - 2026-10-13

- Saving no longer blocks pen input. iOS and Android copy the strokes on the drawing thread and serialize, base64-encode, and wrap the copy on a background thread. Previously the whole document was serialized on the UI (iOS main / Android GL) thread on every autosave, delaying strokes drawn during a save on dense notebooks.
- Added `captureDocument` (and `NativeInkCanvasRef.captureDocument`): continuous canvases capture page payloads natively by partitioning the stroke copy off the UI thread. `ContinuousDocumentCanvas` uses it, so autosave no longer serializes the whole document, passes it through JavaScript and decodes it again (about 68% less background save CPU on a dense 100-page notebook, simulator).
- Superseded saves reject with `DocumentChangedDuringCaptureError`; `isDocumentCaptureSuperseded` lets hosts treat them as retries rather than failures.
- Continuous-document pan and zoom no longer re-render native ink every frame. `resolveDocumentRenderTarget` renders an overscanned crop that is reused until the visible area leaves it, holds the render resolution during a gesture, and settles at the nearest crisp resolution. `ContinuousDocumentCanvas` uses it and no longer re-renders its subtree on each viewport update.
- Added `npm run test:native:snapshot-smoke`, run in CI.

## [0.3.8] - 2026-10-12

- Added continuous document drawing across page boundaries, preserving stroke order, eraser targets, undo/redo, and page-local save/export data.
- Added external edit history for host-owned text and image changes so their undo/redo remains chronological with ink.
- Render visible zoom regions at the required scale and release obsolete render surfaces; avoid retaining old notebooks in native gesture callbacks.
- Correct tap coordinates in centered zoomed viewports and confirm native loads before marking pages ready.
- Added native parsing of the exact selected notebook payload so recovery does not reread a stale local file.
- Ordinary multi-page notebooks no longer acquire inferred PDF page numbers during loading.

## [0.3.7] - 2026-10-02

- Added `capturePreviewOnReassign` to `ContinuousEnginePool` (default `true`). Hosts that don't use page previews can set it to `false` to skip the native render and PNG encode that runs for every captured page when the pool shifts. Page data is still captured.

## [0.3.6] - 2026-10-02

- iOS: selection hit-testing, the selection toolbar and `onInkSelectionChange` now share one bounds helper that rejects non-finite geometry; the event sends `null` bounds instead of NaN. The selection toolbar ignores selection bounds that are not finite. Inverted or overflowing bounds previously produced a NaN frame and terminated the app with `CALayerInvalidGeometry` (seen in production after a pooled page was cleared with a live selection, which 0.3.5 also fixes at the source).
- The podspec now reads its version from `package.json`, so the CocoaPods version and source tag always match the published package.

## [0.3.5] - 2026-10-02

- Fixed a crash when deleting a selection after Undo, Redo or Clear. The selection kept stroke indices from before the history change, and deleting it underflowed a `size_t` and aborted the app with an uncaught `std::length_error`.
- Fixed Delete or Move after Undo acting on strokes the user never selected. Undo, Redo, Clear and loading now drop index-based selection, object-eraser and transform state, and cancel an in-flight selection transform before reverting.
- iOS hides the selection toolbar after Undo, Redo and Clear, so it no longer offers actions on strokes that are gone.
- Added unit tests for `normalizePagePayloadForNativeLoad` covering blank, malformed, and valid native-load payloads (#12).
- Added `npm run test:native:selection-smoke` regression coverage, run in CI.


## [0.3.4] - 2026-08-15

- Added the optional `overlay` prop to `InfiniteInkCanvas`. Host applications
  can render React overlays inside the UI-thread transformed viewport, keeping
  inserted images, text boxes, and other page content synchronized with ink
  during panning and zooming.

## [0.3.3] - 2026-08-14

- Prevented software-keyboard viewport resizes from being treated as orientation changes.
- Added canvas APIs for revealing a page position and adding a page without automatically scrolling, enabling keyboard-safe text editing in host apps.
- Corrected viewport reveal behavior and trailing-page retention.

## [0.3.2] - 2026-07-15

- Smoothed zoomed drawing and erasing: highlighter and marker render as a single constant-width stroked centerline (no more segment seams at high zoom), the pixel eraser defers stroke bookkeeping to pen-up, and the zoomed stroke preview anchors a constant-memory surface to the viewport instead of allocating canvas-times-zoom pixels.
- Exposed `transformNotificationMinIntervalMs` on `InfiniteInkCanvas` so apps can tune how often JS receives viewport transform notifications (default 16ms).
- Documented continuous canvas positioning.
- Fixed the podspec source tag to match the repository's v-prefixed release tags.

## [0.3.1] - 2026-05-20

- Added crisp settled zoom rendering with scale-aware native drawables and cached stroke tiles.
- Stabilized zoom viewport math so drawing coordinates stay aligned through fast zoom and pan cycles.
- Capped high-zoom native drawable scale to keep Apple Pencil drawing responsive at deep zoom levels.
- Improved large PDF notebook behavior, page background windowing, and selection gesture exclusion regions.
- Fixed an iOS drawable resize recursion that could crash dev builds on launch.

## [0.3.0] - 2026-05-15

- Added the Android native ink renderer with Skia Ganesh GPU rendering and React Native view integration.
- Brought continuous multi-page notebooks to Android, including pooled native canvas activation, page preview overlays while engines mount, and saved notebook reload in the example app.
- Added Android PDF background loading, notebook serialization support, and native smoke coverage.
- Documented Android setup and parity status for the example app and package consumers.

## [0.2.0] - 2026-05-12

- Defaulted the iOS renderer to the Ganesh/Metal path while keeping CPU selectable for A/B comparison and fallback.
- Added on-device benchmark tooling for replayed strokes, manual notebook recordings, scroll sampling, multi-page suites, eraser, selection, and tool coverage.
- Matched Ganesh output colors to the CPU path for highlighter, selection chrome, and other tool colors.

## [0.1.0] - 2026-05-07

Initial public release.

- Added `NativeInkCanvas`, the low-level native Skia/Metal drawing surface for React Native.
- Added `ZoomableInkViewport` for pinch zoom, focal-point zoom, momentum scroll, and Pencil/finger gesture routing.
- Added `ContinuousEnginePool` for fixed-pool native canvas reuse in continuous notebooks.
- Added `InfiniteInkCanvas`, a reusable continuous notebook shell with page growth, serialization, and local save/reload support.
- Added native iOS bridge helpers for page export, notebook parsing, and continuous-window compose/decompose.
- Added an Expo dev-client example app for trying the engine outside MathNotes.
