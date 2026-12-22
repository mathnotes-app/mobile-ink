import React from 'react';
import { act, render } from '@testing-library/react-native';
import { ContinuousDocumentCanvas, type ContinuousDocumentCanvasRef } from '../ContinuousDocumentCanvas';

const mockLoad = jest.fn(async (_payloads: string[], _height: number) => true);
const mockCapture = jest.fn(async (_count: number, _height: number) => ['first', 'second']);
const mockClear = jest.fn();
const mockRecordExternal = jest.fn(async () => true);
const mockSetTool = jest.fn();
const mockCopy = jest.fn();
const mockPaste = jest.fn();
const mockDelete = jest.fn();
const mockSelectionImage = jest.fn(async (_options?: unknown) => ({ uri: 'data:image/png;base64,AA==', x: 1, y: 2, width: 3, height: 4 }));
let mockProps: any;
let mockViewportProps: any;
const mockViewportApi = {
  setTransform: jest.fn(),
  setInkInputActive: jest.fn(),
  zoomTo: jest.fn(),
  getFitScale: jest.fn(() => 1.5),
  getPageIndex: jest.fn(() => 0),
  getTransform: jest.fn(() => ({ scale: 1.5, translateX: 0, translateY: -40, containerWidth: 900, containerHeight: 700 })),
};
jest.mock('react-native-gesture-handler', () => ({ GestureHandlerRootView: require('react-native').View }));
jest.mock('../PageStack', () => ({ PageBackgrounds: () => null, PageBreaks: () => null }));
jest.mock('../../ZoomableInkViewport', () => ({ __esModule: true,
  default: require('react').forwardRef((props: any, ref: any) => {
    mockViewportProps = props;
    require('react').useImperativeHandle(ref, () => mockViewportApi);
    return <>{props.children}</>;
  }),
}));
jest.mock('../../NativeInkCanvas', () => ({
  NativeInkCanvas: require('react').forwardRef((props: any, ref: any) => {
    mockProps = props;
    require('react').useImperativeHandle(ref, () => ({ loadDocument: mockLoad, captureDocument: mockCapture,
      setTool: mockSetTool, clearDocumentPage: mockClear, recordExternalEdit: mockRecordExternal,
      performCopy: mockCopy, performPaste: mockPaste, performDelete: mockDelete, getSelectionImage: mockSelectionImage }));
    require('react').useEffect(() => { props.onCanvasReady(); }, [props.onCanvasReady]);
    return null;
  }),
}));
const data = { version: '1.0' as const, originalCanvasWidth: 600, pages: [
  { id: 'a', title: 'A', rotation: 0, data: '{"pages":{}}' },
  { id: 'b', title: 'B', rotation: 0, data: '{"pages":{}}' },
] };
async function setup() {
  const ref = React.createRef<ContinuousDocumentCanvasRef>();
  const changed = jest.fn();
  const tree = render(<ContinuousDocumentCanvas ref={ref} initialData={data} pageHeight={1000}
      onDrawingChange={changed} toolState={{ toolType: 'pen', width: 2, color: '#000000', eraserMode: 'pixel' }} />);
  await act(async () => {});
  return { ref, changed, tree: tree! };
}
beforeEach(() => { jest.clearAllMocks(); });
it('forwards finger taps only when finger drawing is disabled', async () => {
  const onContentTap = jest.fn();
  const tool = { toolType: 'pen' as const, width: 2, color: '#000000', eraserMode: 'pixel' as const };
  const tree = render(<ContinuousDocumentCanvas initialData={data} toolState={tool}
    fingerDrawingEnabled={false} onContentTap={onContentTap} />);
  await act(async () => {});
  expect(mockViewportProps.onContentTap).toBe(onContentTap);
  tree.rerender(<ContinuousDocumentCanvas initialData={data} toolState={tool}
    fingerDrawingEnabled onContentTap={onContentTap} />);
  expect(mockViewportProps.onContentTap).toBeUndefined();
  tree.unmount();
});
it('uses cached ink during movement and requests full quality after it settles', async () => {
  const { tree } = await setup();
  expect(mockProps.viewportMotionActive).toBe(false);
  act(() => mockViewportProps.onMotionStateChange(true));
  expect(mockProps.viewportMotionActive).toBe(true);
  act(() => mockViewportProps.onMotionStateChange(false));
  expect(mockProps.viewportMotionActive).toBe(false);
  tree.unmount();
});
it('uses a prepared sharp target during a pinch only while it still covers the current zoom', async () => {
  const { tree } = await setup();
  const transform = (scale: number) => ({ scale, translateX: 0, translateY: 0, containerWidth: 600, containerHeight: 800 });
  act(() => { mockViewportProps.onMotionStateChange(true); mockViewportProps.onTransformChange(transform(2)); });
  const prepared = mockProps.zoomPreparationTarget;
  expect(JSON.parse(prepared).renderScale).toBe(2);
  expect(mockProps.renderScale).toBe(1);
  act(() => mockProps.onZoomPreparationReady({ nativeEvent: { json: prepared } }));
  expect(mockProps.renderScale).toBe(2);
  act(() => mockViewportProps.onTransformChange(transform(3)));
  expect(JSON.parse(mockProps.zoomPreparationTarget).renderScale).toBe(3);
  act(() => mockProps.onZoomPreparationReady({ nativeEvent: { json: prepared } }));
  expect(mockProps.renderScale).toBe(2);
  act(() => mockProps.onZoomPreparationReady({ nativeEvent: { json: '{"renderScale":3}' } }));
  expect(mockProps.renderScale).toBe(2);
  act(() => mockViewportProps.onTransformChange(transform(1)));
  expect(mockProps.zoomPreparationTarget).toBeUndefined();
  act(() => mockProps.onZoomPreparationReady({ nativeEvent: { json: prepared } }));
  expect(mockProps.renderScale).toBe(2);
  tree.unmount();
});
it('does not schedule Metal zoom preparation for the CPU renderer', async () => {
  const tree = render(<ContinuousDocumentCanvas initialData={data} renderBackend="cpu"
    toolState={{ toolType: 'pen', width: 2, color: '#000000', eraserMode: 'pixel' }} />);
  await act(async () => {});
  act(() => { mockViewportProps.onMotionStateChange(true); mockViewportProps.onTransformChange({ scale: 2,
    translateX: 0, translateY: 0, containerWidth: 600, containerHeight: 800 }); });
  expect(mockProps.zoomPreparationTarget).toBeUndefined();
  tree.unmount();
});
it('prewarms the next zoom level without changing the displayed surface while idle', async () => {
  jest.useFakeTimers();
  try {
    const { tree } = await setup();
    act(() => mockViewportProps.onTransformChange({ scale: 1, translateX: 0, translateY: 0,
      containerWidth: 600, containerHeight: 800 }));
    act(() => jest.advanceTimersByTime(700));
    const prepared = mockProps.zoomPreparationTarget;
    expect(JSON.parse(prepared)).toMatchObject({ renderScale: 1.5, prefetch: true });
    act(() => mockProps.onZoomPreparationReady({ nativeEvent: { json: prepared } }));
    expect(mockProps.renderScale).toBe(1);
    act(() => mockProps.onDrawingBegin({ nativeEvent: { y: 100 } }));
    expect(mockProps.zoomPreparationTarget).toBeUndefined();
    act(() => jest.advanceTimersByTime(1000));
    expect(mockProps.zoomPreparationTarget).toBeUndefined();
    act(() => mockProps.onDrawingChange({ nativeEvent: { completedStrokeTool: 'pen' } }));
    act(() => jest.advanceTimersByTime(700));
    expect(JSON.parse(mockProps.zoomPreparationTarget)).toMatchObject({ prefetch: true });
    act(() => { mockViewportProps.onMotionStateChange(true); mockViewportProps.onTransformChange({ scale: 1.5,
      translateX: 0, translateY: 0, containerWidth: 600, containerHeight: 800 }); });
    expect(JSON.parse(mockProps.zoomPreparationTarget)).not.toHaveProperty('prefetch');
    tree.unmount();
  } finally { jest.useRealTimers(); }
});
it('keeps overlays below ink while drawing and makes them selectable with the lasso', async () => {
  const tool = {toolType: 'pen' as const, width: 2, color: '#000000', eraserMode: 'pixel' as const};
  const tree = render(<ContinuousDocumentCanvas initialData={data} toolState={tool} />);
  await act(async () => {});
  expect(tree.getByTestId('continuous-document-overlay').props.pointerEvents).toBe('none');
  expect(mockProps.style.zIndex).toBe(1);
  expect(require('react-native').StyleSheet.flatten(tree.getByTestId('continuous-document-overlay').props.style).zIndex).toBe(0);
  tree.rerender(<ContinuousDocumentCanvas initialData={data} toolState={{...tool, toolType: 'select'}} />);
  expect(tree.getByTestId('continuous-document-overlay').props.pointerEvents).toBe('box-none');
  expect(require('react-native').StyleSheet.flatten(tree.getByTestId('continuous-document-overlay').props.style).zIndex).toBe(2);
  tree.unmount();
});
it('retains blank pages and captures the whole document in order', async () => {
  const { ref, tree } = await setup();
  expect(mockLoad.mock.calls[0][0]).toHaveLength(2);
  act(() => mockProps.onDrawingChange());
  const result = await ref.current!.getNotebookData();
  expect(result.pages.map(p => p.data)).toEqual(['first', 'second']);
  expect(mockCapture).toHaveBeenCalledWith(2, 1000 * require('react-native').PixelRatio.get());
  expect(result.originalCanvasWidth).toBe(600);
  tree.unmount();
});
it('rejects a save whose document changed during native capture', async () => {
  const { ref, tree } = await setup();
  let resolve!: (value: string[]) => void;
  mockCapture.mockImplementationOnce(() => new Promise<string[]>(done => { resolve = done; }));
  act(() => mockProps.onDrawingChange());
  const save = ref.current!.getNotebookData();
  mockProps.onDrawingChange();
  resolve(['first', 'second']);
  await expect(save).rejects.toBeInstanceOf(require('../ContinuousDocumentCanvas').DocumentChangedDuringCaptureError);
  tree.unmount();
});
it('uses point coordinates for the drawing owner and native coordinates for page clear', async () => {
  const { ref, changed, tree } = await setup();
  act(() => {
    mockProps.onDrawingBegin({ nativeEvent: { x: 10, y: 1100 } });
    mockProps.onDrawingChange();
  });
  expect(changed).toHaveBeenCalledWith('b');
  act(() => ref.current!.scrollToPage(1));
  ref.current!.clearCurrentPage();
  expect(mockClear.mock.calls[0][0]).toBe(1);
  expect(mockClear.mock.calls[0][1]).toBe(1000 * require('react-native').PixelRatio.get());
  tree.unmount();
});

