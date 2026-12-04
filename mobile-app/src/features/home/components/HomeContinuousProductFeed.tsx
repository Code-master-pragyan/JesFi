import React, {
  useState,
  useEffect,
  useRef,
  useCallback,
  useImperativeHandle,
  forwardRef
} from 'react';
import {
  ActivityIndicator,
  Dimensions,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ViewStyle
} from 'react-native';
import { BRAND_COLORS } from '../../../design-system/theme/colors';
import { Icon } from '../../../design-system/components/Navigation/Icon';
import {
  productDiscoveryService,
  ShopProductItem
} from '../../../services/productDiscoveryService';
import { CompactProductCard } from './CompactProductCard';

export interface HomeContinuousProductFeedProps {
  townId?: string;
  coords?: { lat: number; lng: number } | null;
  selectedCategory?: string;
  cartQuantities?: Record<string, number>;
  wishlistIds?: string[];
  onAddToCart?: (product: any) => void;
  onIncrement?: (product: any) => void;
  onDecrement?: (product: any) => void;
  onPressProduct?: (product: any) => void;
  onToggleWishlist?: (product: any) => void;
  onSelectShop?: (shop: any) => void;
  style?: ViewStyle;
}

export interface HomeContinuousProductFeedRef {
  loadNextPage: () => void;
  refreshFeed: () => Promise<void>;
  isLoading: boolean;
}

const PAGE_SIZE = 10; // Loads 10 products per batch for fast zero-lag scrolling

/**
 * Phase 5 — Home Screen Continuous Infinite-Scroll Product Feed
 * 
 * Features:
 * - Server-backed pagination loading products from nearby shops in batches of 18.
 * - Authoritative nearest-store-first ordering (`distance_asc`) across pages.
 * - Preserves independent multi-shop listings for the same product.
 * - Responsive 3-column layout using `CompactProductCard`.
 * - In-flight deduplication and collision protection.
 * - Graceful loading, empty, error, and end-of-feed states.
 */
export const HomeContinuousProductFeed = forwardRef<
  HomeContinuousProductFeedRef,
  HomeContinuousProductFeedProps
