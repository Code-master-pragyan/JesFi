import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  ActivityIndicator,
  Dimensions,
  Image,
  Keyboard,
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
import {
  productDiscoveryService,
  ShopProductItem,
  SearchSuggestionItem,
  ProductSortOption
} from '../../services/productDiscoveryService';
import { searchHistoryService } from '../../services/searchHistoryService';
import { CompactProductCard } from '../home/components/CompactProductCard';
import { FloatingCartBar } from '../cart/components/FloatingCartBar';
import { CartShopContext } from '../../services/cartStorageService';

export interface SearchScreenProps {
  initialQuery?: string;
  townId?: string;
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
  onSelectShop?: (shop: any) => void;
  style?: ViewStyle;
}

/** Trending search terms when search input is empty */
const TRENDING_SEARCHES = [
  'Atta & Flours',
  'Fresh Milk',
  'Mustard Oil',
  'Farm Potatoes',
  'Red Onions',
  'Brown Bread',
  'Basmati Rice',
  'Paneer',
  'Eggs',
  'Tea'
];

/** Popular quick search categories */
const POPULAR_CATEGORIES = [
  { name: 'Grocery', icon: 'basket-outline' as IconName },
  { name: 'Vegetables', icon: 'nutrition-outline' as IconName },
  { name: 'Dairy', icon: 'egg-outline' as IconName },
  { name: 'Bakery', icon: 'restaurant-outline' as IconName },
  { name: 'Snacks', icon: 'fast-food-outline' as IconName }
];

/**
 * Phase 4 — Global Standalone Search Screen
 * 
 * Features:
 * - Persistent recent search history (bounded, deduplicated, clearable).
 * - Live search suggestions with product thumbnails and nearest distance (debounced ~300ms).
 * - Multi-shop global search results ordered nearest-first (distance_asc).
 * - Responsive 3-column product grid with `CompactProductCard`.
 * - Full cart integration respecting single-store policy and quantity steppers.
 */
