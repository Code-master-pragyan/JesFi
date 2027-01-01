import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Linking,
  ActivityIndicator,
  Alert,
  Modal,
  Animated,
  PanResponder,
  Dimensions,
  Image,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { colors, spacing, typography, radii } from '../../design-system/tokens';
import { Badge } from '../../design-system/Badge';
import { Button } from '../../design-system/Button';
import { Header } from '../../design-system/Header';
import { DeliveryOrder, RouteStep } from '../../types';
import riderOrderService from '../../services/riderOrderService';
import riderLocationService, { TrackingStatusInfo } from '../../services/riderLocationService';
import { GoogleInAppMap, RiderShopWaypoint } from '../../components/GoogleInAppMap';
import { useAuth } from '../../context/AuthContext';

const { height: SCREEN_HEIGHT } = Dimensions.get('window');
const EXPANDED_TOP = 64;
const COLLAPSED_TOP = Math.max(320, Math.round(SCREEN_HEIGHT * 0.58));
const MAP_HEIGHT = COLLAPSED_TOP + 28;

export interface DeliveryDetailsScreenProps {
  orderId: string;
  onBack: () => void;
  onOrderUpdated?: (order: DeliveryOrder) => void;
}

export type ActionModalType = 'pickup' | 'collect_cod' | 'delivered';

