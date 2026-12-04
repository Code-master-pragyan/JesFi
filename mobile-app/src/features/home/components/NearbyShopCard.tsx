import React from 'react';
import {
  Image,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ViewStyle
} from 'react-native';
import { BRAND_COLORS } from '../../../design-system/theme/colors';
import { Icon, IconName } from '../../../design-system/components/Navigation/Icon';
import { ShopItemData, isShopOpenNow } from '../../../services/shopDiscoveryService';

export interface NearbyShopCardProps {
  shop: ShopItemData;
  onPress?: (shop: ShopItemData) => void;
  style?: ViewStyle;
}

/**
 * Returns the appropriate category icon for the shop fallback avatar.
 */
function getCategoryIcon(category: string): IconName {
  const norm = (category || '').toLowerCase();
  if (norm.includes('vegetable') || norm.includes('fruit')) return 'nutrition-outline';
  if (norm.includes('bakery')) return 'restaurant-outline';
  if (norm.includes('dairy')) return 'egg-outline';
  if (norm.includes('meat') || norm.includes('fish') || norm.includes('poultry')) return 'restaurant-outline';
  if (norm.includes('essential')) return 'basket-outline';
  return 'cart-outline'; // Default grocery store icon
}

/**
 * Stage 3.3.2B — Nearby Shop Card
 * 
 * Displays:
 * 1. Shop image or polished neutral fallback with category icon.
 * 2. Shop name (most prominent element).
 * 3. Shop category.
 * 4. Distance from customer location (strictly displayed only when distanceKm is provided by backend).
 * 5. Operating availability status (Open / Closed).
 * 6. Action to open/scope shop browsing.
 */
