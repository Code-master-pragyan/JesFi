import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  SafeAreaView,
  StatusBar,
  Platform,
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
import { TrackingMap } from './components/TrackingMap';
import { RiderInformationCard } from './components/RiderInformationCard';
import { TrackingStatusMessage } from './components/TrackingStatusMessage';

export interface OrderTrackingScreenProps {
  orderId: string;
  token: string;
  initialOrderData?: CustomerOrderData;
  onBack: () => void;
  onViewOrderDetails?: (orderId: string) => void;
  onContinueShopping?: () => void;
}

const isValidRiderCoord = (
  loc: any
): loc is { lat: number; lng: number; heading?: number | null; speed?: number | null; updatedAt?: string } =>
  Boolean(
    loc &&
      typeof loc.lat === 'number' &&
      Number.isFinite(loc.lat) &&
      typeof loc.lng === 'number' &&
      Number.isFinite(loc.lng) &&
      !(loc.lat === 0 && loc.lng === 0)
  );

export const OrderTrackingScreen: React.FC<OrderTrackingScreenProps> = ({
  orderId,
  token,
  initialOrderData,
  onBack,
  onViewOrderDetails,
  onContinueShopping,
}) => {
  const insets = useSafeAreaInsets();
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
    shops?: Array<{ id: string; name: string; address?: string; lat: number; lng: number }>;
  } | null>(null);
  const [routeLoading, setRouteLoading] = useState<boolean>(false);
  const [routeError, setRouteError] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const lastRiderUpdateTimestamp = useRef<number>(0);
  const previousConnectionState = useRef<TrackingConnectionState>('connecting');
  const lastRouteFetchTime = useRef<number>(0);

  const normStatus = String(order?.status || '').toLowerCase().trim();
  const isOutForDelivery = normStatus === 'out_for_delivery';
  const isDelivered = normStatus === 'delivered';
  const isCancelled = normStatus === 'cancelled';
  const isTerminal = isDelivered || isCancelled;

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

  // Fetch Mappls authoritative shortest road route from backend
  const fetchRoute = useCallback(
    async (coords?: { lat?: number; lng?: number }) => {
      if (!orderId || !token) return;
      if (coords && (!Number.isFinite(coords.lat) || !Number.isFinite(coords.lng))) {
        return;
      }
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
          // Fetch road route for active orders (store->home pre-pickup, rider->home during delivery)
          if (data.status && data.status !== 'cancelled') {
            fetchRoute(
              data.status === 'out_for_delivery' && validLoc
                ? validLoc
                : undefined
            );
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

    // Load initial REST ground truth
    loadOrderDetails();
    if (initialOrderData && initialOrderData.status !== 'cancelled') {
      fetchRoute(
        initialOrderData.status === 'out_for_delivery' && initialOrderData.riderLocation
          ? initialOrderData.riderLocation
          : undefined
      );
    }

    if (!orderId || !token) return;

    // Subscribe to live events via trackingSocketService
    trackingSocketService.subscribeToOrder(orderId, token, {
      onConnectionChange: (state: TrackingConnectionState) => {
        if (!mountedRef.current) return;
        const prevState = previousConnectionState.current;
        previousConnectionState.current = state;
        setConnectionState(state);
        // If recovering from reconnecting/disconnected to live, refresh order details ground truth
        if (state === 'live' && (prevState === 'reconnecting' || prevState === 'disconnected')) {
          loadOrderDetails(false);
        }
      },
      onStatusChange: (event: string, payload: any) => {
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

        // When order transitions to out_for_delivery, fetch initial road route
        if (newStatus === 'out_for_delivery') {
          fetchRoute();
        }

        // If order transitioned to terminal state (delivered or cancelled), unsubscribe
        if (newStatus === 'delivered' || newStatus === 'cancelled') {
          trackingSocketService.unsubscribeFromOrder(orderId);
        }
      },
      onRiderLocation: (payload: RiderLocationUpdate) => {
        if (!mountedRef.current) return;
        if (isValidRiderCoord(payload?.location)) {
          const updateMs = payload.updatedAt ? new Date(payload.updatedAt).getTime() : Date.now();
          if (updateMs && updateMs <= lastRiderUpdateTimestamp.current) {
            // Discard out-of-order or duplicate location update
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

          // Fetch updated route immediately on first live rider GPS update, then throttle every 10 seconds
          const now = Date.now();
          if (lastRouteFetchTime.current === 0 || now - lastRouteFetchTime.current >= 10000) {
            lastRouteFetchTime.current = now;
            fetchRoute({ lat: payload.location.lat, lng: payload.location.lng });
          }
        }
      },
    });

    return () => {
      mountedRef.current = false;
      trackingSocketService.unsubscribeFromOrder(orderId);
    };
  }, [orderId, token, loadOrderDetails, fetchRoute]);

  // Short order display ID: #AB12CD
  const shortId = order?.id ? `#${order.id.slice(-6).toUpperCase()}` : '';

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />

      {/* Screen Header */}
      <View
        style={[
          styles.header,
          {
            paddingTop:
              Platform.OS === 'android'
                ? Math.max(insets.top, (StatusBar.currentHeight || 28)) + 10
                : Math.max(insets.top, 8),
          },
        ]}
      >
        <TouchableOpacity
          style={styles.backButton}
          onPress={onBack}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <Ionicons name="arrow-back" size={20} color="#171717" />
        </TouchableOpacity>

        <View style={styles.headerCenter}>
          <Text style={styles.headerTitle}>Live Tracking</Text>
          {!!shortId && <Text style={styles.headerSubtitle}>{shortId}</Text>}
        </View>

        <View style={styles.headerRight}>
          <TrackingConnectionIndicator
            state={isTerminal ? 'disconnected' : connectionState}
          />
        </View>
      </View>

      {/* Body Content */}
      {loading ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color="#171717" />
          <Text style={styles.loadingText}>Connecting to live tracking...</Text>
        </View>
      ) : error && !order ? (
        <View style={styles.centerContainer}>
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
      ) : order ? (
        <ScrollView
          style={styles.contentScroll}
          contentContainerStyle={styles.scrollContainer}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => loadOrderDetails(true)}
              tintColor="#171717"
            />
          }
        >
          {/* Status guidance message banner */}
          <TrackingStatusMessage
            status={order.status}
            estimatedDeliveryMinutes={order.estimatedDeliveryMinutes}
            estimatedDeliveryAt={order.estimatedDeliveryAt}
          />

          {/* Live Route & Destination Map Canvas */}
          <TrackingMap
            orderStatus={order.status}
            shopName={order.shop?.name || 'Local Store'}
            shopAddress={order.shop?.address}
            shopLocation={order.shop?.location}
            additionalShops={
              routeWaypoints?.shops && routeWaypoints.shops.length > 0
                ? routeWaypoints.shops
                : (order.shops || [])
                    .map((s) => {
                      const coords = s.location?.coordinates;
                      const lat = Array.isArray(coords) && coords.length >= 2 ? coords[1] : s.location?.lat;
                      const lng = Array.isArray(coords) && coords.length >= 2 ? coords[0] : s.location?.lng;
                      if (typeof lat !== 'number' || typeof lng !== 'number') return null;
                      return { id: s.id, name: s.name, lat, lng };
                    })
                    .filter((s): s is { id: string; name: string; lat: number; lng: number } => Boolean(s))
            }
            deliveryAddress={order.address}
            deliveryLocation={order.deliveryLocation}
            riderLocation={riderLocation}
            riderName={order.rider?.name}
            isStale={isStale}
            staleSeconds={staleSeconds}
            distanceKm={routeData?.distanceKm ?? null}
            durationMinutes={routeData?.durationMinutes ?? null}
            routeGeometry={routeData?.geometry ?? null}
            routeLoading={routeLoading}
            routeError={routeError}
          />

          {/* Rider Partner Details Card */}
          <RiderInformationCard
            rider={order.rider}
            isOutForDelivery={isOutForDelivery}
          />

          {/* Canonical Order Progress Timeline */}
          <OrderProgressTimeline
            currentStatus={order.status}
            statusHistory={order.statusHistory}
            cancellationReason={order.cancellationReason}
          />

          {/* Order Details Quick Summary Card */}
          <View style={styles.summaryCard}>
            <View style={styles.summaryRow}>
              <View>
                <Text style={styles.summaryStoreLabel}>
                  {order.shops && order.shops.length > 1 ? `${order.shops.length} STORES COMBINED` : 'ORDER FROM'}
                </Text>
                <Text style={styles.summaryStoreName}>
                  {order.shops && order.shops.length > 1
                    ? order.shops.map((s: any) => s.name || s).join(', ')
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

          {/* Terminal state primary action buttons */}
          {isTerminal && (
            <View style={styles.terminalActions}>
              {onContinueShopping && (
                <TouchableOpacity
                  style={styles.continueShoppingBtn}
                  onPress={onContinueShopping}
                  activeOpacity={0.8}
                >
                  <Text style={styles.continueShoppingBtnText}>Continue Shopping</Text>
                </TouchableOpacity>
              )}
            </View>
          )}

          <View style={styles.bottomSpacer} />
        </ScrollView>
      ) : null}
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
    backgroundColor: '#FFFFFF',
  },
  backButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#F9FAFB',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  headerCenter: {
    flex: 1,
  },
  headerTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#111827',
  },
  headerSubtitle: {
    fontSize: 11,
    color: '#6B7280',
    fontWeight: '600',
    marginTop: 1,
  },
  headerRight: {
    alignItems: 'flex-end',
  },
  contentScroll: {
    flex: 1,
    backgroundColor: '#F9FAFB',
  },
  scrollContainer: {
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 24,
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
  terminalActions: {
    marginTop: 8,
  },
  continueShoppingBtn: {
    backgroundColor: '#FFE500',
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  continueShoppingBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#171717',
  },
  bottomSpacer: {
    height: 24,
  },
});
