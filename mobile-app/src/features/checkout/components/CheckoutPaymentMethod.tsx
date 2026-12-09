import React from 'react';
import {
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ViewStyle
} from 'react-native';
import { BRAND_COLORS } from '../../../design-system/theme/colors';
import { Icon } from '../../../design-system/components/Navigation/Icon';

export type PaymentMethodType = 'UPI' | 'COD';

export interface CheckoutPaymentMethodProps {
  selectedMethod: PaymentMethodType;
  onSelectMethod: (method: PaymentMethodType) => void;
  disabled?: boolean;
  style?: ViewStyle;
}

/**
 * Checkout Payment Method Selector
 * Allows choosing between instant UPI (via Razorpay) and Cash on Delivery (Cash or UPI QR).
 */
export const CheckoutPaymentMethod: React.FC<CheckoutPaymentMethodProps> = ({
  selectedMethod,
  onSelectMethod,
  disabled = false,
  style
}) => {
  const isUpiSelected = selectedMethod === 'UPI';
  const isCodSelected = selectedMethod === 'COD';

  return (
    <View style={[styles.container, style]}>
      <View style={styles.sectionHeader}>
        <Icon name="wallet-outline" size={18} color={BRAND_COLORS.charcoal} style={{ marginRight: 6 }} />
        <Text style={styles.sectionTitle}>Payment Method</Text>
      </View>

      {/* Option 1: UPI */}
      <TouchableOpacity
        activeOpacity={0.85}
        disabled={disabled}
        onPress={() => onSelectMethod('UPI')}
        style={[
          styles.paymentCard,
          styles.cardSpacing,
          isUpiSelected ? styles.paymentCardSelected : styles.paymentCardUnselected
        ]}
      >
        <View style={styles.leftGroup}>
          <View style={[styles.iconBox, !isUpiSelected && styles.iconBoxUnselected]}>
            <Icon name="phone-portrait-outline" size={20} color={BRAND_COLORS.charcoal} />
          </View>

          <View style={styles.textGroup}>
            <View style={styles.titleRow}>
              <Text style={styles.paymentTitle}>UPI (GPay, PhonePe, Paytm, BHIM)</Text>
            </View>
            <Text style={styles.paymentSubtitle}>
              Instant online payment via any UPI app
            </Text>
          </View>
        </View>

        <View style={[styles.checkCircle, !isUpiSelected && styles.uncheckCircle]}>
          {isUpiSelected && <Icon name="checkmark" size={14} color="#FFFFFF" />}
        </View>
      </TouchableOpacity>

      {/* Option 2: Cash on Delivery (COD) */}
      <TouchableOpacity
        activeOpacity={0.85}
        disabled={disabled}
        onPress={() => onSelectMethod('COD')}
        style={[
          styles.paymentCard,
          isCodSelected ? styles.paymentCardSelected : styles.paymentCardUnselected
        ]}
      >
        <View style={styles.leftGroup}>
          <View style={[styles.iconBox, !isCodSelected && styles.iconBoxUnselected]}>
            <Icon name="cash" size={20} color={BRAND_COLORS.charcoal} />
          </View>

          <View style={styles.textGroup}>
            <View style={styles.titleRow}>
              <Text style={styles.paymentTitle}>Cash on Delivery (COD)</Text>
              <View style={styles.activePill}>
                <Text style={styles.activePillText}>CASH / QR</Text>
              </View>
            </View>
            <Text style={styles.paymentSubtitle}>
              Pay via Cash or UPI QR when your order arrives
            </Text>
          </View>
        </View>

        <View style={[styles.checkCircle, !isCodSelected && styles.uncheckCircle]}>
          {isCodSelected && <Icon name="checkmark" size={14} color="#FFFFFF" />}
        </View>
      </TouchableOpacity>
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
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 2,
    elevation: 1
  },
  cardSpacing: {
    marginBottom: 10
  },
  paymentCardSelected: {
    borderColor: BRAND_COLORS.charcoal
  },
  paymentCardUnselected: {
    borderColor: '#E5E7EB'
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
  iconBoxUnselected: {
    backgroundColor: '#F3F4F6'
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
  },
  uncheckCircle: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: '#D1D5DB'
  }
});

export default CheckoutPaymentMethod;
