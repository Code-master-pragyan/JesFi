import React from 'react';
import { StyleSheet, View, ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../theme/ThemeContext';

export type IconName = keyof typeof Ionicons.glyphMap;

export interface IconProps {
  name: IconName;
  size?: 'sm' | 'md' | 'lg' | 'xl' | 'xxl' | number;
  color?: string;
  active?: boolean;
  activeColor?: string;
  style?: ViewStyle;
}

export const Icon: React.FC<IconProps> = ({
  name,
  size = 'md',
  color,
  active = false,
  activeColor,
  style
}) => {
  const { theme } = useTheme();

  const resolvedSize = typeof size === 'number' ? size : theme.icons[size];

  const resolvedColor = active
    ? (activeColor || theme.colors.brandPrimaryDark || theme.colors.textPrimary)
    : (color || theme.colors.textSecondary);

  return (
    <View style={[styles.container, style]}>
      <Ionicons
        name={name}
        size={resolvedSize}
        color={resolvedColor}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center'
  }
});

