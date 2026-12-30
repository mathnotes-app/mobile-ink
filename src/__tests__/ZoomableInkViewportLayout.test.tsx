import React from 'react';
import { View } from 'react-native';
import { act, render } from '@testing-library/react-native';
import ZoomableInkViewport, { type ZoomableInkViewportRef } from '../ZoomableInkViewport';

jest.mock('react-native-reanimated', () => {
  const ReactModule = require('react');
  const { View: MockView } = require('react-native');
  return {
    __esModule: true,
    default: { View: MockView },
    useSharedValue: (value: unknown) => ReactModule.useRef({ value }).current,
    useAnimatedStyle: () => ({}),
    runOnUI: (callback: Function) => callback,
  };
});
jest.mock('react-native-gesture-handler', () => ({
  GestureDetector: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('../zoomable-ink-viewport/useZoomableViewportGestures', () => ({
  useZoomableViewportGestures: () => ({ gesture: {}, pageTransition: { turnToPage: jest.fn() } }),
}));
jest.mock('../zoomable-ink-viewport/useViewportTransition', () => ({
  useViewportTransition: (values: any) => (target: { scale: number; translateX: number; translateY: number }) => {
    values.scale.value = target.scale;
    values.translateX.value = target.translateX;
    values.translateY.value = target.translateY;
  },
}));

const PAGE = 852, H = 760;

function setup(props: Partial<React.ComponentProps<typeof ZoomableInkViewport>> = {}) {
  const ref = React.createRef<ZoomableInkViewportRef>();
  const tree = render(
    <ZoomableInkViewport ref={ref} contentWidth={PAGE} contentHeight={4000} contentPadding={16} isLandscape
      fitContentToWidth maxScale={5} {...props}>
      <View />
    </ZoomableInkViewport>,
  );
  const layoutView = tree.UNSAFE_getAllByType(View).find(node => typeof node.props.onLayout === 'function')!;
  const layout = (width: number, height: number) => act(() => {
    layoutView.props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width, height } } });
  });
  return { ref, layout };
}

it('refits to the new width when a pane at fit widens from 590 to 1180', () => {
  const { ref, layout } = setup();
  layout(590, H);
  expect(ref.current!.getScale()).toBe(1);
  layout(1180, H);
  expect(ref.current!.getScale()).toBeCloseTo(1180 / PAGE);
  expect(ref.current!.getFitScale()).toBeCloseTo(1180 / PAGE);
  expect(ref.current!.getTransform().translateX).toBe(0);
});

it('keeps a zoomed scale through a width-only resize', () => {
  const { ref, layout } = setup();
  layout(590, H);
  act(() => ref.current!.zoomTo(2, { animated: false }));
  const zoomed = ref.current!.getScale();
  expect(zoomed).toBe(2);
  layout(1180, H);
  expect(ref.current!.getScale()).toBe(zoomed);
});

it('keeps the scale through a width-only resize without fitContentToWidth', () => {
  const { ref, layout } = setup({ fitContentToWidth: false });
  layout(590, H);
  layout(1180, H);
  expect(ref.current!.getScale()).toBe(1);
});

describe("fitContentToWidth='always'", () => {
  const always = { fitContentToWidth: 'always' as const, minScale: 0.25 };

  it('shows the whole page width in a pane narrower than the page', () => {
    const { ref, layout } = setup(always);
    layout(426, H);
    expect(ref.current!.getScale()).toBeCloseTo(0.5);
    expect(ref.current!.getFitScale()).toBeCloseTo(0.5);
    expect(ref.current!.getTransform().translateX).toBe(0);
  });

  it('keeps fitting when a split view opens and closes again', () => {
    const { ref, layout } = setup(always);
    layout(1180, H);
    layout(590, H);
    expect(ref.current!.getScale()).toBeCloseTo(590 / PAGE);
    layout(1180, H);
    expect(ref.current!.getScale()).toBeCloseTo(1180 / PAGE);
  });

  it('leaves a zoomed note alone when the pane narrows', () => {
    const { ref, layout } = setup(always);
    layout(1180, H);
    act(() => ref.current!.zoomTo(3, { animated: false }));
    layout(590, H);
    expect(ref.current!.getScale()).toBe(3);
  });

  it('never shrinks below minScale', () => {
    const { ref, layout } = setup({ ...always, minScale: 0.8 });
    layout(426, H);
    expect(ref.current!.getScale()).toBe(0.8);
  });

  it('rests short content where panning would leave it', () => {
    const { ref, layout } = setup({ ...always, contentHeight: 1000 });
    layout(426, 1100);
    expect(ref.current!.getTransform().translateY).toBe(0);
  });
});
