import React from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TextStyle,
  TouchableOpacity,
  View,
  ViewStyle
} from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { Icon, IconName } from '../Navigation/Icon';

export type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'destructive';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  size?: ButtonSize;
  disabled?: boolean;
  loading?: boolean;
  leftIcon?: IconName;
  rightIcon?: IconName;
  fullWidth?: boolean;
  style?: ViewStyle;
  labelStyle?: TextStyle;
  accessibilityLabel?: string;
  accessibilityHint?: string;
}

export const Button: React.FC<ButtonProps> = ({
  label,
  onPress,
  variant = 'primary',
  size = 'md',
  disabled = false,
  loading = false,
  leftIcon,
  rightIcon,
  fullWidth = false,
  style,
  labelStyle,
  accessibilityLabel,
  accessibilityHint
}) => {
  const { theme } = useTheme();

  const isInteractive = !disabled && !loading;

  // Variant styling calculation
  let backgroundColor: string;
  let textColor: string;
  let borderColor: string = 'transparent';
  let borderWidth: number = 0;

  switch (variant) {
    case 'primary':
      backgroundColor = theme.colors.brandPrimary;
      textColor = theme.colors.textOnBrand;
      break;
    case 'secondary':
      backgroundColor = theme.colors.surfaceSecondary;
      textColor = theme.colors.textPrimary;
      break;
    case 'outline':
      backgroundColor = 'transparent';
      textColor = theme.colors.textPrimary;
      borderColor = theme.colors.border;
      borderWidth = 1.5;
      break;
    case 'destructive':
      backgroundColor = theme.colors.brandAccent;
      textColor = '#FFFFFF';
      break;
  }

  // Height and spacing by size
  const height = theme.buttonHeight[size];
  const paddingHorizontal = size === 'sm' ? theme.spacing.sm : theme.spacing.lg;
  const fontSize = size === 'sm' ? theme.typography.secondary.fontSize : theme.typography.button.fontSize;
  const iconSize = size === 'sm' ? 'sm' : 'md';

  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={!isInteractive}
      activeOpacity={0.75}
      accessible={true}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel || label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: !isInteractive, busy: loading }}
      style={[
        styles.base,
        {
          backgroundColor,
          height,
          paddingHorizontal,
          borderRadius: theme.radius.md,
          borderColor,
          borderWidth,
          opacity: disabled ? 0.45 : 1,
          alignSelf: fullWidth ? 'stretch' : 'flex-start'
        },
        style
      ]}
    >
      {loading ? (
        <ActivityIndicator
          size="small"
          color={textColor}
        />
      ) : (
        <View style={styles.contentRow}>
          {leftIcon && (
            <Icon
              name={leftIcon}
              size={iconSize}
              color={textColor}
              style={styles.leftIcon}
            />
          )}
          <Text
            style={[
              styles.text,
              {
                color: textColor,
                fontSize,
                fontWeight: theme.typography.button.fontWeight
              },
              labelStyle
            ]}
          >
            {label}
          </Text>
          {rightIcon && (
            <Icon
              name={rightIcon}
              size={iconSize}
              color={textColor}
              style={styles.rightIcon}
            />
          )}
        </View>
      )}
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  base: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44 // Guaranteed minimum touch target
  },
  contentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center'
  },
  text: {
    textAlign: 'center'
  },
  leftIcon: {
    marginRight: 6
  },
  rightIcon: {
    marginLeft: 6
  }
});

