import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  StatusBar,
  Platform,
  Animated,
  PanResponder,
  Dimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { orderService, CustomerOrderData, OrderStatus } from '../../services/orderService';
import {
  trackingSocketService,
  TrackingConnectionState,
  RiderLocationUpdate,
} from '../../services/trackingSocketService';
import { TrackingConnectionIndicator } from './components/TrackingConnectionIndicator';
import { OrderProgressTimeline } from './components/OrderProgressTimeline';
import { GoogleInAppMap, ShopMapWaypoint } from '../../components/GoogleInAppMap';
import { RiderInformationCard } from './components/RiderInformationCard';
import { TrackingStatusMessage } from './components/TrackingStatusMessage';

const { height: SCREEN_HEIGHT } = Dimensions.get('window');
const COLLAPSED_TOP = Math.max(310, Math.round(SCREEN_HEIGHT * 0.54));
const MAP_HEIGHT = COLLAPSED_TOP + 28;

export interface OrderTrackingScreenProps {
  orderId: string;
  token: string;
  initialOrderData?: CustomerOrderData;
  onBack: () => void;
  onViewOrderDetails?: (orderId: string) => void;
  onContinueShopping?: () => void;
}

const isValidNumber = (val: any): val is number => typeof val === 'number' && Number.isFinite(val);
const isValidCoordPair = (lat?: any, lng?: any): boolean =>
  isValidNumber(lat) &&
  isValidNumber(lng) &&
  lat >= -90 &&
  lat <= 90 &&
  lng >= -180 &&
  lng <= 180 &&
  !(lat === 0 && lng === 0);

const isValidRiderCoord = (
  loc: any
): loc is { lat: number; lng: number; heading?: number | null; speed?: number | null; updatedAt?: string } =>
  Boolean(loc && isValidCoordPair(loc.lat, loc.lng));