export const NearbyShopCard: React.FC<NearbyShopCardProps> = ({
  shop,
  onPress,
  style
}) => {
  const isOperatingHoursOpen = isShopOpenNow(shop.operatingHours);
  const isAccepting = shop.isAcceptingOrders !== false;
  const isActive = shop.isActive !== false;
  const isOpen = isActive && isAccepting && isOperatingHoursOpen;

  let statusLabel = 'Open';
  if (!isActive) {
    statusLabel = 'Inactive';
  } else if (!isAccepting) {
    statusLabel = 'Closed';
  } else if (!isOperatingHoursOpen) {
    statusLabel = 'Closed';
  }

  const categoryIcon = getCategoryIcon(shop.category);
  const imageUri = shop.imageUrl || shop.image;

  // Real distance string if and only if provided by backend response (strictly no fake distance)
  const hasDistance = typeof shop.distanceKm === 'number' && Number.isFinite(shop.distanceKm);
  const distanceFormatted = hasDistance ? `${shop.distanceKm!.toFixed(1)} km` : null;

  return (
    <TouchableOpacity
      activeOpacity={0.82}
      delayPressIn={50}
      onPress={onPress ? () => onPress(shop) : undefined}
      style={[styles.card, style]}
      accessibilityRole="button"
      accessibilityLabel={`Shop: ${shop.name}, Category: ${shop.category}${hasDistance ? `, Distance: ${distanceFormatted}` : ''}, Status: ${statusLabel}`}
    >
      {/* Top Media & Category Header */}
      <View style={styles.topRow}>
        {/* Shop Avatar / Category Fallback */}
        {imageUri ? (
          <Image
            source={{ uri: imageUri }}
            style={styles.shopImage}
            resizeMode="cover"
          />
        ) : (
          <View style={styles.iconAvatar}>
            <Icon name={categoryIcon} size={20} color={BRAND_COLORS.charcoal} />
          </View>
        )}

        {/* Category Badge & Status Badge */}
        <View style={styles.badgeColumn}>
          <View style={styles.categoryBadge}>
            <Text style={styles.categoryBadgeText} numberOfLines={1}>
              {shop.category}
            </Text>
          </View>
          <View style={[styles.statusPill, isOpen ? styles.statusOpen : styles.statusClosed]}>
            <View style={[styles.statusDot, isOpen ? styles.dotOpen : styles.dotClosed]} />
            <Text style={[styles.statusText, isOpen ? styles.textOpen : styles.textClosed]}>
              {statusLabel}
            </Text>
          </View>
        </View>
      </View>

      {/* Prominent Shop Name */}
      <Text style={styles.shopName} numberOfLines={1}>
        {shop.name}
      </Text>

      {/* Address / Town */}
      <Text style={styles.shopAddress} numberOfLines={1}>
        {shop.address || shop.town?.name || 'Local Store'}
      </Text>

      {/* Bottom Row: Distance & Action Link */}
      <View style={styles.bottomRow}>
        {hasDistance ? (
          <View style={styles.distanceContainer}>
            <Icon name="location-outline" size={13} color="#4B5563" style={styles.distanceIcon} />
            <Text style={styles.distanceText}>{distanceFormatted}</Text>
          </View>
        ) : (
          <View style={styles.townContainer}>
            <Icon name="business-outline" size={13} color="#6B7280" style={styles.distanceIcon} />
            <Text style={styles.townText}>{shop.town?.name || 'Local Town'}</Text>
          </View>
        )}

        {/* View Store Action Pill */}
        <View style={styles.actionPill}>
          <Text style={styles.actionText}>Shop</Text>
          <Icon name="chevron-forward" size={13} color={BRAND_COLORS.charcoal} />
        </View>
      </View>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#FFFFFF',
    width: 236,
    borderRadius: 16,
    padding: 13,
    marginRight: 12,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    ...Platform.select({
      ios: {
        shadowColor: '#000000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.06,
        shadowRadius: 4
      },
      android: {
        elevation: 2
      }
    })
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10
  },
  shopImage: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: '#F3F4F6'
  },
  iconAvatar: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: '#FFFBEA', // Soft brand-tinted neutral
    borderWidth: 1,
    borderColor: '#FEF3C7',
    alignItems: 'center',
    justifyContent: 'center'
  },
  badgeColumn: {
    flex: 1,
    marginLeft: 10,
    alignItems: 'flex-start'
  },
  categoryBadge: {
    backgroundColor: '#F3F4F6',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    marginBottom: 4,
    maxWidth: 150
  },
  categoryBadgeText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#374151'
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 10
  },
  statusOpen: {
    backgroundColor: '#DCFCE7'
  },
  statusClosed: {
    backgroundColor: '#F3F4F6'
  },
  statusDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    marginRight: 4
  },
  dotOpen: {
    backgroundColor: '#15803D'
  },
  dotClosed: {
    backgroundColor: '#6B7280'
  },
  statusText: {
    fontSize: 9.5,
    fontWeight: '700'
  },
  textOpen: {
    color: '#15803D'
  },
  textClosed: {
    color: '#4B5563'
  },
  shopName: {
    fontSize: 15,
    fontWeight: '800',
    color: BRAND_COLORS.charcoal,
    letterSpacing: -0.3,
    marginBottom: 2
  },
  shopAddress: {
    fontSize: 11.5,
    color: '#6B7280',
    marginBottom: 10
  },
  bottomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#F3F4F6'
  },
  distanceContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F9FAFB',
    paddingHorizontal: 6,
    paddingVertical: 2.5,
    borderRadius: 6
  },
  townContainer: {
    flexDirection: 'row',
    alignItems: 'center'
  },
  distanceIcon: {
    marginRight: 3
  },
  distanceText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#374151'
  },
  townText: {
    fontSize: 11,
    color: '#6B7280'
  },
  actionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFF5B8', // JesFi Pale Yellow accent
    paddingHorizontal: 8,
    paddingVertical: 3.5,
    borderRadius: 12
  },
  actionText: {
    fontSize: 11,
    fontWeight: '800',
    color: BRAND_COLORS.charcoal,
    marginRight: 2
  }
});
