import React from 'react';
import {
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ViewStyle
} from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { Icon } from '../Navigation/Icon';

export interface SectionHeaderProps {
  title: string;
  subtitle?: string;
  actionLabel?: string;
  onActionPress?: () => void;
  style?: ViewStyle;
}

export const SectionHeader: React.FC<SectionHeaderProps> = ({
  title,
  subtitle,
  actionLabel,
  onActionPress,
  style
}) => {
  const { theme } = useTheme();

  return (
    <View style={[styles.container, style]}>
      <View style={styles.textContainer}>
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
        {subtitle && (
          <Text
            style={[
              styles.subtitle,
              {
                color: theme.colors.textSecondary,
                fontSize: theme.typography.caption.fontSize
              }
            ]}
          >
            {subtitle}
          </Text>
        )}
      </View>

      {actionLabel && onActionPress && (
        <TouchableOpacity
          onPress={onActionPress}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          style={styles.actionButton}
        >
          <Text
            style={[
              styles.actionText,
              {
                color: theme.colors.brandAccent,
                fontSize: theme.typography.secondary.fontSize,
                fontWeight: '700'
              }
            ]}
          >
            {actionLabel}
          </Text>
          <Icon
            name="chevron-forward"
            size="sm"
            color={theme.colors.brandAccent}
            style={{ marginLeft: 2 }}
          />
        </TouchableOpacity>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginVertical: 10,
    width: '100%'
  },
  textContainer: {
    flex: 1,
    marginRight: 8
  },
  title: {},
  subtitle: {
    marginTop: 2
  },
  actionButton: {
    flexDirection: 'row',
    alignItems: 'center'
  },
  actionText: {}
});

