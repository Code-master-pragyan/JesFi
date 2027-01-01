import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  Dimensions,
  Image,
  Platform,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  ViewStyle
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BRAND_COLORS } from '../../design-system/theme/colors';
import { Icon, IconName } from '../../design-system/components/Navigation/Icon';
import { BackButton } from '../../design-system/components/Navigation/BackButton';
import { optimizeCloudinaryImageUrl } from '../../utils/mediaUrl';
import {
  ShopItemData,
  shopDiscoveryService,
  isShopOpenNow,
  isValidCoordinate
} from '../../services/shopDiscoveryService';
import {
  productDiscoveryService,
  ShopProductItem,
  ProductSortOption
} from '../../services/productDiscoveryService';
import { isCancellationError } from '../../services/api';
import {
  DEFAULT_SEARCH_DEBOUNCE_MS,
  createRequestChannel,
  mergePaginatedProducts
} from '../search/searchRequestController';
import { CompactProductCard } from '../home/components/CompactProductCard';
import { FloatingCartBar } from '../cart/components/FloatingCartBar';
import { CartShopContext } from '../../services/cartStorageService';

export interface ShopStorefrontScreenProps {
  shopId: string;
  initialShop?: ShopItemData | null;
  coords?: { lat: number; lng: number } | null;
  cartQuantities?: Record<string, number>;
  cartCount?: number;
  cartSubtotal?: number;
  cartShop?: CartShopContext | null;
  wishlistIds?: string[];
  onAddToCart?: (product: any) => void;
  onIncrement?: (product: any) => void;
  onDecrement?: (product: any) => void;
  onToggleWishlist?: (product: any) => void;
  onBack?: () => void;
  onViewCart?: () => void;
  onPressProduct?: (product: any) => void;
  isVisible?: boolean;
  isModalOpen?: boolean;
  style?: ViewStyle;
}

/**
 * Resolves appropriate icon for a shop category.
 */
function getCategoryIcon(category?: string): IconName {
  const norm = (category || '').toLowerCase();
  if (norm.includes('vegetable') || norm.includes('fruit')) return 'nutrition-outline';
  if (norm.includes('dairy') || norm.includes('sweet')) return 'egg-outline';
  if (norm.includes('bakery') || norm.includes('confectionery')) return 'restaurant-outline';
  if (norm.includes('meat') || norm.includes('fish') || norm.includes('chicken')) return 'restaurant-outline';
  if (norm.includes('pharmacy') || norm.includes('medical')) return 'medkit-outline';
  return 'storefront-outline';
}

/**
 * Format operating hours into a user-friendly string.
 */
function formatOperatingHours(hours?: any): string {
  if (!hours) return 'Daily 8:00 AM – 9:30 PM';
  if (hours.opensAt && hours.closesAt) {
    return `${hours.opensAt} – ${hours.closesAt}`;
  }
  return 'Daily schedule';
}

/**
 * Stage 3.3.2E & Phase 3 — Dedicated Shop Storefront Screen
 * 
 * Features:
 * 1. Compact, modern shop header displaying store name, category, distance, and open/closed status.
 * 2. In-store search and category filter rail strictly scoped to this shop.
 * 3. 3-column product grid utilizing reusable `CompactProductCard`.
 * 4. Multi-store cart integration respecting single-shop order rules and quantity steppers.
 * 5. Resilient error, offline, empty, and loading states.
 */
