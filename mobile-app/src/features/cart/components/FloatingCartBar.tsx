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
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '../../../design-system/components/Navigation/Icon';
import { CartShopContext } from '../../../services/cartStorageService';
import { optimizeCloudinaryImageUrl } from '../../../utils/mediaUrl';

export interface CartItemPreview {
  id?: string;
  productId?: string;
  name?: string;
  image?: string;
  imageUrl?: string;
  quantity?: number;
  price?: number;
}

export interface FloatingCartBarProps {
  cartCount: number;
  subtotal?: number;
  shop?: CartShopContext | null;
  cartItems?: CartItemPreview[];
  onViewCart: () => void;
  style?: ViewStyle;
}

/**
 * Modern Quick-Commerce Floating "View cart" Capsule.
 * 
 * Styled after the Blinkit/Zepto quick-commerce reference:
 * 1. Rich green capsule pill (stadium shape)
 * 2. Left: Overlapping circular product thumbnails from the active cart
 * 3. Center: "View cart" title and "X Items" count (with optional subtotal)
 * 4. Right: Darker green circular button with white chevron >
 * 5. Floats cleanly above the 4-tab bottom navigation bar
 */
export const FloatingCartBar: React.FC<FloatingCartBarProps> = ({
  cartCount,
  subtotal = 0,
  shop,
  cartItems = [],
  onViewCart,
  style
}) => {
  const insets = useSafeAreaInsets();

  // Cleanly disappear when cart is empty
  if (!cartCount || cartCount <= 0) {
    return null;
  }

  // Extract up to 3 image thumbnails from cart items
  const validThumbnails: string[] = [];
  if (Array.isArray(cartItems)) {
    for (const item of cartItems) {
      const uri = item.imageUrl || item.image;
      if (uri && !validThumbnails.includes(uri)) {
        validThumbnails.push(uri);
        if (validThumbnails.length >= 3) break;
      }
    }
  }

  // Fallback placeholder count if items have no image URLs
  const displayCircles = validThumbnails.length > 0
    ? validThumbnails
    : Array.from({ length: Math.min(cartCount, 2) }).map(() => '');

  return (
    <View
      style={[
        styles.outerWrapper,
        {
          // Docked directly above the 4-tab bottom navigation bar
          bottom: Math.max(insets.bottom, 10) + 78
        },
        style
      ]}
      pointerEvents="box-none"
    >
      <TouchableOpacity
        activeOpacity={0.92}
        onPress={onViewCart}
        style={styles.capsule}
        accessibilityRole="button"
        accessibilityLabel={`View cart with ${cartCount} ${cartCount === 1 ? 'item' : 'items'} totaling ₹${subtotal}`}
      >
        {/* Left: Overlapping Product Image Circular Avatars */}
        <View style={styles.thumbnailStack}>
          {displayCircles.map((imgUri, index) => (
            <View
              key={`cart-bubble-${index}`}
              style={[
                styles.avatarCircle,
                {
                  marginLeft: index === 0 ? 0 : -14,
                  zIndex: 10 - index
                }
              ]}
            >
              {imgUri ? (
                <Image
                  source={{ uri: optimizeCloudinaryImageUrl(imgUri, 320) }}
                  style={styles.avatarImage}
                  resizeMode="cover"
                />
              ) : (
                <View style={styles.avatarFallback}>
                  <Icon name="basket-outline" size={17} color="#2E8540" />
                </View>
              )}
            </View>
          ))}
        </View>

        {/* Center: "View cart" & "X Items" */}
        <View style={styles.textColumn}>
          <Text style={styles.viewCartTitle}>View cart</Text>
          <Text style={styles.itemCountText} numberOfLines={1}>
            {cartCount} {cartCount === 1 ? 'Item' : 'Items'}
            {subtotal > 0 ? ` • ₹${subtotal}` : ''}
          </Text>
          {Boolean(shop?.name) && (
            <Text style={styles.hiddenShopText} numberOfLines={1}>{shop?.name}</Text>
          )}
        </View>

        {/* Right: Darker Green Circular Chevron Button */}
        <View style={styles.chevronButton}>
          <Icon name="chevron-forward" size={18} color="#FFFFFF" />
        </View>
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  outerWrapper: {
    position: 'absolute',
    left: 20,
    right: 20,
    zIndex: 48,
    alignItems: 'center'
  },
  capsule: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#359E3F', // Fresh lush quick-commerce green matching reference
    borderRadius: 30,
    paddingVertical: 7,
    paddingLeft: 8,
    paddingRight: 8,
    width: '100%',
    maxWidth: 360,
    borderWidth: 1.2,
    borderColor: 'rgba(255, 255, 255, 0.3)',
    ...Platform.select({
      ios: {
        shadowColor: '#000000',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.22,
        shadowRadius: 10
      },
      android: {
        elevation: 9
      }
    })
  },
  thumbnailStack: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 2
  },
  avatarCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#FFFFFF',
    borderWidth: 2,
    borderColor: '#FFFFFF',
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    ...Platform.select({
      ios: {
        shadowColor: '#000000',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.15,
        shadowRadius: 2
      },
      android: {
        elevation: 2
      }
    })
  },
  avatarImage: {
    width: '100%',
    height: '100%'
  },
  avatarFallback: {
    width: '100%',
    height: '100%',
    backgroundColor: '#F0FDF4',
    alignItems: 'center',
    justifyContent: 'center'
  },
  textColumn: {
    flex: 1,
    marginLeft: 12,
    justifyContent: 'center'
  },
  viewCartTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: 0.2
  },
  itemCountText: {
    fontSize: 12,
    fontWeight: '600',
    color: 'rgba(255, 255, 255, 0.95)',
    marginTop: 1
  },
  hiddenShopText: {
    fontSize: 9,
    color: 'rgba(255, 255, 255, 0.8)',
    display: 'none'
  },
  chevronButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#1E652C', // Darker green circular action button matching reference
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 10
  }
});

export default FloatingCartBar;
