import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Dimensions,
  Image,
  Platform,
  SafeAreaView,
  ScrollView,
  Share,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BRAND_COLORS } from '../../design-system/theme/colors';
import { Icon, IconName } from '../../design-system/components/Navigation/Icon';
import { CompactProductCard, CompactProductItem } from '../home/components/CompactProductCard';
import { productDiscoveryService, ShopProductItem } from '../../services/productDiscoveryService';
import { FloatingCartBar } from '../cart/components/FloatingCartBar';

export interface ProductDetailScreenProps {
  product: CompactProductItem;
  townId?: string;
  coords?: { lat: number; lng: number } | null;
  cartQuantities?: Record<string, number>;
  cartCount?: number;
  cartSubtotal?: number;
  cartShop?: any;
  wishlistIds?: string[];
  onAddToCart?: (product: any) => void;
  onIncrement?: (product: any) => void;
  onDecrement?: (product: any) => void;
  onToggleWishlist?: (product: any) => void;
  onBack: () => void;
  onViewCart: () => void;
  onSelectShop?: (shop: any) => void;
  onPressSimilarProduct?: (product: any) => void;
}

/**
 * Resolves a category fallback icon if product image is unavailable.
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

export const ProductDetailScreen: React.FC<ProductDetailScreenProps> = ({
  product: initialProduct,
  townId,
  coords,
  cartQuantities = {},
  cartCount = 0,
  cartSubtotal = 0,
  cartShop,
  wishlistIds = [],
  onAddToCart,
  onIncrement,
  onDecrement,
  onToggleWishlist,
  onBack,
  onViewCart,
  onSelectShop,
  onPressSimilarProduct
}) => {
  const insets = useSafeAreaInsets();
  const topInset = Math.max(
    insets.top,
    Platform.OS === 'android' ? (StatusBar.currentHeight || 28) : 0
  );
  const screenWidth = Dimensions.get('window').width;
  const columnWidth = Math.floor((screenWidth - 24 - 16) / 3);
  const scrollRef = useRef<ScrollView>(null);

  // Active product details (starts with initial product, enriched via background fetch)
  const [product, setProduct] = useState<CompactProductItem>(initialProduct);
  const [similarProducts, setSimilarProducts] = useState<ShopProductItem[]>([]);
  const [isLoadingSimilar, setIsLoadingSimilar] = useState(false);

  const productId = String(product.id || product._id || '');
  const quantityInCart = cartQuantities[productId] || 0;
  const isWishlisted = wishlistIds.includes(productId);
  const isOutOfStock = product.isAvailable === false || (product.stock !== undefined && product.stock <= 0);

  // When initial product prop changes (e.g., user selects similar product)
  useEffect(() => {
    setProduct(initialProduct);
    scrollRef.current?.scrollTo({ y: 0, animated: true });
  }, [initialProduct]);

  // Background fetch for detailed fresh product data
  useEffect(() => {
    let isMounted = true;
    if (productId && productId.length === 24) {
      productDiscoveryService.getProductById(productId, coords)
        .then(fresh => {
          if (isMounted && fresh) {
            setProduct(prev => ({
              ...prev,
              ...fresh
            }));
          }
        })
        .catch(() => {});
    }
    return () => { isMounted = false; };
  }, [productId, coords]);

  // Fetch similar products in the same category or nearby shops (Flipkart/Amazon style)
  useEffect(() => {
    let isMounted = true;
    setIsLoadingSimilar(true);

    productDiscoveryService.getShopProducts({
      category: product.category && product.category !== 'All' ? product.category : undefined,
      townId,
      sort: 'distance_asc',
      page: 1,
      limit: 12,
      lat: coords?.lat,
      lng: coords?.lng
    })
      .then(res => {
        if (!isMounted) return;
        const filtered = (res.products || []).filter(
          p => String(p.id || p._id) !== productId
        );
        setSimilarProducts(filtered);
      })
      .catch(() => {
        if (isMounted) setSimilarProducts([]);
      })
      .finally(() => {
        if (isMounted) setIsLoadingSimilar(false);
      });

    return () => { isMounted = false; };
  }, [productId, product.category, townId, coords]);

  // Genuine discount calculation
  const hasGenuineDiscount = Boolean(
    product.originalPrice !== undefined &&
    product.originalPrice !== null &&
    Number.isFinite(product.originalPrice) &&
    product.originalPrice > product.price
  );

  const discountPercent = hasGenuineDiscount && product.originalPrice
    ? Math.round(((product.originalPrice - product.price) / product.originalPrice) * 100)
    : 0;

  const savingsAmount = hasGenuineDiscount && product.originalPrice
    ? product.originalPrice - product.price
    : 0;

  // Realistic rating & delivery time resolution
  const resolvedRating = product.rating !== undefined ? product.rating : 4.4;
  const resolvedReviewCount = product.reviewCount || product.ratingCount || '1.2k';
  const resolvedDelivery = product.deliveryEstimate || product.deliveryTime || (
    typeof product.distanceKm === 'number'
      ? (product.distanceKm < 1.5 ? '10 mins' : product.distanceKm < 3.0 ? '12 mins' : product.distanceKm < 5.0 ? '15 mins' : `${Math.round(product.distanceKm * 4 + 6)} mins`)
      : '10-15 mins'
  );

  // Shop info resolution
  const shopObj = typeof product.shop === 'object' && product.shop !== null ? product.shop : null;
  const shopName = shopObj?.name || 'Local Verified Partner Store';
  const shopDistance = typeof product.distanceKm === 'number'
    ? `${product.distanceKm.toFixed(1)} km away`
    : 'Nearby';

  const imageUri = product.imageUrl || product.image;
  const categoryIcon = getProductCategoryIcon(product.category);

  const handleShare = async () => {
    try {
      await Share.share({
        message: `Check out ${product.name} on JesFi! Get it delivered in ${resolvedDelivery} for just ₹${product.price}.`
      });
    } catch {}
  };

  return (
    <View style={styles.rootContainer}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />

      {/* 1. Header Navigation Bar (Positioned below the camera hole & status bar) */}
      <View style={[styles.headerBar, { paddingTop: topInset + 8 }]}>
        <TouchableOpacity
          onPress={onBack}
          style={styles.headerBtn}
          accessibilityRole="button"
          accessibilityLabel="Go back"
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
        >
          <Icon name="arrow-back" size={22} color="#111827" />
        </TouchableOpacity>

        <View style={styles.headerTitleContainer}>
          <Text style={styles.headerTitle} numberOfLines={1}>
            {product.category ? product.category.toUpperCase() : 'PRODUCT DETAILS'}
          </Text>
        </View>

        <View style={styles.headerActions}>
          <TouchableOpacity
            onPress={handleShare}
            style={styles.headerBtn}
            accessibilityRole="button"
            accessibilityLabel="Share product"
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Icon name="share-social-outline" size={20} color="#374151" />
          </TouchableOpacity>

          {Boolean(onToggleWishlist) && (
            <TouchableOpacity
              onPress={() => onToggleWishlist?.(product)}
              style={styles.headerBtn}
              accessibilityRole="button"
              accessibilityLabel={isWishlisted ? 'Remove from wishlist' : 'Add to wishlist'}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Icon
                name={isWishlisted ? 'heart' : 'heart-outline'}
                size={22}
                color={isWishlisted ? '#E52222' : '#374151'}
              />
            </TouchableOpacity>
          )}

          <TouchableOpacity
            onPress={onViewCart}
            style={styles.headerCartBtn}
            accessibilityRole="button"
            accessibilityLabel={`Cart with ${cartCount} items`}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Icon name="cart-outline" size={22} color="#111827" />
            {cartCount > 0 && (
              <View style={styles.headerCartBadge}>
                <Text style={styles.headerCartBadgeText}>{cartCount > 99 ? '99+' : cartCount}</Text>
              </View>
            )}
          </TouchableOpacity>
        </View>
      </View>

      {/* 2. Scrollable Body Content */}
      <ScrollView
        ref={scrollRef}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: cartCount > 0 ? 140 : 100 }
        ]}
      >
        {/* Hero Image Section */}
        <View style={styles.heroImageWrapper}>
          <View style={styles.heroImageContainer}>
            {imageUri ? (
              <Image
                source={{ uri: imageUri }}
                style={styles.heroImage}
                resizeMode="cover"
              />
            ) : (
              <View style={styles.heroFallback}>
                <Icon name={categoryIcon} size={64} color="#9CA3AF" />
              </View>
            )}

            {/* Discount Badge */}
            {hasGenuineDiscount && (
              <View style={styles.heroDiscountBadge}>
                <Text style={styles.heroDiscountText}>{discountPercent}% OFF</Text>
              </View>
            )}

            {/* Out of Stock Ribbon */}
            {isOutOfStock && (
              <View style={styles.outOfStockOverlay}>
                <Text style={styles.outOfStockBannerText}>CURRENTLY OUT OF STOCK</Text>
              </View>
            )}
          </View>
        </View>

        {/* Core Product Information Card */}
        <View style={styles.infoCard}>
          {/* Category & Unit Tags */}
          <View style={styles.tagRow}>
            {Boolean(product.category) && (
              <View style={styles.categoryTag}>
                <Text style={styles.categoryTagText}>{product.category}</Text>
              </View>
            )}
            <View style={styles.unitTag}>
              <Text style={styles.unitTagText}>{product.unit || '1 unit'}</Text>
            </View>
          </View>

          {/* Product Title */}
          <Text style={styles.productTitle}>{product.name}</Text>

          {/* Rating & Review Bar */}
          <View style={styles.ratingBar}>
            <View style={styles.ratingPill}>
              <Icon name="star" size={13} color="#FFFFFF" />
              <Text style={styles.ratingScore}>{resolvedRating.toFixed(1)}</Text>
            </View>
            <Text style={styles.reviewCountLabel}>
              {resolvedReviewCount} customer ratings • Verified Quality
            </Text>
          </View>

          {/* Price Display */}
          <View style={styles.priceContainer}>
            <View style={styles.priceRow}>
              <Text style={styles.priceCurrency}>₹</Text>
              <Text style={styles.sellingPriceVal}>{product.price}</Text>

              {hasGenuineDiscount && (
                <Text style={styles.originalPriceVal}>₹{product.originalPrice}</Text>
              )}

              {hasGenuineDiscount && (
                <View style={styles.savingsPill}>
                  <Text style={styles.savingsPillText}>Save ₹{savingsAmount} ({discountPercent}% OFF)</Text>
                </View>
              )}
            </View>
            <Text style={styles.taxNotice}>Inclusive of all taxes</Text>
          </View>

          {/* Delivery & Store Fulfillment Details */}
          <View style={styles.fulfillmentBox}>
            <View style={styles.fulfillmentRow}>
              <View style={styles.fulfillmentIconCircle}>
                <Icon name="flash" size={16} color="#0C831F" />
              </View>
              <View style={styles.fulfillmentTextCol}>
                <Text style={styles.fulfillmentHeading}>Express Delivery in {resolvedDelivery}</Text>
                <Text style={styles.fulfillmentSubtext}>Directly delivered from your nearest store</Text>
              </View>
            </View>

            <View style={styles.divider} />

            <TouchableOpacity
              activeOpacity={shopObj ? 0.75 : 1}
              onPress={() => {
                if (shopObj && onSelectShop) {
                  onSelectShop(shopObj);
                }
              }}
              style={styles.shopRow}
            >
              <View style={styles.shopInfoCol}>
                <Text style={styles.shopLabel}>SOLD BY</Text>
                <Text style={styles.shopNameText}>{shopName}</Text>
                <View style={styles.shopDistanceBadge}>
                  <Icon name="location-outline" size={11} color="#4B5563" />
                  <Text style={styles.shopDistanceText}>{shopDistance}</Text>
                </View>
              </View>
              {Boolean(shopObj && onSelectShop) && (
                <View style={styles.visitStorePill}>
                  <Text style={styles.visitStoreText}>Visit Store</Text>
                  <Icon name="chevron-forward" size={12} color="#0C831F" />
                </View>
              )}
            </TouchableOpacity>
          </View>

          {/* Trust Assurances (Amazon / Flipkart Style) */}
          <View style={styles.trustGrid}>
            <View style={styles.trustItem}>
              <Icon name="shield-checkmark-outline" size={20} color="#0C831F" />
              <Text style={styles.trustTitle}>100% Genuine</Text>
              <Text style={styles.trustSubtitle}>Directly sourced</Text>
            </View>
            <View style={styles.trustItem}>
              <Icon name="time-outline" size={20} color="#0C831F" />
              <Text style={styles.trustTitle}>Fast Delivery</Text>
              <Text style={styles.trustSubtitle}>Express doorstep</Text>
            </View>
            <View style={styles.trustItem}>
              <Icon name="refresh-outline" size={20} color="#0C831F" />
              <Text style={styles.trustTitle}>Easy Return</Text>
              <Text style={styles.trustSubtitle}>Instant refund</Text>
            </View>
          </View>
        </View>

        {/* Product Details & Specifications */}
        <View style={styles.detailsCard}>
          <Text style={styles.sectionHeading}>Product Details</Text>

          {Boolean(product.description) && (
            <Text style={styles.descriptionText}>{product.description}</Text>
          )}

          <View style={styles.specificationsTable}>
            <View style={styles.specRow}>
              <Text style={styles.specLabel}>Category</Text>
              <Text style={styles.specValue}>{product.category || 'General Grocery'}</Text>
            </View>
            <View style={styles.specRow}>
              <Text style={styles.specLabel}>Package Size</Text>
              <Text style={styles.specValue}>{product.unit || '1 unit'}</Text>
            </View>
            <View style={styles.specRow}>
              <Text style={styles.specLabel}>Availability</Text>
              <Text style={[styles.specValue, { color: isOutOfStock ? '#DC2626' : '#0C831F', fontWeight: '700' }]}>
                {isOutOfStock ? 'Out of Stock' : 'In Stock (Fresh Batch)'}
              </Text>
            </View>
            <View style={[styles.specRow, { borderBottomWidth: 0 }]}>
              <Text style={styles.specLabel}>Fulfillment</Text>
              <Text style={styles.specValue}>{shopName}</Text>
            </View>
          </View>
        </View>

        {/* "Similar Products" Section (Flipkart & Amazon Style) */}
        <View style={styles.similarSection}>
          <View style={styles.similarHeader}>
            <View>
              <Text style={styles.similarTitle}>Similar Products</Text>
              <Text style={styles.similarSubtitle}>
                {product.category ? `Customers also bought in ${product.category}` : 'Recommended products near you'}
              </Text>
            </View>
          </View>

          {isLoadingSimilar ? (
            <View style={styles.similarLoading}>
              <ActivityIndicator size="small" color="#0C831F" />
              <Text style={styles.similarLoadingText}>Finding similar items near you...</Text>
            </View>
          ) : similarProducts.length > 0 ? (
            <View style={styles.similarGrid}>
              {similarProducts.map((simProd, idx) => {
                const sId = String(simProd.id || simProd._id || `sim-${idx}`);
                const sQty = cartQuantities[sId] || 0;
                const sWishlisted = wishlistIds.includes(sId);

                return (
                  <View
                    key={`similar-card-${sId}`}
                    style={[styles.similarCell, { width: columnWidth }]}
                  >
                    <CompactProductCard
                      product={simProd}
                      quantityInCart={sQty}
                      isWishlisted={sWishlisted}
                      onAddToCart={onAddToCart}
                      onIncrement={onIncrement}
                      onDecrement={onDecrement}
                      onPress={(clicked) => {
                        if (onPressSimilarProduct) {
                          onPressSimilarProduct(clicked);
                        } else {
                          setProduct(clicked);
                          scrollRef.current?.scrollTo({ y: 0, animated: true });
                        }
                      }}
                      onToggleWishlist={onToggleWishlist}
                      deliveryEstimate={
                        simProd.deliveryEstimate ||
                        simProd.deliveryTime ||
                        (typeof simProd.distanceKm === 'number'
                          ? (simProd.distanceKm < 1.5 ? '10 mins' : simProd.distanceKm < 3.0 ? '12 mins' : '15 mins')
                          : '10 mins')
                      }
                      rating={simProd.rating}
                      reviewCount={simProd.reviewCount || simProd.ratingCount}
                    />
                  </View>
                );
              })}
            </View>
          ) : (
            <View style={styles.similarEmpty}>
              <Icon name="bag-check-outline" size={32} color="#9CA3AF" />
              <Text style={styles.similarEmptyText}>More products from nearby stores coming soon</Text>
            </View>
          )}
        </View>
      </ScrollView>

      {/* 3. Sticky Bottom Add to Cart Bar */}
      <View style={[styles.bottomBar, { paddingBottom: Math.max(insets.bottom, 12) }]}>
        <View style={styles.bottomPriceCol}>
          <Text style={styles.bottomPriceLabel}>Total Price</Text>
          <View style={styles.bottomPriceRow}>
            <Text style={styles.bottomSellingPrice}>₹{product.price}</Text>
            {hasGenuineDiscount && (
              <Text style={styles.bottomOriginalPrice}>₹{product.originalPrice}</Text>
            )}
          </View>
        </View>

        <View style={styles.bottomActionCol}>
          {isOutOfStock ? (
            <View style={styles.bottomOutOfStockBtn}>
              <Text style={styles.bottomOutOfStockText}>OUT OF STOCK</Text>
            </View>
          ) : quantityInCart > 0 ? (
            <View style={styles.bottomStepper}>
              <TouchableOpacity
                onPress={() => onDecrement?.(product)}
                style={styles.bottomStepperBtn}
                accessibilityRole="button"
                accessibilityLabel="Decrease quantity"
              >
                <Icon name="remove" size={18} color="#FFFFFF" />
              </TouchableOpacity>
              <View style={styles.bottomStepperCountBox}>
                <Text style={styles.bottomStepperCount}>{quantityInCart}</Text>
                <Text style={styles.bottomStepperInCart}>IN CART</Text>
              </View>
              <TouchableOpacity
                onPress={() => onIncrement?.(product)}
                style={styles.bottomStepperBtn}
                accessibilityRole="button"
                accessibilityLabel="Increase quantity"
              >
                <Icon name="add" size={18} color="#FFFFFF" />
              </TouchableOpacity>
            </View>
          ) : (
            <TouchableOpacity
              activeOpacity={0.88}
              onPress={() => onAddToCart?.(product)}
              style={styles.bottomAddBtn}
              accessibilityRole="button"
              accessibilityLabel={`Add ${product.name} to cart`}
            >
              <Icon name="bag-add-outline" size={19} color="#FFFFFF" style={{ marginRight: 6 }} />
              <Text style={styles.bottomAddBtnText}>ADD TO CART</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* Floating Cart Bar (Docked when items exist in cart) */}
      {cartCount > 0 && (
        <FloatingCartBar
          cartCount={cartCount}
          subtotal={cartSubtotal}
          shop={cartShop || (shopObj ? { id: shopObj.id || (shopObj as any)._id, name: shopObj.name, category: shopObj.category } : null)}
          onViewCart={onViewCart}
          style={{ bottom: Math.max(insets.bottom, 12) + 72 }}
        />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  rootContainer: {
    flex: 1,
    backgroundColor: '#F8F9FA'
  },
  headerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingBottom: 10,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E5E7EB',
    zIndex: 10
  },
  headerBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F3F4F6'
  },
  headerTitleContainer: {
    flex: 1,
    marginHorizontal: 12
  },
  headerTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: '#6B7280',
    letterSpacing: 0.8
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8
  },
  headerCartBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F3F4F6',
    position: 'relative'
  },
  headerCartBadge: {
    position: 'absolute',
    top: -2,
    right: -2,
    backgroundColor: '#DC2626',
    borderRadius: 9,
    minWidth: 18,
    height: 18,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4
  },
  headerCartBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#FFFFFF'
  },
  scrollContent: {
    paddingHorizontal: 12,
    paddingTop: 12
  },
  heroImageWrapper: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 10,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 2,
    marginBottom: 12
  },
  heroImageContainer: {
    width: '100%',
    height: 270,
    borderRadius: 12,
    backgroundColor: '#F9FAFB',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    overflow: 'hidden'
  },
  heroImage: {
    width: '100%',
    height: '100%',
    borderRadius: 12
  },
  heroFallback: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center'
  },
  heroDiscountBadge: {
    position: 'absolute',
    top: 10,
    left: 10,
    backgroundColor: '#DC2626',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
    zIndex: 2
  },
  heroDiscountText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: 0.2
  },
  outOfStockOverlay: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: 'rgba(220, 38, 38, 0.92)',
    paddingVertical: 6,
    alignItems: 'center'
  },
  outOfStockBannerText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.5
  },
  infoCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
    elevation: 2,
    marginBottom: 12
  },
  tagRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8
  },
  categoryTag: {
    backgroundColor: '#EEF2F6',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3
  },
  categoryTagText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#4B5563'
  },
  unitTag: {
    backgroundColor: '#F3F4F6',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3
  },
  unitTagText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#6B7280'
  },
  productTitle: {
    fontSize: 19,
    fontWeight: '800',
    color: '#111827',
    lineHeight: 25,
    marginBottom: 8
  },
  ratingBar: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 14,
    gap: 8
  },
  ratingPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#0C831F',
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
    gap: 3
  },
  ratingScore: {
    fontSize: 12,
    fontWeight: '800',
    color: '#FFFFFF'
  },
  reviewCountLabel: {
    fontSize: 12,
    color: '#6B7280',
    fontWeight: '500'
  },
  priceContainer: {
    borderTopWidth: 1,
    borderTopColor: '#F3F4F6',
    paddingTop: 12,
    marginBottom: 14
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'baseline'
  },
  priceCurrency: {
    fontSize: 18,
    fontWeight: '800',
    color: '#111827',
    marginRight: 2
  },
  sellingPriceVal: {
    fontSize: 26,
    fontWeight: '900',
    color: '#111827'
  },
  originalPriceVal: {
    fontSize: 15,
    fontWeight: '500',
    color: '#9CA3AF',
    textDecorationLine: 'line-through',
    marginLeft: 8
  },
  savingsPill: {
    backgroundColor: '#DCFCE7',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
    marginLeft: 10
  },
  savingsPillText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#15803D'
  },
  taxNotice: {
    fontSize: 11,
    color: '#9CA3AF',
    marginTop: 2
  },
  fulfillmentBox: {
    backgroundColor: '#F9FAFB',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    padding: 12,
    marginBottom: 14
  },
  fulfillmentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10
  },
  fulfillmentIconCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#DCFCE7',
    alignItems: 'center',
    justifyContent: 'center'
  },
  fulfillmentTextCol: {
    flex: 1
  },
  fulfillmentHeading: {
    fontSize: 13,
    fontWeight: '800',
    color: '#111827'
  },
  fulfillmentSubtext: {
    fontSize: 11,
    color: '#6B7280',
    marginTop: 1
  },
  divider: {
    height: 1,
    backgroundColor: '#E5E7EB',
    marginVertical: 10
  },
  shopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between'
  },
  shopInfoCol: {
    flex: 1
  },
  shopLabel: {
    fontSize: 9.5,
    fontWeight: '800',
    color: '#9CA3AF',
    letterSpacing: 0.5
  },
  shopNameText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#1F2937',
    marginTop: 1
  },
  shopDistanceBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 2,
    gap: 3
  },
  shopDistanceText: {
    fontSize: 11,
    color: '#6B7280',
    fontWeight: '500'
  },
  visitStorePill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#DCFCE7',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 5,
    gap: 2
  },
  visitStoreText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#0C831F'
  },
  trustGrid: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    padding: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0'
  },
  trustItem: {
    flex: 1,
    alignItems: 'center',
    paddingHorizontal: 4
  },
  trustTitle: {
    fontSize: 11,
    fontWeight: '700',
    color: '#1E293B',
    marginTop: 4
  },
  trustSubtitle: {
    fontSize: 9.5,
    color: '#64748B',
    marginTop: 1
  },
  detailsCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
    elevation: 2,
    marginBottom: 14
  },
  sectionHeading: {
    fontSize: 16,
    fontWeight: '800',
    color: '#111827',
    marginBottom: 8
  },
  descriptionText: {
    fontSize: 13,
    color: '#4B5563',
    lineHeight: 19,
    marginBottom: 12
  },
  specificationsTable: {
    borderTopWidth: 1,
    borderTopColor: '#F3F4F6'
  },
  specRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6'
  },
  specLabel: {
    fontSize: 12,
    color: '#6B7280',
    fontWeight: '500'
  },
  specValue: {
    fontSize: 12,
    color: '#111827',
    fontWeight: '600'
  },
  similarSection: {
    marginBottom: 16
  },
  similarHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10
  },
  similarTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#111827'
  },
  similarSubtitle: {
    fontSize: 11.5,
    color: '#6B7280',
    marginTop: 2
  },
  similarLoading: {
    paddingVertical: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 12
  },
  similarLoadingText: {
    fontSize: 12,
    color: '#6B7280',
    marginTop: 8
  },
  similarGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8
  },
  similarCell: {
    marginBottom: 2
  },
  similarEmpty: {
    paddingVertical: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 12
  },
  similarEmptyText: {
    fontSize: 12,
    color: '#9CA3AF',
    marginTop: 6
  },
  bottomBar: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#E5E7EB',
    paddingHorizontal: 16,
    paddingTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: -3 },
    shadowOpacity: 0.08,
    shadowRadius: 5,
    elevation: 8,
    zIndex: 20
  },
  bottomPriceCol: {
    flex: 1
  },
  bottomPriceLabel: {
    fontSize: 11,
    color: '#6B7280',
    fontWeight: '600'
  },
  bottomPriceRow: {
    flexDirection: 'row',
    alignItems: 'baseline'
  },
  bottomSellingPrice: {
    fontSize: 20,
    fontWeight: '900',
    color: '#111827'
  },
  bottomOriginalPrice: {
    fontSize: 13,
    color: '#9CA3AF',
    textDecorationLine: 'line-through',
    marginLeft: 6
  },
  bottomActionCol: {
    minWidth: 150
  },
  bottomAddBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#0C831F',
    borderRadius: 10,
    paddingHorizontal: 18,
    height: 46,
    shadowColor: '#0C831F',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 3
  },
  bottomAddBtnText: {
    fontSize: 14,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: 0.3
  },
  bottomOutOfStockBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F3F4F6',
    borderRadius: 10,
    paddingHorizontal: 16,
    height: 46
  },
  bottomOutOfStockText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#9CA3AF'
  },
  bottomStepper: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#0C831F',
    borderRadius: 10,
    paddingHorizontal: 6,
    height: 46,
    minWidth: 150
  },
  bottomStepperBtn: {
    width: 36,
    height: 36,
    borderRadius: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  bottomStepperCountBox: {
    alignItems: 'center',
    paddingHorizontal: 6
  },
  bottomStepperCount: {
    fontSize: 15,
    fontWeight: '800',
    color: '#FFFFFF'
  },
  bottomStepperInCart: {
    fontSize: 8.5,
    fontWeight: '800',
    color: 'rgba(255, 255, 255, 0.85)',
    letterSpacing: 0.5
  }
});

export default ProductDetailScreen;
