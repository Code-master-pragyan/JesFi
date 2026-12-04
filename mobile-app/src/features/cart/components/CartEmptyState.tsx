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

export interface CartEmptyStateProps {
  title?: string;
  subtitle?: string;
  actionText?: string;
  onExplore: () => void;
  style?: ViewStyle;
}

/**
 * Stage 3.3.2D — Cart Empty State
 * Displays inviting branded empty state when no products are currently in the cart.
 */
export const CartEmptyState: React.FC<CartEmptyStateProps> = ({
  title = 'Your cart is waiting',
  subtitle = 'Discover nearby shops and add your everyday essentials.',
  actionText = 'Explore Nearby Shops',
  onExplore,
  style
}) => {
  return (
    <View style={[styles.container, style]}>
      {/* Icon Graphic */}
      <View style={styles.iconCircle}>
        <Icon name="cart-outline" size={38} color="#92400E" />
      </View>

      {/* Title & Subtitle */}
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.subtitle}>{subtitle}</Text>

      {/* Call to Action Button */}
      <TouchableOpacity
        activeOpacity={0.82}
        onPress={onExplore}
        style={styles.actionBtn}
        accessibilityRole="button"
        accessibilityLabel={actionText}
      >
        <Text style={styles.actionBtnText}>{actionText}</Text>
        <Icon name="arrow-forward" size={14} color={BRAND_COLORS.charcoal} style={{ marginLeft: 6 }} />
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
    paddingVertical: 48,
    backgroundColor: '#FFFFFF'
  },
  iconCircle: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: '#FFFBEA', // Soft brand yellow tint
    borderWidth: 1.5,
    borderColor: '#FEF3C7',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20
  },
  title: {
    fontSize: 20,
    fontWeight: '900',
    color: BRAND_COLORS.charcoal,
    textAlign: 'center',
    marginBottom: 8,
    letterSpacing: -0.3
  },
  subtitle: {
    fontSize: 13,
    color: '#6B7280',
    textAlign: 'center',
    lineHeight: 19,
    maxWidth: 260,
    marginBottom: 24
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: BRAND_COLORS.yellow,
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderWidth: 1,
    borderColor: '#FDE047',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 3,
    elevation: 2
  },
  actionBtnText: {
    fontSize: 14,
    fontWeight: '800',
    color: BRAND_COLORS.charcoal
  }
});

export default CartEmptyState;
