import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';

interface HomeScreenSlipBannerProps {
  onPressUpload: () => void;
  onPressMySlips?: () => void;
}

export const HomeScreenSlipBanner: React.FC<HomeScreenSlipBannerProps> = ({
  onPressUpload,
  onPressMySlips,
}) => {
  return (
    <View style={styles.container}>
      <View style={styles.bannerCard}>
        <View style={styles.contentRow}>
          <View style={styles.iconCircle}>
            <Ionicons name="document-text" size={24} color="#171717" />
          </View>

          <View style={styles.textCol}>
            <View style={styles.badgeRow}>
              <Text style={styles.badgeText}>QUICK SHOPPING SLIP</Text>
            </View>
            <Text style={styles.bannerTitle}>Have a Handwritten List?</Text>
            <Text style={styles.bannerSubtitle}>
              Snap a photo of your paper grocery slip. The store will pack items and send a quotation!
            </Text>
          </View>
        </View>

        <View style={styles.actionsRow}>
          <TouchableOpacity
            style={styles.uploadBtn}
            onPress={onPressUpload}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel="Upload Shopping Slip"
          >
            <Ionicons name="camera" size={16} color="#171717" style={{ marginRight: 6 }} />
            <Text style={styles.uploadBtnText}>Upload Slip</Text>
          </TouchableOpacity>

          {onPressMySlips && (
            <TouchableOpacity
              style={styles.mySlipsBtn}
              onPress={onPressMySlips}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="View My Slips"
            >
              <Text style={styles.mySlipsBtnText}>My Slips</Text>
              <Ionicons name="chevron-forward" size={14} color="#171717" />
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
    marginVertical: 10,
  },
  bannerCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    shadowColor: '#000',
    shadowOpacity: 0.05,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  contentRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  iconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  textCol: {
    flex: 1,
  },
  badgeRow: {
    backgroundColor: '#ECFDF5',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
    alignSelf: 'flex-start',
    marginBottom: 4,
  },
  badgeText: {
    fontSize: 9,
    fontWeight: '800',
    color: '#065F46',
    letterSpacing: 0.5,
  },
  bannerTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#111827',
    marginBottom: 2,
  },
  bannerSubtitle: {
    fontSize: 12,
    color: '#6B7280',
    lineHeight: 16,
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#F3F4F6',
  },
  uploadBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#359E3F',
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
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  mySlipsBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#111827',
    marginRight: 2,
  },
});
