import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ShopItemData } from '../../../services/shopDiscoveryService';

interface SlipShopSelectorProps {
  shops: ShopItemData[];
  selectedShopId: string | null;
  onSelectShop: (shop: ShopItemData) => void;
  disabled?: boolean;
  loading?: boolean;
}

export const SlipShopSelector: React.FC<SlipShopSelectorProps> = ({
  shops,
  selectedShopId,
  onSelectShop,
  disabled = false,
  loading = false,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [showAllStores, setShowAllStores] = useState(false);

  const filteredShops = useMemo(() => {
    const list = Array.isArray(shops) ? shops : [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter((s) => {
      const name = String(s.name || '').toLowerCase();
      const cat = String(s.category || '').toLowerCase();
      const addr = String(s.address || '').toLowerCase();
      const townName = String(s.town?.name || '').toLowerCase();
      return name.includes(q) || cat.includes(q) || addr.includes(q) || townName.includes(q);
    });
  }, [shops, searchQuery]);

  const isSearching = searchQuery.trim().length > 0;
  const INITIAL_VISIBLE_LIMIT = 10;
  const hasMoreStores = !isSearching && filteredShops.length > INITIAL_VISIBLE_LIMIT;
  const visibleShops = useMemo(() => {
    if (isSearching || showAllStores) return filteredShops;
    return filteredShops.slice(0, INITIAL_VISIBLE_LIMIT);
  }, [filteredShops, isSearching, showAllStores]);

  if (loading && (!shops || shops.length === 0)) {
    return (
      <View style={styles.container}>
        <Text style={styles.sectionTitle}>Select Fulfilling Store</Text>
        <View style={styles.emptyShopBox}>
          <ActivityIndicator size="small" color="#171717" />
          <Text style={styles.emptyShopText}>Loading available stores...</Text>
        </View>
      </View>
    );
  }

  if (!shops || shops.length === 0) {
    return (
      <View style={styles.container}>
        <Text style={styles.sectionTitle}>Fulfilling Store</Text>
        <View style={styles.emptyShopBox}>
          <Ionicons name="storefront-outline" size={20} color="#9CA3AF" />
          <Text style={styles.emptyShopText}>No active stores available in your area.</Text>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.titleRow}>
        <Text style={styles.sectionTitle}>Select Fulfilling Store</Text>
        <View style={styles.countRow}>
          {loading && <ActivityIndicator size="small" color="#6B7280" style={{ marginRight: 6 }} />}
          <Text style={styles.subtitleCount}>
            {shops.length} {shops.length === 1 ? 'store available' : 'stores available'}
          </Text>
        </View>
      </View>

      <View style={styles.searchWrap}>
        <Ionicons name="search" size={16} color="#9CA3AF" style={{ marginRight: 8 }} />
        <TextInput
          style={styles.searchInput}
          placeholder="Search store name, category, or town..."
          placeholderTextColor="#9CA3AF"
          value={searchQuery}
          onChangeText={setSearchQuery}
          editable={!disabled}
          returnKeyType="search"
        />
        {searchQuery.length > 0 && (
          <TouchableOpacity onPress={() => setSearchQuery('')} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
            <Ionicons name="close-circle" size={16} color="#9CA3AF" />
          </TouchableOpacity>
        )}
      </View>

      {filteredShops.length === 0 ? (
        <View style={styles.emptyShopBox}>
          <Ionicons name="search-outline" size={18} color="#9CA3AF" />
          <Text style={styles.emptyShopText}>No stores match "{searchQuery.trim()}".</Text>
        </View>
      ) : (
        <View style={styles.verticalList}>
          {visibleShops.map((shop) => {
            const shopKey = shop.id || shop._id || shop.name;
            const isSelected = Boolean(
              selectedShopId && (selectedShopId === shop.id || selectedShopId === shop._id)
            );
            const isShopClosed = shop.isActive === false || shop.isAcceptingOrders === false;
            const townName = shop.town?.name;
            const hasDist = typeof shop.distanceKm === 'number' && Number.isFinite(shop.distanceKm);

            return (
              <TouchableOpacity
                key={shopKey}
                style={[
                  styles.shopRowCard,
                  isSelected && styles.shopCardSelected,
                  isShopClosed && styles.shopCardDisabled,
                ]}
                onPress={() => !disabled && !isShopClosed && onSelectShop(shop)}
                activeOpacity={0.8}
                disabled={disabled || isShopClosed}
                accessibilityRole="button"
                accessibilityLabel={`Select store: ${shop.name}${isShopClosed ? ' (Closed)' : ''}`}
                accessibilityState={{ selected: isSelected, disabled: isShopClosed }}
              >
                <View
                  style={[
                    styles.shopIconNode,
                    isSelected && styles.shopIconNodeSelected,
                  ]}
                >
                  <Ionicons
                    name="storefront"
                    size={18}
                    color={isSelected ? '#171717' : '#6B7280'}
                  />
                </View>

                <View style={styles.shopInfoCol}>
                  <View style={styles.shopTopLine}>
                    <Text style={styles.shopName} numberOfLines={1}>
                      {shop.name}
                    </Text>
                    {isShopClosed && (
                      <View style={styles.closedPill}>
                        <Text style={styles.closedPillText}>Closed</Text>
                      </View>
                    )}
                  </View>

                  <Text style={styles.shopCategory} numberOfLines={1}>
                    {shop.category || 'Grocery'}
                    {townName ? ` • ${townName}` : ''}
                    {hasDist ? ` • ${shop.distanceKm} km` : ''}
                  </Text>

                  {!!shop.address && (
                    <Text style={styles.shopAddress} numberOfLines={1}>
                      {shop.address}
                    </Text>
                  )}
                </View>

                <View style={styles.selectorCol}>
                  {isSelected ? (
                    <View style={styles.selectedBadge}>
                      <Ionicons name="checkmark" size={13} color="#171717" />
                    </View>
                  ) : (
                    <View style={styles.unselectedCircle} />
                  )}
                </View>
              </TouchableOpacity>
            );
          })}

          {hasMoreStores && (
            <TouchableOpacity
              style={styles.seeAllBtn}
              onPress={() => setShowAllStores((prev) => !prev)}
              activeOpacity={0.75}
              disabled={disabled}
              accessibilityRole="button"
              accessibilityLabel={showAllStores ? 'Show Top 10 Nearest Stores' : `See All Stores (${filteredShops.length})`}
            >
              <Text style={styles.seeAllBtnText}>
                {showAllStores
                  ? 'Show Top 10 Nearest'
                  : `See All Stores (${filteredShops.length})`}
              </Text>
              <Ionicons
                name={showAllStores ? 'chevron-up' : 'chevron-down'}
                size={16}
                color="#171717"
                style={{ marginLeft: 6 }}
              />
            </TouchableOpacity>
          )}
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginVertical: 12,
  },
  titleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    marginBottom: 8,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#111827',
  },
  countRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  subtitleCount: {
    fontSize: 12,
    color: '#6B7280',
  },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F9FAFB',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginBottom: 10,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    color: '#111827',
    padding: 0,
  },
  verticalList: {
    gap: 10,
  },
  shopRowCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: '#E5E7EB',
    padding: 12,
    shadowColor: '#000',
    shadowOpacity: 0.03,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  shopInfoCol: {
    flex: 1,
    marginLeft: 12,
    marginRight: 8,
  },
  shopTopLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  selectorCol: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  shopCardSelected: {
    borderColor: '#FFE500',
    backgroundColor: '#FFFDF0',
  },
  shopCardDisabled: {
    opacity: 0.5,
    backgroundColor: '#F9FAFB',
    borderColor: '#E5E7EB',
  },
  closedPill: {
    backgroundColor: '#FEE2E2',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  closedPillText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#991B1B',
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  shopIconNode: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  shopIconNodeSelected: {
    backgroundColor: '#FFE500',
  },
  selectedBadge: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: '#FFE500',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#171717',
  },
  unselectedCircle: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1.5,
    borderColor: '#D1D5DB',
  },
  shopName: {
    fontSize: 14,
    fontWeight: '700',
    color: '#111827',
    marginBottom: 2,
  },
  shopCategory: {
    fontSize: 11,
    fontWeight: '600',
    color: '#B45309',
    textTransform: 'uppercase',
    letterSpacing: 0.3,
  },
  shopAddress: {
    fontSize: 11,
    color: '#6B7280',
    marginTop: 4,
  },
  emptyShopBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F9FAFB',
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    marginTop: 6,
  },
  emptyShopText: {
    fontSize: 13,
    color: '#6B7280',
    marginLeft: 8,
  },
  seeAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F3F4F6',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 12,
    paddingVertical: 11,
    marginTop: 4,
  },
  seeAllBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#171717',
  },
});
