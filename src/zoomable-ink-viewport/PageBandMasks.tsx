import React from 'react';
import { StyleSheet } from 'react-native';
import Animated, { useAnimatedStyle, useDerivedValue } from 'react-native-reanimated';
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
  // Each mask is a full-height view moved with a transform, so pinching and
  // scrolling never trigger a native layout pass.
  const edges = useDerivedValue(() => getPageBandScreenEdges(scale.value, translateY.value,
    containerHeight.value, contentPadding.value, pageIndex.value, pageHeight.value));
  const topStyle = useAnimatedStyle(() => {
    const height = containerHeight.value;
    return { transform: [{ translateY: Math.max(0, Math.min(height, edges.value.top)) - height }] };
  });
  const bottomStyle = useAnimatedStyle(() => {
    const height = containerHeight.value;
    return { transform: [{ translateY: Math.max(0, Math.min(height, edges.value.bottom)) }] };
  });
  return (
    <>
      <Animated.View testID="ink-viewport-page-mask-top" style={[styles.mask, { backgroundColor: color }, topStyle]} />
      <Animated.View testID="ink-viewport-page-mask-bottom" style={[styles.mask, { backgroundColor: color }, bottomStyle]} />
    </>
  );
}

const styles = StyleSheet.create({
  mask: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: '100%',
    zIndex: 10,
  },
});
