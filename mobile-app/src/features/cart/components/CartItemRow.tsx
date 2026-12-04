import React, { useState } from 'react';
import {
  Image,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ViewStyle
} from 'react-native';
import { BRAND_COLORS } from '../../../design-system/theme/colors';
import { Icon, IconName } from '../../../design-system/components/Navigation/Icon';
import { CartItem } from '../../../services/cartStorageService';

export interface CartItemRowProps {
  item: CartItem;
  onIncrement: (item: CartItem) => void;
  onDecrement: (item: CartItem) => void;
  onRemove: (item: CartItem) => void;
  style?: ViewStyle;
}

/**
 * Returns an appropriate category icon when product image is unavailable.
 */
function getCategoryIcon(category?: string): IconName {
  const norm = (category || '').toLowerCase();
  if (norm.includes('vegetable') || norm.includes('fruit')) return 'nutrition-outline';
  if (norm.includes('dairy') || norm.includes('milk')) return 'egg-outline';
  if (norm.includes('bakery') || norm.includes('bread')) return 'restaurant-outline';
  if (norm.includes('meat') || norm.includes('fish') || norm.includes('chicken')) return 'restaurant-outline';
  if (norm.includes('beverage') || norm.includes('tea') || norm.includes('coffee')) return 'cafe-outline';
  if (norm.includes('snack') || norm.includes('biscuit')) return 'fast-food-outline';
  return 'basket-outline';
}

/**
 * Stage 3.3.2D — Cart Item Row
 * Displays product image, title, unit size, selling price, quantity stepper,
 * item subtotal, and remove action.
 */
export const CartItemRow: React.FC<CartItemRowProps> = ({
  item,
  onIncrement,
  onDecrement,
  onRemove,
  style
}) => {
  const [imageError, setImageError] = useState(false);
  const imageUri = item.imageUrl || item.image;
  const categoryIcon = getCategoryIcon(item.category);
  const itemSubtotal = item.price * item.quantity;
  const maxStock = typeof item.stock === 'number' ? item.stock : 99;
  const isMaxStockReached = item.quantity >= maxStock;

  const hasDiscount = Boolean(
    item.originalPrice !== undefined &&
    item.originalPrice !== null &&
    Number.isFinite(item.originalPrice) &&
    item.originalPrice > item.price
  );

  return (
    <View style={[styles.container, style]}>
      {/* Product Image Slot */}
      <View style={styles.imageSlot}>
        {imageUri && !imageError ? (
          <Image
            source={{ uri: imageUri }}
            style={styles.image}
            resizeMode="contain"
            onError={() => setImageError(true)}
          />
        ) : (
          <View style={styles.imageFallback}>
            <Icon name={categoryIcon} size={22} color="#6B7280" />
          </View>
        )}
      </View>

      {/* Middle Details Body */}
      <View style={styles.detailsBody}>
        <Text style={styles.productName} numberOfLines={2}>
          {item.name}
        </Text>

        <Text style={styles.unitText} numberOfLines={1}>
          {item.unit || '1 unit'}
          {Boolean(item.shopName) && ` · 🏬 ${item.shopName}`}
        </Text>

        <View style={styles.priceRow}>
          <Text style={styles.unitPrice}>₹{item.price}</Text>
          {hasDiscount && (
            <Text style={styles.originalPrice}>₹{item.originalPrice}</Text>
          )}
          <Text style={styles.subtotalText}>
            Subtotal: <Text style={styles.subtotalValue}>₹{itemSubtotal}</Text>
          </Text>
        </View>

        {isMaxStockReached && (
          <Text style={styles.stockWarningText}>Max stock reached ({maxStock})</Text>
        )}
      </View>

      {/* Right Action Column: Stepper & Trash */}
      <View style={styles.actionColumn}>
        <TouchableOpacity
          onPress={() => onRemove(item)}
          style={styles.trashBtn}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          accessibilityRole="button"
          accessibilityLabel={`Remove ${item.name} from cart`}
        >
          <Icon name="trash-outline" size={17} color="#9CA3AF" />
        </TouchableOpacity>

        {/* Stepper Controls */}
        <View style={styles.stepperContainer}>
          <TouchableOpacity
            onPress={() => onDecrement(item)}
            style={styles.stepperBtn}
            accessibilityRole="button"
            accessibilityLabel="Decrease quantity"
          >
            <Icon name="remove" size={14} color={BRAND_COLORS.charcoal} />
          </TouchableOpacity>

          <View style={styles.quantityDisplay}>
            <Text style={styles.quantityText}>{item.quantity}</Text>
          </View>

          <TouchableOpacity
            onPress={() => onIncrement(item)}
            disabled={isMaxStockReached}
            style={[
              styles.stepperBtn,
              isMaxStockReached && styles.stepperBtnDisabled
            ]}
            accessibilityRole="button"
            accessibilityLabel="Increase quantity"
          >
            <Icon
              name="add"
              size={14}
              color={isMaxStockReached ? '#D1D5DB' : BRAND_COLORS.charcoal}
            />
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#F3F4F6',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
    elevation: 1
  },
  imageSlot: {
    width: 60,
    height: 60,
    borderRadius: 10,
    backgroundColor: '#F9FAFB',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#F3F4F6'
  },
  image: {
    width: '90%',
    height: '90%'
  },
  imageFallback: {
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
    height: '100%'
  },
  detailsBody: {
    flex: 1,
    marginLeft: 12,
    marginRight: 8,
    justifyContent: 'center'
  },
  productName: {
    fontSize: 14,
    fontWeight: '700',
    color: BRAND_COLORS.charcoal,
    lineHeight: 18,
    marginBottom: 2
  },
  unitText: {
    fontSize: 12,
    color: '#6B7280',
    fontWeight: '500',
    marginBottom: 4
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    flexWrap: 'wrap'
  },
  unitPrice: {
    fontSize: 14,
    fontWeight: '800',
    color: BRAND_COLORS.charcoal,
    marginRight: 6
  },
  originalPrice: {
    fontSize: 11,
    color: '#9CA3AF',
    textDecorationLine: 'line-through',
    marginRight: 6
  },
  subtotalText: {
    fontSize: 11,
    color: '#6B7280',
    fontWeight: '500'
  },
  subtotalValue: {
    fontWeight: '700',
    color: BRAND_COLORS.charcoal
  },
  stockWarningText: {
    fontSize: 10,
    color: BRAND_COLORS.red,
    fontWeight: '600',
    marginTop: 3
  },
  actionColumn: {
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    height: 62
  },
  trashBtn: {
    padding: 3
  },
  stepperContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F3F4F6',
    borderRadius: 8,
    padding: 2,
    borderWidth: 1,
    borderColor: '#E5E7EB'
  },
  stepperBtn: {
    width: 24,
    height: 24,
    borderRadius: 6,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 1,
    elevation: 1
  },
  stepperBtnDisabled: {
    backgroundColor: '#F9FAFB'
  },
  quantityDisplay: {
    minWidth: 24,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3
  },
  quantityText: {
    fontSize: 13,
    fontWeight: '800',
    color: BRAND_COLORS.charcoal
  }
});

export default CartItemRow;
