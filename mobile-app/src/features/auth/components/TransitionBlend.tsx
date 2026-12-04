import React from 'react';
import { StyleSheet, View, ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { BRAND_COLORS } from '../../../design-system/theme/colors';

interface TransitionBlendProps {
  height?: number;
  style?: ViewStyle;
}

/**
 * Organic, smooth multi-stop blended transition from JesFi Brand Yellow (#FFE500)
 * into Clean White (#FFFFFF).
 * Eliminates harsh horizontal dividers and delivers a premium blurred gradient look.
 */
export const TransitionBlend: React.FC<TransitionBlendProps> = ({
  height = 80,
  style
}) => {
  return (
    <View style={[styles.container, { height }, style]}>
      <LinearGradient
        colors={[
          BRAND_COLORS.yellow,
          'rgba(255, 234, 40, 0.95)',
          'rgba(255, 242, 120, 0.85)',
          'rgba(255, 248, 200, 0.7)',
          'rgba(255, 252, 235, 0.9)',
          '#FFFFFF'
        ]}
        locations={[0, 0.2, 0.45, 0.7, 0.88, 1]}
        style={StyleSheet.absoluteFillObject}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    width: '100%',
    position: 'relative',
    overflow: 'hidden'
  }
});

export default TransitionBlend;
