import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../../design-system/theme/ThemeContext';

export interface ShoppingSlipProfileCardProps {
  onPressUpload: () => void;
  onPressMySlips?: () => void;
}

/**
 * Modern, clean Shopping Slip feature card for the User Profile section.
 * Free of yellow accents; utilizes clean charcoal and emerald tones matching JesFi quick-commerce aesthetics.
 */
export const ShoppingSlipProfileCard: React.FC<ShoppingSlipProfileCardProps> = ({
  onPressUpload,
  onPressMySlips,
}) => {
  const { theme, isDark } = useTheme();

  return (
    <View style={styles.container}>
      <View
        style={[
          styles.bannerCard,
          {
            backgroundColor: isDark ? theme.colors.surface : '#FFFFFF',
            borderColor: isDark ? '#374151' : '#E5E7EB',
          },
        ]}
      >
        <View style={styles.contentRow}>
          {/* Neutral Clean Icon Container */}
          <View
            style={[
              styles.iconCircle,
              { backgroundColor: isDark ? '#374151' : '#F3F4F6' },
            ]}
          >
            <Ionicons
              name="document-text"
              size={22}
              color={isDark ? '#F9FAFB' : '#111827'}
            />
          </View>

          <View style={styles.textCol}>
            {/* Subtle clean badge */}
            <View
              style={[
                styles.badgeRow,
                { backgroundColor: isDark ? '#064E3B' : '#ECFDF5' },
              ]}
            >
              <Text
                style={[
                  styles.badgeText,
                  { color: isDark ? '#6EE7B7' : '#065F46' },
                ]}
              >
                QUICK SHOPPING SLIP
              </Text>
            </View>

            <Text
              style={[
                styles.bannerTitle,
                { color: isDark ? '#F9FAFB' : '#111827' },
              ]}
            >
              Have a Handwritten List?
            </Text>
            <Text
              style={[
                styles.bannerSubtitle,
                { color: isDark ? '#9CA3AF' : '#6B7280' },
              ]}
            >
              Snap a photo of your paper grocery slip. The store will pack items and send a quotation!
            </Text>
          </View>
        </View>

        {/* Action Buttons */}
        <View style={[styles.actionsRow, { borderTopColor: isDark ? '#374151' : '#F3F4F6' }]}>
          <TouchableOpacity
            style={styles.uploadBtn}
            onPress={onPressUpload}
            activeOpacity={0.84}
            accessibilityRole="button"
            accessibilityLabel="Upload Shopping Slip"
          >
            <Ionicons name="camera" size={16} color="#FFFFFF" style={{ marginRight: 6 }} />
            <Text style={styles.uploadBtnText}>Upload Slip</Text>
          </TouchableOpacity>

          {onPressMySlips && (
            <TouchableOpacity
              style={[
                styles.mySlipsBtn,
                { backgroundColor: isDark ? '#374151' : '#F9FAFB', borderColor: isDark ? '#4B5563' : '#E5E7EB' },
              ]}
              onPress={onPressMySlips}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="View My Slips"
            >
              <Text
                style={[
                  styles.mySlipsBtnText,
                  { color: isDark ? '#F3F4F6' : '#1F2937' },
                ]}
              >
                My Slips
              </Text>
              <Ionicons
                name="chevron-forward"
                size={14}
                color={isDark ? '#D1D5DB' : '#4B5563'}
              />
            </TouchableOpacity>
          )}
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: 16,
    marginVertical: 8,
  },
  bannerCard: {
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOpacity: 0.06,
        shadowRadius: 6,
        shadowOffset: { width: 0, height: 2 },
      },
      android: {
        elevation: 2,
      },
    }),
  },
  contentRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  iconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  textCol: {
    flex: 1,
  },
  badgeRow: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
    alignSelf: 'flex-start',
    marginBottom: 4,
  },
  badgeText: {
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  bannerTitle: {
    fontSize: 15,
    fontWeight: '800',
    marginBottom: 2,
  },
  bannerSubtitle: {
    fontSize: 12,
    lineHeight: 16,
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
  },
  uploadBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#359E3F', // Quick-commerce green matching floating cart
    paddingHorizontal: 18,
    paddingVertical: 9,
    borderRadius: 12,
  },
  uploadBtnText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  mySlipsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
  },
  mySlipsBtnText: {
    fontSize: 13,
    fontWeight: '700',
    marginRight: 4,
  },
});