export const DeliveryDetailsScreen: React.FC<DeliveryDetailsScreenProps> = ({
  orderId,
  onBack,
  onOrderUpdated,
}) => {
  const { token } = useAuth();

  const [order, setOrder] = useState<DeliveryOrder | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Delivery action states
  const [actionLoading, setActionLoading] = useState<boolean>(false);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [activeModal, setActiveModal] = useState<ActionModalType | null>(null);
  const [checkedStoreIds, setCheckedStoreIds] = useState<Record<string, boolean>>({});

  // UPI QR Fallback states
  const [qrModalVisible, setQrModalVisible] = useState<boolean>(false);
  const [qrLoading, setQrLoading] = useState<boolean>(false);
  const [qrError, setQrError] = useState<string | null>(null);
  const [qrData, setQrData] = useState<{
    qrCodeId?: string;
    qrImageUrl?: string;
    amountPaise?: number;
    qrStatus?: string;
  } | null>(null);
  const [qrSecondsLeft, setQrSecondsLeft] = useState<number>(600);
  const [upiPaidSuccess, setUpiPaidSuccess] = useState<boolean>(false);

  // Sheet layer animation state (bottom map layer + upper sheet covering map on scroll/drag)
  const [isSheetExpanded, setIsSheetExpanded] = useState<boolean>(false);
  const sheetTopAnim = useRef(new Animated.Value(COLLAPSED_TOP)).current;
  const currentSheetTopRef = useRef<number>(COLLAPSED_TOP);
  const dragStartTopRef = useRef<number>(COLLAPSED_TOP);
  const scrollViewRef = useRef<ScrollView | null>(null);
  const scrollYRef = useRef<number>(0);

  // GPS Tracking status state
  const [trackingInfo, setTrackingInfo] = useState<TrackingStatusInfo>(
    riderLocationService.getStatus()
  );

  // Shortest road route state
  const [shortestRoute, setShortestRoute] = useState<{
    distanceKm: number;
    durationMinutes: number;
    geometry?: string | null;
    steps?: RouteStep[];
    source?: string;
  } | null>(null);
  const [routeWaypoints, setRouteWaypoints] = useState<{
    shops?: RiderShopWaypoint[];
  } | null>(null);
  const [loadingRoute, setLoadingRoute] = useState<boolean>(false);
  const lastRouteRecalcRef = useRef<number>(0);
  const routeRequestIdRef = useRef<number>(0);

  const animateSheetTo = useCallback(
    (targetTop: number, expanded: boolean) => {
      currentSheetTopRef.current = targetTop;
      setIsSheetExpanded(expanded);
      Animated.spring(sheetTopAnim, {
        toValue: targetTop,
        useNativeDriver: false,
        bounciness: 3,
        speed: 14,
      }).start();
    },
    [sheetTopAnim]
  );

  const expandSheet = useCallback(() => {
    animateSheetTo(EXPANDED_TOP, true);
  }, [animateSheetTo]);

  const collapseSheet = useCallback(() => {
    scrollViewRef.current?.scrollTo({ y: 0, animated: false });
    animateSheetTo(COLLAPSED_TOP, false);
  }, [animateSheetTo]);

  const toggleSheet = useCallback(() => {
    if (isSheetExpanded) {
      collapseSheet();
    } else {
      expandSheet();
    }
  }, [isSheetExpanded, collapseSheet, expandSheet]);

  const sheetPanResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_, gesture) => Math.abs(gesture.dy) > 8,
      onPanResponderGrant: () => {
        dragStartTopRef.current = currentSheetTopRef.current;
      },
      onPanResponderMove: (_, gesture) => {
        const nextTop = Math.min(
          COLLAPSED_TOP,
          Math.max(EXPANDED_TOP, dragStartTopRef.current + gesture.dy)
        );
        currentSheetTopRef.current = nextTop;
        sheetTopAnim.setValue(nextTop);
      },
      onPanResponderRelease: (_, gesture) => {
        const midpoint = (EXPANDED_TOP + COLLAPSED_TOP) / 2;
        if (gesture.vy < -0.35 || (gesture.vy <= 0.35 && currentSheetTopRef.current < midpoint)) {
          expandSheet();
        } else {
          collapseSheet();
        }
      },
    })
  ).current;

  const fetchDetails = useCallback(async () => {
    setLoading(true);
    setErrorMessage(null);

    try {
      const data = await riderOrderService.fetchOrderDetails(orderId);
      setOrder(data);
    } catch (err: any) {
      setErrorMessage(
        err.message || 'Failed to retrieve delivery specifications. Order may not be assigned to you.'
      );
    } finally {
      setLoading(false);
    }
  }, [orderId]);

  useEffect(() => {
    fetchDetails();
  }, [fetchDetails]);

  useEffect(() => {
    if (!orderId) return;
    AsyncStorage.getItem(`@jesfi_rider_pickup_${orderId}`)
      .then((raw) => {
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object') {
            setCheckedStoreIds(parsed);
          }
        }
      })
      .catch(() => {});
  }, [orderId]);

  const toggleStoreChecked = useCallback(
    (storeKey: string) => {
      setCheckedStoreIds((prev) => {
        const next = { ...prev, [storeKey]: !prev[storeKey] };
        AsyncStorage.setItem(`@jesfi_rider_pickup_${orderId}`, JSON.stringify(next)).catch(() => {});
        return next;
      });
    },
    [orderId]
  );

  useEffect(() => {
    const unsubscribe = riderLocationService.subscribeStatus((info) => {
      setTrackingInfo(info);
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (order && order.status === 'out_for_delivery' && token) {
      riderLocationService.startTracking(order.id, token).catch((err) => {
        console.warn('[DeliveryDetails] Failed to initiate GPS tracking:', err);
      });
    }
  }, [order?.id, order?.status, token]);

  const fetchRoute = useCallback(
    async (explicitCoords?: { lat?: number; lng?: number } | null) => {
      if (!orderId || !order?.deliveryLocation?.lat || !order?.deliveryLocation?.lng) return;
      const reqId = ++routeRequestIdRef.current;
      let activeCoords = explicitCoords || trackingInfo.currentLocation || order?.riderLocation || null;
      if (!activeCoords) {
        activeCoords = await riderLocationService.getCurrentLocation().catch(() => null);
      }
      if (reqId !== routeRequestIdRef.current) return;
      setLoadingRoute(true);
      try {
        const data = await riderOrderService.fetchShortestRoute(orderId, activeCoords);
        if (reqId !== routeRequestIdRef.current) return;
        if (data?.waypoints?.shops) {
          setRouteWaypoints({ shops: data.waypoints.shops });
        }
        if (data?.route && (data.route.geometry || (typeof data.route.distanceKm === 'number' && data.route.distanceKm >= 0))) {
          setShortestRoute(data.route);
        } else {
          setShortestRoute(null);
        }
      } catch (e) {
        if (reqId !== routeRequestIdRef.current) return;
        console.warn('[DeliveryDetailsScreen] Shortest route fetch failed:', e);
        setShortestRoute(null);
      } finally {
        if (reqId === routeRequestIdRef.current) {
          setLoadingRoute(false);
        }
      }
    },
    [orderId, order?.deliveryLocation?.lat, order?.deliveryLocation?.lng, trackingInfo.currentLocation, order?.riderLocation]
  );

  useEffect(() => {
    if (order?.deliveryLocation?.lat && order?.deliveryLocation?.lng) {
      fetchRoute();
    }
  }, [order?.id, order?.deliveryLocation?.lat, order?.deliveryLocation?.lng]);

  useEffect(() => {
    if (!order || order.status !== 'out_for_delivery' || !trackingInfo.currentLocation) return;
    const now = Date.now();
    if (lastRouteRecalcRef.current === 0 || now - lastRouteRecalcRef.current >= 90000) {
      lastRouteRecalcRef.current = now;
      fetchRoute(trackingInfo.currentLocation);
    }
  }, [
    order?.status,
    trackingInfo.currentLocation?.lat,
    trackingInfo.currentLocation?.lng,
    fetchRoute,
  ]);

  const handleCall = (rawPhone?: string, contactName?: string) => {
    if (!rawPhone || !rawPhone.trim()) {
      Alert.alert('Phone Unavailable', `No contact number is recorded for ${contactName || 'this contact'}.`);
      return;
    }

    const cleanPhone = rawPhone.replace(/[^\d+]/g, '');
    if (cleanPhone.length < 7) {
      Alert.alert('Invalid Number', `The contact number recorded (${rawPhone}) is not valid for direct dialing.`);
      return;
    }

    const url = `tel:${cleanPhone}`;
    Linking.openURL(url).catch((err) => {
      Alert.alert(
        'Dialer Unavailable',
        err?.message || `Unable to open phone dialer for: ${cleanPhone}`
      );
    });
  };

  // 1. Confirm Pickup Handler
  const executePickup = async () => {
    if (!order) return;
    setActionLoading(true);
    setActionSuccess(null);

    try {
      // Ask for rider location permission if not yet granted & acquire current GPS coordinates
      await riderLocationService.requestPermissions().catch(() => {});
      const initialCoords =
        (await riderLocationService.getCurrentLocation().catch(() => null)) || trackingInfo.currentLocation;
      const updated = await riderOrderService.confirmPickup(order.id, initialCoords);
      setOrder(updated);
      onOrderUpdated?.(updated);
      setActiveModal(null);
      setActionSuccess('Order picked up! Showing closer live route from your position to the customer.');
      AsyncStorage.removeItem(`@jesfi_rider_pickup_${order.id}`).catch(() => {});

      lastRouteRecalcRef.current = Date.now();
      fetchRoute(initialCoords);

      if (token) {
        riderLocationService.startTracking(updated.id, token).catch((err) => {
          console.warn('[executePickup] Failed to start GPS tracking:', err);
        });
      }
    } catch (err: any) {
      setActiveModal(null);
      Alert.alert('Pickup Failed', err.message || 'Unable to confirm pickup from store.');
      fetchDetails();
    } finally {
      setActionLoading(false);
    }
  };

  // 2. Collect Cash (COD) Handler
  const executeCollectCod = async () => {
    if (!order) return;
    setActionLoading(true);
    setActionSuccess(null);

    try {
      const updated = await riderOrderService.collectCod(order.id);
      setOrder(updated);
      onOrderUpdated?.(updated);
      setActiveModal(null);
      setActionSuccess(`₹${updated.totalAmount} collected in cash! Hand over items to complete delivery.`);
    } catch (err: any) {
      setActiveModal(null);
      Alert.alert('COD Collection Failed', err.message || 'Unable to record COD cash collection.');
      fetchDetails();
    } finally {
      setActionLoading(false);
    }
  };

  // 3. Mark Delivered Handler
  const executeMarkDelivered = async () => {
    if (!order) return;

    if (order.payment?.status !== 'collected' && order.payment?.status !== 'paid') {
      setActiveModal(null);
      Alert.alert(
        'Payment Required',
        'Cannot mark order as delivered before collecting Cash or UPI payment.'
      );
      return;
    }

    setActionLoading(true);
    setActionSuccess(null);

    try {
      const updated = await riderOrderService.markDelivered(order.id);
      setOrder(updated);
      onOrderUpdated?.(updated);
      setActiveModal(null);
      setActionSuccess('Delivery completed successfully! Great job.');
      await riderLocationService.stopTracking();
    } catch (err: any) {
      setActiveModal(null);
      Alert.alert('Delivery Completion Failed', err.message || 'Unable to mark order as delivered.');
      fetchDetails();
    } finally {
      setActionLoading(false);
    }
  };

  const handleOpenUpiQr = async () => {
    if (!order) return;
    setQrModalVisible(true);
    setQrLoading(true);
    setQrError(null);
    setUpiPaidSuccess(false);

    try {
      const res = await riderOrderService.generateUpiQr(order.id);
      const data = res.data || {};
      setQrData(data);

      let seconds = 600;
      if (data.expiresAt) {
        const diff = Math.floor((new Date(data.expiresAt).getTime() - Date.now()) / 1000);
        if (Number.isFinite(diff) && diff > 0) seconds = diff;
      } else if (data.closeBy) {
        const diff = Math.floor(Number(data.closeBy) - Date.now() / 1000);
        if (Number.isFinite(diff) && diff > 0) seconds = diff;
      }
      setQrSecondsLeft(data.qrStatus === 'closed' || data.qrStatus === 'expired' ? 0 : seconds);
    } catch (err: any) {
      setQrError(err?.message || 'Failed to generate UPI QR code. Please try again.');
    } finally {
      setQrLoading(false);
    }
  };

  // 1-second countdown timer while UPI QR modal is open
  useEffect(() => {
    if (!qrModalVisible || qrLoading || upiPaidSuccess || qrSecondsLeft <= 0) return;
    const timer = setInterval(() => {
      setQrSecondsLeft((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [qrModalVisible, qrLoading, upiPaidSuccess, qrSecondsLeft]);

  // Auto-reconcile UPI payment status every 4 seconds while QR modal is open
  useEffect(() => {
    if (!qrModalVisible || !order?.id || upiPaidSuccess || qrSecondsLeft <= 0) return;
    let cancelled = false;

    const pollPayment = async () => {
      try {
        const res = await riderOrderService.getPaymentStatus(order.id);
        if (cancelled) return;
        const rawData: any = res.data || {};
        const pay = rawData.payment;
        const status = rawData.status || pay?.status;
        const method = rawData.method || pay?.method || order.payment?.method || 'COD';
        const remoteQrStatus = rawData.qrStatus || pay?.razorpay?.qrStatus;

        if (status === 'collected' || status === 'paid') {
          setUpiPaidSuccess(true);
          setOrder((prev) =>
            prev
              ? {
                  ...prev,
                  payment: {
                    ...prev.payment,
                    method,
                    status,
                    depositStatus: pay?.depositStatus || prev.payment?.depositStatus,
                    razorpay: pay?.razorpay || {
                      ...(prev.payment?.razorpay || {}),
                      paymentId: rawData.paymentReference || prev.payment?.razorpay?.paymentId,
                    },
                  },
                }
              : prev
          );
          setActionSuccess('UPI Payment Received! You can now mark the order as delivered.');
          setTimeout(() => {
            if (!cancelled) setQrModalVisible(false);
          }, 1600);
          return;
        }

        if (remoteQrStatus === 'closed' || remoteQrStatus === 'expired') {
          setQrData((prev) => (prev ? { ...prev, qrStatus: remoteQrStatus } : prev));
          setQrSecondsLeft(0);
        }
      } catch {
        // Ignore transient poll errors; next tick will retry
      }
    };

    pollPayment();
    const interval = setInterval(pollPayment, 3500);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [qrModalVisible, order?.id, upiPaidSuccess, qrSecondsLeft]);

  const formatCountdown = (totalSecs: number): string => {
    const mins = Math.floor(totalSecs / 60);
    const secs = totalSecs % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <Header title="Delivery Details" onBack={onBack} />
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color={colors.primaryYellow} />
          <Text style={styles.loadingText}>Loading delivery details...</Text>
        </View>
      </View>
    );
  }

  if (errorMessage || !order) {
    return (
      <View style={styles.loadingContainer}>
        <Header title="Delivery Details" onBack={onBack} />
        <View style={styles.centerBox}>
          <Ionicons name="alert-circle-outline" size={48} color={colors.primaryRed} />
          <Text style={styles.errorTitle}>Unable to Load Task</Text>
          <Text style={styles.errorSubtitle}>{errorMessage || 'Unable to load delivery details.'}</Text>
          <Button
            title="Retry"
            onPress={fetchDetails}
            variant="primary"
            size="md"
            style={styles.retryButton}
          />
        </View>
      </View>
    );
  }

  const isReady = order.status === 'ready_for_pickup';
  const isOut = order.status === 'out_for_delivery';
  const isDelivered = order.status === 'delivered';
  const isCodCollected = order.payment?.status === 'collected' || order.payment?.status === 'paid';
  const isPaidOnline =
    order.payment?.method === 'UPI' ||
    upiPaidSuccess ||
    Boolean(order.payment?.razorpay?.paymentId);

  const shopLoc = order.shop?.location;
  const shopCoords =
    shopLoc?.coordinates && Array.isArray(shopLoc.coordinates) && shopLoc.coordinates.length >= 2
      ? { lat: Number(shopLoc.coordinates[1]), lng: Number(shopLoc.coordinates[0]) }
      : shopLoc?.lat && shopLoc?.lng
      ? { lat: Number(shopLoc.lat), lng: Number(shopLoc.lng) }
      : undefined;

  const extraShops: RiderShopWaypoint[] =
    routeWaypoints?.shops && routeWaypoints.shops.length > 0
      ? routeWaypoints.shops
      : (order.shops || []).reduce<RiderShopWaypoint[]>((acc, s) => {
          const loc = s.location;
          const sLat =
            loc?.coordinates && loc.coordinates.length >= 2 ? Number(loc.coordinates[1]) : Number(loc?.lat);
          const sLng =
            loc?.coordinates && loc.coordinates.length >= 2 ? Number(loc.coordinates[0]) : Number(loc?.lng);
          if (Number.isFinite(sLat) && Number.isFinite(sLng)) {
            acc.push({ id: s.id, name: s.name, lat: sLat, lng: sLng });
          }
          return acc;
        }, []);

  const rawStores =
    order.shops && order.shops.length > 0 ? order.shops : order.shop ? [order.shop] : [];
  const pickupStores = rawStores.map((s, idx) => {
    const loc = s.location;
    const sLat =
      loc?.coordinates && loc.coordinates.length >= 2 ? Number(loc.coordinates[1]) : Number(loc?.lat);
    const sLng =
      loc?.coordinates && loc.coordinates.length >= 2 ? Number(loc.coordinates[0]) : Number(loc?.lng);
    const coords =
      Number.isFinite(sLat) && Number.isFinite(sLng) ? { lat: sLat, lng: sLng } : undefined;
    const storeKey = String(s.id || s.name || `store-${idx}`);
    const storeItems = (order.items || []).filter(
      (it) =>
        (it.shop && s.id && String(it.shop) === String(s.id)) ||
        (it.shopName && s.name && it.shopName === s.name)
    );
    return {
      key: storeKey,
      id: s.id,
      name: s.name || 'Pickup Store',
      address: s.address || 'Store address unrecorded',
      phone: s.phone,
      coords,
      items: storeItems,
    };
  });

  const isMultiStore = pickupStores.length > 1;
  const checkedStoresCount = pickupStores.filter((s) => Boolean(checkedStoreIds[s.key])).length;
  const allStoresChecked = !isMultiStore || checkedStoresCount === pickupStores.length;

  return (
    <View style={styles.container}>
      {/* BOTTOM LAYER: Live Google Map + Floating Back Button */}
      <View style={[styles.mapLayer, { height: MAP_HEIGHT }]}>
        {order.deliveryLocation?.lat && order.deliveryLocation?.lng ? (
          <GoogleInAppMap
            currentLocation={trackingInfo.currentLocation || order.riderLocation || null}
            destinationLocation={order.deliveryLocation}
            shopLocation={shopCoords}
            additionalShops={extraShops}
            shopName={order.shop?.name}
            customerAddress={order.address}
            customerName={order.customerName}
            routeGeometry={shortestRoute?.geometry ?? null}
            steps={shortestRoute?.steps ?? []}
            routeProvider={shortestRoute?.source}
            routeDistanceKm={shortestRoute?.distanceKm ?? null}
            durationMinutes={shortestRoute?.durationMinutes ?? null}
            onRefreshRoute={() => fetchRoute()}
            isLoadingRoute={loadingRoute}
            height={MAP_HEIGHT}
            borderless
            topControlsLeftOffset={62}
            recenterBottomOffset={38}
            isLiveTracking={isOut}
          />
        ) : (
          <View style={styles.mapFallbackBox}>
            <Ionicons name="map-outline" size={34} color={colors.textMuted} />
            <Text style={styles.mapFallbackText}>Delivery coordinates unavailable</Text>
          </View>
        )}

        {/* Floating "<" Back Button on Top-Left of Map */}
        <TouchableOpacity
          onPress={onBack}
          style={styles.floatingBackBtn}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel="Back to tasks"
        >
          <Ionicons name="chevron-back" size={22} color={colors.charcoal} />
        </TouchableOpacity>
      </View>

      {/* UPPER LAYER: Rounded Bottom Sheet that slides up to cover Map when scrolled */}
      <Animated.View style={[styles.upperSheetLayer, { top: sheetTopAnim }]}>
        {/* Drag Handle + Order Strip + 1-2-3 Stepper (Drag or Tap to Expand/Collapse) */}
        <View {...sheetPanResponder.panHandlers} style={styles.sheetTopRegion}>
          <TouchableOpacity
            onPress={toggleSheet}
            activeOpacity={0.8}
            style={styles.dragHandleTouchArea}
            accessibilityLabel={isSheetExpanded ? 'Collapse details sheet' : 'Expand details sheet'}
          >
            <View style={styles.dragHandlePill} />
          </TouchableOpacity>

          <View style={styles.sheetOrderHeader}>
            <View style={styles.orderTitleRow}>
              <Text style={styles.orderCodeText}>Order #{order.id.slice(-6).toUpperCase()}</Text>
              {isOut && (
                <View style={styles.liveGpsChip}>
                  <View
                    style={[
                      styles.liveGpsDot,
                      trackingInfo.state === 'active' ? styles.gpsDotGreen : styles.gpsDotAmber,
                    ]}
                  />
                  <Text style={styles.liveGpsText}>
                    {trackingInfo.state === 'active' ? 'LIVE GPS' : 'GPS SYNC'}
                  </Text>
                </View>
              )}
            </View>
            <TouchableOpacity onPress={toggleSheet} style={styles.sheetExpandBtn} activeOpacity={0.7}>
              <Ionicons
                name={isSheetExpanded ? 'chevron-down' : 'chevron-up'}
                size={18}
                color={colors.charcoal}
              />
            </TouchableOpacity>
          </View>

          {/* 3-Step Horizontal Stepper: 1 Pickup — 2 Collect — 3 Delivered */}
          <View style={styles.stepperContainer}>
            {/* Step 1: Pickup */}
            <View style={styles.stepItem}>
              <View
                style={[
                  styles.stepCircle,
                  isReady
                    ? styles.stepCircleActive
                    : isOut || isDelivered
                    ? styles.stepCircleDone
                    : styles.stepCirclePending,
                ]}
              >
                {isOut || isDelivered ? (
                  <Ionicons name="checkmark" size={14} color={colors.white} />
                ) : (
                  <Text style={[styles.stepNumText, isReady && styles.stepNumTextActive]}>1</Text>
                )}
              </View>
              <Text style={[styles.stepLabel, (isReady || isOut || isDelivered) && styles.stepLabelActive]}>
                Pickup
              </Text>
            </View>

            <View style={[styles.stepConnector, (isOut || isDelivered) && styles.stepConnectorActive]} />

            {/* Step 2: Collect */}
            <View style={styles.stepItem}>
              <View
                style={[
                  styles.stepCircle,
                  isOut && !isCodCollected
                    ? styles.stepCircleActive
                    : isCodCollected || isDelivered
                    ? styles.stepCircleDone
                    : styles.stepCirclePending,
                ]}
              >
                {isCodCollected || isDelivered ? (
                  <Ionicons name="checkmark" size={14} color={colors.white} />
                ) : (
                  <Text style={[styles.stepNumText, isOut && !isCodCollected && styles.stepNumTextActive]}>2</Text>
                )}
              </View>
              <Text
                style={[
                  styles.stepLabel,
                  (isCodCollected || isDelivered || (isOut && !isCodCollected)) && styles.stepLabelActive,
                ]}
              >
                Collect
              </Text>
            </View>

            <View style={[styles.stepConnector, isDelivered && styles.stepConnectorActive]} />

            {/* Step 3: Delivered */}
            <View style={styles.stepItem}>
              <View
                style={[
                  styles.stepCircle,
                  isDelivered
                    ? styles.stepCircleDone
                    : isOut && isCodCollected
                    ? styles.stepCircleActive
                    : styles.stepCirclePending,
                ]}
              >
                {isDelivered ? (
                  <Ionicons name="checkmark" size={14} color={colors.white} />
                ) : (
                  <Text style={[styles.stepNumText, isOut && isCodCollected && styles.stepNumTextActive]}>3</Text>
                )}
              </View>
              <Text style={[styles.stepLabel, isDelivered && styles.stepLabelActive]}>Delivered</Text>
            </View>
          </View>
        </View>

        {/* Scrollable Details Area: Product Details + Customer Delivery Point */}
        <ScrollView
          ref={scrollViewRef}
          style={styles.sheetScroll}
          contentContainerStyle={styles.sheetScrollContent}
          showsVerticalScrollIndicator={false}
          scrollEventThrottle={16}
          onScroll={(e) => {
            const y = e.nativeEvent.contentOffset.y;
            scrollYRef.current = y;
            if (!isSheetExpanded && y > 12) {
              expandSheet();
            }
          }}
        >
          {actionSuccess ? (
            <View style={styles.successAlert}>
              <Ionicons name="checkmark-circle" size={18} color="#059669" />
              <Text style={styles.successAlertText}>{actionSuccess}</Text>
            </View>
          ) : null}

          {/* Section 1: Product Details */}
          <View style={styles.detailSection}>
            <View style={styles.sectionHeaderRow}>
              <View style={styles.sectionIconBadge}>
                <Ionicons name="basket-outline" size={18} color={colors.charcoal} />
              </View>
              <View style={styles.sectionTitleGroup}>
                <Text style={styles.sectionTitle}>Product Details</Text>
                <Text style={styles.sectionSub}>{order.items?.length || 0} item(s) • Total ₹{order.totalAmount}</Text>
              </View>
              <Badge
                label={
                  isPaidOnline && isCodCollected
                    ? 'Paid Online (UPI)'
                    : isCodCollected
                    ? 'COD Collected'
                    : `COD ₹${order.totalAmount}`
                }
                variant={isCodCollected ? 'delivered' : 'cod'}
              />
            </View>

            <View style={styles.itemsList}>
              {(order.items || []).map((item, index) => (
                <View key={`${item.product}-${index}`} style={styles.itemRow}>
                  <View style={styles.itemQtyBadge}>
                    <Text style={styles.itemQtyText}>{item.quantity}x</Text>
                  </View>
                  <Text style={styles.itemName} numberOfLines={2}>
                    {item.name}
                  </Text>
                  <Text style={styles.itemPrice}>₹{item.price * item.quantity}</Text>
                </View>
              ))}
            </View>

            <View style={styles.totalsDivider} />
            <View style={styles.totalRow}>
              <Text style={styles.totalLabel}>
                Items ₹{order.subtotal} + Delivery ₹{order.deliveryFee}
                {(order.coinDiscount || order.coinsApplied || 0) > 0
                  ? ` - ₹${Math.round(order.coinDiscount || order.coinsApplied || 0)} Coins`
                  : ''}
                {(order.couponDiscount || 0) > 0
                  ? ` - ₹${Math.round(order.couponDiscount || 0)} Coupon${order.couponCode ? ` (${order.couponCode})` : ''}`
                  : ''}
              </Text>
              <Text style={styles.totalValue}>₹{Math.round(order.totalAmount)}</Text>
            </View>
          </View>

          {/* Section 2: Pickup Point Details (Single or Multi-Store with Checkmarks) */}
          <View style={styles.detailSection}>
            <View style={styles.sectionHeaderRow}>
              <View style={styles.sectionIconBadge}>
                <Ionicons name="storefront" size={18} color={colors.charcoal} />
              </View>
              <View style={styles.sectionTitleGroup}>
                <Text style={styles.sectionTitle}>
                  {isMultiStore ? 'Pickup Points (Check All Stores)' : 'Pickup Point Details'}
                </Text>
                <Text style={styles.sectionSub}>
                  {isMultiStore
                    ? `${isOut || isDelivered ? pickupStores.length : checkedStoresCount}/${pickupStores.length} stores picked up`
                    : 'Origin Store'}
                </Text>
              </View>
            </View>

            {isMultiStore ? (
              <View style={styles.multiStoreList}>
                {pickupStores.map((store) => {
                  const isChecked = isOut || isDelivered || Boolean(checkedStoreIds[store.key]);
                  return (
                    <View
                      key={store.key}
                      style={[styles.multiStoreCard, isChecked && styles.multiStoreCardChecked]}
                    >
                      <TouchableOpacity
                        style={styles.storeCheckRow}
                        onPress={() => isReady && toggleStoreChecked(store.key)}
                        disabled={!isReady}
                        activeOpacity={0.75}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: isChecked }}
                      >
                        <View
                          style={[
                            styles.checkboxBox,
                            isChecked && styles.checkboxBoxChecked,
                          ]}
                        >
                          {isChecked && <Ionicons name="checkmark" size={15} color={colors.white} />}
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.primaryEntityName}>{store.name}</Text>
                          <Text style={styles.entityAddress}>{store.address}</Text>
                          {store.items.length > 0 && (
                            <Text style={styles.storeItemsTag}>
                              {store.items.map((it) => `${it.quantity}x ${it.name}`).join(', ')}
                            </Text>
                          )}
                        </View>
                      </TouchableOpacity>

                      <View style={styles.storeMiniActions}>
                        {store.phone ? (
                          <TouchableOpacity
                            onPress={() => handleCall(store.phone, store.name)}
                            style={styles.storeMiniBtn}
                          >
                            <Ionicons name="call-outline" size={14} color={colors.charcoal} />
                            <Text style={styles.storeMiniBtnText}>Call</Text>
                          </TouchableOpacity>
                        ) : null}
                        {store.coords ? (
                          <TouchableOpacity
                            onPress={() =>
                              riderLocationService.openTurnByTurnNavigation(
                                store.coords!.lat,
                                store.coords!.lng,
                                store.name
                              )
                            }
                            style={[styles.storeMiniBtn, styles.storeMiniNavBtn]}
                          >
                            <Ionicons name="navigate" size={14} color={colors.charcoal} />
                            <Text style={styles.storeMiniBtnText}>Navigate</Text>
                          </TouchableOpacity>
                        ) : null}
                      </View>
                    </View>
                  );
                })}
              </View>
            ) : (
              <>
                <Text style={styles.primaryEntityName}>{order.shop?.name || 'Local Store'}</Text>
                <Text style={styles.entityAddress}>{order.shop?.address || 'Store address unrecorded'}</Text>

                <View style={styles.actionButtonsRow}>
                  {order.shop?.phone ? (
                    <TouchableOpacity
                      activeOpacity={0.75}
                      onPress={() => handleCall(order.shop?.phone, order.shop?.name)}
                      style={styles.secondaryActionBtn}
                      accessibilityRole="button"
                      accessibilityLabel={`Call store ${order.shop?.name}`}
                    >
                      <Ionicons name="call" size={16} color={colors.charcoal} />
                      <Text style={styles.secondaryActionText}>Call Store</Text>
                    </TouchableOpacity>
                  ) : null}

                  {shopCoords ? (
                    <TouchableOpacity
                      activeOpacity={0.75}
                      onPress={() =>
                        riderLocationService.openTurnByTurnNavigation(
                          shopCoords.lat,
                          shopCoords.lng,
                          order.shop?.name || 'Pickup Store'
                        )
                      }
                      style={styles.navActionBtn}
                      accessibilityRole="button"
                      accessibilityLabel="Navigate to Store"
                    >
                      <Ionicons name="navigate" size={16} color={colors.charcoal} />
                      <Text style={styles.secondaryActionText}>Navigate to Store</Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
              </>
            )}
          </View>

          {/* Section 3: Customer Delivery Point (Call Customer only; in-app live map shows path) */}
          <View style={styles.detailSection}>
            <View style={styles.sectionHeaderRow}>
              <View style={[styles.sectionIconBadge, styles.customerIconBadge]}>
                <Ionicons name="location" size={18} color={colors.primaryRed} />
              </View>
              <View style={styles.sectionTitleGroup}>
                <Text style={styles.sectionTitle}>Customer Delivery Point</Text>
                <Text style={styles.sectionSub}>Dropoff Doorstep</Text>
              </View>
            </View>

            <Text style={styles.primaryEntityName}>{order.customerName || 'Valued Customer'}</Text>
            <Text style={styles.entityAddress}>{order.address || 'Address unrecorded'}</Text>

            {order.instructions ? (
              <View style={styles.instructionsBox}>
                <Ionicons name="information-circle-outline" size={16} color="#B45309" />
                <Text style={styles.instructionsText}>Note: {order.instructions}</Text>
              </View>
            ) : null}

            {(order.phone || (order.deliveryLocation?.lat && order.deliveryLocation?.lng)) ? (
              <View style={styles.actionButtonsRow}>
                {order.phone ? (
                  <TouchableOpacity
                    activeOpacity={0.75}
                    onPress={() => handleCall(order.phone, order.customerName)}
                    style={styles.secondaryActionBtn}
                    accessibilityRole="button"
                    accessibilityLabel={`Call customer ${order.customerName}`}
                  >
                    <Ionicons name="call" size={16} color={colors.charcoal} />
                    <Text style={styles.secondaryActionText}>Call Customer</Text>
                  </TouchableOpacity>
                ) : null}

                {order.deliveryLocation?.lat && order.deliveryLocation?.lng ? (
                  <TouchableOpacity
                    activeOpacity={0.75}
                    onPress={() =>
                      riderLocationService
                        .openTurnByTurnNavigation(
                          order.deliveryLocation.lat,
                          order.deliveryLocation.lng,
                          order.customerName || 'Customer Delivery'
                        )
                        .catch((err) =>
                          Alert.alert('Navigation Error', err?.message || 'Unable to launch Google Maps navigation.')
                        )
                    }
                    style={styles.navActionBtn}
                    accessibilityRole="button"
                    accessibilityLabel="Navigate to Customer"
                  >
                    <Ionicons name="navigate" size={16} color={colors.charcoal} />
                    <Text style={styles.secondaryActionText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}>
                      Navigate to Customer
                    </Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            ) : null}
          </View>
        </ScrollView>

        {/* Pinned Bottom Delivery Action Bar */}
        <View style={styles.bottomActionBar}>
          {isReady && (
            <Button
              title={
                allStoresChecked
                  ? 'Out for Delivery (Picked Up All)'
                  : `Check All Stores (${checkedStoresCount}/${pickupStores.length})`
              }
              variant="primary"
              size="lg"
              loading={actionLoading}
              disabled={actionLoading || !allStoresChecked}
              onPress={() => setActiveModal('pickup')}
              icon={<Ionicons name="bag-check-outline" size={20} color={colors.charcoal} />}
              style={styles.fullWidthButton}
            />
          )}

          {isOut && !isCodCollected && (
            <View style={styles.dualPayRow}>
              <Button
                title={`Collect Cash (₹${Math.round(order.totalAmount)})`}
                variant="primary"
                size="md"
                loading={actionLoading}
                disabled={actionLoading}
                onPress={() => setActiveModal('collect_cod')}
                icon={<Ionicons name="cash-outline" size={16} color={colors.charcoal} />}
                style={styles.dualPayHalfBtn}
                textStyle={styles.dualPayText}
              />
              <TouchableOpacity
                style={styles.upiQrButton}
                onPress={handleOpenUpiQr}
                disabled={actionLoading || qrLoading}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel="Pay Online via UPI QR"
              >
                <Ionicons name="qr-code-outline" size={16} color={colors.charcoal} />
                <Text
                  style={styles.upiQrButtonText}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.82}
                >
                  Pay Online (UPI QR)
                </Text>
              </TouchableOpacity>
            </View>
          )}

          {isOut && isCodCollected && (
            <View style={styles.deliveredBarWrap}>
              {isPaidOnline && (
                <View style={styles.paidOnlineBanner}>
                  <Ionicons name="checkmark-circle" size={16} color="#059669" />
                  <Text style={styles.paidOnlineBannerText}>Paid Online (UPI)</Text>
                </View>
              )}
              <Button
                title="Mark as Delivered"
                variant="success"
                size="lg"
                loading={actionLoading}
                disabled={actionLoading}
                onPress={() => setActiveModal('delivered')}
                icon={<Ionicons name="checkmark-circle-outline" size={20} color={colors.white} />}
                style={styles.fullWidthButton}
              />
            </View>
          )}

          {isDelivered && (
            <Button
              title="Back to Task Board"
              variant="outline"
              size="lg"
              onPress={onBack}
              icon={<Ionicons name="arrow-back-outline" size={18} color={colors.charcoal} />}
              style={styles.fullWidthButton}
            />
          )}
        </View>
      </Animated.View>

      {/* UPI QR Fallback Payment Modal */}
      <Modal
        visible={qrModalVisible}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setQrModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.qrModalCard}>
            <View style={styles.qrModalHeader}>
              <Text style={styles.qrModalTitle}>Scan & Pay via UPI</Text>
              <TouchableOpacity
                onPress={() => setQrModalVisible(false)}
                style={styles.qrCloseBtn}
                accessibilityLabel="Close QR modal"
              >
                <Ionicons name="close" size={20} color={colors.charcoal} />
              </TouchableOpacity>
            </View>

            {qrLoading ? (
              <View style={styles.qrCenterState}>
                <ActivityIndicator size="large" color={colors.charcoal} />
                <Text style={styles.qrStatusSub}>Generating official JesFi UPI QR...</Text>
              </View>
            ) : upiPaidSuccess ? (
              <View style={styles.qrCenterState}>
                <View style={styles.qrSuccessIconWrap}>
                  <Ionicons name="checkmark-circle" size={48} color="#059669" />
                </View>
                <Text style={styles.qrSuccessTitle}>UPI Payment Received</Text>
                <Text style={styles.qrStatusSub}>
                  ₹{Math.round((qrData?.amountPaise || order.totalAmount * 100) / 100)} verified. You can now mark the order delivered.
                </Text>
                <Button
                  title="Continue to Delivery"
                  variant="success"
                  size="md"
                  onPress={() => setQrModalVisible(false)}
                  style={{ marginTop: spacing.md, width: '100%' }}
                />
              </View>
            ) : qrError ? (
              <View style={styles.qrCenterState}>
                <Ionicons name="alert-circle-outline" size={40} color={colors.primaryRed} />
                <Text style={styles.qrErrorText}>{qrError}</Text>
                <Button
                  title="Retry QR Generation"
                  variant="primary"
                  size="md"
                  onPress={handleOpenUpiQr}
                  style={{ marginTop: spacing.md, width: '100%' }}
                />
              </View>
            ) : qrSecondsLeft <= 0 || qrData?.qrStatus === 'closed' || qrData?.qrStatus === 'expired' ? (
              <View style={styles.qrCenterState}>
                <Ionicons name="time-outline" size={42} color="#B45309" />
                <Text style={styles.qrExpiredTitle}>QR Expired</Text>
                <Text style={styles.qrStatusSub}>
                  This QR code has expired. Generate a fresh QR code or switch to Collect Cash.
                </Text>
                <Button
                  title="QR Expired — Generate New QR"
                  variant="primary"
                  size="md"
                  onPress={handleOpenUpiQr}
                  style={{ marginTop: spacing.md, width: '100%' }}
                />
              </View>
            ) : (
              <View style={styles.qrBody}>
                <View style={styles.qrDirectedBadge}>
                  <Ionicons name="shield-checkmark" size={14} color="#065F46" />
                  <Text style={styles.qrDirectedText}>Directed to JesFi Official</Text>
                </View>

                <Text style={styles.qrAmountText}>
                  ₹{Math.round((qrData?.amountPaise || order.totalAmount * 100) / 100)}
                </Text>

                {qrData?.qrImageUrl ? (
                  <View style={styles.qrImageFrame}>
                    <Image
                      source={{ uri: qrData.qrImageUrl }}
                      style={styles.qrImage}
                      resizeMode="contain"
                    />
                  </View>
                ) : null}

                <View style={styles.qrTimerRow}>
                  <Ionicons name="time-outline" size={15} color={colors.charcoal} />
                  <Text style={styles.qrTimerText}>
                    Expires in {formatCountdown(qrSecondsLeft)} • Waiting for payment...
                  </Text>
                </View>

                <TouchableOpacity
                  onPress={() => setQrModalVisible(false)}
                  style={styles.switchToCashBtn}
                >
                  <Text style={styles.switchToCashText}>Switch back to Collect Cash</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        </View>
      </Modal>

      {/* Confirmation Modals */}
      <Modal
        visible={activeModal !== null}
        transparent={true}
        animationType="fade"
        onRequestClose={() => !actionLoading && setActiveModal(null)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            {activeModal === 'pickup' && (
              <>
                <View style={styles.modalIconBox}>
                  <Ionicons name="bag-check" size={32} color={colors.charcoal} />
                </View>
                <Text style={styles.modalTitle}>Confirm Store Pickup?</Text>
                <Text style={styles.modalBody}>
                  Have you verified all {order.items?.length || 0} items with{' '}
                  <Text style={styles.modalBoldText}>{order.shop?.name || 'the store'}</Text>?
                </Text>
                <Text style={styles.modalSubnote}>
                  Confirming pickup moves this order to "Out for Delivery" and begins live GPS tracking.
                </Text>

                <View style={styles.modalButtonRow}>
                  <Button
                    title="Cancel"
                    variant="outline"
                    size="md"
                    disabled={actionLoading}
                    onPress={() => setActiveModal(null)}
                    style={styles.modalHalfButton}
                    textStyle={styles.modalBtnText}
                  />
                  <Button
                    title="Yes, Picked Up"
                    variant="primary"
                    size="md"
                    loading={actionLoading}
                    disabled={actionLoading}
                    onPress={executePickup}
                    style={styles.modalHalfButton}
                    textStyle={styles.modalBtnText}
                  />
                </View>
              </>
            )}

            {activeModal === 'collect_cod' && (
              <>
                <View style={[styles.modalIconBox, styles.modalCashIconBox]}>
                  <Ionicons name="cash" size={32} color="#854D0E" />
                </View>
                <Text style={styles.modalTitle}>Confirm Cash Collection</Text>
                <View style={styles.modalAmountBox}>
                  <Text style={styles.modalAmountLabel}>CASH TO COLLECT</Text>
                  <Text style={styles.modalAmountValue}>₹{order.totalAmount}</Text>
                </View>
                <Text style={styles.modalBody}>
                  Have you received exactly ₹{order.totalAmount} in cash from{' '}
                  <Text style={styles.modalBoldText}>{order.customerName}</Text>?
                </Text>

                <View style={styles.modalButtonRow}>
                  <Button
                    title="Cancel"
                    variant="outline"
                    size="md"
                    disabled={actionLoading}
                    onPress={() => setActiveModal(null)}
                    style={styles.modalHalfButton}
                  />
                  <Button
                    title="Confirm Cash"
                    variant="primary"
                    size="md"
                    loading={actionLoading}
                    disabled={actionLoading}
                    onPress={executeCollectCod}
                    style={styles.modalHalfButton}
                  />
                </View>
              </>
            )}

            {activeModal === 'delivered' && (
              <>
                <View style={[styles.modalIconBox, styles.modalDeliveredIconBox]}>
                  <Ionicons name="checkmark-circle" size={32} color="#059669" />
                </View>
                <Text style={styles.modalTitle}>Complete Order Delivery?</Text>
                <Text style={styles.modalBody}>
                  Confirm that the package has been safely handed over to{' '}
                  <Text style={styles.modalBoldText}>{order.customerName}</Text> at{' '}
                  <Text style={styles.modalBoldText}>{order.address}</Text>.
                </Text>

                <View style={styles.modalButtonRow}>
                  <Button
                    title="Cancel"
                    variant="outline"
                    size="md"
                    disabled={actionLoading}
                    onPress={() => setActiveModal(null)}
                    style={styles.modalHalfButton}
                  />
                  <Button
                    title="Yes, Delivered"
                    variant="success"
                    size="md"
                    loading={actionLoading}
                    disabled={actionLoading}
                    onPress={executeMarkDelivered}
                    style={styles.modalHalfButton}
                  />
                </View>
              </>
            )}
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.white,
  },
  loadingContainer: {
    flex: 1,
    backgroundColor: colors.white,
  },
  centerBox: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.xl,
    gap: spacing.md,
  },
  loadingText: {
    fontSize: typography.sizes.sm,
    color: colors.textSecondary,
  },
  errorTitle: {
    fontSize: typography.sizes.lg,
    fontWeight: typography.weights.bold,
    color: colors.charcoal,
  },
  errorSubtitle: {
    fontSize: typography.sizes.sm,
    color: colors.textSecondary,
    textAlign: 'center',
  },
  retryButton: {
    marginTop: spacing.sm,
    minWidth: 140,
  },

  // Bottom Map Layer
  mapLayer: {
    width: '100%',
    position: 'relative',
    backgroundColor: '#E5E7EB',
    zIndex: 1,
  },
  mapFallbackBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  mapFallbackText: {
    fontSize: typography.sizes.sm,
    color: colors.textSecondary,
  },
  floatingBackBtn: {
    position: 'absolute',
    top: 10,
    left: 12,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.96)',
    borderWidth: 1,
    borderColor: colors.borderGrey,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
    shadowColor: '#000',
    shadowOpacity: 0.14,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
  },

  // Upper Sheet Layer
  upperSheetLayer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 10,
    backgroundColor: colors.white,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    borderTopWidth: 1,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: colors.borderGrey,
    elevation: 10,
    shadowColor: '#000',
    shadowOpacity: 0.14,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: -4 },
    overflow: 'hidden',
  },
  sheetTopRegion: {
    backgroundColor: colors.white,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderGrey,
  },
  dragHandleTouchArea: {
    alignItems: 'center',
    paddingTop: 10,
    paddingBottom: 6,
  },
  dragHandlePill: {
    width: 44,
    height: 4.5,
    borderRadius: 3,
    backgroundColor: '#D1D5DB',
  },
  sheetOrderHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.sm,
  },
  orderTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  orderCodeText: {
    fontSize: typography.sizes.md,
    fontWeight: typography.weights.heavy,
    color: colors.charcoal,
  },
  liveGpsChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#ECFDF5',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#A7F3D0',
  },
  liveGpsDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  gpsDotGreen: {
    backgroundColor: '#059669',
  },
  gpsDotAmber: {
    backgroundColor: '#D97706',
  },
  liveGpsText: {
    fontSize: 10,
    fontWeight: typography.weights.bold,
    color: '#065F46',
  },
  sheetExpandBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: colors.surfaceSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },

  // 1 - 2 - 3 Stepper
  stepperContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 6,
    paddingHorizontal: 4,
  },
  stepItem: {
    alignItems: 'center',
    gap: 4,
  },
  stepCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
  },
  stepCirclePending: {
    backgroundColor: colors.surfaceSubtle,
    borderColor: colors.borderGrey,
  },
  stepCircleActive: {
    backgroundColor: colors.primaryYellow,
    borderColor: colors.charcoal,
  },
  stepCircleDone: {
    backgroundColor: colors.successGreen,
    borderColor: colors.successGreen,
  },
  stepNumText: {
    fontSize: 12,
    fontWeight: typography.weights.bold,
    color: colors.textMuted,
  },
  stepNumTextActive: {
    color: colors.charcoal,
  },
  stepLabel: {
    fontSize: 11,
    fontWeight: typography.weights.semibold,
    color: colors.textMuted,
  },
  stepLabelActive: {
    color: colors.charcoal,
    fontWeight: typography.weights.bold,
  },
  stepConnector: {
    flex: 1,
    height: 2,
    backgroundColor: colors.borderGrey,
    marginBottom: 16,
    marginHorizontal: 6,
  },
  stepConnectorActive: {
    backgroundColor: colors.successGreen,
  },

  // Scroll Content
  sheetScroll: {
    flex: 1,
  },
  sheetScrollContent: {
    padding: spacing.lg,
    gap: spacing.md,
    paddingBottom: spacing.xl,
  },
  successAlert: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    borderRadius: radii.md,
    padding: spacing.sm,
  },
  successAlertText: {
    flex: 1,
    fontSize: 12,
    color: '#065F46',
    fontWeight: typography.weights.semibold,
  },
  detailSection: {
    backgroundColor: colors.white,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.borderGrey,
    padding: spacing.md,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: spacing.sm,
  },
  sectionIconBadge: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: colors.surfaceSubtle,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.borderGrey,
  },
  customerIconBadge: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
  },
  sectionTitleGroup: {
    flex: 1,
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: typography.weights.bold,
    color: colors.charcoal,
  },
  sectionSub: {
    fontSize: 12,
    color: colors.textSecondary,
  },

  // Items
  itemsList: {
    gap: 8,
    marginTop: 4,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  itemQtyBadge: {
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.borderGrey,
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  itemQtyText: {
    fontSize: 12,
    fontWeight: typography.weights.bold,
    color: colors.charcoal,
  },
  itemName: {
    flex: 1,
    fontSize: 13.5,
    fontWeight: typography.weights.medium,
    color: colors.charcoal,
  },
  itemPrice: {
    fontSize: 13.5,
    fontWeight: typography.weights.bold,
    color: colors.charcoal,
  },
  totalsDivider: {
    height: 1,
    backgroundColor: colors.borderGrey,
    marginVertical: spacing.sm,
  },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  totalLabel: {
    fontSize: 12,
    color: colors.textSecondary,
    fontWeight: typography.weights.medium,
  },
  totalValue: {
    fontSize: 16,
    fontWeight: typography.weights.heavy,
    color: colors.charcoal,
  },

  // Customer Delivery Point
  primaryEntityName: {
    fontSize: 15,
    fontWeight: typography.weights.bold,
    color: colors.charcoal,
    marginBottom: 2,
  },
  entityAddress: {
    fontSize: 13,
    color: colors.textSecondary,
    lineHeight: 19,
  },
  instructionsBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: radii.sm,
    padding: 8,
    marginTop: 8,
  },
  instructionsText: {
    flex: 1,
    fontSize: 12,
    color: '#92400E',
    fontWeight: typography.weights.medium,
  },
  actionButtonsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: spacing.md,
  },
  secondaryActionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.borderGrey,
    borderRadius: radii.md,
    paddingVertical: 10,
    paddingHorizontal: 8,
  },
  navActionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.primaryYellow,
    borderWidth: 1,
    borderColor: colors.charcoal,
    borderRadius: radii.md,
    paddingVertical: 10,
    paddingHorizontal: 8,
  },
  secondaryActionText: {
    fontSize: 13,
    fontWeight: typography.weights.bold,
    color: colors.charcoal,
  },
  storePickupStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: spacing.sm,
    padding: 10,
    borderRadius: radii.md,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.borderGrey,
  },
  storeStripTitle: {
    fontSize: 12.5,
    fontWeight: typography.weights.bold,
    color: colors.charcoal,
  },
  storeStripAddress: {
    fontSize: 11.5,
    color: colors.textSecondary,
  },
  storeCallChip: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.borderGrey,
    alignItems: 'center',
    justifyContent: 'center',
  },
  multiStoreList: {
    gap: 10,
    marginTop: 4,
  },
  multiStoreCard: {
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.borderGrey,
    backgroundColor: colors.surfaceSubtle,
    padding: spacing.sm + 2,
  },
  multiStoreCardChecked: {
    borderColor: '#86EFAC',
    backgroundColor: '#F0FDF4',
  },
  storeCheckRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  checkboxBox: {
    width: 24,
    height: 24,
    borderRadius: 7,
    borderWidth: 1.8,
    borderColor: colors.charcoal,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  checkboxBoxChecked: {
    backgroundColor: colors.successGreen,
    borderColor: colors.successGreen,
  },
  storeItemsTag: {
    fontSize: 11.5,
    color: colors.charcoal,
    fontWeight: typography.weights.semibold,
    marginTop: 4,
  },
  storeMiniActions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 8,
    paddingLeft: 34,
  },
  storeMiniBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radii.sm,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.borderGrey,
  },
  storeMiniNavBtn: {
    backgroundColor: colors.primaryYellow,
    borderColor: colors.charcoal,
  },
  storeMiniBtnText: {
    fontSize: 12,
    fontWeight: typography.weights.bold,
    color: colors.charcoal,
  },

  // Bottom Action Bar
  bottomActionBar: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    backgroundColor: colors.white,
    borderTopWidth: 1,
    borderTopColor: colors.borderGrey,
  },
  fullWidthButton: {
    width: '100%',
  },
  dualPayRow: {
    flexDirection: 'row',
    gap: 10,
    width: '100%',
  },
  dualPayHalfBtn: {
    flex: 1,
    paddingHorizontal: 10,
    minHeight: 46,
  },
  dualPayText: {
    fontSize: 12.5,
  },
  upiQrButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: colors.white,
    borderWidth: 1.5,
    borderColor: colors.charcoal,
    borderRadius: radii.md,
    paddingVertical: 12,
    paddingHorizontal: 10,
    minHeight: 46,
  },
  upiQrButtonText: {
    fontSize: 12.5,
    fontWeight: typography.weights.bold,
    color: colors.charcoal,
    flexShrink: 1,
  },
  deliveredBarWrap: {
    width: '100%',
    gap: 8,
  },
  paidOnlineBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    borderRadius: radii.md,
    paddingVertical: 6,
  },
  paidOnlineBannerText: {
    fontSize: 12.5,
    fontWeight: typography.weights.bold,
    color: '#065F46',
  },
  qrModalCard: {
    backgroundColor: colors.white,
    borderRadius: 22,
    padding: spacing.xl,
  },
  qrModalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
  },
  qrModalTitle: {
    fontSize: typography.sizes.lg,
    fontWeight: typography.weights.heavy,
    color: colors.charcoal,
  },
  qrCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.lightGrey,
    alignItems: 'center',
    justifyContent: 'center',
  },
  qrCenterState: {
    alignItems: 'center',
    paddingVertical: spacing.lg,
    gap: 10,
  },
  qrSuccessIconWrap: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: '#DCFCE7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  qrSuccessTitle: {
    fontSize: 18,
    fontWeight: typography.weights.heavy,
    color: '#065F46',
  },
  qrExpiredTitle: {
    fontSize: 17,
    fontWeight: typography.weights.bold,
    color: '#B45309',
  },
  qrErrorText: {
    fontSize: 13,
    color: colors.primaryRed,
    textAlign: 'center',
    fontWeight: typography.weights.semibold,
  },
  qrStatusSub: {
    fontSize: 13,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 19,
  },
  qrBody: {
    alignItems: 'center',
  },
  qrDirectedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 4,
    marginBottom: 8,
  },
  qrDirectedText: {
    fontSize: 11.5,
    fontWeight: typography.weights.bold,
    color: '#065F46',
  },
  qrAmountText: {
    fontSize: 28,
    fontWeight: typography.weights.heavy,
    color: colors.charcoal,
    marginBottom: 12,
  },
  qrImageFrame: {
    width: 240,
    height: 240,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: colors.borderGrey,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    marginBottom: 12,
  },
  qrImage: {
    width: 440,
    height: 660,
    transform: [{ translateY: -8 }],
  },
  qrTimerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: radii.md,
    paddingHorizontal: 12,
    paddingVertical: 7,
    marginBottom: 12,
  },
  qrTimerText: {
    fontSize: 12,
    fontWeight: typography.weights.bold,
    color: '#92400E',
  },
  switchToCashBtn: {
    paddingVertical: 6,
    paddingHorizontal: 10,
  },
  switchToCashText: {
    fontSize: 12.5,
    fontWeight: typography.weights.bold,
    color: colors.charcoal,
    textDecorationLine: 'underline',
  },

  // Modals
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    padding: spacing.xl,
  },
  modalContent: {
    backgroundColor: colors.white,
    borderRadius: 20,
    padding: spacing.xl,
    alignItems: 'center',
  },
  modalIconBox: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: colors.primaryYellow,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
  },
  modalCashIconBox: {
    backgroundColor: '#FEF3C7',
  },
  modalDeliveredIconBox: {
    backgroundColor: '#DCFCE7',
  },
  modalTitle: {
    fontSize: typography.sizes.lg,
    fontWeight: typography.weights.bold,
    color: colors.charcoal,
    marginBottom: spacing.sm,
    textAlign: 'center',
  },
  modalBody: {
    fontSize: typography.sizes.sm,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: spacing.sm,
  },
  modalBoldText: {
    fontWeight: typography.weights.bold,
    color: colors.charcoal,
  },
  modalSubnote: {
    fontSize: 12,
    color: colors.textMuted,
    textAlign: 'center',
    marginBottom: spacing.lg,
  },
  modalAmountBox: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: radii.md,
    paddingVertical: 10,
    paddingHorizontal: 20,
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  modalAmountLabel: {
    fontSize: 10,
    fontWeight: typography.weights.bold,
    color: '#92400E',
    letterSpacing: 0.8,
  },
  modalAmountValue: {
    fontSize: 22,
    fontWeight: typography.weights.heavy,
    color: colors.charcoal,
  },
  modalButtonRow: {
    flexDirection: 'row',
    gap: spacing.md,
    width: '100%',
    marginTop: spacing.sm,
  },
  modalHalfButton: {
    flex: 1,
    paddingHorizontal: 10,
  },
  modalBtnText: {
    fontSize: 13.5,
  },
});

export default DeliveryDetailsScreen;
