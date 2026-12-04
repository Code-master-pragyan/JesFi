import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Image,
  StatusBar,
  StyleSheet,
  View
} from 'react-native';
import { requireOptionalNativeModule } from 'expo';

const orderSuccessGif = require('../../../../assets/videos/order-success.gif');

// Dynamic loader for NativeVideoPlayer to ensure zero crash risk if ExpoVideo is absent
const getNativeVideoPlayer = (): React.ComponentType<{ onEnd: () => void }> | null => {
  try {
    const hasNative = Boolean(requireOptionalNativeModule('ExpoVideo'));
    if (hasNative) {
      return require('./NativeVideoPlayer').default;
    }
  } catch {
    // Module absent or error loading
  }
  return null;
};

export interface PaymentSuccessVideoViewProps {
  onFinish: () => void;
}

/**
 * Stage 3.3.3C — Full-Screen Payment Success Video Player
 *
 * Plays full-screen video celebration upon order placement:
 * - When ExpoVideo is present: Plays order-success.mp4 natively with full audio.
 * - Zero black screen: Displays poster on first frame while video prepares.
 * - Runs the complete video: Waits until the video finishes before transitioning to OrderConfirmationScreen.
 */
export const PaymentSuccessVideoView: React.FC<PaymentSuccessVideoViewProps> = ({ onFinish }) => {
  const hasFinishedRef = useRef<boolean>(false);
  const fadeAnim = useRef(new Animated.Value(1)).current;
  const onFinishRef = useRef(onFinish);
  onFinishRef.current = onFinish;

  // Lazily resolve native video player
  const NativePlayer = useRef(getNativeVideoPlayer()).current;

  const handleFinish = () => {
    if (hasFinishedRef.current) return;
    hasFinishedRef.current = true;

    Animated.timing(fadeAnim, {
      toValue: 0,
      duration: 300,
      useNativeDriver: true
    }).start(() => {
      onFinishRef.current();
    });
  };

  useEffect(() => {
    // If running in GIF fallback mode (NativePlayer is null), wait for the complete GIF animation (~3.58s)
    if (!NativePlayer) {
      const gifTimer = setTimeout(() => {
        handleFinish();
      }, 3700);
      return () => clearTimeout(gifTimer);
    }

    // When NativePlayer is active, completion is driven by video's onEnd event.
    // Safety timeout (8s) prevents indefinite freeze in case of unexpected hardware stall:
    const fallbackTimer = setTimeout(() => {
      handleFinish();
    }, 8000);

    return () => {
      clearTimeout(fallbackTimer);
    };
  }, [NativePlayer]);

  return (
    <Animated.View style={[styles.container, { opacity: fadeAnim }]}>
      <StatusBar hidden={true} />

      {NativePlayer ? (
        <NativePlayer onEnd={handleFinish} />
      ) : (
        <Image
          source={orderSuccessGif}
          style={styles.media}
          resizeMode="cover"
        />
      )}
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  container: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#E8EAEB',
    zIndex: 99999,
    justifyContent: 'center',
    alignItems: 'center'
  },
  media: {
    width: '100%',
    height: '100%'
  }
});

export default PaymentSuccessVideoView;
