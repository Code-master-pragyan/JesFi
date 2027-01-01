import React, { useState, useEffect } from 'react';
import {
  Alert,
  Platform,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ViewStyle
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BRAND_COLORS } from '../../design-system/theme/colors';
import { Icon } from '../../design-system/components/Navigation/Icon';
import { CartItem, CartShopContext } from '../../services/cartStorageService';
import { shopDiscoveryService, calculateHaversineKm } from '../../services/shopDiscoveryService';
import { checkoutService } from '../../services/checkoutService';
import { addressService } from '../../services/addressService';
import { CartItemRow } from './components/CartItemRow';
import { CartSummary, STANDARD_DELIVERY_FEE } from './components/CartSummary';
import { CartEmptyState } from './components/CartEmptyState';

export interface CartScreenProps {
  shop: CartShopContext | null;
  items: CartItem[];
  userCoords?: { lat: number; lng: number } | null;
  userToken?: string;
  onIncrement: (item: CartItem) => void;
  onDecrement: (item: CartItem) => void;
  onRemove: (item: CartItem) => void;
  onClearCart: () => void;
  onContinueShopping: () => void;
  onBack?: () => void;
  onProceedToCheckout: (shop: CartShopContext, items: CartItem[]) => void;
  style?: ViewStyle;
}

/**
 * Stage 3.3.2D — Dedicated JesFi Customer Cart Screen
 * 
 * Features:
 * - Single-shop cart enforcement with prominent store header
 * - Smooth quantity steppers with real inventory ceilings
 * - Accurate price breakdown (Subtotal + Standard Delivery Fee = Estimated Total)
 * - Empty cart state with return to shopping navigation
 * - Resilient checkout entry point preventing duplicate rapid submissions
 */
