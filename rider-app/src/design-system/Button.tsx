import React from 'react';
import {
  TouchableOpacity,
  Text,
  StyleSheet,
  ActivityIndicator,
  ViewStyle,
  TextStyle,
} from 'react-native';
import { colors, radii, spacing, typography } from './tokens';

export interface ButtonProps {
  title: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'destructive' | 'outline' | 'success';
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
  disabled?: boolean;
  style?: ViewStyle;
  textStyle?: TextStyle;
  icon?: React.ReactNode;
}

export const Button: React.FC<ButtonProps> = ({
  title,
  onPress,
  variant = 'primary',
  size = 'lg',
  loading = false,
  disabled = false,
  style,
  textStyle,
  icon,
}) => {
  const isInteractive = !disabled && !loading;

  const getContainerStyle = (): ViewStyle => {
    switch (variant) {
      case 'primary':
        return {
          backgroundColor: disabled ? '#E5E7EB' : colors.primaryYellow,
          borderColor: 'transparent',
        };
      case 'destructive':
        return {
          backgroundColor: disabled ? '#FCA5A5' : colors.primaryRed,
          borderColor: 'transparent',
        };
      case 'secondary':
        return {
          backgroundColor: disabled ? '#F3F4F6' : colors.lightGrey,
          borderColor: colors.borderGrey,
        };
      case 'outline':
        return {
          backgroundColor: 'transparent',
          borderColor: disabled ? '#D1D5DB' : colors.charcoal,
          borderWidth: 1.5,
        };
      case 'success':
        return {
          backgroundColor: disabled ? '#A7F3D0' : '#10B981',
          borderColor: 'transparent',
        };
    }
  };

  const getTextStyle = (): TextStyle => {
    switch (variant) {
      case 'primary':
        return {
          color: disabled ? colors.textMuted : colors.charcoal,
          fontWeight: typography.weights.bold,
        };
      case 'destructive':
      case 'success':
        return {
          color: colors.white,
          fontWeight: typography.weights.bold,
        };
      case 'secondary':
        return {
          color: disabled ? colors.textMuted : colors.charcoal,
          fontWeight: typography.weights.semibold,
        };
      case 'outline':
        return {
          color: disabled ? colors.textMuted : colors.charcoal,
          fontWeight: typography.weights.semibold,
        };
    }
  };

  const getSizeStyle = (): ViewStyle => {
    switch (size) {
      case 'sm':
        return { paddingVertical: spacing.sm, paddingHorizontal: spacing.md, minHeight: 36 };
      case 'md':
        return { paddingVertical: spacing.md, paddingHorizontal: spacing.lg, minHeight: 46 };
      case 'lg':
      default:
        return { paddingVertical: 14, paddingHorizontal: spacing.xl, minHeight: 52 };
    }
  };

  return (
    <TouchableOpacity
      activeOpacity={0.8}
      onPress={isInteractive ? onPress : undefined}
      style={[
        styles.base,
        getContainerStyle(),
        getSizeStyle(),
        style,
      ]}
      accessibilityRole="button"
      accessibilityState={{ disabled: !isInteractive }}
    >
      {loading ? (
        <ActivityIndicator
          size="small"
          color={variant === 'destructive' || variant === 'success' ? colors.white : colors.charcoal}
        />
      ) : (
        <>
          {icon ? <>{icon}</> : null}
          <Text
            style={[styles.text, getTextStyle(), textStyle]}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.82}
          >
            {title}
          </Text>
        </>
      )}
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  base: {
    borderRadius: radii.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  text: {
    fontSize: typography.sizes.md,
    textAlign: 'center',
    flexShrink: 1,
  },
});
