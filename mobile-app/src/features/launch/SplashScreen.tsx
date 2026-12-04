import React, { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Image,
  Platform,
  StatusBar,
  StyleSheet,
  useWindowDimensions,
  View
} from 'react-native';
import { BRAND_COLORS } from '../../design-system/theme/colors';

export interface SplashScreenProps {
  /**
   * Called when the splash screen presentation has completed and the app can transition.
   */
  onFinish?: () => void;
  /**
   * Signal indicating the application background initialization is ready.
   * If not provided, the splash screen will self-transition after a brief, smooth presentation.
   */
  isReady?: boolean;
  /**
   * Minimum duration (in milliseconds) the splash screen remains visible.
   * Prevents jarring micro-flashes on fast devices. Defaults to 900ms.
   */
  minimumDurationMs?: number;
}

// Local static asset for zero-network instantaneous rendering
export const JESFI_LOGO_ASSET = require('../../../assets/branding/jesfi-logo.png');

export const SplashScreen: React.FC<SplashScreenProps> = ({
  onFinish,
  isReady = true,
  minimumDurationMs = 900
}) => {
  const { width, height } = useWindowDimensions();
  const [reduceMotion, setReduceMotion] = useState(false);
  const [minTimeElapsed, setMinTimeElapsed] = useState(false);

  // Animation values
  const opacityAnim = useRef(new Animated.Value(0)).current;
  const scaleAnim = useRef(new Animated.Value(0.96)).current;
  const exitOpacityAnim = useRef(new Animated.Value(1)).current;

  // Refined logo size (scaled down from original 180 to 210 px) with smooth rounded corners
  const logoDimension = Math.round(
    Math.min(Math.max(width * 0.36, 135), 160)
  );
  const logoRadius = Math.round(logoDimension * 0.22);

  // Check reduced motion accessibility setting
  useEffect(() => {
    let isMounted = true;
    AccessibilityInfo.isReduceMotionEnabled().then(enabled => {
      if (isMounted) setReduceMotion(enabled);
    }).catch(() => {});

    const sub = AccessibilityInfo.addEventListener(
      'reduceMotionChanged',
      enabled => {
        if (isMounted) setReduceMotion(enabled);
      }
    );

    return () => {
      isMounted = false;
      sub?.remove?.();
    };
  }, []);

  // Entrance animation
  useEffect(() => {
    if (reduceMotion) {
      opacityAnim.setValue(1);
      scaleAnim.setValue(1);
      return;
    }

    Animated.parallel([
      Animated.timing(opacityAnim, {
        toValue: 1,
        duration: 350,
        useNativeDriver: true
      }),
      Animated.timing(scaleAnim, {
        toValue: 1,
        duration: 350,
        useNativeDriver: true
      })
    ]).start();
  }, [reduceMotion, opacityAnim, scaleAnim]);

  // Minimum presentation timer to ensure a comfortable, stable brand appearance
  useEffect(() => {
    const timer = setTimeout(() => {
      setMinTimeElapsed(true);
    }, minimumDurationMs);

    return () => clearTimeout(timer);
  }, [minimumDurationMs]);

  // Transition out when both minimum display time has elapsed and app readiness is confirmed
  useEffect(() => {
    if (minTimeElapsed && isReady) {
      if (reduceMotion) {
        onFinish?.();
        return;
      }

      Animated.timing(exitOpacityAnim, {
        toValue: 0,
        duration: 250,
        useNativeDriver: true
      }).start(() => {
        onFinish?.();
      });
    }
  }, [minTimeElapsed, isReady, reduceMotion, exitOpacityAnim, onFinish]);

  return (
    <Animated.View
      style={[
        styles.container,
        {
          backgroundColor: BRAND_COLORS.yellow,
          opacity: exitOpacityAnim
        }
      ]}
      accessibilityRole="image"
      accessibilityLabel="JesFi Hyperlocal Grocery Delivery Splash Screen"
    >
      <StatusBar
        barStyle="dark-content"
        backgroundColor={BRAND_COLORS.yellow}
        translucent={Platform.OS === 'android'}
      />

      <Animated.View
        style={[
          styles.logoContainer,
          {
            opacity: opacityAnim,
            transform: [{ scale: scaleAnim }]
          }
        ]}
      >
        <Image
          source={JESFI_LOGO_ASSET}
          style={{
            width: logoDimension,
            height: logoDimension,
            borderRadius: logoRadius,
            overflow: 'hidden'
          }}
          resizeMode="contain"
        />
      </Animated.View>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  container: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: BRAND_COLORS.yellow,
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 999999
  },
  logoContainer: {
    justifyContent: 'center',
    alignItems: 'center'
  }
});

export default SplashScreen;