>(({
  townId,
  coords = null,
  selectedCategory = 'All',
  cartQuantities = {},
  wishlistIds = [],
  onAddToCart,
  onIncrement,
  onDecrement,
  onPressProduct,
  onToggleWishlist,
  onSelectShop,
  style
}, ref) => {
  const screenWidth = Dimensions.get('window').width;
  const columnWidth = Math.floor((screenWidth - 24 - 16) / 3);

  const [products, setProducts] = useState<ShopProductItem[]>([]);
  const [page, setPage] = useState<number>(1);
  const [totalPages, setTotalPages] = useState<number>(1);
  const [totalCount, setTotalCount] = useState<number>(0);
  const [isLoadingFirstPage, setIsLoadingFirstPage] = useState<boolean>(true);
  const [isLoadingMore, setIsLoadingMore] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [failedLoadMore, setFailedLoadMore] = useState<boolean>(false);

  // Guards for concurrency, staleness, and deduplication
  const inFlightRef = useRef<boolean>(false);
  const requestIdRef = useRef<number>(0);
  const seenIdsRef = useRef<Set<string>>(new Set<string>());
  const isMountedRef = useRef<boolean>(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // Primary Feed Fetcher
  const fetchPage = useCallback(async (
    targetPage: number,
    isFresh = false,
    bypassCache = false
  ) => {
    if (inFlightRef.current && !isFresh) {
      return;
    }

    inFlightRef.current = true;
    const currentRequestId = ++requestIdRef.current;

    if (isFresh) {
      setIsLoadingFirstPage(true);
      setErrorMessage(null);
      setFailedLoadMore(false);
    } else {
      setIsLoadingMore(true);
      setFailedLoadMore(false);
    }

    try {
      const response = await productDiscoveryService.getShopProducts({
        townId,
        category: selectedCategory === 'All' ? undefined : selectedCategory,
        sort: 'distance_asc',
        lat: coords?.lat ?? null,
        lng: coords?.lng ?? null,
        page: targetPage,
        limit: PAGE_SIZE,
        bypassCache
      });

      if (!isMountedRef.current || currentRequestId !== requestIdRef.current) {
        return;
      }

      const incoming = response.products || [];

      if (isFresh) {
        seenIdsRef.current.clear();
        const freshList: ShopProductItem[] = [];
        for (const item of incoming) {
          const key = String(item.id || item._id);
          if (!seenIdsRef.current.has(key)) {
            seenIdsRef.current.add(key);
            freshList.push(item);
          }
        }
        setProducts(freshList);
      } else {
        const appended: ShopProductItem[] = [];
        for (const item of incoming) {
          const key = String(item.id || item._id);
          if (!seenIdsRef.current.has(key)) {
            seenIdsRef.current.add(key);
            appended.push(item);
          }
        }
        setProducts(prev => [...prev, ...appended]);
      }

      setPage(response.page || targetPage);
      setTotalPages(response.totalPages || 1);
      setTotalCount(response.total || incoming.length);
    } catch (err: any) {
      if (isMountedRef.current && currentRequestId === requestIdRef.current) {
        if (isFresh) {
          setErrorMessage(err.message || 'Unable to load products near you.');
        } else {
          setFailedLoadMore(true);
        }
      }
    } finally {
      inFlightRef.current = false;
      if (isMountedRef.current && currentRequestId === requestIdRef.current) {
        setIsLoadingFirstPage(false);
        setIsLoadingMore(false);
      }
    }
  }, [townId, coords, selectedCategory]);

  // Initial Load and Filter/Location Resets
  useEffect(() => {
    fetchPage(1, true, false);
  }, [townId, coords?.lat, coords?.lng, selectedCategory]);

  // Load Next Page Trigger (guarded against concurrent execution)
  const loadNextPage = useCallback(() => {
    if (inFlightRef.current || isLoadingFirstPage || isLoadingMore) {
      return;
    }
    if (page < totalPages) {
      fetchPage(page + 1, false, false);
    }
  }, [page, totalPages, isLoadingFirstPage, isLoadingMore, fetchPage]);

  // Pull-to-refresh Trigger
  const refreshFeed = useCallback(async () => {
    productDiscoveryService.clearCache();
    await fetchPage(1, true, true);
  }, [fetchPage]);

  // Expose imperative methods to parent HomeScreen
  useImperativeHandle(ref, () => ({
    loadNextPage,
    refreshFeed,
    isLoading: isLoadingFirstPage || isLoadingMore
  }), [loadNextPage, refreshFeed, isLoadingFirstPage, isLoadingMore]);

  const hasReachedEnd = page >= totalPages && products.length > 0 && !isLoadingFirstPage;

  return (
    <View style={[styles.container, style]}>
      {/* 1. Feed Header / Minimal Discovery Label */}
      <View style={styles.headerRow}>
        <View style={styles.titleWrapper}>
          <Text style={styles.feedTitle}>
            {selectedCategory === 'All' ? 'Explore Products Near You' : selectedCategory}
          </Text>
          {totalCount > 0 && (
            <Text style={styles.feedSubtitle}>
              {totalCount} items from local stores delivering to your doorstep
            </Text>
          )}
        </View>

        {typeof coords?.lat === 'number' && (
          <View style={styles.nearestBadge}>
            <Icon name="navigate-circle-outline" size={12} color="#15803D" style={{ marginRight: 3 }} />
            <Text style={styles.nearestBadgeText}>Nearest First</Text>
          </View>
        )}
      </View>

      {/* 2. Primary 3-Column Product Grid / Skeleton / Error */}
      {isLoadingFirstPage ? (
        <View style={styles.skeletonGrid}>
          {[1, 2, 3, 4, 5, 6].map(i => (
            <View key={`feed-skeleton-${i}`} style={[styles.skeletonCard, { width: columnWidth }]}>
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
          <Text style={styles.errorTitle}>Failed to Load Feed</Text>
          <Text style={styles.errorMessage}>{errorMessage}</Text>
          <TouchableOpacity
            activeOpacity={0.8}
            onPress={() => fetchPage(1, true, true)}
            style={styles.retryBtn}
            accessibilityRole="button"
            accessibilityLabel="Retry loading product feed"
          >
            <Text style={styles.retryBtnText}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : products.length === 0 ? (
        <View style={styles.emptyContainer}>
          <Icon name="basket-outline" size={44} color="#9CA3AF" />
          <Text style={styles.emptyTitle}>No Products Available</Text>
          <Text style={styles.emptyMessage}>
            {selectedCategory !== 'All'
              ? `No products found in the "${selectedCategory}" category from nearby shops.`
              : 'There are no products currently listed by shops in this area.'}
          </Text>
          <TouchableOpacity
            activeOpacity={0.8}
            onPress={() => fetchPage(1, true, true)}
            style={styles.refreshEmptyBtn}
          >
            <Text style={styles.refreshEmptyBtnText}>Refresh Feed</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <View style={styles.gridContainer}>
          {products.map((product, idx) => {
            const pId = String(product.id || product._id || `feed-prod-${idx}`);
            const qty = cartQuantities[pId] || 0;
            const isWishlisted = wishlistIds.includes(pId);
            const deliveryTime = product.deliveryEstimate || product.deliveryTime || (
              typeof product.distanceKm === 'number'
                ? (product.distanceKm < 1.5 ? '10 mins' : product.distanceKm < 3.0 ? '12 mins' : product.distanceKm < 5.0 ? '15 mins' : `${Math.round(product.distanceKm * 4 + 6)} mins`)
                : '10 mins'
            );

            return (
              <View
                key={`feed-card-${pId}`}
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

      {/* 3. Bottom Pagination States: Loading More, Failed Retry, or End of Feed */}
      {isLoadingMore && (
        <View style={styles.paginationLoadingContainer}>
          <ActivityIndicator size="small" color={BRAND_COLORS.red} />
          <Text style={styles.paginationLoadingText}>Loading more fresh products...</Text>
        </View>
      )}

      {failedLoadMore && (
        <View style={styles.failedLoadMoreContainer}>
          <Text style={styles.failedLoadMoreText}>Could not load more items.</Text>
          <TouchableOpacity
            activeOpacity={0.75}
            onPress={loadNextPage}
            style={styles.retryPageBtn}
          >
            <Text style={styles.retryPageBtnText}>Tap to Retry</Text>
          </TouchableOpacity>
        </View>
      )}

      {hasReachedEnd && (
        <View style={styles.endOfFeedContainer}>
          <View style={styles.endOfFeedDivider} />
          <Text style={styles.endOfFeedText}>You've seen all products near you</Text>
          <View style={styles.endOfFeedDivider} />
        </View>
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    width: '100%',
    paddingTop: 12
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    marginBottom: 10
  },
  titleWrapper: {
    flex: 1,
    marginRight: 8
  },
  feedTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#111827'
  },
  feedSubtitle: {
    fontSize: 11,
    color: '#6B7280',
    marginTop: 2
  },
  nearestBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6
  },
  nearestBadgeText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#15803D'
  },
  gridContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 12,
    gap: 8,
    width: '100%'
  },
  gridCell: {
    // Dynamic width (columnWidth)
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
    padding: 28,
    backgroundColor: '#FEF2F2',
    borderRadius: 12,
    marginHorizontal: 12,
    marginTop: 6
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
    marginBottom: 12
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
  refreshEmptyBtn: {
    marginTop: 12,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#111827'
  },
  refreshEmptyBtnText: {
    color: '#FFE500',
    fontSize: 12,
    fontWeight: '800'
  },
  paginationLoadingContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 18,
    gap: 8
  },
  paginationLoadingText: {
    fontSize: 12,
    color: '#6B7280',
    fontWeight: '600'
  },
  failedLoadMoreContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14
  },
  failedLoadMoreText: {
    fontSize: 12,
    color: '#991B1B',
    marginBottom: 6
  },
  retryPageBtn: {
    backgroundColor: '#F3F4F6',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 6
  },
  retryPageBtnText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#111827'
  },
  endOfFeedContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 24,
    paddingHorizontal: 16
  },
  endOfFeedDivider: {
    flex: 1,
    height: 1,
    backgroundColor: '#E5E7EB'
  },
  endOfFeedText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#9CA3AF',
    marginHorizontal: 10
  }
});

export default HomeContinuousProductFeed;
