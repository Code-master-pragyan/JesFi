import React from 'react';
import {
  StyleSheet,
  TouchableOpacity,
  View,
  ViewStyle
} from 'react-native';
import { useTheme } from '../../theme/ThemeContext';

export interface CardProps {
  children: React.ReactNode;
  variant?: 'elevated' | 'outlined' | 'flat';
  onPress?: () => void;
  style?: ViewStyle;
}

export const Card: React.FC<CardProps> = ({
  children,
  variant = 'outlined',
  onPress,
  style
}) => {
  const { theme } = useTheme();

  let cardStyle: ViewStyle;

  switch (variant) {
    case 'elevated':
      cardStyle = {
        backgroundColor: theme.colors.surfaceElevated,
        borderColor: theme.isDark ? theme.colors.border : 'transparent',
        borderWidth: theme.isDark ? 1 : 0,
        ...theme.elevation.low
      };
      break;
    case 'outlined':
      cardStyle = {
        backgroundColor: theme.colors.surface,
        borderColor: theme.colors.border,
        borderWidth: 1
      };
      break;
    case 'flat':
      cardStyle = {
        backgroundColor: theme.colors.surfaceSecondary,
        borderColor: 'transparent',
        borderWidth: 0
      };
      break;
  }

  const containerStyles = [
    styles.card,
    {
      borderRadius: theme.radius.lg,
      padding: theme.spacing.cardPadding
    },
    cardStyle,
    style
  ];

  if (onPress) {
    return (
      <TouchableOpacity
        activeOpacity={0.8}
        onPress={onPress}
        style={containerStyles}
      >
        {children}
      </TouchableOpacity>
    );
  }

  return (
    <View style={containerStyles}>
      {children}
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    marginVertical: 6,
    width: '100%'
  }
});

