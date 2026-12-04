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

export interface CheckoutCoinsCardProps {
  availableCoins: number;
  redeemableCoins: number;
  earnedCoinsPreview: number;
  isApplied: boolean;
  isLoadingBalance?: boolean;
  disabled?: boolean;
  onToggleApply: () => void;
  style?: ViewStyle;
}

/**
 * JesFi Coins Redemption & Reward Card for Checkout
 * - Displays live available coin balance (1 Coin = ₹1)
 * - Lets customer apply or remove coins with one tap
 * - Shows reward coins to be earned from this order
 */
export const CheckoutCoinsCard: React.FC<CheckoutCoinsCardProps> = ({
  availableCoins = 0,
  redeemableCoins = 0,
  earnedCoinsPreview = 0,
  isApplied = false,
  isLoadingBalance = false,
  disabled = false,
  onToggleApply,
  style
}) => {
  const canApply = availableCoins > 0 && redeemableCoins > 0 && !disabled;

  return (
    <View
      style={[
        styles.card,
        isApplied ? styles.cardApplied : styles.cardIdle,
        style
      ]}
    >
      {/* Top Row: Coin Badge + Balance + Apply CTA */}
      <View style={styles.topRow}>
        <View style={styles.leftGroup}>
          <View style={[styles.coinIconCircle, isApplied && styles.coinIconCircleApplied]}>
            <Icon
              name="wallet-outline"
              size={17}
              color={isApplied ? '#047857' : '#B45309'}
            />
          </View>

          <View style={styles.textCol}>
            <View style={styles.titleRow}>
              <Text style={styles.title}>JesFi Coins</Text>
              <View style={styles.rateBadge}>
                <Text style={styles.rateBadgeText}>1 Coin = ₹1</Text>
              </View>
            </View>

            {isLoadingBalance ? (
              <View style={styles.loadingRow}>
                <ActivityIndicator size="small" color="#B45309" />
                <Text style={styles.subtitle}>Checking balance...</Text>
              </View>
            ) : availableCoins > 0 ? (
              <Text style={styles.subtitle}>
                {isApplied ? (
                  <>
                    Applied <Text style={styles.boldEmerald}>{redeemableCoins} Coins</Text> · Saving{' '}
                    <Text style={styles.boldEmerald}>₹{redeemableCoins}</Text>
                  </>
                ) : (
                  <>
                    Available: <Text style={styles.boldAmber}>{availableCoins} Coins</Text> (Save up to ₹{redeemableCoins})
                  </>
                )}
              </Text>
            ) : (
              <Text style={styles.subtitle}>
                No coins in wallet yet — earn on this order!
              </Text>
            )}
          </View>
        </View>

        {availableCoins > 0 && (
          <TouchableOpacity
            onPress={onToggleApply}
            disabled={!canApply}
            activeOpacity={0.7}
            style={[
              styles.applyBtn,
              !canApply && styles.applyBtnDisabled
            ]}
            accessibilityRole="button"
            accessibilityLabel={isApplied ? 'Remove applied JesFi Coins' : `Apply ${redeemableCoins} JesFi Coins`}
          >
            <Text style={isApplied ? styles.applyBtnTextApplied : styles.applyBtnTextIdle}>
              {isApplied ? 'Remove' : 'Apply'}
            </Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Bottom Reward Preview Strip */}
      {earnedCoinsPreview > 0 && (
        <View style={[styles.rewardStrip, isApplied && styles.rewardStripApplied]}>
          <Icon
            name="checkmark-circle-outline"
            size={13}
            color={isApplied ? '#047857' : '#92400E'}
          />
          <Text style={[styles.rewardText, isApplied && styles.rewardTextApplied]}>
            You&apos;ll earn <Text style={styles.rewardBold}>+{earnedCoinsPreview} JesFi Coins</Text> on this order
          </Text>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    borderRadius: 14,
    padding: 13,
    marginBottom: 16,
    borderWidth: 1.5,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 2,
    elevation: 1
  },
  cardIdle: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A'
  },
  cardApplied: {
    backgroundColor: '#ECFDF5',
    borderColor: '#6EE7B7'
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10
  },
  leftGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    minWidth: 0
  },
  coinIconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#FCD34D',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
    flexShrink: 0
  },
  coinIconCircleApplied: {
    backgroundColor: '#D1FAE5',
    borderColor: '#34D399'
  },
  textCol: {
    flex: 1,
    minWidth: 0
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6
  },
  title: {
    fontSize: 14,
    fontWeight: '900',
    color: BRAND_COLORS.charcoal
  },
  rateBadge: {
    backgroundColor: '#171717',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6
  },
  rateBadgeText: {
    fontSize: 9.5,
    fontWeight: '800',
    color: '#FFE500'
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 3
  },
  subtitle: {
    fontSize: 12,
    color: '#4B5563',
    fontWeight: '600',
    marginTop: 2
  },
  boldAmber: {
    fontWeight: '800',
    color: '#B45309'
  },
  boldEmerald: {
    fontWeight: '800',
    color: '#047857'
  },
  applyBtn: {
    paddingHorizontal: 6,
    paddingVertical: 6,
    backgroundColor: 'transparent',
    borderWidth: 0,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    marginLeft: 4
  },
  applyBtnDisabled: {
    opacity: 0.5
  },
  applyBtnTextIdle: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#B45309'
  },
  applyBtnTextApplied: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#DC2626'
  },
  rewardStrip: {
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: 'rgba(245, 158, 11, 0.22)',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6
  },
  rewardStripApplied: {
    borderTopColor: 'rgba(16, 185, 129, 0.22)'
  },
  rewardText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#92400E'
  },
  rewardTextApplied: {
    color: '#065F46'
  },
  rewardBold: {
    fontWeight: '800'
  }
});

export default CheckoutCoinsCard;
