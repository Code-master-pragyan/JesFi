import React from 'react';
import {
  StyleSheet,
  Text,
  View,
  ViewStyle
} from 'react-native';
import { useTheme } from '../../theme/ThemeContext';

export type BadgeVariant = 'brand' | 'success' | 'warning' | 'error' | 'info' | 'neutral';
export type BadgeSize = 'sm' | 'md';

export interface BadgeProps {
  label: string;
  variant?: BadgeVariant;
  size?: BadgeSize;
  style?: ViewStyle;
}

export const Badge: React.FC<BadgeProps> = ({
  label,
  variant = 'brand',
  size = 'md',
  style
}) => {
  const { theme } = useTheme();

  let backgroundColor: string;
  let textColor: string;

  switch (variant) {
    case 'brand':
      backgroundColor = theme.colors.brandPrimary;
      textColor = theme.colors.textOnBrand;
      break;
    case 'success':
      backgroundColor = theme.colors.semantic.successBg;
      textColor = theme.colors.semantic.success;
      break;
    case 'warning':
      backgroundColor = theme.colors.semantic.warningBg;
      textColor = theme.colors.semantic.warning;
      break;
    case 'error':
      backgroundColor = theme.colors.semantic.errorBg;
      textColor = theme.colors.semantic.error;
      break;
    case 'info':
      backgroundColor = theme.colors.semantic.infoBg;
      textColor = theme.colors.semantic.info;
      break;
    case 'neutral':
      backgroundColor = theme.colors.surfaceSecondary;
      textColor = theme.colors.textSecondary;
      break;
  }

  const isSmall = size === 'sm';
  const paddingHorizontal = isSmall ? 6 : 10;
  const paddingVertical = isSmall ? 2 : 4;
  const fontSize = isSmall ? 10 : 12;

  return (
    <View
      style={[
        styles.badge,
        {
          backgroundColor,
          borderRadius: theme.radius.full,
          paddingHorizontal,
          paddingVertical
        },
        style
      ]}
    >
      <Text
        style={[
          styles.label,
          {
            color: textColor,
            fontSize,
            fontWeight: '700'
          }
        ]}
      >
        {label}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  badge: {
    alignSelf: 'flex-start',
    alignItems: 'center',
    justifyContent: 'center'
  },
  label: {
    textTransform: 'uppercase',
    letterSpacing: 0.4
  }
});

