import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  ActivityIndicator,
  Dimensions,
  Platform,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BRAND_COLORS } from '../../design-system/theme/colors';
import { Icon, IconName } from '../../design-system/components/Navigation/Icon';
import { HomeSearchBar } from '../home/components/HomeSearchBar';
import { CategoryRail, JESFI_DEFAULT_CATEGORIES, CategoryItem } from '../home/components/CategoryRail';
import { CompactProductCard } from '../home/components/CompactProductCard';
import { ProductSortControl } from '../home/components/ProductSortControl';
import { ProductSkeleton } from '../home/components/ProductSkeleton';
import { ProductEmptyState } from '../home/components/ProductEmptyState';
import { HomePullRefreshLoader } from '../home/components/HomePullRefreshLoader';
import { HomeBottomNavigation, HomeNavTab } from '../home/components/HomeBottomNavigation';
import { FloatingCartBar } from '../cart/components/FloatingCartBar';
import { CartShopContext } from '../../services/cartStorageService';
import {
  productDiscoveryService,
  ShopProductItem,
  ProductSortOption
} from '../../services/productDiscoveryService';
import { FIXED_BACKGROUND_COLOR } from '../home/HomeScreen';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const GRID_CARD_WIDTH = Math.floor((SCREEN_WIDTH - 24 - 16) / 3);
const TILE_CARD_WIDTH = Math.floor((SCREEN_WIDTH - 32 - 12) / 2);
const PAGE_SIZE = 10;

const CATEGORY_ACCENTS: Record<string, { bg: string; tint: string }> = {
  Food: { bg: '#FFF7ED', tint: '#EA580C' },
  Grocery: { bg: '#FEFCE8', tint: '#CA8A04' },
  Vegetables: { bg: '#F0FDF4', tint: '#16A34A' },
  'Fish And Meat': { bg: '#FEF2F2', tint: '#DC2626' },
  Fruits: { bg: '#FFF1F2', tint: '#E11D48' },
  Pharmacy: { bg: '#ECFEFF', tint: '#0891B2' },
  'Beauty & Fashion': { bg: '#FDF4FF', tint: '#C026D3' },
  Electronics: { bg: '#EFF6FF', tint: '#2563EB' },
  Furniture: { bg: '#FAF5FF', tint: '#7C3AED' },
  'Gift & Cake': { bg: '#FFF0F6', tint: '#DB2777' },
  Others: { bg: '#F3F4F6', tint: '#4B5563' }
};

function normalizeCategoryBucket(rawCategory?: string): string {
  const val = (rawCategory || '').trim();
  const lower = val.toLowerCase();
  if (!lower) return 'Grocery';
  if (lower.includes('fish') || lower.includes('meat')) return 'Fish And Meat';
  if (lower.includes('beauty') || lower.includes('fashion')) return 'Beauty & Fashion';
  if (lower.includes('vegetable')) return 'Vegetables';
  if (lower.includes('fruit')) return 'Fruits';
  if (lower.includes('pharma') || lower.includes('med') || lower.includes('health')) return 'Pharmacy';
  if (lower.includes('electronic')) return 'Electronics';
  if (lower.includes('furniture')) return 'Furniture';
  if (lower.includes('gift') || lower.includes('cake')) return 'Gift & Cake';
  if (lower === 'others' || lower === 'other' || lower === 'general') return 'Others';
  if (lower.includes('food') || lower.includes('snack') || lower.includes('bakery') || lower.includes('dairy')) return 'Food';
  if (lower.includes('grocery') || lower.includes('essential')) return 'Grocery';
  return val;
}

function getCategoryMeta(categoryId: string): CategoryItem {
  const found = JESFI_DEFAULT_CATEGORIES.find(
    (c) => c.id.toLowerCase() === categoryId.toLowerCase()
  );
  if (found) return found;
  return { id: categoryId, label: categoryId, icon: 'pricetag-outline' as IconName };
}

