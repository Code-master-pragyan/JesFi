import React, { useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  ViewStyle
} from 'react-native';
import { BRAND_COLORS } from '../../../design-system/theme/colors';
import { Icon } from '../../../design-system/components/Navigation/Icon';

export interface AppliedCouponInfo {
  code: string;
  discountAmount: number;
}

export interface CheckoutCouponCardProps {
  appliedCoupon: AppliedCouponInfo | null;
  disabled?: boolean;
  onApplyCoupon: (code: string) => Promise<void>;
  style?: ViewStyle;
}

/**
 * Coupon Code Redemption Card for Checkout
 * - Placed directly below the JesFi Coins card
 * - Strictly uppercase alphanumeric (6 characters)
 * - Once applied, locks input & button permanently for this order (cannot be reverted)
 */
export const CheckoutCouponCard: React.FC<CheckoutCouponCardProps> = ({
  appliedCoupon,
  disabled = false,
  onApplyCoupon,
  style
}) => {
  const [codeInput, setCodeInput] = useState<string>(appliedCoupon?.code || '');
  const [isApplying, setIsApplying] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isLocked = Boolean(appliedCoupon);
  const effectiveCode = appliedCoupon ? appliedCoupon.code : codeInput;

  const handleChangeText = (raw: string) => {
    if (isLocked) return;
    const sanitized = String(raw || '')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 6);
    setCodeInput(sanitized);
    if (errorMsg) setErrorMsg(null);
  };

  const handlePressApply = async () => {
    if (isLocked || disabled || isApplying) return;
    if (!/^[A-Z0-9]{6}$/.test(codeInput)) {
      setErrorMsg('Enter a valid 6-character uppercase coupon code.');
      return;
    }
    setErrorMsg(null);
    setIsApplying(true);
    try {
      await onApplyCoupon(codeInput);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Invalid or unavailable coupon code.');
    } finally {
      setIsApplying(false);
    }
  };

  return (
    <View style={[styles.card, isLocked && styles.cardApplied, style]}>
      <View style={styles.headerRow}>
        <View style={styles.leftTitleGroup}>
          <View style={[styles.iconCircle, isLocked && styles.iconCircleApplied]}>
            <Icon
              name="pricetag-outline"
              size={16}
              color={isLocked ? '#047857' : BRAND_COLORS.charcoal}
            />
          </View>
          <View style={styles.titleTextCol}>
            <Text style={styles.title}>Coupon Code</Text>
            <Text style={styles.subtitle}>
              {isLocked
                ? `Applied ${appliedCoupon!.code} · Saving ₹${Math.round(appliedCoupon!.discountAmount)} on total`
                : 'Enter a 6-character code (single use per account)'}
            </Text>
          </View>
        </View>
      </View>

      <View style={styles.inputRow}>
        <TextInput
          value={effectiveCode}
          onChangeText={handleChangeText}
          placeholder="Enter 6-digit code"
          placeholderTextColor="#9CA3AF"
          autoCapitalize="characters"
          autoCorrect={false}
          maxLength={6}
          editable={!isLocked && !disabled && !isApplying}
          style={[
            styles.input,
            effectiveCode.length > 0 && styles.inputFilled,
            isLocked && styles.inputLocked
          ]}
          accessibilityLabel="Coupon code input"
        />

        <TouchableOpacity
          activeOpacity={0.85}
          onPress={handlePressApply}
          disabled={isLocked || disabled || isApplying || codeInput.length !== 6}
          style={[
            styles.applyBtn,
            isLocked
              ? styles.applyBtnLocked
              : codeInput.length === 6 && !disabled
                ? styles.applyBtnReady
                : styles.applyBtnDisabled
          ]}
          accessibilityRole="button"
          accessibilityLabel={isLocked ? 'Coupon Applied' : 'Apply Coupon'}
        >
          {isApplying ? (
            <ActivityIndicator size="small" color={BRAND_COLORS.charcoal} />
          ) : isLocked ? (
            <View style={styles.appliedRow}>
              <Icon name="checkmark-circle" size={15} color="#047857" style={{ marginRight: 4 }} />
              <Text style={styles.appliedBtnText}>Applied</Text>
            </View>
          ) : (
            <Text
              style={[
                styles.applyBtnText,
                codeInput.length !== 6 && styles.applyBtnTextDisabled
              ]}
            >
              Apply
            </Text>
          )}
        </TouchableOpacity>
      </View>

      {Boolean(errorMsg) && !isLocked && (
        <Text style={styles.errorText}>{errorMsg}</Text>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    padding: 14,
    marginHorizontal: 16,
    marginBottom: 14
  },
  cardApplied: {
    backgroundColor: '#F0FDF4',
    borderColor: '#86EFAC'
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12
  },
  leftTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1
  },
  titleTextCol: {
    flex: 1
  },
  iconCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#FFF5B8',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10
  },
  iconCircleApplied: {
    backgroundColor: '#D1FAE5'
  },
  title: {
    fontSize: 14.5,
    fontWeight: '800',
    color: BRAND_COLORS.charcoal
  },
  subtitle: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#6B7280',
    marginTop: 1
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10
  },
  input: {
    flex: 1,
    minWidth: 0,
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    backgroundColor: '#F9FAFB',
    paddingHorizontal: 12,
    fontSize: 13.5,
    fontWeight: '500',
    letterSpacing: 0,
    color: BRAND_COLORS.charcoal
  },
  inputFilled: {
    fontSize: 14.5,
    fontWeight: '800',
    letterSpacing: 1.5
  },
  inputLocked: {
    backgroundColor: '#DCFCE7',
    borderColor: '#86EFAC',
    color: '#047857'
  },
  applyBtn: {
    height: 44,
    minWidth: 88,
    paddingHorizontal: 16,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center'
  },
  applyBtnReady: {
    backgroundColor: BRAND_COLORS.yellow
  },
  applyBtnDisabled: {
    backgroundColor: '#E5E7EB'
  },
  applyBtnLocked: {
    backgroundColor: '#D1FAE5'
  },
  applyBtnText: {
    fontSize: 13.5,
    fontWeight: '800',
    color: BRAND_COLORS.charcoal
  },
  applyBtnTextDisabled: {
    color: '#9CA3AF'
  },
  appliedRow: {
    flexDirection: 'row',
    alignItems: 'center'
  },
  appliedBtnText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#047857'
  },
  errorText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#DC2626',
    marginTop: 8
  }
});

export default CheckoutCouponCard;