it('waits for native layout instead of abandoning the first document load', async () => {
  mockLoad.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  const ref = React.createRef<ContinuousDocumentCanvasRef>();
  const loaded = jest.fn();
  const tree = render(<ContinuousDocumentCanvas ref={ref} initialData={data} onReady={loaded}
    toolState={{ toolType: 'pen', width: 2, color: '#000000', eraserMode: 'pixel' }} />);
  await act(async () => { await new Promise<void>(resolve => setTimeout(resolve, 70)); });
  expect(loaded).toHaveBeenCalledTimes(1);
  expect(mockLoad).toHaveBeenCalledTimes(2);
  tree.unmount();
});

it('adds one trailing blank page after writing on the last page without growing on undo notifications', async () => {
  const { ref, tree } = await setup();
  act(() => {
    mockProps.onDrawingBegin({ nativeEvent: { x: 10, y: 1100 } });
    mockProps.onDrawingChange();
    mockProps.onDrawingChange();
  });
  mockCapture.mockResolvedValueOnce(['first', 'second', '{"pages":{}}']);
  const saved = await ref.current!.getNotebookData();
  expect(saved.pages).toHaveLength(3);
  expect(saved.pages[0].id).toBe('a');
  expect(saved.pages[1].id).toBe('b');
  tree.unmount();
});

