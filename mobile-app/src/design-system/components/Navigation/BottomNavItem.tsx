import React from 'react';
import {
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ViewStyle
} from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { Icon, IconName } from './Icon';

export interface BottomNavItemProps {
  label: string;
  icon: IconName;
  activeIcon?: IconName;
  isActive: boolean;
  onPress: () => void;
  badgeCount?: number;
  style?: ViewStyle;
}

export const BottomNavItem: React.FC<BottomNavItemProps> = ({
  label,
  icon,
  activeIcon,
  isActive,
  onPress,
  badgeCount,
  style
}) => {
  const { theme } = useTheme();

  const iconName = isActive ? (activeIcon || icon) : icon;
  const textColor = isActive ? theme.colors.textPrimary : theme.colors.textSecondary;
  const iconColor = isActive ? theme.colors.brandPrimaryDark || theme.colors.textPrimary : theme.colors.textSecondary;

  return (
    <TouchableOpacity
      activeOpacity={0.7}
      onPress={onPress}
      accessibilityRole="tab"
      accessibilityState={{ selected: isActive }}
      style={[
        styles.item,
        {
          minHeight: theme.spacing.minTouchTarget
        },
        style
      ]}
    >
      <View style={styles.iconWrapper}>
        <Icon
          name={iconName}
          size="lg"
          color={iconColor}
        />
        {badgeCount !== undefined && badgeCount > 0 && (
          <View
            style={[
              styles.badge,
              {
                backgroundColor: theme.colors.brandAccent
              }
            ]}
          >
            <Text style={styles.badgeText}>
              {badgeCount > 99 ? '99+' : badgeCount}
            </Text>
          </View>
        )}
      </View>

      <Text
        style={[
          styles.label,
          {
            color: textColor,
            fontSize: theme.typography.metadata.fontSize,
            fontWeight: isActive ? '700' : '500'
          }
        ]}
      >
        {label}
      </Text>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  item: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6
  },
  iconWrapper: {
    position: 'relative'
  },
  badge: {
    position: 'absolute',
    top: -4,
    right: -10,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4
  },
  badgeText: {
    color: '#FFFFFF',
    fontSize: 9,
    fontWeight: '800'
  },
  label: {
    marginTop: 2
  }
});

