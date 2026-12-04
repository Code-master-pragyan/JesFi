import React from 'react';
import { View, StyleSheet, ViewStyle } from 'react-native';
import { colors, radii, shadows, spacing } from './tokens';

export interface CardProps {
  children: React.ReactNode;
  style?: ViewStyle;
  variant?: 'elevated' | 'outlined' | 'subtle';
  padding?: keyof typeof spacing;
}

export const Card: React.FC<CardProps> = ({
  children,
  style,
  variant = 'outlined',
  padding = 'lg',
}) => {
  const getVariantStyle = (): ViewStyle => {
    switch (variant) {
      case 'elevated':
        return {
          backgroundColor: colors.surfaceCard,
          borderColor: colors.borderGrey,
          borderWidth: 1,
          ...shadows.card,
        };
      case 'subtle':
        return {
          backgroundColor: colors.lightGrey,
          borderColor: 'transparent',
          borderWidth: 0,
        };
      case 'outlined':
      default:
        return {
          backgroundColor: colors.surfaceCard,
          borderColor: colors.borderGrey,
          borderWidth: 1,
        };
    }
  };

  return (
    <View
      style={[
        styles.base,
        getVariantStyle(),
        { padding: spacing[padding] },
        style,
      ]}
    >
      {children}
    </View>
  );
};

const styles = StyleSheet.create({
  base: {
    borderRadius: radii.lg,
  },
});