it('blocks drawing and overlays until document replacement completes', async () => {
  const { ref, tree } = await setup();
  let finish!: (value: boolean) => void;
  mockLoad.mockImplementationOnce(() => new Promise<boolean>(resolve => { finish = resolve; }));
  let load!: Promise<void>;
  act(() => { load = ref.current!.loadNotebookData(data); });
  expect(tree.getByTestId('continuous-document-input').props.pointerEvents).toBe('none');
  await act(async () => { finish(true); await load; });
  expect(tree.getByTestId('continuous-document-input').props.pointerEvents).toBe('auto');
  tree.unmount();
});

it('does not serialize unchanged ink on repeated saves, but invalidates after editing', async () => {
  const { ref, tree } = await setup();
  await ref.current!.getNotebookData();
  await ref.current!.getNotebookData();
  expect(mockCapture).not.toHaveBeenCalled();
  act(() => mockProps.onDrawingChange());
  const saved = await ref.current!.getNotebookData();
  expect(mockCapture).toHaveBeenCalledTimes(1);
  expect(await ref.current!.getNotebookData()).toEqual(saved);
  expect(mockCapture).toHaveBeenCalledTimes(1);
  act(() => mockProps.onDrawingBegin({ nativeEvent: { x: 2, y: 5 } }));
  await ref.current!.getNotebookData();
  expect(mockCapture).toHaveBeenCalledTimes(2);
  tree.unmount();
});

