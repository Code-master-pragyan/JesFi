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
import { useTheme } from '../../design-system/theme/ThemeContext';
import { Icon, IconName } from '../../design-system/components/Navigation/Icon';
import { optimizeCloudinaryImageUrl } from '../../utils/mediaUrl';
import {
  productDiscoveryService,
  ShopProductItem,
  SearchSuggestionItem,
  ProductSortOption
} from '../../services/productDiscoveryService';
import {
  SEARCH_BUDGET_USER_MESSAGE,
  SEARCH_BUSY_USER_MESSAGE,
  isSearchBudgetError,
  isSearchTemporarilyBusyError,
  isResourceBudgetExceededError,
  resolveProductCardPresentation,
  lookupCartQuantity
} from '../../utils/matchedSearchSelection';
import { isCancellationError } from '../../services/api';
import {
  DEFAULT_SEARCH_DEBOUNCE_MS,
  createRequestChannel,
  mergePaginatedProducts,
  isClosedShopSuggestion
} from './searchRequestController';
import { searchHistoryService } from '../../services/searchHistoryService';
import { CompactProductCard } from '../home/components/CompactProductCard';
import { FloatingCartBar } from '../cart/components/FloatingCartBar';
import { CartShopContext } from '../../services/cartStorageService';

export interface SearchScreenProps {
  initialQuery?: string;
  townId?: string;
  isResolvingTown?: boolean;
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
  isVisible?: boolean;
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
  isResolvingTown = false,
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
  isVisible = true,
  style
}) => {
  const insets = useSafeAreaInsets();
  const { isDark, theme } = useTheme();
  const screenWidth = Dimensions.get('window').width;
  const columnWidth = Math.floor((screenWidth - 24 - 16) / 3);

  const inputRef = useRef<TextInput>(null);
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

  // Search input state
  const [query, setQuery] = useState<string>(initialQuery);
  const [hasSubmitted, setHasSubmitted] = useState<boolean>(Boolean(initialQuery.trim()));

  // Recent searches state
  const [recentSearches, setRecentSearches] = useState<string[]>([]);

  // Live suggestions state
  const [suggestions, setSuggestions] = useState<SearchSuggestionItem[]>([]);
  const [isLoadingSuggestions, setIsLoadingSuggestions] = useState<boolean>(false);
  const [suggestionsStatus, setSuggestionsStatus] = useState<'idle' | 'ok' | 'empty' | 'busy' | 'error'>('idle');
  const [suggestionsError, setSuggestionsError] = useState<string | null>(null);

  // Search results state
  const [products, setProducts] = useState<ShopProductItem[]>([]);
  const [totalResults, setTotalResults] = useState<number>(0);
  const [isLoadingResults, setIsLoadingResults] = useState<boolean>(false);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isBudgetError, setIsBudgetError] = useState<boolean>(false);
  const [isBusyError, setIsBusyError] = useState<boolean>(false);
  const [paginationError, setPaginationError] = useState<string | null>(null);
  const [selectedSort, setSelectedSort] = useState<ProductSortOption>('distance_asc');

  // Pagination state
  const [page, setPage] = useState<number>(1);
  const [totalPages, setTotalPages] = useState<number>(1);
  const [isLoadingMore, setIsLoadingMore] = useState<boolean>(false);

  // Debounce & Independent Request Lifecycle Channels (Suggestions, Fresh Search, Pagination)
  const SEARCH_DEBOUNCE_MS = DEFAULT_SEARCH_DEBOUNCE_MS;
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const suggestionRequestIdRef = useRef<number>(0);
  const searchRequestIdRef = useRef<number>(0);
  const suggestionChannelRef = useRef(createRequestChannel());
  const searchChannelRef = useRef(createRequestChannel());
  const paginationChannelRef = useRef(createRequestChannel());
  const isFetchingMoreRef = useRef<boolean>(false);
  const prevTownIdRef = useRef<string | undefined>(townId);
  const pendingSearchRef = useRef<{ query: string; sortOption: ProductSortOption } | null>(null);
  const expandedAcrossTownsRef = useRef<boolean>(false);
  const [showingNearbyTowns, setShowingNearbyTowns] = useState<boolean>(false);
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
      suggestionChannelRef.current.dispose();
      searchChannelRef.current.dispose();
      paginationChannelRef.current.dispose();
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
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      suggestionChannelRef.current.cancel();
      searchChannelRef.current.cancel();
      paginationChannelRef.current.cancel();
      suggestionRequestIdRef.current += 1;
      searchRequestIdRef.current += 1;
      isFetchingMoreRef.current = false;
      setSuggestions([]);
      setIsLoadingSuggestions(false);
      setIsLoadingResults(false);
      setIsLoadingMore(false);
      setIsRefreshing(false);
      setErrorMessage(null);
      setIsBudgetError(false);
      setPaginationError(null);
      pendingSearchRef.current = null;
      expandedAcrossTownsRef.current = false;
      setShowingNearbyTowns(false);
      setProducts([]);
      setTotalResults(0);
      setPage(1);
      setTotalPages(1);
      setHasSubmitted(false);
      return;
    }

    if (isResolvingTown) {
      if (isFresh) {
        searchChannelRef.current.cancel();
        paginationChannelRef.current.cancel();
        pendingSearchRef.current = { query: trimmed, sortOption };
        setHasSubmitted(true);
        setProducts([]);
        setTotalResults(0);
        setPage(1);
        setTotalPages(1);
        setErrorMessage(null);
        setIsLoadingResults(true);
      }
      return;
    }

    pendingSearchRef.current = null;

    if (isFresh) {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      suggestionChannelRef.current.cancel();
      suggestionRequestIdRef.current += 1;
      setIsLoadingSuggestions(false);
      paginationChannelRef.current.cancel();
      isFetchingMoreRef.current = false;
      setIsLoadingMore(false);
    } else if (isFetchingMoreRef.current) {
      return;
    }

    setHasSubmitted(true);
    Keyboard.dismiss();

    // Persist to recent searches
    searchHistoryService.saveSearchQuery(trimmed).then(updated => {
      if (isMountedRef.current) setRecentSearches(updated);
    });

    const channel = isFresh ? searchChannelRef.current : paginationChannelRef.current;
    const attempt = channel.begin();
    const currentRequestId = isFresh ? ++searchRequestIdRef.current : searchRequestIdRef.current;

    if (isFresh) {
      expandedAcrossTownsRef.current = false;
      setShowingNearbyTowns(false);
      setProducts([]);
      setTotalResults(0);
      setPage(1);
      setTotalPages(1);
      setIsLoadingResults(true);
      setErrorMessage(null);
      setIsBudgetError(false);
      setIsBusyError(false);
      setPaginationError(null);
    } else {
      isFetchingMoreRef.current = true;
      setIsLoadingMore(true);
      setPaginationError(null);
    }

    try {
      const effectiveTownId = isFresh ? townId : (expandedAcrossTownsRef.current ? undefined : townId);
      let response = await productDiscoveryService.getShopProducts({
        search: trimmed,
        townId: effectiveTownId,
        lat: coords?.lat ?? null,
        lng: coords?.lng ?? null,
        sort: sortOption,
        page: targetPage,
        limit: 24,
        signal: attempt.signal
      });

      if (
        !isMountedRef.current ||
        !channel.isCurrent(attempt.requestId, attempt.signal) ||
        (isFresh && currentRequestId !== searchRequestIdRef.current)
      ) {
        return;
      }

      let incoming = response.products || [];
      // Automatic cross-town fallback when single-town catalog has 0 matches
      if (isFresh && effectiveTownId && incoming.length === 0) {
        const fallbackRes = await productDiscoveryService.getShopProducts({
          search: trimmed,
          townId: undefined,
          lat: coords?.lat ?? null,
          lng: coords?.lng ?? null,
          sort: sortOption,
          page: 1,
          limit: 24,
          signal: attempt.signal
        });

        if (
          !isMountedRef.current ||
          !channel.isCurrent(attempt.requestId, attempt.signal) ||
          currentRequestId !== searchRequestIdRef.current
        ) {
          return;
        }

        if ((fallbackRes.products || []).length > 0) {
          response = fallbackRes;
          incoming = fallbackRes.products || [];
          expandedAcrossTownsRef.current = true;
          setShowingNearbyTowns(true);
        }
      }

      if (isFresh) {
        setProducts(mergePaginatedProducts([], incoming, true));
      } else {
        setProducts(prev => mergePaginatedProducts(prev, incoming, false));
      }
      setTotalResults(typeof response.total === 'number' ? response.total : incoming.length);
      setPage(response.page || targetPage);
      setTotalPages(response.totalPages || 1);
    } catch (err: any) {
      if (isCancellationError(err) || attempt.signal.aborted) {
        return;
      }
      if (
        isMountedRef.current &&
        channel.isCurrent(attempt.requestId, attempt.signal) &&
        (!isFresh || currentRequestId === searchRequestIdRef.current)
      ) {
        const busyError = isSearchTemporarilyBusyError(err);
        const budgetExhausted = isSearchBudgetError(err) || (!busyError && isResourceBudgetExceededError(err));
        const friendlyOverloadMsg = busyError
          ? SEARCH_BUSY_USER_MESSAGE
          : SEARCH_BUDGET_USER_MESSAGE;
        if (isFresh) {
          setIsBudgetError(budgetExhausted);
          setIsBusyError(busyError);
          setErrorMessage(
            busyError || budgetExhausted
              ? friendlyOverloadMsg
              : (err.message || 'Unable to retrieve search results. Please try again.')
          );
        } else {
          setPaginationError(
            busyError || budgetExhausted
              ? friendlyOverloadMsg
              : 'Could not load additional results. Tap retry.'
          );
        }
      }
    } finally {
      if (!isFresh && channel.isCurrent(attempt.requestId, attempt.signal)) {
        isFetchingMoreRef.current = false;
      }
      if (
        isMountedRef.current &&
        channel.isCurrent(attempt.requestId, attempt.signal) &&
        (!isFresh || currentRequestId === searchRequestIdRef.current)
      ) {
        if (isFresh) {
          setIsLoadingResults(false);
          setIsRefreshing(false);
        } else {
          setIsLoadingMore(false);
        }
      }
    }
  }, [townId, isResolvingTown, coords, selectedSort]);

  // Automatically resume pending search once town/GPS resolution completes
  useEffect(() => {
    if (!isResolvingTown && pendingSearchRef.current) {
      const pending = pendingSearchRef.current;
      pendingSearchRef.current = null;
      executeSearch(pending.query, true, 1, pending.sortOption);
    }
  }, [isResolvingTown, executeSearch]);

  // Reset pagination & cancel stale in-flight requests whenever resolved townId changes
  useEffect(() => {
    if (prevTownIdRef.current !== townId) {
      prevTownIdRef.current = townId;
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      suggestionChannelRef.current.cancel();
      searchChannelRef.current.cancel();
      paginationChannelRef.current.cancel();
      suggestionRequestIdRef.current += 1;
      searchRequestIdRef.current += 1;
      isFetchingMoreRef.current = false;
      setSuggestions([]);
      setSuggestionsStatus('idle');
      setSuggestionsError(null);
      setProducts([]);
      setTotalResults(0);
      setPage(1);
      setTotalPages(1);
      setErrorMessage(null);
      setIsBudgetError(false);
      setIsBusyError(false);
      setPaginationError(null);
      setIsLoadingSuggestions(false);
      setIsLoadingMore(false);

      if (hasSubmitted && query.trim() && !isResolvingTown) {
        executeSearch(query, true, 1, selectedSort);
      }
    }
  }, [townId, isResolvingTown, hasSubmitted, query, selectedSort, executeSearch]);

  // Fetch Live Suggestions with Debouncing (~300ms)
  const handleQueryChange = (text: string) => {
    setQuery(text);
    setHasSubmitted(false);
    searchChannelRef.current.cancel();
    paginationChannelRef.current.cancel();
    searchRequestIdRef.current += 1;
    isFetchingMoreRef.current = false;
    setIsLoadingResults(false);
    setIsLoadingMore(false);
    setErrorMessage(null);
    setIsBudgetError(false);
    setIsBusyError(false);
    setPaginationError(null);
    setSuggestionsStatus('idle');
    setSuggestionsError(null);
    setProducts([]);
    setTotalResults(0);
    setPage(1);
    setTotalPages(1);

    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }

    const trimmed = text.trim();
    if (trimmed.length < 2) {
      suggestionChannelRef.current.cancel();
      suggestionRequestIdRef.current += 1;
      setSuggestions([]);
      setSuggestionsStatus('idle');
      setSuggestionsError(null);
      setIsLoadingSuggestions(false);
      return;
    }

    setIsLoadingSuggestions(true);
    const currentRequestId = ++suggestionRequestIdRef.current;

    debounceTimerRef.current = setTimeout(async () => {
      const attempt = suggestionChannelRef.current.begin();
      try {
        let res = await productDiscoveryService.getSearchSuggestionsWithStatus({
          q: trimmed,
          townId,
          lat: coords?.lat ?? null,
          lng: coords?.lng ?? null,
          limit: 8,
          signal: attempt.signal
        });

        if (
          isMountedRef.current &&
          suggestionChannelRef.current.isCurrent(attempt.requestId, attempt.signal) &&
          currentRequestId === suggestionRequestIdRef.current &&
          townId &&
          res.status === 'empty' &&
          res.suggestions.length === 0
        ) {
          res = await productDiscoveryService.getSearchSuggestionsWithStatus({
            q: trimmed,
            townId: undefined,
            lat: coords?.lat ?? null,
            lng: coords?.lng ?? null,
            limit: 8,
            signal: attempt.signal
          });
        }

        if (
          isMountedRef.current &&
          suggestionChannelRef.current.isCurrent(attempt.requestId, attempt.signal) &&
          currentRequestId === suggestionRequestIdRef.current
        ) {
          setSuggestions(res.suggestions);
          setSuggestionsStatus(res.status);
          setSuggestionsError(res.errorMessage || null);
        }
      } catch (err) {
        if (isCancellationError(err) || attempt.signal.aborted) {
          return;
        }
        if (
          isMountedRef.current &&
          suggestionChannelRef.current.isCurrent(attempt.requestId, attempt.signal) &&
          currentRequestId === suggestionRequestIdRef.current
        ) {
          setSuggestions([]);
          setSuggestionsStatus('error');
          setSuggestionsError('Could not load live suggestions.');
        }
      } finally {
        if (
          isMountedRef.current &&
          suggestionChannelRef.current.isCurrent(attempt.requestId, attempt.signal) &&
          currentRequestId === suggestionRequestIdRef.current
        ) {
          setIsLoadingSuggestions(false);
        }
      }
    }, SEARCH_DEBOUNCE_MS || 300);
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
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    suggestionChannelRef.current.cancel();
    searchChannelRef.current.cancel();
    paginationChannelRef.current.cancel();
    suggestionRequestIdRef.current += 1;
    searchRequestIdRef.current += 1;
    isFetchingMoreRef.current = false;
    setQuery('');
    setSuggestions([]);
    setSuggestionsStatus('idle');
    setSuggestionsError(null);
    setProducts([]);
    setTotalResults(0);
    setPage(1);
    setTotalPages(1);
    setIsLoadingSuggestions(false);
    setIsLoadingResults(false);
    setIsLoadingMore(false);
    setErrorMessage(null);
    setIsBudgetError(false);
    setIsBusyError(false);
    setPaginationError(null);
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
    <View style={[styles.rootContainer, { paddingTop: insets.top }, isDark && { backgroundColor: theme.colors.background }, style]}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} backgroundColor={isDark ? theme.colors.background : '#FFFFFF'} />

      {/* 1. Top Search Header */}
      <View style={[styles.headerRow, isDark && { backgroundColor: theme.colors.surface, borderBottomColor: theme.colors.border }]}>
        <TouchableOpacity
          onPress={onBack}
          activeOpacity={0.7}
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          style={styles.backBtn}
          accessibilityRole="button"
          accessibilityLabel="Back to previous screen"
        >
          <Icon name="chevron-back" size={24} color={isDark ? theme.colors.textPrimary : BRAND_COLORS.charcoal} />
        </TouchableOpacity>

        {/* Search Input Container */}
        <View style={[styles.searchInputWrapper, isDark && { backgroundColor: theme.colors.surfaceElevated }]}>
          <Icon name="search-outline" size={17} color="#6B7280" style={{ marginRight: 6 }} />
          <TextInput
            ref={inputRef}
            style={[styles.input, isDark && { color: theme.colors.textPrimary }]}
            value={query}
            onChangeText={handleQueryChange}
            onSubmitEditing={handleSubmitEditing}
            placeholder="Search groceries & essentials..."
            placeholderTextColor="#9CA3AF"
            returnKeyType="search"
            autoCapitalize="none"
            autoCorrect={false}
            selectionColor={isDark ? theme.colors.textPrimary : BRAND_COLORS.charcoal}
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
        ref={scrollRef}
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
              <>
                <TouchableOpacity
                  activeOpacity={0.7}
                  onPress={() => executeSearch(query, true, 1, selectedSort)}
                  style={styles.directSearchRow}
                >
                  <Icon name="search-outline" size={18} color={BRAND_COLORS.red} style={{ marginRight: 10 }} />
                  <Text style={styles.directSearchText}>
                    Search all results for "<Text style={{ fontWeight: '800' }}>{query.trim()}</Text>"
                  </Text>
                </TouchableOpacity>

                {suggestions.map((sug, idx) => (
                <TouchableOpacity
                  key={`sug-${sug.id || idx}`}
                  activeOpacity={0.7}
                  onPress={() => handleSelectQuery(sug.name)}
                  style={styles.suggestionRow}
                >
                  <View style={styles.suggestionThumbnailWrapper}>
                    {sug.image ? (
                      <Image
                        source={{ uri: optimizeCloudinaryImageUrl(sug.image, 240) }}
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
                      {isClosedShopSuggestion(sug) && (
                        <>
                          <Text style={styles.dotSeparator}>·</Text>
                          <Text style={styles.suggestionClosedTag}>Closed</Text>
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
                ))}
              </>
            ) : (
              <>
                {(suggestionsStatus === 'busy' || suggestionsStatus === 'error') && Boolean(suggestionsError) && (
                  <View style={styles.suggestionErrorBanner}>
                    <Text style={styles.suggestionErrorText}>{suggestionsError}</Text>
                    <TouchableOpacity
                      activeOpacity={0.8}
                      onPress={() => handleQueryChange(query)}
                      style={styles.suggestionRetryBtn}
                    >
                      <Text style={styles.suggestionRetryBtnText}>Retry</Text>
                    </TouchableOpacity>
                  </View>
                )}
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
              </>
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
                  : `${totalResults || products.length} ${(totalResults || products.length) === 1 ? 'result' : 'results'}`}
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

            {/* Optional Nearby-Towns Fallback Notice */}
            {showingNearbyTowns && !isLoadingResults && products.length > 0 && (
              <View style={styles.nearbyFallbackBanner}>
                <Icon name="compass-outline" size={14} color="#B45309" style={{ marginRight: 6 }} />
                <Text style={styles.nearbyFallbackText}>
                  Showing matching products from nearby towns
                </Text>
              </View>
            )}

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
              <View style={[styles.errorContainer, (isBudgetError || isBusyError) && styles.budgetErrorContainer]}>
                <Icon
                  name={(isBudgetError || isBusyError) ? 'time-outline' : 'cloud-offline-outline'}
                  size={36}
                  color={(isBudgetError || isBusyError) ? '#B45309' : '#DC2626'}
                />
                <Text style={[styles.errorTitle, (isBudgetError || isBusyError) && styles.budgetErrorTitle]}>
                  {isBusyError ? 'Search Temporarily Busy' : (isBudgetError ? 'Search Needs More Detail' : 'Search Failed')}
                </Text>
                <Text style={[styles.errorMessage, (isBudgetError || isBusyError) && styles.budgetErrorMessage]}>
                  {errorMessage}
                </Text>
                <View style={styles.errorActionsRow}>
                  <TouchableOpacity
                    activeOpacity={0.8}
                    onPress={() => executeSearch(query, true, 1, selectedSort)}
                    style={styles.retryBtn}
                  >
                    <Text style={styles.retryBtnText}>Retry</Text>
                  </TouchableOpacity>
                  {isBudgetError && (
                    <TouchableOpacity
                      activeOpacity={0.8}
                      onPress={() => inputRef.current?.focus()}
                      style={styles.refineBtn}
                    >
                      <Text style={styles.refineBtnText}>Refine Search</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            ) : products.length === 0 ? (
              <View style={styles.emptyContainer}>
                <Icon name="search-outline" size={42} color="#9CA3AF" />
                <Text style={[styles.emptyTitle, isDark && { color: theme.colors.textPrimary }]}>
                  No Matching Products
                </Text>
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
                <View style={styles.emptyCategoryPills}>
                  {POPULAR_CATEGORIES.map((cat) => (
                    <TouchableOpacity
                      key={`empty-cat-${cat.name}`}
                      activeOpacity={0.75}
                      onPress={() => handleSelectQuery(cat.name)}
                      style={[styles.emptyCategoryPill, isDark && { backgroundColor: theme.colors.surfaceElevated, borderColor: theme.colors.border }]}
                    >
                      <Text style={[styles.emptyCategoryPillText, isDark && { color: theme.colors.textSecondary }]}>
                        {cat.name}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            ) : (
              <View style={styles.gridContainer}>
                {products.map((product, idx) => {
                  const pid = String(product.id || product._id || `search-prod-${idx}`);
                  const presentation = resolveProductCardPresentation(product);
                  const qty = lookupCartQuantity(cartQuantities, product, presentation);
                  const isWishlisted = wishlistIds.includes(pid);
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

            {/* Pagination Loader or Pagination Retry Bar */}
            {isLoadingMore && (
              <View style={styles.paginationLoader}>
                <ActivityIndicator size="small" color={BRAND_COLORS.red} />
                <Text style={styles.paginationText}>Loading more products...</Text>
              </View>
            )}
            {Boolean(paginationError) && !isLoadingMore && products.length > 0 && (
              <View style={styles.paginationErrorBar}>
                <Text style={styles.paginationErrorText}>{paginationError}</Text>
                <TouchableOpacity
                  activeOpacity={0.8}
                  onPress={() => executeSearch(query, false, page + 1, selectedSort)}
                  style={styles.paginationRetryBtn}
                >
                  <Text style={styles.paginationRetryBtnText}>Retry</Text>
                </TouchableOpacity>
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
  suggestionClosedTag: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#B91C1C'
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
  suggestionErrorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFBEB',
    borderColor: '#FCD34D',
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginBottom: 8
  },
  suggestionErrorText: {
    flex: 1,
    fontSize: 11.5,
    color: '#92400E',
    marginRight: 8
  },
  suggestionRetryBtn: {
    backgroundColor: '#B45309',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6
  },
  suggestionRetryBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#FFFFFF'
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
  nearbyFallbackBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
    marginBottom: 12
  },
  nearbyFallbackText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#92400E',
    flex: 1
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
  },
  budgetErrorContainer: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
    borderWidth: 1
  },
  budgetErrorTitle: {
    color: '#92400E'
  },
  budgetErrorMessage: {
    color: '#78350F'
  },
  errorActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10
  },
  refineBtn: {
    backgroundColor: '#111827',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 8
  },
  refineBtnText: {
    color: '#FFE500',
    fontSize: 12,
    fontWeight: '700'
  },
  emptyCategoryPills: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
    marginTop: 14
  },
  emptyCategoryPill: {
    backgroundColor: '#F3F4F6',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 5
  },
  emptyCategoryPillText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#374151'
  },
  paginationErrorBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    gap: 10
  },
  paginationErrorText: {
    fontSize: 11.5,
    color: '#B91C1C',
    fontWeight: '600'
  },
  paginationRetryBtn: {
    backgroundColor: '#DC2626',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6
  },
  paginationRetryBtnText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700'
  }
});

export default SearchScreen;
