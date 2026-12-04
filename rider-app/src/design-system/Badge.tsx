import React from 'react';
import { View, Text, StyleSheet, ViewStyle, TextStyle } from 'react-native';
import { colors, radii, spacing, typography } from './tokens';

export type BadgeVariant =
  | 'pending'
  | 'ready'
  | 'out_for_delivery'
  | 'delivered'
  | 'cancelled'
  | 'cod'
  | 'neutral';

export interface BadgeProps {
  label: string;
  variant?: BadgeVariant;
  style?: ViewStyle;
  textStyle?: TextStyle;
}

export const Badge: React.FC<BadgeProps> = ({
  label,
  variant = 'neutral',
  style,
  textStyle,
}) => {
  const getBadgeColors = (): { bg: string; text: string } => {
    switch (variant) {
      case 'ready':
        return { bg: '#FEF08A', text: '#854D0E' };
      case 'out_for_delivery':
        return { bg: '#DBEAFE', text: '#1E40AF' };
      case 'delivered':
        return { bg: '#DCFCE7', text: '#166534' };
      case 'cancelled':
        return { bg: '#FEE2E2', text: '#991B1B' };
      case 'cod':
        return { bg: colors.codBadgeBackground, text: colors.codBadgeText };
      case 'pending':
        return { bg: '#FED7AA', text: '#9A3412' };
      case 'neutral':
      default:
        return { bg: colors.lightGrey, text: colors.textSecondary };
    }
  };

  const { bg, text } = getBadgeColors();

  return (
    <View style={[styles.badge, { backgroundColor: bg }, style]}>
      <Text style={[styles.text, { color: text }, textStyle]}>
        {label}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  badge: {
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: spacing.xs,
    borderRadius: radii.pill,
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.bold,
    letterSpacing: 0.3,
    textTransform: 'uppercase',
  },
});