it('routes external undo patches without dirtying ink or appending a page', async () => {
  const ref = React.createRef<ContinuousDocumentCanvasRef>();
  const external = jest.fn();
  const changed = jest.fn();
  const history = jest.fn();
  const tree = render(<ContinuousDocumentCanvas ref={ref} initialData={data}
    onExternalEdit={external} onDrawingChange={changed} onHistoryAction={history}
    toolState={{ toolType: 'pen', width: 2, color: '#000000', eraserMode: 'pixel' }} />);
  await act(async () => {});
  await expect(ref.current!.recordExternalEdit('before', 'after')).resolves.toBe(true);
  expect(mockRecordExternal).toHaveBeenCalledWith('before', 'after');
  act(() => mockProps.onDrawingChange({ nativeEvent: { historyAction: "undo", externalEdit: { payload: 'before' } } }));
  expect(external).toHaveBeenCalledWith('before');
  expect(history).toHaveBeenCalledWith('undo');
  expect(history.mock.invocationCallOrder[0]).toBeGreaterThan(external.mock.invocationCallOrder[0]);
  expect(changed).not.toHaveBeenCalled();
  expect((await ref.current!.getNotebookData()).pages).toHaveLength(2);
  expect(mockCapture).not.toHaveBeenCalled();
  tree.unmount();
});

it('reports completed strokes without treating history or cancellation as a stroke', async () => {
  const ended = jest.fn();
  const tree = render(<ContinuousDocumentCanvas initialData={data} onStrokeEnd={ended}
    toolState={{ toolType: 'eraser', width: 10, color: '#000000', eraserMode: 'pixel' }} />);
  await act(async () => {});
  act(() => {
    mockProps.onDrawingBegin({ nativeEvent: { x: 10, y: 10 } });
    mockProps.onDrawingChange({ nativeEvent: { completedStrokeTool: 'eraser' } });
    mockProps.onDrawingChange({ nativeEvent: { historyAction: 'undo' } });
    mockProps.onDrawingChange({ nativeEvent: {} });
  });
  expect(ended).toHaveBeenCalledTimes(1);
  expect(ended).toHaveBeenCalledWith('eraser');
  tree.unmount();
});

it('keeps persistence blocked after a failed replacement until a successful retry', async () => {
  const {ref, tree} = await setup();
  mockLoad.mockRejectedValueOnce(new Error('native load failed'));
  await act(async () => {
    await expect(ref.current!.loadNotebookData(data)).rejects.toThrow('native load failed');
  });
  expect(tree.getByTestId('continuous-document-input').props.pointerEvents).toBe('none');
  await expect(ref.current!.getNotebookData()).rejects.toThrow('not ready');
  await act(async () => { await ref.current!.loadNotebookData(data); });
  expect(tree.getByTestId('continuous-document-input').props.pointerEvents).toBe('auto');
  await expect(ref.current!.getNotebookData()).resolves.toMatchObject({pages: expect.any(Array)});
  tree.unmount();
});

it('does not reparse the initial notebook when tools or viewport state rerender it', async () => {
  const raw = JSON.stringify(data);
  const parse = jest.spyOn(JSON, 'parse');
  const tool = {toolType: 'pen' as const, width: 2, color: '#000000', eraserMode: 'pixel' as const};
  const tree = render(<ContinuousDocumentCanvas initialData={raw} toolState={tool} />);
  await act(async () => {});
  const initialCalls = parse.mock.calls.filter(([input]) => input === raw).length;
  expect(initialCalls).toBeGreaterThan(0);
  for (const width of [3, 4, 5]) {
    tree.rerender(<ContinuousDocumentCanvas initialData={raw} toolState={{...tool, width}} />);
    await act(async () => {});
  }
  expect(parse.mock.calls.filter(([input]) => input === raw)).toHaveLength(initialCalls);
  tree.unmount();
  parse.mockRestore();
});