export const OrderTrackingScreen: React.FC<OrderTrackingScreenProps> = ({
  orderId,
  token,
  initialOrderData,
  onBack,
  onViewOrderDetails,
  onContinueShopping,
}) => {
  const insets = useSafeAreaInsets();
  const safeTop =
    Platform.OS === 'android'
      ? Math.max(insets.top, StatusBar.currentHeight || 28) + 8
      : Math.max(insets.top, 10);
  const expandedTop = safeTop + 52;

  const [order, setOrder] = useState<CustomerOrderData | null>(initialOrderData || null);
  const [riderLocation, setRiderLocation] = useState<{
    lat: number;
    lng: number;
    heading?: number | null;
    speed?: number | null;
    updatedAt?: string;
  } | null>(isValidRiderCoord(initialOrderData?.riderLocation) ? initialOrderData!.riderLocation! : null);
  const [connectionState, setConnectionState] = useState<TrackingConnectionState>('connecting');
  const [loading, setLoading] = useState<boolean>(!initialOrderData);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [staleSeconds, setStaleSeconds] = useState<number>(0);
  const [routeData, setRouteData] = useState<{
    distanceKm: number;
    durationMinutes: number;
    geometry?: string | null;
    steps?: any[];
  } | null>(null);
  const [routeWaypoints, setRouteWaypoints] = useState<{
    shops?: ShopMapWaypoint[];
  } | null>(null);
  const [routeLoading, setRouteLoading] = useState<boolean>(false);
  const [routeError, setRouteError] = useState<string | null>(null);

  // Expandable upper sheet animation state (mirrors Rider App map UX)
  const [isSheetExpanded, setIsSheetExpanded] = useState<boolean>(false);
  const sheetTopAnim = useRef(new Animated.Value(COLLAPSED_TOP)).current;
  const currentSheetTopRef = useRef<number>(COLLAPSED_TOP);
  const dragStartTopRef = useRef<number>(COLLAPSED_TOP);
  const scrollViewRef = useRef<ScrollView | null>(null);

  const mountedRef = useRef(true);
  const lastRiderUpdateTimestamp = useRef<number>(0);
  const previousConnectionState = useRef<TrackingConnectionState>('connecting');
  const lastRouteFetchTime = useRef<number>(0);
  const inFlightRouteFetchRef = useRef<boolean>(false);

  const normStatus = String(order?.status || '').toLowerCase().trim();
  const isOutForDelivery = normStatus === 'out_for_delivery';
  const isDelivered = normStatus === 'delivered';
  const isCancelled = normStatus === 'cancelled';
  const isTerminal = isDelivered || isCancelled;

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
    animateSheetTo(expandedTop, true);
  }, [animateSheetTo, expandedTop]);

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
          Math.max(expandedTop, dragStartTopRef.current + gesture.dy)
        );
        currentSheetTopRef.current = nextTop;
        sheetTopAnim.setValue(nextTop);
      },
      onPanResponderRelease: (_, gesture) => {
        const midpoint = (expandedTop + COLLAPSED_TOP) / 2;
        if (gesture.vy < -0.35 || (gesture.vy <= 0.35 && currentSheetTopRef.current < midpoint)) {
          expandSheet();
        } else {
          collapseSheet();
        }
      },
    })
  ).current;

  // Monitor GPS freshness every 5 seconds during active out_for_delivery
  useEffect(() => {
    if (!isOutForDelivery || !riderLocation?.updatedAt) {
      setStaleSeconds(0);
      return;
    }

    const interval = setInterval(() => {
      const updatedMs = new Date(riderLocation.updatedAt!).getTime();
      const diffSecs = Math.max(0, Math.round((Date.now() - updatedMs) / 1000));
      setStaleSeconds(diffSecs);
    }, 5000);

    return () => clearInterval(interval);
  }, [isOutForDelivery, riderLocation?.updatedAt]);

  const isStale = isOutForDelivery && staleSeconds >= 45;

  // Fetch authoritative road route from backend (deduplicated)
  const fetchRoute = useCallback(
    async (coords?: { lat?: number; lng?: number }, force = false) => {
      if (!orderId || !token) return;
      if (coords && (!Number.isFinite(coords.lat) || !Number.isFinite(coords.lng))) {
        return;
      }
      const now = Date.now();
      if (inFlightRouteFetchRef.current) return;
      if (!force && lastRouteFetchTime.current > 0 && now - lastRouteFetchTime.current < 15000) {
        return;
      }
      inFlightRouteFetchRef.current = true;
      lastRouteFetchTime.current = now;
      setRouteLoading(true);
      setRouteError(null);
      try {
        const res = await orderService.fetchOrderRoute(orderId, token, coords);
        if (mountedRef.current) {
          if (res?.waypoints) {
            setRouteWaypoints(res.waypoints);
          }
          if (res?.route && typeof res.route.distanceKm === 'number' && res.route.distanceKm > 0) {
            setRouteData(res.route);
          } else {
            setRouteData(null);
            setRouteError('No route available');
          }
        }
      } catch (err: any) {
        if (mountedRef.current) {
          setRouteData(null);
          setRouteError(err?.message || 'Route calculation unavailable');
        }
      } finally {
        inFlightRouteFetchRef.current = false;
        if (mountedRef.current) {
          setRouteLoading(false);
        }
      }
    },
    [orderId, token]
  );

  // Fetch ground truth order details from REST API
  const loadOrderDetails = useCallback(
    async (isPullToRefresh = false) => {
      if (!orderId || !token) {
        setError('Missing order ID or authorization token.');
        setLoading(false);
        return;
      }

      if (isPullToRefresh) {
        setRefreshing(true);
      }
      setError(null);

      try {
        const data = await orderService.fetchOrderDetails(orderId, token);
        if (mountedRef.current) {
          setOrder(data);
          const validLoc = isValidRiderCoord(data.riderLocation) ? data.riderLocation : null;
          if (validLoc) {
            setRiderLocation(validLoc);
          }
          if (data.status === 'out_for_delivery') {
            fetchRoute(validLoc ? validLoc : undefined);
          }
        }
      } catch (err: any) {
        if (mountedRef.current) {
          setError(err?.message || 'Unable to load order tracking details.');
        }
      } finally {
        if (mountedRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [orderId, token, fetchRoute]
  );

  // Handle Socket.IO connection and event subscriptions
  useEffect(() => {
    mountedRef.current = true;

    loadOrderDetails();
    if (initialOrderData && initialOrderData.status === 'out_for_delivery') {
      fetchRoute(
        initialOrderData.status === 'out_for_delivery' && initialOrderData.riderLocation
          ? initialOrderData.riderLocation
          : undefined
      );
    }

    if (!orderId || !token) return;

    trackingSocketService.subscribeToOrder(orderId, token, {
      onConnectionChange: (state: TrackingConnectionState) => {
        if (!mountedRef.current) return;
        const prevState = previousConnectionState.current;
        previousConnectionState.current = state;
        setConnectionState(state);
        if (state === 'live' && (prevState === 'reconnecting' || prevState === 'disconnected')) {
          loadOrderDetails(false);
        }
      },
      onStatusChange: (_event: string, payload: any) => {
        if (!mountedRef.current) return;

        const newStatus: OrderStatus = payload?.status;
        setOrder((prev) => {
          if (!prev) return prev;
          const updatedHistory = prev.statusHistory ? [...prev.statusHistory] : [];
          if (newStatus && !updatedHistory.some((h) => h.status === newStatus)) {
            updatedHistory.push({
              status: newStatus,
              at: payload?.updatedAt || new Date().toISOString(),
              actor: 'system',
            });
          }

          return {
            ...prev,
            status: newStatus || prev.status,
            statusHistory: updatedHistory,
            rider: payload?.rider !== undefined ? payload.rider : prev.rider,
            estimatedDeliveryMinutes:
              payload?.estimatedDeliveryMinutes !== undefined
                ? payload.estimatedDeliveryMinutes
                : prev.estimatedDeliveryMinutes,
            estimatedDeliveryAt:
              payload?.estimatedDeliveryAt !== undefined
                ? payload.estimatedDeliveryAt
                : prev.estimatedDeliveryAt,
            cancellationReason: payload?.cancellationReason || prev.cancellationReason,
          };
        });

        if (newStatus === 'out_for_delivery') {
          fetchRoute();
        }

        if (newStatus === 'delivered' || newStatus === 'cancelled') {
          trackingSocketService.unsubscribeFromOrder(orderId);
        }
      },
      onRiderLocation: (payload: RiderLocationUpdate) => {
        if (!mountedRef.current) return;
        if (isValidRiderCoord(payload?.location)) {
          const updateMs = payload.updatedAt ? new Date(payload.updatedAt).getTime() : Date.now();
          if (updateMs && updateMs <= lastRiderUpdateTimestamp.current) {
            return;
          }
          lastRiderUpdateTimestamp.current = updateMs;
          setRiderLocation({
            lat: payload.location.lat,
            lng: payload.location.lng,
            heading: payload.location.heading,
            speed: payload.location.speed,
            updatedAt: payload.updatedAt || new Date().toISOString(),
          });

          const now = Date.now();
          if (lastRouteFetchTime.current === 0 || now - lastRouteFetchTime.current >= 90000) {
            fetchRoute({ lat: payload.location.lat, lng: payload.location.lng }, true);
          }
        }
      },
    });

    return () => {
      mountedRef.current = false;
      trackingSocketService.unsubscribeFromOrder(orderId);
    };
  }, [orderId, token, loadOrderDetails, fetchRoute]);

  const shortId = order?.id ? `#${order.id.slice(-6).toUpperCase()}` : '';

  if (loading) {
    return (
      <View style={styles.centerContainer}>
        <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />
        <ActivityIndicator size="large" color="#171717" />
        <Text style={styles.loadingText}>Connecting to live tracking...</Text>
      </View>
    );
  }

  if (error && !order) {
    return (
      <View style={styles.centerContainer}>
        <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />
        <Ionicons name="alert-circle-outline" size={48} color="#DC2626" />
        <Text style={styles.errorTitle}>Unable to track order</Text>
        <Text style={styles.errorDescription}>{error}</Text>
        <TouchableOpacity
          style={styles.retryButton}
          onPress={() => loadOrderDetails(false)}
          activeOpacity={0.8}
        >
          <Text style={styles.retryButtonText}>Retry</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (!order) return null;

  // Extract shop coordinates
  const shopLoc = order.shop?.location as any;
  const shopLat =
    Array.isArray(shopLoc?.coordinates) && shopLoc.coordinates.length >= 2
      ? Number(shopLoc.coordinates[1])
      : Number(shopLoc?.lat);
  const shopLng =
    Array.isArray(shopLoc?.coordinates) && shopLoc.coordinates.length >= 2
      ? Number(shopLoc.coordinates[0])
      : Number(shopLoc?.lng);
  const hasValidShopCoords = isValidCoordPair(shopLat, shopLng);

  const additionalShops: ShopMapWaypoint[] =
    routeWaypoints?.shops && routeWaypoints.shops.length > 0
      ? routeWaypoints.shops
      : (order.shops || []).reduce<ShopMapWaypoint[]>((acc, s) => {
          const coords = s.location?.coordinates;
          const lat = Array.isArray(coords) && coords.length >= 2 ? coords[1] : s.location?.lat;
          const lng = Array.isArray(coords) && coords.length >= 2 ? coords[0] : s.location?.lng;
          if (isValidCoordPair(lat, lng)) {
            acc.push({ id: s.id, name: s.name, lat: Number(lat), lng: Number(lng) });
          }
          return acc;
        }, []);

  const hasValidDestCoords = isValidCoordPair(order.deliveryLocation?.lat, order.deliveryLocation?.lng);
  const hasValidRiderCoords = isValidRiderCoord(riderLocation);
  const canShowMap = isOutForDelivery && (hasValidDestCoords || hasValidShopCoords || hasValidRiderCoords);

  return (
    <View style={styles.root}>
      <StatusBar barStyle="dark-content" translucent backgroundColor="transparent" />

      {/* BOTTOM LAYER: Live Google Map (shown when out_for_delivery) or Pre-Pickup Status Area */}
      <View style={[styles.mapLayer, { height: MAP_HEIGHT }]}>
        {canShowMap ? (
          <GoogleInAppMap
            riderLocation={hasValidRiderCoords ? riderLocation : null}
            deliveryLocation={hasValidDestCoords ? order.deliveryLocation : undefined}
            shopLocation={hasValidShopCoords ? { lat: shopLat, lng: shopLng } : undefined}
            additionalShops={additionalShops}
            customerAddress={order.address}
            shopName={order.shop?.name || 'Local Store'}
            riderName={order.rider?.name}
            orderStatus={order.status}
            routeGeometry={routeData?.geometry ?? null}
            distanceKm={routeData?.distanceKm ?? null}
            durationMinutes={routeData?.durationMinutes ?? null}
            isStale={isStale}
            staleSeconds={staleSeconds}
            routeLoading={routeLoading}
            routeError={routeError}
            height={MAP_HEIGHT}
            borderless
            topControlsLeftOffset={62}
            recenterBottomOffset={38}
          />
        ) : (
          <View style={[styles.preAssignmentArea, { paddingTop: safeTop + 20 }]}>
            <View style={styles.preAssignmentIconWrap}>
              <Ionicons name="navigate-circle-outline" size={38} color="#059669" />
            </View>
            <Text style={styles.preAssignmentTitle}>Live Map Tracking</Text>
            <Text style={styles.preAssignmentSubtitle}>
              Live map tracking will appear once your delivery partner picks up all items and is out for delivery.
            </Text>
            <View style={styles.preAssignmentStatusPill}>
              <View style={styles.preAssignmentDot} />
              <Text style={styles.preAssignmentStatusText}>
                {normStatus === 'ready_for_pickup'
                  ? 'Packed & awaiting delivery partner'
                  : normStatus === 'preparing'
                  ? 'Preparing items at store'
                  : normStatus === 'confirmed'
                  ? 'Order confirmed • Preparing at store'
                  : isDelivered
                  ? 'Order delivered successfully'
                  : isCancelled
                  ? 'Order delivery cancelled'
                  : 'Order placed • Awaiting store acceptance'}
              </Text>
            </View>
          </View>
        )}

        {/* Floating "<" Back Button on Top-Left */}
        <TouchableOpacity
          style={[styles.floatingBackBtn, { top: safeTop }]}
          onPress={onBack}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <Ionicons name="chevron-back" size={22} color="#171717" />
        </TouchableOpacity>
      </View>

      {/* UPPER LAYER: Expandable Bottom Sheet covering the map when scrolled/dragged */}
      <Animated.View style={[styles.upperSheetLayer, { top: sheetTopAnim }]}>
        <View {...sheetPanResponder.panHandlers} style={styles.sheetTopRegion}>
          <TouchableOpacity
            onPress={toggleSheet}
            activeOpacity={0.8}
            style={styles.dragHandleTouchArea}
            accessibilityLabel={isSheetExpanded ? 'Collapse tracking sheet' : 'Expand tracking sheet'}
          >
            <View style={styles.dragHandlePill} />
          </TouchableOpacity>

          <View style={styles.sheetOrderHeader}>
            <View style={styles.orderTitleRow}>
              <Text style={styles.headerTitle}>Live Tracking</Text>
              {!!shortId && <Text style={styles.headerSubtitle}>{shortId}</Text>}
            </View>

            <View style={styles.sheetHeaderRight}>
              <TrackingConnectionIndicator
                state={isTerminal ? 'disconnected' : connectionState}
              />
              <TouchableOpacity onPress={toggleSheet} style={styles.sheetExpandBtn} activeOpacity={0.7}>
                <Ionicons
                  name={isSheetExpanded ? 'chevron-down' : 'chevron-up'}
                  size={18}
                  color="#171717"
                />
              </TouchableOpacity>
            </View>
          </View>
        </View>

        <ScrollView
          ref={scrollViewRef}
          style={styles.contentScroll}
          contentContainerStyle={[
            styles.scrollContainer,
            { paddingBottom: Math.max(insets.bottom, 20) + 16 },
          ]}
          showsVerticalScrollIndicator={false}
          scrollEventThrottle={16}
          onScroll={(e) => {
            const y = e.nativeEvent.contentOffset.y;
            if (!isSheetExpanded && y > 12) {
              expandSheet();
            }
          }}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => loadOrderDetails(true)}
              tintColor="#171717"
            />
          }
        >
          {/* Status guidance message */}
          <TrackingStatusMessage
            status={order.status}
            estimatedDeliveryMinutes={order.estimatedDeliveryMinutes}
            estimatedDeliveryAt={order.estimatedDeliveryAt}
          />

          {/* Delivery Journey Box */}
          <OrderProgressTimeline
            currentStatus={order.status}
            statusHistory={order.statusHistory}
            cancellationReason={order.cancellationReason}
          />

          {/* Delivery Partner Card (kept in bottom section) */}
          <RiderInformationCard
            rider={order.rider}
            isOutForDelivery={isOutForDelivery}
          />

          {/* Compact Order Quick Summary Card */}
          <View style={styles.summaryCard}>
            <View style={styles.summaryRow}>
              <View style={{ flex: 1, marginRight: 8 }}>
                <Text style={styles.summaryStoreLabel}>FULFILLING STORE</Text>
                <Text style={styles.summaryStoreName}>
                  {order.shops && order.shops.length > 0
                    ? order.shops.map((s: any) => s.name || s).filter(Boolean).join(', ')
                    : (order.shop?.name || 'JesFi Store')}
                </Text>
              </View>
              <Text style={styles.summaryTotal}>₹{Math.round(order.totalAmount || 0)}</Text>
            </View>

            <View style={styles.divider} />

            <View style={styles.summaryFooterRow}>
              <Text style={styles.itemsCountText}>
                {order.items?.length || 0} {order.items?.length === 1 ? 'item' : 'items'} • {order.payment?.method || 'COD'}
              </Text>

              {onViewOrderDetails && (
                <TouchableOpacity
                  style={styles.viewDetailsBtn}
                  onPress={() => onViewOrderDetails(order.id)}
                  activeOpacity={0.7}
                >
                  <Text style={styles.viewDetailsBtnText}>View Order Details</Text>
                  <Ionicons name="chevron-forward" size={14} color="#171717" />
                </TouchableOpacity>
              )}
            </View>
          </View>

          {isTerminal && onContinueShopping && (
            <TouchableOpacity
              style={styles.continueShoppingBtn}
              onPress={onContinueShopping}
              activeOpacity={0.8}
            >
              <Text style={styles.continueShoppingBtnText}>Continue Shopping</Text>
            </TouchableOpacity>
          )}
        </ScrollView>
      </Animated.View>
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  mapLayer: {
    width: '100%',
    position: 'relative',
    backgroundColor: '#F3F4F6',
    zIndex: 1,
  },
  floatingBackBtn: {
    position: 'absolute',
    left: 12,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.96)',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
    shadowColor: '#000',
    shadowOpacity: 0.14,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
  },
  preAssignmentArea: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
    paddingBottom: 32,
    backgroundColor: '#F9FAFB',
  },
  preAssignmentIconWrap: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: '#ECFDF5',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  preAssignmentTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#171717',
    marginBottom: 6,
  },
  preAssignmentSubtitle: {
    fontSize: 13,
    color: '#6B7280',
    textAlign: 'center',
    lineHeight: 19,
    marginBottom: 14,
  },
  preAssignmentStatusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  preAssignmentDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#059669',
  },
  preAssignmentStatusText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#171717',
  },
  upperSheetLayer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 10,
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    borderTopWidth: 1,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: '#E5E7EB',
    elevation: 10,
    shadowColor: '#000',
    shadowOpacity: 0.14,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: -4 },
    overflow: 'hidden',
  },
  sheetTopRegion: {
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 16,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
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
  },
  orderTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#111827',
  },
  headerSubtitle: {
    fontSize: 12,
    color: '#6B7280',
    fontWeight: '700',
  },
  sheetHeaderRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sheetExpandBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: '#F9FAFB',
    alignItems: 'center',
    justifyContent: 'center',
  },
  contentScroll: {
    flex: 1,
    backgroundColor: '#F9FAFB',
  },
  scrollContainer: {
    paddingHorizontal: 14,
    paddingTop: 12,
  },
  centerContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    backgroundColor: '#FFFFFF',
  },
  loadingText: {
    marginTop: 10,
    fontSize: 12,
    color: '#6B7280',
  },
  errorTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#111827',
    marginTop: 10,
  },
  errorDescription: {
    fontSize: 12,
    color: '#6B7280',
    textAlign: 'center',
    marginTop: 4,
    lineHeight: 18,
  },
  retryButton: {
    backgroundColor: '#FFE500',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 10,
    marginTop: 14,
  },
  retryButtonText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#171717',
  },
  summaryCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    marginBottom: 10,
    width: '100%',
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  summaryStoreLabel: {
    fontSize: 9,
    fontWeight: '800',
    color: '#6B7280',
    letterSpacing: 0.6,
  },
  summaryStoreName: {
    fontSize: 13,
    fontWeight: '700',
    color: '#111827',
    marginTop: 1,
  },
  summaryTotal: {
    fontSize: 15,
    fontWeight: '800',
    color: '#111827',
  },
  divider: {
    height: 1,
    backgroundColor: '#F3F4F6',
    marginVertical: 10,
  },
  summaryFooterRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  itemsCountText: {
    fontSize: 11,
    color: '#6B7280',
    fontWeight: '500',
  },
  viewDetailsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  viewDetailsBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#171717',
    marginRight: 2,
  },
  continueShoppingBtn: {
    backgroundColor: '#FFE500',
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  continueShoppingBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#171717',
  },
});
