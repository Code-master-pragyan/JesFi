import React, { useState, useEffect, useRef } from 'react';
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
import RazorpayCheckout from 'react-native-razorpay';
import { BRAND_COLORS } from '../../design-system/theme/colors';
import { Icon } from '../../design-system/components/Navigation/Icon';
import { CartItem, CartShopContext } from '../../services/cartStorageService';
import { shopDiscoveryService, calculateHaversineKm } from '../../services/shopDiscoveryService';
import { STANDARD_DELIVERY_FEE } from '../cart/components/CartSummary';
import {
  AddressItem,
  calculateEarnedCoinsPreview,
  checkoutService,
  CreatedOrderData,
  formatRazorpayCheckoutError,
  generateIdempotencyKey
} from '../../services/checkoutService';
import { coinService } from '../../services/coinService';
import { DeliveryAddressSection } from './components/DeliveryAddressSection';
import { CheckoutCoinsCard } from './components/CheckoutCoinsCard';
import { CheckoutCouponCard, AppliedCouponInfo } from './components/CheckoutCouponCard';
import { CheckoutOrderSummary } from './components/CheckoutOrderSummary';
import { PlaceOrderButton } from './components/PlaceOrderButton';

export interface CheckoutScreenProps {
  shop: CartShopContext | null;
  items: CartItem[];
  userToken: string;
  userName?: string;
  userPhone?: string;
  userCoins?: number;
  savedAddresses?: AddressItem[];
  initialCoords?: { lat: number; lng: number } | null;
  initialAddress?: string;
  onBackToCart: () => void;
  onProceedToPayment?: (checkoutData: {
    shop: CartShopContext | null;
    items: CartItem[];
    totalAmount: number;
    deliveryFee: number;
    distanceKm: number;
    address: string;
    coords: { lat: number; lng: number };
    applyCoins?: boolean;
    coinsToRedeem?: number;
    couponCode?: string;
    couponDiscount?: number;
  }) => void;
  onOrderPlaced: (order: CreatedOrderData) => void;
  style?: ViewStyle;
}

const extractShopCoords = (shopLoc: any): { lat: number; lng: number } | null => {
  if (!shopLoc) return null;
  if ('coordinates' in shopLoc && Array.isArray(shopLoc.coordinates) && shopLoc.coordinates.length >= 2) {
    const lng = Number(shopLoc.coordinates[0]);
    const lat = Number(shopLoc.coordinates[1]);
    if (Number.isFinite(lat) && Number.isFinite(lng)) return { lat, lng };
  }
  if ('lat' in shopLoc && 'lng' in shopLoc) {
    const lat = Number((shopLoc as any).lat);
    const lng = Number((shopLoc as any).lng);
    if (Number.isFinite(lat) && Number.isFinite(lng)) return { lat, lng };
  }
  return null;
};

