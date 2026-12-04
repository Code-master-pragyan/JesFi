import React, { useEffect, useState, useRef, useCallback } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ViewStyle
} from 'react-native';
import { BRAND_COLORS } from '../../../design-system/theme/colors';
import { Icon } from '../../../design-system/components/Navigation/Icon';
import { SectionHeader } from '../../../design-system/components/Surface/SectionHeader';
import {
  ShopItemData,
  shopDiscoveryService,
  isValidCoordinate
} from '../../../services/shopDiscoveryService';
import { NearbyShopCard } from './NearbyShopCard';
import { NearbyShopsSkeleton } from './NearbyShopsSkeleton';
import { NearbyShopsEmptyState, NearbyShopsEmptyStateType } from './NearbyShopsEmptyState';

export interface NearbyShopsSectionProps {
  title?: string;
  subtitle?: string;
  townId?: string;
  coords?: { lat: number; lng: number } | null;
  locationAddress?: string;
  isLocationPermissionDenied?: boolean;
  shops?: ShopItemData[];
  onSelectShop?: (shop: ShopItemData) => void;
  onSeeAll?: () => void;
  onSelectLocation?: () => void;
  style?: ViewStyle;
}

/**
 * Stage 3.3.2B — Nearby Shops Discovery Section
 * 
 * Features:
 * - Real backend geospatial shop discovery (GET /api/shops?townId=:townId&lat=:lat&lng=:lng)
 * - Nearest-first distance-aware ordering when location coordinates are available
 * - Graceful loading (NearbyShopsSkeleton), empty (NearbyShopsEmptyState), and error recovery
 * - Flawless nested horizontal scrolling on Android (nestedScrollEnabled + directionalLock)
 */
