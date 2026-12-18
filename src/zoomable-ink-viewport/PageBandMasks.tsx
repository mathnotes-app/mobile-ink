import React from 'react';
import { StyleSheet } from 'react-native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import type { SharedValue } from 'react-native-reanimated';
import { getPageBandScreenEdges } from './pagedNavigation';

type PageBandMasksProps = {
  color: string;
  scale: SharedValue<number>;
  translateY: SharedValue<number>;
  containerHeight: SharedValue<number>;
  contentPadding: SharedValue<number>;
  pageIndex: SharedValue<number>;
  pageHeight: SharedValue<number>;
};

/**
 * Covers everything above and below the shown page in horizontal paging, so
 * stacked neighbors are never visible. The masks also take touches there, so
 * a pencil cannot draw on a page the user cannot see.
 */
export function PageBandMasks({
  color, scale, translateY, containerHeight, contentPadding, pageIndex, pageHeight,
}: PageBandMasksProps) {
  const topStyle = useAnimatedStyle(() => {
    const edges = getPageBandScreenEdges(scale.value, translateY.value, containerHeight.value,
      contentPadding.value, pageIndex.value, pageHeight.value);
    return { height: Math.max(0, Math.min(containerHeight.value, edges.top)) };
  });
  const bottomStyle = useAnimatedStyle(() => {
    const edges = getPageBandScreenEdges(scale.value, translateY.value, containerHeight.value,
      contentPadding.value, pageIndex.value, pageHeight.value);
    const top = Math.max(0, Math.min(containerHeight.value, edges.bottom));
    return { top, height: Math.max(0, containerHeight.value - top) };
  });
  return (
    <>
      <Animated.View testID="ink-viewport-page-mask-top" style={[styles.mask, styles.top, { backgroundColor: color }, topStyle]} />
      <Animated.View testID="ink-viewport-page-mask-bottom" style={[styles.mask, { backgroundColor: color }, bottomStyle]} />
    </>
  );
}

const styles = StyleSheet.create({
  mask: {
    position: 'absolute',
    left: 0,
    right: 0,
    zIndex: 10,
  },
  top: {
    top: 0,
  },
});
