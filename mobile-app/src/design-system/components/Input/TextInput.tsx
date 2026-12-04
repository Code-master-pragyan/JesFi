import React, { useState } from 'react';
import {
  StyleSheet,
  Text,
  TextInput as RNTextInput,
  TextInputProps as RNTextInputProps,
  TouchableOpacity,
  View,
  ViewStyle
} from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { Icon, IconName } from '../Navigation/Icon';

export interface TextInputProps extends Omit<RNTextInputProps, 'style'> {
  label?: string;
  helperText?: string;
  errorMessage?: string;
  leftIcon?: IconName;
  rightIcon?: IconName;
  onRightIconPress?: () => void;
  showClearButton?: boolean;
  containerStyle?: ViewStyle;
}

export const TextInput: React.FC<TextInputProps> = ({
  label,
  helperText,
  errorMessage,
  leftIcon,
  rightIcon,
  onRightIconPress,
  showClearButton = false,
  value,
  onChangeText,
  editable = true,
  containerStyle,
  onFocus,
  onBlur,
  ...rest
}) => {
  const { theme } = useTheme();
  const [isFocused, setIsFocused] = useState(false);

  const hasError = Boolean(errorMessage);

  let borderColor = theme.colors.border;
  if (hasError) {
    borderColor = theme.colors.semantic.error;
  } else if (isFocused) {
    borderColor = theme.colors.borderFocus;
  }

  const handleClear = () => {
    if (onChangeText) {
      onChangeText('');
    }
  };

  return (
    <View style={[styles.wrapper, containerStyle]}>
      {label && (
        <Text
          style={[
            styles.label,
            {
              color: hasError ? theme.colors.semantic.error : theme.colors.textPrimary,
              fontSize: theme.typography.caption.fontSize,
              fontWeight: '600'
            }
          ]}
        >
          {label}
        </Text>
      )}

      <View
        style={[
          styles.inputContainer,
          {
            backgroundColor: editable ? theme.colors.inputBackground : theme.colors.surfaceSecondary,
            borderColor,
            borderRadius: theme.radius.md,
            paddingHorizontal: theme.spacing.inputPadding
          }
        ]}
      >
        {leftIcon && (
          <Icon
            name={leftIcon}
            size="md"
            color={hasError ? theme.colors.semantic.error : (isFocused ? theme.colors.textPrimary : theme.colors.textSecondary)}
            style={styles.leftIcon}
          />
        )}

        <RNTextInput
          value={value}
          onChangeText={onChangeText}
          editable={editable}
          placeholderTextColor={theme.colors.textDisabled}
          style={[
            styles.input,
            {
              color: theme.colors.textPrimary,
              fontSize: theme.typography.body.fontSize
            }
          ]}
          onFocus={(e) => {
            setIsFocused(true);
            onFocus?.(e);
          }}
          onBlur={(e) => {
            setIsFocused(false);
            onBlur?.(e);
          }}
          {...rest}
        />

        {showClearButton && Boolean(value) && editable && (
          <TouchableOpacity onPress={handleClear} style={styles.clearBtn} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
            <Icon name="close-circle" size="sm" color={theme.colors.textSecondary} />
          </TouchableOpacity>
        )}

        {rightIcon && (
          <TouchableOpacity
            onPress={onRightIconPress}
            disabled={!onRightIconPress}
            style={styles.rightIcon}
          >
            <Icon
              name={rightIcon}
              size="md"
              color={theme.colors.textSecondary}
            />
          </TouchableOpacity>
        )}
      </View>

      {hasError ? (
        <View style={styles.feedbackRow}>
          <Icon name="alert-circle" size="sm" color={theme.colors.semantic.error} style={{ marginRight: 4 }} />
          <Text
            style={[
              styles.feedbackText,
              { color: theme.colors.semantic.error, fontSize: theme.typography.caption.fontSize }
            ]}
          >
            {errorMessage}
          </Text>
        </View>
      ) : helperText ? (
        <Text
          style={[
            styles.feedbackText,
            { color: theme.colors.textSecondary, fontSize: theme.typography.caption.fontSize }
          ]}
        >
          {helperText}
        </Text>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    marginVertical: 6,
    width: '100%'
  },
  label: {
    marginBottom: 5,
    textTransform: 'uppercase',
    letterSpacing: 0.5
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1.5,
    minHeight: 48
  },
  input: {
    flex: 1,
    paddingVertical: 10
  },
  leftIcon: {
    marginRight: 8
  },
  rightIcon: {
    marginLeft: 8
  },
  clearBtn: {
    padding: 4
  },
  feedbackRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4
  },
  feedbackText: {
    marginTop: 4
  }
});