const calculateDynamicDeliveryPricing = (
  customerCoords: { lat: number; lng: number } | null,
  shopLoc: any,
  knownDistance?: number | null,
  ratePerKm: number = 8,
  maxRadiusKm?: number | null
): { deliveryFee: number; distanceKm: number; isOutOfZone: boolean; warning: string | null } => {
  const safeRate = Number.isFinite(Number(ratePerKm)) && Number(ratePerKm) >= 0 ? Number(ratePerKm) : 8;
  const hasExplicitCap = typeof maxRadiusKm === 'number' && Number.isFinite(maxRadiusKm) && maxRadiusKm > 0;

  if (typeof knownDistance === 'number' && Number.isFinite(knownDistance) && knownDistance > 0) {
    if (hasExplicitCap && knownDistance > maxRadiusKm!) {
      return {
        deliveryFee: 0,
        distanceKm: knownDistance,
        isOutOfZone: true,
        warning: `Delivery unavailable: Selected address is ${knownDistance} km away, outside our ${maxRadiusKm} km delivery zone.`
      };
    }
    const fee = Math.round(knownDistance * safeRate);
    return { deliveryFee: fee, distanceKm: knownDistance, isOutOfZone: false, warning: null };
  }

  if (!customerCoords || !Number.isFinite(customerCoords.lat) || !Number.isFinite(customerCoords.lng)) {
    return { deliveryFee: Math.round(1.0 * safeRate), distanceKm: 1.0, isOutOfZone: false, warning: null };
  }
  const sCoords = extractShopCoords(shopLoc);
  if (!sCoords) {
    return { deliveryFee: Math.round(1.0 * safeRate), distanceKm: 1.0, isOutOfZone: false, warning: null };
  }
  const straightKm = calculateHaversineKm(customerCoords.lat, customerCoords.lng, sCoords.lat, sCoords.lng);
  const roadKm = Math.round(straightKm * 1.25 * 10) / 10;
  if (hasExplicitCap && roadKm > maxRadiusKm!) {
    return {
      deliveryFee: 0,
      distanceKm: roadKm,
      isOutOfZone: true,
      warning: `Delivery unavailable: Selected address is ${roadKm} km away, outside our ${maxRadiusKm} km delivery zone.`
    };
  }
  const fee = Math.round(roadKm * safeRate);
  return { deliveryFee: fee, distanceKm: roadKm, isOutOfZone: false, warning: null };
};

/**
 * Stage 3.3.3 — Customer Checkout Screen
 * 
 * Coordinates delivery address selection, GPS location capture,
 * order summary review, COD payment, and reliable backend order placement.
 */
