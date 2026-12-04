import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../../design-system/theme/ThemeContext';
import {
  SUPPORT_CONFIG,
  openSupportEmail,
  openSupportPhone,
} from '../../../config/supportConfig';

export const SupportCard: React.FC = () => {
  const { theme, isDark } = useTheme();

  return (
    <View style={styles.outerContainer}>
      <View
        style={[
          styles.card,
          {
            backgroundColor: isDark ? theme.colors.surface : '#FFFFFF',
            borderColor: isDark ? theme.colors.border : '#E5E7EB',
          },
        ]}
      >
        {/* Support Header */}
        <View style={styles.headerRow}>
          <View
            style={[
              styles.iconCircle,
              { backgroundColor: isDark ? '#2D3748' : '#F3F4F6' },
            ]}
          >
            <Ionicons
              name="headset-outline"
              size={18}
              color={isDark ? theme.colors.textPrimary : '#171717'}
            />
          </View>
          <View style={styles.headerTextGroup}>
            <Text
              style={[
                styles.title,
                { color: isDark ? theme.colors.textPrimary : '#171717' },
              ]}
            >
              Customer Support
            </Text>
            <Text
              style={[
                styles.subtitle,
                { color: isDark ? theme.colors.textSecondary : '#6B7280' },
              ]}
            >
              Hours: {SUPPORT_CONFIG.hours}
            </Text>
          </View>
        </View>

        {/* Contact Actions Stack: Full Width Vertical Column */}
        <View style={styles.actionsColumn}>
          {/* 1. Call Us Button (Full Width) */}
          <TouchableOpacity
            style={[
              styles.actionButton,
              {
                backgroundColor: isDark ? theme.colors.background : '#F9FAFB',
                borderColor: isDark ? theme.colors.border : '#E5E7EB',
              },
            ]}
            onPress={() => openSupportPhone()}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={`Call support at ${SUPPORT_CONFIG.displayPhone}`}
          >
            <View
              style={[
                styles.actionIconCircle,
                { backgroundColor: isDark ? '#064E3B' : '#ECFDF5' },
              ]}
            >
              <Ionicons name="call" size={15} color="#10B981" />
            </View>
            <View style={styles.actionTextCol}>
              <Text
                style={[
                  styles.actionLabel,
                  { color: isDark ? theme.colors.textSecondary : '#6B7280' },
                ]}
              >
                Call Us
              </Text>
              <Text
                numberOfLines={1}
                style={[
                  styles.actionValue,
                  styles.phoneValue,
                  { color: isDark ? theme.colors.textPrimary : '#171717' },
                ]}
              >
                {SUPPORT_CONFIG.displayPhone}
              </Text>
            </View>
            <Ionicons
              name="chevron-forward"
              size={14}
              color={isDark ? theme.colors.textSecondary : '#9CA3AF'}
            />
          </TouchableOpacity>

          {/* 2. Email Us Button (Full Width, Below Call Us) */}
          <TouchableOpacity
            style={[
              styles.actionButton,
              {
                backgroundColor: isDark ? theme.colors.background : '#F9FAFB',
                borderColor: isDark ? theme.colors.border : '#E5E7EB',
              },
            ]}
            onPress={() => openSupportEmail()}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={`Email support at ${SUPPORT_CONFIG.displayEmail}`}
          >
            <View
              style={[
                styles.actionIconCircle,
                { backgroundColor: isDark ? '#1E3A8A' : '#EFF6FF' },
              ]}
            >
              <Ionicons name="mail" size={15} color="#3B82F6" />
            </View>
            <View style={styles.actionTextCol}>
              <Text
                style={[
                  styles.actionLabel,
                  { color: isDark ? theme.colors.textSecondary : '#6B7280' },
                ]}
              >
                Email Us
              </Text>
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.75}
                style={[
                  styles.actionValue,
                  styles.emailValue,
                  { color: isDark ? theme.colors.textPrimary : '#171717' },
                ]}
              >
                {SUPPORT_CONFIG.displayEmail}
              </Text>
            </View>
            <Ionicons
              name="chevron-forward"
              size={14}
              color={isDark ? theme.colors.textSecondary : '#9CA3AF'}
            />
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  outerContainer: {
    paddingHorizontal: 16,
    marginBottom: 12,
  },
  card: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
  },
  iconCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 9,
  },
  headerTextGroup: {
    flex: 1,
  },
  title: {
    fontSize: 14,
    fontWeight: '700',
    letterSpacing: 0.1,
  },
  subtitle: {
    fontSize: 11,
    marginTop: 1,
  },
  actionsColumn: {
    flexDirection: 'column',
    gap: 8,
    width: '100%',
  },
  actionButton: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
  actionIconCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 9,
  },
  actionTextCol: {
    flex: 1,
    justifyContent: 'center',
  },
  actionLabel: {
    fontSize: 9,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  actionValue: {
    marginTop: 1,
  },
  phoneValue: {
    fontSize: 11,
    fontWeight: '600',
  },
  emailValue: {
    fontSize: 11,
    fontWeight: '600',
  },
});
