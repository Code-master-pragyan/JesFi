import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../../design-system/theme/ThemeContext';

interface AccountInformationProps {
  phone?: string;
  name?: string;
}

/**
 * Formats a phone number cleanly with country code prefix (e.g. +91-8822072775).
 */
export function formatPhoneNumber(raw?: string): string {
  if (!raw) return 'Guest Session';
  const clean = raw.trim();
  if (clean.startsWith('+')) {
    return clean;
  }
  if (clean.length === 10) {
    return `+91-${clean}`;
  }
  return clean;
}

export const AccountInformation: React.FC<AccountInformationProps> = ({ phone, name }) => {
  const { theme, isDark } = useTheme();
  const formattedPhone = formatPhoneNumber(phone);

  return (
    <View style={styles.container}>
      <Text
        style={[
          styles.heading,
          { color: isDark ? theme.colors.textPrimary : '#171717' },
        ]}
      >
        Your account
      </Text>

      <View style={styles.phoneRow}>
        <Ionicons
          name="call-outline"
          size={14}
          color={isDark ? theme.colors.textSecondary : '#6B7280'}
          style={styles.phoneIcon}
        />
        <Text
          style={[
            styles.phoneText,
            { color: isDark ? theme.colors.textSecondary : '#4B5563' },
          ]}
        >
          {formattedPhone}
          {name ? ` • ${name}` : ''}
        </Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 14,
  },
  heading: {
    fontSize: 26,
    fontWeight: '900',
    letterSpacing: -0.5,
    marginBottom: 6,
  },
  phoneRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  phoneIcon: {
    marginRight: 6,
  },
  phoneText: {
    fontSize: 14,
    fontWeight: '500',
    letterSpacing: 0.2,
  },
});