export const CheckoutScreen: React.FC<CheckoutScreenProps> = ({
  shop,
  items = [],
  userToken,
  userName = 'Customer',
  userPhone = '',
  userCoins = 0,
  savedAddresses = [],
  initialCoords = null,
  initialAddress = '',
  onBackToCart,
  onProceedToPayment,
  onOrderPlaced,
  style
}) => {
  const insets = useSafeAreaInsets();
  const [currentShop, setCurrentShop] = useState<CartShopContext | null>(shop);
  const [paymentMethod, setPaymentMethod] = useState<'UPI' | 'COD'>('UPI');
  const [pendingUpiOrder, setPendingUpiOrder] = useState<CreatedOrderData | null>(null);
  const [upiNotice, setUpiNotice] = useState<string | null>(null);
  const [deliveryRatePerKm, setDeliveryRatePerKm] = useState<number>(8);
  const idempotencyKeyRef = useRef<string>(generateIdempotencyKey());
  const proceedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const itemsSignature = Array.isArray(items)
    ? items.map((it) => `${it.productId}:${it.quantity}:${it.colorName || ''}:${it.variantLabel || ''}`).join('|')
    : '';

  useEffect(() => {
    let mounted = true;
    checkoutService.getDeliveryRate(true).then((fetchedRate) => {
      if (mounted && Number.isFinite(fetchedRate)) {
        setDeliveryRatePerKm(fetchedRate);
      }
    }).catch(() => {});
    return () => {
      mounted = false;
      if (proceedTimerRef.current) {
        clearTimeout(proceedTimerRef.current);
        proceedTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    idempotencyKeyRef.current = generateIdempotencyKey();
  }, [shop?.id, itemsSignature]);

  useEffect(() => {
    setCurrentShop(shop);
    if (shop) {
      const updatedPricing = calculateDynamicDeliveryPricing(selectedCoords, shop.location, (shop as any)?.distanceKm, deliveryRatePerKm);
      if (!isFixedDeliveryFee) {
        setDeliveryFee(updatedPricing.deliveryFee);
      }
      setDeliveryDistanceKm(updatedPricing.distanceKm);
      setIsOutOfZone(updatedPricing.isOutOfZone);
      setServiceabilityWarning(updatedPricing.warning);
    }
  }, [shop]);

  // Real-time synchronization for checkout store status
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

  const isShopClosed = currentShop && (currentShop.isActive === false || currentShop.isAcceptingOrders === false);
  const shopClosedMessage = currentShop?.isActive === false
    ? 'This store is currently inactive and cannot accept orders.'
    : 'This store is temporarily closed and not accepting new orders at the moment. Please return to your cart; your items are saved.';

  // Selected address state: Always prioritize the active GPS address set from Home
  const hasActiveHomeLocation = Boolean(
    initialCoords &&
    Number.isFinite(initialCoords.lat) &&
    Number.isFinite(initialCoords.lng) &&
    initialAddress &&
    initialAddress.trim()
  );

  const activeMatchingSaved = hasActiveHomeLocation && initialCoords && Array.isArray(savedAddresses)
    ? savedAddresses.find(a => 
        (a.address && a.address.trim() === initialAddress.trim()) ||
        (Number.isFinite(a.lat) && Number.isFinite(a.lng) && Math.abs(a.lat - initialCoords.lat) < 0.0001 && Math.abs(a.lng - initialCoords.lng) < 0.0001)
      )
    : null;

  const defaultAddr = Array.isArray(savedAddresses)
    ? (savedAddresses.find(a => a.isDefault) || savedAddresses[0])
    : null;

  const [selectedAddressId, setSelectedAddressId] = useState<string | null>(
    hasActiveHomeLocation
      ? (activeMatchingSaved ? (activeMatchingSaved.id || activeMatchingSaved._id || null) : null)
      : (defaultAddr ? (defaultAddr.id || defaultAddr._id || null) : null)
  );
  const [selectedCoords, setSelectedCoords] = useState<{ lat: number; lng: number } | null>(
    hasActiveHomeLocation
      ? initialCoords
      : (defaultAddr ? { lat: defaultAddr.lat, lng: defaultAddr.lng } : null)
  );
  const [customAddress, setCustomAddress] = useState<string>(
    hasActiveHomeLocation
      ? initialAddress
      : (defaultAddr ? defaultAddr.address : '')
  );

  // GPS acquiring states
  const [isLocating, setIsLocating] = useState<boolean>(false);
  const [locationError, setLocationError] = useState<string | null>(null);

  // Initial dynamic pricing computation based on initial active or default address coords
  const initialTargetCoords = hasActiveHomeLocation
    ? initialCoords
    : (defaultAddr ? { lat: defaultAddr.lat, lng: defaultAddr.lng } : null);
  const initialPricing = calculateDynamicDeliveryPricing(initialTargetCoords, currentShop?.location, currentShop?.distanceKm, deliveryRatePerKm);

  // Submission & serviceability states
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [serviceabilityWarning, setServiceabilityWarning] = useState<string | null>(initialPricing.warning);
  const [isOutOfZone, setIsOutOfZone] = useState<boolean>(initialPricing.isOutOfZone);

  // Delivery pricing state (dynamic ₹8/km or category fixed delivery fee override)
  const [deliveryFee, setDeliveryFee] = useState<number>(() => initialPricing.deliveryFee);
  const [deliveryDistanceKm, setDeliveryDistanceKm] = useState<number>(() => initialPricing.distanceKm);
  const [isFixedDeliveryFee, setIsFixedDeliveryFee] = useState<boolean>(false);

  // JesFi Coins wallet & redemption state
  const [availableCoins, setAvailableCoins] = useState<number>(Math.max(0, Math.floor(Number(userCoins) || 0)));
  const [isLoadingCoins, setIsLoadingCoins] = useState<boolean>(Boolean(userToken));
  const [applyCoins, setApplyCoins] = useState<boolean>(false);
  const [appliedCoupon, setAppliedCoupon] = useState<AppliedCouponInfo | null>(null);

  useEffect(() => {
    let isMounted = true;
    async function loadCoins() {
      if (!userToken) {
        setIsLoadingCoins(false);
        return;
      }
      try {
        const res = await coinService.fetchCoinBalance(userToken);
        if (isMounted) {
          setAvailableCoins(Math.max(0, Math.floor(Number(res.balance) || 0)));
        }
      } catch {
        // Keep initial userCoins fallback cleanly
      } finally {
        if (isMounted) setIsLoadingCoins(false);
      }
    }
    loadCoins();
    return () => {
      isMounted = false;
    };
  }, [userToken]);

  // Calculations (Coupon deducted at the end from total including delivery charge & coins)
  const subtotal = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const totalBeforeCoins = Math.round(subtotal + deliveryFee);
  const redeemableCoins = Math.max(0, Math.min(availableCoins, totalBeforeCoins));
  const coinsApplied = applyCoins ? redeemableCoins : 0;
  const afterCoins = Math.max(0, totalBeforeCoins - coinsApplied);
  const couponDiscount = appliedCoupon
    ? Math.max(0, Math.min(afterCoins, Math.round(Number(appliedCoupon.discountAmount) || 0)))
    : 0;
  const totalAmount = Math.max(0, afterCoins - couponDiscount);
  const earnedCoinsPreview = calculateEarnedCoinsPreview(subtotal);

  // Real-time authoritative delivery fee calculation from backend
  useEffect(() => {
    let isMounted = true;
    async function updateFee() {
      const resolvedShopId = currentShop?.id || (currentShop as any)?._id;
      if (!resolvedShopId || !selectedCoords || !Number.isFinite(selectedCoords.lat) || !Number.isFinite(selectedCoords.lng)) {
        return;
      }
      let activeRate = deliveryRatePerKm;
      try {
        activeRate = await checkoutService.getDeliveryRate(true);
        if (isMounted && Number.isFinite(activeRate)) {
          setDeliveryRatePerKm(activeRate);
        }
      } catch {}

      try {
        const preview = await checkoutService.getDeliveryFeePreview(
          resolvedShopId,
          selectedCoords.lat,
          selectedCoords.lng,
          userToken
        );
        if (isMounted) {
          if (preview.isOutOfZone || preview.isAvailable === false) {
            setIsOutOfZone(true);
            setDeliveryFee(0);
            setDeliveryDistanceKm(preview.distanceKm || 0);
            setServiceabilityWarning(
              preview.message || 'Delivery unavailable: Selected address is outside our operational delivery zone.'
            );
          } else if (preview.distanceKm > 0) {
            setIsOutOfZone(false);
            setServiceabilityWarning(null);
            const finalRate = typeof preview.ratePerKm === 'number' ? preview.ratePerKm : activeRate;
            setDeliveryRatePerKm(finalRate);
            setDeliveryDistanceKm(preview.distanceKm);
            setIsFixedDeliveryFee(Boolean(preview.isFixedDeliveryFee));
            const resolvedFee =
              typeof preview.deliveryFee === 'number' && preview.deliveryFee >= 0
                ? Math.round(preview.deliveryFee)
                : Math.round(preview.distanceKm * finalRate);
            setDeliveryFee(resolvedFee);
          } else {
            throw new Error('Empty preview distance');
          }
        }
      } catch (err) {
        // Safe local estimation fallback using road tortuosity
        if (isMounted) {
          const fallback = calculateDynamicDeliveryPricing(selectedCoords, currentShop?.location, undefined, activeRate);
          setIsOutOfZone(fallback.isOutOfZone);
          if (!isFixedDeliveryFee) {
            setDeliveryFee(fallback.deliveryFee);
          }
          setDeliveryDistanceKm(fallback.distanceKm);
          setServiceabilityWarning(fallback.warning);
        }
      }
    }
    updateFee();
    return () => {
      isMounted = false;
    };
  }, [currentShop?.id, (currentShop as any)?._id, selectedCoords?.lat, selectedCoords?.lng, userToken]);

  // Address selection handler
  const handleSelectSavedAddress = (addr: AddressItem) => {
    const id = addr.id || addr._id || null;
    setSelectedAddressId(id);
    const newCoords = { lat: addr.lat, lng: addr.lng };
    setSelectedCoords(newCoords);
    setCustomAddress(addr.address);
    setLocationError(null);
    const immediatePricing = calculateDynamicDeliveryPricing(newCoords, currentShop?.location, undefined, deliveryRatePerKm);
    if (!isFixedDeliveryFee) {
      setDeliveryFee(immediatePricing.deliveryFee);
    }
    setDeliveryDistanceKm(immediatePricing.distanceKm);
    setIsOutOfZone(immediatePricing.isOutOfZone);
    setServiceabilityWarning(immediatePricing.warning);
  };

  // GPS acquisition handler
  const handleUseCurrentLocation = async () => {
    setIsLocating(true);
    setLocationError(null);
    try {
      const result = await checkoutService.requestCurrentGpsLocation();
      setSelectedCoords(result.coords);
      setSelectedAddressId(null); // Switch away from saved preset to GPS mode
      if (result.formattedAddress) {
        setCustomAddress(result.formattedAddress);
      }
      const immediatePricing = calculateDynamicDeliveryPricing(result.coords, currentShop?.location, undefined, deliveryRatePerKm);
      if (!isFixedDeliveryFee) {
        setDeliveryFee(immediatePricing.deliveryFee);
      }
      setDeliveryDistanceKm(immediatePricing.distanceKm);
      setIsOutOfZone(immediatePricing.isOutOfZone);
      setServiceabilityWarning(immediatePricing.warning);
    } catch (err: any) {
      setLocationError(err.message || 'Unable to retrieve your current location.');
    } finally {
      setIsLocating(false);
    }
  };

  // Order submission handler
  const handlePlaceOrder = async () => {
    if (isSubmitting) return;

    // 1. Validate cart emptiness
    if (!items || items.length === 0) {
      Alert.alert('Empty Cart', 'Your cart is empty. Please add items before checking out.');
      return;
    }

    // 2. Validate shop context & availability
    if (!currentShop || !currentShop.id) {
      Alert.alert('Store Unavailable', 'Could not verify the fulfilling store for your items.');
      return;
    }

    // 2.5 Validate delivery zone boundary (enforced authoritatively by town.serviceRadiusKm via backend preview)
    if (isOutOfZone) {
      Alert.alert(
        'Delivery Not Available',
        serviceabilityWarning ||
          `Your selected address${deliveryDistanceKm ? ` (${deliveryDistanceKm.toFixed(1)} km away)` : ''} is outside the store's operational delivery zone. You can browse the app freely, but orders cannot be placed for this address.`
      );
      return;
    }

    if (currentShop.isActive === false) {
      Alert.alert('Store Inactive', 'This store is currently inactive and cannot accept new orders.');
      return;
    }

    if (currentShop.isAcceptingOrders === false) {
      Alert.alert(
        'Store Temporarily Closed',
        'This store is temporarily closed and not accepting new orders at the moment. Please return to your cart; your items are preserved.'
      );
      return;
    }

    // 3. Validate authentication
    if (!userToken) {
      Alert.alert('Sign In Required', 'Please sign in to place your grocery delivery order.');
      return;
    }

    // 4. Validate delivery address text
    const finalAddress = customAddress.trim();
    if (!finalAddress) {
      Alert.alert('Delivery Address Required', 'Please enter or select a full delivery address.');
      return;
    }

    // 5. Validate coordinates
    if (!selectedCoords || !Number.isFinite(selectedCoords.lat) || !Number.isFinite(selectedCoords.lng)) {
      Alert.alert(
        'GPS Map Pin Required',
        'Please select a saved address or tap "Use Current Location" to attach accurate delivery coordinates.'
      );
      return;
    }

    // If separate payment selection step is enabled, smoothly transition after swipe animation
    if (onProceedToPayment) {
      setIsSubmitting(true);
      if (proceedTimerRef.current) clearTimeout(proceedTimerRef.current);
      proceedTimerRef.current = setTimeout(() => {
        proceedTimerRef.current = null;
        setIsSubmitting(false);
        onProceedToPayment({
          shop: currentShop,
          items,
          totalAmount: Math.round(totalAmount),
          deliveryFee: Math.round(deliveryFee),
          distanceKm: deliveryDistanceKm,
          address: finalAddress,
          coords: selectedCoords,
          applyCoins: Boolean(applyCoins && coinsApplied > 0),
          coinsToRedeem: coinsApplied,
          ...(appliedCoupon ? { couponCode: appliedCoupon.code, couponDiscount } : {})
        });
      }, 700);
      return;
    }

    setIsSubmitting(true);
    setUpiNotice(null);

    const launchRazorpayForOrder = async (order: CreatedOrderData) => {
      const orderId = order.id || (order as any)._id;
      try {
        const rzpInit = await checkoutService.createRazorpayOrder(orderId, userToken);
        if (!rzpInit?.success || !rzpInit?.data) {
          throw new Error('Could not initialize UPI payment session.');
        }

        const rzpData = rzpInit.data;
        const rzpResult = await RazorpayCheckout.open({
          description: 'JesFi Grocery Order',
          currency: rzpData.currency || 'INR',
          key: rzpData.keyId,
          amount: rzpData.amountPaise,
          order_id: rzpData.razorpayOrderId,
          name: 'JesFi',
          prefill: {
            contact: userPhone,
            name: userName
          },
          theme: {
            color: BRAND_COLORS.yellow
          }
        });

        if (rzpResult && rzpResult.razorpay_payment_id) {
          const verifyRes = await checkoutService.verifyRazorpayPayment(
            orderId,
            {
              razorpay_order_id: rzpResult.razorpay_order_id || rzpData.razorpayOrderId,
              razorpay_payment_id: rzpResult.razorpay_payment_id,
              razorpay_signature: rzpResult.razorpay_signature
            },
            userToken
          );

          if (verifyRes && verifyRes.success) {
            setPendingUpiOrder(null);
            setUpiNotice(null);
            const verifiedData: any = verifyRes.data || {};
            const confirmedOrder: CreatedOrderData = {
              ...order,
              status: verifiedData.status || 'confirmed',
              payment: {
                ...((order as any).payment || {}),
                ...(verifiedData.payment || {}),
                method: 'UPI',
                status: 'paid'
              }
            } as CreatedOrderData;
            onOrderPlaced(confirmedOrder);
            return;
          }
          throw new Error('Payment signature verification did not succeed.');
        }

        throw new Error('Payment was not completed.');
      } catch (rzpErr: any) {
        // Reconcile once with backend in case payment captured right before modal closed
        try {
          const statusRes = await checkoutService.getPaymentStatus(orderId, userToken);
          const payStatus = statusRes?.data?.payment?.status || statusRes?.data?.status;
          const ordStatus = statusRes?.data?.orderStatus;
          const isAlreadyPaid =
            Boolean(statusRes?.success) &&
            (payStatus === 'paid' || payStatus === 'collected') &&
            ordStatus !== 'awaiting_payment' &&
            ordStatus !== 'cancelled' &&
            statusRes?.data?.isEligibleForFulfillment !== false;

          if (isAlreadyPaid) {
            setPendingUpiOrder(null);
            setUpiNotice(null);
            const reconciledOrder: CreatedOrderData = {
              ...order,
              status: ordStatus || 'pending',
              payment: {
                ...((order as any).payment || {}),
                ...(statusRes.data?.payment || {}),
                method: statusRes.data?.method || 'UPI',
                status: payStatus || 'paid'
              }
            } as CreatedOrderData;
            onOrderPlaced(reconciledOrder);
            return;
          }
        } catch (reconcileErr) {
          console.warn('[CheckoutScreen] Payment reconciliation check failed:', reconcileErr);
        }

        const formatted = formatRazorpayCheckoutError(rzpErr);
        if (formatted.isCancelled) {
          console.info('[CheckoutScreen] UPI checkout cancelled by user');
          await checkoutService.cancelUnpaidUpiOrder(orderId, userToken);
          setPendingUpiOrder(null);
          idempotencyKeyRef.current = generateIdempotencyKey();
        } else {
          console.warn('[CheckoutScreen] UPI checkout failed:', formatted.message);
          setPendingUpiOrder(order);
        }

        setUpiNotice(formatted.message);
        setIsSubmitting(false);
      }
    };

    try {
      if (paymentMethod === 'UPI' && pendingUpiOrder) {
        await launchRazorpayForOrder(pendingUpiOrder);
        return;
      }

      const payload = {
        shopId: currentShop?.id || items[0]?.shopId,
        items: items.map(item => ({
          productId: item.productId,
          quantity: item.quantity,
          shopId: item.shopId || currentShop?.id,
          ...(item.variantLabel ? { variantLabel: item.variantLabel } : {}),
          ...(item.colorName ? { colorName: item.colorName } : {})
        })),
        customerName: userName,
        phone: userPhone,
        address: finalAddress,
        deliveryLocation: {
          lat: selectedCoords.lat,
          lng: selectedCoords.lng
        },
        applyCoins: Boolean(applyCoins && coinsApplied > 0),
        coinsToRedeem: coinsApplied,
        ...(appliedCoupon ? { couponCode: appliedCoupon.code } : {}),
        paymentMethod
      };

      if (paymentMethod === 'UPI') {
        const result = await checkoutService.createOrder(payload, userToken, idempotencyKeyRef.current);
        if (result && result.success && result.data) {
          setPendingUpiOrder(result.data);
          await launchRazorpayForOrder(result.data);
        } else {
          throw new Error(result?.message || 'Order could not be processed.');
        }
        return;
      }

      const startTime = Date.now();
      const result = await checkoutService.createOrder(payload, userToken, idempotencyKeyRef.current);
      if (result && result.success && result.data) {
        setPendingUpiOrder(null);
        const elapsed = Date.now() - startTime;
        const remainingAnimTime = Math.max(0, 3500 - elapsed);
        setTimeout(() => {
          onOrderPlaced(result.data);
        }, remainingAnimTime);
      } else {
        throw new Error(result?.message || 'Order could not be processed.');
      }
    } catch (err: any) {
      const errMsg = err.message || 'Failed to place order. Please try again.';
      Alert.alert('Order Placement Notice', errMsg);
      setIsSubmitting(false);
    }
  };

  const handleRetryUpiPayment = () => {
    if (!pendingUpiOrder || isSubmitting) return;
    handlePlaceOrder();
  };

  return (
    <SafeAreaView style={[styles.root, style]}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />

      {/* Screen Header */}
      <View style={[styles.navHeader, { paddingTop: Platform.OS === 'android' ? Math.max(insets.top + 8, 16) : Math.max(insets.top + 4, 12) }]}>
        <TouchableOpacity
          onPress={onBackToCart}
          disabled={isSubmitting}
          style={styles.backBtn}
          accessibilityRole="button"
          accessibilityLabel="Back to cart"
        >
          <Icon name="arrow-back" size={20} color={BRAND_COLORS.charcoal} />
        </TouchableOpacity>

        <View style={styles.headerTitleGroup}>
          <Text style={styles.headerTitle}>Checkout</Text>
          <Text style={styles.headerSubtitle}>Cash on Delivery · Verified Store</Text>
        </View>

        <View style={styles.headerRightPlaceholder} />
      </View>

      {/* Main Scrollable Content */}
      <ScrollView
        style={styles.scrollList}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {/* Closed Store Warning Banner */}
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

        {/* Customer Contact Card */}
        <View style={styles.contactCard}>
          <View style={styles.contactIconCircle}>
            <Icon name="person-outline" size={16} color={BRAND_COLORS.charcoal} />
          </View>
          <View style={styles.contactTextGroup}>
            <Text style={styles.contactLabel}>Delivering To</Text>
            <Text style={styles.contactName}>{userName}</Text>
            {Boolean(userPhone) && (
              <Text style={styles.contactPhone}>{userPhone}</Text>
            )}
          </View>
        </View>

        {/* 1. Delivery Address Section */}
        <DeliveryAddressSection
          addresses={savedAddresses}
          selectedAddressId={selectedAddressId}
          onSelectAddress={handleSelectSavedAddress}
          onUseCurrentLocation={handleUseCurrentLocation}
          isLocating={isLocating}
          locationError={locationError}
          activeCoords={selectedCoords}
          customAddressText={customAddress}
          onChangeCustomAddress={setCustomAddress}
          serviceabilityWarning={serviceabilityWarning}
        />

        {/* 2. JesFi Coins Redemption & Reward Preview */}
        <CheckoutCoinsCard
          availableCoins={availableCoins}
          redeemableCoins={redeemableCoins}
          earnedCoinsPreview={earnedCoinsPreview}
          isApplied={applyCoins && coinsApplied > 0}
          isLoadingBalance={isLoadingCoins}
          disabled={isSubmitting || Boolean(isShopClosed)}
          onToggleApply={() => setApplyCoins(prev => !prev)}
        />

        {/* 2B. Coupon Code Box (below JesFi Coins, locks once applied) */}
        <CheckoutCouponCard
          appliedCoupon={appliedCoupon}
          disabled={isSubmitting || Boolean(isShopClosed)}
          onApplyCoupon={async (code) => {
            const validated = await checkoutService.validateCoupon(code, userToken);
            setAppliedCoupon({ code: validated.code, discountAmount: validated.discountAmount });
          }}
        />

        {/* 3. Order Items & Bill Details */}
        <CheckoutOrderSummary
          shop={currentShop}
          items={items}
          deliveryFee={deliveryFee}
          deliveryDistanceKm={deliveryDistanceKm}
          deliveryRatePerKm={deliveryRatePerKm}
          isFixedDeliveryFee={isFixedDeliveryFee}
          coinsApplied={coinsApplied}
          appliedCoupon={appliedCoupon}
        />
      </ScrollView>

      {/* Sticky Bottom Action */}
      <PlaceOrderButton
        totalAmount={totalAmount}
        isSubmitting={isSubmitting}
        disabled={items.length === 0 || !customAddress.trim() || !selectedCoords || Boolean(isShopClosed) || isOutOfZone}
        disabledLabel={isOutOfZone ? 'Out of Delivery Zone' : undefined}
        onPlaceOrder={handlePlaceOrder}
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#F9FAFB'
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
    marginTop: 12,
    marginBottom: 4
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
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 16,
    paddingBottom: 16,
    minHeight: 64,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
    zIndex: 10
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center'
  },
  headerTitleGroup: {
    alignItems: 'center'
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '900',
    color: BRAND_COLORS.charcoal
  },
  headerSubtitle: {
    fontSize: 11,
    color: '#059669',
    fontWeight: '700',
    marginTop: 1
  },
  headerRightPlaceholder: {
    width: 38
  },
  scrollList: {
    flex: 1
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 120
  },
  contactCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 12,
    marginBottom: 16
  },
  contactIconCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10
  },
  contactTextGroup: {
    flex: 1
  },
  contactLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: '#6B7280',
    textTransform: 'uppercase',
    letterSpacing: 0.5
  },
  contactName: {
    fontSize: 13,
    fontWeight: '800',
    color: BRAND_COLORS.charcoal
  },
  contactPhone: {
    fontSize: 11,
    color: '#6B7280',
    marginTop: 1
  },
  upiRetryBanner: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FCD34D',
    borderRadius: 14,
    padding: 14,
    marginBottom: 20
  },
  upiRetryTextRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 10
  },
  upiRetryText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '600',
    color: '#92400E',
    lineHeight: 18
  },
  upiRetryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: BRAND_COLORS.yellow,
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 14
  },
  upiRetryBtnText: {
    fontSize: 13,
    fontWeight: '800',
    color: BRAND_COLORS.charcoal
  }
});

export default CheckoutScreen;
