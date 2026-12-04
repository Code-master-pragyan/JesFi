import React from 'react';
import {
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ViewStyle
} from 'react-native';
import { BRAND_COLORS } from '../../../design-system/theme/colors';
import { Icon, IconName } from '../../../design-system/components/Navigation/Icon';

export type ProductEmptyStateType = 'no_products' | 'no_category_products' | 'error';

export interface ProductEmptyStateProps {
  type: ProductEmptyStateType;
  categoryName?: string;
  errorMessage?: string;
  onAction?: () => void;
  style?: ViewStyle;
}

interface StateContent {
  icon: IconName;
  iconBg: string;
  iconColor: string;
  title: string;
  subtitle: string;
  actionLabel?: string;
}

/**
 * Stage 3.3.2C — Product Empty State
 * Handles empty shop catalogue, empty category filter, and network failure.
 */
export const ProductEmptyState: React.FC<ProductEmptyStateProps> = ({
  type,
  categoryName,
  errorMessage,
  onAction,
  style
}) => {
  const configs: Record<ProductEmptyStateType, StateContent> = {
    no_products: {
      icon: 'basket-outline',
      iconBg: '#F3F4F6',
      iconColor: '#4B5563',
      title: 'No Products Available',
      subtitle: 'This store has not cataloged any available items yet. Please explore another nearby shop.',
      actionLabel: 'Browse Other Shops'
    },
    no_category_products: {
      icon: 'funnel-outline',
      iconBg: '#FEF3C7',
      iconColor: '#92400E',
      title: 'No Items In This Category',
      subtitle: categoryName
        ? `No products currently available under '${categoryName}'. Try switching categories.`
        : 'No products found under this category filter.',
      actionLabel: 'View All Products'
    },
    error: {
      icon: 'alert-circle-outline',
      iconBg: '#FEE2E2',
      iconColor: '#DC2626',
      title: 'Unable to Load Products',
      subtitle: errorMessage || 'Could not connect to store catalogue services. Please check your connection.',
      actionLabel: 'Retry'
    }
  };

  const current = configs[type] || configs.no_products;

  return (
    <View style={[styles.container, style]}>
      <View style={[styles.iconCircle, { backgroundColor: current.iconBg }]}>
        <Icon name={current.icon} size={24} color={current.iconColor} />
      </View>

      <Text style={styles.title}>{current.title}</Text>
      <Text style={styles.subtitle}>{current.subtitle}</Text>

      {Boolean(current.actionLabel && onAction) && (
        <TouchableOpacity
          activeOpacity={0.8}
          onPress={onAction}
          style={styles.actionButton}
          accessibilityRole="button"
          accessibilityLabel={current.actionLabel}
        >
          <Text style={styles.actionButtonText}>{current.actionLabel}</Text>
          <Icon name="arrow-forward" size={13} color={BRAND_COLORS.charcoal} style={{ marginLeft: 4 }} />
        </TouchableOpacity>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginHorizontal: 16,
    marginVertical: 18,
    backgroundColor: '#F9FAFB',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    paddingVertical: 28,
    paddingHorizontal: 20,
    alignItems: 'center',
    justifyContent: 'center'
  },
  iconCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12
  },
  title: {
    fontSize: 15,
    fontWeight: '800',
    color: BRAND_COLORS.charcoal,
    textAlign: 'center',
    marginBottom: 6
  },
  subtitle: {
    fontSize: 12,
    color: '#6B7280',
    textAlign: 'center',
    lineHeight: 18,
    maxWidth: 280
  },
  actionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: BRAND_COLORS.yellow,
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: 10,
    marginTop: 16
  },
  actionButtonText: {
    fontSize: 12,
    fontWeight: '800',
    color: BRAND_COLORS.charcoal
  }
});

export default ProductEmptyState;