export const CartScreen: React.FC<CartScreenProps> = ({
  shop,
  items = [],
  userCoords,
  userToken,
  onIncrement,
  onDecrement,
  onRemove,
  onClearCart,
  onContinueShopping,
  onBack,
  onProceedToCheckout,
  style
}) => {
  const insets = useSafeAreaInsets();
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [currentShop, setCurrentShop] = useState<CartShopContext | null>(shop);
  const initialDist = (shop as any)?.distanceKm && Number.isFinite((shop as any).distanceKm) ? (shop as any).distanceKm : 0;
  const [ratePerKm, setRatePerKm] = useState<number>(8);
  const initialFee = initialDist > 0 ? Math.round(initialDist * ratePerKm) : Math.round(2 * ratePerKm);
  const [deliveryFee, setDeliveryFee] = useState<number>(initialFee);
  const [isFixedDeliveryFee, setIsFixedDeliveryFee] = useState<boolean>(false);
  const [deliveryDistanceKm, setDeliveryDistanceKm] = useState<number>(initialDist);
  const [outOfZoneMessage, setOutOfZoneMessage] = useState<string | null>(null);

  useEffect(() => {
    setCurrentShop(shop);
  }, [shop]);

  // Real-time synchronization: update shop status promptly when manager toggles availability
  useEffect(() => {
    const unsubscribe = shopDiscoveryService.subscribeToShopStatus((payload) => {
      setCurrentShop((prev) => {
        if (!prev) return null;
        if (prev.id === payload.shopId) {
          return {
            ...prev,
            ...(payload.isAcceptingOrders !== undefined ? { isAcceptingOrders: payload.isAcceptingOrders } : {}),
            ...(payload.isActive !== undefined ? { isActive: payload.isActive } : {})
          };
        }
        return prev;
      });
    });

    return () => {
      unsubscribe();
    };
  }, []);

  const totalItemsCount = items.reduce((sum, item) => sum + item.quantity, 0);
  const subtotal = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const isEmpty = items.length === 0;

  // Dynamic Delivery Partner Fee calculation (₹8 per km road distance from shop)
  useEffect(() => {
    let isMounted = true;
    async function updateCartFee() {
      let coords = userCoords;
      if (!coords || !Number.isFinite(coords.lat) || !Number.isFinite(coords.lng)) {
        try {
          const savedLoc = await addressService.loadActiveLocation();
          if (savedLoc?.coords && Number.isFinite(savedLoc.coords.lat) && Number.isFinite(savedLoc.coords.lng)) {
            coords = savedLoc.coords;
          }
        } catch {}
      }

      const resolvedShopId = currentShop?.id || (currentShop as any)?._id;
      if (!resolvedShopId || !coords || !Number.isFinite(coords.lat) || !Number.isFinite(coords.lng)) {
        return;
      }

      let activeRate = ratePerKm;
      try {
        activeRate = await checkoutService.getDeliveryRate(true);
        if (isMounted && Number.isFinite(activeRate)) {
          setRatePerKm(activeRate);
        }
      } catch {}

      try {
        const preview = await checkoutService.getDeliveryFeePreview(
          resolvedShopId,
          coords.lat,
          coords.lng,
          userToken
        );
        if (isMounted) {
            const finalRate = typeof preview.ratePerKm === 'number' ? preview.ratePerKm : activeRate;
          setRatePerKm(finalRate);
          setIsFixedDeliveryFee(Boolean(preview.isFixedDeliveryFee));

          if (preview.isOutOfZone || preview.isAvailable === false) {
            const dist = preview.distanceKm || 0;
            setDeliveryDistanceKm(dist);
            setOutOfZoneMessage(
              preview.message || 'Delivery unavailable: Selected address is outside our delivery zone.'
            );
            setDeliveryFee(0);
          } else if (preview.distanceKm > 0) {
            setOutOfZoneMessage(null);
            setDeliveryDistanceKm(preview.distanceKm);
            const serverFee = typeof preview.deliveryFee === 'number' ? Math.round(preview.deliveryFee) : 0;
            const computedFee = Math.round(preview.distanceKm * finalRate);
            const resolvedFee = preview.isFixedDeliveryFee
              ? Math.max(0, serverFee)
              : (finalRate === 0 ? 0 : Math.max(1, serverFee > 0 ? serverFee : computedFee));
            setDeliveryFee(resolvedFee);
          } else {
            throw new Error('Empty preview distance');
          }
        }
      } catch (err) {
        // Safe local estimation fallback using road tortuosity: distance * 1.25 * activeRate
        if (isMounted) {
          setOutOfZoneMessage(null);
          let fallbackKm = 0;
          if (currentShop?.location) {
            let shopLat: number | undefined;
            let shopLng: number | undefined;
            if ('coordinates' in currentShop.location && Array.isArray(currentShop.location.coordinates)) {
              shopLng = currentShop.location.coordinates[0];
              shopLat = currentShop.location.coordinates[1];
            } else if ('lat' in currentShop.location && 'lng' in currentShop.location) {
              shopLat = (currentShop.location as any).lat;
              shopLng = (currentShop.location as any).lng;
            }
            if (shopLat !== undefined && shopLng !== undefined) {
              const straightKm = calculateHaversineKm(coords.lat, coords.lng, shopLat, shopLng);
              fallbackKm = Math.max(0.1, Math.round(straightKm * 1.25 * 10) / 10);
            }
          } else if ((currentShop as any)?.distanceKm > 0) {
            fallbackKm = Number((currentShop as any).distanceKm);
          }

          if (fallbackKm > 0) {
            setDeliveryDistanceKm(fallbackKm);
            if (!isFixedDeliveryFee) {
              setDeliveryFee(activeRate === 0 ? 0 : Math.max(1, Math.round(fallbackKm * activeRate)));
            }
          } else {
            const defaultKm = deliveryDistanceKm > 0 ? deliveryDistanceKm : 2;
            if (!isFixedDeliveryFee) {
              setDeliveryFee(activeRate === 0 ? 0 : Math.max(1, Math.round(defaultKm * activeRate)));
            }
          }
        }
      }
    }

    updateCartFee();
    return () => {
      isMounted = false;
    };
  }, [currentShop?.id, (currentShop as any)?._id, userCoords?.lat, userCoords?.lng, userToken]);

  const uniqueShopNames = Array.from(
    new Set(items.map(it => it.shopName).filter(Boolean) as string[])
  );
  const isMultiShop = uniqueShopNames.length > 1;
  const currentTownName = currentShop?.townName || items.find(it => it.townName)?.townName || '';

  const isShopClosed = currentShop && (currentShop.isActive === false || currentShop.isAcceptingOrders === false);
  const shopClosedMessage = currentShop?.isActive === false
    ? 'This store is currently inactive and cannot accept orders.'
    : 'This store is temporarily closed and not accepting new orders at the moment. Your cart items are saved until the shop reopens.';

  const handleClearWithConfirm = () => {
    Alert.alert(
      'Clear Cart?',
      'Are you sure you want to remove all items from your cart?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear All',
          style: 'destructive',
          onPress: onClearCart
        }
      ]
    );
  };

  const handleCheckoutPress = () => {
    if (isEmpty) {
      Alert.alert('Empty Cart', 'Please add items to your cart before proceeding.');
      return;
    }

    if (!currentShop || !currentShop.id) {
      Alert.alert('Store Information Missing', 'Could not verify the shop for this cart. Please select a shop.');
      return;
    }

    if (currentShop.isActive === false) {
      Alert.alert('Store Inactive', 'This store is currently inactive and cannot accept new orders.');
      return;
    }

    if (currentShop.isAcceptingOrders === false) {
      Alert.alert(
        'Store Temporarily Closed',
        'This store is temporarily closed and not accepting new orders at the moment. Your cart items are saved until the shop reopens.'
      );
      return;
    }

    if (isSubmitting) {
      return; // Prevent duplicate rapid submissions
    }

    setIsSubmitting(true);
    try {
      onProceedToCheckout(currentShop, items);
    } finally {
      // Re-enable after short delay
      setTimeout(() => setIsSubmitting(false), 1200);
    }
  };

  return (
    <SafeAreaView style={[styles.root, style]}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />

      {/* Screen Header */}
      <View style={[styles.navHeader, { paddingTop: Platform.OS === 'android' ? Math.max(insets.top, 8) : 4 }]}>
        <TouchableOpacity
          onPress={onBack || onContinueShopping}
          style={styles.backBtn}
          accessibilityRole="button"
          accessibilityLabel="Back to shopping"
        >
          <Icon name="arrow-back" size={20} color={BRAND_COLORS.charcoal} />
        </TouchableOpacity>

        <View style={styles.headerTitleGroup}>
          <Text style={styles.headerTitle}>My Cart</Text>
          {Boolean(shop?.name || currentShop?.name) ? (
            <Text style={styles.headerSubtitle} numberOfLines={1}>
              {totalItemsCount} {totalItemsCount === 1 ? 'item' : 'items'} · {shop?.name || currentShop?.name}
            </Text>
          ) : (
            <Text style={styles.headerSubtitle}>
              {totalItemsCount} {totalItemsCount === 1 ? 'item' : 'items'}
            </Text>
          )}
        </View>

        {!isEmpty ? (
          <TouchableOpacity
            onPress={handleClearWithConfirm}
            style={styles.clearBtn}
            accessibilityRole="button"
            accessibilityLabel="Clear entire cart"
          >
            <Text style={styles.clearBtnText}>Clear</Text>
          </TouchableOpacity>
        ) : (
          <View style={styles.headerRightPlaceholder} />
        )}
      </View>

      {isEmpty ? (
        <CartEmptyState onExplore={onContinueShopping} />
      ) : (
        <View style={styles.mainContainer}>
          <ScrollView
            style={styles.scrollList}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
          >
            {/* Active Shop Context Banner */}
            {Boolean(shop?.name || currentShop?.name || isMultiShop) && (
              <View style={styles.shopBanner}>
                <View style={styles.shopIconCircle}>
                  <Icon name="storefront-outline" size={18} color={BRAND_COLORS.charcoal} />
                </View>
                <View style={styles.shopInfoText}>
                  <Text style={styles.orderingFromLabel}>
                    {isMultiShop ? 'Same-Town Combined Order' : 'Ordering from'}
                  </Text>
                  <Text style={styles.shopName} numberOfLines={1}>
                    {isMultiShop
                      ? `${uniqueShopNames.length} Stores in ${currentTownName || 'Town'}`
                      : (shop?.name || currentShop?.name)}
                  </Text>
                  {isMultiShop ? (
                    <Text style={styles.shopSubtext} numberOfLines={1}>
                      {uniqueShopNames.join(' · ')}
                    </Text>
                  ) : Boolean(currentShop?.address || currentShop?.category || shop?.address || shop?.category) && (
                    <Text style={styles.shopSubtext} numberOfLines={1}>
                      {[currentShop?.category || shop?.category, currentShop?.address || shop?.address].filter(Boolean).join(' · ')}
                    </Text>
                  )}
                </View>
              </View>
            )}

            {/* Out of 20km Delivery Zone Warning Banner */}
            {Boolean(outOfZoneMessage) && (
              <View style={styles.closedWarningBanner}>
                <Icon name="location-outline" size={20} color="#DC2626" style={{ marginRight: 10, marginTop: 2 }} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.closedWarningTitle}>Outside Delivery Zone</Text>
                  <Text style={styles.closedWarningBody}>{outOfZoneMessage}</Text>
                </View>
              </View>
            )}

            {/* Shop Operating Status Warning Banner */}
            {isShopClosed && (
              <View style={styles.closedWarningBanner}>
                <Icon name="alert-circle" size={20} color="#DC2626" style={{ marginRight: 10, marginTop: 2 }} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.closedWarningTitle}>
                    {currentShop?.isActive === false ? 'Store Currently Inactive' : 'Store Temporarily Closed'}
                  </Text>
                  <Text style={styles.closedWarningBody}>
                    {shopClosedMessage}
                  </Text>
                </View>
              </View>
            )}

            {/* List of Cart Items */}
            <View style={styles.itemsCard}>
              <View style={styles.itemsHeader}>
                <Text style={styles.itemsSectionTitle}>Items in Cart</Text>
              </View>

              {items.map(item => (
                <CartItemRow
                  key={`cart-item-${item.productId}::${item.colorName || ''}::${item.variantLabel || ''}`}
                  item={item}
                  onIncrement={onIncrement}
                  onDecrement={onDecrement}
                  onRemove={onRemove}
                />
              ))}
            </View>

            {/* Add More Items Hint Link */}
            <TouchableOpacity
              activeOpacity={0.75}
              onPress={onContinueShopping}
              style={styles.addMoreBtn}
              accessibilityRole="button"
              accessibilityLabel="Add more items from this shop"
            >
              <Icon name="add-circle-outline" size={18} color={BRAND_COLORS.charcoal} style={{ marginRight: 6 }} />
              <Text style={styles.addMoreText}>Add more items from {currentShop?.name || 'store'}</Text>
            </TouchableOpacity>

            {/* Same-Town Multi-Store Policy Pill */}
            <View style={styles.policyPill}>
              <Icon name="shield-checkmark-outline" size={13} color="#15803D" style={{ marginRight: 4 }} />
              <Text style={styles.policyText}>
                {isMultiShop
                  ? `Same-town combined delivery: Packed fresh from ${uniqueShopNames.length} stores in ${currentTownName || 'your town'}.`
                  : 'Same-town order: All items are packed fresh from local shops in your town.'}
              </Text>
            </View>
          </ScrollView>

          {/* Sticky Bottom Cart Summary */}
          <CartSummary
            subtotal={subtotal}
            deliveryFee={deliveryFee}
            deliveryDistanceKm={deliveryDistanceKm}
            deliveryRatePerKm={ratePerKm}
            isFixedDeliveryFee={isFixedDeliveryFee}
            isSubmitting={isSubmitting}
            disabled={Boolean(isShopClosed || outOfZoneMessage)}
            disabledMessage={outOfZoneMessage || shopClosedMessage}
            onProceedToCheckout={handleCheckoutPress}
          />
        </View>
      )}
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#FFFFFF'
  },
  closedWarningBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FCA5A5',
    borderRadius: 14,
    padding: 14,
    marginHorizontal: 16,
    marginBottom: 12
  },
  closedWarningTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: '#991B1B',
    marginBottom: 2
  },
  closedWarningBody: {
    fontSize: 12,
    color: '#7F1D1D',
    lineHeight: 17
  },
  navHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 10,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
    zIndex: 10
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center'
  },
  headerTitleGroup: {
    alignItems: 'center',
    flex: 1,
    marginHorizontal: 8
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '900',
    color: BRAND_COLORS.charcoal,
    letterSpacing: -0.2
  },
  headerSubtitle: {
    fontSize: 11,
    color: '#059669',
    fontWeight: '700',
    marginTop: 1
  },
  headerRightPlaceholder: {
    width: 36
  },
  clearBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 12,
    backgroundColor: '#FEF2F2',
    minWidth: 44,
    alignItems: 'center',
    justifyContent: 'center'
  },
  clearBtnText: {
    fontSize: 12,
    fontWeight: '800',
    color: BRAND_COLORS.red
  },
  mainContainer: {
    flex: 1
  },
  scrollList: {
    flex: 1,
    backgroundColor: '#F9FAFB'
  },
  scrollContent: {
    paddingBottom: 24
  },
  shopBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    marginHorizontal: 14,
    marginTop: 12,
    marginBottom: 8,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E5E7EB'
  },
  shopIconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#FFFBEA',
    borderWidth: 1,
    borderColor: '#FEF3C7',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10
  },
  shopInfoText: {
    flex: 1
  },
  orderingFromLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: '#9CA3AF',
    letterSpacing: 0.3
  },
  shopName: {
    fontSize: 14,
    fontWeight: '800',
    color: BRAND_COLORS.charcoal
  },
  shopSubtext: {
    fontSize: 11,
    color: '#6B7280',
    marginTop: 1
  },
  itemsCard: {
    backgroundColor: '#FFFFFF',
    marginHorizontal: 14,
    marginVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    overflow: 'hidden'
  },
  itemsHeader: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6'
  },
  itemsSectionTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: BRAND_COLORS.charcoal
  },
  addMoreBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
    marginHorizontal: 14,
    marginTop: 8,
    marginBottom: 10,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E5E7EB'
  },
  addMoreText: {
    fontSize: 13,
    fontWeight: '700',
    color: BRAND_COLORS.charcoal
  },
  policyPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginHorizontal: 16,
    paddingVertical: 6,
    paddingHorizontal: 12,
    backgroundColor: '#F0FDF4',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#DCFCE7'
  },
  policyText: {
    fontSize: 11,
    color: '#15803D',
    fontWeight: '600',
    textAlign: 'center'
  }
});

export default CartScreen;
