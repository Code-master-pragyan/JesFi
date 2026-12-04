import React, { useRef } from 'react';
import {
  StyleSheet,
  Text,
  TextInput as RNTextInput,
  TouchableOpacity,
  View,
  ViewStyle
} from 'react-native';
import { useTheme } from '../../theme/ThemeContext';

export interface OtpInputProps {
  length?: number;
  value: string;
  onChangeOtp: (otp: string) => void;
  errorMessage?: string;
  containerStyle?: ViewStyle;
}

export const OtpInput: React.FC<OtpInputProps> = ({
  length = 6,
  value,
  onChangeOtp,
  errorMessage,
  containerStyle
}) => {
  const { theme } = useTheme();
  const hiddenInputRef = useRef<RNTextInput>(null);

  const hasError = Boolean(errorMessage);

  const digits = value.split('').slice(0, length);
  while (digits.length < length) {
    digits.push('');
  }

  const handleContainerPress = () => {
    hiddenInputRef.current?.focus();
  };

  return (
    <View style={[styles.wrapper, containerStyle]}>
      {/* Hidden native input for soft keyboard handling */}
      <RNTextInput
        ref={hiddenInputRef}
        value={value}
        onChangeText={(text) => {
          const cleaned = text.replace(/[^0-9]/g, '').slice(0, length);
          onChangeOtp(cleaned);
        }}
        keyboardType="number-pad"
        maxLength={length}
        style={styles.hiddenInput}
        caretHidden
      />

      <TouchableOpacity
        activeOpacity={1}
        onPress={handleContainerPress}
        style={styles.boxesRow}
      >
        {digits.map((digit, index) => {
          const isCurrent = value.length === index;
          const isFilled = Boolean(digit);

          let borderColor = theme.colors.border;
          if (hasError) {
            borderColor = theme.colors.semantic.error;
          } else if (isCurrent) {
            borderColor = theme.colors.brandPrimary;
          } else if (isFilled) {
            borderColor = theme.colors.borderFocus;
          }

          return (
            <View
              key={index}
              style={[
                styles.box,
                {
                  backgroundColor: theme.colors.inputBackground,
                  borderColor,
                  borderRadius: theme.radius.md
                }
              ]}
            >
              <Text
                style={[
                  styles.digit,
                  {
                    color: theme.colors.textPrimary,
                    fontSize: theme.typography.screenHeading.fontSize,
                    fontWeight: '700'
                  }
                ]}
              >
                {digit}
              </Text>
            </View>
          );
        })}
      </TouchableOpacity>

      {hasError && (
        <Text
          style={[
            styles.errorText,
            { color: theme.colors.semantic.error, fontSize: theme.typography.caption.fontSize }
          ]}
        >
          {errorMessage}
        </Text>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    marginVertical: 12,
    alignItems: 'center',
    width: '100%'
  },
  hiddenInput: {
    position: 'absolute',
    opacity: 0,
    width: 1,
    height: 1
  },
  boxesRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    width: '100%',
    maxWidth: 320
  },
  box: {
    width: 46,
    height: 52,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center'
  },
  digit: {
    textAlign: 'center'
  },
  errorText: {
    marginTop: 8,
    textAlign: 'center'
  }
});