it('excludes host overlay gestures from viewport panning while keeping blank margins available', async () => {
  const blockedTouchRects = [{left: 100, top: 200, right: 400, bottom: 500}];
  const tree = render(<ContinuousDocumentCanvas initialData={data} blockedTouchRects={blockedTouchRects}
    toolState={{toolType: 'pen', width: 2, color: '#000000', eraserMode: 'pixel'}} />);
  await act(async () => {});
  expect(mockViewportProps.blockedTouchRects).toEqual(blockedTouchRects);
  expect(mockViewportProps.singleFingerPanBlocked).toBe(false);
  tree.unmount();
});

describe('horizontal paging, zoom and smoothing', () => {
  const tool = { toolType: 'pen' as const, width: 2, color: '#000000', eraserMode: 'pixel' as const };
  async function mount(extra: Record<string, unknown> = {}) {
    const ref = React.createRef<ContinuousDocumentCanvasRef>();
    const onCurrentPageChange = jest.fn();
    const tree = render(<ContinuousDocumentCanvas ref={ref} initialData={data} pageHeight={1000} toolState={tool}
      onCurrentPageChange={onCurrentPageChange} {...extra} />);
    await act(async () => {});
    return { ref, onCurrentPageChange, tree };
  }

  it('keeps vertical defaults when no new props are given', async () => {
    const { tree } = await mount();
    expect(mockViewportProps.pageDirection).toBeUndefined();
    expect(mockViewportProps.doubleTapZoomEnabled).toBeUndefined();
    expect(mockViewportProps.fitContentToWidth).toBeUndefined();
    expect(mockProps.smoothingLevel).toBeUndefined();
    tree.unmount();
  });

  it('passes paging, zoom and smoothing options to the viewport and native canvas', async () => {
    const { tree } = await mount({ pageDirection: 'horizontal', doubleTapZoomEnabled: true,
      doubleTapZoomFactor: 3, fitPageToWidth: true, smoothingLevel: 'high' });
    expect(mockViewportProps).toMatchObject({ pageDirection: 'horizontal', pageHeight: 1000, pageCount: 2,
      doubleTapZoomEnabled: true, doubleTapZoomFactor: 3, fitContentToWidth: true });
    expect(mockProps.smoothingLevel).toBe('high');
    tree.unmount();
  });

  it('takes the current page from the viewport, not the transform, in horizontal paging', async () => {
    const { onCurrentPageChange, tree } = await mount({ pageDirection: 'horizontal' });
    act(() => mockViewportProps.onTransformChange({ scale: 1, translateX: 0, translateY: -1500,
      containerWidth: 600, containerHeight: 800 }));
    expect(onCurrentPageChange).not.toHaveBeenCalled();
    act(() => mockViewportProps.onPageIndexChange(1));
    expect(onCurrentPageChange).toHaveBeenCalledWith(1);
    tree.unmount();
  });

  it('reports the page on every explicit scroll, even when it did not change', async () => {
    // Hosts reset their own page after reloading data, then scroll back.
    const { ref, onCurrentPageChange, tree } = await mount();
    act(() => ref.current!.scrollToPage(1, false));
    act(() => ref.current!.scrollToPage(1, false));
    expect(onCurrentPageChange.mock.calls).toEqual([[1], [1]]);
    tree.unmount();
  });

  it('scrolls to a page by index and keeps the zoom when fitting the page width', async () => {
    const { ref, tree } = await mount({ pageDirection: 'horizontal', fitPageToWidth: true, contentPadding: 24 });
    act(() => ref.current!.scrollToPage(1));
    expect(mockViewportApi.setTransform).toHaveBeenLastCalledWith({ scale: 1.5, translateX: 0, pageIndex: 1,
      animated: true, translateY: (24 - 350) * (1 - 1.5) - 1000 * 1.5 });
    tree.unmount();
  });

  it('reveals positions on their page and forwards zoom presets', async () => {
    const { ref, tree } = await mount({ pageDirection: 'horizontal' });
    act(() => ref.current!.revealPagePosition(1, 200, false));
    expect(mockViewportApi.setTransform.mock.calls.at(-1)?.[0]).toMatchObject({ pageIndex: 1, animated: false });
    act(() => ref.current!.zoomTo('fit'));
    expect(mockViewportApi.zoomTo).toHaveBeenCalledWith('fit', undefined);
    expect(ref.current!.getFitScale()).toBe(1.5);
    tree.unmount();
  });

  it('suppresses finger navigation while ink input is active', async () => {
    const { tree } = await mount({ doubleTapZoomEnabled: true });
    act(() => mockProps.onDrawingBegin({ nativeEvent: { x: 10, y: 10 } }));
    expect(mockViewportApi.setInkInputActive).toHaveBeenLastCalledWith(true);
    act(() => mockProps.onDrawingChange({ nativeEvent: {} }));
    expect(mockViewportApi.setInkInputActive).toHaveBeenLastCalledWith(false);
    act(() => mockProps.onDrawingBegin({ nativeEvent: { x: 10, y: 10 } }));
    act(() => mockProps.onSelectionChange({ nativeEvent: { count: 0, bounds: null } }));
    expect(mockViewportApi.setInkInputActive).toHaveBeenLastCalledWith(false);
    tree.unmount();
  });

  it('lets a pull handler own page creation instead of appending after a stroke', async () => {
    const onPullPage = jest.fn();
    const onPagesChange = jest.fn();
    const { tree } = await mount({ onPullPage, onPagesChange });
    expect(mockViewportProps.onPullPage).toBe(onPullPage);
    act(() => mockProps.onDrawingBegin({ nativeEvent: { x: 10, y: 1500 } }));
    act(() => mockProps.onDrawingChange({ nativeEvent: { completedStrokeTool: 'pen' } }));
    expect(onPagesChange.mock.calls.every(([pages]) => pages.length === 2)).toBe(true);
    tree.unmount();
  });
});