export interface CategoriesScreenProps {
  initialCategory?: string;
  locationLabel?: string;
  nearestTownName?: string;
  townId?: string;
  coords?: { lat: number; lng: number } | null;
  cartQuantities?: Record<string, number>;
  cartCount?: number;
  cartSubtotal?: number;
  cartShop?: CartShopContext | null;
  cartItems?: any[];
  wishlistIds?: string[];
  onAddToCart?: (product: any) => void;
  onIncrement?: (product: any) => void;
  onDecrement?: (product: any) => void;
  onPressProduct?: (product: any) => void;
  onToggleWishlist?: (product: any) => void;
  onViewCart?: () => void;
  onSearchPress?: () => void;
  onBack?: () => void;
  onTabChange?: (tab: HomeNavTab) => void;
  isVisible?: boolean;
}

/**
 * Dedicated JesFi Customer Categories Page
 *
 * Mirrors HomeScreen's stationary #FFF5B8 header gradient + crisp #FFFFFF catalog surface,
 * reusing HomeSearchBar, CategoryRail, CompactProductCard, ProductSortControl, ProductSkeleton,
 * ProductEmptyState, FloatingCartBar, and HomeBottomNavigation.
 */
export const CategoriesScreen: React.FC<CategoriesScreenProps> = ({
  initialCategory = 'All',
  locationLabel = 'Your Location',
  nearestTownName = '',
  townId,
  coords = null,
  cartQuantities = {},
  cartCount = 0,
  cartSubtotal = 0,
  cartShop = null,
  cartItems = [],
  wishlistIds = [],
  onAddToCart,
  onIncrement,
  onDecrement,
  onPressProduct,
  onToggleWishlist,
  onViewCart,
  onSearchPress,
  onBack,
  onTabChange,
  isVisible = true
}) => {
  const insets = useSafeAreaInsets();
  const topInset = Math.max(insets.top, Platform.OS === 'android' ? (StatusBar.currentHeight || 24) : 0);

  const [selectedCategory, setSelectedCategory] = useState<string>(initialCategory || 'All');
  const [sortOption, setSortOption] = useState<ProductSortOption>('distance_asc');
  const [products, setProducts] = useState<ShopProductItem[]>([]);
  const [page, setPage] = useState<number>(1);
  const [totalPages, setTotalPages] = useState<number>(1);
  const [totalCount, setTotalCount] = useState<number>(0);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isLoadingMore, setIsLoadingMore] = useState<boolean>(false);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const requestIdRef = useRef<number>(0);
  const inFlightRef = useRef<boolean>(false);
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
    if (initialCategory) {
      setSelectedCategory(initialCategory);
    }
  }, [initialCategory]);

  const loadCategoryProducts = useCallback(async (
    targetPage = 1,
    isFresh = true,
    bypassCache = false
  ) => {
    if (inFlightRef.current && !isFresh) {
      return;
    }
    inFlightRef.current = true;
    const reqId = ++requestIdRef.current;

    if (isFresh) {
      setIsLoading(true);
      setErrorMessage(null);
    } else {
      setIsLoadingMore(true);
    }

    try {
      const isAllMode = selectedCategory === 'All';
      const res = await productDiscoveryService.getShopProducts({
        townId,
        category: isAllMode ? undefined : selectedCategory,
        sort: isAllMode ? 'distance_asc' : sortOption,
        lat: coords?.lat ?? null,
        lng: coords?.lng ?? null,
        page: targetPage,
        limit: PAGE_SIZE,
        bypassCache
      });

      if (reqId !== requestIdRef.current) return;

      const incoming = res.products || [];
      if (isFresh) {
        setProducts(incoming);
      } else {
        setProducts((prev) => {
          const seen = new Set(prev.map((x) => String(x.id || x._id)));
          const next = incoming.filter((x) => !seen.has(String(x.id || x._id)));
          return [...prev, ...next];
        });
      }
      setPage(res.page || targetPage);
      setTotalPages(res.totalPages || 1);
      setTotalCount(res.total ?? incoming.length);
    } catch (err: any) {
      if (reqId === requestIdRef.current && isFresh) {
        setErrorMessage(err?.message || 'Unable to load category products.');
      }
    } finally {
      if (reqId === requestIdRef.current) {
        inFlightRef.current = false;
        setIsLoading(false);
        setIsLoadingMore(false);
        setIsRefreshing(false);
      }
    }
  }, [selectedCategory, sortOption, townId, coords?.lat, coords?.lng]);

  const hasLoadedRef = useRef<boolean>(false);
  const needsRefreshRef = useRef<boolean>(false);
  const lastLoadFnRef = useRef(loadCategoryProducts);

  useEffect(() => {
    const loaderChanged = lastLoadFnRef.current !== loadCategoryProducts;
    lastLoadFnRef.current = loadCategoryProducts;
    if (!isVisible) {
      if (loaderChanged || !hasLoadedRef.current) {
        needsRefreshRef.current = true;
      }
      return;
    }
    if (!hasLoadedRef.current || loaderChanged || needsRefreshRef.current) {
      hasLoadedRef.current = true;
      needsRefreshRef.current = false;
      loadCategoryProducts(1, true, false);
    }
  }, [loadCategoryProducts, isVisible]);

  const handleCategoryChange = (cat: string) => {
    setSelectedCategory(cat);
    setPage(1);
    lastScrollYRef.current = 0;
    scrollRef.current?.scrollTo({ y: 0, animated: true });
  };

  const handleRefresh = async () => {
    setIsRefreshing(true);
    productDiscoveryService.clearCache();
    await loadCategoryProducts(1, true, true);
  };

  const handleLoadMore = () => {
    if (isLoading || isLoadingMore || inFlightRef.current || page >= totalPages) {
      return;
    }
    loadCategoryProducts(page + 1, false, false);
  };

  const handleScroll = (event: any) => {
    const { layoutMeasurement, contentOffset, contentSize } = event.nativeEvent;
    if (contentOffset && Number.isFinite(contentOffset.y)) {
      lastScrollYRef.current = contentOffset.y;
    }
    const distanceFromBottom = contentSize.height - (layoutMeasurement.height + contentOffset.y);
    if (distanceFromBottom < 360) {
      handleLoadMore();
    }
  };

  // Group all fetched products by normalized official JesFi category when viewing 'All'
  const categoryDirectory = useMemo(() => {
    return JESFI_DEFAULT_CATEGORIES.filter((c) => c.id !== 'All');
  }, []);

  const groupedSections = useMemo(() => {
    if (selectedCategory !== 'All') return [];
    const map = new Map<string, ShopProductItem[]>();

    for (const item of products) {
      const bucket = normalizeCategoryBucket(item.category);
      if (!map.has(bucket)) map.set(bucket, []);
      map.get(bucket)!.push(item);
    }

    const ordered: { category: CategoryItem; items: ShopProductItem[] }[] = [];
    for (const cat of categoryDirectory) {
      const items = map.get(cat.id);
      if (items && items.length > 0) {
        ordered.push({ category: cat, items });
        map.delete(cat.id);
      }
    }
    for (const [extraName, items] of map.entries()) {
      if (items.length > 0) {
        ordered.push({ category: getCategoryMeta(extraName), items });
      }
    }
    return ordered;
  }, [products, selectedCategory, categoryDirectory]);

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const item of products) {
      const bucket = normalizeCategoryBucket(item.category);
      counts[bucket] = (counts[bucket] || 0) + 1;
    }
    return counts;
  }, [products]);

  const activeMeta = getCategoryMeta(selectedCategory);
  const bottomSpacerHeight = (cartCount > 0 ? 155 : 100) + Math.max(insets.bottom, 10);

  return (
    <View style={styles.rootContainer}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFE600" translucent />

      {/* Layer 1: Stationary Pale-Yellow Background matching HomeScreen */}
      <View
        style={[
          styles.fixedBackgroundLayer,
          { backgroundColor: FIXED_BACKGROUND_COLOR }
        ]}
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      />

      {/* Top Yellow Underlay matching HomeScreen */}
      <View
        style={styles.topYellowUnderlay}
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      />

      {/* Top Status Bar & Selfie Camera Shield — ensures sticky search bar docks cleanly below the camera */}
      <View
        style={[
          styles.statusBarShield,
          { height: topInset }
        ]}
        pointerEvents="none"
      />

      <ScrollView
        ref={scrollRef}
        style={styles.foregroundScrollView}
        contentContainerStyle={styles.scrollContent}
        stickyHeaderIndices={[1]}
        nestedScrollEnabled={true}
        keyboardShouldPersistTaps="handled"
        directionalLockEnabled={true}
        showsVerticalScrollIndicator={false}
        onScroll={handleScroll}
        scrollEventThrottle={32}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={handleRefresh}
            colors={['#171717']}
            progressBackgroundColor="#FFFFFF"
            tintColor="#171717"
          />
        }
      >
        {/* Child 0: Seamless Categories Top Header in vibrant yellow */}
        <View style={styles.headerTopWrapper}>
          <LinearGradient
            colors={['#FFE600', '#FFE600', '#FFE600', '#FFE600']}
            style={StyleSheet.absoluteFillObject}
            pointerEvents="none"
          />
          <View style={styles.headerRow}>
            {onBack && (
              <TouchableOpacity
                onPress={onBack}
                activeOpacity={0.75}
                style={styles.backBtn}
                accessibilityRole="button"
                accessibilityLabel="Back to Home"
              >
                <Icon name="chevron-back" size={22} color={BRAND_COLORS.charcoal} />
              </TouchableOpacity>
            )}
            <View style={styles.headerTextWrap}>
              <Text style={styles.headerTitle}>Categories</Text>
              <Text style={styles.headerSubtitle} numberOfLines={1}>
                {nearestTownName
                  ? `Delivering in ${nearestTownName}`
                  : (locationLabel || 'Browse products by category')}
              </Text>
            </View>
            <View style={styles.countPill}>
              <Icon name="apps" size={12} color="#171717" />
              <Text style={styles.countPillText}>{categoryDirectory.length}</Text>
            </View>
          </View>
        </View>

        {/* Child 1: Sticky Search Bar & Category Navigation Rail with exact HomeScreen yellow-to-white transition */}
        <View style={styles.stickyHeaderContainer}>
          <LinearGradient
            colors={[
              '#ffe600ff',
              '#FFEB3B',
              '#FFF176',
              '#FFF9A6',
              '#FFFDE4',
              '#FFFFFF'
            ]}
            locations={[0, 0.18, 0.37, 0.55, 0.70, 1.0]}
            style={StyleSheet.absoluteFillObject}
            pointerEvents="none"
          />

          <HomeSearchBar
            value=""
            onPress={onSearchPress}
            placeholder="Search products or categories"
          />

          <CategoryRail
            selectedCategory={selectedCategory}
            onSelectCategory={handleCategoryChange}
            categories={JESFI_DEFAULT_CATEGORIES}
          />

          <LinearGradient
            colors={[
              '#FFFFFF',
              'rgba(255, 255, 255, 0.95)',
              'rgba(255, 255, 255, 0.75)',
              'rgba(255, 255, 255, 0.45)',
              'rgba(255, 255, 255, 0.15)',
              'rgba(255, 255, 255, 0)'
            ]}
            locations={[0, 0.18, 0.40, 0.60, 0.80, 1]}
            style={styles.stickyBlurEdge}
            pointerEvents="none"
          />
        </View>

        <HomePullRefreshLoader isRefreshing={isRefreshing} />

        {/* Main White Catalog Content Surface */}
        <View style={[styles.whiteCanvas, { paddingBottom: bottomSpacerHeight }]}>
          {selectedCategory === 'All' ? (
            <>
              {/* 1. Browse All 10 Categories Directory Grid */}
              <View style={styles.sectionBlock}>
                <View style={styles.sectionHeaderRow}>
                  <Text style={styles.sectionHeading}>Browse All Categories</Text>
                  <Text style={styles.sectionMeta}>{categoryDirectory.length} departments</Text>
                </View>

                <View style={styles.directoryGrid}>
                  {categoryDirectory.map((cat) => {
                    const accent = CATEGORY_ACCENTS[cat.id] || { bg: '#F8FAFC', tint: '#171717' };
                    const count = categoryCounts[cat.id] || 0;
                    return (
                      <TouchableOpacity
                        key={`dir-${cat.id}`}
                        activeOpacity={0.8}
                        onPress={() => handleCategoryChange(cat.id)}
                        style={styles.directoryCard}
                        accessibilityRole="button"
                        accessibilityLabel={`Open ${cat.label} category`}
                      >
                        <View style={[styles.directoryIconBox, { backgroundColor: accent.bg }]}>
                          <Icon name={cat.icon} size={22} color={accent.tint} />
                        </View>
                        <View style={styles.directoryTextCol}>
                          <Text style={styles.directoryTitle} numberOfLines={1}>
                            {cat.label}
                          </Text>
                          <Text style={styles.directoryCount} numberOfLines={1}>
                            {count > 0 ? `${count} item${count === 1 ? '' : 's'}` : 'Explore'}
                          </Text>
                        </View>
                        <Icon name="chevron-forward" size={16} color="#9CA3AF" />
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>

              {/* 2. Structured Products Grouped by Category */}
              {isLoading ? (
                <View style={styles.loaderWrap}>
                  <ProductSkeleton cardCount={6} />
                </View>
              ) : errorMessage ? (
                <ProductEmptyState
                  type="error"
                  errorMessage={errorMessage}
                  onAction={() => loadCategoryProducts(1, true, true)}
                />
              ) : groupedSections.length === 0 ? (
                <ProductEmptyState
                  type="no_products"
                  onAction={() => loadCategoryProducts(1, true, true)}
                />
              ) : (
                groupedSections.map(({ category, items }) => {
                  const accent = CATEGORY_ACCENTS[category.id] || { bg: '#F3F4F6', tint: '#171717' };
                  const previewItems = items.slice(0, 6);
                  return (
                    <View key={`section-${category.id}`} style={styles.groupedSection}>
                      <View style={styles.groupHeaderRow}>
                        <View style={styles.groupTitleRow}>
                          <View style={[styles.groupIconPill, { backgroundColor: accent.bg }]}>
                            <Icon name={category.icon} size={16} color={accent.tint} />
                          </View>
                          <View>
                            <Text style={styles.groupTitle}>{category.label}</Text>
                            <Text style={styles.groupSubtitle}>
                              {items.length} item{items.length === 1 ? '' : 's'} available
                            </Text>
                          </View>
                        </View>

                        <TouchableOpacity
                          onPress={() => handleCategoryChange(category.id)}
                          activeOpacity={0.75}
                          style={styles.seeAllBtn}
                        >
                          <Text style={styles.seeAllText}>See All</Text>
                          <Icon name="arrow-forward" size={13} color={BRAND_COLORS.charcoal} />
                        </TouchableOpacity>
                      </View>

                      <View style={styles.threeColGrid}>
                        {previewItems.map((product) => {
                          const pid = String(product.id || product._id);
                          return (
                            <CompactProductCard
                              key={`cat-${category.id}-${pid}`}
                              product={product}
                              quantityInCart={cartQuantities[pid] || 0}
                              isWishlisted={wishlistIds.includes(pid)}
                              onAddToCart={onAddToCart}
                              onIncrement={onIncrement}
                              onDecrement={onDecrement}
                              onPress={onPressProduct}
                              onToggleWishlist={onToggleWishlist}
                              style={{ width: GRID_CARD_WIDTH, marginBottom: 10 }}
                            />
                          );
                        })}
                      </View>
                    </View>
                  );
                })
              )}

              {selectedCategory === 'All' && isLoadingMore && (
                <View style={styles.loadingMoreRow}>
                  <ActivityIndicator size="small" color={BRAND_COLORS.charcoal} />
                  <Text style={styles.loadingMoreText}>Loading next 10 items...</Text>
                </View>
              )}

              {selectedCategory === 'All' && !isLoading && !isLoadingMore && page >= totalPages && products.length > 0 && (
                <Text style={styles.endOfListText}>
                  Showing all {products.length} products across categories
                </Text>
              )}
            </>
          ) : (
            /* Single Category Dedicated View */
            <>
              <View style={styles.categoryBanner}>
                <View style={styles.categoryBannerLeft}>
                  <View
                    style={[
                      styles.bannerIconBox,
                      {
                        backgroundColor:
                          (CATEGORY_ACCENTS[activeMeta.id] && CATEGORY_ACCENTS[activeMeta.id].bg) ||
                          '#FEFCE8'
                      }
                    ]}
                  >
                    <Icon
                      name={activeMeta.icon}
                      size={22}
                      color={
                        (CATEGORY_ACCENTS[activeMeta.id] && CATEGORY_ACCENTS[activeMeta.id].tint) ||
                        '#171717'
                      }
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.bannerTitle}>{activeMeta.label}</Text>
                    <Text style={styles.bannerSubtitle}>
                      {isLoading
                        ? 'Loading items...'
                        : `${totalCount} item${totalCount === 1 ? '' : 's'} nearby`}
                    </Text>
                  </View>
                </View>

                <TouchableOpacity
                  onPress={() => handleCategoryChange('All')}
                  activeOpacity={0.75}
                  style={styles.allCatsChip}
                >
                  <Text style={styles.allCatsChipText}>All Categories</Text>
                </TouchableOpacity>
              </View>

              <ProductSortControl
                currentSort={sortOption}
                onSelectSort={(nextSort) => setSortOption(nextSort)}
              />

              {isLoading ? (
                <View style={styles.loaderWrap}>
                  <ProductSkeleton cardCount={6} />
                </View>
              ) : errorMessage ? (
                <ProductEmptyState
                  type="error"
                  errorMessage={errorMessage}
                  onAction={() => loadCategoryProducts(1, true, true)}
                />
              ) : products.length === 0 ? (
                <ProductEmptyState
                  type="no_category_products"
                  categoryName={activeMeta.label}
                  onAction={() => handleCategoryChange('All')}
                />
              ) : (
                <View style={styles.filteredGridWrap}>
                  <View style={styles.threeColGrid}>
                    {products.map((product) => {
                      const pid = String(product.id || product._id);
                      return (
                        <CompactProductCard
                          key={`filtered-${pid}`}
                          product={product}
                          quantityInCart={cartQuantities[pid] || 0}
                          isWishlisted={wishlistIds.includes(pid)}
                          onAddToCart={onAddToCart}
                          onIncrement={onIncrement}
                          onDecrement={onDecrement}
                          onPress={onPressProduct}
                          onToggleWishlist={onToggleWishlist}
                          style={{ width: GRID_CARD_WIDTH, marginBottom: 10 }}
                        />
                      );
                    })}
                  </View>

                  {isLoadingMore && (
                    <View style={styles.loadingMoreRow}>
                      <ActivityIndicator size="small" color={BRAND_COLORS.charcoal} />
                      <Text style={styles.loadingMoreText}>Loading more items...</Text>
                    </View>
                  )}

                  {!isLoadingMore && page >= totalPages && products.length > 0 && (
                    <Text style={styles.endOfListText}>
                      Showing all {products.length} {activeMeta.label} items
                    </Text>
                  )}
                </View>
              )}
            </>
          )}
        </View>
      </ScrollView>

      {cartCount > 0 && (
        <FloatingCartBar
          cartCount={cartCount}
          subtotal={cartSubtotal}
          shop={cartShop}
          cartItems={cartItems}
          onViewCart={onViewCart || (() => onTabChange?.('cart'))}
          style={{ bottom: Math.max(insets.bottom, 10) + 78 }}
        />
      )}

      <HomeBottomNavigation
        activeTab="categories"
        onTabChange={onTabChange}
        cartCount={cartCount}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  rootContainer: {
    flex: 1,
    backgroundColor: FIXED_BACKGROUND_COLOR,
    position: 'relative'
  },
  fixedBackgroundLayer: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 0
  },
  topYellowUnderlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 180,
    backgroundColor: '#FFE600',
    zIndex: 0
  },
  statusBarShield: {
    width: '100%',
    backgroundColor: '#FFE600',
    zIndex: 20
  },
  foregroundScrollView: {
    flex: 1,
    zIndex: 1
  },
  scrollContent: {
    flexGrow: 1
  },
  headerTopWrapper: {
    width: '100%',
    position: 'relative',
    paddingTop: 6,
    paddingBottom: 10,
    paddingHorizontal: 16
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center'
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255, 255, 255, 0.72)',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10
  },
  headerTextWrap: {
    flex: 1
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '900',
    color: '#171717',
    letterSpacing: -0.4
  },
  headerSubtitle: {
    fontSize: 12,
    fontWeight: '600',
    color: '#374151',
    marginTop: 1
  },
  countPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.8)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(23, 23, 23, 0.08)',
    gap: 4
  },
  countPillText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#171717'
  },
  stickyHeaderContainer: {
    width: '100%',
    zIndex: 10,
    position: 'relative'
  },
  stickyBlurEdge: {
    position: 'absolute',
    bottom: -22,
    left: 0,
    right: 0,
    height: 22,
    zIndex: 15
  },
  whiteCanvas: {
    backgroundColor: '#FFFFFF',
    paddingTop: 6,
    minHeight: 540
  },
  sectionBlock: {
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 14
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12
  },
  sectionHeading: {
    fontSize: 16,
    fontWeight: '800',
    color: '#111827',
    letterSpacing: -0.2
  },
  sectionMeta: {
    fontSize: 12,
    fontWeight: '600',
    color: '#6B7280'
  },
  directoryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 10
  },
  directoryCard: {
    width: TILE_CARD_WIDTH,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 14,
    padding: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
    elevation: 1
  },
  directoryIconBox: {
    width: 40,
    height: 40,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10
  },
  directoryTextCol: {
    flex: 1,
    marginRight: 4
  },
  directoryTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#111827'
  },
  directoryCount: {
    fontSize: 11,
    fontWeight: '600',
    color: '#6B7280',
    marginTop: 2
  },
  groupedSection: {
    paddingTop: 14,
    paddingHorizontal: 12,
    borderTopWidth: 1,
    borderTopColor: '#F3F4F6'
  },
  groupHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
    paddingHorizontal: 2
  },
  groupTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10
  },
  groupIconPill: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center'
  },
  groupTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#111827'
  },
  groupSubtitle: {
    fontSize: 11,
    fontWeight: '600',
    color: '#6B7280'
  },
  seeAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEF9C3',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 16,
    gap: 4
  },
  seeAllText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#171717'
  },
  threeColGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8
  },
  categoryBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginHorizontal: 16,
    marginTop: 8,
    marginBottom: 4,
    padding: 12,
    borderRadius: 14,
    backgroundColor: '#F9FAFB',
    borderWidth: 1,
    borderColor: '#E5E7EB'
  },
  categoryBannerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 8
  },
  bannerIconBox: {
    width: 42,
    height: 42,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10
  },
  bannerTitle: {
    fontSize: 16,
    fontWeight: '900',
    color: '#111827'
  },
  bannerSubtitle: {
    fontSize: 12,
    fontWeight: '600',
    color: '#6B7280',
    marginTop: 1
  },
  allCatsChip: {
    backgroundColor: '#171717',
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 16
  },
  allCatsChipText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#FFE500'
  },
  loaderWrap: {
    paddingHorizontal: 12,
    paddingTop: 10
  },
  filteredGridWrap: {
    paddingHorizontal: 12,
    paddingTop: 6
  },
  loadingMoreRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    gap: 8
  },
  loadingMoreText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#6B7280'
  },
  endOfListText: {
    textAlign: 'center',
    fontSize: 11.5,
    fontWeight: '600',
    color: '#9CA3AF',
    paddingVertical: 12
  }
});

export default CategoriesScreen;
