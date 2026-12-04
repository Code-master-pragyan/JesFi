import React, { useEffect, useState, useRef, useCallback } from 'react';
import {
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ViewStyle
} from 'react-native';
import { BRAND_COLORS } from '../../../design-system/theme/colors';
import { Icon } from '../../../design-system/components/Navigation/Icon';
import { ShopItemData } from '../../../services/shopDiscoveryService';
import {
  ShopProductItem,
  ProductSortOption,
  productDiscoveryService
} from '../../../services/productDiscoveryService';
import { ProductCategoryRail } from './ProductCategoryRail';
import { ProductSortControl } from './ProductSortControl';
import { ProductGrid } from './ProductGrid';
import { ProductSkeleton } from './ProductSkeleton';
import { ProductEmptyState, ProductEmptyStateType } from './ProductEmptyState';

export interface ProductDiscoverySectionProps {
  selectedShop?: ShopItemData | null;
  townId?: string;
  coords?: { lat: number; lng: number } | null;
  cartQuantities?: Record<string, number>;
  onChangeShop?: () => void;
  onAddToCart?: (product: ShopProductItem) => void;
  onIncrement?: (product: ShopProductItem) => void;
  onDecrement?: (product: ShopProductItem) => void;
  onPressProduct?: (product: ShopProductItem) => void;
  wishlistIds?: string[];
  onToggleWishlist?: (product: ShopProductItem) => void;
  style?: ViewStyle;
}

/**
 * Stage 3.3.2C — Shop-Scoped Product Discovery Section
 * 
 * Provides:
 * 1. Section heading ("Fresh Picks" / "Everyday essentials from your selected shop")
 * 2. Selected shop context banner showing active store and quick change action
 * 3. Horizontal category filter rail scoped to the shop
 * 4. Product sorting controls (Recommended, Price: Low to High, Price: High to Low)
 * 5. Responsive two-column product grid with quantity steppers and cart integration
 * 6. Non-blocking skeletons and tailored empty/error recovery states
 */