describe('annotationsHidden', () => {
  const tool = { toolType: 'pen' as const, width: 2, color: '#000000', eraserMode: 'pixel' as const };
  const flatten = (style: unknown) => require('react-native').StyleSheet.flatten(style);

  it.each(['vertical', 'horizontal'] as const)('hides annotations and blocks every editing input in %s layout', async pageDirection => {
    const onPullPage = jest.fn();
    const onContentTap = jest.fn();
    const onPencilDoubleTap = jest.fn();
    const blockedTouchRects = [{ left: 0, top: 0, right: 10, bottom: 10 }];
    const props = { initialData: data, pageHeight: 1000, toolState: tool, pageDirection, onPullPage, onContentTap,
      onPencilDoubleTap, blockedTouchRects, overlay: null };
    const tree = render(<ContinuousDocumentCanvas {...props} fingerDrawingEnabled annotationsHidden />);
    await act(async () => {});
    expect(tree.getByTestId('continuous-document-input').props.pointerEvents).toBe('none');
    expect(flatten(tree.getByTestId('continuous-document-overlay').props.style).opacity).toBe(0);
    expect(flatten(mockProps.style).opacity).toBe(0);
    expect(mockViewportProps).toMatchObject({ pageDirection, fingerDrawingEnabled: false,
      onPullPage: undefined, onContentTap: undefined, blockedTouchRects: undefined, singleFingerPanBlocked: false });
    act(() => mockProps.onPencilDoubleTap({ nativeEvent: {} }));
    expect(onPencilDoubleTap).not.toHaveBeenCalled();

    tree.rerender(<ContinuousDocumentCanvas {...props} fingerDrawingEnabled={false} />);
    expect(tree.getByTestId('continuous-document-input').props.pointerEvents).toBe('auto');
    expect(flatten(mockProps.style).opacity).toBe(1);
    expect(mockViewportProps).toMatchObject({ onPullPage, onContentTap, blockedTouchRects });
    act(() => mockProps.onPencilDoubleTap({ nativeEvent: {} }));
    expect(onPencilDoubleTap).toHaveBeenCalledTimes(1);
    tree.unmount();
  });
});

