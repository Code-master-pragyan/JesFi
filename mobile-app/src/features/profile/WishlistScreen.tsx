import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  FlatList,
  Image,
  ActivityIndicator,
  Alert,
  RefreshControl,
  Platform,
  StatusBar,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../design-system/theme/ThemeContext';
import { wishlistService, WishlistItem, WishlistProduct } from '../../services/wishlistService';
import { optimizeCloudinaryImageUrl } from '../../utils/mediaUrl';

export interface WishlistScreenProps {
  token?: string | null;
  isGuest?: boolean;
  cartShop?: { _id?: string; id?: string; name: string } | null;
  onBack: () => void;
  onBrowseProducts: () => void;
  onAddToCart?: (product: WishlistProduct) => void;
  onRequestSwitchCartShop?: (newShop: any, onConfirmed: () => void) => void;
  onLoginPrompt?: () => void;
  onWishlistChanged?: (updatedIds: string[]) => void;
}

export const WishlistScreen: React.FC<WishlistScreenProps> = ({
  token,
  isGuest = false,
  cartShop,
  onBack,
  onBrowseProducts,
  onAddToCart,
  onRequestSwitchCartShop,
  onLoginPrompt,
  onWishlistChanged,
}) => {
  const { theme, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const topInset = Math.max(
    insets.top,
    Platform.OS === 'android' ? (StatusBar.currentHeight || 28) : 0
  );

  const [items, setItems] = useState<WishlistItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);

  const loadWishlist = useCallback(async () => {
    if (!token || isGuest) {
      setLoading(false);
      setRefreshing(false);
      return;
    }

    try {
      setErrorMessage(null);
      const data = await wishlistService.fetchWishlist(token);
      setItems(data);
    } catch (err: any) {
      setErrorMessage(err.message || 'Failed to load your wishlist.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [token, isGuest]);

  useEffect(() => {
    loadWishlist();
  }, [loadWishlist]);

  const handleRefresh = () => {
    setRefreshing(true);
    loadWishlist();
  };

  const handleRemove = async (productId: string, productName: string) => {
    if (!token) return;

    try {
      setRemovingId(productId);
      // Optimistic update
      const updated = items.filter((item) => (item.product?._id || item.productId) !== productId);
      setItems(updated);
      onWishlistChanged?.(updated.map(x => String(x.productId || x.product?._id)));
      await wishlistService.removeFromWishlist(productId, token);
    } catch (err: any) {
      Alert.alert('Error', err.message || `Failed to remove ${productName} from wishlist.`);
      // Reload on failure
      loadWishlist();
    } finally {
      setRemovingId(null);
    }
  };

  const handleAddToCart = (item: WishlistItem) => {
    const product = item.product;
    if (!product || !product.isAvailable || product.stock <= 0) {
      Alert.alert('Unavailable', 'This product is currently out of stock.');
      return;
    }

    const targetShop = item.shop || product.shop;

    // Single-store cart isolation check
    if (cartShop && targetShop && (cartShop._id || cartShop.id) !== (targetShop._id || targetShop.id)) {
      if (onRequestSwitchCartShop) {
        onRequestSwitchCartShop(targetShop, () => {
          onAddToCart?.(product);
        });
        return;
      }

      Alert.alert(
        'Replace Cart Items?',
        `Your cart contains items from "${cartShop.name}". Your order can only be from one shop at a time.\n\nWould you like to clear your cart and add items from "${targetShop.name}"?`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Start New Cart',
            style: 'destructive',
            onPress: () => {
              onAddToCart?.(product);
            },
          },
        ]
      );
      return;
    }

    onAddToCart?.(product);
    Alert.alert('Added to Cart', `${product.name} has been added to your cart.`);
  };

  const renderWishlistItem = ({ item }: { item: WishlistItem }) => {
    const product = item.product;
    if (!product) return null;

    const pId = product._id || item.productId;
    const isOutOfStock = !product.isAvailable || product.stock <= 0;
    const hasDiscount = Boolean(
      product.originalPrice &&
      product.originalPrice > product.price
    );
    const discountPercent = hasDiscount && product.originalPrice
      ? Math.round(((product.originalPrice - product.price) / product.originalPrice) * 100)
      : 0;

    const shopName = item.shop?.name || product.shop?.name;
    const townName = item.town?.name || product.town?.name;

    return (
      <View
        style={[
          styles.itemCard,
          {
            backgroundColor: isDark ? theme.colors.surface : '#FFFFFF',
            borderColor: isDark ? theme.colors.border : '#E5E7EB',
          },
        ]}
      >
        {/* Left: Product Image */}
        <View
          style={[
            styles.imageContainer,
            { backgroundColor: isDark ? '#2D3748' : '#F9FAFB' },
          ]}
        >
          {product.image || product.imageUrl ? (
            <Image
              source={{ uri: optimizeCloudinaryImageUrl(product.image || product.imageUrl, 360) }}
              style={styles.productImage}
              resizeMode="contain"
            />
          ) : (
            <Ionicons name="basket-outline" size={32} color="#9CA3AF" />
          )}

          {hasDiscount && (
            <View style={styles.discountBadge}>
              <Text style={styles.discountText}>{discountPercent}% OFF</Text>
            </View>
          )}
        </View>

        {/* Middle: Details */}
        <View style={styles.detailsCol}>
          {Boolean(product.category) && (
            <Text
              style={[
                styles.categoryText,
                { color: isDark ? '#FBBF24' : '#B45309' },
              ]}
              numberOfLines={1}
            >
              {product.category.toUpperCase()}
            </Text>
          )}

          <Text
            style={[
              styles.productName,
              { color: isDark ? theme.colors.textPrimary : '#171717' },
            ]}
            numberOfLines={2}
          >
            {product.name}
          </Text>

          <Text
            style={[
              styles.unitText,
              { color: isDark ? theme.colors.textSecondary : '#6B7280' },
            ]}
          >
            {product.unit}
          </Text>

          {Boolean(shopName) && (
            <View style={styles.shopRow}>
              <Ionicons
                name="storefront-outline"
                size={12}
                color={isDark ? '#9CA3AF' : '#6B7280'}
              />
              <Text
                style={[
                  styles.shopText,
                  { color: isDark ? theme.colors.textSecondary : '#4B5563' },
                ]}
                numberOfLines={1}
              >
                {shopName} {townName ? `• ${townName}` : ''}
              </Text>
            </View>
          )}

          {/* Pricing */}
          <View style={styles.priceRow}>
            <Text
              style={[
                styles.priceText,
                { color: isDark ? theme.colors.textPrimary : '#171717' },
              ]}
            >
              ₹{product.price}
            </Text>
            {hasDiscount && (
              <Text style={styles.originalPriceText}>₹{product.originalPrice}</Text>
            )}
          </View>

          {/* Stock Tag */}
          <View style={styles.stockRow}>
            <View
              style={[
                styles.stockDot,
                { backgroundColor: isOutOfStock ? '#EF4444' : '#10B981' },
              ]}
            />
            <Text
              style={[
                styles.stockLabel,
                { color: isOutOfStock ? '#EF4444' : '#10B981' },
              ]}
            >
              {isOutOfStock ? 'Out of Stock' : 'In Stock'}
            </Text>
          </View>
        </View>

        {/* Right: Actions */}
        <View style={styles.actionsCol}>
          {/* Remove Heart Button */}
          <TouchableOpacity
            style={styles.removeBtn}
            onPress={() => handleRemove(pId, product.name)}
            disabled={removingId === pId}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityLabel={`Remove ${product.name} from wishlist`}
          >
            {removingId === pId ? (
              <ActivityIndicator size="small" color="#E52222" />
            ) : (
              <Ionicons name="heart" size={22} color="#E52222" />
            )}
          </TouchableOpacity>

          {/* Add to Cart Button */}
          <TouchableOpacity
            style={[
              styles.addBtn,
              isOutOfStock && styles.addBtnDisabled,
            ]}
            onPress={() => handleAddToCart(item)}
            disabled={isOutOfStock}
            activeOpacity={0.8}
            accessibilityLabel={`Add ${product.name} to cart`}
          >
            <Ionicons
              name="cart-outline"
              size={15}
              color={isOutOfStock ? '#9CA3AF' : '#171717'}
            />
            <Text
              style={[
                styles.addBtnText,
                isOutOfStock && styles.addBtnTextDisabled,
              ]}
            >
              Add
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  return (
    <View
      style={[
        styles.safeArea,
        { backgroundColor: isDark ? theme.colors.background : '#F9FAFB' },
      ]}
    >
      <StatusBar
        barStyle={isDark ? 'light-content' : 'dark-content'}
        backgroundColor={isDark ? theme.colors.surface : '#FFFFFF'}
      />
      {/* Header: Title strictly centered with notch clearance */}
      <View
        style={[
          styles.header,
          {
            paddingTop: topInset + 8,
            backgroundColor: isDark ? theme.colors.surface : '#FFFFFF',
            borderBottomColor: isDark ? theme.colors.border : '#F3F4F6',
          },
        ]}
      >
        <View style={styles.headerRow}>
          <TouchableOpacity
            style={[
              styles.backButton,
              { backgroundColor: isDark ? theme.colors.background : '#F3F4F6' },
            ]}
            onPress={onBack}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Go back to Profile"
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <Ionicons
              name="chevron-back"
              size={20}
              color={isDark ? theme.colors.textPrimary : '#171717'}
            />
          </TouchableOpacity>

          <View style={styles.titleContainer} pointerEvents="none">
            <Text
              style={[
                styles.titleText,
                { color: isDark ? theme.colors.textPrimary : '#171717' },
              ]}
            >
              My Wish List
            </Text>
          </View>

          <View style={styles.rightSpacer} />
        </View>
      </View>

      {/* Guest Login State */}
      {isGuest || !token ? (
        <View style={styles.centerContainer}>
          <View style={styles.emptyIconCircle}>
            <Ionicons name="heart-outline" size={36} color="#E52222" />
          </View>
          <Text
            style={[
              styles.emptyTitle,
              { color: isDark ? theme.colors.textPrimary : '#171717' },
            ]}
          >
            Sign in to Save Favourites
          </Text>
          <Text
            style={[
              styles.emptySubtitle,
              { color: isDark ? theme.colors.textSecondary : '#6B7280' },
            ]}
          >
            Log in with your mobile number to build your wishlist and sync saved items
            across devices.
          </Text>
          {onLoginPrompt && (
            <TouchableOpacity
              style={styles.primaryBtn}
              onPress={onLoginPrompt}
              activeOpacity={0.8}
            >
              <Text style={styles.primaryBtnText}>Sign In with Phone</Text>
            </TouchableOpacity>
          )}
        </View>
      ) : loading ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color="#FFE500" />
          <Text
            style={[
              styles.loadingText,
              { color: isDark ? theme.colors.textSecondary : '#6B7280' },
            ]}
          >
            Loading your wishlist...
          </Text>
        </View>
      ) : errorMessage ? (
        <View style={styles.centerContainer}>
          <Ionicons name="alert-circle-outline" size={42} color="#E52222" />
          <Text style={styles.errorBanner}>{errorMessage}</Text>
          <TouchableOpacity style={styles.retryBtn} onPress={loadWishlist}>
            <Text style={styles.retryBtnText}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : items.length === 0 ? (
        /* Empty State */
        <View style={styles.centerContainer}>
          <View style={styles.emptyIconCircle}>
            <Ionicons name="heart-outline" size={38} color="#9CA3AF" />
          </View>
          <Text
            style={[
              styles.emptyTitle,
              { color: isDark ? theme.colors.textPrimary : '#171717' },
            ]}
          >
            Your wishlist is waiting for favourites.
          </Text>
          <Text
            style={[
              styles.emptySubtitle,
              { color: isDark ? theme.colors.textSecondary : '#6B7280' },
            ]}
          >
            Save products you love and find them here whenever you need them.
          </Text>
          <TouchableOpacity
            style={styles.primaryBtn}
            onPress={onBrowseProducts}
            activeOpacity={0.8}
          >
            <Text style={styles.primaryBtnText}>Explore Products</Text>
          </TouchableOpacity>
        </View>
      ) : (
        /* Populated List */
        <FlatList
          data={items}
          keyExtractor={(item) => item._id || item.productId}
          renderItem={renderWishlistItem}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={handleRefresh}
              tintColor="#FFE500"
              colors={['#FFE500']}
            />
          }
        />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  header: {
    paddingBottom: 10,
    borderBottomWidth: 1,
    zIndex: 10,
  },
  headerRow: {
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    position: 'relative',
  },
  backButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
  titleContainer: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1,
  },
  titleText: {
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  rightSpacer: {
    width: 38,
    height: 38,
  },
  listContent: {
    padding: 16,
    gap: 12,
  },
  itemCard: {
    flexDirection: 'row',
    borderRadius: 16,
    borderWidth: 1,
    padding: 12,
    alignItems: 'center',
  },
  imageContainer: {
    width: 80,
    height: 80,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    position: 'relative',
    marginRight: 12,
  },
  productImage: {
    width: 70,
    height: 70,
  },
  discountBadge: {
    position: 'absolute',
    top: 4,
    left: 4,
    backgroundColor: '#FFE500',
    paddingHorizontal: 4,
    paddingVertical: 1,
    borderRadius: 4,
  },
  discountText: {
    color: '#171717',
    fontSize: 9,
    fontWeight: '800',
  },
  detailsCol: {
    flex: 1,
    justifyContent: 'center',
  },
  categoryText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
    marginBottom: 2,
  },
  productName: {
    fontSize: 14,
    fontWeight: '700',
    lineHeight: 18,
    marginBottom: 2,
  },
  unitText: {
    fontSize: 12,
    marginBottom: 4,
  },
  shopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: 4,
  },
  shopText: {
    fontSize: 11,
    fontWeight: '500',
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 6,
    marginBottom: 4,
  },
  priceText: {
    fontSize: 15,
    fontWeight: '800',
  },
  originalPriceText: {
    fontSize: 12,
    color: '#9CA3AF',
    textDecorationLine: 'line-through',
  },
  stockRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  stockDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  stockLabel: {
    fontSize: 11,
    fontWeight: '600',
  },
  actionsCol: {
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: 8,
    gap: 16,
  },
  removeBtn: {
    padding: 6,
  },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFE500',
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 8,
    gap: 4,
  },
  addBtnDisabled: {
    backgroundColor: '#E5E7EB',
  },
  addBtnText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#171717',
  },
  addBtnTextDisabled: {
    color: '#9CA3AF',
  },
  centerContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  loadingText: {
    marginTop: 10,
    fontSize: 14,
  },
  emptyIconCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: '800',
    textAlign: 'center',
    marginBottom: 8,
  },
  emptySubtitle: {
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 19,
    maxWidth: 290,
    marginBottom: 24,
  },
  primaryBtn: {
    backgroundColor: '#FFE500',
    paddingVertical: 13,
    paddingHorizontal: 28,
    borderRadius: 14,
  },
  primaryBtnText: {
    fontSize: 14,
    fontWeight: '800',
    color: '#171717',
  },
  errorBanner: {
    color: '#DC2626',
    fontSize: 14,
    textAlign: 'center',
    marginVertical: 12,
  },
  retryBtn: {
    backgroundColor: '#171717',
    paddingVertical: 10,
    paddingHorizontal: 20,
    borderRadius: 10,
  },
  retryBtnText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 14,
  },
});
