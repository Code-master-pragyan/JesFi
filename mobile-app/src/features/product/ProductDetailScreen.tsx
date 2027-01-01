import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Dimensions,
  Image,
  Modal,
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
import { resolveProductDetailInitialSelection } from '../../utils/matchedSearchSelection';
import { optimizeCloudinaryImageUrl } from '../../utils/mediaUrl';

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
  onSearchPress?: () => void;
  locationAddress?: string;
  onSelectShop?: (shop: any) => void;
  onPressSimilarProduct?: (product: any) => void;
  onPressChangeLocation?: () => void;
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
  onSearchPress,
  locationAddress,
  onSelectShop,
  onPressSimilarProduct,
  onPressChangeLocation
}) => {
  const insets = useSafeAreaInsets();
  const topInset = Math.max(
    insets.top,
    Platform.OS === 'android' ? (StatusBar.currentHeight || 28) : 0
  );
  const screenWidth = Dimensions.get('window').width;
  const columnWidth = Math.floor((screenWidth - 24 - 16) / 3);
  const scrollRef = useRef<ScrollView>(null);
  const heroScrollRef = useRef<ScrollView>(null);

  // Active product details (starts with initial product, enriched via background fetch)
  const [product, setProduct] = useState<CompactProductItem>(initialProduct);
  const [similarProducts, setSimilarProducts] = useState<ShopProductItem[]>([]);
  const [isLoadingSimilar, setIsLoadingSimilar] = useState(false);
  const [isLoadingMoreSimilar, setIsLoadingMoreSimilar] = useState(false);
  const [similarPage, setSimilarPage] = useState(1);
  const [similarTotalPages, setSimilarTotalPages] = useState(1);
  const isLoadingMoreSimilarRef = useRef(false);
  const similarFilterRef = useRef<{ category?: string; townId?: string }>({});
  const [selectedColorIdx, setSelectedColorIdx] = useState(0);
  const [selectedVariantIdx, setSelectedVariantIdx] = useState(0);
  const [matchUnavailableNotice, setMatchUnavailableNotice] = useState<string | null>(null);
  const [selectionRequiresManualConfirm, setSelectionRequiresManualConfirm] = useState(false);
  const hasManualSelectionRef = useRef(false);
  const [activeImageIdx, setActiveImageIdx] = useState(0);
  const [heroWidth, setHeroWidth] = useState(() => screenWidth);
  const [deliveryExpanded, setDeliveryExpanded] = useState(true);
  const [detailsExpanded, setDetailsExpanded] = useState(true);
  const [reviewsExpanded, setReviewsExpanded] = useState(true);
  const [returnPolicySheetVisible, setReturnPolicySheetVisible] = useState(false);

  const isOpenBoxEnabled = Boolean(product.openBoxDelivery);
  const isReturnable = product.isReturnable !== false;

  const productId = String(product.id || product._id || '');
  const baseImageList = useMemo(() => {
    const arr = Array.isArray(product.images) ? product.images.filter(Boolean) : [];
    if (arr.length > 0) return arr;
    const single = product.imageUrl || product.image;
    return single ? [single] : [];
  }, [product.images, product.imageUrl, product.image]);

  const baseVariants = useMemo(
    () => (Array.isArray(product.variants) ? product.variants.filter((v) => v && v.label) : []),
    [product.variants]
  );

  const colorOptions = useMemo(() => {
    const extras = Array.isArray(product.colorVariants)
      ? product.colorVariants.filter((cv) => cv && cv.colorName)
      : [];
    if (extras.length === 0) return [];
    const defaultOpt = {
      colorName: (product.defaultColorName && product.defaultColorName.trim()) || 'Standard',
      images: baseImageList,
      price: product.price,
      originalPrice: product.originalPrice ?? null,
      stock: product.stock,
      variants: baseVariants
    };
    return [defaultOpt, ...extras.map((cv: any) => ({
      colorName: String(cv.colorName).trim(),
      images: Array.isArray(cv.images) && cv.images.filter(Boolean).length > 0 ? cv.images.filter(Boolean) : baseImageList,
      price: Number(cv.price),
      originalPrice: cv.originalPrice !== undefined && cv.originalPrice !== null ? Number(cv.originalPrice) : null,
      stock: cv.stock !== undefined && cv.stock !== null ? Number(cv.stock) : product.stock,
      variants: Array.isArray(cv.variants) ? cv.variants.filter((v: any) => v && v.label) : []
    }))];
  }, [product, baseImageList, baseVariants]);

  const activeColor = colorOptions.length > 0 ? (colorOptions[selectedColorIdx] || colorOptions[0]) : null;
  const variants = useMemo(
    () => (activeColor ? activeColor.variants : baseVariants),
    [activeColor, baseVariants]
  );
  const activeVariant = variants.length > 0 ? (variants[selectedVariantIdx] || variants[0]) : null;
  const activePrice = activeVariant
    ? Number(activeVariant.price)
    : activeColor
      ? Number(activeColor.price)
      : product.price;
  const activeOriginalPrice =
    activeVariant && activeVariant.originalPrice !== undefined && activeVariant.originalPrice !== null
      ? Number(activeVariant.originalPrice)
      : activeColor && activeColor.originalPrice !== undefined && activeColor.originalPrice !== null
        ? Number(activeColor.originalPrice)
        : product.originalPrice;
  const activeUnit = activeVariant ? activeVariant.label : (product.unit || '1 unit');
  const activeColorImageList = useMemo(() => {
    if (activeColor && Array.isArray(activeColor.images) && activeColor.images.length > 0) {
      return activeColor.images;
    }
    return baseImageList;
  }, [activeColor, baseImageList]);

  const productForCart = useMemo(
    () => ({
      ...product,
      image: activeColorImageList[0] || product.image || '',
      imageUrl: activeColorImageList[0] || product.imageUrl || product.image || '',
      price: activePrice,
      originalPrice: activeOriginalPrice,
      unit: activeUnit,
      colorName: activeColor ? activeColor.colorName : '',
      variantLabel: activeVariant ? activeVariant.label : ''
    }),
    [product, activeColorImageList, activePrice, activeOriginalPrice, activeUnit, activeColor, activeVariant]
  );

  const colorKeyPart = (activeColor ? activeColor.colorName : '').trim();
  const variantKeyPart = (activeVariant ? activeVariant.label : '').trim();
  const variantCartKey =
    colorKeyPart || variantKeyPart
      ? `${productId}::${colorKeyPart}::${variantKeyPart}`
      : productId;
  const hasTypedMapKeys =
    cartQuantities[`${productId}::BASE`] !== undefined ||
    cartQuantities[`${productId}::VARIANT_TOTAL`] !== undefined;
  const quantityInCart =
    colorKeyPart || variantKeyPart
      ? (
          cartQuantities[variantCartKey] ??
          (!hasTypedMapKeys && !colorKeyPart && variantKeyPart ? cartQuantities[`${productId}::${variantKeyPart}`] : undefined) ??
          0
        )
      : (
          cartQuantities[`${productId}::BASE`] ??
          (hasTypedMapKeys ? 0 : cartQuantities[productId]) ??
          0
        );
  const isWishlisted = wishlistIds.includes(productId);
  const effectiveStock =
    activeVariant && activeVariant.stock !== undefined && activeVariant.stock !== null
      ? Number(activeVariant.stock)
      : activeColor && activeColor.stock !== undefined && activeColor.stock !== null
        ? Number(activeColor.stock)
        : product.stock;
  const isOutOfStock =
    product.isAvailable === false ||
    (product.stock !== undefined && product.stock <= 0) ||
    (effectiveStock !== undefined && effectiveStock <= 0);

  // When initial product prop changes (e.g., opening a search result or tapping a similar product)
  useEffect(() => {
    hasManualSelectionRef.current = false;
    setProduct(initialProduct);

    const initBaseVars = Array.isArray(initialProduct.variants) ? initialProduct.variants.filter((v) => v && v.label) : [];
    const initBaseImgs = Array.isArray(initialProduct.images) && initialProduct.images.filter(Boolean).length > 0
      ? initialProduct.images.filter(Boolean)
      : (initialProduct.imageUrl || initialProduct.image ? [String(initialProduct.imageUrl || initialProduct.image)] : []);
    const initColorExtras = Array.isArray(initialProduct.colorVariants)
      ? initialProduct.colorVariants.filter((cv) => cv && cv.colorName)
      : [];
    const initColors = initColorExtras.length > 0
      ? [{
          colorName: (initialProduct.defaultColorName && initialProduct.defaultColorName.trim()) || 'Standard',
          images: initBaseImgs,
          price: initialProduct.price,
          originalPrice: initialProduct.originalPrice ?? null,
          stock: initialProduct.stock,
          variants: initBaseVars
        }, ...initColorExtras]
      : [];

    const initialResolution = resolveProductDetailInitialSelection(initialProduct, initColors, initBaseVars);
    setSelectedColorIdx(initialResolution.colorIndex);
    setSelectedVariantIdx(initialResolution.variantIndex);
    setMatchUnavailableNotice(initialResolution.selectionUnavailableNotice);
    setSelectionRequiresManualConfirm(initialResolution.requiresManualSelection);
    setActiveImageIdx(0);
    heroScrollRef.current?.scrollTo({ x: 0, animated: false });
    scrollRef.current?.scrollTo({ y: 0, animated: true });
  }, [initialProduct]);

  const handleSelectColor = (nextColorIdx: number) => {
    hasManualSelectionRef.current = true;
    setSelectionRequiresManualConfirm(false);
    const prevLabel = activeVariant?.label || '';
    const nextColor = colorOptions[nextColorIdx];
    let nextVarIdx = 0;
    if (prevLabel && nextColor && Array.isArray(nextColor.variants)) {
      const matchedIdx = nextColor.variants.findIndex(
        (v: any) => v.label.trim().toLowerCase() === prevLabel.trim().toLowerCase()
      );
      if (matchedIdx >= 0) nextVarIdx = matchedIdx;
    }
    setSelectedColorIdx(nextColorIdx);
    setSelectedVariantIdx(nextVarIdx);
    setActiveImageIdx(0);
    heroScrollRef.current?.scrollTo({ x: 0, animated: false });
  };

  // Background fetch for detailed fresh product data without overriding manual selections
  useEffect(() => {
    let isMounted = true;
    if (productId && productId.length === 24) {
      productDiscoveryService.getProductById(productId, coords)
        .then(fresh => {
          if (!isMounted || !fresh) return;
          let nextSelection: {
            colorIndex: number;
            variantIndex: number;
            selectionUnavailableNotice: string | null;
            requiresManualSelection: boolean;
          } | null = null;
          setProduct(prev => {
            const merged = {
              ...prev,
              ...fresh,
              // Keep search context strictly attached to the current product ID
              searchMatchMeta: prev.searchMatchMeta || null
            };
            if (!hasManualSelectionRef.current && merged.searchMatchMeta) {
              const freshBaseVars = Array.isArray(merged.variants) ? merged.variants.filter((v) => v && v.label) : [];
              const freshColorsExtra = Array.isArray(merged.colorVariants)
                ? merged.colorVariants.filter((cv) => cv && cv.colorName)
                : [];
              const freshColors = freshColorsExtra.length > 0
                ? [{
                    colorName: (merged.defaultColorName && merged.defaultColorName.trim()) || 'Standard',
                    price: merged.price,
                    stock: merged.stock,
                    variants: freshBaseVars
                  }, ...freshColorsExtra]
                : [];
              nextSelection = resolveProductDetailInitialSelection(merged, freshColors, freshBaseVars);
            }
            return merged;
          });
          if (nextSelection) {
            setSelectedColorIdx((nextSelection as any).colorIndex);
            setSelectedVariantIdx((nextSelection as any).variantIndex);
            setMatchUnavailableNotice((nextSelection as any).selectionUnavailableNotice);
            setSelectionRequiresManualConfirm((nextSelection as any).requiresManualSelection);
          }
        })
        .catch(() => {});
    }
    return () => { isMounted = false; };
  }, [productId, coords]);

  // Fetch similar products (same category in town -> same category nearby -> all nearby products)
  useEffect(() => {
    let isMounted = true;
    setIsLoadingSimilar(true);
    setSimilarPage(1);
    setSimilarTotalPages(1);
    isLoadingMoreSimilarRef.current = false;
    setIsLoadingMoreSimilar(false);

    const cat = product.category && product.category !== 'All' ? product.category : undefined;
    const baseParams = {
      sort: 'distance_asc' as const,
      page: 1,
      limit: 10,
      lat: coords?.lat,
      lng: coords?.lng
    };

    const fetchWithFallback = async () => {
      // 1. Same category + current town
      if (cat && townId) {
        const res1 = await productDiscoveryService.getShopProducts({ ...baseParams, category: cat, townId });
        const list1 = (res1.products || []).filter(p => String(p.id || p._id) !== productId);
        if (list1.length > 0) {
          similarFilterRef.current = { category: cat, townId };
          return { list: list1, page: res1.page || 1, totalPages: res1.totalPages || 1 };
        }
      }

      // 2. Same category across nearby towns
      if (cat) {
        const res2 = await productDiscoveryService.getShopProducts({ ...baseParams, category: cat });
        const list2 = (res2.products || []).filter(p => String(p.id || p._id) !== productId);
        if (list2.length > 0) {
          similarFilterRef.current = { category: cat };
          return { list: list2, page: res2.page || 1, totalPages: res2.totalPages || 1 };
        }
      }

      // 3. Any nearby products
      const res3 = await productDiscoveryService.getShopProducts({ ...baseParams });
      const list3 = (res3.products || []).filter(p => String(p.id || p._id) !== productId);
      similarFilterRef.current = {};
      return { list: list3, page: res3.page || 1, totalPages: res3.totalPages || 1 };
    };

    fetchWithFallback()
      .then(result => {
        if (!isMounted) return;
        setSimilarProducts(result.list);
        setSimilarPage(result.page);
        setSimilarTotalPages(result.totalPages);
      })
      .catch(() => {
        if (isMounted) setSimilarProducts([]);
      })
      .finally(() => {
        if (isMounted) setIsLoadingSimilar(false);
      });

    return () => { isMounted = false; };
  }, [productId, product.category, townId, coords]);

  const loadMoreSimilarProducts = () => {
    if (isLoadingSimilar || isLoadingMoreSimilarRef.current || similarPage >= similarTotalPages) {
      return;
    }
    const nextPage = similarPage + 1;
    isLoadingMoreSimilarRef.current = true;
    setIsLoadingMoreSimilar(true);

    productDiscoveryService.getShopProducts({
      ...similarFilterRef.current,
      sort: 'distance_asc',
      page: nextPage,
      limit: 10,
      lat: coords?.lat,
      lng: coords?.lng
    })
      .then(res => {
        const incoming = (res.products || []).filter(
          p => String(p.id || p._id) !== productId
        );
        setSimilarProducts(prev => {
          const seen = new Set(prev.map(item => String(item.id || item._id)));
          const uniqueIncoming = incoming.filter(item => !seen.has(String(item.id || item._id)));
          return [...prev, ...uniqueIncoming];
        });
        setSimilarPage(res.page || nextPage);
        setSimilarTotalPages(res.totalPages || similarTotalPages);
      })
      .catch(() => {})
      .finally(() => {
        isLoadingMoreSimilarRef.current = false;
        setIsLoadingMoreSimilar(false);
      });
  };

  // Genuine discount calculation (variant-aware)
  const hasGenuineDiscount = Boolean(
    activeOriginalPrice !== undefined &&
    activeOriginalPrice !== null &&
    Number.isFinite(activeOriginalPrice) &&
    activeOriginalPrice > activePrice
  );

  const discountPercent = hasGenuineDiscount && activeOriginalPrice
    ? Math.round(((activeOriginalPrice - activePrice) / activeOriginalPrice) * 100)
    : 0;

  const savingsAmount = hasGenuineDiscount && activeOriginalPrice
    ? Math.round((activeOriginalPrice - activePrice) * 100) / 100
    : 0;

  // Rating & real delivered count resolution (defaults to 5.0 stars; no mock review/selling counts)
  const resolvedRating =
    product.rating !== undefined && Number(product.rating) > 0
      ? Number(product.rating)
      : 5.0;
  const deliveredSoldCount = Number((product as any).soldCount || 0);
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

  const imageList = activeColorImageList;
  const categoryIcon = getProductCategoryIcon(product.category);

  const scrollToImageIndex = (nextIdx: number) => {
    if (imageList.length <= 1) return;
    const clamped = Math.max(0, Math.min(imageList.length - 1, nextIdx));
    setActiveImageIdx(clamped);
    heroScrollRef.current?.scrollTo({ x: clamped * heroWidth, animated: true });
  };

  const handleShare = async () => {
    try {
      await Share.share({
        message: `Check out ${product.name} on JesFi! Get it delivered in ${resolvedDelivery} for just ₹${activePrice}.`
      });
    } catch {}
  };

  return (
    <View style={styles.rootContainer}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />

      {/* 1. Top Header Bar with Back, Search Pill & Cart (Flipkart Style) */}
      <View style={[styles.headerBar, { paddingTop: topInset + 6 }]}>
        <TouchableOpacity
          onPress={onBack}
          style={styles.headerBackBtn}
          accessibilityRole="button"
          accessibilityLabel="Go back"
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
        >
          <Icon name="arrow-back" size={22} color="#111827" />
        </TouchableOpacity>

        <TouchableOpacity
          activeOpacity={0.85}
          onPress={() => onSearchPress?.()}
          style={styles.headerSearchPill}
          accessibilityRole="button"
          accessibilityLabel="Search for products"
        >
          <Icon name="search-outline" size={16} color="#6B7280" style={{ marginRight: 6 }} />
          <Text style={styles.headerSearchPlaceholder} numberOfLines={1}>
            Search for products
          </Text>
        </TouchableOpacity>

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

      {/* 2. Scrollable Body Content */}
      <ScrollView
        ref={scrollRef}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={16}
        onScroll={(e) => {
          const { layoutMeasurement, contentOffset, contentSize } = e.nativeEvent;
          if (layoutMeasurement.height + contentOffset.y >= contentSize.height - 240) {
            loadMoreSimilarProducts();
          }
        }}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: 110 }
        ]}
      >
        {/* Full-Width Edge-to-Edge Hero Image Carousel (No enclosing box) */}
        <View
          style={[styles.heroFullWidthWrap, { width: screenWidth, height: Math.round(screenWidth * 0.9) }]}
          onLayout={(e) => {
            const w = Math.round(e.nativeEvent.layout.width);
            if (w > 0 && w !== heroWidth) setHeroWidth(w);
          }}
        >
          {imageList.length > 0 ? (
            <ScrollView
              ref={heroScrollRef}
              horizontal
              pagingEnabled
              showsHorizontalScrollIndicator={false}
              scrollEventThrottle={16}
              onMomentumScrollEnd={(e) => {
                const x = e.nativeEvent.contentOffset.x;
                if (heroWidth > 0) {
                  setActiveImageIdx(Math.round(x / heroWidth));
                }
              }}
              style={{ width: heroWidth, height: '100%' }}
            >
              {imageList.map((uri: string, idx: number) => (
                <View key={`${uri}-${idx}`} style={{ width: heroWidth, height: '100%', backgroundColor: '#F8F9FA' }}>
                  <Image
                    source={{ uri: optimizeCloudinaryImageUrl(uri, 1080) }}
                    style={styles.heroFullImage}
                    resizeMode="contain"
                  />
                </View>
              ))}
            </ScrollView>
          ) : (
            <View style={styles.heroFallback}>
              <Icon name={categoryIcon} size={64} color="#9CA3AF" />
            </View>
          )}

          {/* Top-Left Discount Badge */}
          {hasGenuineDiscount && (
            <View style={styles.heroDiscountBadge}>
              <Text style={styles.heroDiscountText}>{discountPercent}% OFF</Text>
            </View>
          )}

          {/* Top-Right Floating Wishlist & Share Actions */}
          <View style={styles.heroFloatingActions}>
            {Boolean(onToggleWishlist) && (
              <TouchableOpacity
                onPress={() => onToggleWishlist?.(product)}
                style={styles.heroFloatingBtn}
                accessibilityRole="button"
                accessibilityLabel={isWishlisted ? 'Remove from wishlist' : 'Add to wishlist'}
              >
                <Icon
                  name={isWishlisted ? 'heart' : 'heart-outline'}
                  size={20}
                  color={isWishlisted ? '#E52222' : '#171717'}
                />
              </TouchableOpacity>
            )}
            <TouchableOpacity
              onPress={handleShare}
              style={styles.heroFloatingBtn}
              accessibilityRole="button"
              accessibilityLabel="Share product"
            >
              <Icon name="paper-plane-outline" size={19} color="#171717" />
            </TouchableOpacity>
          </View>

          {/* Bottom-Left Rating Pill */}
          <View style={styles.heroRatingPill}>
            <Text style={styles.heroRatingText}>{resolvedRating.toFixed(1)}</Text>
            <Icon name="star" size={11} color="#15803D" style={{ marginHorizontal: 3 }} />
            {deliveredSoldCount > 0 && (
              <>
                <Text style={styles.heroRatingDivider}>|</Text>
                <Text style={styles.heroRatingCount}>{deliveredSoldCount} sold</Text>
              </>
            )}
          </View>

          {/* Left / Right Arrow Buttons when multiple images exist */}
          {imageList.length > 1 && (
            <>
              <TouchableOpacity
                activeOpacity={0.8}
                onPress={() => scrollToImageIndex(activeImageIdx - 1)}
                disabled={activeImageIdx <= 0}
                style={[styles.heroArrowBtn, styles.heroArrowLeft, activeImageIdx <= 0 && styles.heroArrowDisabled]}
                accessibilityRole="button"
                accessibilityLabel="Previous product image"
              >
                <Icon name="chevron-back" size={18} color="#171717" />
              </TouchableOpacity>
              <TouchableOpacity
                activeOpacity={0.8}
                onPress={() => scrollToImageIndex(activeImageIdx + 1)}
                disabled={activeImageIdx >= imageList.length - 1}
                style={[
                  styles.heroArrowBtn,
                  styles.heroArrowRight,
                  activeImageIdx >= imageList.length - 1 && styles.heroArrowDisabled
                ]}
                accessibilityRole="button"
                accessibilityLabel="Next product image"
              >
                <Icon name="chevron-forward" size={18} color="#171717" />
              </TouchableOpacity>
            </>
          )}

          {/* Out of Stock Ribbon */}
          {isOutOfStock && (
            <View style={styles.outOfStockOverlay}>
              <Text style={styles.outOfStockBannerText}>CURRENTLY OUT OF STOCK</Text>
            </View>
          )}
        </View>

        {/* Image Carousel Progress Indicator */}
        {imageList.length > 1 && (
          <View style={styles.carouselIndicatorBar}>
            {imageList.map((_: string, idx: number) => (
              <View
                key={idx}
                style={[
                  styles.carouselSegment,
                  idx === activeImageIdx && styles.carouselSegmentActive
                ]}
              />
            ))}
          </View>
        )}

        {/* Core Product Info Section */}
        <View style={styles.mainSection}>
          {/* Flipkart-Style Color Selector (shown when color variants exist) */}
          {colorOptions.length > 0 && activeColor && (
            <View style={styles.colorSection}>
              <View style={styles.quantityHeaderRow}>
                <Text style={styles.quantityLabelMuted}>Selected Color: </Text>
                <Text style={styles.quantityLabelBold}>{activeColor.colorName}</Text>
              </View>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.colorRailContent}
              >
                {colorOptions.map((cOpt, cIdx) => {
                  const isColorSelected = cIdx === selectedColorIdx;
                  const thumbUri = cOpt.images?.[0] || baseImageList[0];
                  return (
                    <TouchableOpacity
                      key={`${cOpt.colorName}-${cIdx}`}
                      activeOpacity={0.85}
                      onPress={() => handleSelectColor(cIdx)}
                      style={styles.colorCardOuter}
                      accessibilityRole="button"
                      accessibilityLabel={`Select color ${cOpt.colorName}`}
                    >
                      <View
                        style={[
                          styles.colorThumbCard,
                          isColorSelected ? styles.colorThumbCardActive : styles.colorThumbCardInactive
                        ]}
                      >
                        {thumbUri ? (
                          <Image
                            source={{ uri: optimizeCloudinaryImageUrl(thumbUri, 300) }}
                            style={styles.colorThumbImage}
                            resizeMode="contain"
                          />
                        ) : (
                          <Icon name={categoryIcon} size={24} color="#9CA3AF" />
                        )}
                      </View>
                      <Text
                        style={[
                          styles.colorNameLabel,
                          isColorSelected && styles.colorNameLabelActive
                        ]}
                        numberOfLines={1}
                      >
                        {cOpt.colorName}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            </View>
          )}

          {Boolean(matchUnavailableNotice) && (
            <View style={styles.matchUnavailableAlert}>
              <Icon name="alert-circle-outline" size={16} color="#92400E" style={{ marginRight: 8, marginTop: 1 }} />
              <Text style={styles.matchUnavailableAlertText}>{matchUnavailableNotice}</Text>
            </View>
          )}

          {/* Selected Quantity / Size Selector */}
          <View style={styles.quantityHeaderRow}>
            <Text style={styles.quantityLabelMuted}>Selected Quantity: </Text>
            <Text style={styles.quantityLabelBold}>{activeUnit}</Text>
          </View>

          {variants.length > 0 ? (
            <View style={styles.variantTray}>
              {variants.map((variant: any, idx: number) => {
                const isSelected = idx === selectedVariantIdx;
                return (
                  <TouchableOpacity
                    key={`${variant.label}-${idx}`}
                    activeOpacity={0.85}
                    onPress={() => {
                      hasManualSelectionRef.current = true;
                      setSelectionRequiresManualConfirm(false);
                      setMatchUnavailableNotice(null);
                      setSelectedVariantIdx(idx);
                    }}
                    style={[
                      styles.variantBox,
                      isSelected ? styles.variantBoxActive : styles.variantBoxInactive
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel={`Select ${variant.label} for ₹${variant.price}`}
                  >
                    <Text
                      style={[
                        styles.variantLabelText,
                        isSelected ? styles.variantLabelTextActive : styles.variantLabelTextInactive
                      ]}
                    >
                      {variant.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          ) : (
            <View style={styles.variantTray}>
              <View style={[styles.variantBox, styles.variantBoxActive]}>
                <Text style={[styles.variantLabelText, styles.variantLabelTextActive]}>
                  {activeUnit}
                </Text>
              </View>
            </View>
          )}

          {/* Product Title */}
          <Text style={styles.productTitle}>{product.name}</Text>

          {/* Hot Deal Badge */}
          {hasGenuineDiscount && (
            <View style={styles.hotDealPill}>
              <Text style={styles.hotDealText}>Hot Deal</Text>
            </View>
          )}

          {/* Discount %, Final Selling Price & Strikethrough MRP */}
          <View style={styles.priceContainer}>
            <View style={styles.priceRow}>
              {hasGenuineDiscount && (
                <Text style={styles.discountArrowText}>↓{discountPercent}%</Text>
              )}
              <Text style={styles.sellingPriceVal}>₹{activePrice}</Text>
              {hasGenuineDiscount && (
                <Text style={styles.originalPriceVal}>₹{activeOriginalPrice}</Text>
              )}
            </View>

            {hasGenuineDiscount && (
              <View style={styles.savingsBanner}>
                <Icon name="pricetag" size={13} color="#15803D" style={{ marginRight: 6 }} />
                <Text style={styles.savingsBannerText}>
                  Save ₹{savingsAmount} ({discountPercent}% off applied for you)
                </Text>
              </View>
            )}
            <Text style={styles.taxNotice}>Inclusive of all taxes</Text>
          </View>

          {/* Collapsible Delivery Details Card */}
          <View style={styles.accordionCard}>
            <TouchableOpacity
              activeOpacity={0.75}
              onPress={() => setDeliveryExpanded((prev) => !prev)}
              style={styles.accordionHeader}
            >
              <Text style={styles.accordionTitle}>Delivery details</Text>
              <Icon name={deliveryExpanded ? 'chevron-up' : 'chevron-down'} size={18} color="#374151" />
            </TouchableOpacity>

            {deliveryExpanded && (
              <View style={styles.deliveryCardBox}>
                <TouchableOpacity
                  activeOpacity={onPressChangeLocation ? 0.75 : 1}
                  onPress={() => onPressChangeLocation?.()}
                  style={styles.deliveryRow}
                >
                  <Icon name="location-outline" size={16} color="#4B5563" style={styles.deliveryRowIcon} />
                  <Text style={styles.deliveryAddressText} numberOfLines={1}>
                    {locationAddress || 'Select delivery location'}
                  </Text>
                  {Boolean(onPressChangeLocation) && (
                    <Icon name="chevron-forward" size={16} color="#6B7280" />
                  )}
                </TouchableOpacity>
                <View style={styles.divider} />

                <View style={styles.deliveryRow}>
                  <Icon name="flash-outline" size={16} color="#0C831F" style={styles.deliveryRowIcon} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.deliveryBoldText}>Express Delivery in {resolvedDelivery}</Text>
                    <Text style={styles.deliverySubText}>Direct doorstep dispatch from nearby store</Text>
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
                  style={styles.deliveryRow}
                >
                  <Icon name="storefront-outline" size={16} color="#4B5563" style={styles.deliveryRowIcon} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.deliveryBoldText}>Sold By {shopName}</Text>
                    <Text style={styles.deliverySubText}>{shopDistance}</Text>
                  </View>
                  {Boolean(shopObj && onSelectShop) && (
                    <Icon name="chevron-forward" size={16} color="#6B7280" />
                  )}
                </TouchableOpacity>
              </View>
            )}
          </View>

          {/* Policy Chips Row (Tappable for Return Terms & Conditions) */}
          <TouchableOpacity
            activeOpacity={0.78}
            onPress={() => setReturnPolicySheetVisible(true)}
            style={styles.trustGrid}
            accessibilityRole="button"
            accessibilityLabel="View return and delivery terms and conditions"
          >
            <View style={styles.trustItem}>
              <Icon name="shield-checkmark-outline" size={18} color="#0C831F" />
              <Text style={styles.trustTitle}>100% Genuine</Text>
            </View>
            {isOpenBoxEnabled && (
              <View style={styles.trustItem}>
                <Icon name="cube-outline" size={18} color="#0C831F" />
                <Text style={styles.trustTitle}>Open Box</Text>
              </View>
            )}
            <View style={styles.trustItem}>
              <Icon
                name={isReturnable ? 'refresh-outline' : 'close-circle-outline'}
                size={18}
                color={isReturnable ? '#0C831F' : '#6B7280'}
              />
              <Text style={[styles.trustTitle, !isReturnable && { color: '#4B5563' }]}>
                {isReturnable ? 'Easy Return' : 'No Return'}
              </Text>
            </View>
          </TouchableOpacity>
        </View>

        {/* Collapsible "All details" Section */}
        <View style={styles.sectionDivider} />
        <View style={styles.collapsibleSection}>
          <TouchableOpacity
            activeOpacity={0.75}
            onPress={() => setDetailsExpanded((prev) => !prev)}
            style={styles.accordionHeader}
          >
            <View>
              <Text style={styles.accordionTitle}>All details</Text>
              <Text style={styles.accordionSub}>Features, description and more</Text>
            </View>
            <Icon name={detailsExpanded ? 'chevron-up' : 'chevron-down'} size={18} color="#374151" />
          </TouchableOpacity>

          {detailsExpanded && (
            <View style={styles.detailsBody}>
              {Boolean(product.description) && (
                <Text style={styles.descriptionText}>{product.description}</Text>
              )}
              <View style={styles.specificationsTable}>
                <View style={styles.specRow}>
                  <Text style={styles.specLabel}>Category</Text>
                  <Text style={styles.specValue}>{product.category || 'General Grocery'}</Text>
                </View>
                {activeColor && (
                  <View style={styles.specRow}>
                    <Text style={styles.specLabel}>Selected Color</Text>
                    <Text style={styles.specValue}>{activeColor.colorName}</Text>
                  </View>
                )}
                <View style={styles.specRow}>
                  <Text style={styles.specLabel}>Selected Size / Unit</Text>
                  <Text style={styles.specValue}>{activeUnit}</Text>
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
          )}
        </View>

        {/* Collapsible "Ratings and reviews" Section (Ready for post-order customer reviews) */}
        <View style={styles.sectionDivider} />
        <View style={styles.collapsibleSection}>
          <TouchableOpacity
            activeOpacity={0.75}
            onPress={() => setReviewsExpanded((prev) => !prev)}
            style={styles.accordionHeader}
          >
            <View style={styles.reviewsHeaderLeft}>
              <Text style={styles.accordionTitle}>Ratings and reviews</Text>
              <View style={styles.reviewsHeaderBadge}>
                <Text style={styles.heroRatingText}>{resolvedRating.toFixed(1)}</Text>
                <Icon name="star" size={11} color="#15803D" style={{ marginHorizontal: 2 }} />
                {deliveredSoldCount > 0 && (
                  <>
                    <Text style={styles.heroRatingDivider}>|</Text>
                    <Text style={styles.heroRatingCount}>{deliveredSoldCount} sold</Text>
                  </>
                )}
              </View>
            </View>
            <Icon name={reviewsExpanded ? 'chevron-up' : 'chevron-down'} size={18} color="#374151" />
          </TouchableOpacity>

          {reviewsExpanded && (
            <View style={styles.reviewsBody}>
              <View style={styles.reviewsSummaryRow}>
                <View style={styles.reviewsBigScoreBox}>
                  <Text style={styles.reviewsBigScore}>{resolvedRating.toFixed(1)}</Text>
                  <Icon name="star" size={18} color="#15803D" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.reviewsSummaryTitle}>Verified Customer Ratings</Text>
                  <Text style={styles.reviewsSummarySub}>
                    {Number((product as any).ratingCount || 0) > 0
                      ? `Based on ${(product as any).ratingCount} verified customer rating${Number((product as any).ratingCount) === 1 ? '' : 's'}.`
                      : 'Customer ratings & written reviews can be submitted after each delivered order.'}
                  </Text>
                </View>
              </View>

              {Array.isArray((product as any).reviews) && (product as any).reviews.length > 0 && (
                <View style={styles.reviewsList}>
                  {(product as any).reviews.filter(Boolean).map((rev: any, idx: number) => {
                    const safeRating = Number.isFinite(Number(rev?.rating)) ? Number(rev.rating) : 5;
                    return (
                      <View key={`rev-${rev?.id || idx}`} style={styles.reviewItemCard}>
                        <View style={styles.reviewItemTop}>
                          <View style={styles.reviewItemBadge}>
                            <Text style={styles.reviewItemBadgeText}>{safeRating.toFixed(0)}</Text>
                            <Icon name="star" size={10} color="#FFFFFF" />
                          </View>
                          <Text style={styles.reviewItemAuthor} numberOfLines={1}>
                            {rev?.customerName || 'Customer'}
                          </Text>
                        </View>
                        {Boolean(rev?.comment) && (
                          <Text style={styles.reviewItemComment}>{rev.comment}</Text>
                        )}
                      </View>
                    );
                  })}
                </View>
              )}
            </View>
          )}
        </View>

        {/* "Similar Products" Section (Paginated 10 at a time, centered with equal left/right margins) */}
        <View style={styles.sectionDivider} />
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
            <>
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
              {isLoadingMoreSimilar && (
                <View style={styles.similarLoadMoreWrap}>
                  <ActivityIndicator size="small" color="#0C831F" />
                </View>
              )}
            </>
          ) : (
            <View style={styles.similarEmpty}>
              <Icon name="bag-check-outline" size={32} color="#9CA3AF" />
              <Text style={styles.similarEmptyText}>More products from nearby stores coming soon</Text>
            </View>
          )}
        </View>
      </ScrollView>

      {/* 3. Sticky Cart Bottom Bar (Single Cart Action) */}
      <View style={[styles.dualBottomBar, { paddingBottom: Math.max(insets.bottom, 12) }]}>
        {isOutOfStock ? (
          <View style={styles.bottomOutOfStockBtn}>
            <Text style={styles.bottomOutOfStockText}>CURRENTLY OUT OF STOCK</Text>
          </View>
        ) : selectionRequiresManualConfirm ? (
          <View style={styles.bottomOutOfStockBtn}>
            <Text style={styles.bottomOutOfStockText}>SELECT AVAILABLE OPTION ABOVE</Text>
          </View>
        ) : quantityInCart > 0 ? (
          <View style={styles.dualBtnRow}>
            <View style={styles.dualStepper}>
              <TouchableOpacity
                onPress={() => onDecrement?.(productForCart)}
                style={styles.dualStepperBtn}
                accessibilityRole="button"
                accessibilityLabel="Decrease quantity"
              >
                <Icon name="remove" size={18} color="#171717" />
              </TouchableOpacity>
              <Text style={styles.dualStepperCount}>{quantityInCart} in cart</Text>
              <TouchableOpacity
                onPress={() => onIncrement?.(productForCart)}
                style={styles.dualStepperBtn}
                accessibilityRole="button"
                accessibilityLabel="Increase quantity"
              >
                <Icon name="add" size={18} color="#171717" />
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              activeOpacity={0.88}
              onPress={onViewCart}
              style={styles.dualBuyBtn}
              accessibilityRole="button"
              accessibilityLabel="View Cart"
            >
              <Text style={styles.dualBuyBtnText}>View Cart</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <TouchableOpacity
            activeOpacity={0.88}
            onPress={() => onAddToCart?.(productForCart)}
            style={styles.singleCartBtn}
            accessibilityRole="button"
            accessibilityLabel={`Add ${product.name} to cart`}
          >
            <Icon name="cart-outline" size={18} color="#171717" style={{ marginRight: 8 }} />
            <Text style={styles.dualBuyBtnText}>Add to cart</Text>
          </TouchableOpacity>
        )}
      </View>
      {/* 4. Return & Open Box Terms Bottom Sheet */}
      <Modal
        visible={returnPolicySheetVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setReturnPolicySheetVisible(false)}
      >
        <View style={styles.sheetBackdrop}>
          <TouchableOpacity
            style={styles.sheetDismissArea}
            activeOpacity={1}
            onPress={() => setReturnPolicySheetVisible(false)}
          />
          <View style={[styles.sheetCard, { paddingBottom: Math.max(insets.bottom, 20) }]}>
            <View style={styles.sheetHandle} />
            <View style={styles.sheetHeaderRow}>
              <Text style={styles.sheetTitle}>Returns &amp; Delivery Terms</Text>
              <TouchableOpacity
                onPress={() => setReturnPolicySheetVisible(false)}
                style={styles.sheetCloseBtn}
                accessibilityRole="button"
                accessibilityLabel="Close terms and conditions"
              >
                <Icon name="close" size={20} color="#374151" />
              </TouchableOpacity>
            </View>

            <View style={styles.sheetBody}>
              <View style={styles.sheetPolicyBox}>
                <Icon
                  name={isReturnable ? 'refresh-circle-outline' : 'alert-circle-outline'}
                  size={20}
                  color={isReturnable ? '#0C831F' : '#DC2626'}
                  style={{ marginRight: 10, marginTop: 1 }}
                />
                <View style={{ flex: 1 }}>
                  <Text style={styles.sheetPolicyHeading}>
                    {isReturnable ? 'Easy Return Policy' : 'Non-Returnable Product'}
                  </Text>
                  <Text style={styles.sheetPolicyText}>
                    {isReturnable
                      ? 'Eligible products can be returned if unused, unopened, and in original packaging. A flat ₹7 return pickup and processing fee will be deducted from the paid amount, and the remaining balance will be refunded.'
                      : 'This product (such as fresh food or perishable items) is non-returnable after delivery. Refunds or replacements are only provided if a damaged, expired, or wrong item is delivered.'}
                  </Text>
                </View>
              </View>

              {isOpenBoxEnabled && (
                <View style={styles.sheetPolicyBox}>
                  <Icon name="cube-outline" size={20} color="#0C831F" style={{ marginRight: 10, marginTop: 1 }} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.sheetPolicyHeading}>Open Box Delivery Enabled</Text>
                    <Text style={styles.sheetPolicyText}>
                      You can inspect the outer package and verify the item condition in front of our delivery partner before accepting the order.
                    </Text>
                  </View>
                </View>
              )}
            </View>

            <TouchableOpacity
              activeOpacity={0.85}
              onPress={() => setReturnPolicySheetVisible(false)}
              style={styles.sheetConfirmBtn}
            >
              <Text style={styles.sheetConfirmText}>Got it</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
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
  headerBackBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center'
  },
  headerSearchPill: {
    flex: 1,
    height: 38,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#D1D5DB',
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    marginHorizontal: 8
  },
  headerSearchPlaceholder: {
    fontSize: 13,
    color: '#6B7280',
    fontWeight: '500'
  },
  heroFullWidthWrap: {
    backgroundColor: '#F8F9FA',
    position: 'relative',
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center'
  },
  heroFullImage: {
    width: '100%',
    height: '100%'
  },
  heroFloatingActions: {
    position: 'absolute',
    top: 12,
    right: 12,
    gap: 10,
    zIndex: 4
  },
  heroFloatingBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 2
  },
  heroRatingPill: {
    position: 'absolute',
    bottom: 12,
    left: 12,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.94)',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
    zIndex: 4
  },
  heroRatingText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#171717'
  },
  heroRatingDivider: {
    fontSize: 11,
    color: '#D1D5DB',
    marginHorizontal: 4
  },
  heroRatingCount: {
    fontSize: 11,
    fontWeight: '600',
    color: '#4B5563'
  },
  carouselIndicatorBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 14,
    paddingTop: 8,
    backgroundColor: '#FFFFFF'
  },
  carouselSegment: {
    flex: 1,
    height: 2.5,
    borderRadius: 2,
    backgroundColor: '#E5E7EB'
  },
  carouselSegmentActive: {
    backgroundColor: '#171717'
  },
  mainSection: {
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 14,
    paddingTop: 14,
    paddingBottom: 12
  },
  quantityHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8
  },
  quantityLabelMuted: {
    fontSize: 13,
    color: '#4B5563',
    fontWeight: '500'
  },
  quantityLabelBold: {
    fontSize: 13,
    color: '#171717',
    fontWeight: '800'
  },
  hotDealPill: {
    alignSelf: 'flex-start',
    backgroundColor: '#15803D',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 5,
    marginTop: 6,
    marginBottom: 4
  },
  hotDealText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#FFFFFF'
  },
  discountArrowText: {
    fontSize: 19,
    fontWeight: '800',
    color: '#15803D',
    marginRight: 8
  },
  savingsBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ECFDF5',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    marginTop: 8
  },
  savingsBannerText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#15803D'
  },
  accordionCard: {
    marginTop: 14,
    marginBottom: 14
  },
  accordionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 6
  },
  accordionTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#171717'
  },
  accordionSub: {
    fontSize: 11.5,
    color: '#6B7280',
    marginTop: 1
  },
  deliveryCardBox: {
    marginTop: 6,
    backgroundColor: '#F9FAFB',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8
  },
  deliveryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8
  },
  deliveryRowIcon: {
    marginRight: 10
  },
  deliveryAddressText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
    color: '#171717'
  },
  deliveryBoldText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#171717'
  },
  deliverySubText: {
    fontSize: 11.5,
    color: '#6B7280',
    marginTop: 1
  },
  sectionDivider: {
    height: 8,
    backgroundColor: '#F3F4F6'
  },
  collapsibleSection: {
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 14,
    paddingVertical: 12
  },
  detailsBody: {
    marginTop: 8
  },
  reviewsHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8
  },
  reviewsHeaderBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F3F4F6',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6
  },
  reviewsBody: {
    marginTop: 10
  },
  reviewsSummaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: '#F9FAFB',
    padding: 12,
    borderRadius: 12
  },
  reviewsBigScoreBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10
  },
  reviewsBigScore: {
    fontSize: 22,
    fontWeight: '900',
    color: '#171717'
  },
  reviewsSummaryTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#171717'
  },
  reviewsSummarySub: {
    fontSize: 11.5,
    color: '#6B7280',
    marginTop: 2,
    lineHeight: 16
  },
  dualBottomBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#E5E7EB',
    paddingHorizontal: 14,
    paddingTop: 10,
    elevation: 8
  },
  dualBtnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10
  },
  dualAddBtn: {
    flex: 1,
    height: 46,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#D1D5DB',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center'
  },
  dualAddBtnText: {
    fontSize: 14,
    fontWeight: '800',
    color: '#171717'
  },
  dualStepper: {
    flex: 1,
    height: 46,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#D1D5DB',
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 10
  },
  dualStepperBtn: {
    padding: 6
  },
  dualStepperCount: {
    fontSize: 13,
    fontWeight: '800',
    color: '#171717'
  },
  dualBuyBtn: {
    flex: 1,
    height: 46,
    borderRadius: 12,
    backgroundColor: '#FFE500',
    alignItems: 'center',
    justifyContent: 'center'
  },
  singleCartBtn: {
    flexDirection: 'row',
    height: 46,
    borderRadius: 12,
    backgroundColor: '#FFE500',
    alignItems: 'center',
    justifyContent: 'center'
  },
  dualBuyBtnText: {
    fontSize: 14,
    fontWeight: '900',
    color: '#171717'
  },
  scrollContent: {
    paddingHorizontal: 0,
    paddingTop: 0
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
  heroArrowBtn: {
    position: 'absolute',
    top: '50%',
    marginTop: -18,
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 3,
    elevation: 2
  },
  heroArrowLeft: {
    left: 10
  },
  heroArrowRight: {
    right: 10
  },
  heroArrowDisabled: {
    opacity: 0.35
  },
  heroDotsRow: {
    position: 'absolute',
    bottom: 10,
    left: 0,
    right: 0,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
    zIndex: 3
  },
  heroDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: 'rgba(255, 255, 255, 0.55)'
  },
  heroDotActive: {
    width: 16,
    backgroundColor: '#FFE500'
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
  matchUnavailableAlert: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: '#FEF3C7',
    borderColor: '#F59E0B',
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    marginBottom: 12
  },
  matchUnavailableAlertText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
    color: '#92400E',
    lineHeight: 16.5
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
    color: 'rgba(17, 24, 39, 0.85)'
  },
  originalPriceVal: {
    fontSize: 13,
    fontWeight: '500',
    color: '#6B7280',
    opacity: 0.45,
    textDecorationLine: 'line-through',
    marginLeft: 8
  },
  colorSection: {
    marginBottom: 14
  },
  colorRailContent: {
    gap: 10,
    paddingTop: 2,
    paddingBottom: 2
  },
  colorCardOuter: {
    width: 68,
    alignItems: 'center'
  },
  colorThumbCard: {
    width: 64,
    height: 70,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    padding: 5,
    alignItems: 'center',
    justifyContent: 'center'
  },
  colorThumbCardInactive: {
    borderWidth: 1,
    borderColor: '#E5E7EB'
  },
  colorThumbCardActive: {
    borderWidth: 1.8,
    borderColor: '#171717'
  },
  colorThumbImage: {
    width: '100%',
    height: '100%'
  },
  colorNameLabel: {
    fontSize: 10.5,
    fontWeight: '600',
    color: 'rgba(0, 0, 0, 0.58)',
    marginTop: 5,
    textAlign: 'center'
  },
  colorNameLabelActive: {
    fontWeight: '800',
    color: '#171717'
  },
  variantSection: {
    marginTop: 12
  },
  variantHeading: {
    fontSize: 11,
    fontWeight: '700',
    color: '#6B7280',
    marginBottom: 6
  },
  variantTray: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    backgroundColor: '#F3F4F6',
    borderRadius: 10,
    padding: 6
  },
  variantBox: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
    borderWidth: 0,
    alignItems: 'center',
    justifyContent: 'center'
  },
  variantBoxInactive: {
    backgroundColor: '#FFFFFF'
  },
  variantBoxActive: {
    backgroundColor: '#FFE500'
  },
  variantLabelText: {
    fontSize: 12,
    fontWeight: '700'
  },
  variantLabelTextInactive: {
    color: 'rgba(0, 0, 0, 0.55)'
  },
  variantLabelTextActive: {
    color: 'rgba(0, 0, 0, 0.78)'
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
    paddingHorizontal: 12,
    paddingTop: 14,
    paddingBottom: 16
  },
  similarLoadMoreWrap: {
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center'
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
  },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    justifyContent: 'flex-end'
  },
  sheetDismissArea: {
    flex: 1
  },
  sheetCard: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingHorizontal: 18,
    paddingTop: 10
  },
  sheetHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#D1D5DB',
    alignSelf: 'center',
    marginBottom: 12
  },
  sheetHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14
  },
  sheetTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#171717'
  },
  sheetCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center'
  },
  sheetBody: {
    gap: 12,
    marginBottom: 16
  },
  sheetPolicyBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: '#F9FAFB',
    borderRadius: 12,
    padding: 12
  },
  sheetPolicyHeading: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#171717',
    marginBottom: 4
  },
  sheetPolicyText: {
    fontSize: 12.5,
    lineHeight: 18,
    color: '#4B5563'
  },
  sheetConfirmBtn: {
    height: 46,
    borderRadius: 12,
    backgroundColor: '#FFE500',
    alignItems: 'center',
    justifyContent: 'center'
  },
  sheetConfirmText: {
    fontSize: 14,
    fontWeight: '900',
    color: '#171717'
  },
  reviewsList: {
    marginTop: 12,
    gap: 10
  },
  reviewItemCard: {
    backgroundColor: '#F9FAFB',
    borderRadius: 10,
    padding: 10
  },
  reviewItemTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 4
  },
  reviewItemBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#15803D',
    borderRadius: 5,
    paddingHorizontal: 6,
    paddingVertical: 2
  },
  reviewItemBadgeText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#FFFFFF'
  },
  reviewItemAuthor: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#171717',
    flex: 1
  },
  reviewItemComment: {
    fontSize: 12.5,
    color: '#374151',
    lineHeight: 18
  }
});

export default ProductDetailScreen;
