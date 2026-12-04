import React from 'react';
import {
  StyleSheet,
  Text,
  View,
  ViewStyle
} from 'react-native';
import { BRAND_COLORS } from '../../../design-system/theme/colors';
import { Icon } from '../../../design-system/components/Navigation/Icon';

export interface CheckoutPaymentMethodProps {
  style?: ViewStyle;
}

/**
 * Stage 3.3.3 — Checkout Payment Method (COD Only)
 * Enforces authoritative JesFi Cash on Delivery payment policy with clear customer assurance.
 */
export const CheckoutPaymentMethod: React.FC<CheckoutPaymentMethodProps> = ({ style }) => {
  return (
    <View style={[styles.container, style]}>
      <View style={styles.sectionHeader}>
        <Icon name="cash-outline" size={18} color={BRAND_COLORS.charcoal} style={{ marginRight: 6 }} />
        <Text style={styles.sectionTitle}>Payment Method</Text>
      </View>

      <View style={styles.paymentCard}>
        <View style={styles.leftGroup}>
          <View style={styles.iconBox}>
            <Icon name="cash" size={20} color={BRAND_COLORS.charcoal} />
          </View>

          <View style={styles.textGroup}>
            <View style={styles.titleRow}>
              <Text style={styles.paymentTitle}>Cash on Delivery (COD)</Text>
              <View style={styles.activePill}>
                <Text style={styles.activePillText}>SELECTED</Text>
              </View>
            </View>
            <Text style={styles.paymentSubtitle}>
              Pay in cash or UPI QR directly to the delivery partner upon arrival.
            </Text>
          </View>
        </View>

        {/* Selected Radio / Checkmark Indicator */}
        <View style={styles.checkCircle}>
          <Icon name="checkmark" size={14} color="#FFFFFF" />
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
    marginBottom: 12
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: BRAND_COLORS.charcoal
  },
  paymentCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1.5,
    borderColor: BRAND_COLORS.charcoal,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 2,
    elevation: 1
  },
  leftGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 10
  },
  iconBox: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: BRAND_COLORS.yellow,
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
    marginBottom: 2
  },
  paymentTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: BRAND_COLORS.charcoal,
    marginRight: 6
  },
  activePill: {
    backgroundColor: '#DEF7EC',
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4
  },
  activePillText: {
    fontSize: 9,
    fontWeight: '800',
    color: '#03543F',
    letterSpacing: 0.5
  },
  paymentSubtitle: {
    fontSize: 12,
    color: '#6B7280',
    lineHeight: 16
  },
  checkCircle: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: BRAND_COLORS.charcoal,
    alignItems: 'center',
    justifyContent: 'center'
  }
});

export default CheckoutPaymentMethod;