export const SearchScreen: React.FC<SearchScreenProps> = ({
  initialQuery = '',
  townId,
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
  onSelectShop,
  style
}) => {
  const insets = useSafeAreaInsets();
  const screenWidth = Dimensions.get('window').width;
  const columnWidth = Math.floor((screenWidth - 24 - 16) / 3);

  const inputRef = useRef<TextInput>(null);

  // Search input state
  const [query, setQuery] = useState<string>(initialQuery);
  const [hasSubmitted, setHasSubmitted] = useState<boolean>(Boolean(initialQuery.trim()));

  // Recent searches state
  const [recentSearches, setRecentSearches] = useState<string[]>([]);

  // Live suggestions state
  const [suggestions, setSuggestions] = useState<SearchSuggestionItem[]>([]);
  const [isLoadingSuggestions, setIsLoadingSuggestions] = useState<boolean>(false);

  // Search results state
  const [products, setProducts] = useState<ShopProductItem[]>([]);
  const [isLoadingResults, setIsLoadingResults] = useState<boolean>(false);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [selectedSort, setSelectedSort] = useState<ProductSortOption>('distance_asc');

  // Pagination state
  const [page, setPage] = useState<number>(1);
  const [totalPages, setTotalPages] = useState<number>(1);
  const [isLoadingMore, setIsLoadingMore] = useState<boolean>(false);

  // Debounce & Request Stale Check Refs
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const suggestionRequestIdRef = useRef<number>(0);
  const searchRequestIdRef = useRef<number>(0);
  const isMountedRef = useRef<boolean>(true);

  useEffect(() => {
    isMountedRef.current = true;
    // Load recent searches on mount
    searchHistoryService.getRecentSearches().then(saved => {
      if (isMountedRef.current) setRecentSearches(saved);
    });

    // Auto-focus input on mount
    const timer = setTimeout(() => {
      inputRef.current?.focus();
    }, 100);

    return () => {
      isMountedRef.current = false;
      clearTimeout(timer);
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    };
  }, []);

  // Execute Search for a designated query
  const executeSearch = useCallback(async (
    searchQuery: string,
    isFresh = true,
    targetPage = 1,
    sortOption: ProductSortOption = selectedSort
  ) => {
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      setProducts([]);
      setHasSubmitted(false);
      return;
    }

    setHasSubmitted(true);
    Keyboard.dismiss();

    // Persist to recent searches
    searchHistoryService.saveSearchQuery(trimmed).then(updated => {
      if (isMountedRef.current) setRecentSearches(updated);
    });

    const currentRequestId = ++searchRequestIdRef.current;

    if (isFresh) {
      setIsLoadingResults(true);
      setErrorMessage(null);
    } else {
      setIsLoadingMore(true);
    }

    try {
      const response = await productDiscoveryService.getShopProducts({
        search: trimmed,
        townId,
        lat: coords?.lat ?? null,
        lng: coords?.lng ?? null,
        sort: sortOption,
        page: targetPage,
        limit: 10
      });

      if (!isMountedRef.current || currentRequestId !== searchRequestIdRef.current) return;

      const incoming = response.products || [];
      if (isFresh) {
        setProducts(incoming);
      } else {
        setProducts(prev => {
          const seen = new Set(prev.map(x => String(x.id || x._id)));
          return [...prev, ...incoming.filter(x => !seen.has(String(x.id || x._id)))];
        });
      }
      setPage(response.page || targetPage);
      setTotalPages(response.totalPages || 1);
    } catch (err: any) {
      if (isMountedRef.current && currentRequestId === searchRequestIdRef.current) {
        setErrorMessage(err.message || 'Unable to retrieve search results. Please try again.');
      }
    } finally {
      if (isMountedRef.current && currentRequestId === searchRequestIdRef.current) {
        setIsLoadingResults(false);
        setIsLoadingMore(false);
        setIsRefreshing(false);
      }
    }
  }, [townId, coords, selectedSort]);

  // Fetch Live Suggestions with Debouncing (~300ms)
  const handleQueryChange = (text: string) => {
    setQuery(text);
    setHasSubmitted(false);

    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }

    const trimmed = text.trim();
    if (trimmed.length < 2) {
      setSuggestions([]);
      setIsLoadingSuggestions(false);
      return;
    }

    setIsLoadingSuggestions(true);
    const currentRequestId = ++suggestionRequestIdRef.current;

    debounceTimerRef.current = setTimeout(async () => {
      try {
        const results = await productDiscoveryService.getSearchSuggestions({
          q: trimmed,
          townId,
          lat: coords?.lat ?? null,
          lng: coords?.lng ?? null,
          limit: 8
        });

        if (isMountedRef.current && currentRequestId === suggestionRequestIdRef.current) {
          setSuggestions(results);
        }
      } catch (err) {
        if (isMountedRef.current && currentRequestId === suggestionRequestIdRef.current) {
          setSuggestions([]);
        }
      } finally {
        if (isMountedRef.current && currentRequestId === suggestionRequestIdRef.current) {
          setIsLoadingSuggestions(false);
        }
      }
    }, 300);
  };

  // Submit search from keyboard
  const handleSubmitEditing = () => {
    if (query.trim()) {
      executeSearch(query, true, 1, selectedSort);
    }
  };

  // Select suggestion or chip
  const handleSelectQuery = (selectedText: string) => {
    setQuery(selectedText);
    executeSearch(selectedText, true, 1, selectedSort);
  };

  // Clear search input
  const handleClearInput = () => {
    setQuery('');
    setSuggestions([]);
    setProducts([]);
    setHasSubmitted(false);
    inputRef.current?.focus();
  };

  // Clear all recent searches
  const handleClearRecentSearches = async () => {
    await searchHistoryService.clearRecentSearches();
    setRecentSearches([]);
  };

  // Remove individual recent search
  const handleRemoveRecentSearch = async (itemToRemove: string) => {
    const updated = await searchHistoryService.removeSearchQuery(itemToRemove);
    setRecentSearches(updated);
  };

  // Pull-to-refresh
  const handleRefresh = async () => {
    if (query.trim() && hasSubmitted) {
      setIsRefreshing(true);
      await executeSearch(query, true, 1, selectedSort);
    }
  };

  // Pagination
  const handleLoadMore = () => {
    if (hasSubmitted && page < totalPages && !isLoadingMore && !isLoadingResults) {
      executeSearch(query, false, page + 1, selectedSort);
    }
  };

  // Toggle sorting
  const handleSortChange = (newSort: ProductSortOption) => {
    setSelectedSort(newSort);
    if (query.trim()) {
      executeSearch(query, true, 1, newSort);
    }
  };

  return (
    <View style={[styles.rootContainer, { paddingTop: insets.top }, style]}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />

      {/* 1. Top Search Header */}
      <View style={styles.headerRow}>
        <TouchableOpacity
          onPress={onBack}
          activeOpacity={0.7}
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          style={styles.backBtn}
          accessibilityRole="button"
          accessibilityLabel="Back to previous screen"
        >
          <Icon name="chevron-back" size={24} color={BRAND_COLORS.charcoal} />
        </TouchableOpacity>

        {/* Search Input Container */}
        <View style={styles.searchInputWrapper}>
          <Icon name="search-outline" size={17} color="#6B7280" style={{ marginRight: 6 }} />
          <TextInput
            ref={inputRef}
            style={styles.input}
            value={query}
            onChangeText={handleQueryChange}
            onSubmitEditing={handleSubmitEditing}
            placeholder="Search groceries & essentials..."
            placeholderTextColor="#9CA3AF"
            returnKeyType="search"
            autoCapitalize="none"
            autoCorrect={false}
            selectionColor={BRAND_COLORS.charcoal}
            accessibilityLabel="Search products across nearby shops"
          />

          {Boolean(query) && (
            <TouchableOpacity
              onPress={handleClearInput}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              style={styles.clearBtn}
              accessibilityRole="button"
              accessibilityLabel="Clear search input"
            >
              <Icon name="close-circle" size={18} color="#9CA3AF" />
            </TouchableOpacity>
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

      {/* 2. Main Body Content Based on State */}
      <ScrollView
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: cartCount > 0 ? insets.bottom + 80 : insets.bottom + 30 }
        ]}
        refreshControl={
          hasSubmitted && query.trim() ? (
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={handleRefresh}
              colors={[BRAND_COLORS.red, '#FFE500']}
              tintColor={BRAND_COLORS.red}
            />
          ) : undefined
        }
        onScroll={({ nativeEvent }) => {
          const { layoutMeasurement, contentOffset, contentSize } = nativeEvent;
          const isCloseToBottom = layoutMeasurement.height + contentOffset.y >= contentSize.height - 100;
          if (isCloseToBottom) {
            handleLoadMore();
          }
        }}
        scrollEventThrottle={32}
      >
        {/* STATE A: EMPTY QUERY -> Recent Searches & Trending */}
        {!query.trim() && !hasSubmitted && (
          <View style={styles.stateEmptyWrapper}>
            {/* Recent Searches Section */}
            {recentSearches.length > 0 && (
              <View style={styles.sectionContainer}>
                <View style={styles.sectionHeaderRow}>
                  <View style={styles.sectionTitleWithIcon}>
                    <Icon name="time-outline" size={16} color="#6B7280" style={{ marginRight: 6 }} />
                    <Text style={styles.sectionTitle}>Recent Searches</Text>
                  </View>
                  <TouchableOpacity
                    onPress={handleClearRecentSearches}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    accessibilityRole="button"
                    accessibilityLabel="Clear recent searches"
                  >
                    <Text style={styles.clearAllText}>Clear</Text>
                  </TouchableOpacity>
                </View>

                <View style={styles.chipsWrapper}>
                  {recentSearches.map((item, idx) => (
                    <TouchableOpacity
                      key={`recent-${idx}-${item}`}
                      onPress={() => handleSelectQuery(item)}
                      activeOpacity={0.75}
                      style={styles.recentChip}
                    >
                      <Text style={styles.recentChipText} numberOfLines={1}>
                        {item}
                      </Text>
                      <TouchableOpacity
                        onPress={(e) => {
                          e.stopPropagation();
                          handleRemoveRecentSearch(item);
                        }}
                        hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                        style={styles.chipRemoveBtn}
                      >
                        <Icon name="close" size={13} color="#9CA3AF" />
                      </TouchableOpacity>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            )}

            {/* Trending Searches Section */}
            <View style={styles.sectionContainer}>
              <View style={styles.sectionHeaderRow}>
                <View style={styles.sectionTitleWithIcon}>
                  <Icon name="trending-up-outline" size={16} color="#E52222" style={{ marginRight: 6 }} />
                  <Text style={styles.sectionTitle}>Trending Searches</Text>
                </View>
              </View>

              <View style={styles.chipsWrapper}>
                {TRENDING_SEARCHES.map((item, idx) => (
                  <TouchableOpacity
                    key={`trending-${idx}-${item}`}
                    onPress={() => handleSelectQuery(item)}
                    activeOpacity={0.75}
                    style={styles.trendingChip}
                  >
                    <Icon name="search-outline" size={12} color="#4B5563" style={{ marginRight: 5 }} />
                    <Text style={styles.trendingChipText}>{item}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>

            {/* Popular Categories Grid */}
            <View style={styles.sectionContainer}>
              <Text style={styles.sectionTitle}>Browse Categories</Text>
              <View style={styles.categoriesRow}>
                {POPULAR_CATEGORIES.map((cat, idx) => (
                  <TouchableOpacity
                    key={`pop-cat-${idx}`}
                    onPress={() => handleSelectQuery(cat.name)}
                    activeOpacity={0.75}
                    style={styles.categoryCard}
                  >
                    <View style={styles.categoryIconCircle}>
                      <Icon name={cat.icon} size={20} color={BRAND_COLORS.charcoal} />
                    </View>
                    <Text style={styles.categoryCardLabel}>{cat.name}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          </View>
        )}

        {/* STATE B: LIVE SUGGESTIONS (Typing in progress & not submitted) */}
        {Boolean(query.trim()) && !hasSubmitted && (
          <View style={styles.suggestionsContainer}>
            {isLoadingSuggestions ? (
              <View style={styles.suggestionLoader}>
                <ActivityIndicator size="small" color={BRAND_COLORS.red} />
                <Text style={styles.suggestionLoaderText}>Finding matching products...</Text>
              </View>
            ) : suggestions.length > 0 ? (
              suggestions.map((sug, idx) => (
                <TouchableOpacity
                  key={`sug-${sug.id || idx}`}
                  activeOpacity={0.7}
                  onPress={() => handleSelectQuery(sug.name)}
                  style={styles.suggestionRow}
                >
                  <View style={styles.suggestionThumbnailWrapper}>
                    {sug.image ? (
                      <Image
                        source={{ uri: sug.image }}
                        style={styles.suggestionThumbnail}
                        resizeMode="contain"
                      />
                    ) : (
                      <Icon name="basket-outline" size={18} color="#9CA3AF" />
                    )}
                  </View>

                  <View style={styles.suggestionTextWrapper}>
                    <Text style={styles.suggestionTitle} numberOfLines={1}>
                      {sug.name}
                    </Text>
                    <View style={styles.suggestionSubRow}>
                      <Text style={styles.suggestionCategory}>{sug.category}</Text>
                      {Boolean(sug.shopName) && (
                        <>
                          <Text style={styles.dotSeparator}>·</Text>
                          <Text style={styles.suggestionShop}>{sug.shopName}</Text>
                        </>
                      )}
                      {typeof sug.distanceKm === 'number' && (
                        <>
                          <Text style={styles.dotSeparator}>·</Text>
                          <Text style={styles.suggestionDistance}>{sug.distanceKm.toFixed(1)} km</Text>
                        </>
                      )}
                    </View>
                  </View>

                  <Icon name="arrow-forward" size={14} color="#9CA3AF" />
                </TouchableOpacity>
              ))
            ) : (
              <TouchableOpacity
                activeOpacity={0.7}
                onPress={() => executeSearch(query, true, 1, selectedSort)}
                style={styles.directSearchRow}
              >
                <Icon name="search-outline" size={18} color={BRAND_COLORS.red} style={{ marginRight: 10 }} />
                <Text style={styles.directSearchText}>
                  Search for "<Text style={{ fontWeight: '800' }}>{query}</Text>"
                </Text>
              </TouchableOpacity>
            )}
          </View>
        )}

        {/* STATE C: SEARCH RESULTS (3-Column Grid) */}
        {hasSubmitted && (
          <View style={styles.resultsContainer}>
            {/* Filter & Sort Bar */}
            <View style={styles.filterSortRow}>
              <Text style={styles.resultsCountText}>
                {isLoadingResults
                  ? 'Searching nearby stores...'
                  : `${products.length} ${products.length === 1 ? 'result' : 'results'}`}
              </Text>

              <View style={styles.sortPillsWrapper}>
                <TouchableOpacity
                  onPress={() => {
                    const nextSort: ProductSortOption =
                      selectedSort === 'distance_asc'
                        ? 'price_asc'
                        : selectedSort === 'price_asc'
                        ? 'price_desc'
                        : 'distance_asc';
                    handleSortChange(nextSort);
                  }}
                  style={styles.sortButton}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityLabel={`Sort results: current ${selectedSort}`}
                >
                  <Icon name="swap-vertical" size={12} color="#374151" style={{ marginRight: 4 }} />
                  <Text style={styles.sortButtonText}>
                    {selectedSort === 'distance_asc'
                      ? 'Nearest Store'
                      : selectedSort === 'price_asc'
                      ? 'Price: Low'
                      : 'Price: High'}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* Product Grid / Loading / Empty / Error */}
            {isLoadingResults ? (
              <View style={styles.skeletonGrid}>
                {[1, 2, 3, 4, 5, 6].map(i => (
                  <View key={`skeleton-search-${i}`} style={[styles.skeletonCard, { width: columnWidth }]}>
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
                <Text style={styles.errorTitle}>Search Failed</Text>
                <Text style={styles.errorMessage}>{errorMessage}</Text>
                <TouchableOpacity
                  activeOpacity={0.8}
                  onPress={() => executeSearch(query, true, 1, selectedSort)}
                  style={styles.retryBtn}
                >
                  <Text style={styles.retryBtnText}>Retry</Text>
                </TouchableOpacity>
              </View>
            ) : products.length === 0 ? (
              <View style={styles.emptyContainer}>
                <Icon name="search-outline" size={42} color="#9CA3AF" />
                <Text style={styles.emptyTitle}>No Matching Products</Text>
                <Text style={styles.emptyMessage}>
                  We couldn't find any products matching "{query}" in stores near you.
                </Text>
                <TouchableOpacity
                  activeOpacity={0.8}
                  onPress={handleClearInput}
                  style={styles.browseAllBtn}
                >
                  <Text style={styles.browseAllText}>Try Another Search</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <View style={styles.gridContainer}>
                {products.map((product, idx) => {
                  const pid = product.id || product._id || `search-prod-${idx}`;
                  const qty = cartQuantities[pid] || 0;
                  const isWishlisted = wishlistIds.includes(String(pid));
                  const deliveryTime = product.deliveryEstimate || product.deliveryTime || (
                    typeof product.distanceKm === 'number'
                      ? (product.distanceKm < 1.5 ? '10 mins' : product.distanceKm < 3.0 ? '12 mins' : product.distanceKm < 5.0 ? '15 mins' : `${Math.round(product.distanceKm * 4 + 6)} mins`)
                      : '10 mins'
                  );

                  return (
                    <View
                      key={`search-prod-${pid}`}
                      style={[styles.gridCell, { width: columnWidth }]}
                    >
                      <CompactProductCard
                        product={product}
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
          </View>
        )}
      </ScrollView>

      {/* 3. Bottom Floating Cart Bar */}
      {cartCount > 0 && (
        <FloatingCartBar
          cartCount={cartCount}
          subtotal={cartSubtotal}
          shop={cartShop}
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
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    height: 54,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
    backgroundColor: '#FFFFFF',
    zIndex: 10
  },
  backBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 18,
    marginRight: 4
  },
  searchInputWrapper: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F3F4F6',
    borderRadius: 10,
    paddingHorizontal: 10,
    height: 40
  },
  input: {
    flex: 1,
    fontSize: 13,
    color: '#111827',
    paddingVertical: 0
  },
  clearBtn: {
    padding: 4
  },
  cartShortcutBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 6,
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
    paddingTop: 10
  },
  stateEmptyWrapper: {
    paddingHorizontal: 14
  },
  sectionContainer: {
    marginBottom: 20
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10
  },
  sectionTitleWithIcon: {
    flexDirection: 'row',
    alignItems: 'center'
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: '#111827'
  },
  clearAllText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#DC2626'
  },
  chipsWrapper: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8
  },
  recentChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F3F4F6',
    borderRadius: 16,
    paddingLeft: 12,
    paddingRight: 6,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: '#E5E7EB'
  },
  recentChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#374151',
    maxWidth: 160
  },
  chipRemoveBtn: {
    marginLeft: 6,
    padding: 2
  },
  trendingChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: '#E5E7EB'
  },
  trendingChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#374151'
  },
  categoriesRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 10
  },
  categoryCard: {
    alignItems: 'center',
    width: '18%'
  },
  categoryIconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#FFF5B8',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4
  },
  categoryCardLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#374151',
    textAlign: 'center'
  },
  suggestionsContainer: {
    paddingHorizontal: 14
  },
  suggestionLoader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    gap: 8
  },
  suggestionLoaderText: {
    fontSize: 12,
    color: '#6B7280'
  },
  suggestionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6'
  },
  suggestionThumbnailWrapper: {
    width: 36,
    height: 36,
    borderRadius: 6,
    backgroundColor: '#F9FAFB',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
    borderWidth: 1,
    borderColor: '#E5E7EB'
  },
  suggestionThumbnail: {
    width: 30,
    height: 30
  },
  suggestionTextWrapper: {
    flex: 1
  },
  suggestionTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#111827'
  },
  suggestionSubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 2
  },
  suggestionCategory: {
    fontSize: 11,
    color: '#6B7280'
  },
  suggestionShop: {
    fontSize: 11,
    color: '#6B7280'
  },
  suggestionDistance: {
    fontSize: 11,
    color: '#15803D',
    fontWeight: '600'
  },
  dotSeparator: {
    marginHorizontal: 4,
    color: '#9CA3AF'
  },
  directSearchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14
  },
  directSearchText: {
    fontSize: 13,
    color: '#374151'
  },
  resultsContainer: {
    paddingHorizontal: 12
  },
  filterSortRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10
  },
  resultsCountText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#4B5563'
  },
  sortPillsWrapper: {
    flexDirection: 'row',
    alignItems: 'center'
  },
  sortButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F9FAFB',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    paddingHorizontal: 9,
    paddingVertical: 4.5,
    borderRadius: 6
  },
  sortButtonText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#374151'
  },
  gridContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    width: '100%'
  },
  gridCell: {
    // Dynamic width (columnWidth)
  },
  skeletonGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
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
    padding: 36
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
  browseAllBtn: {
    marginTop: 14,
    paddingHorizontal: 16,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: '#111827'
  },
  browseAllText: {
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

export default SearchScreen;
