import React, { useState } from 'react';
import {
  StyleSheet,
  Text,
  TextInput as RNTextInput,
  View,
  ViewStyle
} from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { Icon } from '../Navigation/Icon';

export interface PhoneInputProps {
  value: string;
  onChangeText: (text: string) => void;
  label?: string;
  errorMessage?: string;
  helperText?: string;
  editable?: boolean;
  containerStyle?: ViewStyle;
}

export const PhoneInput: React.FC<PhoneInputProps> = ({
  value,
  onChangeText,
  label = 'Phone Number',
  errorMessage,
  helperText = 'We will send a verification code to this mobile number.',
  editable = true,
  containerStyle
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

  // Sanitize numeric input (10 digits max for Indian numbers)
  const handleTextChange = (text: string) => {
    const cleaned = text.replace(/[^0-9]/g, '').slice(0, 10);
    onChangeText(cleaned);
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
          styles.container,
          {
            backgroundColor: editable ? theme.colors.inputBackground : theme.colors.surfaceSecondary,
            borderColor,
            borderRadius: theme.radius.md,
            paddingHorizontal: theme.spacing.inputPadding
          }
        ]}
      >
        {/* Country Code Prefix */}
        <View
          style={[
            styles.prefixContainer,
            {
              borderRightColor: theme.colors.divider,
              paddingRight: theme.spacing.sm
            }
          ]}
        >
          <Text style={styles.flagIcon}>🇮🇳</Text>
          <Text
            style={[
              styles.prefixText,
              {
                color: theme.colors.textPrimary,
                fontSize: theme.typography.body.fontSize,
                fontWeight: '700'
              }
            ]}
          >
            +91
          </Text>
        </View>

        <RNTextInput
          value={value}
          onChangeText={handleTextChange}
          editable={editable}
          keyboardType="phone-pad"
          placeholder="98765 43210"
          placeholderTextColor={theme.colors.textDisabled}
          maxLength={10}
          onFocus={() => setIsFocused(true)}
          onBlur={() => setIsFocused(false)}
          style={[
            styles.input,
            {
              color: theme.colors.textPrimary,
              fontSize: theme.typography.body.fontSize
            }
          ]}
        />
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
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1.5,
    minHeight: 48
  },
  prefixContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRightWidth: 1,
    marginRight: 10
  },
  flagIcon: {
    fontSize: 18,
    marginRight: 6
  },
  prefixText: {
    marginRight: 4
  },
  input: {
    flex: 1,
    paddingVertical: 10,
    letterSpacing: 1.5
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

