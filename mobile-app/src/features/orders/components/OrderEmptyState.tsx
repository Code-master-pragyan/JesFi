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

export interface OrderEmptyStateProps {
  filter: 'active' | 'past';
  onStartShopping: () => void;
  style?: ViewStyle;
}

/**
 * Stage 3.3.4 — Order Empty State
 * Friendly illustration and contextual messaging for empty active or past order views.
 */
export const OrderEmptyState: React.FC<OrderEmptyStateProps> = ({
  filter,
  onStartShopping,
  style
}) => {
  const isActive = filter === 'active';

  return (
    <View style={[styles.container, style]}>
      <View style={styles.iconCircle}>
        <Icon
          name={isActive ? 'bag-handle-outline' : 'receipt-outline'}
          size={36}
          color={BRAND_COLORS.charcoal}
        />
      </View>

      <Text style={styles.title}>
        {isActive ? 'No Active Orders' : 'No Past Orders Yet'}
      </Text>

      <Text style={styles.subtitle}>
        {isActive
          ? 'You don’t have any orders in progress right now. When you place an order, its live progress will show up here.'
          : 'Your completed and past grocery orders will be saved here for easy reordering and review.'}
      </Text>

      <TouchableOpacity
        activeOpacity={0.82}
        onPress={onStartShopping}
        style={styles.ctaButton}
        accessibilityRole="button"
        accessibilityLabel={isActive ? 'Start Shopping' : 'Browse Groceries'}
      >
        <Text style={styles.ctaText}>
          {isActive ? 'Start Shopping' : 'Browse Groceries'}
        </Text>
        <Icon name="arrow-forward" size={16} color={BRAND_COLORS.charcoal} style={{ marginLeft: 6 }} />
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 48,
    paddingHorizontal: 24
  },
  iconCircle: {
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: '#FFF5B8',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 18,
    borderWidth: 2,
    borderColor: BRAND_COLORS.yellow
  },
  title: {
    fontSize: 18,
    fontWeight: '800',
    color: BRAND_COLORS.charcoal,
    textAlign: 'center',
    marginBottom: 8
  },
  subtitle: {
    fontSize: 13,
    color: '#6B7280',
    textAlign: 'center',
    lineHeight: 19,
    paddingHorizontal: 16,
    marginBottom: 24
  },
  ctaButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: BRAND_COLORS.yellow,
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderRadius: 14,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 3,
    elevation: 2
  },
  ctaText: {
    fontSize: 14,
    fontWeight: '800',
    color: BRAND_COLORS.charcoal
  }
});

export default OrderEmptyState;