it('sends the chisel highlighter tip to the native engine as its own tool type', async () => {
  const highlighter = { toolType: 'highlighter' as const, width: 12, color: '#ffeb3b', eraserMode: 'pixel' };
  const tree = render(<ContinuousDocumentCanvas initialData={data} toolState={{ ...highlighter, tip: 'chisel' }} />);
  await act(async () => {});
  expect(mockSetTool).toHaveBeenLastCalledWith('highlighter-chisel', 12, '#ffeb3b', 'pixel');
  tree.rerender(<ContinuousDocumentCanvas initialData={data} toolState={{ ...highlighter, tip: 'round' }} />);
  await act(async () => {});
  expect(mockSetTool).toHaveBeenLastCalledWith('highlighter', 12, '#ffeb3b', 'pixel');
  tree.rerender(<ContinuousDocumentCanvas initialData={data} toolState={{ ...highlighter, toolType: 'pen', tip: 'chisel' }} />);
  await act(async () => {});
  expect(mockSetTool).toHaveBeenLastCalledWith('pen', 12, '#ffeb3b', 'pixel');
  tree.unmount();
});

describe('host-owned selection actions and persistent overlays', () => {
  const tool = { toolType: 'pen' as const, width: 2, color: '#000000', eraserMode: 'pixel' as const };
  async function mount(extra: Record<string, unknown> = {}) {
    const ref = React.createRef<ContinuousDocumentCanvasRef>();
    const tree = render(<ContinuousDocumentCanvas ref={ref} initialData={data} pageHeight={1000} toolState={tool} {...extra} />);
    await act(async () => {});
    return { ref, tree };
  }

  it('reports the lasso selection on its page and forwards host selection actions', async () => {
    const onSelectionChange = jest.fn();
    const { ref, tree } = await mount({ onSelectionChange, nativeSelectionToolbarHidden: true });
    expect(mockProps.selectionToolbarHidden).toBe(true);
    act(() => mockProps.onSelectionChange({ nativeEvent: { count: 2, bounds: { x: 10, y: 1200, width: 30, height: 40 } } }));
    expect(onSelectionChange).toHaveBeenLastCalledWith(data.pages[1].id, 2, { x: 10, y: 200, width: 30, height: 40 });
    act(() => mockProps.onSelectionChange({ nativeEvent: { count: 0, bounds: null } }));
    expect(onSelectionChange).toHaveBeenLastCalledWith(expect.any(String), 0, null);
    ref.current!.copySelection();
    ref.current!.pasteSelection();
    ref.current!.deleteSelection();
    expect([mockCopy, mockPaste, mockDelete].map(mock => mock.mock.calls.length)).toEqual([1, 1, 1]);
    await expect(ref.current!.getSelectionImage({ scale: 3, background: '#FFFFFF' }))
      .resolves.toEqual({ uri: 'data:image/png;base64,AA==', x: 1, y: 2, width: 3, height: 4 });
    expect(mockSelectionImage).toHaveBeenCalledWith({ scale: 3, background: '#FFFFFF' });
    tree.unmount();
  });

  it('keeps the persistent overlay visible while annotations are hidden', async () => {
    const { tree } = await mount({ annotationsHidden: true, persistentOverlay: <></> });
    expect(tree.getByTestId('continuous-document-persistent-overlay').props.pointerEvents).toBe('none');
    expect(require('react-native').StyleSheet.flatten(
      tree.getByTestId('continuous-document-persistent-overlay').props.style).opacity).toBeUndefined();
    tree.rerender(<ContinuousDocumentCanvas initialData={data} pageHeight={1000} toolState={tool} />);
    expect(tree.queryByTestId('continuous-document-persistent-overlay')).toBeNull();
    tree.unmount();
  });
});
it('keeps moved and pasted selections on the shown page in horizontal paging and on the document otherwise', async () => {
  const tool = { toolType: 'select' as const, width: 2, color: '#000000', eraserMode: 'pixel' as const };
  const tree = render(<ContinuousDocumentCanvas initialData={data} toolState={tool} pageDirection="horizontal" />);
  await act(async () => {});
  expect(mockProps.selectionConfinement).toBe('page');
  expect(mockProps.selectionConfinementPageCount).toBe(2);
  expect(mockProps.selectionConfinementPage).toBe(0);
  act(() => mockViewportProps.onPageIndexChange(1));
  expect(mockProps.selectionConfinementPage).toBe(1);
  tree.rerender(<ContinuousDocumentCanvas initialData={data} toolState={tool} pageDirection="vertical" />);
  expect(mockProps.selectionConfinement).toBe('canvas');
  expect(mockProps.selectionConfinementPage).toBe(-1);
});

