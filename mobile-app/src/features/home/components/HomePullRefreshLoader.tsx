import React, { useEffect, useRef } from 'react';
import {
  Animated,
  StyleSheet,
  View
} from 'react-native';

export interface HomePullRefreshLoaderProps {
  isRefreshing: boolean;
  pullProgress?: number; // 0 to 1
  isPulling?: boolean;
}

export const MAX_LOADER_HEIGHT = 46;

/**
 * Stage 3.3.2A — Minimalist Dynamic Pull-to-Refresh Spacer
 * 
 * Held immediately below the horizontal line of the category tabs
 * and immediately above the showcase banner.
 * 
 * - Seamlessly emerges from the category horizontal line as user pulls down.
 * - Completely transparent background (zero background color).
 * - No text elements: clean, minimal, quick-commerce visual feedback.
 * - Automatically collapses to 0 height when not active, preserving
 *   the zero-gap edge-to-edge layout between the banner and categories.
 */
export const HomePullRefreshLoader: React.FC<HomePullRefreshLoaderProps> = ({
  isRefreshing
}) => {
  const animatedHeight = useRef(new Animated.Value(0)).current;

  // Smoothly open buffer space while refreshing, collapse to 0 when idle
  useEffect(() => {
    if (isRefreshing) {
      Animated.spring(animatedHeight, {
        toValue: MAX_LOADER_HEIGHT,
        useNativeDriver: false,
        friction: 8,
        tension: 50
      }).start();
    } else {
      Animated.timing(animatedHeight, {
        toValue: 0,
        duration: 200,
        useNativeDriver: false
      }).start();
    }
  }, [isRefreshing]);

  return (
    <Animated.View style={[styles.container, { height: animatedHeight }]} />
  );
};

const styles = StyleSheet.create({
  container: {
    width: '100%',
    overflow: 'hidden',
    backgroundColor: 'transparent',
    justifyContent: 'center',
    alignItems: 'center'
  }
});

export default HomePullRefreshLoader;
