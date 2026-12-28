# Architecture

`@mathnotes/mobile-ink` is organized around one idea: keep native drawing engines stable and move page assignment around them, instead of mounting and destroying heavy native canvases while the user scrolls.

```mermaid
flowchart TD
  A[React Native app] --> B[InfiniteInkCanvas]
  B --> C[ZoomableInkViewport]
  B --> D[ContinuousEnginePool]
  D --> E[NativeInkCanvas x 3]
  E --> F[MobileInkCanvasViewManager]
  F --> G[iOS MobileInkCanvasView]
  F --> H[Android MobileInkCanvasView]
  G --> I[C++ SkiaDrawingEngine]
  H --> I
  I --> J[Strokes, selection, eraser]
  B --> K[NotebookPage data]
  K --> A
```

### How a stroke reaches the screen on iOS

1. The TypeScript components handle gestures and decide which page each `NativeInkCanvas` shows.
2. `MobileInkCanvasViewManager` connects the React Native view to `MobileInkCanvasView`, a native `MTKView` that draws with Metal.
3. The C++ `SkiaDrawingEngine` draws and edits the strokes. React Native Skia supplies the native libraries and headers. The ink surface uses Skia directly, without a React `<Canvas>`.

Saving and exporting take separate paths. `DrawingSerialization` handles the drawing data that the app can store and reload. For PDF export, `src/pdfExport.ts` calls the native `MobileInkPdfExport` module.

## Layers

### React Native primitives

- `NativeInkCanvas` wraps the native view and bridge commands.
- `ZoomableInkViewport` owns pinch zoom, focal-point math, momentum scroll, bounds, and Pencil/finger gesture routing.
- `ContinuousEnginePool` keeps a fixed number of native canvases mounted and reassigns them to pages.
- `InfiniteInkCanvas` composes the viewport and pool into a generic continuous notebook shell.

### Native bridges

- iOS `MobileInkCanvasView` is the Metal-backed native drawing surface.
- Android `MobileInkCanvasView` uses a `TextureView` to display output from the shared C++ engine.
- `MobileInkCanvasViewManager` exposes React Native props and commands on both platforms.
- `MobileInkBridge` exposes iOS helpers that are not tied to a single view, including notebook parsing and continuous-window compose/decompose.
- `MobileInkModule` exposes Android promise-based drawing persistence and batch export helpers.
- `MobileInkBackgroundView` renders generic page backgrounds on iOS; Android backgrounds are rendered by the shared Skia engine inside the canvas.

### C++ Skia engine

The C++ layer owns high-frequency drawing behavior: active stroke rendering, path rendering, erasing, stroke splitting, selection, serialization, and batch export. Keeping this logic below the JS bridge is what makes Pencil latency and page-scale notebooks practical.

## Continuous Canvas Model

`InfiniteInkCanvas` keeps one trailing blank page after the last page with content. When the user writes on the trailing blank page, the package appends one new blank page. It does not preallocate a long stack of blank pages.

`ContinuousEnginePool` defaults to three engines. During viewport movement, the transform stays on the UI thread. When motion settles, the pool assigns engines around the settled page. Dirty pages are serialized before a pooled engine is reused for another page.

Virtualizing native canvases the way a list virtualizes rows does not work here: creating and destroying GPU contexts mid-scroll contends with the thread presenting frames, so every page crossing becomes a stutter. Pooling a fixed set of engines and moving page assignment between them is what keeps allocations flat during long-document scrolling. [Four Engines in Nine Months](https://medium.com/@markmiller0470/four-engines-in-nine-months-what-it-actually-takes-to-build-a-performant-notebook-app-8cc3f6cf9bfc) walks through the approaches that failed first and the settle-handoff behavior that hides engine load time.

## Serialization

A `SerializedNotebookData` payload is plain JSON:

```ts
type SerializedNotebookData = {
  version: '1.0';
  pages: NotebookPage[];
  originalCanvasWidth?: number;
};
```

Consumers own storage and decide how serialized notebook payloads move through their app.

## Native Memory Lifecycle

The pool reuses native views for page changes. Heavy native state is released only on final unmount through `releaseEngine` where the platform needs explicit teardown, which prevents scroll-driven native-view churn and keeps allocations flat during repeated page crossing.

### iOS drawable acquisition

`MobileInkFrameAcquisition` obtains `CAMetalLayer.nextDrawable()` on a serial queue. That call can wait for the presentation pool; it must not block UIKit touch handling. Rendering and engine mutation remain on the main thread, with one acquisition/encoding in flight until command-buffer submission. Metal's drawable pool bounds submitted GPU work while the next frame is acquired. Changes made while acquisition is pending are coalesced into the next frame. The view owns its on-demand scheduling and synchronizes the backing layer's drawable size before acquisition. A detached or resized view discards an obsolete drawable and retries while visible; release cancels pending delivery. GPU submission errors switch subsequent frames to the CPU renderer, retaining the old GPU context until its engine resources are destroyed.

Native timing reports include acquisition wait in `renderMs`, so moving the wait off the input thread does not conceal late frames. `npm run test:native:frame-acquisition-smoke` checks responsiveness during a blocked provider, the in-flight limit, empty results, cancellation, and reuse. Native app interaction audits exercise drawing through autosave, pan/zoom, and view release with a dense notebook.

### Display appearance

`displayAppearance` defaults to `light`. Dark paper adapts ink at presentation,
using HSL lightness inversion in linear RGB and a charcoal black point. Stored
paints, page payloads, and export renderers keep authored colors. The native
filter composes with the existing display channel-order filter, so it adds no
compositing layer and leaves tile contents reusable across theme changes.
`resolveInkDisplayAppearance` keeps document paper and ink in authored appearance
when a newer JavaScript bundle runs on an older native binary. Controls can
continue following the app theme independently.

`inkDisplayColor` applies the same transform to app text and pen swatches.
`@mathnotes/mobile-ink/display-image` provides `InkDisplayImage` for rendered
diagrams; photos retain their authored appearance. Its shader matches native
ink, retains alpha, and sizes on the UI thread during resizing. This separate
entry avoids loading the Skia image UI in serialization-only consumers.
`test:native:display-appearance-smoke` compares native and shader pixels.
Apps pass display appearance explicitly to document overlays; offscreen exports
use authored appearance. The iOS paper export path ignores display appearance.
