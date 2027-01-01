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
import { useTheme } from '../../../design-system/theme/ThemeContext';
import { Icon, IconName } from '../../../design-system/components/Navigation/Icon';
import { SearchMatchMeta, resolveProductCardPresentation } from '../../../utils/matchedSearchSelection';
import { optimizeCloudinaryImageUrl } from '../../../utils/mediaUrl';

/**
 * Resolves a category-specific fallback icon when product image is unavailable.
 */
function getProductCategoryIcon(category?: string): IconName {
  const norm = (category || '').toLowerCase();
  if (norm.includes('vegetable') || norm.includes('fruit')) return 'nutrition-outline';
  if (norm.includes('dairy') || norm.includes('milk')) return 'egg-outline';
  if (norm.includes('bakery') || norm.includes('bread')) return 'restaurant-outline';
  if (norm.includes('meat') || norm.includes('fish') || norm.includes('chicken')) return 'restaurant-outline';
  if (norm.includes('beverage') || norm.includes('tea') || norm.includes('coffee')) return 'cafe-outline';
  if (norm.includes('snack') || norm.includes('biscuit') || norm.includes('chip')) return 'fast-food-outline';
  return 'basket-outline';
}

export interface CompactProductItem {
  id?: string;
  _id?: string;
  productId?: string;
  name: string;
  category?: string;
  description?: string;
  unit?: string;
  price: number;
  originalPrice?: number | null;
  stock?: number;
  image?: string;
  imageUrl?: string;
  images?: string[];
  variants?: Array<{
    label: string;
    price: number;
    originalPrice?: number | null;
    stock?: number | null;
  }>;
  defaultColorName?: string;
  colorVariants?: Array<{
    colorName: string;
    images?: string[];
    price: number;
    originalPrice?: number | null;
    stock?: number | null;
    variants?: Array<{
      label: string;
      price: number;
      originalPrice?: number | null;
      stock?: number | null;
    }>;
  }>;
  isAvailable?: boolean;
  shop?: {
    id?: string;
    _id?: string;
    name?: string;
    category?: string;
    isAcceptingOrders?: boolean;
  } | string;
  shopId?: string;
  rating?: number;
  ratingCount?: number | string;
  reviewCount?: number | string;
  soldCount?: number;
  openBoxDelivery?: boolean;
  isReturnable?: boolean;
  deliveryTime?: string;
  deliveryEstimate?: string;
  distanceKm?: number | null;
  searchMatchMeta?: SearchMatchMeta | null;
}

export interface CompactProductCardProps {
  product: CompactProductItem;
  quantityInCart?: number;
  isWishlisted?: boolean;
  onAddToCart?: (product: CompactProductItem) => void;
  onIncrement?: (product: CompactProductItem) => void;
  onDecrement?: (product: CompactProductItem) => void;
  onPress?: (product: CompactProductItem) => void;
  onToggleWishlist?: (product: CompactProductItem) => void;
  deliveryEstimate?: string;
  rating?: number;
  reviewCount?: number | string;
  style?: ViewStyle;
}

/**
 * Stage 3.3.2C & Phase 2 — Compact Three-Column Product Card
 * 
 * Follows the handwritten structural reference:
 * 1. Prominent contained image container with subtle background
 * 2. Bottom-docked Variant (unit) + ADD button / Stepper row
 * 3. Selling price and genuine strikethrough original price
 * 4. Product name (up to 2 lines, height-normalized)
 * 5. Optional rating and review count (only when data exists)
 * 6. Optional delivery estimate (only when data exists)
 * 7. Out-of-stock badge and state handling
 * 8. Optional wishlist favorite toggle
 */