describe('multi-finger taps', () => {
  const tool = { toolType: 'pen' as const, width: 2, color: '#000000', eraserMode: 'pixel' };
  it('is off unless a host asks for it, and never on while annotations are hidden', async () => {
    const onTaps = jest.fn();
    const tree = render(<ContinuousDocumentCanvas initialData={data} toolState={tool} />);
    await act(async () => {});
    expect(mockViewportProps.onMultiFingerDoubleTap).toBeUndefined();
    expect(mockProps.multiFingerTapsEnabled).toBe(false);
    tree.rerender(<ContinuousDocumentCanvas initialData={data} toolState={tool} onMultiFingerDoubleTap={onTaps} />);
    expect(mockProps.multiFingerTapsEnabled).toBe(true);
    act(() => mockViewportProps.onMultiFingerDoubleTap(3));
    expect(onTaps).toHaveBeenCalledWith(3);
    tree.rerender(<ContinuousDocumentCanvas initialData={data} toolState={tool} onMultiFingerDoubleTap={onTaps} annotationsHidden />);
    expect(mockViewportProps.onMultiFingerDoubleTap).toBeUndefined();
    expect(mockProps.multiFingerTapsEnabled).toBe(false);
    tree.unmount();
  });
  it('adds no page and reports no edit for a finger stroke dropped by a tap', async () => {
    const onPagesChange = jest.fn(), onDrawingChange = jest.fn(), onStrokeEnd = jest.fn();
    const tree = render(<ContinuousDocumentCanvas initialData={data} pageHeight={1000} toolState={tool} fingerDrawingEnabled
      onMultiFingerDoubleTap={jest.fn()} onPagesChange={onPagesChange} onDrawingChange={onDrawingChange} onStrokeEnd={onStrokeEnd} />);
    await act(async () => {});
    onPagesChange.mockClear();
    act(() => mockProps.onDrawingBegin({ nativeEvent: { y: 1500 } }));
    act(() => mockProps.onDrawingChange({ nativeEvent: { strokeDiscarded: true } }));
    act(() => mockProps.onDrawingChange({ nativeEvent: { historyAction: 'undo' } }));
    expect(onPagesChange).not.toHaveBeenCalled();
    expect(onStrokeEnd).not.toHaveBeenCalled();
    expect(onDrawingChange).toHaveBeenCalledTimes(1);
    tree.unmount();
  });
});

describe('page paper', () => {
  it('gives an added page the paper of the last page unless told otherwise', async () => {
    const { ref, tree } = await setup();
    let pages: any[] = [];
    tree.rerender(<ContinuousDocumentCanvas ref={ref} initialData={data} pageHeight={1000} onPagesChange={next => { pages = next; }}
      toolState={{ toolType: 'pen', width: 2, color: '#000000', eraserMode: 'pixel' }} />);
    await act(async () => { await ref.current!.addPage({ force: true, scroll: false }); });
    expect(pages[2]).not.toHaveProperty('paperType');
    await act(async () => { await ref.current!.addPage({ force: true, scroll: false, paperType: 'grid' }); });
    await act(async () => { await ref.current!.addPage({ force: true, scroll: false }); });
    expect(pages.slice(3).map(page => page.paperType)).toEqual(['grid', 'grid']);
    // A page added by writing on the last one matches it too.
    act(() => mockProps.onDrawingBegin({ nativeEvent: { y: 4500 } }));
    act(() => mockProps.onDrawingChange({ nativeEvent: { completedStrokeTool: 'pen' } }));
    expect(pages[5].paperType).toBe('grid');
    await act(async () => { await ref.current!.addPage({ force: true, scroll: false, paperType: null }); });
    expect(pages[6]).not.toHaveProperty('paperType');
    tree.unmount();
  });
  it('sends the even-width pen to the engine under its own tool name', async () => {
    const { ref, tree } = await setup();
    act(() => ref.current!.setTool({ toolType: 'pen', width: 3, color: '#000000', eraserMode: 'pixel', evenWidth: true }));
    expect(mockSetTool).toHaveBeenLastCalledWith('pen-even', 3, '#000000', 'pixel');
    tree.unmount();
  });
});