export const ShopStorefrontScreen: React.FC<ShopStorefrontScreenProps> = ({
  shopId,
  initialShop = null,
  coords = null,
  cartQuantities = {},
  cartCount = 0,
  cartSubtotal = 0,
  cartShop = null,
  wishlistIds = [],
  onAddToCart,
  onIncrement,
  onDecrement,
  onToggleWishlist,
  onBack,
  onViewCart,
  onPressProduct,
  isVisible = true,
  isModalOpen = false,
  style
}) => {
  const insets = useSafeAreaInsets();
  const screenWidth = Dimensions.get('window').width;

  // Responsive 3-column card width calculation
  // Total container padding = 12 * 2 = 24; 2 column gaps = 8 * 2 = 16. Total overhead = 40px.
  const columnWidth = Math.floor((screenWidth - 24 - 16) / 3);

  // Shop details & status
  const [shop, setShop] = useState<ShopItemData | null>(initialShop);
  const [isShopLoading, setIsShopLoading] = useState<boolean>(!initialShop);

  // Products & filter state
  const [categories, setCategories] = useState<string[]>(['All']);
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedSort, setSelectedSort] = useState<ProductSortOption>('name_asc');
  const [products, setProducts] = useState<ShopProductItem[]>([]);
  const [isLoadingProducts, setIsLoadingProducts] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Pagination state
  const [page, setPage] = useState<number>(1);
  const [totalPages, setTotalPages] = useState<number>(1);
  const [isLoadingMore, setIsLoadingMore] = useState<boolean>(false);

  const STOREFRONT_SEARCH_DEBOUNCE_MS = DEFAULT_SEARCH_DEBOUNCE_MS;
  const storefrontChannelRef = useRef(createRequestChannel());
  const paginationChannelRef = useRef(createRequestChannel());
  const searchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isLoadingMoreRef = useRef<boolean>(false);
  const hasMountedFiltersRef = useRef<boolean>(false);
  const prevSearchQueryRef = useRef<string>(searchQuery);
  const isMountedRef = useRef<boolean>(true);
  const scrollRef = useRef<ScrollView>(null);
  const lastScrollYRef = useRef<number>(0);
  const wasVisibleRef = useRef<boolean>(isVisible);

  useEffect(() => {
    if (isVisible && !wasVisibleRef.current && lastScrollYRef.current > 0) {
      const targetY = lastScrollYRef.current;
      requestAnimationFrame(() => {
        scrollRef.current?.scrollTo({ y: targetY, animated: false });
      });
    }
    wasVisibleRef.current = isVisible;
  }, [isVisible]);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (searchDebounceRef.current) {
        clearTimeout(searchDebounceRef.current);
        searchDebounceRef.current = null;
      }
      storefrontChannelRef.current.dispose();
      paginationChannelRef.current.dispose();
    };
  }, []);

  // Hardware Back Button Integration (Android)
  useEffect(() => {
    const handleHardwareBack = () => {
      if (!isVisible || isModalOpen) return false;
      if (onBack) {
        onBack();
        return true;
      }
      return false;
    };
    const subscription = BackHandler.addEventListener('hardwareBackPress', handleHardwareBack);
    return () => subscription.remove();
  }, [isVisible, isModalOpen, onBack]);

  // Fetch Authoritative Shop Details
  const loadShopDetails = useCallback(async () => {
    if (!shopId) return;
    try {
      const lat = coords?.lat ?? null;
      const lng = coords?.lng ?? null;
      const fetchedShop = await shopDiscoveryService.getShopById(shopId, lat, lng);
      if (isMountedRef.current && fetchedShop) {
        setShop(fetchedShop);
      }
    } catch (err: any) {
      console.warn('[ShopStorefront] Failed to load shop details:', err.message);
      // Fallback: If initialShop was provided, keep it
      if (!shop && initialShop) {
        setShop(initialShop);
      }
    } finally {
      if (isMountedRef.current) {
        setIsShopLoading(false);
      }
    }
  }, [shopId, coords, initialShop, shop]);

  // Fetch Shop Categories
  const loadCategories = useCallback(async () => {
    if (!shopId) return;
    try {
      const cats = await productDiscoveryService.getShopCategories(shopId, shop?.town?.id);
      if (isMountedRef.current && Array.isArray(cats) && cats.length > 0) {
        setCategories(cats);
      }
    } catch (err) {
      console.warn('[ShopStorefront] Failed to load shop categories:', err);
    }
  }, [shopId, shop?.town?.id]);

  // Fetch Shop Products
  const loadProducts = useCallback(async (
    isFresh = true,
    targetPage = 1,
    overrideSearch?: string
  ) => {
    if (!shopId) return;

    const effectiveSearch = overrideSearch !== undefined ? overrideSearch : searchQuery;

    if (isFresh) {
      paginationChannelRef.current.cancel();
      isLoadingMoreRef.current = false;
      setIsLoadingMore(false);
      setIsLoadingProducts(true);
      setErrorMessage(null);
      setPage(1);
    } else {
      if (isLoadingMoreRef.current) return;
      isLoadingMoreRef.current = true;
      setIsLoadingMore(true);
    }

    const channel = isFresh ? storefrontChannelRef.current : paginationChannelRef.current;
    const attempt = channel.begin();

    try {
      const response = await productDiscoveryService.getShopProducts({
        shopId,
        townId: shop?.town?.id,
        category: selectedCategory,
        search: effectiveSearch,
        sort: selectedSort,
        lat: coords?.lat ?? null,
        lng: coords?.lng ?? null,
        page: targetPage,
        limit: 10,
        signal: attempt.signal
      });

      if (!isMountedRef.current || !channel.isCurrent(attempt.requestId, attempt.signal)) return;

      const incoming = response.products || [];
      if (isFresh) {
        setProducts(mergePaginatedProducts([], incoming, true));
      } else {
        setProducts(prev => mergePaginatedProducts(prev, incoming, false));
      }
      setPage(response.page || targetPage);
      setTotalPages(response.totalPages || 1);
    } catch (err: any) {
      if (isCancellationError(err) || attempt.signal.aborted) {
        return;
      }
      if (isMountedRef.current && channel.isCurrent(attempt.requestId, attempt.signal)) {
        if (isFresh) {
          setErrorMessage(err.message || 'Unable to load products from this store.');
        }
      }
    } finally {
      if (!isFresh && channel.isCurrent(attempt.requestId, attempt.signal)) {
        isLoadingMoreRef.current = false;
      }
      if (isMountedRef.current && channel.isCurrent(attempt.requestId, attempt.signal)) {
        if (isFresh) {
          setIsLoadingProducts(false);
          setIsRefreshing(false);
        } else {
          setIsLoadingMore(false);
        }
      }
    }
  }, [shopId, shop?.town?.id, selectedCategory, searchQuery, selectedSort, coords]);

  // Initial load & shop context change reset
  useEffect(() => {
    storefrontChannelRef.current.cancel();
    paginationChannelRef.current.cancel();
    isLoadingMoreRef.current = false;
    setProducts([]);
    setPage(1);
    setTotalPages(1);
    setErrorMessage(null);
    loadShopDetails();
    loadCategories();
  }, [shopId]);

  // Cancel stale in-flight storefront loads if town changes
  useEffect(() => {
    setPage(1);
    paginationChannelRef.current.cancel();
    isLoadingMoreRef.current = false;
  }, [shop?.town?.id]);

  // Product reload on filter/query change (~300ms debounce when searchQuery changes by typing)
  useEffect(() => {
    if (searchDebounceRef.current) {
      clearTimeout(searchDebounceRef.current);
      searchDebounceRef.current = null;
    }

    const searchChanged = prevSearchQueryRef.current !== searchQuery;
    prevSearchQueryRef.current = searchQuery;

    if (!hasMountedFiltersRef.current) {
      hasMountedFiltersRef.current = true;
      loadProducts(true, 1);
      return;
    }

    if (searchChanged && searchQuery.trim().length > 0) {
      searchDebounceRef.current = setTimeout(() => {
        searchDebounceRef.current = null;
        loadProducts(true, 1);
      }, STOREFRONT_SEARCH_DEBOUNCE_MS);
    } else {
      loadProducts(true, 1);
    }

    return () => {
      if (searchDebounceRef.current) {
        clearTimeout(searchDebounceRef.current);
        searchDebounceRef.current = null;
      }
    };
  }, [shopId, selectedCategory, searchQuery, selectedSort, loadProducts]);

  // Pull-to-refresh
  const handleRefresh = async () => {
    setIsRefreshing(true);
    await Promise.all([
      loadShopDetails(),
      loadCategories(),
      loadProducts(true, 1)
    ]);
  };

  // Pagination: load next page
  const handleLoadMore = () => {
    if (page < totalPages && !isLoadingMore && !isLoadingMoreRef.current && !isLoadingProducts) {
      loadProducts(false, page + 1);
    }
  };

  // Compute store open status
  const isShopClosed = Boolean(
    shop && (
      shop.isActive === false ||
      shop.isAcceptingOrders === false ||
      !isShopOpenNow(shop.operatingHours)
    )
  );

  const shopCategoryIcon = getCategoryIcon(shop?.category);

  return (
    <View style={[styles.rootContainer, { paddingTop: insets.top }, style]}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />

      {/* 1. Header Navigation Bar */}
      <View style={styles.navBar}>
        <TouchableOpacity
          onPress={onBack}
          activeOpacity={0.7}
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          style={styles.backButton}
          accessibilityRole="button"
          accessibilityLabel="Back to home"
        >
          <Icon name="chevron-back" size={24} color={BRAND_COLORS.charcoal} />
        </TouchableOpacity>

        <View style={styles.navTitleContainer}>
          <Text style={styles.navTitle} numberOfLines={1}>
            {shop?.name || 'Shop Storefront'}
          </Text>
          {Boolean(shop?.category) && (
            <Text style={styles.navSubtitle} numberOfLines={1}>
              {shop?.category}
              {typeof shop?.distanceKm === 'number' ? ` · ${shop.distanceKm.toFixed(1)} km away` : ''}
            </Text>
          )}
        </View>

        {/* Quick Cart Shortcut Icon in Nav Bar */}
        {cartCount > 0 && (
          <TouchableOpacity
            onPress={onViewCart}
            activeOpacity={0.7}
            style={styles.cartShortcutBtn}
            accessibilityRole="button"
            accessibilityLabel={`Cart with ${cartCount} items`}
          >
            <Icon name="cart-outline" size={22} color={BRAND_COLORS.charcoal} />
            <View style={styles.cartBadge}>
              <Text style={styles.cartBadgeText}>{cartCount}</Text>
            </View>
          </TouchableOpacity>
        )}
      </View>

      <ScrollView
        ref={scrollRef}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: cartCount > 0 ? insets.bottom + 80 : insets.bottom + 30 }
        ]}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={handleRefresh}
            colors={[BRAND_COLORS.red, '#FFE500']}
            tintColor={BRAND_COLORS.red}
          />
        }
        onScroll={({ nativeEvent }) => {
          const { layoutMeasurement, contentOffset, contentSize } = nativeEvent;
          if (isVisible && contentOffset && Number.isFinite(contentOffset.y)) {
            lastScrollYRef.current = contentOffset.y;
          }
          const isCloseToBottom = layoutMeasurement.height + contentOffset.y >= contentSize.height - 100;
          if (isCloseToBottom) {
            handleLoadMore();
          }
        }}
        scrollEventThrottle={32}
      >
        {/* 2. Shop Identity Card */}
        <View style={styles.shopCard}>
          <View style={styles.shopTopRow}>
            {/* Store Avatar */}
            <View style={styles.shopAvatar}>
              {(shop?.imageUrl || shop?.image || (shop as any)?.logo) ? (
                <Image
                  source={{ uri: optimizeCloudinaryImageUrl(shop?.imageUrl || shop?.image || (shop as any)?.logo, 360) }}
                  style={{ width: '100%', height: '100%', borderRadius: 14 }}
                  resizeMode="cover"
                />
              ) : (
                <Icon name={shopCategoryIcon} size={28} color={BRAND_COLORS.charcoal} />
              )}
            </View>

            {/* Store Information */}
            <View style={styles.shopInfo}>
              <Text style={styles.shopName} numberOfLines={2}>
                {shop?.name || 'Store'}
              </Text>

              <View style={styles.shopMetaRow}>
                <Text style={styles.shopCategoryText}>{shop?.category || 'Retail Store'}</Text>
                {typeof shop?.distanceKm === 'number' && (
                  <>
                    <Text style={styles.dotSeparator}>·</Text>
                    <Icon name="location-outline" size={11} color="#6B7280" style={{ marginRight: 2 }} />
                    <Text style={styles.shopDistanceText}>{shop.distanceKm.toFixed(1)} km away</Text>
                  </>
                )}
              </View>

              {Boolean(shop?.address) && (
                <Text style={styles.shopAddressText} numberOfLines={1}>
                  {shop?.address}
                </Text>
              )}
            </View>
          </View>

          {/* Badges Row: Open Status, Delivery Speed, Hours */}
          <View style={styles.badgesRow}>
            <View style={[styles.statusBadge, isShopClosed ? styles.statusClosed : styles.statusOpen]}>
              <View style={[styles.statusDot, isShopClosed ? styles.dotClosed : styles.dotOpen]} />
              <Text style={[styles.statusText, isShopClosed ? styles.textClosed : styles.textOpen]}>
                {isShopClosed ? 'Closed' : 'Open Now'}
              </Text>
            </View>

            <View style={styles.infoBadge}>
              <Icon name="flash-outline" size={11} color="#D97706" style={{ marginRight: 3 }} />
              <Text style={styles.infoBadgeText}>15-25 mins</Text>
            </View>

            <View style={styles.infoBadge}>
              <Icon name="time-outline" size={11} color="#4B5563" style={{ marginRight: 3 }} />
              <Text style={styles.infoBadgeText}>{formatOperatingHours(shop?.operatingHours)}</Text>
            </View>
          </View>

          {/* Closed Warning Notice */}
          {isShopClosed && (
            <View style={styles.closedNotice}>
              <Icon name="alert-circle-outline" size={15} color="#DC2626" style={{ marginRight: 6 }} />
              <Text style={styles.closedNoticeText}>
                {shop?.isActive === false
                  ? 'This store is currently not active.'
                  : 'Store is currently closed. You can browse products, but placing orders is temporarily paused.'}
              </Text>
            </View>
          )}
        </View>

        {/* 3. In-Store Search Bar */}
        <View style={styles.searchContainer}>
          <View style={styles.searchBar}>
            <Icon name="search-outline" size={16} color="#9CA3AF" style={{ marginRight: 8 }} />
            <TextInput
              style={styles.searchInput}
              placeholder={`Search in ${shop?.name || 'this store'}...`}
              placeholderTextColor="#9CA3AF"
              value={searchQuery}
              onChangeText={setSearchQuery}
              onSubmitEditing={() => {
                if (searchDebounceRef.current) {
                  clearTimeout(searchDebounceRef.current);
                  searchDebounceRef.current = null;
                }
                loadProducts(true, 1, searchQuery);
              }}
              returnKeyType="search"
              clearButtonMode="while-editing"
            />
            {Boolean(searchQuery) && (
              <TouchableOpacity
                onPress={() => {
                  if (searchDebounceRef.current) {
                    clearTimeout(searchDebounceRef.current);
                    searchDebounceRef.current = null;
                  }
                  storefrontChannelRef.current.cancel();
                  paginationChannelRef.current.cancel();
                  setSearchQuery('');
                }}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Icon name="close-circle" size={16} color="#9CA3AF" />
              </TouchableOpacity>
            )}
          </View>
        </View>

        {/* 4. Category Filter Rail */}
        {categories.length > 1 && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.categoriesRail}
          >
            {categories.map((cat) => {
              const isActive = selectedCategory === cat;
              return (
                <TouchableOpacity
                  key={`cat-${cat}`}
                  activeOpacity={0.75}
                  onPress={() => setSelectedCategory(cat)}
                  style={[styles.categoryChip, isActive && styles.categoryChipActive]}
                  accessibilityRole="button"
                  accessibilityLabel={`Filter by ${cat}`}
                >
                  <Text style={[styles.categoryChipText, isActive && styles.categoryChipTextActive]}>
                    {cat}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        )}

        {/* 5. Sort & Product Count Header */}
        <View style={styles.catalogueHeader}>
          <Text style={styles.catalogueTitle}>
            {selectedCategory === 'All' ? 'All Products' : selectedCategory}
            <Text style={styles.catalogueCount}> ({products.length})</Text>
          </Text>

          <View style={styles.sortContainer}>
            <TouchableOpacity
              onPress={() => {
                const nextSort: ProductSortOption =
                  selectedSort === 'name_asc'
                    ? 'price_asc'
                    : selectedSort === 'price_asc'
                    ? 'price_desc'
                    : 'name_asc';
                setSelectedSort(nextSort);
              }}
              style={styles.sortBtn}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={`Sort by: ${selectedSort}`}
            >
              <Icon name="swap-vertical" size={12} color="#4B5563" style={{ marginRight: 4 }} />
              <Text style={styles.sortText}>
                {selectedSort === 'price_asc'
                  ? 'Price: Low'
                  : selectedSort === 'price_desc'
                  ? 'Price: High'
                  : 'Name'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* 6. Product Catalogue Grid (3 Columns) */}
        {isLoadingProducts ? (
          <View style={styles.skeletonGrid}>
            {[1, 2, 3, 4, 5, 6].map(i => (
              <View key={`skeleton-${i}`} style={[styles.skeletonCard, { width: columnWidth }]}>
                <View style={styles.skeletonImage} />
                <View style={styles.skeletonLineShort} />
                <View style={styles.skeletonLinePrice} />
                <View style={styles.skeletonLineTitle} />
              </View>
            ))}
          </View>
        ) : errorMessage ? (
          <View style={styles.errorContainer}>
            <Icon name="cloud-offline-outline" size={36} color="#DC2626" />
            <Text style={styles.errorTitle}>Catalogue Unavailable</Text>
            <Text style={styles.errorMessage}>{errorMessage}</Text>
            <TouchableOpacity
              activeOpacity={0.8}
              onPress={() => loadProducts(true, 1)}
              style={styles.retryBtn}
            >
              <Text style={styles.retryBtnText}>Retry</Text>
            </TouchableOpacity>
          </View>
        ) : products.length === 0 ? (
          <View style={styles.emptyContainer}>
            <Icon name="basket-outline" size={42} color="#9CA3AF" />
            <Text style={styles.emptyTitle}>No Products Found</Text>
            <Text style={styles.emptyMessage}>
              {searchQuery
                ? `No products matching "${searchQuery}" in this store.`
                : selectedCategory !== 'All'
                ? `No products found in the "${selectedCategory}" category.`
                : 'This store has not published any products yet.'}
            </Text>
            {(searchQuery || selectedCategory !== 'All') && (
              <TouchableOpacity
                activeOpacity={0.8}
                onPress={() => {
                  setSearchQuery('');
                  setSelectedCategory('All');
                }}
                style={styles.clearFilterBtn}
              >
                <Text style={styles.clearFilterText}>Clear Filters</Text>
              </TouchableOpacity>
            )}
          </View>
        ) : (
          <View style={styles.gridContainer}>
            {products.map((product, idx) => {
              const pid = product.id || product._id || `product-${idx}`;
              const qty = cartQuantities[pid] || 0;
              const isWishlisted = wishlistIds.includes(String(pid));

              const deliveryTime = product.deliveryEstimate || product.deliveryTime || (
                typeof shop?.distanceKm === 'number'
                  ? (shop.distanceKm < 1.5 ? '10 mins' : shop.distanceKm < 3.0 ? '12 mins' : shop.distanceKm < 5.0 ? '15 mins' : `${Math.round(shop.distanceKm * 4 + 6)} mins`)
                  : '10 mins'
              );

              return (
                <View
                  key={`storefront-prod-${pid}`}
                  style={[styles.gridCell, { width: columnWidth }]}
                >
                  <CompactProductCard
                    product={{
                      ...product,
                      shop: {
                        id: shop?.id || shop?._id || shopId,
                        name: shop?.name || '',
                        category: shop?.category || ''
                      }
                    }}
                    quantityInCart={qty}
                    isWishlisted={isWishlisted}
                    onAddToCart={onAddToCart}
                    onIncrement={onIncrement}
                    onDecrement={onDecrement}
                    onPress={onPressProduct}
                    onToggleWishlist={onToggleWishlist}
                    deliveryEstimate={deliveryTime}
                    rating={product.rating}
                    reviewCount={product.reviewCount || product.ratingCount}
                  />
                </View>
              );
            })}
          </View>
        )}

        {/* Pagination Loader */}
        {isLoadingMore && (
          <View style={styles.paginationLoader}>
            <ActivityIndicator size="small" color={BRAND_COLORS.red} />
            <Text style={styles.paginationText}>Loading more products...</Text>
          </View>
        )}
      </ScrollView>

      {/* 7. Bottom Floating Cart Bar */}
      {cartCount > 0 && (
        <FloatingCartBar
          cartCount={cartCount}
          subtotal={cartSubtotal}
          shop={cartShop || (shop ? { id: (shop.id || shop._id || '') as string, name: (shop.name || '') as string, category: shop.category } : null)}
          onViewCart={onViewCart || (() => {})}
          style={{ bottom: Math.max(insets.bottom, 12) }}
        />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  rootContainer: {
    flex: 1,
    backgroundColor: '#FFFFFF'
  },
  navBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    height: 52,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
    backgroundColor: '#FFFFFF',
    zIndex: 10
  },
  backButton: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 18
  },
  navTitleContainer: {
    flex: 1,
    marginLeft: 6,
    marginRight: 8
  },
  navTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#111827'
  },
  navSubtitle: {
    fontSize: 11,
    color: '#6B7280',
    marginTop: 1
  },
  cartShortcutBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative'
  },
  cartBadge: {
    position: 'absolute',
    top: 2,
    right: 2,
    backgroundColor: '#E52222',
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3
  },
  cartBadgeText: {
    color: '#FFFFFF',
    fontSize: 9.5,
    fontWeight: '800'
  },
  scrollContent: {
    paddingTop: 8
  },
  shopCard: {
    backgroundColor: '#F9FAFB',
    borderRadius: 14,
    marginHorizontal: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    marginBottom: 10
  },
  shopTopRow: {
    flexDirection: 'row',
    alignItems: 'center'
  },
  shopAvatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#FFF5B8',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10
  },
  shopInfo: {
    flex: 1
  },
  shopName: {
    fontSize: 16,
    fontWeight: '800',
    color: '#111827'
  },
  shopMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 2
  },
  shopCategoryText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#4B5563'
  },
  dotSeparator: {
    marginHorizontal: 4,
    color: '#9CA3AF'
  },
  shopDistanceText: {
    fontSize: 11.5,
    color: '#6B7280'
  },
  shopAddressText: {
    fontSize: 11,
    color: '#9CA3AF',
    marginTop: 2
  },
  badgesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 10,
    gap: 6
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6
  },
  statusOpen: {
    backgroundColor: '#DCFCE7'
  },
  statusClosed: {
    backgroundColor: '#FEE2E2'
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginRight: 5
  },
  dotOpen: {
    backgroundColor: '#16A34A'
  },
  dotClosed: {
    backgroundColor: '#DC2626'
  },
  statusText: {
    fontSize: 10.5,
    fontWeight: '700'
  },
  textOpen: {
    color: '#15803D'
  },
  textClosed: {
    color: '#B91C1C'
  },
  infoBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6
  },
  infoBadgeText: {
    fontSize: 10.5,
    fontWeight: '600',
    color: '#4B5563'
  },
  closedNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 8,
    padding: 8,
    marginTop: 10
  },
  closedNoticeText: {
    flex: 1,
    fontSize: 11,
    color: '#991B1B',
    lineHeight: 15
  },
  searchContainer: {
    paddingHorizontal: 12,
    marginBottom: 8
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F3F4F6',
    borderRadius: 10,
    paddingHorizontal: 10,
    height: 38
  },
  searchInput: {
    flex: 1,
    fontSize: 12.5,
    color: '#111827',
    paddingVertical: 0
  },
  categoriesRail: {
    paddingHorizontal: 12,
    paddingBottom: 8,
    gap: 6
  },
  categoryChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: '#F3F4F6',
    borderWidth: 1,
    borderColor: '#E5E7EB'
  },
  categoryChipActive: {
    backgroundColor: BRAND_COLORS.yellow,
    borderColor: BRAND_COLORS.yellow
  },
  categoryChipText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#4B5563'
  },
  categoryChipTextActive: {
    color: '#FFFFFF',
    fontWeight: '800'
  },
  catalogueHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    marginTop: 4,
    marginBottom: 8
  },
  catalogueTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: '#111827'
  },
  catalogueCount: {
    fontSize: 12,
    fontWeight: '600',
    color: '#9CA3AF'
  },
  sortContainer: {
    flexDirection: 'row',
    alignItems: 'center'
  },
  sortBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F9FAFB',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6
  },
  sortText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#4B5563'
  },
  gridContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 12,
    gap: 8,
    width: '100%'
  },
  gridCell: {
    // Width set dynamically in JSX (columnWidth)
  },
  skeletonGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 12,
    gap: 8
  },
  skeletonCard: {
    backgroundColor: '#F9FAFB',
    borderRadius: 12,
    padding: 6,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    marginBottom: 8
  },
  skeletonImage: {
    width: '100%',
    height: 85,
    borderRadius: 8,
    backgroundColor: '#E5E7EB'
  },
  skeletonLineShort: {
    width: '50%',
    height: 12,
    borderRadius: 4,
    backgroundColor: '#E5E7EB',
    marginTop: 6
  },
  skeletonLinePrice: {
    width: '40%',
    height: 14,
    borderRadius: 4,
    backgroundColor: '#E5E7EB',
    marginTop: 4
  },
  skeletonLineTitle: {
    width: '90%',
    height: 18,
    borderRadius: 4,
    backgroundColor: '#E5E7EB',
    marginTop: 4
  },
  errorContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: 30,
    backgroundColor: '#FEF2F2',
    borderRadius: 12,
    marginHorizontal: 12,
    marginTop: 10
  },
  errorTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#991B1B',
    marginTop: 8
  },
  errorMessage: {
    fontSize: 12,
    color: '#B91C1C',
    textAlign: 'center',
    marginTop: 4,
    marginBottom: 14
  },
  retryBtn: {
    backgroundColor: '#DC2626',
    paddingHorizontal: 16,
    paddingVertical: 7,
    borderRadius: 8
  },
  retryBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700'
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: 36,
    marginHorizontal: 12
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#374151',
    marginTop: 10
  },
  emptyMessage: {
    fontSize: 12,
    color: '#6B7280',
    textAlign: 'center',
    marginTop: 4,
    lineHeight: 17
  },
  clearFilterBtn: {
    marginTop: 12,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#111827'
  },
  clearFilterText: {
    color: '#FFE500',
    fontSize: 12,
    fontWeight: '800'
  },
  paginationLoader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    gap: 6
  },
  paginationText: {
    fontSize: 11.5,
    color: '#6B7280',
    fontWeight: '600'
  }
});

export default ShopStorefrontScreen;
