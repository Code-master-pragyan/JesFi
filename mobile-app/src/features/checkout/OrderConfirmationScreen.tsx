import React, { useEffect, useRef, useState } from 'react';
import {
  Platform,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ViewStyle
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BRAND_COLORS } from '../../design-system/theme/colors';
import { Icon } from '../../design-system/components/Navigation/Icon';
import { CreatedOrderData } from '../../services/checkoutService';
import { PaymentSuccessVideoView } from './components/PaymentSuccessVideoView';
import { orderSuccessAudioService } from '../../services/orderSuccessAudioService';

export interface OrderConfirmationScreenProps {
  order: CreatedOrderData;
  onContinueShopping: () => void;
  onViewOrders: () => void;
  onTrackOrder?: (orderId: string) => void;
  playSuccessVideo?: boolean;
  style?: ViewStyle;
}

/**
 * Formats order creation timestamp into an easily readable, localized string (e.g. "03:15 PM · 30 Nov 2026").
 */
export function formatOrderPlacedTime(isoString?: string): string {
  if (!isoString) {
    const now = new Date();
    return `${now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true })} · ${now.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}`;
  }
  try {
    const d = new Date(isoString);
    if (isNaN(d.getTime())) return isoString;
    const timeStr = d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
    const dateStr = d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
    return `${timeStr} · ${dateStr}`;
  } catch {
    return isoString;
  }
}

/**
 * Stage 3.3.3 — Order Confirmation Screen
 * Displays confirmed order details from backend with celebratory presentation.
 */
