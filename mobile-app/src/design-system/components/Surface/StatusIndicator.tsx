import React from 'react';
import {
  StyleSheet,
  Text,
  View,
  ViewStyle
} from 'react-native';
import { useTheme } from '../../theme/ThemeContext';

export type StatusType = 'active' | 'inactive' | 'pending' | 'success' | 'warning' | 'error';

export interface StatusIndicatorProps {
  status: StatusType;
  label?: string;
  style?: ViewStyle;
}

export const StatusIndicator: React.FC<StatusIndicatorProps> = ({
  status,
  label,
  style
}) => {
  const { theme } = useTheme();

  let dotColor: string;
  let defaultLabel: string;

  switch (status) {
    case 'active':
    case 'success':
      dotColor = theme.colors.semantic.active;
      defaultLabel = 'Active';
      break;
    case 'inactive':
      dotColor = theme.colors.semantic.inactive;
      defaultLabel = 'Inactive';
      break;
    case 'pending':
    case 'warning':
      dotColor = theme.colors.semantic.warning;
      defaultLabel = 'Pending';
      break;
    case 'error':
      dotColor = theme.colors.semantic.error;
      defaultLabel = 'Attention';
      break;
  }

  const textLabel = label || defaultLabel;

  return (
    <View style={[styles.container, style]}>
      <View
        style={[
          styles.dot,
          {
            backgroundColor: dotColor
          }
        ]}
      />
      {textLabel && (
        <Text
          style={[
            styles.label,
            {
              color: theme.colors.textPrimary,
              fontSize: theme.typography.caption.fontSize
            }
          ]}
        >
          {textLabel}
        </Text>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center'
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: 6
  },
  label: {
    fontWeight: '600'
  }
});

