import React from 'react';
import {
  TouchableOpacity,
  View,
  Text,
  StyleSheet,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../../design-system/theme/ThemeContext';

interface ProfileMenuItemProps {
  iconName: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
  isDestructive?: boolean;
  showChevron?: boolean;
  testID?: string;
}

export const ProfileMenuItem: React.FC<ProfileMenuItemProps> = ({
  iconName,
  label,
  onPress,
  isDestructive = false,
  showChevron = true,
  testID,
}) => {
  const { theme, isDark } = useTheme();

  return (
    <TouchableOpacity
      style={styles.row}
      onPress={onPress}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={label}
      testID={testID}
    >
      <View style={styles.leftGroup}>
        <View
          style={[
            styles.iconCircle,
            {
              backgroundColor: isDestructive
                ? isDark
                  ? '#3B1818'
                  : '#FEE2E2'
                : isDark
                ? '#2D3748'
                : '#F3F4F6',
            },
          ]}
        >
          <Ionicons
            name={iconName}
            size={18}
            color={
              isDestructive
                ? '#E52222'
                : isDark
                ? theme.colors.textPrimary
                : '#171717'
            }
          />
        </View>

        <Text
          style={[
            styles.label,
            {
              color: isDestructive
                ? '#E52222'
                : isDark
                ? theme.colors.textPrimary
                : '#171717',
            },
            isDestructive && styles.destructiveLabel,
          ]}
        >
          {label}
        </Text>
      </View>

      {showChevron && (
        <Ionicons
          name="chevron-forward"
          size={18}
          color={isDark ? '#6B7280' : '#9CA3AF'}
        />
      )}
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
    paddingHorizontal: 20,
  },
  leftGroup: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  iconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
  },
  label: {
    fontSize: 15,
    fontWeight: '600',
    letterSpacing: 0.1,
  },
  destructiveLabel: {
    fontWeight: '700',
  },
});
