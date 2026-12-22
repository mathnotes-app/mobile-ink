import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { PixelRatio, Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { NativeInkCanvas, type NativeInkCanvasRef } from '../NativeInkCanvas';
import ZoomableInkViewport, { type ZoomableInkViewportRef, type TouchExclusionRect } from '../ZoomableInkViewport';
import { waitForNextFrame } from '../continuous-engine-pool/helpers';
import type { NativeSelectionImage, NativeSelectionImageOptions, NotebookPage, SerializedNotebookData } from '../types';
import type { InfiniteInkCanvasProps, InfiniteInkCanvasRef, InfiniteInkViewportTransform } from './types';
import { DEFAULT_CONTENT_PADDING, DEFAULT_PAGE_HEIGHT, DEFAULT_PAGE_WIDTH } from './constants';
import { clonePage, getVisiblePageIndex, parseNotebookData } from './notebookPages';
import { createBlankPage, BLANK_PAGE_PAYLOAD, pageHasContent, pageHasPdfBackground } from '../utils/pageGrowth';
import { getRevealTranslateY, getRevealTargetScreenY } from '../utils/viewportTransform';
import { pageTopTranslateY } from '../zoomable-ink-viewport/pagedNavigation';
import { nextDocumentPrewarmTarget, resolveDocumentRenderTarget, type DocumentRenderTarget } from '../utils/documentRenderTarget';
import { computeDataSignature } from '../utils/dataSignature';
import { PageBackgrounds, PageBreaks, pageBreakRange } from './PageStack';
import { selectionBoundsToTouchRect } from './selectionTouchRects';
import { backdropColor, styles } from './styles';
import { useInkInputSuppression } from '../zoomable-ink-viewport/useInkInputSuppression';
import { nativeToolType } from '../utils/highlighterTip';


export type ContinuousDocumentCanvasRef = InfiniteInkCanvasRef & {
  recordExternalEdit: (before: string, after: string) => Promise<boolean>;
  reserveLayerOrder: () => Promise<number>;
  /** Whether undo and redo have anything to act on, external edits included. */
  getHistoryState: () => Promise<{ canUndo: boolean; canRedo: boolean }>;
  /** Copies the lasso selection to the engine clipboard used by pasteSelection. */
  copySelection: () => void;
  pasteSelection: () => void;
  deleteSelection: () => void;
  /**
   * The selected strokes as a PNG in authored colors, with the rendered
   * rect in document points (y counts from the top of the first page), or
   * null without a selection.
   */
  getSelectionImage: (options?: NativeSelectionImageOptions) => Promise<NativeSelectionImage | null>;
};
export type ContinuousDocumentCanvasProps = InfiniteInkCanvasProps & {
  /** Apply this host-owned overlay patch after a native undo/redo. */
  onExternalEdit?: (payload: string) => void;
  /** Host overlay bodies/handles, in unscaled viewport-content coordinates. */
  blockedTouchRects?: TouchExclusionRect[];
  /** Called after the corresponding ink/overlay update has been delivered. */
  onHistoryAction?: (action: "undo" | "redo") => void;
  /** A normal ink or eraser gesture completed, excluding cancelled gestures and history. */
  onStrokeEnd?: (tool: string) => void;
  documentImageLayersJSON?: string;
  /** iOS: hide the built-in Copy/Paste/Delete bar when the host draws its own. */
  nativeSelectionToolbarHidden?: boolean;
  /**
   * Non-interactive content above the ink in document coordinates that stays
   * visible while annotations are hidden (for example search highlights).
   */
  persistentOverlay?: React.ReactNode;
  /**
   * Paper of one page, as a background type. Defaults to `backgroundType` for
   * every page. Keep the function stable: a new one redraws every page.
   */
  pageBackgroundType?: (page: NotebookPage, pageIndex: number) => string;
  /**
   * Two or three fingers double tapped the document (in most note apps, undo
   * and redo). Never fires for a pinch, a scroll, a page turn or while a
   * stylus is writing. In finger-drawing mode the taps leave no ink. When
   * omitted, nothing is recognized and touch handling is unchanged.
   */
  onMultiFingerDoubleTap?: (fingers: 2 | 3) => void;
  /**
   * Mount page dividers only near the visible page instead of one native view
   * per page. Long documents then keep a small view tree, which the system
   * walks on focus and accessibility updates. Defaults to false.
   */
  windowPageBreaks?: boolean;
};

/**
 * A save was superseded: ink or pages changed while it captured. Nothing is
 * wrong with the document; the change that superseded it should save again.
 */
export class DocumentChangedDuringCaptureError extends Error {
  constructor() {
    super('Document changed during capture; retry saving its current state');
    this.name = 'DocumentChangedDuringCaptureError';
  }
}

/** Checks by name so it also holds when Error subclasses are transpiled. */
export const isDocumentCaptureSuperseded = (error: unknown): boolean =>
  error instanceof Error && error.name === 'DocumentChangedDuringCaptureError';

// Page payloads retain whole crossing strokes and global drawing order. All
// pages are captured together; committing a dirty subset would corrupt order.
export const ContinuousDocumentCanvas = forwardRef<ContinuousDocumentCanvasRef, ContinuousDocumentCanvasProps>(function ContinuousDocumentCanvas(props, ref) {
  const { pageWidth = DEFAULT_PAGE_WIDTH, pageHeight = DEFAULT_PAGE_HEIGHT,
    contentPadding = DEFAULT_CONTENT_PADDING, toolState } = props;
  const originalWidth = useRef(pageWidth);
  const [pages, setPages] = useState<NotebookPage[]>(() => {
    const initial = parseNotebookData(props.initialData);
    originalWidth.current = initial?.originalCanvasWidth ?? pageWidth;
    return initial?.pages.length ? initial.pages.map(clonePage)
      : Array.from({ length: Math.max(1, props.initialPageCount ?? 2) }, (_, i) => createBlankPage(i));
  });
  const pagesRef = useRef(pages);
  const canvas = useRef<NativeInkCanvasRef>(null);
  const viewport = useRef<ZoomableInkViewportRef>(null);
  const callbacks = useRef(props); callbacks.current = props;
  const ready = useRef(false);
  const [inputReady, setInputReady] = useState(false);
  const [installedImageLayers, setInstalledImageLayers] = useState<string | null>(null);
  const initializing = useRef(false);
  const mounted = useRef(true);
  const currentPage = useRef(0);
  const drawingPage = useRef(0);
  const revision = useRef(0);
  const captured = useRef<{ revision: number; data: SerializedNotebookData } | null>(null);
  const appendAfterStroke = useRef(false);
  const dirtyPages = useRef(new Set<string>());
  const [visiblePage, setVisiblePage] = useState(0);
  const { height: windowHeight } = useWindowDimensions();
  // Viewport updates arrive every frame; only a changed render target may
  // re-render this tree or the native surface (see resolveDocumentRenderTarget).
  const transformRef = useRef<InfiniteInkViewportTransform | null>(null);
  const isMoving = useRef(false);
  const [viewportMotionActive, setViewportMotionActive] = useState(false);
  const renderLayout = useCallback(() => ({ pageWidth, pageHeight, pageCount: pagesRef.current.length, contentPadding }),
    [contentPadding, pageHeight, pageWidth]);
  const [renderTarget, setRenderTarget] = useState<DocumentRenderTarget>(
    () => resolveDocumentRenderTarget(null, null, renderLayout(), false));
  const renderTargetRef = useRef(renderTarget);
  renderTargetRef.current = renderTarget;
  const [zoomPreparationTarget, setZoomPreparationTarget] = useState<(DocumentRenderTarget & { prefetch?: boolean }) | null>(null);
  const prewarmTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [selectionRects, setSelectionRects] = useState<TouchExclusionRect[]>([]);
  const blockedTouchRects = useMemo(() => [...selectionRects, ...(props.blockedTouchRects ?? [])],
    [props.blockedTouchRects, selectionRects]);
  const documentHeight = pages.length * pageHeight;
  const breakRange = useMemo(() => props.windowPageBreaks ? pageBreakRange({ visiblePageIndex: visiblePage,
    pageCount: pages.length, pageHeight, viewportHeight: windowHeight, minScale: props.minScale ?? 1 }) : undefined,
  [pageHeight, pages.length, props.minScale, props.windowPageBreaks, visiblePage, windowHeight]);
  const overlayInteractive = ['select', 'text', 'insert'].includes(toolState.toolType);
  const density = PixelRatio.get();
  const report = useCallback((error: unknown) => {
    const failure = error instanceof Error ? error : new Error(String(error));
    console.error('[ContinuousDocumentCanvas]', failure);
    callbacks.current.onError?.(failure);
  }, []);
  const replacePages = useCallback((next: NotebookPage[]) => {
    pagesRef.current = next;
    setPages(next);
    callbacks.current.onPagesChange?.(next);
  }, []);
  const applyTool = useCallback(() => {
    const tool = callbacks.current.toolState;
    canvas.current?.setTool(nativeToolType(tool.toolType, tool.tip, tool.evenWidth), tool.width, tool.color, tool.eraserMode);
  }, []);
  useEffect(() => { if (ready.current) applyTool(); }, [toolState, applyTool]);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; ready.current = false; revision.current++; };
  }, []);

  const load = useCallback(async (data: SerializedNotebookData | string) => {
    if (initializing.current) throw new Error('Document load is already in progress');
    const parsed = parseNotebookData(data);
    if (!parsed?.pages.length) throw new Error('Cannot load a document without pages');
    const next = parsed.pages.map(clonePage);
    initializing.current = true;
    ready.current = false;
    setInputReady(false);
    try {
      // Compose before altering the mounted document; malformed data cannot
      // replace a good notebook with blank ink.
      const pagePayloads = next.map(p => p.data ?? BLANK_PAGE_PAYLOAD);
      if (!mounted.current || !canvas.current) throw new Error('Document canvas was unmounted');
      let loaded = false;
      for (let attempt = 0; attempt < 90 && !loaded; attempt++) {
        if (!mounted.current || !canvas.current) throw new Error('Document canvas was unmounted');
        loaded = await canvas.current.loadDocument(pagePayloads, pageHeight * density);
        if (!loaded) await waitForNextFrame();
      }
      if (!loaded) throw new Error('Native document load failed');
      if (!mounted.current) throw new Error('Document canvas was unmounted');
      revision.current++;
      originalWidth.current = parsed.originalCanvasWidth ?? pageWidth;
      dirtyPages.current.clear();
      appendAfterStroke.current = false;
      replacePages(next);
      captured.current = { revision: revision.current, data: { version: '1.0', pages: next, originalCanvasWidth: originalWidth.current } };
      currentPage.current = Math.min(currentPage.current, next.length - 1);
      ready.current = true;
      setInputReady(true);
      applyTool();
    } catch (error) {
      // A native failure may follow partial canvas replacement. Keep input
      // and persistence blocked until a confirmed load restores consistency.
      ready.current = false;
      if (mounted.current) setInputReady(false);
      throw error;
    } finally { initializing.current = false; }
  }, [applyTool, density, pageHeight, pageWidth, replacePages]);
  const onReady = useCallback(() => {
    if (ready.current || initializing.current) return;
    void load({ version: "1.0", pages: pagesRef.current, originalCanvasWidth: originalWidth.current })
      .then(() => callbacks.current.onReady?.()).catch(report);
  }, [load, report]);
  const capture = useCallback(async (): Promise<SerializedNotebookData> => {
    const native = canvas.current;
    if (!ready.current || !native) throw new Error('Document is not ready to save');
    const version = revision.current;
    if (captured.current?.revision === version) {
      const snapshot = captured.current.data;
      return { ...snapshot, pages: snapshot.pages.map(page => ({ ...page })) };
    }
    const source = pagesRef.current;
    const partitions = await native.captureDocument(source.length, pageHeight * density);
    if (!mounted.current || !ready.current || native !== canvas.current || version !== revision.current || source !== pagesRef.current)
      throw new DocumentChangedDuringCaptureError();
    if (partitions.length !== source.length) throw new Error('Incomplete document partition');
    const capturedPages = source.map((page, i) => ({ ...page, data: partitions[i], dataSignature: computeDataSignature(partitions[i]),
      previewUri: undefined, previewDataSignature: undefined }));
    const data: SerializedNotebookData = { version: '1.0', pages: capturedPages, originalCanvasWidth: originalWidth.current };
    captured.current = { revision: version, data };
    return { ...data, pages: data.pages.map(page => ({ ...page })) };
  }, [density, pageHeight]);
  const horizontal = props.pageDirection === 'horizontal';
  const hidden = props.annotationsHidden === true;
  // Viewport-driven updates report only changes. An explicit scrollToPage
  // always reports, because hosts reset their own page after reloads.
  const showPage = useCallback((index: number, always = false) => {
    if (!always && index === currentPage.current) return;
    currentPage.current = index; setVisiblePage(index);
    callbacks.current.onCurrentPageChange?.(index);
  }, []);
  const showViewportPage = useCallback((index: number) => showPage(index), [showPage]);
  const scrollToPage = useCallback((index: number, animated = true) => {
    const bounded = Math.max(0, Math.min(pagesRef.current.length - 1, index));
    showPage(bounded, true);
    const current = viewport.current?.getTransform();
    if (callbacks.current.fitPageToWidth) {
      // Keep the zoom and place the page top at the padded top edge.
      const scale = current?.scale ?? 1;
      viewport.current?.setTransform({ scale, translateX: 0, pageIndex: bounded, animated,
        translateY: pageTopTranslateY(scale, current?.containerHeight ?? 0, contentPadding, bounded, pageHeight) });
      return;
    }
    viewport.current?.setTransform({ scale: 1, translateX: 0, translateY: -(bounded * pageHeight + contentPadding),
      pageIndex: bounded, animated });
  }, [contentPadding, pageHeight, showPage]);
  const addPage = useCallback(async (options?: { force?: boolean; scroll?: boolean; paperType?: string | null }) => {
    if (!ready.current) throw new Error('Document is not ready to add a page');
    const last = pagesRef.current[pagesRef.current.length - 1];
    if (!options?.force && last && !pageHasContent(last, dirtyPages.current)) {
      if (options?.scroll !== false) scrollToPage(pagesRef.current.length - 1);
      return;
    }
    const paperType = options?.paperType === undefined ? last?.paperType : options.paperType ?? undefined;
    const next = [...pagesRef.current, createBlankPage(pagesRef.current.length, paperType)];
    revision.current++;
    replacePages(next);
    if (options?.scroll !== false) scrollToPage(next.length - 1);
  }, [replacePages, scrollToPage]);
  useImperativeHandle(ref, () => ({
    getNotebookData: capture, loadNotebookData: load, addPage,
    recordExternalEdit: (before, after) => ready.current && canvas.current
      ? canvas.current.recordExternalEdit(before, after) : Promise.resolve(false),
    reserveLayerOrder: () => ready.current && canvas.current
      ? canvas.current.reserveLayerOrder() : Promise.reject(new Error('Document canvas is not ready')),
    getHistoryState: () => ready.current && canvas.current
      ? canvas.current.getHistoryState() : Promise.resolve({ canUndo: false, canRedo: false }),
    copySelection: () => { if (ready.current) canvas.current?.performCopy(); },
    pasteSelection: () => { if (ready.current) canvas.current?.performPaste(); },
    deleteSelection: () => { if (ready.current) canvas.current?.performDelete(); },
    getSelectionImage: options => ready.current && canvas.current
      ? canvas.current.getSelectionImage(options) : Promise.reject(new Error('Document canvas is not ready')),
    undo: () => { if (ready.current) canvas.current?.undo(); },
    redo: () => { if (ready.current) canvas.current?.redo(); },
    clearCurrentPage: () => { if (ready.current) canvas.current?.clearDocumentPage(currentPage.current, pageHeight * density); },
    setTool: tool => canvas.current?.setTool(nativeToolType(tool.toolType, tool.tip, tool.evenWidth), tool.width, tool.color, tool.eraserMode),
    getCurrentPageIndex: () => currentPage.current,
    resetViewport: (animated = true) => animated ? viewport.current?.resetZoomAnimated() : viewport.current?.resetZoom(),
    scrollToPage,
    revealPagePosition: (index, y, animated = true) => {
      const t = viewport.current?.getTransform();
      if (!t) return;
      const bounded = Math.max(0, Math.min(pagesRef.current.length - 1, index));
      viewport.current?.setTransform({ translateY: getRevealTranslateY(contentPadding + bounded * pageHeight + y,
        getRevealTargetScreenY(t.containerHeight), t.scale, t.containerHeight), pageIndex: bounded, animated });
    },
    zoomTo: (scale, options) => viewport.current?.zoomTo(scale, options),
    getFitScale: () => viewport.current?.getFitScale() ?? 1,
    startBenchmarkRecording: async options => {
      if (!canvas.current?.startBenchmarkRecording) throw new Error('Native recorder unavailable');
      return canvas.current.startBenchmarkRecording(options);
    },
    stopBenchmarkRecording: async () => {
      if (!canvas.current?.stopBenchmarkRecording) throw new Error('Native recorder unavailable');
      return canvas.current.stopBenchmarkRecording();
    },
  }), [addPage, capture, contentPadding, density, load, pageHeight, scrollToPage]);
  const updateRenderTarget = useCallback(() => {
    const layout = renderLayout();
    setRenderTarget(previous => resolveDocumentRenderTarget(previous, transformRef.current, layout, isMoving.current));
  }, [renderLayout]);
  useEffect(updateRenderTarget, [pages.length, updateRenderTarget]);
  const schedulePrewarm = useCallback(() => {
    if (prewarmTimer.current) clearTimeout(prewarmTimer.current);
    if (!inputReady || isMoving.current || Platform.OS !== 'ios' || props.renderBackend === 'cpu') return;
    prewarmTimer.current = setTimeout(() => {
      prewarmTimer.current = null;
      if (isMoving.current) return;
      const candidate = nextDocumentPrewarmTarget(renderTargetRef.current, transformRef.current, renderLayout());
      if (candidate) setZoomPreparationTarget({ ...candidate, prefetch: true });
    }, 700);
  }, [inputReady, props.renderBackend, renderLayout]);
  useEffect(() => {
    if (!viewportMotionActive) schedulePrewarm();
    return () => { if (prewarmTimer.current) clearTimeout(prewarmTimer.current); };
  }, [viewportMotionActive, renderTarget, pages.length, schedulePrewarm]);
  const onMotionStateChange = useCallback((moving: boolean) => {
    isMoving.current = moving;
    setViewportMotionActive(moving);
    updateRenderTarget();
    callbacks.current.onMotionStateChange?.(moving);
  }, [updateRenderTarget]);
  const onTransform = useCallback((next: InfiniteInkViewportTransform) => {
    transformRef.current = next;
    updateRenderTarget();
    if (isMoving.current && Platform.OS === 'ios' && props.renderBackend !== 'cpu') {
      // Preparing the visible area plus a modest margin gets sharp pixels
      // ready sooner while retaining room for small pans.
      const layout = { ...renderLayout(), overscanFraction: 0.15 };
      const target = resolveDocumentRenderTarget(null, next, layout, false);
      // Lower-resolution tiles cannot improve a surface that is already
      // sharper. Stop obsolete preparation as the pinch reverses.
      if (target.renderScale > renderTargetRef.current.renderScale) {
        setZoomPreparationTarget(previous => resolveDocumentRenderTarget(previous?.prefetch ? null : previous, next, layout, false));
      } else {
        setZoomPreparationTarget(null);
      }
    }
    // Horizontal paging reports its page directly; the viewport center can
    // sit in a masked neighbor when a page is shorter than the viewport.
    if (!horizontal) showPage(getVisiblePageIndex(next, pageHeight, pagesRef.current.length, contentPadding));
    callbacks.current.onTransformChange?.(next);
  }, [contentPadding, horizontal, pageHeight, props.renderBackend, renderLayout, showPage, updateRenderTarget]);
  const setInkInputActive = useInkInputSuppression(viewport);
  const onMultiFingerDoubleTap = useCallback((fingers: 2 | 3) => {
    // The taps themselves are not writing: nothing may follow from them.
    appendAfterStroke.current = false;
    setInkInputActive(false);
    if (ready.current) callbacks.current.onMultiFingerDoubleTap?.(fingers);
  }, [setInkInputActive]);
  const multiFingerTaps = !!props.onMultiFingerDoubleTap && !hidden;
  const onZoomPreparationReady = useCallback(({ nativeEvent }: { nativeEvent: { json: string } }) => {
    let candidate: DocumentRenderTarget & { prefetch?: boolean };
    try { candidate = JSON.parse(nativeEvent.json) as DocumentRenderTarget & { prefetch?: boolean }; }
    catch { return; }
    if (!candidate || [candidate.renderScale, candidate.leftRatio, candidate.topRatio,
      candidate.widthRatio, candidate.heightRatio].some(value => typeof value !== 'number' || !Number.isFinite(value)) ||
      candidate.renderScale <= 0 || candidate.leftRatio < 0 || candidate.topRatio < 0 ||
      candidate.widthRatio <= 0 || candidate.heightRatio <= 0 ||
      candidate.leftRatio + candidate.widthRatio > 1.000001 || candidate.topRatio + candidate.heightRatio > 1.000001) return;
    if (candidate.prefetch && !isMoving.current) return;
    const layout = renderLayout();
    if (resolveDocumentRenderTarget(candidate, transformRef.current, layout, false) !== candidate) return;
    setRenderTarget(previous => previous.renderScale >= candidate.renderScale &&
      resolveDocumentRenderTarget(previous, transformRef.current, layout, true) === previous ? previous : candidate);
  }, [renderLayout]);
  return <GestureHandlerRootView style={[styles.root, props.style, props.displayAppearance === 'dark' && { backgroundColor: backdropColor('dark') }]}>
    <ZoomableInkViewport ref={viewport} style={styles.viewport} minScale={props.minScale ?? 1} maxScale={props.maxScale ?? 5}
      contentWidth={pageWidth} contentHeight={documentHeight} contentPadding={contentPadding} isLandscape
      fitContentToWidth={props.fitPageToWidth} onPullPage={hidden ? undefined : props.onPullPage}
      pageDirection={props.pageDirection} pageHeight={pageHeight} pageCount={pages.length} onPageIndexChange={showViewportPage}
      pageBackdropColor={backdropColor(props.displayAppearance)}
      doubleTapZoomEnabled={props.doubleTapZoomEnabled} doubleTapZoomFactor={props.doubleTapZoomFactor}
      onMultiFingerDoubleTap={multiFingerTaps ? onMultiFingerDoubleTap : undefined}
      fingerDrawingEnabled={props.fingerDrawingEnabled && !hidden} enableMomentumScroll lockHorizontalPanNearFit
      onContentTap={props.fingerDrawingEnabled || hidden ? undefined : props.onContentTap}
      blockedTouchRects={hidden ? undefined : blockedTouchRects} singleFingerPanBlocked={!hidden && selectionRects.length > 0}
      transformNotificationMinIntervalMs={props.transformNotificationMinIntervalMs ?? 16}
      onTransformChange={onTransform} onMotionStateChange={onMotionStateChange}>
      <View style={[styles.canvasShell, { paddingTop: contentPadding, paddingBottom: contentPadding }]}>
        <View testID="continuous-document-input" pointerEvents={!hidden && inputReady &&
          (props.documentImageLayersJSON === undefined || props.documentImageLayersJSON === installedImageLayers) ? "auto" : "none"}
          style={{ width: pageWidth, height: documentHeight }}>
          <PageBackgrounds displayAppearance={props.displayAppearance} pages={pages} pageWidth={pageWidth} pageHeight={pageHeight} backgroundType={props.backgroundType ?? 'plain'}
            pageBackgroundType={props.pageBackgroundType}
            pdfBackgroundBaseUri={props.pdfBackgroundBaseUri} visiblePageIndex={visiblePage} showPageLabels={props.showPageLabels ?? true} />
          <View testID="continuous-document-overlay" pointerEvents={overlayInteractive ? 'box-none' : 'none'}
            style={[StyleSheet.absoluteFillObject, { zIndex: overlayInteractive ? 2 : 0 }, hidden && styles.hiddenLayer]}>{props.overlay}</View>
          <NativeInkCanvas displayAppearance={props.displayAppearance} ref={canvas} style={{ ...StyleSheet.absoluteFillObject, zIndex: 1, opacity: hidden ? 0 : 1 }} continuousDocument backgroundType="pdf"
            documentImageLayersJSON={props.documentImageLayersJSON}
            onImageLayersError={({nativeEvent}) => report(new Error(nativeEvent.message))}
            onImageLayersReady={({nativeEvent}) => setInstalledImageLayers(nativeEvent.json)}
            renderBackend={props.renderBackend} renderScale={renderTarget.renderScale}
            renderViewportLeftRatio={renderTarget.leftRatio} renderViewportTopRatio={renderTarget.topRatio}
            renderViewportWidthRatio={renderTarget.widthRatio} renderViewportHeightRatio={renderTarget.heightRatio}
            zoomPreparationTarget={zoomPreparationTarget ? JSON.stringify(zoomPreparationTarget) : undefined}
            onZoomPreparationReady={onZoomPreparationReady}
            drawingPolicy={props.fingerDrawingEnabled ? 'anyinput' : 'pencilonly'} onCanvasReady={onReady}
            selectionToolbarHidden={props.nativeSelectionToolbarHidden}
            holdToShapeEnabled={props.holdToShapeEnabled}
            multiFingerTapsEnabled={multiFingerTaps}
            smoothingLevel={props.smoothingLevel}
            selectionConfinement={props.pageDirection === 'horizontal' ? 'page' : 'canvas'}
            selectionConfinementPageCount={pages.length}
            selectionConfinementPage={horizontal ? visiblePage : -1}
            viewportMotionActive={viewportMotionActive}
            onDrawingBegin={event => {
              setInkInputActive(true);
              if (prewarmTimer.current) clearTimeout(prewarmTimer.current);
              setZoomPreparationTarget(null);
              revision.current++;
              drawingPage.current = Math.max(0, Math.min(pagesRef.current.length - 1, Math.floor(event.nativeEvent.y / pageHeight)));
              const last = pagesRef.current[pagesRef.current.length - 1];
              appendAfterStroke.current = !callbacks.current.onPullPage && drawingPage.current === pagesRef.current.length - 1 &&
                !pageHasPdfBackground(last) && ['pen', 'highlighter', 'crayon', 'calligraphy'].includes(callbacks.current.toolState.toolType);
            }}
            onDrawingChange={event => {
              setInkInputActive(false);
              if (event?.nativeEvent.strokeDiscarded) { appendAfterStroke.current = false; schedulePrewarm(); return; }
              if (!ready.current) return;
              const action = event?.nativeEvent.historyAction;
              const patch = event?.nativeEvent.externalEdit?.payload;
              if (patch !== undefined) {
                callbacks.current.onExternalEdit?.(patch);
                if (action) callbacks.current.onHistoryAction?.(action);
                schedulePrewarm();
                return;
              }
              revision.current++;
              const page = pagesRef.current[drawingPage.current];
              if (page) dirtyPages.current.add(page.id);
              if (appendAfterStroke.current) {
                appendAfterStroke.current = false;
                const last = pagesRef.current[pagesRef.current.length - 1];
                replacePages([...pagesRef.current, createBlankPage(pagesRef.current.length, last?.paperType)]);
              }
              if (page) callbacks.current.onDrawingChange?.(page.id);
              if (action) callbacks.current.onHistoryAction?.(action);
              const completedTool = event?.nativeEvent.completedStrokeTool;
              if (completedTool) callbacks.current.onStrokeEnd?.(completedTool);
              schedulePrewarm();
            }}
            onSelectionChange={({ nativeEvent: { count, bounds } }) => {
              setInkInputActive(false);
              const touchRect = selectionBoundsToTouchRect({ bounds: bounds ?? null, pageIndex: 0, pageWidth, pageHeight,
                contentPadding, containerWidth: transformRef.current?.containerWidth ?? pageWidth });
              setSelectionRects(count && touchRect ? [touchRect] : []);
              const index = bounds ? Math.max(0, Math.min(pagesRef.current.length - 1, Math.floor(bounds.y / pageHeight))) : currentPage.current;
              const page = pagesRef.current[index];
              if (page) callbacks.current.onSelectionChange?.(page.id, count, bounds ? { ...bounds, y: bounds.y - index * pageHeight } : null);
            }}
            onPencilDoubleTap={event => { if (!callbacks.current.annotationsHidden) callbacks.current.onPencilDoubleTap?.(event); }} />
          <PageBreaks pages={pages} pageHeight={pageHeight} displayAppearance={props.displayAppearance} range={breakRange} />
          {props.persistentOverlay ? <View testID="continuous-document-persistent-overlay" pointerEvents="none"
            style={[StyleSheet.absoluteFillObject, { zIndex: 3 }]}>{props.persistentOverlay}</View> : null}
        </View>
      </View>
    </ZoomableInkViewport>
  </GestureHandlerRootView>;
});
