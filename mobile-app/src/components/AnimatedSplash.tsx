import React, { useEffect, useRef } from 'react';
import {
  Animated,
  Dimensions,
  Easing,
  Image,
  StyleSheet,
  View,
} from 'react-native';

export interface AnimatedSplashProps {
  onFinish?: () => void;
}

const { width: SCREEN_WIDTH } = Dimensions.get('window');

// Exact branding assets requested: rider image and JesFi text logo
const RIDER_IMAGE = require('../../assets/branding/rider.png');
const JESFI_TEXT_IMAGE = require('../../assets/branding/jesfi-text.png');

export const AnimatedSplash: React.FC<AnimatedSplashProps> = ({ onFinish }) => {
  // Animated driver values using React Native native-driver (100% crash-free, 60-120fps hardware accelerated)
  const translateX = useRef(new Animated.Value(-SCREEN_WIDTH)).current;
  const rotation = useRef(new Animated.Value(0)).current;
  const splashOpacity = useRef(new Animated.Value(1)).current;

  // Proportional sizing based on screen width
  const riderWidth = Math.min(Math.max(SCREEN_WIDTH * 0.44, 150), 220);
  const riderHeight = Math.round(riderWidth * (658 / 1110)); // Natural aspect ratio: 1110x658

  const textWidth = Math.min(Math.max(SCREEN_WIDTH * 0.58, 200), 280);
  const textHeight = Math.round(textWidth * (370 / 1178)); // Natural aspect ratio: 1178x370

  useEffect(() => {
    // 1. Rider slides in from off-screen left to center directly above JesFi text (smooth, gentle glide: 1400ms)
    const slideIn = Animated.timing(translateX, {
      toValue: 0,
      duration: 1400,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });

    // 2. Subtle braking tilt as rider arrives (0deg -> 4deg -> 0deg)
    const brakeTilt = Animated.sequence([
      Animated.timing(rotation, {
        toValue: 4,
        duration: 200,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
      Animated.timing(rotation, {
        toValue: 0,
        duration: 300,
        easing: Easing.inOut(Easing.quad),
        useNativeDriver: true,
      }),
    ]);

    // 3. Hold briefly (~2.4s total presentation time), then fade out (400ms)
    const holdAndFade = Animated.sequence([
      Animated.delay(500), // 1400ms slide + 500ms brake + 500ms hold = 2400ms
      Animated.timing(splashOpacity, {
        toValue: 0,
        duration: 400,
        easing: Easing.inOut(Easing.ease),
        useNativeDriver: true,
      }),
    ]);

    // Execute complete sequence
    Animated.sequence([
      slideIn,
      brakeTilt,
      holdAndFade,
    ]).start(({ finished }) => {
      if (finished && onFinish) {
        onFinish();
      }
    });
  }, [onFinish, rotation, splashOpacity, translateX]);

  const spin = rotation.interpolate({
    inputRange: [0, 4],
    outputRange: ['0deg', '4deg'],
  });

  return (
    <Animated.View
      pointerEvents="auto"
      style={[
        styles.container,
        {
          opacity: splashOpacity,
        },
      ]}
    >
      <View style={styles.contentWrapper}>
        {/* Animated Rider positioned directly above JesFi text */}
        <Animated.View
          style={[
            styles.riderContainer,
            {
              transform: [
                { translateX },
                { rotate: spin },
              ],
            },
          ]}
        >
          <Image
            source={RIDER_IMAGE}
            style={{ width: riderWidth, height: riderHeight }}
            resizeMode="contain"
          />
        </Animated.View>

        {/* Fixed JesFi Text Logo in the center */}
        <View style={styles.textContainer}>
          <Image
            source={JESFI_TEXT_IMAGE}
            style={{ width: textWidth, height: textHeight }}
            resizeMode="contain"
          />
        </View>
      </View>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  container: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#FFE600',
    zIndex: 999,
    justifyContent: 'center',
    alignItems: 'center',
  },
  contentWrapper: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingBottom: 20,
  },
  riderContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  textContainer: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});

export default AnimatedSplash;
