# API Reference

This is the V1 public API surface. The package provides the ink engine and generic continuous canvas primitives. Host apps bring their own surrounding UI, persistence model, and file lifecycle.

## `InfiniteInkCanvas`

High-level continuous notebook component.

```tsx
<InfiniteInkCanvas
  ref={canvasRef}
  style={{ flex: 1 }}
  toolState={toolState}
  backgroundType="plain"
  fingerDrawingEnabled={false}
/>
```

### Props

- `toolState`: current tool, width, color, and eraser mode. An optional `tip` (`'round'` or `'chisel'`) selects the highlighter nib; it defaults to `'round'` and other tools ignore it. Chisel strokes are stored with the tool type `highlighter-chisel`, so each stroke keeps its nib and existing notebooks stay round. An optional `evenWidth` (default `false`) makes the pen ignore pressure and tilt; its strokes are stored as ordinary `pen` strokes of constant width and opacity.
- `fingerDrawingEnabled`: when `false`, Apple Pencil draws and fingers navigate. When `true`, a finger can draw and navigation uses two-finger gestures.
- `backgroundType`: generic page background, for example `plain`, `grid`, `lined`, `dotted`, `graph`, or `pdf`.
- `pdfBackgroundBaseUri`: base URI used when `backgroundType="pdf"`.
- `initialData`: serialized notebook payload to load at mount.
- `initialPageCount`: number of blank pages to create when no initial data is provided. The default is `1`.
- `pageWidth` / `pageHeight`: logical page size.
- `minScale` / `maxScale`: viewport zoom bounds.
- `smoothingLevel`: live ink stabilization, `"off"`, `"low"`, `"medium"` or `"high"`. The default `"low"` is the historical filter. `"off"` keeps raw positions. `"medium"` and `"high"` stabilize slow, shaky movement more than fast movement and draw a transient segment from the smoothed stroke to the pen tip; when the pen lifts that segment becomes the stroke's end, so the saved stroke matches the last frame drawn. A change applies from the next stroke. Pressure and tilt filtering are the same at every level; erasing and lasso input are never smoothed.
- `pageDirection`: `"vertical"` (default) scrolls continuously. `"horizontal"` shows one page at a time and turns pages with a left/right swipe (one finger in Pencil mode, two fingers in finger-drawing mode). A swipe turns while the page fits the viewport width; zoom in to pan within a page. Pages above and below the shown page are masked and cannot be drawn on. Document coordinates, saved data, overlays, selection and export are identical in both modes. A lasso selection moved or resized in horizontal mode stops at the edge of its page; in vertical mode it can cross page seams but stops at the edge of the document.
- `doubleTapZoomEnabled`: when `true`, a finger double tap returns to fit when zoomed and otherwise zooms in by `doubleTapZoomFactor` (default `2`) centered on the tap. It never fires for Apple Pencil, during ink input, on blocked overlay regions, or in finger-drawing mode. Content taps then wait for the double-tap window (about 260 ms).
- `fitPageToWidth`: when `true`, a landscape viewport wider than the page fits the page width on first layout and rotation, and stays fitted when only its width changes while at fit (Split View, Stage Manager, a side pane opening or closing); a viewport zoomed away from fit keeps its scale. `scrollToPage` keeps the current zoom. Defaults to `false`.
- `onPullPage()`: called when the user drags deliberately past the end of the last page, or swipes past the last page in horizontal mode, to ask for another page. `ContinuousDocumentCanvas` stops appending a page automatically after drawing on the last page when this is provided.
- `pageBackgroundType(page, index)`: background of one page (`ContinuousDocumentCanvas` only), usually derived from `page.paperType`, a host-defined string kept with the page. Defaults to `backgroundType` for every page. Keep the function stable between renders.
- `onMultiFingerDoubleTap(fingers)`: two or three fingers double tapped the document (`ContinuousDocumentCanvas` only). It never fires for a pinch, a scroll, a page turn, resting fingers or while a stylus is writing, and adds no delay to other gestures. In finger-drawing mode the taps leave no ink. Off when omitted.
- `annotationsHidden`: when `true` (`ContinuousDocumentCanvas` only), only the page paper or PDF page shows. Ink, images, text and the host `overlay` are hidden, and every editing input is ignored: Pencil and finger drawing, content taps, overlay touch exclusion, Pencil double-tap and pull-to-add-page. Pan, zoom, double-tap zoom and page turns keep working, in both page directions. The document data, autosave and export are unchanged. Defaults to `false`.
- `showPageLabels`: whether the generic example-style page number labels render.
- `windowPageBreaks` (`ContinuousDocumentCanvas`): when `true`, page dividers mount only near the visible page instead of one native view per page. The range covers the whole window at `minScale` plus four pages each way. Defaults to `false`.
- `overlay`: optional app-owned React content rendered inside the UI-thread
  transformed viewport. Use this for images, text boxes, or other overlays
  that must stay synchronized with ink during panning and zooming.
- `onDrawingChange(pageId)`: called when a page becomes dirty.
- `onCurrentPageChange(pageIndex)`: called when the settled/current page changes. In horizontal paging it reports the shown page after every page turn.
- `onPagesChange(pages)`: called when page growth or trimming changes the page array.
- `onSelectionChange(pageId, count, bounds)`: native selection event by page, with page-relative bounds in document points on both platforms (`null` and a count of 0 when the selection clears). Hosts that draw their own selection actions (`nativeSelectionToolbarHidden`) place them from these bounds.
- `onMotionStateChange(isMoving)`: viewport gesture/momentum state.
- `onPencilDoubleTap(event)`: Apple Pencil double-tap callback on iOS.

