import React from 'react';
import {
  Image,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ViewStyle
} from 'react-native';
import { BRAND_COLORS } from '../../../design-system/theme/colors';
import { Icon, IconName } from '../../../design-system/components/Navigation/Icon';
import { optimizeCloudinaryImageUrl } from '../../../utils/mediaUrl';
import { ShopProductItem } from '../../../services/productDiscoveryService';

export interface ShopProductCardProps {
  product: ShopProductItem;
  quantityInCart?: number;
  isWishlisted?: boolean;
  onAddToCart?: (product: ShopProductItem) => void;
  onIncrement?: (product: ShopProductItem) => void;
  onDecrement?: (product: ShopProductItem) => void;
  onPress?: (product: ShopProductItem) => void;
  onToggleWishlist?: (product: ShopProductItem) => void;
  style?: ViewStyle;
}

/**
 * Resolves a category-specific icon when product image is unavailable.
 */
function getProductCategoryIcon(category?: string): IconName {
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
 * Stage 3.3.2C — Shop-Scoped Product Card
 * 
 * Features:
 * - Contained & centered product image (resizeMode="contain") on neutral background
 * - Polished category icon fallback
 * - Genuine original price strikethrough strictly when originalPrice > price
 * - Out-of-stock badge & disabled add state
 * - Interactive stepper (- [qty] +) when product is in cart
 */
export const ShopProductCard: React.FC<ShopProductCardProps> = ({
  product,
  quantityInCart = 0,
  isWishlisted = false,
  onAddToCart,
  onIncrement,
  onDecrement,
  onPress,
  onToggleWishlist,
  style
}) => {
  const isOutOfStock = !product.isAvailable || product.stock <= 0;
  const imageUri = product.imageUrl || product.image;
  const categoryIcon = getProductCategoryIcon(product.category);

  // Genuine discount verification: only display strikethrough if originalPrice > price
  const hasGenuineDiscount = Boolean(
    product.originalPrice !== undefined &&
    product.originalPrice !== null &&
    Number.isFinite(product.originalPrice) &&
    product.originalPrice > product.price
  );

  const discountPercent = hasGenuineDiscount && product.originalPrice
    ? Math.round(((product.originalPrice - product.price) / product.originalPrice) * 100)
    : 0;

  return (
    <TouchableOpacity
      activeOpacity={onPress ? 0.8 : 1}
      onPress={onPress ? () => onPress(product) : undefined}
      style={[styles.card, style]}
      accessibilityRole="button"
      accessibilityLabel={`Product: ${product.name}, Price: ₹${product.price}, ${isOutOfStock ? 'Out of stock' : 'In stock'}`}
    >
      {/* Product Image Slot */}
      <View style={styles.imageContainer}>
        {imageUri ? (
          <Image
            source={{ uri: optimizeCloudinaryImageUrl(imageUri, 640) }}
            style={styles.image}
            resizeMode="contain"
          />
        ) : (
          <View style={styles.imageFallback}>
            <View style={styles.iconCircle}>
              <Icon name={categoryIcon} size={28} color="#6B7280" />
            </View>
          </View>
        )}

        {/* Discount & Stock Badges */}
        <View style={styles.badgeOverlay}>
          {hasGenuineDiscount && (
            <View style={styles.discountBadge}>
              <Text style={styles.discountText}>{discountPercent}% OFF</Text>
            </View>
          )}
          {isOutOfStock && (
            <View style={styles.outOfStockBadge}>
              <Text style={styles.outOfStockText}>OUT OF STOCK</Text>
            </View>
          )}
        </View>

        {/* Wishlist Favourite Toggle Button */}
        {onToggleWishlist && (
          <TouchableOpacity
            style={styles.wishlistBtn}
            onPress={(e) => {
              if (Platform.OS !== 'web') {
                e?.stopPropagation?.();
              }
              onToggleWishlist(product);
            }}
            activeOpacity={0.7}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityRole="button"
            accessibilityLabel={isWishlisted ? `Remove ${product.name} from wishlist` : `Add ${product.name} to wishlist`}
          >
            <Icon
              name={isWishlisted ? 'heart' : 'heart-outline'}
              size={16}
              color={isWishlisted ? '#E52222' : '#6B7280'}
            />
          </TouchableOpacity>
        )}
      </View>

      {/* Product Content Details */}
      <View style={styles.contentBody}>
        {Boolean(product.category) && (
          <Text style={styles.categoryText} numberOfLines={1}>
            {product.category.toUpperCase()}
          </Text>
        )}

        <Text style={styles.titleText} numberOfLines={2}>
          {product.name}
        </Text>

        <Text style={styles.unitText} numberOfLines={1}>
          {product.unit || '1 unit'}
        </Text>

        {/* Price and Cart Action Footer */}
        <View style={styles.footerRow}>
          <View style={styles.priceContainer}>
            <Text style={styles.sellingPrice}>₹{product.price}</Text>
            {hasGenuineDiscount && (
              <Text style={styles.originalPrice}>₹{product.originalPrice}</Text>
            )}
          </View>

          {/* Cart Stepper or ADD Button */}
          {isOutOfStock ? (
            <View style={styles.unavailablePill}>
              <Text style={styles.unavailableText}>Unavailable</Text>
            </View>
          ) : quantityInCart > 0 ? (
            <View style={styles.stepperContainer}>
              <TouchableOpacity
                onPress={() => onDecrement?.(product)}
                style={styles.stepperBtn}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessibilityRole="button"
                accessibilityLabel={`Decrease quantity for ${product.name}`}
              >
                <Icon name="remove" size={14} color={BRAND_COLORS.charcoal} />
              </TouchableOpacity>

              <Text style={styles.stepperValue}>{quantityInCart}</Text>

              <TouchableOpacity
                onPress={() => onIncrement?.(product)}
                style={styles.stepperBtn}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessibilityRole="button"
                accessibilityLabel={`Increase quantity for ${product.name}`}
              >
                <Icon name="add" size={14} color={BRAND_COLORS.charcoal} />
              </TouchableOpacity>
            </View>
          ) : (
            <TouchableOpacity
              activeOpacity={0.8}
              onPress={() => onAddToCart?.(product)}
              style={styles.addBtn}
              accessibilityRole="button"
              accessibilityLabel={`Add ${product.name} to cart`}
            >
              <Text style={styles.addBtnText}>ADD</Text>
              <Icon name="add" size={12} color={BRAND_COLORS.charcoal} style={{ marginLeft: 2 }} />
            </TouchableOpacity>
          )}
        </View>
      </View>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    width: '100%',
    marginBottom: 12,
    overflow: 'hidden',
    ...Platform.select({
      ios: {
        shadowColor: '#000000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.05,
        shadowRadius: 4
      },
      android: {
        elevation: 2
      }
    })
  },
  imageContainer: {
    width: '100%',
    height: 124,
    backgroundColor: '#F9FAFB', // Clean light neutral background
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    padding: 8
  },
  image: {
    width: '100%',
    height: '100%'
  },
  imageFallback: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center'
  },
  iconCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    alignItems: 'center',
    justifyContent: 'center'
  },
  badgeOverlay: {
    position: 'absolute',
    top: 6,
    left: 6,
    flexDirection: 'row',
    gap: 4
  },
  discountBadge: {
    backgroundColor: BRAND_COLORS.red,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6
  },
  discountText: {
    color: '#FFFFFF',
    fontSize: 9,
    fontWeight: '800'
  },
  outOfStockBadge: {
    backgroundColor: '#374151',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6
  },
  outOfStockText: {
    color: '#FFFFFF',
    fontSize: 9,
    fontWeight: '800'
  },
  wishlistBtn: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 5,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
  },
  contentBody: {
    padding: 10
  },
  categoryText: {
    fontSize: 9,
    fontWeight: '800',
    color: '#9CA3AF',
    letterSpacing: 0.5,
    marginBottom: 2
  },
  titleText: {
    fontSize: 13,
    fontWeight: '700',
    color: BRAND_COLORS.charcoal,
    lineHeight: 17,
    marginBottom: 2,
    minHeight: 34
  },
  unitText: {
    fontSize: 11,
    color: '#6B7280',
    marginBottom: 8
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 2
  },
  priceContainer: {
    flex: 1,
    marginRight: 6
  },
  sellingPrice: {
    fontSize: 15,
    fontWeight: '800',
    color: BRAND_COLORS.charcoal
  },
  originalPrice: {
    fontSize: 11,
    color: '#9CA3AF',
    opacity: 0.45,
    textDecorationLine: 'line-through'
  },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: BRAND_COLORS.yellow,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#FDE047'
  },
  addBtnText: {
    fontSize: 12,
    fontWeight: '800',
    color: BRAND_COLORS.charcoal
  },
  stepperContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: BRAND_COLORS.yellow,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#FDE047',
    paddingHorizontal: 4,
    paddingVertical: 3
  },
  stepperBtn: {
    paddingHorizontal: 6,
    paddingVertical: 2
  },
  stepperValue: {
    fontSize: 12,
    fontWeight: '800',
    color: BRAND_COLORS.charcoal,
    paddingHorizontal: 6
  },
  unavailablePill: {
    backgroundColor: '#F3F4F6',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6
  },
  unavailableText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#9CA3AF'
  }
});

export default ShopProductCard;
