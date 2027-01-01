import React from 'react';
import {
  StyleSheet,
  Text,
  View,
  ViewStyle
} from 'react-native';
import { BRAND_COLORS } from '../../../design-system/theme/colors';
import { Icon } from '../../../design-system/components/Navigation/Icon';

export interface OrderPriceSummaryProps {
  subtotal: number;
  deliveryFee: number;
  totalBeforeCoins?: number;
  coinDiscount?: number;
  couponCode?: string;
  couponDiscount?: number;
  totalAmount: number;
  paymentMethod?: string;
  paymentStatus?: string;
  style?: ViewStyle;
}

/**
 * Stage 3.3.4 — Order Price & Payment Summary
 * Presents official snapshot of item subtotal, delivery fee, JesFi coin discount,
 * final payable total, and payment status.
 */
export const OrderPriceSummary: React.FC<OrderPriceSummaryProps> = ({
  subtotal,
  deliveryFee,
  totalBeforeCoins,
  coinDiscount = 0,
  couponCode = '',
  couponDiscount = 0,
  totalAmount,
  paymentMethod = 'COD',
  paymentStatus = 'pending',
  style
}) => {
  const isPaid = paymentStatus === 'paid' || paymentStatus === 'collected';
  const appliedDiscount = Math.max(0, Math.round(Number(coinDiscount) || 0));
  const appliedCouponDiscount = Math.max(0, Math.round(Number(couponDiscount) || 0));
  const finalTotal =
    typeof totalAmount === 'number'
      ? Math.max(0, Math.round(totalAmount))
      : Math.max(0, Math.round((Number(totalBeforeCoins) || (subtotal + deliveryFee)) - appliedDiscount - appliedCouponDiscount));

  return (
    <View style={[styles.container, style]}>
      <View style={styles.sectionHeader}>
        <Icon name="receipt-outline" size={17} color={BRAND_COLORS.charcoal} style={{ marginRight: 6 }} />
        <Text style={styles.sectionTitle}>Bill & Payment Details</Text>
      </View>

      <View style={styles.card}>
        {/* Subtotal */}
        <View style={styles.row}>
          <Text style={styles.label}>Item Total</Text>
          <Text style={styles.value}>₹{subtotal}</Text>
        </View>

        {/* Delivery Fee */}
        <View style={styles.row}>
          <View style={styles.labelWithTag}>
            <Text style={styles.label}>Delivery Partner Fee</Text>
            <Text style={styles.tag}>Standard</Text>
          </View>
          <Text style={styles.value}>₹{Math.round(deliveryFee)}</Text>
        </View>

        {/* JesFi Coins Discount */}
        {appliedDiscount > 0 && (
          <View style={styles.row}>
            <Text style={[styles.label, { color: '#059669', fontWeight: '700' }]}>
              JesFi Coins Used ({appliedDiscount} Coins)
            </Text>
            <Text style={[styles.value, { color: '#059669', fontWeight: '800' }]}>
              -₹{appliedDiscount}
            </Text>
          </View>
        )}

        {/* Coupon Discount */}
        {appliedCouponDiscount > 0 && (
          <View style={styles.row}>
            <Text style={[styles.label, { color: '#059669', fontWeight: '700' }]}>
              Coupon Applied{couponCode ? ` (${couponCode})` : ''}
            </Text>
            <Text style={[styles.value, { color: '#059669', fontWeight: '800' }]}>
              -₹{appliedCouponDiscount}
            </Text>
          </View>
        )}

        {/* Divider */}
        <View style={styles.divider} />

        {/* Total Amount */}
        <View style={[styles.row, styles.totalRow]}>
          <Text style={styles.totalLabel}>Total Amount</Text>
          <Text style={styles.totalValue}>₹{finalTotal}</Text>
        </View>

        {/* Divider */}
        <View style={styles.divider} />

        {/* Payment Method & Collection Status */}
        <View style={styles.paymentInfoRow}>
          <View style={styles.paymentMethodGroup}>
            <Icon name="cash-outline" size={18} color={BRAND_COLORS.charcoal} style={{ marginRight: 6 }} />
            <Text style={styles.paymentMethodText}>
              Payment: {paymentMethod === 'COD' ? 'Cash on Delivery' : paymentMethod}
            </Text>
          </View>

          <View style={[styles.paymentStatusPill, isPaid ? styles.paidPill : styles.pendingPill]}>
            <Text style={[styles.paymentStatusText, isPaid ? styles.paidText : styles.pendingText]}>
              {isPaid ? 'PAID' : 'DUE ON ARRIVAL'}
            </Text>
          </View>
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginBottom: 24
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: BRAND_COLORS.charcoal
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 16
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 4
  },
  label: {
    fontSize: 13,
    color: '#4B5563',
    fontWeight: '500'
  },
  labelWithTag: {
    flexDirection: 'row',
    alignItems: 'center'
  },
  tag: {
    fontSize: 9,
    fontWeight: '700',
    color: '#059669',
    backgroundColor: '#ECFDF5',
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
    marginLeft: 6
  },
  value: {
    fontSize: 13,
    fontWeight: '700',
    color: BRAND_COLORS.charcoal
  },
  divider: {
    height: 1,
    backgroundColor: '#F3F4F6',
    marginVertical: 10
  },
  totalRow: {
    paddingVertical: 4
  },
  totalLabel: {
    fontSize: 15,
    fontWeight: '800',
    color: BRAND_COLORS.charcoal
  },
  totalValue: {
    fontSize: 18,
    fontWeight: '900',
    color: BRAND_COLORS.charcoal
  },
  paymentInfoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 4
  },
  paymentMethodGroup: {
    flexDirection: 'row',
    alignItems: 'center'
  },
  paymentMethodText: {
    fontSize: 13,
    fontWeight: '700',
    color: BRAND_COLORS.charcoal
  },
  paymentStatusPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1
  },
  pendingPill: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A'
  },
  paidPill: {
    backgroundColor: '#ECFDF5',
    borderColor: '#A7F3D0'
  },
  paymentStatusText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.4
  },
  pendingText: {
    color: '#B45309'
  },
  paidText: {
    color: '#047857'
  }
});

export default OrderPriceSummary;
