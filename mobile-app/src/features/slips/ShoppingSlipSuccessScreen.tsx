import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  SafeAreaView,
  ScrollView,
  StatusBar,
  Image,
  TouchableOpacity,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { ShoppingSlipData } from '../../services/shoppingSlipService';

export interface ShoppingSlipSuccessScreenProps {
  slip: ShoppingSlipData;
  onViewMySlips: () => void;
  onContinueShopping: () => void;
}

export const ShoppingSlipSuccessScreen: React.FC<ShoppingSlipSuccessScreenProps> = ({
  slip,
  onViewMySlips,
  onContinueShopping,
}) => {
  const insets = useSafeAreaInsets();
  const shortId = (slip._id || slip.id || '').slice(-6).toUpperCase();

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />

      <ScrollView
        style={styles.scrollList}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(insets.bottom, 24) + 120 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {/* Success Icon Badge */}
        <View style={styles.successBadgeWrap}>
          <View style={styles.outerCircle}>
            <View style={styles.innerCircle}>
              <Ionicons name="checkmark" size={36} color="#FFFFFF" />
            </View>
          </View>
        </View>

        <Text style={styles.mainTitle}>Shopping Slip Submitted!</Text>
        <Text style={styles.mainSubtitle}>
          Your handwritten grocery list has been sent directly to the store for review.
        </Text>

        {/* Slip Summary Card */}
        <View style={styles.summaryCard}>
          <View style={styles.cardHeaderRow}>
            <View>
              <Text style={styles.slipIdLabel}>SLIP REFERENCE</Text>
              <Text style={styles.slipIdValue}>#{shortId}</Text>
            </View>

            <View style={styles.statusPill}>
              <View style={styles.statusDot} />
              <Text style={styles.statusPillText}>SUBMITTED</Text>
            </View>
          </View>

          <View style={styles.divider} />

          {/* Fulfilling Store */}
          <View style={styles.infoRow}>
            <Ionicons name="storefront-outline" size={18} color="#171717" style={{ marginRight: 10 }} />
            <View style={styles.infoContent}>
              <Text style={styles.infoLabel}>Fulfilling Store</Text>
              <Text style={styles.infoValue}>{slip.shop?.name || 'Local Store'}</Text>
            </View>
          </View>

          {/* Delivery Address */}
          <View style={styles.infoRow}>
            <Ionicons name="location-outline" size={18} color="#171717" style={{ marginRight: 10 }} />
            <View style={styles.infoContent}>
              <Text style={styles.infoLabel}>Delivery Address</Text>
              <Text style={styles.infoValue} numberOfLines={2}>
                {slip.deliveryAddress?.address || 'Your delivery location'}
              </Text>
            </View>
          </View>

          {/* Slip Image Thumbnail */}
          {!!slip.imageUrl && (
            <View style={styles.imageSnippetRow}>
              <Image source={{ uri: slip.imageUrl }} style={styles.slipThumb} resizeMode="cover" />
              <View style={styles.thumbMeta}>
                <Text style={styles.thumbLabel}>ATTACHED LIST</Text>
                <Text style={styles.thumbSub}>High-resolution photo stored securely</Text>
              </View>
            </View>
          )}

          {/* Notes if present */}
          {!!slip.notes && (
            <View style={styles.notesWrap}>
              <Text style={styles.notesLabel}>YOUR NOTES</Text>
              <Text style={styles.notesBody}>"{slip.notes}"</Text>
            </View>
          )}
        </View>

        {/* What Happens Next Card */}
        <View style={styles.nextStepsCard}>
          <Text style={styles.nextStepsTitle}>What Happens Next?</Text>

          <View style={styles.stepItem}>
            <View style={styles.stepNumberBadge}>
              <Text style={styles.stepNumberText}>1</Text>
            </View>
            <View style={styles.stepItemContent}>
              <Text style={styles.stepItemTitle}>Store Itemizes Your List</Text>
              <Text style={styles.stepItemBody}>
                The store manager reads your handwritten list and checks real-time inventory.
              </Text>
            </View>
          </View>

          <View style={styles.stepItem}>
            <View style={styles.stepNumberBadge}>
              <Text style={styles.stepNumberText}>2</Text>
            </View>
            <View style={styles.stepItemContent}>
              <Text style={styles.stepItemTitle}>Quotation Sent to You</Text>
              <Text style={styles.stepItemBody}>
                You will receive a notification with an itemized price quotation for approval.
              </Text>
            </View>
          </View>

          <View style={styles.stepItem}>
            <View style={styles.stepNumberBadge}>
              <Text style={styles.stepNumberText}>3</Text>
            </View>
            <View style={styles.stepItemContent}>
              <Text style={styles.stepItemTitle}>Accept & Deliver</Text>
              <Text style={styles.stepItemBody}>
                Review items, tap accept, and your order will be delivered with Cash on Delivery!
              </Text>
            </View>
          </View>
        </View>
      </ScrollView>

      {/* Sticky Bottom Actions */}
      <View
        style={[
          styles.bottomActions,
          { paddingBottom: Math.max(insets.bottom, 16) },
        ]}
      >
        <TouchableOpacity
          style={styles.primaryBtn}
          onPress={onViewMySlips}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel="View My Shopping Slips"
        >
          <Text style={styles.primaryBtnText}>View My Slips</Text>
          <Ionicons name="arrow-forward" size={16} color="#171717" style={{ marginLeft: 6 }} />
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.secondaryBtn}
          onPress={onContinueShopping}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel="Continue Shopping"
        >
          <Text style={styles.secondaryBtnText}>Continue Shopping</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#F9FAFB',
  },
  scrollList: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 20,
    alignItems: 'center',
  },
  successBadgeWrap: {
    marginBottom: 16,
  },
  outerCircle: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: '#DCFCE7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  innerCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#16A34A',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#16A34A',
    shadowOpacity: 0.25,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 3 },
    elevation: 4,
  },
  mainTitle: {
    fontSize: 22,
    fontWeight: '900',
    color: '#171717',
    textAlign: 'center',
    marginBottom: 6,
  },
  mainSubtitle: {
    fontSize: 13,
    color: '#6B7280',
    textAlign: 'center',
    lineHeight: 19,
    paddingHorizontal: 12,
    marginBottom: 20,
  },
  summaryCard: {
    width: '100%',
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1.5,
    borderColor: '#E5E7EB',
    marginBottom: 16,
    shadowColor: '#000',
    shadowOpacity: 0.04,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  slipIdLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: '#6B7280',
    letterSpacing: 0.6,
  },
  slipIdValue: {
    fontSize: 18,
    fontWeight: '900',
    color: '#171717',
    marginTop: 2,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#B45309',
    marginRight: 5,
  },
  statusPillText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#B45309',
    letterSpacing: 0.4,
  },
  divider: {
    height: 1,
    backgroundColor: '#F3F4F6',
    marginVertical: 12,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 10,
  },
  infoContent: {
    flex: 1,
  },
  infoLabel: {
    fontSize: 11,
    color: '#6B7280',
    fontWeight: '500',
  },
  infoValue: {
    fontSize: 13,
    fontWeight: '700',
    color: '#111827',
    marginTop: 1,
  },
  imageSnippetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F9FAFB',
    borderRadius: 12,
    padding: 8,
    marginTop: 4,
    marginBottom: 8,
  },
  slipThumb: {
    width: 48,
    height: 48,
    borderRadius: 8,
    marginRight: 10,
  },
  thumbMeta: {
    flex: 1,
  },
  thumbLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: '#6B7280',
    letterSpacing: 0.5,
  },
  thumbSub: {
    fontSize: 11,
    color: '#4B5563',
    marginTop: 1,
  },
  notesWrap: {
    backgroundColor: '#FFFDF0',
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: '#FDE68A',
    marginTop: 4,
  },
  notesLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: '#B45309',
    letterSpacing: 0.5,
    marginBottom: 2,
  },
  notesBody: {
    fontSize: 12,
    fontStyle: 'italic',
    color: '#374151',
  },
  nextStepsCard: {
    width: '100%',
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  nextStepsTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#111827',
    marginBottom: 12,
  },
  stepItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 12,
  },
  stepNumberBadge: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#FFE500',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
    marginTop: 1,
  },
  stepNumberText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#171717',
  },
  stepItemContent: {
    flex: 1,
  },
  stepItemTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#111827',
  },
  stepItemBody: {
    fontSize: 12,
    color: '#6B7280',
    lineHeight: 16,
    marginTop: 2,
  },
  bottomActions: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 16,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#F3F4F6',
    gap: 8,
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFE500',
    borderRadius: 14,
    paddingVertical: 13,
  },
  primaryBtnText: {
    fontSize: 14,
    fontWeight: '800',
    color: '#171717',
  },
  secondaryBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    paddingVertical: 11,
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  secondaryBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#6B7280',
  },
});
