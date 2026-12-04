import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ShopItemData } from '../../../services/shopDiscoveryService';

interface SlipShopSelectorProps {
  shops: ShopItemData[];
  selectedShopId: string | null;
  onSelectShop: (shop: ShopItemData) => void;
  disabled?: boolean;
}

export const SlipShopSelector: React.FC<SlipShopSelectorProps> = ({
  shops,
  selectedShopId,
  onSelectShop,
  disabled = false,
}) => {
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
        <Text style={styles.subtitleCount}>
          {shops.length} {shops.length === 1 ? 'store available' : 'stores available'}
        </Text>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.scrollList}
      >
        {shops.map((shop) => {
          const isSelected = selectedShopId === shop.id || selectedShopId === shop._id;
          const isShopClosed = shop.isActive === false || shop.isAcceptingOrders === false;

          return (
            <TouchableOpacity
              key={shop.id || shop._id}
              style={[
                styles.shopCard,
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
              <View style={styles.cardHeader}>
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

                {isShopClosed ? (
                  <View style={styles.closedPill}>
                    <Text style={styles.closedPillText}>Closed</Text>
                  </View>
                ) : isSelected ? (
                  <View style={styles.selectedBadge}>
                    <Ionicons name="checkmark" size={12} color="#171717" />
                  </View>
                ) : (
                  <View style={styles.unselectedCircle} />
                )}
              </View>

              <Text style={styles.shopName} numberOfLines={1}>
                {shop.name}
              </Text>
              <Text style={styles.shopCategory} numberOfLines={1}>
                {shop.category || 'Grocery'}
              </Text>
              {!!shop.address && (
                <Text style={styles.shopAddress} numberOfLines={1}>
                  {shop.address}
                </Text>
              )}
            </TouchableOpacity>
          );
        })}
      </ScrollView>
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
  subtitleCount: {
    fontSize: 12,
    color: '#6B7280',
  },
  scrollList: {
    paddingVertical: 4,
    gap: 10,
  },
  shopCard: {
    width: 170,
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
});
