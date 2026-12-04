import React, { useState } from 'react';
import {
  Image,
  StyleSheet,
  Text,
  View,
  ViewStyle
} from 'react-native';
import { BRAND_COLORS } from '../../../design-system/theme/colors';
import { Icon } from '../../../design-system/components/Navigation/Icon';
import { OrderItemSnapshot } from '../../../services/orderService';

export interface OrderItemsListProps {
  items: OrderItemSnapshot[];
  style?: ViewStyle;
}

/**
 * Stage 3.3.4 — Order Items List
 * Displays historical snapshot of ordered items with images, unit prices, quantities, and line subtotals.
 */
export const OrderItemsList: React.FC<OrderItemsListProps> = ({
  items = [],
  style
}) => {
  return (
    <View style={[styles.container, style]}>
      <View style={styles.sectionHeader}>
        <Icon name="basket-outline" size={17} color={BRAND_COLORS.charcoal} style={{ marginRight: 6 }} />
        <Text style={styles.sectionTitle}>Items Ordered ({items.length})</Text>
      </View>

      <View style={styles.listCard}>
        {items.map((item, index) => {
          const itemKey = item.product || `order-item-${index}`;
          const lineSubtotal = item.price * item.quantity;

          return (
            <OrderItemRow
              key={itemKey}
              item={item}
              lineSubtotal={lineSubtotal}
              isLast={index === items.length - 1}
            />
          );
        })}
      </View>
    </View>
  );
};

interface OrderItemRowProps {
  item: OrderItemSnapshot;
  lineSubtotal: number;
  isLast: boolean;
}

const OrderItemRow: React.FC<OrderItemRowProps> = ({ item, lineSubtotal, isLast }) => {
  const [imageError, setImageError] = useState(false);
  const imageUri = item.image;

  return (
    <View style={[styles.itemRow, !isLast && styles.itemRowBorder]}>
      {/* Product Image / Category Fallback */}
      <View style={styles.imageBox}>
        {imageUri && !imageError ? (
          <Image
            source={{ uri: imageUri }}
            style={styles.image}
            resizeMode="contain"
            onError={() => setImageError(true)}
          />
        ) : (
          <View style={styles.fallbackBox}>
            <Icon name="cube-outline" size={18} color="#6B7280" />
          </View>
        )}
      </View>

      {/* Item Details */}
      <View style={styles.detailsGroup}>
        <Text style={styles.itemName} numberOfLines={2}>
          {item.name}
        </Text>
        <Text style={styles.itemPriceMeta}>
          ₹{item.price} × {item.quantity}{item.shopName ? ` · 🏬 ${item.shopName}` : ''}
        </Text>
      </View>

      {/* Row Subtotal */}
      <View style={styles.subtotalGroup}>
        <Text style={styles.subtotalValue}>₹{lineSubtotal}</Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginBottom: 20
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
  listCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 4,
    borderWidth: 1.5,
    borderColor: '#E5E7EB',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 2,
    elevation: 1
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12
  },
  itemRowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6'
  },
  imageBox: {
    width: 44,
    height: 44,
    borderRadius: 8,
    backgroundColor: '#F9FAFB',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#F3F4F6',
    marginRight: 12
  },
  image: {
    width: '90%',
    height: '90%'
  },
  fallbackBox: {
    alignItems: 'center',
    justifyContent: 'center'
  },
  detailsGroup: {
    flex: 1,
    marginRight: 10
  },
  itemName: {
    fontSize: 13,
    fontWeight: '700',
    color: BRAND_COLORS.charcoal,
    lineHeight: 18
  },
  itemPriceMeta: {
    fontSize: 12,
    color: '#6B7280',
    marginTop: 2
  },
  subtotalGroup: {
    alignItems: 'flex-end'
  },
  subtotalValue: {
    fontSize: 14,
    fontWeight: '800',
    color: BRAND_COLORS.charcoal
  }
});

export default OrderItemsList;