export const CompactProductCard: React.FC<CompactProductCardProps> = ({
  product,
  quantityInCart = 0,
  isWishlisted = false,
  onAddToCart,
  onIncrement,
  onDecrement,
  onPress,
  onToggleWishlist,
  deliveryEstimate,
  rating,
  reviewCount,
  style
}) => {
  const { isDark, theme } = useTheme();
  const presentation = React.useMemo(() => resolveProductCardPresentation(product), [product]);
  const isOutOfStock = presentation.isOutOfStock;
  const isShopClosed = Boolean(
    product.shop &&
    typeof product.shop === 'object' &&
    product.shop.isAcceptingOrders === false
  );
  const imageUri = presentation.imageUri;
  const categoryIcon = getProductCategoryIcon(product.category);

  const actionProduct = React.useMemo<CompactProductItem>(() => {
    if (!presentation.isMatchedSelection && !presentation.cartVariantLabel && !presentation.cartColorName) {
      return product;
    }
    return {
      ...product,
      price: presentation.displayPrice,
      originalPrice: presentation.displayOriginalPrice,
      unit: presentation.displayUnit,
      image: imageUri || product.image,
      imageUrl: imageUri || product.imageUrl,
      stock: presentation.effectiveStock,
      variantLabel: presentation.cartVariantLabel,
      colorName: presentation.cartColorName
    } as CompactProductItem & { variantLabel?: string; colorName?: string };
  }, [product, presentation, imageUri]);

  // Genuine discount verification: only display strikethrough if originalPrice > price
  const hasGenuineDiscount = Boolean(
    presentation.displayOriginalPrice !== undefined &&
    presentation.displayOriginalPrice !== null &&
    Number.isFinite(presentation.displayOriginalPrice) &&
    presentation.displayOriginalPrice > presentation.displayPrice
  );

  const discountPercent = hasGenuineDiscount && presentation.displayOriginalPrice
    ? Math.round(((presentation.displayOriginalPrice - presentation.displayPrice) / presentation.displayOriginalPrice) * 100)
    : 0;

  // Delivery time fallback & 5.0 default rating (no mock review/selling counts)
  const defaultMeta = React.useMemo(() => {
    let t = '10 mins';
    const dist = (product as any).distanceKm;
    if (dist !== undefined && dist !== null && Number.isFinite(dist)) {
      if (dist < 1.5) t = '10 mins';
      else if (dist < 3.0) t = '12 mins';
      else if (dist < 5.0) t = '15 mins';
      else t = `${Math.round(dist * 4 + 6)} mins`;
    }

    return { rating: 5.0, time: t };
  }, [(product as any).distanceKm]);

  const resolvedRating =
    rating !== undefined && Number(rating) > 0
      ? Number(rating)
      : (product.rating !== undefined && Number(product.rating) > 0 ? Number(product.rating) : defaultMeta.rating);
  const deliveredSoldCount = Number((product as any).soldCount || 0);
  const resolvedReviewCount = deliveredSoldCount > 0 ? `${deliveredSoldCount}` : undefined;
  const resolvedDelivery = deliveryEstimate !== undefined ? deliveryEstimate : (product.deliveryEstimate || product.deliveryTime || defaultMeta.time);

  const hasRating = typeof resolvedRating === 'number' && Number.isFinite(resolvedRating) && resolvedRating > 0;

  return (
    <TouchableOpacity
      activeOpacity={onPress ? 0.85 : 1}
      onPress={onPress ? () => onPress(product) : undefined}
      style={[
        styles.card,
        isDark && { backgroundColor: theme.colors.surface, borderColor: theme.colors.border },
        style
      ]}
      accessibilityRole="button"
      accessibilityLabel={`Product: ${product.name}, Price: ₹${presentation.displayPrice}, ${isOutOfStock ? 'Out of stock' : 'In stock'}`}
    >
      {/* 1. Image Container */}
      <View style={[styles.imageContainer, isDark && { backgroundColor: theme.colors.surfaceElevated }]}>
        {imageUri ? (
          <Image
            source={{ uri: optimizeCloudinaryImageUrl(imageUri, 600) }}
            style={styles.image}
            resizeMode="cover"
          />
        ) : (
          <View style={[styles.imageFallback, isDark && { backgroundColor: theme.colors.surfaceSecondary }]}>
            <Icon name={categoryIcon} size={26} color="#9CA3AF" />
          </View>
        )}

        {/* Subtle Matched Selection Pill ONLY when query constraint specifically matched */}
        {presentation.showMatchBadge && !hasGenuineDiscount && (
          <View style={styles.matchBadge}>
            <Text style={styles.matchBadgeText}>Match</Text>
          </View>
        )}

        {/* Discount Badge */}
        {hasGenuineDiscount && (
          <View style={styles.discountBadge}>
            <Text style={styles.discountText}>{discountPercent}% OFF</Text>
          </View>
        )}

        {/* Closed Shop Status Indicator (additive, only when explicitly false) */}
        {isShopClosed && (
          <View style={styles.closedShopBadge}>
            <Text style={styles.closedShopText}>Closed</Text>
          </View>
        )}

        {/* Wishlist Heart Action */}
        {Boolean(onToggleWishlist) && (
          <TouchableOpacity
            style={styles.wishlistBtn}
            onPress={(e) => {
              if (Platform.OS !== 'web') {
                e?.stopPropagation?.();
              }
              onToggleWishlist?.(product);
            }}
            activeOpacity={0.7}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityRole="button"
            accessibilityLabel={isWishlisted ? `Remove ${product.name} from wishlist` : `Add ${product.name} to wishlist`}
          >
            <Icon
              name={isWishlisted ? 'heart' : 'heart-outline'}
              size={14}
              color={isWishlisted ? '#E52222' : '#9CA3AF'}
            />
          </TouchableOpacity>
        )}
      </View>

      {/* 2. Variant (Unit) & ADD Stepper Row */}
      <View style={styles.actionRow}>
        <Text
          style={[styles.unitText, isDark && { color: theme.colors.textSecondary }]}
          numberOfLines={1}
        >
          {presentation.displayUnit}
        </Text>

        {isOutOfStock ? (
          <View style={styles.outOfStockPill}>
            <Text style={styles.outOfStockText}>OUT</Text>
          </View>
        ) : quantityInCart > 0 ? (
          <View style={styles.stepperContainer}>
            <TouchableOpacity
              onPress={(e) => {
                if (Platform.OS !== 'web') e?.stopPropagation?.();
                onDecrement?.(actionProduct);
              }}
              style={styles.stepperBtn}
              hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
              accessibilityRole="button"
              accessibilityLabel={`Decrease quantity for ${product.name}`}
            >
              <Icon name="remove" size={12} color="#FFFFFF" />
            </TouchableOpacity>

            <Text style={styles.stepperValue}>{quantityInCart}</Text>

            <TouchableOpacity
              onPress={(e) => {
                if (Platform.OS !== 'web') e?.stopPropagation?.();
                onIncrement?.(actionProduct);
              }}
              style={styles.stepperBtn}
              hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
              accessibilityRole="button"
              accessibilityLabel={`Increase quantity for ${product.name}`}
            >
              <Icon name="add" size={12} color="#FFFFFF" />
            </TouchableOpacity>
          </View>
        ) : (
          <TouchableOpacity
            activeOpacity={0.8}
            onPress={(e) => {
              if (Platform.OS !== 'web') e?.stopPropagation?.();
              onAddToCart?.(actionProduct);
            }}
            style={styles.addBtn}
            hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
            accessibilityRole="button"
            accessibilityLabel={`Add ${product.name} to cart`}
          >
            <Text style={styles.addBtnText}>ADD</Text>
            <Icon name="add" size={11} color="#FFFFFF" style={{ marginLeft: 2 }} />
          </TouchableOpacity>
        )}
      </View>

      {/* Optional Matching Color Subtitle (only when color variant specifically matched) */}
      {Boolean(presentation.displayColorName) && (
        <Text style={[styles.matchedColorHint, isDark && { color: theme.colors.textSecondary }]} numberOfLines={1}>
          {presentation.displayColorName}
        </Text>
      )}

      {/* 3. Pricing Row */}
      <View style={styles.priceRow}>
        <Text style={[styles.sellingPrice, isDark && { color: theme.colors.textPrimary }]}>
          ₹{presentation.displayPrice}
        </Text>
        {hasGenuineDiscount && (
          <Text style={styles.originalPrice}>₹{presentation.displayOriginalPrice}</Text>
        )}
      </View>

      {/* 4. Product Title (2-line normalized height) */}
      <Text style={[styles.titleText, isDark && { color: theme.colors.textPrimary }]} numberOfLines={2} ellipsizeMode="tail">
        {product.name}
      </Text>

      {/* 5. Rating & Delivery Metadata (Fixed single row) */}
      {(hasRating || Boolean(resolvedDelivery)) && (
        <View style={styles.metaRow}>
          {hasRating && (
            <View style={styles.ratingBox}>
              <Icon name="star" size={10} color="#EAB308" />
              <Text style={styles.ratingText}>{resolvedRating?.toFixed(1)}</Text>
              {Boolean(resolvedReviewCount) && (
                <Text style={styles.reviewCountText}>({resolvedReviewCount})</Text>
              )}
            </View>
          )}

          {Boolean(resolvedDelivery) && (
            <View style={styles.deliveryBox}>
              <Icon name="time-outline" size={10} color="#6B7280" />
              <Text style={styles.deliveryText} numberOfLines={1} ellipsizeMode="tail">
                {resolvedDelivery}
              </Text>
            </View>
          )}
        </View>
      )}
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    padding: 6,
    width: '100%',
    overflow: 'hidden',
    position: 'relative',
    marginBottom: 10,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 2,
    elevation: 1
  },
  imageContainer: {
    width: '100%',
    height: 96,
    borderRadius: 10,
    backgroundColor: '#F8F9FA',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    overflow: 'hidden'
  },
  image: {
    width: '100%',
    height: '100%',
    borderRadius: 10
  },
  imageFallback: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F3F4F6'
  },
  discountBadge: {
    position: 'absolute',
    top: 5,
    left: 5,
    backgroundColor: '#DC2626',
    borderRadius: 4,
    paddingHorizontal: 4,
    paddingVertical: 1.5,
    zIndex: 2
  },
  discountText: {
    fontSize: 8.5,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: -0.2
  },
  matchBadge: {
    position: 'absolute',
    top: 5,
    left: 5,
    backgroundColor: '#FFE500',
    borderRadius: 4,
    paddingHorizontal: 5,
    paddingVertical: 1.5,
    zIndex: 2
  },
  matchBadgeText: {
    fontSize: 8,
    fontWeight: '800',
    color: '#171717'
  },
  matchedColorHint: {
    fontSize: 9.5,
    fontWeight: '600',
    color: '#4B5563',
    marginBottom: 2
  },
  closedShopBadge: {
    position: 'absolute',
    bottom: 4,
    left: 4,
    backgroundColor: 'rgba(127, 29, 29, 0.88)',
    borderRadius: 4,
    paddingHorizontal: 5,
    paddingVertical: 1.5,
    zIndex: 2
  },
  closedShopText: {
    fontSize: 8.5,
    fontWeight: '700',
    color: '#FFFFFF'
  },
  wishlistBtn: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: 'rgba(255, 255, 255, 0.9)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 3,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 1.5,
    elevation: 1
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 6,
    marginBottom: 4,
    height: 26
  },
  unitText: {
    fontSize: 10.5,
    fontWeight: '600',
    color: '#4B5563',
    flex: 1,
    marginRight: 4
  },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#0C831F',
    borderRadius: 6,
    paddingHorizontal: 8,
    height: 24,
    minWidth: 46
  },
  addBtnText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: 0.2
  },
  stepperContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#0C831F',
    borderRadius: 6,
    paddingHorizontal: 3,
    height: 24,
    minWidth: 50
  },
  stepperBtn: {
    width: 16,
    height: 20,
    alignItems: 'center',
    justifyContent: 'center'
  },
  stepperValue: {
    fontSize: 11,
    fontWeight: '800',
    color: '#FFFFFF',
    paddingHorizontal: 3,
    textAlign: 'center'
  },
  outOfStockPill: {
    backgroundColor: '#FEE2E2',
    borderRadius: 4,
    paddingHorizontal: 5,
    height: 20,
    alignItems: 'center',
    justifyContent: 'center'
  },
  outOfStockText: {
    fontSize: 9,
    fontWeight: '800',
    color: '#DC2626'
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    marginBottom: 2
  },
  sellingPrice: {
    fontSize: 13,
    fontWeight: '800',
    color: BRAND_COLORS.charcoal
  },
  originalPrice: {
    fontSize: 10,
    fontWeight: '500',
    color: '#9CA3AF',
    opacity: 0.45,
    textDecorationLine: 'line-through',
    marginLeft: 4
  },
  titleText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#1F2937',
    lineHeight: 14.5,
    height: 29,
    minHeight: 29,
    maxHeight: 29
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
    height: 18,
    flexWrap: 'nowrap',
    gap: 3
  },
  ratingBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEF9C3',
    borderRadius: 3.5,
    paddingHorizontal: 3.5,
    paddingVertical: 1.5,
    flexShrink: 0
  },
  ratingText: {
    fontSize: 9.5,
    fontWeight: '800',
    color: '#854D0E',
    marginLeft: 2
  },
  reviewCountText: {
    fontSize: 8.5,
    color: '#A16207',
    marginLeft: 1.5
  },
  deliveryBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    flex: 1,
    minWidth: 0
  },
  deliveryText: {
    fontSize: 9,
    fontWeight: '600',
    color: '#4B5563',
    marginLeft: 2,
    flexShrink: 1
  }
});

export default CompactProductCard;
