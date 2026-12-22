import React from "react";
import { render } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import { PageBackgrounds, PageBreaks, pageBreakRange } from "../infinite-ink-canvas/PageStack";
import type { NotebookPage } from "../types";

jest.mock("../NativeInkPageBackground", () => {
  const React = require("react");
  const { View } = require("react-native");

  return {
    __esModule: true,
    default: ({ backgroundType, pdfBackgroundUri }: {
      backgroundType?: string;
      pdfBackgroundUri?: string;
    }) => (
      <View
        testID="mock-page-background"
        accessibilityLabel={`${backgroundType ?? ""}:${pdfBackgroundUri ?? ""}`}
      />
    ),
  };
});

const pages = (count: number): NotebookPage[] =>
  Array.from({ length: count }, (_, index) => ({
    id: `page-${index + 1}`,
    title: `Page ${index + 1}`,
    data: "",
    rotation: 0,
    pageType: "pdf",
    pdfPageNumber: index + 1,
  }));

describe("PageBackgrounds", () => {
  it("windows PDF backgrounds around the visible page", () => {
    const view = render(
      <PageBackgrounds
        pages={pages(100)}
        pageWidth={1200}
        pageHeight={1600}
        backgroundType="pdf"
        pdfBackgroundBaseUri="file:///large.pdf"
        showPageLabels={false}
        visiblePageIndex={50}
      />,
    );

    const backgrounds = view.getAllByTestId("mock-page-background");
    expect(backgrounds).toHaveLength(7);
    expect(backgrounds.map((background) => background.props.accessibilityLabel)).toEqual([
      "pdf:file:///large.pdf#page=48",
      "pdf:file:///large.pdf#page=49",
      "pdf:file:///large.pdf#page=50",
      "pdf:file:///large.pdf#page=51",
      "pdf:file:///large.pdf#page=52",
      "pdf:file:///large.pdf#page=53",
      "pdf:file:///large.pdf#page=54",
    ]);
  });

  it("bounds regular paper backgrounds around the visible page too", () => {
    const view = render(
      <PageBackgrounds
        pages={pages(10)}
        pageWidth={1200}
        pageHeight={1600}
        backgroundType="lined"
        showPageLabels={false}
        visiblePageIndex={5}
      />,
    );

    expect(view.getAllByTestId("mock-page-background")).toHaveLength(7);
  });
});

it('renders plain paper without native bitmap-backed background views', () => {
  const view = render(<PageBackgrounds pages={pages(100)} pageWidth={1200} pageHeight={1600}
    backgroundType="plain" showPageLabels={false} visiblePageIndex={50} />);
  expect(view.queryAllByTestId('mock-page-background')).toHaveLength(0);
});

it("lets a host choose the paper of each page", () => {
  const mixed: NotebookPage[] = ["grid-42", undefined, "plain"].map((paperType, index) => ({
    id: `p${index}`, title: "", data: "", rotation: 0, paperType,
  }));
  const view = render(
    <PageBackgrounds
      pages={mixed}
      pageWidth={820}
      pageHeight={1160}
      backgroundType="lined"
      pageBackgroundType={(page) => page.paperType ?? "lined"}
      showPageLabels={false}
      visiblePageIndex={0}
    />,
  );
  // Plain paper needs no native pattern view.
  expect(view.getAllByTestId("mock-page-background").map((item) => item.props.accessibilityLabel))
    .toEqual(["grid-42:", "lined:"]);
});

describe("PageBreaks", () => {
  const at = (visiblePageIndex: number, overrides = {}) => pageBreakRange({
    visiblePageIndex, pageCount: 100, pageHeight: 1061, viewportHeight: 1200, minScale: 1, ...overrides });

  it("mounts every divider by default", () => {
    const view = render(<PageBreaks pages={pages(100)} pageHeight={1061} />);
    expect(view.getAllByTestId(/^ink-page-boundary-/)).toHaveLength(99);
  });

  it("keeps identity and position for the dividers in range", () => {
    const view = render(<PageBreaks pages={pages(100)} pageHeight={1061} range={at(50)} />);
    expect(view.getAllByTestId(/^ink-page-boundary-/)).toHaveLength(13);
    for (const index of [44, 50, 56]) {
      const style = StyleSheet.flatten(view.getByTestId(`ink-page-boundary-${index}`).props.style);
      expect(style.top).toBeCloseTo(index * 1061 - StyleSheet.hairlineWidth / 2);
    }
    expect(view.queryByTestId("ink-page-boundary-43")).toBeNull();
    expect(view.queryByTestId("ink-page-boundary-57")).toBeNull();
  });

  it("stays inside the document at both ends and in short documents", () => {
    expect(at(0)).toEqual({ first: 1, last: 6 });
    expect(at(99)).toEqual({ first: 93, last: 99 });
    const single = render(<PageBreaks pages={pages(1)} pageHeight={1061} range={at(0, { pageCount: 1 })} />);
    expect(single.queryAllByTestId(/^ink-page-boundary-/)).toHaveLength(0);
  });

  it("widens for the pages visible at the smallest zoom", () => {
    // 1200 pt at 25% shows 4.5 pages: five on either side plus the runway.
    expect(at(50, { minScale: 0.25 })).toEqual({ first: 41, last: 59 });
  });

  it.each([{ viewportHeight: 0 }, { minScale: 0 }, { minScale: NaN }, { pageHeight: 0 }])(
    "mounts every divider when the viewport cannot be measured: %p", overrides => {
      expect(at(50, overrides)).toBeUndefined();
    });
});
