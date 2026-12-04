import React, { useEffect, useRef } from 'react';
import { View, Text, StyleSheet, Animated } from 'react-native';
import { TrackingConnectionState } from '../../../services/trackingSocketService';

interface TrackingConnectionIndicatorProps {
  state: TrackingConnectionState;
}

export const TrackingConnectionIndicator: React.FC<TrackingConnectionIndicatorProps> = ({ state }) => {
  const pulseAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (state === 'live' || state === 'connecting' || state === 'reconnecting') {
      const loop = Animated.loop(
        Animated.sequence([
          Animated.timing(pulseAnim, {
            toValue: 0.35,
            duration: 800,
            useNativeDriver: true,
          }),
          Animated.timing(pulseAnim, {
            toValue: 1,
            duration: 800,
            useNativeDriver: true,
          }),
        ])
      );
      loop.start();
      return () => loop.stop();
    } else {
      pulseAnim.setValue(1);
    }
  }, [state, pulseAnim]);

  const getConfig = () => {
    switch (state) {
      case 'live':
        return {
          label: 'Live Tracking',
          color: '#059669',
          bgColor: '#ECFDF5',
          borderColor: '#A7F3D0',
        };
      case 'connecting':
        return {
          label: 'Connecting...',
          color: '#D97706',
          bgColor: '#FFFBEB',
          borderColor: '#FDE68A',
        };
      case 'reconnecting':
        return {
          label: 'Reconnecting...',
          color: '#EA580C',
          bgColor: '#FFF7ED',
          borderColor: '#FFEDD5',
        };
      case 'disconnected':
      default:
        return {
          label: 'Offline',
          color: '#6B7280',
          bgColor: '#F9FAFB',
          borderColor: '#E5E7EB',
        };
    }
  };

  const config = getConfig();

  return (
    <View
      style={[
        styles.container,
        { backgroundColor: config.bgColor, borderColor: config.borderColor },
      ]}
      accessibilityRole="text"
      accessibilityLabel={`Tracking status: ${config.label}`}
    >
      <Animated.View
        style={[
          styles.dot,
          { backgroundColor: config.color, opacity: pulseAnim },
        ]}
      />
      <Text style={[styles.label, { color: config.color }]}>{config.label}</Text>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12,
    borderWidth: 1,
    alignSelf: 'flex-end',
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginRight: 5,
  },
  label: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
});
