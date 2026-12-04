import React from 'react';
import {
  StyleSheet,
  Text,
  View,
  ViewStyle
} from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { Button } from '../Button/Button';
import { Icon } from '../Navigation/Icon';

export interface ErrorStateProps {
  title?: string;
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
  style?: ViewStyle;
}

export const ErrorState: React.FC<ErrorStateProps> = ({
  title = 'Something went wrong',
  message,
  onRetry,
  retryLabel = 'Try Again',
  style
}) => {
  const { theme } = useTheme();

  return (
    <View style={[styles.container, style]}>
      <View
        style={[
          styles.iconCircle,
          {
            backgroundColor: theme.colors.semantic.errorBg,
            borderRadius: theme.radius.full
          }
        ]}
      >
        <Icon
          name="alert-circle-outline"
          size="xxl"
          color={theme.colors.semantic.error}
        />
      </View>

      <Text
        style={[
          styles.title,
          {
            color: theme.colors.textPrimary,
            fontSize: theme.typography.sectionHeading.fontSize,
            fontWeight: theme.typography.sectionHeading.fontWeight
          }
        ]}
      >
        {title}
      </Text>

      <Text
        style={[
          styles.message,
          {
            color: theme.colors.textSecondary,
            fontSize: theme.typography.body.fontSize
          }
        ]}
      >
        {message}
      </Text>

      {onRetry && (
        <Button
          label={retryLabel}
          onPress={onRetry}
          variant="outline"
          leftIcon="refresh"
          style={styles.retryBtn}
        />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
    width: '100%'
  },
  iconCircle: {
    width: 80,
    height: 80,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16
  },
  title: {
    textAlign: 'center',
    marginBottom: 8
  },
  message: {
    textAlign: 'center',
    marginBottom: 20,
    lineHeight: 20
  },
  retryBtn: {
    marginTop: 8
  }
});