export const NearbyShopsSection: React.FC<NearbyShopsSectionProps> = ({
  title = 'Shops Near You',
  subtitle = 'Discover stores delivering to your location',
  townId,
  coords,
  locationAddress,
  isLocationPermissionDenied = false,
  shops: externalShops,
  onSelectShop,
  onSeeAll,
  onSelectLocation,
  style
}) => {
  const [internalShops, setInternalShops] = useState<ShopItemData[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Track active request ID to ignore stale responses when location changes
  const requestIdRef = useRef<number>(0);
  const isMountedRef = useRef<boolean>(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const fetchShops = useCallback(async () => {
    // If external shops are provided, bypass internal network request
    if (externalShops !== undefined) {
      return;
    }

    if (isLocationPermissionDenied && !coords && !locationAddress) {
      return;
    }

    const currentRequestId = ++requestIdRef.current;
    setIsLoading(true);
    setErrorMessage(null);

    try {
      // 1. Resolve active town if townId not directly supplied
      let activeTownId = townId;
      if (!activeTownId) {
        const towns = await shopDiscoveryService.getActiveTowns();
        if (coords && isValidCoordinate(coords.lat, coords.lng)) {
          const resolved = shopDiscoveryService.resolveTownForCoordinates(coords.lat, coords.lng, towns);
          activeTownId = resolved?.id || towns[0]?.id;
        } else {
          activeTownId = towns[0]?.id;
        }
      }

      if (!activeTownId) {
        if (isMountedRef.current && currentRequestId === requestIdRef.current) {
          setInternalShops([]);
          setIsLoading(false);
        }
        return;
      }

      // 2. Fetch shops with real coordinates if available
      const lat = coords?.lat ?? null;
      const lng = coords?.lng ?? null;

      const results = await shopDiscoveryService.getNearbyShops({
        townId: activeTownId,
        lat,
        lng
      });

      if (isMountedRef.current && currentRequestId === requestIdRef.current) {
        setInternalShops(results);
        setIsLoading(false);
      }
    } catch (err: any) {
      if (isMountedRef.current && currentRequestId === requestIdRef.current) {
        setErrorMessage(err.message || 'Failed to retrieve shops');
        setIsLoading(false);
      }
    }
  }, [townId, coords?.lat, coords?.lng, locationAddress, isLocationPermissionDenied, externalShops]);

  useEffect(() => {
    fetchShops();
  }, [fetchShops]);

  // Real-time synchronization: subscribe to shop status updates and clean up on unmount
  useEffect(() => {
    const unsubscribe = shopDiscoveryService.subscribeToShopStatus((payload) => {
      if (!isMountedRef.current) return;
      setInternalShops((prevShops) =>
        prevShops.map((s) => {
          const sId = s.id || s._id;
          if (sId === payload.shopId) {
            return {
              ...s,
              ...(payload.isAcceptingOrders !== undefined ? { isAcceptingOrders: payload.isAcceptingOrders } : {}),
              ...(payload.isActive !== undefined ? { isActive: payload.isActive } : {})
            };
          }
          return s;
        })
      );
    });

    return () => {
      unsubscribe();
    };
  }, []);

  // Determine current active shop list
  const shops = externalShops !== undefined ? externalShops : internalShops;

  // Determine visual state
  const hasNoLocation = !coords && !locationAddress && !townId && !isLocationPermissionDenied && externalShops === undefined;

  let emptyStateKind: NearbyShopsEmptyStateType | null = null;
  if (errorMessage) {
    emptyStateKind = 'error';
  } else if (isLocationPermissionDenied && !coords && !locationAddress) {
    emptyStateKind = 'permission_denied';
  } else if (hasNoLocation) {
    emptyStateKind = 'no_location';
  } else if (!isLoading && shops.length === 0) {
    emptyStateKind = 'no_shops';
  }

  return (
    <View style={[styles.container, style]}>
      {/* Section Header */}
      <View style={styles.headerRow}>
        <View style={styles.headerTextWrapper}>
          <Text style={styles.sectionTitle}>{title}</Text>
          <Text style={styles.sectionSubtitle}>{subtitle}</Text>
        </View>

        {Boolean(onSeeAll && shops.length > 0) && (
          <TouchableOpacity
            activeOpacity={0.7}
            onPress={onSeeAll}
            style={styles.seeAllButton}
            accessibilityRole="button"
            accessibilityLabel="See all nearby shops"
          >
            <Text style={styles.seeAllText}>See all</Text>
            <Icon name="chevron-forward" size={12} color={BRAND_COLORS.red} style={{ marginLeft: 2 }} />
          </TouchableOpacity>
        )}
      </View>

      {/* Content Body: Loading | Empty/Error | Horizontal Shop List */}
      {isLoading ? (
        <NearbyShopsSkeleton cardCount={3} />
      ) : emptyStateKind ? (
        <NearbyShopsEmptyState
          state={emptyStateKind}
          errorMessage={errorMessage || undefined}
          onAction={emptyStateKind === 'error' || emptyStateKind === 'no_shops' ? fetchShops : onSelectLocation}
        />
      ) : (
        <ScrollView
          horizontal={true}
          nestedScrollEnabled={true}
          keyboardShouldPersistTaps="handled"
          directionalLockEnabled={true}
          showsHorizontalScrollIndicator={false}
          scrollEventThrottle={16}
          contentContainerStyle={styles.scrollContent}
        >
          {shops.map((shop, idx) => {
            const key = shop.id || shop._id || `shop-${idx}`;
            return (
              <NearbyShopCard
                key={key}
                shop={shop}
                onPress={onSelectShop}
              />
            );
          })}
        </ScrollView>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginVertical: 14,
    width: '100%'
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    marginBottom: 10
  },
  headerTextWrapper: {
    flex: 1,
    marginRight: 8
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
  seeAllButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: 4
  },
  seeAllText: {
    fontSize: 12,
    fontWeight: '800',
    color: BRAND_COLORS.red
  },
  scrollContent: {
    paddingHorizontal: 16,
    flexDirection: 'row'
  }
});
