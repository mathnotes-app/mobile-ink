import { resolveInkDisplayAppearance } from '../native-ink-canvas/nativeModules';
import React, { memo } from "react";
import { StyleSheet, Text, View } from "react-native";
import NativeInkPageBackground from "../NativeInkPageBackground";
import type { NotebookPage } from "../types";
import { getContinuousEnginePoolRange } from "../utils/continuousEnginePool";
import { styles } from "./styles";
import { INK_PAPER_COLORS, type InkDisplayAppearance } from '../displayAppearance';

const BACKGROUND_WINDOW_SIZE = 7;

export type PageBackgroundsProps = {
  displayAppearance?: InkDisplayAppearance;
  pages: NotebookPage[];
  pageWidth: number;
  pageHeight: number;
  backgroundType: string;
  /** Background of one page; defaults to `backgroundType` for every page. */
  pageBackgroundType?: (page: NotebookPage, pageIndex: number) => string;
  pdfBackgroundBaseUri?: string;
  showPageLabels: boolean;
  visiblePageIndex: number;
};

export const PageBackgrounds = memo(function PageBackgrounds({
  pages,
  pageWidth,
  pageHeight,
  backgroundType: documentBackgroundType,
  pageBackgroundType,
  pdfBackgroundBaseUri,
  showPageLabels,
  visiblePageIndex,
  displayAppearance: requestedAppearance = 'light',
}: PageBackgroundsProps) {
  const displayAppearance = resolveInkDisplayAppearance(requestedAppearance);
  const renderRange = getContinuousEnginePoolRange(
    visiblePageIndex, pages.length, BACKGROUND_WINDOW_SIZE,
  );
  const renderedPages = [];

  for (
    let pageIndex = renderRange.startIndex;
    pageIndex <= renderRange.endIndex;
    pageIndex += 1
  ) {
    const page = pages[pageIndex];
    if (page) {
      renderedPages.push({ page, pageIndex });
    }
  }

  return (
    <>
      <View pointerEvents="none" style={[StyleSheet.absoluteFillObject, { backgroundColor: INK_PAPER_COLORS[displayAppearance] }]} />
      {renderedPages.map(({ page, pageIndex }) => {
        const backgroundType = pageBackgroundType?.(page, pageIndex) ?? documentBackgroundType;
        const pdfBackgroundUri = backgroundType === "pdf" && pdfBackgroundBaseUri
          ? `${pdfBackgroundBaseUri}#page=${page.pdfPageNumber || pageIndex + 1}`
          : undefined;

        return (
          <View
            key={`mobile-ink-page-background-${page.id}`}
            pointerEvents="none"
            style={[
              styles.page,
              {
                backgroundColor: INK_PAPER_COLORS[displayAppearance],
                top: pageIndex * pageHeight,
                width: pageWidth,
                height: pageHeight,
              },
            ]}
          >
            {backgroundType !== 'plain' && (
              <NativeInkPageBackground
                style={StyleSheet.absoluteFillObject}
                backgroundType={backgroundType}
                pdfBackgroundUri={pdfBackgroundUri}
                displayAppearance={displayAppearance}
              />
            )}
            {showPageLabels ? (
              <Text style={[styles.pageLabel, displayAppearance === 'dark' && { color: '#B5B5B5' }]}>{pageIndex + 1}</Text>
            ) : null}
          </View>
        );
      })}
    </>
  );
});

export type PageBreaksProps = {
  displayAppearance?: InkDisplayAppearance;
  pages: NotebookPage[];
  pageHeight: number;
  /** Mount only the dividers in this range; every divider when omitted. */
  range?: PageBreakRange;
};

/** Page indexes whose top divider is mounted, both ends included. */
export type PageBreakRange = { first: number; last: number };

/** Pages kept mounted beyond the viewport, so a fast scroll does not outrun them. */
const PAGE_BREAK_RUNWAY = 4;

/**
 * Dividers that can be on screen around the visible page at the smallest
 * allowed zoom, plus a runway on both sides. Undefined (mount them all) when
 * the viewport cannot be measured.
 */
export function pageBreakRange({ visiblePageIndex, pageCount, pageHeight, viewportHeight, minScale }: {
  visiblePageIndex: number; pageCount: number; pageHeight: number; viewportHeight: number; minScale: number;
}): PageBreakRange | undefined {
  const pagesInView = viewportHeight / (pageHeight * minScale);
  if (!Number.isFinite(pagesInView) || pagesInView <= 0) return undefined;
  const reach = Math.ceil(pagesInView) + PAGE_BREAK_RUNWAY;
  return { first: Math.max(1, visiblePageIndex - reach), last: Math.min(pageCount - 1, visiblePageIndex + reach) };
}

export const PageBreaks = memo(function PageBreaks({
  displayAppearance = 'light',
  pages,
  pageHeight,
  range,
}: PageBreaksProps) {
  const first = range?.first ?? 1;
  return (
    <>
      {pages.slice(first, range ? range.last + 1 : undefined).map((page, offset) => (
        <View
          key={`mobile-ink-page-break-${page.id}`}
          testID={`ink-page-boundary-${first + offset}`}
          collapsable={false}
          pointerEvents="none"
          style={[
            styles.pageBreak,
            displayAppearance === 'dark' && { backgroundColor: '#525252' },
            { top: (first + offset) * pageHeight - StyleSheet.hairlineWidth / 2 },
          ]}
        />
      ))}
    </>
  );
});
