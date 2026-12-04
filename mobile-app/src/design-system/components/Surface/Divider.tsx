import React from 'react';
import { StyleSheet, View, ViewStyle } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';

export interface DividerProps {
  orientation?: 'horizontal' | 'vertical';
  spacing?: number;
  color?: string;
  style?: ViewStyle;
}

export const Divider: React.FC<DividerProps> = ({
  orientation = 'horizontal',
  spacing = 8,
  color,
  style
}) => {
  const { theme } = useTheme();

  const isHorizontal = orientation === 'horizontal';
  const resolvedColor = color || theme.colors.divider;

  return (
    <View
      style={[
        isHorizontal ? styles.horizontal : styles.vertical,
        {
          backgroundColor: resolvedColor,
          marginVertical: isHorizontal ? spacing : 0,
          marginHorizontal: isHorizontal ? 0 : spacing
        },
        style
      ]}
    />
  );
};

const styles = StyleSheet.create({
  horizontal: {
    width: '100%',
    height: 1
  },
  vertical: {
    height: '100%',
    width: 1
  }
});

