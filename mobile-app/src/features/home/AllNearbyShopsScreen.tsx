import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
  Platform,
  RefreshControl,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { BRAND_COLORS } from '../../design-system/theme/colors';
import { Icon } from '../../design-system/components/Navigation/Icon';
import { doesShopMatchCategory, getShopOpenStatus, shopDiscoveryService, ShopItemData } from '../../services/shopDiscoveryService';
import { optimizeCloudinaryImageUrl } from '../../utils/mediaUrl';

export interface AllNearbyShopsScreenProps {
  townId?: string | null;
  userLat?: number | null;
  userLng?: number | null;
  currentAddress?: string;
  selectedCategory?: string;
  onBack: () => void;
  onSelectShop: (shop: ShopItemData) => void;
  isVisible?: boolean;
}

export const AllNearbyShopsScreen: React.FC<AllNearbyShopsScreenProps> = ({
  townId,
  userLat,
  userLng,
  currentAddress,
  selectedCategory = 'All',
  onBack,
  onSelectShop,
  isVisible = true,
}) => {
  const insets = useSafeAreaInsets();
  const [shops, setShops] = useState<ShopItemData[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const listRef = useRef<FlatList>(null);
  const lastScrollYRef = useRef<number>(0);
  const wasVisibleRef = useRef<boolean>(isVisible);

  useEffect(() => {
    if (isVisible && !wasVisibleRef.current && lastScrollYRef.current > 0) {
      const targetY = lastScrollYRef.current;
      requestAnimationFrame(() => {
        listRef.current?.scrollToOffset({ offset: targetY, animated: false });
      });
    }
    wasVisibleRef.current = isVisible;
  }, [isVisible]);

  const loadShops = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setErrorMsg(null);

    try {
      const results = await shopDiscoveryService.getNearbyShops({
        lat: userLat ?? null,
        lng: userLng ?? null,
      });

      const sorted = [...results].sort((a, b) => {
        const distA = typeof a.distanceKm === 'number' ? a.distanceKm : Number.POSITIVE_INFINITY;
        const distB = typeof b.distanceKm === 'number' ? b.distanceKm : Number.POSITIVE_INFINITY;
        return distA - distB;
      });
      setShops(sorted);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to load nearby shops right now.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [userLat, userLng]);

  const hasLoadedRef = useRef<boolean>(false);
  const needsRefreshRef = useRef<boolean>(false);
  const lastLoadFnRef = useRef(loadShops);

  useEffect(() => {
    const loaderChanged = lastLoadFnRef.current !== loadShops;
    lastLoadFnRef.current = loadShops;
    if (!isVisible) {
      if (loaderChanged || !hasLoadedRef.current) {
        needsRefreshRef.current = true;
      }
      return;
    }
    if (!hasLoadedRef.current || loaderChanged || needsRefreshRef.current) {
      hasLoadedRef.current = true;
      needsRefreshRef.current = false;
      loadShops();
    }
  }, [loadShops, isVisible]);

  const normalizedCategory = String(selectedCategory || 'All').trim();
  const hasActiveCategory = Boolean(normalizedCategory && normalizedCategory.toLowerCase() !== 'all');

  const filteredShops = useMemo(() => {
    const categoryMatched = shops.filter((s) => doesShopMatchCategory(s, selectedCategory));
    const q = searchQuery.trim().toLowerCase();
    if (!q) return categoryMatched;
    return categoryMatched.filter(
      (s) =>
        String(s.name || '').toLowerCase().includes(q) ||
        String(s.category || '').toLowerCase().includes(q)
    );
  }, [shops, selectedCategory, searchQuery]);

  return (
    <SafeAreaView style={styles.root} edges={['bottom']}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />

      {/* Header */}
      <View
        style={[
          styles.header,
          { paddingTop: Platform.OS === 'android' ? Math.max(insets.top + 8, 16) : 12 },
        ]}
      >
        <TouchableOpacity
          onPress={onBack}
          style={styles.backBtn}
          accessibilityRole="button"
          accessibilityLabel="Back to home"
        >
          <Icon name="arrow-back" size={20} color={BRAND_COLORS.charcoal} />
        </TouchableOpacity>
        <View style={styles.headerTextCol}>
          <Text style={styles.headerTitle}>
            {hasActiveCategory ? `${normalizedCategory} Shops` : 'Shops Near You'}
          </Text>
          {Boolean(currentAddress) && (
            <Text style={styles.headerSubtitle} numberOfLines={1}>
              {currentAddress}
            </Text>
          )}
        </View>
        <View style={styles.countPill}>
          <Text style={styles.countPillText}>{filteredShops.length}</Text>
        </View>
      </View>

      {/* Search Bar */}
      <View style={styles.searchWrap}>
        <View style={styles.searchBox}>
          <Icon name="search-outline" size={18} color="#6B7280" style={{ marginRight: 8 }} />
          <TextInput
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Search nearby stores or categories..."
            placeholderTextColor="#9CA3AF"
            style={styles.searchInput}
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity onPress={() => setSearchQuery('')}>
              <Icon name="close-circle" size={18} color="#9CA3AF" />
            </TouchableOpacity>
          )}
        </View>
      </View>

      {loading ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color={BRAND_COLORS.charcoal} />
          <Text style={styles.loadingText}>Finding nearest stores...</Text>
        </View>
      ) : errorMsg ? (
        <View style={styles.centerBox}>
          <Icon name="alert-circle-outline" size={40} color={BRAND_COLORS.red} />
          <Text style={styles.errorText}>{errorMsg}</Text>
          <TouchableOpacity onPress={() => loadShops()} style={styles.retryBtn}>
            <Text style={styles.retryText}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <FlatList
          ref={listRef}
          data={filteredShops}
          keyExtractor={(item, idx) => item.id || item._id || `nearby-shop-${idx}`}
          contentContainerStyle={styles.listContent}
          initialNumToRender={10}
          maxToRenderPerBatch={10}
          windowSize={5}
          removeClippedSubviews={Platform.OS === 'android'}
          onScroll={({ nativeEvent }) => {
            if (isVisible && nativeEvent?.contentOffset && Number.isFinite(nativeEvent.contentOffset.y)) {
              lastScrollYRef.current = nativeEvent.contentOffset.y;
            }
          }}
          scrollEventThrottle={32}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={() => loadShops(true)} />
          }
          ListEmptyComponent={
            <View style={styles.emptyBox}>
              <Icon name="storefront-outline" size={44} color="#9CA3AF" />
              <Text style={styles.emptyTitle}>No Shops Found</Text>
              <Text style={styles.emptySub}>
                {searchQuery.trim()
                  ? 'Try a different store name or category.'
                  : hasActiveCategory
                    ? `No ${normalizedCategory} stores are currently delivering to this address.`
                    : 'No active stores are currently delivering to this address.'}
              </Text>
            </View>
          }
          renderItem={({ item }) => {
            const { isOpen, label: shopStatusLabel } = getShopOpenStatus(item);
            const logoUri = (item as any).logo || (item as any).image || null;
            const distText =
              typeof item.distanceKm === 'number' ? `${item.distanceKm.toFixed(1)} km` : null;

            return (
              <TouchableOpacity
                activeOpacity={0.85}
                onPress={() => onSelectShop(item)}
                style={styles.shopCard}
              >
                <View style={styles.logoBox}>
                  {logoUri ? (
                    <Image source={{ uri: optimizeCloudinaryImageUrl(logoUri, 320) }} style={styles.logoImg} resizeMode="cover" />
                  ) : (
                    <Icon name="storefront-outline" size={24} color={BRAND_COLORS.charcoal} />
                  )}
                </View>

                <View style={styles.cardBody}>
                  <View style={styles.titleRow}>
                    <Text style={styles.shopName} numberOfLines={1}>
                      {item.name}
                    </Text>
                    <View style={[styles.statusPill, isOpen ? styles.statusOpen : styles.statusClosed]}>
                      <Text
                        style={[
                          styles.statusText,
                          isOpen ? styles.statusTextOpen : styles.statusTextClosed,
                        ]}
                      >
                        {isOpen ? 'OPEN' : shopStatusLabel.toUpperCase()}
                      </Text>
                    </View>
                  </View>

                  <Text style={styles.categoryText} numberOfLines={1}>
                    {item.category || 'Local Store'}
                  </Text>

                  <View style={styles.metaRow}>
                    {distText && (
                      <View style={styles.distanceBadge}>
                        <Icon name="location-outline" size={12} color={BRAND_COLORS.charcoal} />
                        <Text style={styles.distanceText}>{distText} away</Text>
                      </View>
                    )}
                    {Boolean(item.address) && (
                      <Text style={styles.addressText} numberOfLines={1}>
                        {item.address}
                      </Text>
                    )}
                  </View>
                </View>

                <Icon name="chevron-forward" size={18} color="#9CA3AF" />
              </TouchableOpacity>
            );
          }}
        />
      )}
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#F9FAFB',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 16,
    paddingBottom: 14,
    gap: 12,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTextCol: {
    flex: 1,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '900',
    color: BRAND_COLORS.charcoal,
  },
  headerSubtitle: {
    fontSize: 11.5,
    color: '#6B7280',
    marginTop: 1,
  },
  countPill: {
    backgroundColor: BRAND_COLORS.yellow,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  countPillText: {
    fontSize: 12,
    fontWeight: '800',
    color: BRAND_COLORS.charcoal,
  },
  searchWrap: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: '#FFFFFF',
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F3F4F6',
    borderRadius: 12,
    paddingHorizontal: 12,
    height: 44,
  },
  searchInput: {
    flex: 1,
    fontSize: 13.5,
    color: BRAND_COLORS.charcoal,
  },
  listContent: {
    padding: 16,
    paddingBottom: 32,
  },
  shopCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 14,
    marginBottom: 12,
    gap: 12,
  },
  logoBox: {
    width: 56,
    height: 56,
    borderRadius: 14,
    backgroundColor: '#FFFBEB',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  logoImg: {
    width: '100%',
    height: '100%',
  },
  cardBody: {
    flex: 1,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  shopName: {
    flex: 1,
    fontSize: 15,
    fontWeight: '800',
    color: BRAND_COLORS.charcoal,
  },
  statusPill: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  statusOpen: {
    backgroundColor: '#DCFCE7',
  },
  statusClosed: {
    backgroundColor: '#FEE2E2',
  },
  statusText: {
    fontSize: 9.5,
    fontWeight: '800',
  },
  statusTextOpen: {
    color: '#15803D',
  },
  statusTextClosed: {
    color: '#B91C1C',
  },
  categoryText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#6B7280',
    marginTop: 2,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 6,
  },
  distanceBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#FFFDF0',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  distanceText: {
    fontSize: 11,
    fontWeight: '800',
    color: BRAND_COLORS.charcoal,
  },
  addressText: {
    flex: 1,
    fontSize: 11,
    color: '#9CA3AF',
  },
  centerBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 10,
  },
  loadingText: {
    fontSize: 13,
    color: '#6B7280',
    fontWeight: '600',
  },
  errorText: {
    fontSize: 13,
    color: '#B91C1C',
    textAlign: 'center',
  },
  retryBtn: {
    backgroundColor: BRAND_COLORS.yellow,
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 10,
    marginTop: 4,
  },
  retryText: {
    fontSize: 13,
    fontWeight: '800',
    color: BRAND_COLORS.charcoal,
  },
  emptyBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 64,
    paddingHorizontal: 24,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: BRAND_COLORS.charcoal,
    marginTop: 12,
  },
  emptySub: {
    fontSize: 12.5,
    color: '#6B7280',
    textAlign: 'center',
    marginTop: 4,
  },
});

export default AllNearbyShopsScreen;
