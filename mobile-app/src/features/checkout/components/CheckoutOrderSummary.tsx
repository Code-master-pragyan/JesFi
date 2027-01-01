import React from 'react';
import {
  StyleSheet,
  Text,
  View,
  ViewStyle
} from 'react-native';
import { BRAND_COLORS } from '../../../design-system/theme/colors';
import { Icon } from '../../../design-system/components/Navigation/Icon';
import { CartItem, CartShopContext } from '../../../services/cartStorageService';
import { STANDARD_DELIVERY_FEE } from '../../cart/components/CartSummary';

export interface CheckoutOrderSummaryProps {
  shop: CartShopContext | null;
  items: CartItem[];
  deliveryFee?: number;
  deliveryDistanceKm?: number;
  deliveryRatePerKm?: number;
  isFixedDeliveryFee?: boolean;
  coinsApplied?: number;
  appliedCoupon?: { code: string; discountAmount: number } | null;
  style?: ViewStyle;
}

/**
 * Stage 3.3.3 & Stage 6.2.7 — Checkout Order Summary
 * Presents active store details, purchased item rows, and itemized bill summary with ₹8/km delivery fee.
 */
export const CheckoutOrderSummary: React.FC<CheckoutOrderSummaryProps> = ({
  shop,
  items = [],
  deliveryFee = STANDARD_DELIVERY_FEE,
  deliveryDistanceKm,
  deliveryRatePerKm = 8,
  isFixedDeliveryFee = false,
  coinsApplied = 0,
  appliedCoupon = null,
  style
}) => {
  const activeRate = Number.isFinite(Number(deliveryRatePerKm)) ? Number(deliveryRatePerKm) : 8;
  const subtotal = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const roundedDeliveryFee = Math.round(deliveryFee);
  const totalBeforeCoins = Math.round(subtotal + roundedDeliveryFee);
  const coinDiscount = Math.max(0, Math.min(Math.round(coinsApplied), totalBeforeCoins));
  const afterCoins = Math.max(0, totalBeforeCoins - coinDiscount);
  const couponDiscount = appliedCoupon
    ? Math.max(0, Math.min(afterCoins, Math.round(Number(appliedCoupon.discountAmount) || 0)))
    : 0;
  const estimatedTotal = Math.max(0, afterCoins - couponDiscount);

  const shopNames = Array.from(
    new Set(items.map(it => it.shopName).filter(Boolean) as string[])
  );
  const isMultiShop = shopNames.length > 1;
  const storeDisplayText = isMultiShop
    ? `${shopNames.length} Stores (${shopNames.join(', ')})`
    : (shopNames[0] || shop?.name || '');

  return (
    <View style={[styles.container, style]}>
      {/* Order Items & Fulfilling Store Breakdown */}
      <View
        style={styles.summaryCard}
        accessibilityLabel={`Fulfilling Store: ${storeDisplayText}`}
      >
        <View style={styles.cardHeader}>
          <Text style={styles.cardTitle}>Order Items ({items.length})</Text>
          {Boolean(storeDisplayText) && (
            <Text style={styles.storeNameText} numberOfLines={1}>
              {storeDisplayText}
            </Text>
          )}
        </View>

        <View style={styles.itemsList}>
          {items.map((item, idx) => {
            const itemKey = item.productId || `order-item-${idx}`;
            const lineSubtotal = item.price * item.quantity;
            return (
              <View key={itemKey} style={styles.itemRow}>
                <View style={styles.itemLeft}>
                  <Text style={styles.itemName} numberOfLines={1}>
                    {item.name}
                  </Text>
                  <Text style={styles.itemUnit}>
                    {[item.colorName, item.unit].filter(Boolean).join(' · ')
                      ? `${[item.colorName, item.unit].filter(Boolean).join(' · ')} · `
                      : ''}₹{item.price} each
                    {Boolean(item.shopName && isMultiShop) && ` · 🏬 ${item.shopName}`}
                  </Text>
                </View>

                <View style={styles.itemRight}>
                  <Text style={styles.itemQty}>× {item.quantity}</Text>
                  <Text style={styles.itemSubtotal}>₹{lineSubtotal}</Text>
                </View>
              </View>
            );
          })}
        </View>

        {/* Divider */}
        <View style={styles.divider} />

        {/* Bill Details */}
        <View style={styles.billRows}>
          <View style={styles.billRow}>
            <Text style={styles.billLabel}>Item Total</Text>
            <Text style={styles.billValue}>₹{subtotal}</Text>
          </View>

          <View style={styles.billRow}>
            <View style={styles.labelWithTag}>
              <Text style={styles.billLabel}>Delivery Partner Fee</Text>
              <Text style={styles.tagText}>
                {isFixedDeliveryFee
                  ? (deliveryDistanceKm ? `${deliveryDistanceKm} km · Fixed Fee` : 'Fixed Fee')
                  : (deliveryDistanceKm ? `${deliveryDistanceKm} km · ₹${activeRate}/km` : `₹${activeRate}/km`)}
              </Text>
            </View>
            <Text style={styles.billValue}>₹{roundedDeliveryFee}</Text>
          </View>

          {coinDiscount > 0 && (
            <View style={styles.billRow}>
              <View style={styles.labelWithTag}>
                <Text style={[styles.billLabel, { color: '#047857', fontWeight: '700' }]}>
                  JesFi Coins Applied
                </Text>
                <Text style={[styles.tagText, { backgroundColor: '#D1FAE5', color: '#047857' }]}>
                  {coinDiscount} Coins
                </Text>
              </View>
              <Text style={[styles.billValue, { color: '#047857', fontWeight: '800' }]}>
                -₹{coinDiscount}
              </Text>
            </View>
          )}

          {couponDiscount > 0 && appliedCoupon && (
            <View style={styles.billRow}>
              <View style={styles.labelWithTag}>
                <Text style={[styles.billLabel, { color: '#047857', fontWeight: '700' }]}>
                  Coupon Applied
                </Text>
                <Text style={[styles.tagText, { backgroundColor: '#D1FAE5', color: '#047857' }]}>
                  {appliedCoupon.code}
                </Text>
              </View>
              <Text style={[styles.billValue, { color: '#047857', fontWeight: '800' }]}>
                -₹{couponDiscount}
              </Text>
            </View>
          )}

          <View style={[styles.billRow, styles.totalRow]}>
            <View>
              <Text style={styles.totalLabel}>Estimated Total</Text>
              <Text style={styles.totalSubtitle}>Includes all items & delivery fee</Text>
            </View>
            <Text style={styles.totalValue}>₹{estimatedTotal}</Text>
          </View>
        </View>

        {/* Server Validation Disclaimer */}
        <View style={styles.disclaimerBox}>
          <Icon name="information-circle-outline" size={13} color="#6B7280" style={{ marginRight: 4, marginTop: 1 }} />
          <Text style={styles.disclaimerText}>
            Final inventory and delivery availability are verified by the server upon order placement.
          </Text>
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginBottom: 20
  },
  summaryCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 14
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
    marginBottom: 12
  },
  cardTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: BRAND_COLORS.charcoal
  },
  storeNameText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#4B5563',
    maxWidth: '55%',
    textAlign: 'right'
  },
  itemsList: {
    marginBottom: 10
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 7
  },
  itemLeft: {
    flex: 1,
    marginRight: 10
  },
  itemName: {
    fontSize: 13,
    fontWeight: '700',
    color: BRAND_COLORS.charcoal
  },
  itemUnit: {
    fontSize: 11,
    color: '#6B7280',
    marginTop: 2
  },
  itemRight: {
    alignItems: 'flex-end'
  },
  itemQty: {
    fontSize: 12,
    fontWeight: '600',
    color: '#4B5563'
  },
  itemSubtotal: {
    fontSize: 13,
    fontWeight: '700',
    color: BRAND_COLORS.charcoal,
    marginTop: 2
  },
  divider: {
    height: 1,
    backgroundColor: '#F3F4F6',
    marginVertical: 10
  },
  billRows: {
    marginTop: 2
  },
  billRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 4
  },
  labelWithTag: {
    flexDirection: 'row',
    alignItems: 'center'
  },
  tagText: {
    fontSize: 9,
    fontWeight: '700',
    color: '#059669',
    backgroundColor: '#ECFDF5',
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
    marginLeft: 6
  },
  billLabel: {
    fontSize: 13,
    color: '#4B5563',
    fontWeight: '500'
  },
  billValue: {
    fontSize: 13,
    fontWeight: '700',
    color: BRAND_COLORS.charcoal
  },
  totalRow: {
    paddingTop: 8,
    marginTop: 6,
    borderTopWidth: 1,
    borderTopColor: '#F3F4F6'
  },
  totalLabel: {
    fontSize: 15,
    fontWeight: '800',
    color: BRAND_COLORS.charcoal
  },
  totalSubtitle: {
    fontSize: 11,
    color: '#6B7280',
    marginTop: 1
  },
  totalValue: {
    fontSize: 18,
    fontWeight: '900',
    color: BRAND_COLORS.charcoal
  },
  disclaimerBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: '#F9FAFB',
    borderRadius: 8,
    padding: 8,
    marginTop: 12
  },
  disclaimerText: {
    fontSize: 11,
    color: '#6B7280',
    lineHeight: 15,
    flex: 1
  }
});

export default CheckoutOrderSummary;
