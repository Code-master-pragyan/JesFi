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

export interface SuccessStateProps {
  title: string;
  message?: string;
  actionLabel?: string;
  onActionPress?: () => void;
  style?: ViewStyle;
}

export const SuccessState: React.FC<SuccessStateProps> = ({
  title,
  message,
  actionLabel,
  onActionPress,
  style
}) => {
  const { theme } = useTheme();

  return (
    <View style={[styles.container, style]}>
      <View
        style={[
          styles.iconCircle,
          {
            backgroundColor: theme.colors.semantic.successBg,
            borderRadius: theme.radius.full
          }
        ]}
      >
        <Icon
          name="checkmark-circle-outline"
          size="xxl"
          color={theme.colors.semantic.success}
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

      {message && (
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
      )}

      {actionLabel && onActionPress && (
        <Button
          label={actionLabel}
          onPress={onActionPress}
          variant="primary"
          style={styles.actionBtn}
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
  actionBtn: {
    marginTop: 8
  }
});