### Ref

```ts
type InfiniteInkCanvasRef = {
  getNotebookData(): Promise<SerializedNotebookData>;
  loadNotebookData(data: SerializedNotebookData | string): Promise<void>;
  addPage(): Promise<void>;
  undo(): void;
  redo(): void;
  clearCurrentPage(): void;
  setTool(toolState: ContinuousEnginePoolToolState): void;
  resetViewport(animated?: boolean): void;
  getCurrentPageIndex(): number;
  scrollToPage(pageIndex: number, animated?: boolean): void;
  revealPagePosition(pageIndex: number, pageY: number, animated?: boolean): void;
  zoomTo(scale: number | 'fit', options?: { animated?: boolean }): void;
  getFitScale(): number;
};
```

`scrollToPage` turns to the page with the swipe animation in horizontal paging. `zoomTo` clamps to `minScale`/`maxScale`, keeps the content at the viewport center in place, and is animated by default; use it for preset zoom levels.

`ContinuousDocumentCanvas` accepts the same props and ref methods.

### Host-owned selection actions

These `ContinuousDocumentCanvas` additions are opt-in; without them the canvas behaves as before.

- `nativeSelectionToolbarHidden`: hides the built-in iOS Copy/Paste/Delete bar so the host can draw its own (Android has no built-in bar).
- `persistentOverlay`: non-interactive React content above the ink, in document coordinates, that stays visible while `annotationsHidden` is on (for example search highlights over PDF text).
- `copySelection()`, `pasteSelection()`, `deleteSelection()`: the built-in bar's actions. Copy uses the engine clipboard, which only `pasteSelection` reads.
- `getSelectionImage({ scale?, padding?, background? })`: renders only the selected strokes, in authored colors (never the dark-paper presentation), to `{ uri, x, y, width, height }`: a `data:image/png;base64` URI and the rect it covers in document points (y from the top of the first page). `scale` is output pixels per point (default `2`, at most `8`; images are capped at 4096 px per side), `padding` adds points of margin, and `background` is `"transparent"` (default) or `"#RRGGBB"`. Resolves `null` without a selection.

`addPage()` moves to the existing trailing blank page. It does not create arbitrary blank pages, because the continuous notebook invariant is exactly one blank page after the last content page. In `ContinuousDocumentCanvas`, `addPage({ force, paperType })` can append any page: a new page takes the paper of the last one, a `paperType` string sets another, and `null` means the document's own background.

## `NativeInkCanvas`

Low-level native drawing surface. Use this if you are building your own page model or viewport.

Important ref methods:

- `setTool(toolType, width, color, eraserMode)`
- `getBase64Data()`
- `loadBase64Data(base64String)`
- `getBase64PngData(scale?)`
- `getBase64JpegData(scale?, compression?)`
- `undo()` / `redo()` / `clear()`
- `performCopy()` / `performPaste()` / `performDelete()`
- `releaseEngine()`

Props: `selectionConfinement` keeps a moved, resized or pasted lasso selection on the canvas (`"canvas"`) or on its page (`"page"`, with `selectionConfinementPageCount` equal pages splitting the canvas height). With `"page"`, pastes land on `selectionConfinementPage` (the page the host shows) at the copy's spot on its page, or on the page the copy came from when it is `-1` (the default). A paste that would cross the area's edge moves inside it and shrinks to fit when larger. The default `"none"` leaves selections unconfined. `ContinuousDocumentCanvas` sets these itself: `"page"` with the shown page in horizontal paging, `"canvas"` in vertical scrolling.

## `ZoomableInkViewport`

Reusable viewport with the MathNotes gesture behavior: focal-point pinch zoom, momentum pan, bounds clamping, horizontal snugness, and Pencil/finger routing.

Use it when your app wants the production viewport without `InfiniteInkCanvas`'s page model.

Opt-in props: `pageDirection`, `pageHeight`, `pageCount`, `onPageIndexChange` and `pageBackdropColor` for horizontal paging of vertically stacked pages; `doubleTapZoomEnabled` and `doubleTapZoomFactor`; `fitContentToWidth`; `onPullPage`; and `onMultiFingerDoubleTap`. Ref methods `zoomTo`, `getFitScale`, `getPageIndex` and `setInkInputActive` complement `setTransform`, which accepts an optional `pageIndex` in horizontal paging.

## `ContinuousEnginePool`

Fixed native-engine pool. It is lower level than `InfiniteInkCanvas` and expects the host app to provide page assignments, dirty-page persistence, and tool routing.

The pool is useful when you already own a custom continuous notebook implementation and only want the no-mount-churn native engine management.

## Data Types

The central page payload is:

```ts
type NotebookPage = {
  id: string;
  title: string;
  data?: string;
  rotation: number;
  textBoxes?: InkTextBox[];
  insertedElements?: InsertedElement[];
  pdfPageNumber?: number;
};
```

Native stroke data lives in `page.data`. Apps may store their own text boxes, inserted elements, graph state, and metadata on the page object.
