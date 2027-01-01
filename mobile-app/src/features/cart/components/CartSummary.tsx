import React from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ViewStyle
} from 'react-native';
import { BRAND_COLORS } from '../../../design-system/theme/colors';
import { Icon } from '../../../design-system/components/Navigation/Icon';

export interface CartSummaryProps {
  subtotal: number;
  deliveryFee?: number;
  deliveryDistanceKm?: number;
  deliveryRatePerKm?: number;
  isFixedDeliveryFee?: boolean;
  isSubmitting?: boolean;
  disabled?: boolean;
  disabledMessage?: string;
  onProceedToCheckout: () => void;
  style?: ViewStyle;
}

// Official JesFi delivery fee policy: ₹8 per km one-way road route
export const DELIVERY_RATE_PER_KM = 8;
// Backward compatibility fallback export
export const STANDARD_DELIVERY_FEE = 35;

/**
 * Stage 3.3.2D & Stage 6.2.7 — Cart Price Summary & Checkout Entry Point
 * Displays items subtotal, distance-based delivery partner fee (₹8/km), estimated total,
 * server validation disclaimer, and prominent Proceed to Checkout CTA.
 */
export const CartSummary: React.FC<CartSummaryProps> = ({
  subtotal,
  deliveryFee = STANDARD_DELIVERY_FEE,
  deliveryDistanceKm,
  deliveryRatePerKm = DELIVERY_RATE_PER_KM,
  isFixedDeliveryFee = false,
  isSubmitting = false,
  disabled = false,
  disabledMessage,
  onProceedToCheckout,
  style
}) => {
  const activeRate = Number.isFinite(Number(deliveryRatePerKm)) ? Number(deliveryRatePerKm) : DELIVERY_RATE_PER_KM;
  const roundedDeliveryFee = Math.round(deliveryFee);
  const estimatedTotal = Math.round(subtotal + deliveryFee);
  const isCtaDisabled = isSubmitting || subtotal <= 0 || disabled;

  return (
    <View style={[styles.container, style]}>
      {/* Bill Details Title */}
      <View style={styles.headerRow}>
        <Icon name="receipt-outline" size={16} color={BRAND_COLORS.charcoal} style={{ marginRight: 6 }} />
        <Text style={styles.headerTitle}>Bill Summary</Text>
      </View>

      {/* Breakdown Rows */}
      <View style={styles.breakdownCard}>
        {/* Items Subtotal */}
        <View style={styles.summaryRow}>
          <Text style={styles.summaryLabel}>Item Total</Text>
          <Text style={styles.summaryValue}>₹{subtotal}</Text>
        </View>

        {/* Delivery Partner Fee */}
        <View style={styles.summaryRow}>
          <View style={styles.labelWithIcon}>
            <Text style={styles.summaryLabel}>Delivery Partner Fee</Text>
            <Text style={styles.feeBadge}>
              {isFixedDeliveryFee
                ? (deliveryDistanceKm ? `${deliveryDistanceKm} km · Fixed Fee` : 'Fixed Fee')
                : (deliveryDistanceKm ? `${deliveryDistanceKm} km · ₹${activeRate}/km` : `₹${activeRate}/km`)}
            </Text>
          </View>
          <Text style={styles.summaryValue}>₹{roundedDeliveryFee}</Text>
        </View>

        {/* Divider */}
        <View style={styles.divider} />

        {/* Estimated Total Row */}
        <View style={styles.totalRow}>
          <View>
            <Text style={styles.totalLabel}>Estimated Total</Text>
            <Text style={styles.totalSubtitle}>Includes items & delivery fee</Text>
          </View>
          <Text style={styles.totalValue}>₹{estimatedTotal}</Text>
        </View>
      </View>

      {/* Server Disclaimer Note */}
      <View style={styles.disclaimerBox}>
        <Icon name="information-circle-outline" size={13} color="#6B7280" style={{ marginRight: 4, marginTop: 1 }} />
        <Text style={styles.disclaimerText}>
          {isFixedDeliveryFee
            ? (roundedDeliveryFee === 0
                ? 'Free delivery offer active (₹0 fixed delivery charge). Final inventory and delivery availability confirmed at checkout.'
                : `Fixed delivery charge of ₹${roundedDeliveryFee} applied for this store. Final inventory and delivery availability confirmed at checkout.`)
            : (activeRate === 0
                ? 'Free delivery offer active (₹0/km) on one-way road distance from the shop. Final inventory and delivery availability confirmed at checkout.'
                : `Delivery fee is calculated at ₹${activeRate} per km of one-way road distance from the shop. Final inventory and delivery availability confirmed at checkout.`)}
        </Text>
      </View>

      {/* Checkout Action Button */}
      <TouchableOpacity
        activeOpacity={0.82}
        onPress={!isCtaDisabled ? onProceedToCheckout : undefined}
        disabled={isCtaDisabled}
        style={[
          styles.checkoutBtn,
          isCtaDisabled && styles.checkoutBtnDisabled
        ]}
        accessibilityRole="button"
        accessibilityLabel={disabled ? (disabledMessage || 'Store Temporarily Closed') : 'Proceed to Checkout'}
      >
        {isSubmitting ? (
          <ActivityIndicator color={BRAND_COLORS.charcoal} size="small" />
        ) : disabled ? (
          <View style={styles.checkoutBtnCentered}>
            <Icon name="alert-circle-outline" size={16} color="#6B7280" style={{ marginRight: 6 }} />
            <Text style={styles.checkoutBtnDisabledText} numberOfLines={1}>
              {disabledMessage && disabledMessage.toLowerCase().includes('zone')
                ? 'Outside Delivery Zone'
                : 'Store Temporarily Closed'}
            </Text>
          </View>
        ) : (
          <>
            <View style={styles.checkoutBtnLeft}>
              <Text style={styles.checkoutTotalText}>₹{estimatedTotal}</Text>
              <Text style={styles.checkoutTotalSubtext}>TOTAL</Text>
            </View>

            <View style={styles.checkoutBtnRight}>
              <Text style={styles.checkoutBtnText}>Proceed to Checkout</Text>
              <Icon name="arrow-forward" size={16} color={BRAND_COLORS.charcoal} style={{ marginLeft: 6 }} />
            </View>
          </>
        )}
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 24,
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#F3F4F6'
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8
  },
  headerTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: BRAND_COLORS.charcoal
  },
  breakdownCard: {
    backgroundColor: '#F9FAFB',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    padding: 12,
    marginBottom: 10
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 5
  },
  labelWithIcon: {
    flexDirection: 'row',
    alignItems: 'center'
  },
  summaryLabel: {
    fontSize: 13,
    color: '#4B5563'
  },
  feeBadge: {
    fontSize: 9,
    fontWeight: '700',
    color: '#15803D',
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
    marginLeft: 6
  },
  summaryValue: {
    fontSize: 13,
    fontWeight: '700',
    color: BRAND_COLORS.charcoal
  },
  divider: {
    height: 1,
    backgroundColor: '#E5E7EB',
    marginVertical: 8
  },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 2
  },
  totalLabel: {
    fontSize: 14,
    fontWeight: '800',
    color: BRAND_COLORS.charcoal
  },
  totalSubtitle: {
    fontSize: 10,
    color: '#9CA3AF',
    marginTop: 1
  },
  totalValue: {
    fontSize: 17,
    fontWeight: '900',
    color: BRAND_COLORS.charcoal
  },
  disclaimerBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 14,
    paddingHorizontal: 4
  },
  disclaimerText: {
    fontSize: 11,
    color: '#6B7280',
    lineHeight: 15,
    flex: 1
  },
  checkoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: BRAND_COLORS.yellow,
    borderRadius: 28,
    paddingVertical: 14,
    paddingHorizontal: 20,
    borderWidth: 1,
    borderColor: '#FDE047',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 4,
    elevation: 3
  },
  checkoutBtnDisabled: {
    opacity: 0.6,
    backgroundColor: '#E5E7EB',
    borderColor: '#D1D5DB',
    borderRadius: 28
  },
  checkoutBtnCentered: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
    paddingVertical: 4
  },
  checkoutBtnDisabledText: {
    fontSize: 14,
    fontWeight: '800',
    color: '#6B7280'
  },
  checkoutBtnLeft: {
    flexDirection: 'column'
  },
  checkoutTotalText: {
    fontSize: 16,
    fontWeight: '900',
    color: BRAND_COLORS.charcoal
  },
  checkoutTotalSubtext: {
    fontSize: 9,
    fontWeight: '800',
    color: '#78350F',
    letterSpacing: 0.5
  },
  checkoutBtnRight: {
    flexDirection: 'row',
    alignItems: 'center'
  },
  checkoutBtnText: {
    fontSize: 15,
    fontWeight: '800',
    color: BRAND_COLORS.charcoal
  }
});

export default CartSummary;