export const ProductDiscoverySection: React.FC<ProductDiscoverySectionProps> = ({
  selectedShop,
  townId,
  coords,
  cartQuantities = {},
  onChangeShop,
  onAddToCart,
  onIncrement,
  onDecrement,
  onPressProduct,
  wishlistIds = [],
  onToggleWishlist,
  style
}) => {
  const [products, setProducts] = useState<ShopProductItem[]>([]);
  const [categories, setCategories] = useState<string[]>(['All']);
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [selectedSort, setSelectedSort] = useState<ProductSortOption>('name_asc');
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const requestIdRef = useRef<number>(0);
  const isMountedRef = useRef<boolean>(true);

  const activeShopId = selectedShop?.id || selectedShop?._id;
  const activeTownId = townId || selectedShop?.town?.id;
  const isShopClosed = selectedShop && (selectedShop.isActive === false || selectedShop.isAcceptingOrders === false);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // Fetch shop categories whenever selected shop changes
  useEffect(() => {
    let isCurrent = true;
    async function loadCategories() {
      try {
        const cats = await productDiscoveryService.getShopCategories(activeShopId, activeTownId);
        if (isCurrent && isMountedRef.current) {
          setCategories(cats);
          setSelectedCategory('All'); // Reset category when switching shops
        }
      } catch {
        if (isCurrent && isMountedRef.current) {
          setCategories(['All']);
        }
      }
    }
    loadCategories();
    return () => {
      isCurrent = false;
    };
  }, [activeShopId, activeTownId]);

  // Fetch products for the selected shop, category, and sort option
  const fetchProducts = useCallback(async () => {
    const currentRequestId = ++requestIdRef.current;
    setIsLoading(true);
    setErrorMessage(null);

    try {
      const res = await productDiscoveryService.getShopProducts({
        shopId: activeShopId,
        townId: activeTownId,
        category: selectedCategory,
        sort: selectedSort,
        lat: coords?.lat,
        lng: coords?.lng,
        limit: 30
      });

      if (isMountedRef.current && currentRequestId === requestIdRef.current) {
        setProducts(res.products);
        setIsLoading(false);
      }
    } catch (err: any) {
      if (isMountedRef.current && currentRequestId === requestIdRef.current) {
        setErrorMessage(err.message || 'Failed to load products');
        setIsLoading(false);
      }
    }
  }, [activeShopId, activeTownId, selectedCategory, selectedSort, coords?.lat, coords?.lng]);

  useEffect(() => {
    fetchProducts();
  }, [fetchProducts]);

  // Determine empty state kind
  let emptyStateKind: ProductEmptyStateType | null = null;
  if (errorMessage) {
    emptyStateKind = 'error';
  } else if (!isLoading && products.length === 0) {
    if (selectedCategory !== 'All') {
      emptyStateKind = 'no_category_products';
    } else {
      emptyStateKind = 'no_products';
    }
  }

  const handleEmptyStateAction = () => {
    if (emptyStateKind === 'error') {
      fetchProducts();
    } else if (emptyStateKind === 'no_category_products') {
      setSelectedCategory('All');
    } else if (emptyStateKind === 'no_products') {
      onChangeShop?.();
    }
  };

  return (
    <View style={[styles.container, style]}>
      {/* 1. Section Header */}
      <View style={styles.headerWrapper}>
        <Text style={styles.sectionTitle}>Fresh Picks</Text>
        <Text style={styles.sectionSubtitle}>Everyday essentials from your selected shop</Text>
      </View>

      {/* 2. Selected Shop Context Banner */}
      {Boolean(selectedShop) && (
        <View style={styles.shopContextBanner}>
          <View style={styles.shopInfoLeft}>
            <View style={styles.shopIconCircle}>
              <Icon name="storefront-outline" size={16} color={BRAND_COLORS.charcoal} />
            </View>
            <View style={styles.shopTextWrapper}>
              <View style={styles.shopTitleRow}>
                <Text style={styles.shoppingFromLabel}>Shopping from</Text>
                <Text style={styles.shopName} numberOfLines={1}>{selectedShop?.name}</Text>
              </View>
              <View style={styles.shopMetaRow}>
                <Text style={styles.shopCategory}>{selectedShop?.category}</Text>
                {typeof selectedShop?.distanceKm === 'number' && (
                  <>
                    <Text style={styles.metaDivider}>·</Text>
                    <Icon name="location-outline" size={11} color="#6B7280" style={{ marginRight: 2 }} />
                    <Text style={styles.shopDistance}>{selectedShop.distanceKm.toFixed(1)} km away</Text>
                  </>
                )}
              </View>
            </View>
          </View>

          {Boolean(onChangeShop) && (
            <TouchableOpacity
              activeOpacity={0.7}
              onPress={onChangeShop}
              style={styles.changeShopBtn}
              accessibilityRole="button"
              accessibilityLabel="Change selected store"
            >
              <Text style={styles.changeShopText}>Change</Text>
              <Icon name="swap-horizontal" size={12} color={BRAND_COLORS.red} style={{ marginLeft: 2 }} />
            </TouchableOpacity>
          )}
        </View>
      )}

      {/* 2b. Closed Store Notice Banner */}
      {Boolean(isShopClosed) && (
        <View style={styles.shopClosedBanner}>
          <Icon name="alert-circle-outline" size={15} color="#DC2626" style={{ marginRight: 6 }} />
          <Text style={styles.shopClosedText}>
            {selectedShop?.isActive === false
              ? 'This store is currently inactive.'
              : 'This store is temporarily closed and not accepting new orders.'}
          </Text>
        </View>
      )}

      {/* 3. Category Filter Rail */}
      {categories.length > 1 && (
        <ProductCategoryRail
          categories={categories}
          selectedCategory={selectedCategory}
          onSelectCategory={(cat) => setSelectedCategory(cat)}
        />
      )}

      {/* 4. Sorting Control */}
      <ProductSortControl
        currentSort={selectedSort}
        onSelectSort={(sort) => setSelectedSort(sort)}
      />

      {/* 5. Product Grid / Skeleton / Empty State */}
      {isLoading ? (
        <ProductSkeleton cardCount={4} />
      ) : emptyStateKind ? (
        <ProductEmptyState
          type={emptyStateKind}
          categoryName={selectedCategory}
          errorMessage={errorMessage || undefined}
          onAction={handleEmptyStateAction}
        />
      ) : (
        <ProductGrid
          products={products}
          cartQuantities={cartQuantities}
          wishlistIds={wishlistIds}
          onAddToCart={onAddToCart}
          onIncrement={onIncrement}
          onDecrement={onDecrement}
          onPressProduct={onPressProduct}
          onToggleWishlist={onToggleWishlist}
        />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    width: '100%',
    marginTop: 6,
    marginBottom: 16
  },
  headerWrapper: {
    paddingHorizontal: 16,
    marginBottom: 8
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '900',
    color: BRAND_COLORS.charcoal,
    letterSpacing: -0.4
  },
  sectionSubtitle: {
    fontSize: 12,
    color: '#6B7280',
    marginTop: 2
  },
  shopContextBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F9FAFB',
    marginHorizontal: 16,
    marginVertical: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E5E7EB'
  },
  shopInfoLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 8
  },
  shopIconCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#FFFBEA',
    borderWidth: 1,
    borderColor: '#FEF3C7',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10
  },
  shopTextWrapper: {
    flex: 1
  },
  shopTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap'
  },
  shoppingFromLabel: {
    fontSize: 11,
    color: '#6B7280',
    marginRight: 4
  },
  shopName: {
    fontSize: 12,
    fontWeight: '800',
    color: BRAND_COLORS.charcoal
  },
  shopMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 1
  },
  shopCategory: {
    fontSize: 10,
    fontWeight: '700',
    color: '#9CA3AF'
  },
  metaDivider: {
    fontSize: 10,
    color: '#D1D5DB',
    marginHorizontal: 4
  },
  shopDistance: {
    fontSize: 10,
    color: '#6B7280'
  },
  changeShopBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 4,
    paddingHorizontal: 8,
    backgroundColor: '#FFFFFF',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#FEE2E2'
  },
  changeShopText: {
    fontSize: 11,
    fontWeight: '700',
    color: BRAND_COLORS.red
  },
  shopClosedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FCA5A5',
    borderRadius: 8,
    paddingVertical: 7,
    paddingHorizontal: 10,
    marginBottom: 12
  },
  shopClosedText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#991B1B',
    flex: 1
  }
});

export default ProductDiscoverySection;
