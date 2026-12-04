import React from 'react';
import {
  StyleSheet,
  TouchableOpacity,
  ViewStyle
} from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { Icon } from './Icon';

export interface BackButtonProps {
  onPress: () => void;
  color?: string;
  style?: ViewStyle;
}

export const BackButton: React.FC<BackButtonProps> = ({
  onPress,
  color,
  style
}) => {
  const { theme } = useTheme();

  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.7}
      hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
      accessibilityRole="button"
      accessibilityLabel="Go back"
      style={[
        styles.button,
        {
          minWidth: theme.spacing.minTouchTarget,
          minHeight: theme.spacing.minTouchTarget
        },
        style
      ]}
    >
      <Icon
        name="chevron-back"
        size="lg"
        color={color || theme.colors.textPrimary}
      />
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  button: {
    alignItems: 'center',
    justifyContent: 'center'
  }
});

