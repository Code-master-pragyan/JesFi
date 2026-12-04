import React, { useRef, useState, useEffect } from 'react';
import {
  ActivityIndicator,
  Animated,
  Dimensions,
  Easing,
  PanResponder,
  StyleSheet,
  Text,
  View,
  ViewStyle
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BRAND_COLORS } from '../../../design-system/theme/colors';
import { Icon } from '../../../design-system/components/Navigation/Icon';

export interface PlaceOrderButtonProps {
  totalAmount: number;
  isSubmitting: boolean;
  disabled?: boolean;
  disabledLabel?: string;
  onPlaceOrder: () => void | Promise<void>;
  style?: ViewStyle;
}

const THUMB_SIZE = 58;
const TRACK_PADDING = 6;
const TRACK_HEIGHT = 70;
const CAPSULE_RADIUS = TRACK_HEIGHT / 2 + 4;

/**
 * Stage 3.3.3 — Modern Swipe Capsule with Organic Inside-Curved Curtain
 *
 * Implements a floating white capsule with a swipe-to-proceed thumb:
 * - Floating white capsule with crisp JesFi yellow border (#FFE500).
 * - Active entity wave radius pulse animating behind the arrow thumb at rest.
 * - Dynamic pulled yellow curtain connected at a single point to the button's left-center border.
 * - Organic inside (concave) curve that stretches in 1:1 synchronization with the button.
 * - Smoothly dissolves prompt text as the button glides over it like a curtain.
 * - After swiping, the thumb is cleanly removed and replaced by a centered loading spinner
 *   with "Proceeding to Payment..." transitioning seamlessly to PaymentSelectionScreen.
 */