export const OrderConfirmationScreen: React.FC<OrderConfirmationScreenProps> = ({
  order,
  onContinueShopping,
  onViewOrders,
  onTrackOrder,
  playSuccessVideo = true,
  style
}) => {
  const insets = useSafeAreaInsets();
  const [showVideo, setShowVideo] = useState<boolean>(playSuccessVideo);
  const [isSoundMuted, setIsSoundMuted] = useState<boolean>(false);
  const [soundPrefLoaded, setSoundPrefLoaded] = useState<boolean>(false);
  const resolvedOrderId = String(order.id || (order as any)._id || (order as any).orderId || '');
  const shortOrderId = resolvedOrderId.slice(-8).toUpperCase();
  const isUpiPayment =
    String((order as any)?.payment?.method || (order as any)?.paymentMethod || '').toUpperCase() === 'UPI';

  const hasPlayedAudioRef = useRef<boolean>(false);
  const stopAudioRef = useRef<(() => void) | null>(null);

  // Load persisted mute preference & preload sound config
  useEffect(() => {
    let active = true;
    orderSuccessAudioService.isCelebrationSoundMuted().then((muted) => {
      if (active) {
        setIsSoundMuted(muted);
        setSoundPrefLoaded(true);
      }
    });
    const timer = setTimeout(() => {
      orderSuccessAudioService.preloadConfig();
    }, 450);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, []);

  // Play celebration music strictly once when the order success screen appears (if not muted)
  useEffect(() => {
    if (!showVideo && soundPrefLoaded && !hasPlayedAudioRef.current) {
      hasPlayedAudioRef.current = true;
      if (!isSoundMuted) {
        let isMounted = true;
        orderSuccessAudioService.playOrderCelebrationSound().then((stopFn) => {
          if (isMounted) {
            stopAudioRef.current = stopFn;
          } else if (stopFn) {
            stopFn();
          }
        });
        return () => {
          isMounted = false;
          if (stopAudioRef.current) {
            stopAudioRef.current();
            stopAudioRef.current = null;
          }
        };
      }
    }

    return () => {
      if (stopAudioRef.current) {
        stopAudioRef.current();
        stopAudioRef.current = null;
      }
    };
  }, [showVideo, soundPrefLoaded]);

  const handleToggleSoundMute = async () => {
    const nextMuted = !isSoundMuted;
    setIsSoundMuted(nextMuted);
    await orderSuccessAudioService.setCelebrationSoundMuted(nextMuted);

    if (nextMuted) {
      if (stopAudioRef.current) {
        stopAudioRef.current();
        stopAudioRef.current = null;
      }
    } else if (!stopAudioRef.current) {
      const stopFn = await orderSuccessAudioService.playOrderCelebrationSound();
      stopAudioRef.current = stopFn;
    }
  };

  const handleContinueShopping = () => {
    if (stopAudioRef.current) {
      stopAudioRef.current();
      stopAudioRef.current = null;
    }
    onContinueShopping();
  };

  const handleViewOrders = () => {
    if (stopAudioRef.current) {
      stopAudioRef.current();
      stopAudioRef.current = null;
    }
    onViewOrders();
  };

  const handleTrackOrder = (orderId: string) => {
    if (stopAudioRef.current) {
      stopAudioRef.current();
      stopAudioRef.current = null;
    }
    if (onTrackOrder) onTrackOrder(orderId);
  };

  return (
    <View style={[styles.root, style]}>
      <StatusBar
        barStyle="dark-content"
        backgroundColor="#FFFFFF"
        hidden={showVideo}
      />

      {/* Full-Screen Payment Success Video Playback */}
      {showVideo && (
        <PaymentSuccessVideoView onFinish={() => setShowVideo(false)} />
      )}

      <SafeAreaView style={styles.safeContainer}>
        {/* Top-Right Sound On/Off Toggle Button */}
        {!showVideo && (
          <TouchableOpacity
            activeOpacity={0.8}
            onPress={handleToggleSoundMute}
            style={[
              styles.soundToggleBtn,
              { top: (Platform.OS === 'android' ? Math.max(insets.top, 16) : 16) + 4 }
            ]}
            accessibilityRole="button"
            accessibilityLabel={isSoundMuted ? 'Unmute order placed sound' : 'Mute order placed sound'}
          >
            <Icon
              name={isSoundMuted ? 'volume-mute-outline' : 'volume-high-outline'}
              size={20}
              color={isSoundMuted ? '#DC2626' : BRAND_COLORS.charcoal}
            />
          </TouchableOpacity>
        )}

        <ScrollView
          style={styles.scrollList}
          contentContainerStyle={[
            styles.scrollContent,
            { paddingTop: Platform.OS === 'android' ? Math.max(insets.top, 16) : 16 }
          ]}
          showsVerticalScrollIndicator={false}
        >
        {/* Success Icon Badge */}
        <View style={styles.successIconWrapper}>
          <View style={styles.outerCircle}>
            <View style={styles.innerCircle}>
              <Icon name="checkmark" size={36} color="#FFFFFF" />
            </View>
          </View>
        </View>

        {/* Heading & Subtitle */}
        <Text style={styles.mainTitle}>Order Placed Successfully!</Text>
        <Text style={styles.mainSubtitle}>
          Your order has been received and sent to the store for fresh packaging.
        </Text>

        {/* Order Details Card */}
        <View style={styles.detailsCard}>
          {/* Order ID & Status Header */}
          <View style={styles.cardHeaderRow}>
            <View>
              <Text style={styles.orderIdLabel}>Order ID</Text>
              <Text style={styles.orderIdValue}>#{shortOrderId || order.id}</Text>
            </View>

            <View style={styles.statusBadge}>
              <View style={styles.statusDot} />
              <Text style={styles.statusBadgeText}>
                {(order.status || 'pending').toUpperCase()}
              </Text>
            </View>
          </View>

          <View style={styles.divider} />

          {/* Order Placed Time */}
          <View style={styles.infoRow}>
            <Icon name="time-outline" size={17} color={BRAND_COLORS.charcoal} style={styles.infoIcon} />
            <View style={styles.infoContent}>
              <Text style={styles.infoLabel}>Order Placed Time</Text>
              <Text style={styles.infoValue}>{formatOrderPlacedTime(order.createdAt)}</Text>
            </View>
          </View>

          {/* Store Info */}
          <View style={styles.infoRow}>
            <Icon name="storefront-outline" size={17} color={BRAND_COLORS.charcoal} style={styles.infoIcon} />
            <View style={styles.infoContent}>
              <Text style={styles.infoLabel}>
                {(order.shops && order.shops.length > 1) ? 'Fulfilling Stores' : 'Fulfilling Store'}
              </Text>
              <Text style={styles.infoValue}>
                {(order.shops && order.shops.length > 1)
                  ? order.shops.map((s: any) => s.name || s).join(' · ')
                  : (order.shop?.name || 'Local Store')}
              </Text>
            </View>
          </View>

          {/* Delivery Address */}
          <View style={styles.infoRow}>
            <Icon name="location-outline" size={17} color={BRAND_COLORS.charcoal} style={styles.infoIcon} />
            <View style={styles.infoContent}>
              <Text style={styles.infoLabel}>Delivery Address</Text>
              <Text style={styles.infoValue} numberOfLines={2}>{order.address}</Text>
            </View>
          </View>

          {/* Payment Method */}
          <View style={styles.infoRow}>
            <Icon
              name={isUpiPayment ? 'phone-portrait-outline' : 'cash-outline'}
              size={17}
              color={BRAND_COLORS.charcoal}
              style={styles.infoIcon}
            />
            <View style={styles.infoContent}>
              <Text style={styles.infoLabel}>Payment Method</Text>
              <Text style={styles.infoValue}>
                {isUpiPayment ? 'UPI / Online Payment' : 'Cash on Delivery (COD)'}
              </Text>
            </View>
          </View>

          {/* Order Amount */}
          <View style={[styles.infoRow, !(order.coinsEarned || order.coinsApplied) && styles.lastInfoRow]}>
            <Icon name="receipt-outline" size={17} color={BRAND_COLORS.charcoal} style={styles.infoIcon} />
            <View style={styles.infoContent}>
              <Text style={styles.infoLabel}>Total Amount ({order.items?.length || 0} items)</Text>
              <Text style={styles.amountValue}>₹{order.totalAmount}</Text>
            </View>
          </View>

          {/* JesFi Coins & Coupon Reward / Savings Summary */}
          {Boolean(order.coinsEarned || order.coinsApplied || (order as any).couponDiscount > 0) && (
            <View style={[styles.infoRow, styles.lastInfoRow]}>
              <Icon name="sparkles" size={17} color="#D97706" style={styles.infoIcon} />
              <View style={styles.infoContent}>
                <Text style={styles.infoLabel}>Savings &amp; Rewards</Text>
                <Text style={[styles.infoValue, { color: '#047857' }]}>
                  {order.coinsEarned ? `+${order.coinsEarned} Coins earned` : ''}
                  {order.coinsEarned && order.coinsApplied ? ' · ' : ''}
                  {order.coinsApplied ? `Saved ₹${order.coinsApplied} (${order.coinsApplied} Coins used)` : ''}
                  {(order.coinsEarned || order.coinsApplied) && (order as any).couponDiscount > 0 ? ' · ' : ''}
                  {(order as any).couponDiscount > 0
                    ? `Coupon ${(order as any).couponCode || ''}: -₹${Math.round((order as any).couponDiscount)}`
                    : ''}
                </Text>
              </View>
            </View>
          )}
        </View>

        {/* Helpful Info Banner */}
        <View style={styles.tipBanner}>
          <Icon name="bicycle-outline" size={18} color="#059669" style={{ marginRight: 8, marginTop: 1 }} />
          <Text style={styles.tipText}>
            A JesFi delivery partner will be assigned as soon as the store confirms your items.
          </Text>
        </View>
      </ScrollView>

      {/* Bottom Sticky Action Buttons */}
      <View style={[styles.bottomActions, { paddingBottom: Math.max(insets.bottom, 16) }]}>
        {onTrackOrder ? (
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={() => handleTrackOrder(resolvedOrderId)}
            style={styles.primaryBtn}
            accessibilityRole="button"
            accessibilityLabel="Track Live Order"
          >
            <Icon name="navigate-circle-outline" size={18} color={BRAND_COLORS.charcoal} style={{ marginRight: 6 }} />
            <Text style={styles.primaryBtnText}>Track Live Order</Text>
          </TouchableOpacity>
        ) : (
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={handleViewOrders}
            style={styles.primaryBtn}
            accessibilityRole="button"
            accessibilityLabel="View Orders"
          >
            <Text style={styles.primaryBtnText}>View My Orders</Text>
            <Icon name="arrow-forward" size={16} color={BRAND_COLORS.charcoal} style={{ marginLeft: 6 }} />
          </TouchableOpacity>
        )}

        {onTrackOrder && (
          <TouchableOpacity
            activeOpacity={0.7}
            onPress={handleViewOrders}
            style={[styles.secondaryBtn, { marginBottom: 6 }]}
            accessibilityRole="button"
            accessibilityLabel="View Orders"
          >
            <Text style={styles.secondaryBtnText}>View All Orders</Text>
          </TouchableOpacity>
        )}

        <TouchableOpacity
          activeOpacity={0.7}
          onPress={handleContinueShopping}
          style={styles.secondaryBtn}
          accessibilityRole="button"
          accessibilityLabel="Continue Shopping"
        >
          <Text style={styles.secondaryBtnText}>Continue Shopping</Text>
        </TouchableOpacity>
      </View>
      </SafeAreaView>
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#F9FAFB'
  },
  safeContainer: {
    flex: 1
  },
  scrollList: {
    flex: 1
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingBottom: 24,
    alignItems: 'center'
  },
  successIconWrapper: {
    marginTop: 10,
    marginBottom: 16
  },
  outerCircle: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: '#DCFCE7',
    alignItems: 'center',
    justifyContent: 'center'
  },
  innerCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#16A34A',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#16A34A',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
    elevation: 4
  },
  mainTitle: {
    fontSize: 22,
    fontWeight: '900',
    color: BRAND_COLORS.charcoal,
    textAlign: 'center',
    marginBottom: 6
  },
  mainSubtitle: {
    fontSize: 13,
    color: '#6B7280',
    textAlign: 'center',
    lineHeight: 19,
    paddingHorizontal: 16,
    marginBottom: 24
  },
  detailsCard: {
    width: '100%',
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 18,
    borderWidth: 1.5,
    borderColor: '#E5E7EB',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
    marginBottom: 16
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12
  },
  orderIdLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#9CA3AF',
    textTransform: 'uppercase',
    letterSpacing: 0.5
  },
  orderIdValue: {
    fontSize: 16,
    fontWeight: '900',
    color: BRAND_COLORS.charcoal,
    marginTop: 2
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#FDE68A'
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#D97706',
    marginRight: 5
  },
  statusBadgeText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#92400E',
    letterSpacing: 0.5
  },
  divider: {
    height: 1,
    backgroundColor: '#F3F4F6',
    marginBottom: 12
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 14
  },
  lastInfoRow: {
    marginBottom: 0
  },
  infoIcon: {
    marginRight: 10,
    marginTop: 2
  },
  infoContent: {
    flex: 1
  },
  infoLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: '#6B7280'
  },
  infoValue: {
    fontSize: 13,
    fontWeight: '700',
    color: BRAND_COLORS.charcoal,
    marginTop: 2
  },
  amountValue: {
    fontSize: 16,
    fontWeight: '900',
    color: BRAND_COLORS.charcoal,
    marginTop: 2
  },
  tipBanner: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F0FDF4',
    borderWidth: 1,
    borderColor: '#BBF7D0',
    borderRadius: 12,
    padding: 12,
    marginBottom: 12
  },
  tipText: {
    fontSize: 12,
    color: '#166534',
    lineHeight: 17,
    flex: 1
  },
  bottomActions: {
    width: '100%',
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#E5E7EB',
    paddingTop: 12,
    paddingHorizontal: 16
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: BRAND_COLORS.yellow,
    paddingVertical: 14,
    borderRadius: 14,
    marginBottom: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 3,
    elevation: 2
  },
  primaryBtnText: {
    fontSize: 15,
    fontWeight: '800',
    color: BRAND_COLORS.charcoal
  },
  secondaryBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12
  },
  secondaryBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#4B5563'
  },
  soundToggleBtn: {
    position: 'absolute',
    right: 16,
    zIndex: 20,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center'
  }
});

export default OrderConfirmationScreen;
