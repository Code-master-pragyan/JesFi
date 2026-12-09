import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  NativeModules,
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
import RazorpayCheckout from 'react-native-razorpay';
import { BRAND_COLORS } from '../../design-system/theme/colors';
import { Icon } from '../../design-system/components/Navigation/Icon';
import { CartItem, CartShopContext } from '../../services/cartStorageService';
import { checkoutService, CreatedOrderData, formatRazorpayCheckoutError, generateIdempotencyKey } from '../../services/checkoutService';

export interface PaymentSelectionScreenProps {
  shop: CartShopContext | null;
  items: CartItem[];
  totalAmount: number;
  deliveryFee: number;
  deliveryAddress: string;
  deliveryCoords: { lat: number; lng: number } | null;
  userToken: string;
  userName?: string;
  userPhone?: string;
  onBack: () => void;
  onOrderPlaced: (order: CreatedOrderData) => void;
  style?: ViewStyle;
}

/**
 * Stage 3.3.3B — Dedicated Payment Method Selection Screen
 *
 * Provides a dedicated screen for selecting payment method:
 * - Cash on Delivery (COD): Direct button to place order.
 * - UPI / Online Payment (GPay, PhonePe, Paytm, BHIM): Live Razorpay Standard Checkout flow.
 */
export const PaymentSelectionScreen: React.FC<PaymentSelectionScreenProps> = ({
  shop,
  items = [],
  totalAmount,
  deliveryFee,
  deliveryAddress,
  deliveryCoords,
  userToken,
  userName = 'Customer',
  userPhone = '',
  onBack,
  onOrderPlaced,
  style
}) => {
  const insets = useSafeAreaInsets();
  const [selectedMethod, setSelectedMethod] = useState<'cod' | 'razorpay'>('cod');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [pendingUpiOrder, setPendingUpiOrder] = useState<CreatedOrderData | null>(null);
  const [upiNotice, setUpiNotice] = useState<string | null>(null);
  const idempotencyKeyRef = useRef<string>(generateIdempotencyKey());

  useEffect(() => {
    idempotencyKeyRef.current = generateIdempotencyKey();
  }, [shop?.id, items]);

  const launchRazorpayForOrder = async (order: CreatedOrderData) => {
    const orderId = order.id || (order as any)._id;
    try {
      const rzpInit = await checkoutService.createRazorpayOrder(orderId, userToken);
      if (!rzpInit?.success || !rzpInit?.data) {
        throw new Error('Could not initialize UPI payment session.');
      }

      if (!RazorpayCheckout || typeof RazorpayCheckout.open !== 'function') {
        throw new Error('RazorpayCheckout module is unavailable. Please rebuild the native app.');
      }

      const hasNativeRazorpay = Boolean(
        NativeModules?.RNRazorpayCheckout ||
        (global as any)?.TurboModuleRegistry?.get?.('RNRazorpayCheckout')
      );
      if (!hasNativeRazorpay) {
        throw new Error(
          'Razorpay native module (RNRazorpayCheckout) is not linked in this APK. Please rebuild the Android/iOS app.'
        );
      }

      const rzpData = rzpInit.data;
      const rzpResult = await RazorpayCheckout.open({
        description: 'JesFi Grocery Order',
        currency: rzpData.currency || 'INR',
        key: rzpData.keyId,
        amount: rzpData.amountPaise,
        order_id: rzpData.razorpayOrderId,
        name: 'JesFi',
        prefill: {
          contact: userPhone,
          name: userName
        },
        theme: {
          color: BRAND_COLORS.yellow
        }
      });

      if (rzpResult && rzpResult.razorpay_payment_id) {
        const verifyRes = await checkoutService.verifyRazorpayPayment(
          orderId,
          {
            razorpay_order_id: rzpResult.razorpay_order_id || rzpData.razorpayOrderId,
            razorpay_payment_id: rzpResult.razorpay_payment_id,
            razorpay_signature: rzpResult.razorpay_signature
          },
          userToken
        );

        if (verifyRes && verifyRes.success) {
          setPendingUpiOrder(null);
          setUpiNotice(null);
          const verifiedData: any = verifyRes.data || {};
          const confirmedOrder: CreatedOrderData = {
            ...order,
            status: verifiedData.status || 'confirmed',
            payment: {
              ...((order as any).payment || {}),
              ...(verifiedData.payment || {}),
              method: 'UPI',
              status: 'paid'
            }
          } as CreatedOrderData;
          onOrderPlaced(confirmedOrder);
          return;
        }
        throw new Error('Payment signature verification did not succeed.');
      }

      throw new Error('Payment was not completed.');
    } catch (rzpErr: any) {
      const formatted = formatRazorpayCheckoutError(rzpErr);
      if (formatted.isCancelled) {
        console.info('[PaymentSelectionScreen] UPI checkout cancelled by user');
      } else {
        console.warn('[PaymentSelectionScreen] UPI checkout failed:', formatted.message);
      }

      // Reconcile once with backend in case payment captured right before modal dismissal
      try {
        const statusRes = await checkoutService.getPaymentStatus(orderId, userToken);
        const pStatus = statusRes?.data?.payment?.status;
        const oStatus = statusRes?.data?.status;
        const isAlreadyPaid =
          pStatus === 'paid' ||
          pStatus === 'collected' ||
          ['confirmed', 'preparing', 'ready', 'out_for_delivery', 'delivered'].includes(String(oStatus || ''));

        if (statusRes?.success && isAlreadyPaid) {
          setPendingUpiOrder(null);
          setUpiNotice(null);
          const reconciledOrder: CreatedOrderData = {
            ...order,
            status: oStatus || 'confirmed',
            payment: {
              ...((order as any).payment || {}),
              ...(statusRes.data?.payment || {}),
              method: 'UPI',
              status: pStatus || 'paid'
            }
          } as CreatedOrderData;
          onOrderPlaced(reconciledOrder);
          return;
        }
      } catch (reconcileErr) {
        console.warn('[PaymentSelectionScreen] Payment reconciliation check failed:', reconcileErr);
      }

      setPendingUpiOrder(order);
      setUpiNotice(formatted.message);
      setIsSubmitting(false);
    }
  };

  const handlePlaceOrder = async (methodOverride?: 'cod' | 'razorpay') => {
    if (isSubmitting) return;
    const activeMethod = methodOverride || selectedMethod;

    if (!userToken) {
      Alert.alert('Sign In Required', 'Please sign in to place your grocery delivery order.');
      return;
    }

    if (!shop || !shop.id) {
      Alert.alert('Store Unavailable', 'Could not verify the fulfilling store for your items.');
      return;
    }

    if (!deliveryAddress || !deliveryAddress.trim()) {
      Alert.alert('Delivery Address Required', 'Please specify a valid delivery address.');
      return;
    }

    if (!deliveryCoords || !Number.isFinite(deliveryCoords.lat) || !Number.isFinite(deliveryCoords.lng)) {
      Alert.alert('GPS Coordinates Required', 'Accurate delivery coordinates are required to dispatch your rider.');
      return;
    }

    setIsSubmitting(true);
    setUpiNotice(null);
    try {
      if (activeMethod === 'razorpay' && pendingUpiOrder) {
        await launchRazorpayForOrder(pendingUpiOrder);
        return;
      }

      const payload = {
        shopId: shop?.id || items[0]?.shopId,
        items: items.map(item => ({
          productId: item.productId,
          quantity: item.quantity,
          shopId: item.shopId || shop?.id
        })),
        customerName: userName,
        phone: userPhone,
        address: deliveryAddress.trim(),
        deliveryLocation: {
          lat: deliveryCoords.lat,
          lng: deliveryCoords.lng
        },
        paymentMethod: (activeMethod === 'razorpay' ? 'UPI' : 'COD') as 'UPI' | 'COD'
      };

      const result = await checkoutService.createOrder(payload, userToken, idempotencyKeyRef.current);
      if (result && result.success && result.data) {
        if (activeMethod === 'razorpay') {
          setPendingUpiOrder(result.data);
          await launchRazorpayForOrder(result.data);
        } else {
          setPendingUpiOrder(null);
          onOrderPlaced(result.data);
        }
      } else {
        throw new Error(result?.message || 'Order could not be processed.');
      }
    } catch (err: any) {
      const formatted = formatRazorpayCheckoutError(err);
      console.warn('[PaymentSelectionScreen] Order placement notice:', formatted.message);
      Alert.alert('Order Placement Notice', formatted.message);
      setIsSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={[styles.root, style]}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />

      {/* Screen Header */}
      <View style={[styles.navHeader, { paddingTop: Platform.OS === 'android' ? Math.max(insets.top + 8, 16) : Math.max(insets.top + 4, 12) }]}>
        <TouchableOpacity
          onPress={onBack}
          disabled={isSubmitting}
          style={styles.backBtn}
          accessibilityRole="button"
          accessibilityLabel="Back to checkout"
        >
          <Icon name="arrow-back" size={20} color={BRAND_COLORS.charcoal} />
        </TouchableOpacity>

        <View style={styles.headerTitleGroup}>
          <Text style={styles.headerTitle}>Select Payment</Text>
          <Text style={styles.headerSubtitle}>Choose how you want to pay</Text>
        </View>

        <View style={styles.headerRightPlaceholder} />
      </View>

      <ScrollView style={styles.scrollList} contentContainerStyle={styles.scrollContent}>
        {/* Order Price & Destination Summary Card */}
        <View style={styles.summaryCard}>
          <View style={styles.summaryRow}>
            <View>
              <Text style={styles.summaryStoreLabel}>FULFILLING STORE</Text>
              <Text style={styles.summaryStoreName}>{shop?.name || 'JesFi Partner Store'}</Text>
            </View>
            <View style={styles.amountBadge}>
              <Text style={styles.amountBadgeLabel}>TOTAL TO PAY</Text>
              <Text style={styles.amountBadgeValue}>₹{Math.round(totalAmount)}</Text>
            </View>
          </View>

          <View style={styles.summaryDivider} />

          <View style={styles.addressRow}>
            <Icon name="location" size={16} color="#059669" style={{ marginRight: 6 }} />
            <Text style={styles.addressText} numberOfLines={1}>
              {deliveryAddress}
            </Text>
          </View>
        </View>

        {/* Section Heading */}
        <Text style={styles.sectionHeaderTitle}>Select Payment Method</Text>

        {/* 1. Cash on Delivery (COD) Card */}
        <TouchableOpacity
          style={[styles.paymentCard, selectedMethod === 'cod' && styles.paymentCardSelected]}
          onPress={() => {
            setSelectedMethod('cod');
            setUpiNotice(null);
          }}
          disabled={isSubmitting}
          activeOpacity={0.9}
        >
          <View style={styles.cardTopRow}>
            <View style={styles.cardLeft}>
              <View style={[styles.iconBox, { backgroundColor: BRAND_COLORS.yellow }]}>
                <Icon name="cash" size={22} color={BRAND_COLORS.charcoal} />
              </View>
              <View style={styles.textGroup}>
                <View style={styles.titleRow}>
                  <Text style={styles.paymentTitle}>Cash on Delivery (COD)</Text>
                  <View style={styles.selectedPill}>
                    <Text style={styles.selectedPillText}>RECOMMENDED</Text>
                  </View>
                </View>
                <Text style={styles.paymentSubtitle}>
                  Pay in cash or UPI QR directly to the delivery partner upon arrival.
                </Text>
              </View>
            </View>

            <View style={[styles.radioCircle, selectedMethod === 'cod' && styles.radioCircleActive]}>
              {selectedMethod === 'cod' && (
                <Icon name="checkmark" size={14} color="#FFFFFF" />
              )}
            </View>
          </View>

          {/* Place Order Yellow Button Inside the COD Box at Bottom Middle */}
          {selectedMethod === 'cod' && (
            <TouchableOpacity
              style={[styles.codPlaceOrderBtn, isSubmitting && styles.codPlaceOrderBtnDisabled]}
              onPress={() => handlePlaceOrder('cod')}
              disabled={isSubmitting}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel="Place Order"
            >
              {isSubmitting ? (
                <View style={styles.btnContentRow}>
                  <ActivityIndicator size="small" color={BRAND_COLORS.charcoal} style={{ marginRight: 8 }} />
                  <Text style={styles.codPlaceOrderBtnText}>Placing Order...</Text>
                </View>
              ) : (
                <View style={styles.btnContentRow}>
                  <Text style={styles.codPlaceOrderBtnText}>Place Order</Text>
                  <Icon name="arrow-forward" size={18} color={BRAND_COLORS.charcoal} style={{ marginLeft: 6 }} />
                </View>
              )}
            </TouchableOpacity>
          )}
        </TouchableOpacity>

        {/* 2. UPI / Online Payment (Razorpay) Card */}
        <TouchableOpacity
          style={[styles.paymentCard, selectedMethod === 'razorpay' && styles.paymentCardSelected]}
          onPress={() => setSelectedMethod('razorpay')}
          disabled={isSubmitting}
          activeOpacity={0.9}
        >
          <View style={styles.cardTopRow}>
            <View style={styles.cardLeft}>
              <View style={[styles.iconBox, { backgroundColor: '#EFF6FF' }]}>
                <Icon name="phone-portrait-outline" size={22} color="#2563EB" />
              </View>
              <View style={styles.textGroup}>
                <View style={styles.titleRow}>
                  <Text style={styles.paymentTitle}>UPI / Online Payment (GPay, PhonePe, Paytm, BHIM)</Text>
                </View>
                <Text style={styles.paymentSubtitle}>
                  Pay instantly using any UPI app
                </Text>
              </View>
            </View>

            <View style={[styles.radioCircle, selectedMethod === 'razorpay' && styles.radioCircleActive]}>
              {selectedMethod === 'razorpay' && (
                <Icon name="checkmark" size={14} color="#FFFFFF" />
              )}
            </View>
          </View>

          {selectedMethod === 'razorpay' && (
            <TouchableOpacity
              style={[styles.codPlaceOrderBtn, isSubmitting && styles.codPlaceOrderBtnDisabled]}
              onPress={() => handlePlaceOrder('razorpay')}
              disabled={isSubmitting}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel="Pay Now via UPI"
            >
              {isSubmitting ? (
                <View style={styles.btnContentRow}>
                  <ActivityIndicator size="small" color={BRAND_COLORS.charcoal} style={{ marginRight: 8 }} />
                  <Text style={styles.codPlaceOrderBtnText}>Opening UPI...</Text>
                </View>
              ) : (
                <View style={styles.btnContentRow}>
                  <Text style={styles.codPlaceOrderBtnText}>
                    {pendingUpiOrder ? 'Retry UPI Payment' : `Pay ₹${Math.round(totalAmount)} via UPI`}
                  </Text>
                  <Icon name="arrow-forward" size={18} color={BRAND_COLORS.charcoal} style={{ marginLeft: 6 }} />
                </View>
              )}
            </TouchableOpacity>
          )}
        </TouchableOpacity>

        {/* Non-destructive UPI Retry Banner if payment was cancelled or failed */}
        {Boolean(upiNotice && pendingUpiOrder && selectedMethod === 'razorpay') && (
          <View style={styles.upiRetryBanner}>
            <View style={styles.upiRetryTextRow}>
              <Icon name="alert-circle-outline" size={18} color="#92400E" style={{ marginRight: 8, marginTop: 1 }} />
              <Text style={styles.upiRetryText}>{upiNotice}</Text>
            </View>
            <TouchableOpacity
              activeOpacity={0.85}
              disabled={isSubmitting}
              onPress={() => handlePlaceOrder('razorpay')}
              style={styles.upiRetryBtn}
            >
              <Icon name="refresh-outline" size={15} color={BRAND_COLORS.charcoal} style={{ marginRight: 6 }} />
              <Text style={styles.upiRetryBtnText}>Retry UPI Payment</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Informative Assurance Note */}
        <View style={styles.infoBanner}>
          <Icon name="shield-checkmark" size={18} color="#059669" style={{ marginRight: 8, marginTop: 1 }} />
          <Text style={styles.infoBannerText}>
            JesFi Zero-Risk Guarantee: No advance online charges needed. Inspect your fresh groceries at your door before making payment.
          </Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#F9FAFB'
  },
  navHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 16,
    paddingBottom: 16,
    minHeight: 64,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
    zIndex: 10
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center'
  },
  headerTitleGroup: {
    alignItems: 'center'
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '900',
    color: BRAND_COLORS.charcoal
  },
  headerSubtitle: {
    fontSize: 11,
    color: '#059669',
    fontWeight: '700',
    marginTop: 1
  },
  headerRightPlaceholder: {
    width: 38
  },
  scrollList: {
    flex: 1
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 40
  },
  summaryCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    marginBottom: 20,
    borderWidth: 1.5,
    borderColor: '#E5E7EB',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 2
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between'
  },
  summaryStoreLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: '#6B7280',
    letterSpacing: 0.5
  },
  summaryStoreName: {
    fontSize: 15,
    fontWeight: '900',
    color: BRAND_COLORS.charcoal,
    marginTop: 2
  },
  amountBadge: {
    alignItems: 'flex-end',
    backgroundColor: '#FFFDF0',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: BRAND_COLORS.yellow
  },
  amountBadgeLabel: {
    fontSize: 9,
    fontWeight: '800',
    color: '#854D0E',
    letterSpacing: 0.5
  },
  amountBadgeValue: {
    fontSize: 17,
    fontWeight: '900',
    color: BRAND_COLORS.charcoal,
    marginTop: 1
  },
  summaryDivider: {
    height: 1,
    backgroundColor: '#F3F4F6',
    marginVertical: 12
  },
  addressRow: {
    flexDirection: 'row',
    alignItems: 'center'
  },
  addressText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#4B5563',
    flex: 1
  },
  sectionHeaderTitle: {
    fontSize: 15,
    fontWeight: '900',
    color: BRAND_COLORS.charcoal,
    marginBottom: 12,
    marginLeft: 2
  },
  paymentCard: {
    flexDirection: 'column',
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    marginBottom: 14,
    borderWidth: 1.5,
    borderColor: '#E5E7EB',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.03,
    shadowRadius: 4,
    elevation: 1
  },
  paymentCardSelected: {
    borderColor: '#16A34A',
    borderWidth: 2,
    backgroundColor: '#FFFFFF'
  },
  paymentCardDisabled: {
    backgroundColor: '#F9FAFB',
    borderColor: '#E5E7EB',
    opacity: 0.85
  },
  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    width: '100%'
  },
  cardLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 10
  },
  iconBox: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12
  },
  textGroup: {
    flex: 1
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    marginBottom: 3
  },
  paymentTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: BRAND_COLORS.charcoal,
    marginRight: 6
  },
  selectedPill: {
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4
  },
  selectedPillText: {
    fontSize: 9,
    fontWeight: '800',
    color: '#15803D',
    letterSpacing: 0.5
  },
  laterPill: {
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4
  },
  laterPillText: {
    fontSize: 8,
    fontWeight: '800',
    color: '#B45309',
    letterSpacing: 0.5
  },
  paymentSubtitle: {
    fontSize: 11,
    color: '#6B7280',
    lineHeight: 16
  },
  radioCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: '#D1D5DB',
    alignItems: 'center',
    justifyContent: 'center'
  },
  radioCircleActive: {
    borderColor: '#16A34A',
    backgroundColor: '#16A34A'
  },
  chevronBox: {
    paddingLeft: 4
  },
  codPlaceOrderBtn: {
    backgroundColor: BRAND_COLORS.yellow,
    borderRadius: 10,
    paddingVertical: 13,
    paddingHorizontal: 20,
    alignSelf: 'stretch',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 14,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 4,
    elevation: 2
  },
  codPlaceOrderBtnDisabled: {
    backgroundColor: '#E5E7EB'
  },
  codPlaceOrderBtnText: {
    fontSize: 15,
    fontWeight: '800',
    color: BRAND_COLORS.charcoal,
    letterSpacing: -0.2
  },
  btnContentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center'
  },
  infoBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: '#ECFDF5',
    borderRadius: 14,
    padding: 14,
    marginTop: 8,
    borderWidth: 1,
    borderColor: '#A7F3D0'
  },
  infoBannerText: {
    fontSize: 12,
    color: '#065F46',
    lineHeight: 17,
    flex: 1,
    fontWeight: '500'
  },
  upiRetryBanner: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FCD34D',
    borderRadius: 14,
    padding: 14,
    marginBottom: 14
  },
  upiRetryTextRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 10
  },
  upiRetryText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '600',
    color: '#92400E',
    lineHeight: 18
  },
  upiRetryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: BRAND_COLORS.yellow,
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 14
  },
  upiRetryBtnText: {
    fontSize: 13,
    fontWeight: '800',
    color: BRAND_COLORS.charcoal
  }
});

export default PaymentSelectionScreen;