export const PlaceOrderButton: React.FC<PlaceOrderButtonProps> = ({
  totalAmount,
  isSubmitting,
  disabled = false,
  disabledLabel,
  onPlaceOrder,
  style
}) => {
  const insets = useSafeAreaInsets();
  const isButtonDisabled = disabled || isSubmitting;

  const windowWidth = Dimensions.get('window').width;
  // Pre-calculate fallback swipe distance immediately so it's non-zero before onLayout
  const fallbackMaxSwipe = Math.max(0, windowWidth - 32 - THUMB_SIZE - (TRACK_PADDING * 2));

  const [trackWidth, setTrackWidth] = useState<number>(0);
  const [hasSwiped, setHasSwiped] = useState<boolean>(false);

  const panX = useRef(new Animated.Value(0)).current;

  // Active Entity wave radius pulse, touch widen, and continuous arrow glide animations
  const waveAnim1 = useRef(new Animated.Value(0)).current;
  const waveAnim2 = useRef(new Animated.Value(0)).current;
  const touchExpandAnim = useRef(new Animated.Value(0)).current;
  const arrowSlideAnim = useRef(new Animated.Value(0)).current;

  // Live refs to avoid closure stale-state trapping inside PanResponder
  const maxSwipeRef = useRef<number>(fallbackMaxSwipe);
  const isButtonDisabledRef = useRef<boolean>(isButtonDisabled);
  const hasSwipedRef = useRef<boolean>(false);
  const onPlaceOrderRef = useRef(onPlaceOrder);

  isButtonDisabledRef.current = isButtonDisabled;
  hasSwipedRef.current = hasSwiped;
  onPlaceOrderRef.current = onPlaceOrder;

  // Continuous rhythmic wave pulse + forward-and-back arrow glide synced to 2200ms
  useEffect(() => {
    if (isButtonDisabled || hasSwiped) {
      waveAnim1.setValue(0);
      waveAnim2.setValue(0);
      arrowSlideAnim.setValue(0);
      return;
    }

    const anim1 = Animated.loop(
      Animated.timing(waveAnim1, {
        toValue: 1,
        duration: 2200,
        easing: Easing.out(Easing.ease),
        useNativeDriver: false
      })
    );

    const anim2 = Animated.sequence([
      Animated.delay(1100),
      Animated.loop(
        Animated.timing(waveAnim2, {
          toValue: 1,
          duration: 2200,
          easing: Easing.out(Easing.ease),
          useNativeDriver: false
        })
      )
    ]);

    const arrowLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(arrowSlideAnim, {
          toValue: 5.5,
          duration: 750,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: false
        }),
        Animated.timing(arrowSlideAnim, {
          toValue: -2,
          duration: 750,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: false
        }),
        Animated.timing(arrowSlideAnim, {
          toValue: 0,
          duration: 700,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: false
        })
      ])
    );

    anim1.start();
    anim2.start();
    arrowLoop.start();

    return () => {
      anim1.stop();
      anim2.stop();
      arrowLoop.stop();
    };
  }, [isButtonDisabled, hasSwiped]);

  const thumbWidth = touchExpandAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [THUMB_SIZE, THUMB_SIZE + 18]
  });

  const wave1Scale = waveAnim1.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 1.9]
  });
  const wave1Opacity = waveAnim1.interpolate({
    inputRange: [0, 0.2, 0.7, 1],
    outputRange: [0.65, 0.5, 0.2, 0]
  });

  const wave2Scale = waveAnim2.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 1.9]
  });
  const wave2Opacity = waveAnim2.interpolate({
    inputRange: [0, 0.2, 0.7, 1],
    outputRange: [0.65, 0.5, 0.2, 0]
  });

  // Distance from left edge of capsule to the button's left-center border (single connection point)
  const curtainPullPoint = panX.interpolate({
    inputRange: [0, 1000],
    outputRange: [TRACK_PADDING, 1000 + TRACK_PADDING],
    extrapolate: 'clamp'
  });

  // Fade in curtain smoothly as user begins pulling
  const curtainOpacity = panX.interpolate({
    inputRange: [0, 3, 14],
    outputRange: [0, 0.7, 1],
    extrapolate: 'clamp'
  });

  // Dissolve text as the button moves over it like a curtain
  const textOpacity = panX.interpolate({
    inputRange: [0, 20, 60, 100],
    outputRange: [1, 0.85, 0.3, 0],
    extrapolate: 'clamp'
  });

  // Fade out resting wave radius as user begins dragging
  const swipeWaveFade = panX.interpolate({
    inputRange: [0, 25],
    outputRange: [1, 0],
    extrapolate: 'clamp'
  });

  useEffect(() => {
    if (trackWidth > 0) {
      maxSwipeRef.current = Math.max(0, trackWidth - THUMB_SIZE - (TRACK_PADDING * 2));
    }
  }, [trackWidth]);

  // Reset swipe state only if submission failed or screen is re-enabled
  useEffect(() => {
    if (!isSubmitting && hasSwiped) {
      setHasSwiped(false);
      Animated.spring(panX, {
        toValue: 0,
        useNativeDriver: false,
        friction: 6
      }).start();
    }
  }, [isSubmitting, hasSwiped]);

  const triggerSuccess = () => {
    // Smooth, professional transition to Payment Method Selection without premature green celebration
    onPlaceOrderRef.current();
  };

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => !isButtonDisabledRef.current && !hasSwipedRef.current,
      onStartShouldSetPanResponderCapture: () => false,
      onMoveShouldSetPanResponder: (_, gesture) => {
        return !isButtonDisabledRef.current && !hasSwipedRef.current && Math.abs(gesture.dx) > 2;
      },
      onMoveShouldSetPanResponderCapture: (_, gesture) => {
        return !isButtonDisabledRef.current && !hasSwipedRef.current && Math.abs(gesture.dx) > 3;
      },
      onPanResponderGrant: () => {
        panX.stopAnimation();
        Animated.spring(touchExpandAnim, {
          toValue: 1,
          useNativeDriver: false,
          friction: 6,
          tension: 120
        }).start();
      },
      onPanResponderMove: (_, gesture) => {
        if (isButtonDisabledRef.current || hasSwipedRef.current) return;
        const currentMax = maxSwipeRef.current > 0 ? maxSwipeRef.current : fallbackMaxSwipe;
        const newX = Math.max(0, Math.min(gesture.dx, currentMax));
        panX.setValue(newX);
      },
      onPanResponderRelease: (_, gesture) => {
        Animated.spring(touchExpandAnim, {
          toValue: 0,
          useNativeDriver: false,
          friction: 6,
          tension: 90
        }).start();
        if (isButtonDisabledRef.current || hasSwipedRef.current) return;
        const currentMax = maxSwipeRef.current > 0 ? maxSwipeRef.current : fallbackMaxSwipe;
        if ((gesture.dx >= currentMax * 0.48 || gesture.vx > 0.4) && currentMax > 0) {
          // Permanently mark swipe as completed so the button does not spring back
          setHasSwiped(true);
          hasSwipedRef.current = true;
          // Complete swipe to end smoothly, then trigger checkout transition
          Animated.timing(panX, {
            toValue: currentMax,
            duration: 120,
            useNativeDriver: false
          }).start(() => {
            triggerSuccess();
          });
        } else {
          // Spring back to start only if release did not meet swipe threshold
          Animated.spring(panX, {
            toValue: 0,
            useNativeDriver: false,
            friction: 6,
            tension: 40
          }).start();
        }
      },
      onPanResponderTerminate: () => {
        Animated.spring(touchExpandAnim, {
          toValue: 0,
          useNativeDriver: false,
          friction: 6,
          tension: 90
        }).start();
      },
      onPanResponderTerminationRequest: () => false,
      onShouldBlockNativeResponder: () => true
    })
  ).current;

  return (
    <View
      style={[styles.wrapper, { paddingBottom: Math.max(insets.bottom + 18, 26) }, style]}
      pointerEvents="box-none"
    >
      {/* Modern Floating White Capsule Swipe Track */}
      <View
        accessibilityRole="button"
        accessibilityLabel={`Swipe to place order of ₹${totalAmount} via Cash on Delivery`}
        style={[
          styles.trackShadowBox,
          isButtonDisabled && styles.trackShadowDisabled
        ]}
      >
        <View
          onLayout={(e) => {
            const w = e.nativeEvent.layout.width;
            if (w > 0) {
              setTrackWidth(w);
              maxSwipeRef.current = Math.max(0, w - THUMB_SIZE - (TRACK_PADDING * 2));
            }
          }}
          {...(!isButtonDisabled && !hasSwiped ? panResponder.panHandlers : {})}
          style={[
            styles.track,
            isButtonDisabled && styles.trackDisabled
          ]}
        >
          {/* Pulled Plain Low-Opacity Yellow Curtain connected to the button's left-center border at a single point */}
          {!isButtonDisabled && !hasSwiped && !isSubmitting && (
            <Animated.View
              pointerEvents="none"
              style={[
                styles.curtainWrapper,
                { opacity: curtainOpacity }
              ]}
            >
              <Animated.View
                style={[
                  styles.pulledCurtainTriangle,
                  { borderLeftWidth: curtainPullPoint }
                ]}
              />
            </Animated.View>
          )}

          {/* Active Entity Wave Radius Animation (allowed to pulse cleanly past capsule boundary) */}
          {!isButtonDisabled && !hasSwiped && !isSubmitting && (
            <>
              <Animated.View
                pointerEvents="none"
                style={[
                  styles.waveCircle,
                  {
                    transform: [
                      { translateX: panX },
                      { scale: wave1Scale }
                    ],
                    opacity: Animated.multiply(wave1Opacity, swipeWaveFade)
                  }
                ]}
              />
              <Animated.View
                pointerEvents="none"
                style={[
                  styles.waveCircle,
                  {
                    transform: [
                      { translateX: panX },
                      { scale: wave2Scale }
                    ],
                    opacity: Animated.multiply(wave2Opacity, swipeWaveFade)
                  }
                ]}
              />
            </>
          )}

          {/* Track Middle Content - Fades out like a curtain as button moves over it, shows clean loading in center after swipe */}
          <Animated.View
            style={[
              styles.trackCenterTextContainer,
              !hasSwiped && !isSubmitting && { opacity: textOpacity }
            ]}
            pointerEvents="none"
          >
            {(isSubmitting || hasSwiped) ? (
              <View style={styles.loadingRow}>
                <ActivityIndicator size="small" color={BRAND_COLORS.charcoal} style={{ marginRight: 8 }} />
                <Text style={styles.btnTextLoading}>Proceeding to Payment...</Text>
              </View>
            ) : (
              <View style={styles.swipePromptRow}>
                <Text
                  style={[
                    styles.trackText,
                    isButtonDisabled && styles.btnTextDisabled
                  ]}
                  numberOfLines={1}
                >
                  {disabled && disabledLabel ? disabledLabel : `Swipe to Place Order · ₹${Math.round(totalAmount)}`}
                </Text>
                {!disabledLabel && !isButtonDisabled && (
                  <Icon name="chevron-forward" size={14} color="#6B7280" style={{ marginLeft: 3 }} />
                )}
              </View>
            )}
          </Animated.View>

          {/* Draggable Circle Thumb - Widens smoothly on touch and glides arrow back & forth */}
          {!hasSwiped && !isSubmitting && (
            <Animated.View
              style={[
                styles.thumb,
                {
                  width: thumbWidth,
                  transform: [{ translateX: panX }],
                  backgroundColor: isButtonDisabled ? '#D1D5DB' : BRAND_COLORS.yellow
                }
              ]}
            >
              <Animated.View style={{ transform: [{ translateX: arrowSlideAnim }] }}>
                <Icon
                  name="arrow-forward"
                  size={24}
                  color={isButtonDisabled ? '#9CA3AF' : BRAND_COLORS.charcoal}
                />
              </Animated.View>
            </Animated.View>
          )}
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: 'transparent',
    paddingHorizontal: 16,
    zIndex: 99,
  },
  trackShadowBox: {
    height: TRACK_HEIGHT,
    borderRadius: CAPSULE_RADIUS,
    backgroundColor: '#FFFFFF',
  },
  trackShadowDisabled: {
    backgroundColor: '#F3F4F6',
  },
  track: {
    height: TRACK_HEIGHT,
    borderRadius: CAPSULE_RADIUS,
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: BRAND_COLORS.yellow,
    overflow: 'visible',
    padding: TRACK_PADDING,
    justifyContent: 'center',
    position: 'relative',
  },
  trackDisabled: {
    backgroundColor: '#F3F4F6',
    borderWidth: 1.5,
    borderColor: '#E5E7EB',
  },
  curtainWrapper: {
    position: 'absolute',
    left: 0,
    top: 0,
    right: 0,
    bottom: 0,
    overflow: 'hidden',
    borderTopLeftRadius: CAPSULE_RADIUS,
    borderBottomLeftRadius: CAPSULE_RADIUS,
    zIndex: 1,
  },
  pulledCurtainTriangle: {
    position: 'absolute',
    left: 0,
    top: 0,
    width: 0,
    height: 0,
    borderTopWidth: TRACK_HEIGHT / 2,
    borderTopColor: 'transparent',
    borderBottomWidth: TRACK_HEIGHT / 2,
    borderBottomColor: 'transparent',
    borderLeftColor: 'rgba(255, 229, 0, 0.28)',
    borderStyle: 'solid',
  },
  waveCircle: {
    position: 'absolute',
    left: TRACK_PADDING,
    top: TRACK_PADDING,
    width: THUMB_SIZE,
    height: THUMB_SIZE,
    borderRadius: THUMB_SIZE / 2,
    backgroundColor: 'rgba(250, 204, 21, 0.28)',
    borderWidth: 1.5,
    borderColor: 'rgba(234, 179, 8, 0.45)',
    zIndex: 2,
  },
  trackCenterTextContainer: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
  swipePromptRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingLeft: THUMB_SIZE + 10,
    paddingRight: 20,
  },
  trackText: {
    fontSize: 15,
    fontWeight: '800',
    color: BRAND_COLORS.charcoal,
    letterSpacing: -0.2,
  },
  btnTextDisabled: {
    color: '#9CA3AF',
    fontWeight: '700',
  },
  thumb: {
    width: THUMB_SIZE,
    height: THUMB_SIZE,
    borderRadius: THUMB_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.20,
    shadowRadius: 5,
    elevation: 6,
    zIndex: 3,
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnTextLoading: {
    fontSize: 14,
    fontWeight: '800',
    color: BRAND_COLORS.charcoal,
    marginLeft: 6,
  }
});

export default PlaceOrderButton;
