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
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, spacing, typography, radii } from '../../design-system/tokens';
import { Card } from '../../design-system/Card';
import { Badge } from '../../design-system/Badge';
import { Button } from '../../design-system/Button';
import { Header } from '../../design-system/Header';
import { DeliveryOrder, RouteStep } from '../../types';
import riderOrderService from '../../services/riderOrderService';
import riderLocationService, { TrackingStatusInfo } from '../../services/riderLocationService';
import { RiderMapplsMap, RiderShopWaypoint } from '../../components/MapplsInAppMap';
import { useAuth } from '../../context/AuthContext';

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

  // GPS Tracking status state
  const [trackingInfo, setTrackingInfo] = useState<TrackingStatusInfo>(
    riderLocationService.getStatus()
  );

  // Shortest road route state (Mappls Optimal & Verified Legal Path)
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

  // Subscribe to real-time location service status
  useEffect(() => {
    const unsubscribe = riderLocationService.subscribeStatus((info) => {
      setTrackingInfo(info);
    });
    return unsubscribe;
  }, []);

  // Synchronize location tracking lifecycle with order status
  useEffect(() => {
    if (order && order.status === 'out_for_delivery' && token) {
      riderLocationService.startTracking(order.id, token).catch((err) => {
        console.warn('[DeliveryDetails] Failed to initiate GPS tracking:', err);
      });
    } else if (order && order.status === 'delivered') {
      riderLocationService.stopTracking().catch(() => {});
    }
  }, [order?.id, order?.status, token]);

  // Fetch Mappls shortest legal road route from backend using rider's live GPS when available
  const fetchRoute = useCallback(
    async (explicitCoords?: { lat?: number; lng?: number } | null) => {
      if (!orderId || !order?.deliveryLocation?.lat || !order?.deliveryLocation?.lng) return;
      const activeCoords = explicitCoords || trackingInfo.currentLocation || order?.riderLocation || null;
      setLoadingRoute(true);
      try {
        const data = await riderOrderService.fetchShortestRoute(orderId, activeCoords);
        if (data?.waypoints?.shops) {
          setRouteWaypoints({ shops: data.waypoints.shops });
        }
        if (data?.route && typeof data.route.distanceKm === 'number' && data.route.distanceKm > 0) {
          setShortestRoute(data.route);
        } else {
          setShortestRoute(null);
        }
      } catch (e) {
        console.warn('[DeliveryDetailsScreen] Shortest route fetch failed:', e);
        setShortestRoute(null);
      } finally {
        setLoadingRoute(false);
      }
    },
    [orderId, order?.deliveryLocation?.lat, order?.deliveryLocation?.lng, trackingInfo.currentLocation, order?.riderLocation]
  );

  // Initial route load when order details arrive
  useEffect(() => {
    if (order?.deliveryLocation?.lat && order?.deliveryLocation?.lng) {
      fetchRoute();
    }
  }, [order?.id, order?.deliveryLocation?.lat, order?.deliveryLocation?.lng]);

  // Dynamic optimal re-routing as rider moves during active delivery (throttled every 15s)
  useEffect(() => {
    if (!order || order.status !== 'out_for_delivery' || !trackingInfo.currentLocation) return;
    const now = Date.now();
    if (lastRouteRecalcRef.current === 0 || now - lastRouteRecalcRef.current >= 15000) {
      lastRouteRecalcRef.current = now;
      fetchRoute(trackingInfo.currentLocation);
    }
  }, [
    order?.status,
    trackingInfo.currentLocation?.lat,
    trackingInfo.currentLocation?.lng,
    fetchRoute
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
    Linking.canOpenURL(url)
      .then((supported) => {
        if (!supported) {
          Alert.alert('Dialer Unavailable', `Your device cannot launch dialer for: ${cleanPhone}`);
        } else {
          return Linking.openURL(url);
        }
      })
      .catch((err) => {
        Alert.alert('Dialer Error', err.message || 'Unable to open phone dialer.');
      });
  };

  // 1. Confirm Pickup Handler
  const executePickup = async () => {
    if (!order) return;
    setActionLoading(true);
    setActionSuccess(null);

    try {
      // Acquire initial GPS coordinate to seed customer tracking immediately on pickup
      const initialCoords = trackingInfo.currentLocation || (await riderLocationService.getCurrentLocation().catch(() => null));
      const updated = await riderOrderService.confirmPickup(order.id, initialCoords);
      setOrder(updated);
      onOrderUpdated?.(updated);
      setActiveModal(null);
      setActionSuccess('Order picked up from store! Live GPS tracking & optimal route active.');

      // Recalculate optimal road route from current rider position
      lastRouteRecalcRef.current = Date.now();
      fetchRoute(initialCoords);

      // Start continuous location tracking immediately upon pickup confirmation
      if (token) {
        riderLocationService.startTracking(updated.id, token).catch((err) => {
          console.warn('[executePickup] Failed to start GPS tracking:', err);
        });
      }
    } catch (err: any) {
      setActiveModal(null);
      Alert.alert('Pickup Failed', err.message || 'Unable to confirm pickup from store.');
      fetchDetails(); // Resync state with server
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
      fetchDetails(); // Resync state with server
    } finally {
      setActionLoading(false);
    }
  };

  // 3. Mark Delivered Handler
  const executeMarkDelivered = async () => {
    if (!order) return;

    // Financial prerequisite enforcement
    if (order.payment?.status !== 'collected') {
      setActiveModal(null);
      Alert.alert(
        'Payment Required',
        'Cannot mark order as delivered before collecting Cash on Delivery payment.'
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

      // Stop location tracking once delivered
      await riderLocationService.stopTracking();
    } catch (err: any) {
      setActiveModal(null);
      Alert.alert('Delivery Completion Failed', err.message || 'Unable to mark order as delivered.');
      fetchDetails(); // Resync state with server
    } finally {
      setActionLoading(false);
    }
  };

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <Header title="Delivery Details" onBack={onBack} />
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color={colors.primaryYellow} />
          <Text style={styles.loadingText}>Loading delivery specifications...</Text>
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
          <Text style={styles.errorTitle}>Access Denied or Error</Text>
          <Text style={styles.errorSubtitle}>
            {errorMessage || 'Unable to load delivery details.'}
          </Text>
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
  const isCodCollected = order.payment?.status === 'collected';

  // Distance calculation from current rider position to destination
  const distanceKm =
    order.deliveryLocation && trackingInfo.currentLocation
      ? riderLocationService.calculateDistanceKm(
          trackingInfo.currentLocation.lat,
          trackingInfo.currentLocation.lng,
          order.deliveryLocation.lat,
          order.deliveryLocation.lng
        )
      : null;

  return (
    <View style={styles.container}>
      <Header
        title={`Order #${order.id.slice(-6).toUpperCase()}`}
        subtitle={order.status.replace(/_/g, ' ').toUpperCase()}
        onBack={onBack}
      />

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {/* Delivery Lifecycle Stepper */}
        <View style={styles.stepperContainer}>
          {/* Step 1: Shop Pickup */}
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

          <View
            style={[
              styles.stepConnector,
              (isOut || isDelivered) && styles.stepConnectorActive,
            ]}
          />

          {/* Step 2: COD Payment */}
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
              Collect COD
            </Text>
          </View>

          <View
            style={[
              styles.stepConnector,
              isDelivered && styles.stepConnectorActive,
            ]}
          />

          {/* Step 3: Delivery */}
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
            <Text style={[styles.stepLabel, isDelivered && styles.stepLabelActive]}>
              Delivered
            </Text>
          </View>
        </View>

        {/* Action Success Alert Banner */}
        {actionSuccess && (
          <View style={styles.successAlert}>
            <Ionicons name="checkmark-circle" size={18} color="#059669" />
            <Text style={styles.successAlertText}>{actionSuccess}</Text>
          </View>
        )}

        {/* Delivered Celebration Card */}
        {isDelivered && (
          <Card variant="outlined" style={styles.celebrationCard}>
            <View style={styles.celebrationHeader}>
              <View style={styles.celebrationIconBox}>
                <Ionicons name="checkmark-circle" size={32} color="#059669" />
              </View>
              <View style={styles.celebrationTextGroup}>
                <Text style={styles.celebrationTitle}>Delivery Completed</Text>
                <Text style={styles.celebrationSubtitle}>
                  Package safely delivered to customer. Cash collection recorded. GPS tracking stopped.
                </Text>
              </View>
            </View>
          </Card>
        )}

        {/* Live GPS Tracking Status Banner (Active during out_for_delivery) */}
        {isOut && (
          <Card variant="outlined" style={styles.gpsBannerCard}>
            <View style={styles.gpsHeaderRow}>
              <View style={styles.gpsTitleGroup}>
                <View
                  style={[
                    styles.gpsPulseDot,
                    trackingInfo.state === 'active'
                      ? styles.gpsDotActive
                      : trackingInfo.state === 'interrupted' || trackingInfo.state === 'permission_required'
                      ? styles.gpsDotWarning
                      : styles.gpsDotPending,
                  ]}
                />
                <Text style={styles.gpsTitleText}>LIVE GPS BROADCAST</Text>
              </View>

              <Badge
                label={
                  trackingInfo.state === 'active'
                    ? 'STREAMING LIVE'
                    : trackingInfo.state === 'waiting_for_gps'
                    ? 'ACQUIRING FIX'
                    : trackingInfo.state === 'permission_required'
                    ? 'PERMISSION NEEDED'
                    : trackingInfo.state === 'gps_disabled'
                    ? 'GPS DISABLED'
                    : trackingInfo.state === 'interrupted'
                    ? 'INTERRUPTED'
                    : 'STOPPED'
                }
                variant={
                  trackingInfo.state === 'active'
                    ? 'delivered'
                    : trackingInfo.state === 'permission_required' || trackingInfo.state === 'gps_disabled'
                    ? 'cancelled'
                    : 'ready'
                }
              />
            </View>

            {/* GPS Diagnostic & Sync Details */}
            <View style={styles.gpsDetailsRow}>
              {trackingInfo.state === 'active' && (
                <>
                  <Text style={styles.gpsSyncText}>
                    Synced: {trackingInfo.lastSyncedAt ? trackingInfo.lastSyncedAt.toLocaleTimeString() : 'Just now'} via{' '}
                    <Text style={styles.boldText}>
                      {trackingInfo.syncTransport === 'socket' ? 'Socket.IO' : 'REST Fallback'}
                    </Text>
                  </Text>
                  {trackingInfo.currentLocation?.accuracy ? (
                    <Text style={styles.gpsAccuracyText}>
                      Accuracy: ±{Math.round(trackingInfo.currentLocation.accuracy)}m
                    </Text>
                  ) : null}
                </>
              )}

              {trackingInfo.state === 'waiting_for_gps' && (
                <Text style={styles.gpsWarningText}>Acquiring high-accuracy satellite fix...</Text>
              )}

              {trackingInfo.state === 'permission_required' && (
                <TouchableOpacity
                  style={styles.gpsFixButton}
                  onPress={() => riderLocationService.requestPermissions()}
                >
                  <Ionicons name="location-outline" size={14} color="#B91C1C" />
                  <Text style={styles.gpsFixButtonText}>Grant Location Access</Text>
                </TouchableOpacity>
              )}

              {trackingInfo.state === 'gps_disabled' && (
                <Text style={styles.gpsWarningText}>
                  Device GPS hardware is turned off. Please enable Location in Android settings.
                </Text>
              )}

              {trackingInfo.state === 'interrupted' && (
                <Text style={styles.gpsWarningText}>
                  Network connection interrupted. Latest coordinate queued for re-sync.
                </Text>
              )}
            </View>
          </Card>
        )}

        {/* Status Banner Card */}
        <Card variant="outlined" style={styles.statusCard}>
          <View style={styles.statusHeaderRow}>
            <View>
              <Text style={styles.statusCardLabel}>DELIVERY STATUS</Text>
              <Text style={styles.statusCardValue}>
                {isReady
                  ? 'Ready for Store Pickup'
                  : isOut
                  ? 'Out for Delivery'
                  : isDelivered
                  ? 'Successfully Delivered'
                  : order.status}
              </Text>
            </View>

            <Badge
              label={order.status.replace(/_/g, ' ')}
              variant={isReady ? 'ready' : isOut ? 'out_for_delivery' : isDelivered ? 'delivered' : 'neutral'}
            />
          </View>

          <View style={styles.timestampRow}>
            <Ionicons name="time-outline" size={14} color={colors.textSecondary} />
            <Text style={styles.timestampText}>
              Placed: {new Date(order.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </Text>
          </View>
        </Card>

        {/* 1. Store Pickup Card */}
        <Card variant="outlined" style={styles.sectionCard}>
          <View style={styles.sectionHeaderRow}>
            <View style={styles.sectionIconBadge}>
              <Ionicons name="storefront" size={18} color={colors.charcoal} />
            </View>
            <View style={styles.sectionTitleGroup}>
              <Text style={styles.cardHeaderTitle}>Store Pickup Location</Text>
              <Text style={styles.cardHeaderSub}>Origin Merchant</Text>
            </View>
          </View>

          <View style={styles.detailBlock}>
            <Text style={styles.primaryEntityName}>{order.shop?.name || 'Local Merchant'}</Text>
            <Text style={styles.entityAddress}>{order.shop?.address || 'Address unrecorded'}</Text>
          </View>

          {order.shop?.phone ? (
            <TouchableOpacity
              activeOpacity={0.7}
              onPress={() => handleCall(order.shop?.phone, order.shop?.name)}
              style={styles.callActionButton}
              accessibilityRole="button"
              accessibilityLabel={`Call store ${order.shop?.name}`}
            >
              <Ionicons name="call" size={16} color={colors.charcoal} />
              <Text style={styles.callActionText}>Call Store: {order.shop.phone}</Text>
            </TouchableOpacity>
          ) : null}
        </Card>

        {/* 2. Customer Dropoff Card */}
        <Card variant="outlined" style={styles.sectionCard}>
          <View style={styles.sectionHeaderRow}>
            <View style={[styles.sectionIconBadge, styles.customerIconBadge]}>
              <Ionicons name="location" size={18} color={colors.primaryRed} />
            </View>
            <View style={styles.sectionTitleGroup}>
              <Text style={styles.cardHeaderTitle}>Customer Delivery Point</Text>
              <Text style={styles.cardHeaderSub}>Destination Doorstep</Text>
            </View>
          </View>

          <View style={styles.detailBlock}>
            <Text style={styles.primaryEntityName}>{order.customerName || 'Valued Customer'}</Text>
            <Text style={styles.entityAddress}>{order.address || 'Address unrecorded'}</Text>

            {order.instructions ? (
              <View style={styles.instructionsBox}>
                <Ionicons name="information-circle-outline" size={16} color="#B45309" />
                <Text style={styles.instructionsText}>Note: {order.instructions}</Text>
              </View>
            ) : null}
          </View>

          {order.phone ? (
            <TouchableOpacity
              activeOpacity={0.7}
              onPress={() => handleCall(order.phone, order.customerName)}
              style={styles.callActionButton}
              accessibilityRole="button"
              accessibilityLabel={`Call customer ${order.customerName}`}
            >
              <Ionicons name="call" size={16} color={colors.charcoal} />
              <Text style={styles.callActionText}>Call Customer: {order.phone}</Text>
            </TouchableOpacity>
          ) : null}

          {/* Turn-by-Turn GPS Routing Button directly to Customer */}
          {order.deliveryLocation?.lat && order.deliveryLocation?.lng ? (
            <TouchableOpacity
              activeOpacity={0.7}
              onPress={() =>
                riderLocationService.openTurnByTurnNavigation(
                  order.deliveryLocation.lat,
                  order.deliveryLocation.lng,
                  order.address || order.customerName || 'Customer Doorstep'
                )
              }
              style={[styles.callActionButton, { backgroundColor: colors.primaryYellow, marginTop: 8 }]}
              accessibilityRole="button"
              accessibilityLabel="Open Turn-by-Turn GPS Navigation to Customer"
            >
              <Ionicons name="navigate" size={16} color={colors.charcoal} />
              <Text style={styles.callActionText}>
                Open GPS Navigation ({order.deliveryLocation.lat.toFixed(4)}°, {order.deliveryLocation.lng.toFixed(4)}°)
              </Text>
            </TouchableOpacity>
          ) : null}
        </Card>

        {/* Mappls In-App Map & Optimal Verified Legal Delivery Route */}
        {order.deliveryLocation?.lat && order.deliveryLocation?.lng && (() => {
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
                  const sLat = loc?.coordinates && loc.coordinates.length >= 2 ? Number(loc.coordinates[1]) : Number(loc?.lat);
                  const sLng = loc?.coordinates && loc.coordinates.length >= 2 ? Number(loc.coordinates[0]) : Number(loc?.lng);
                  if (Number.isFinite(sLat) && Number.isFinite(sLng)) {
                    acc.push({ id: s.id, name: s.name, lat: sLat, lng: sLng });
                  }
                  return acc;
                }, []);

          return (
            <RiderMapplsMap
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
            />
          );
        })()}

        {/* 3. Items Summary Card */}
        <Card variant="outlined" style={styles.sectionCard}>
          <View style={styles.sectionHeaderRow}>
            <View style={styles.sectionIconBadge}>
              <Ionicons name="basket-outline" size={18} color={colors.charcoal} />
            </View>
            <View style={styles.sectionTitleGroup}>
              <Text style={styles.cardHeaderTitle}>Package Contents</Text>
              <Text style={styles.cardHeaderSub}>{order.items?.length || 0} unique item(s)</Text>
            </View>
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
        </Card>

        {/* 4. Payment / COD Card */}
        <Card variant="outlined" style={styles.codCard}>
          <View style={styles.codHeaderRow}>
            <View>
              <Text style={styles.codCardHeading}>CASH ON DELIVERY (COD)</Text>
              <Text style={styles.codAmountBig}>₹{order.totalAmount}</Text>
            </View>

            <Badge
              label={isCodCollected ? 'Payment Collected' : 'Payment Pending'}
              variant={isCodCollected ? 'delivered' : 'cod'}
            />
          </View>

          <View style={styles.codBreakdown}>
            <View style={styles.breakdownRow}>
              <Text style={styles.breakdownLabel}>Subtotal</Text>
              <Text style={styles.breakdownValue}>₹{order.subtotal}</Text>
            </View>
            <View style={styles.breakdownRow}>
              <Text style={styles.breakdownLabel}>Delivery Fee</Text>
              <Text style={styles.breakdownValue}>₹{order.deliveryFee}</Text>
            </View>
            <View style={[styles.breakdownRow, styles.totalRow]}>
              <Text style={styles.totalLabel}>Total Payable by Customer</Text>
              <Text style={styles.totalValue}>₹{order.totalAmount}</Text>
            </View>
          </View>

          {/* Deposit Status Notice */}
          <View
            style={[
              styles.depositNoticeBox,
              isCodCollected ? styles.depositNoticeCollected : styles.depositNoticePending,
            ]}
          >
            <Ionicons
              name={isCodCollected ? 'wallet-outline' : 'alert-circle-outline'}
              size={16}
              color={isCodCollected ? '#1E40AF' : '#92400E'}
            />
            <Text
              style={[
                styles.depositNoticeText,
                isCodCollected ? styles.depositTextCollected : styles.depositTextPending,
              ]}
            >
              {isCodCollected
                ? `Deposit Status: HELD BY RIDER. Please deposit ₹${order.totalAmount} at ${order.shop?.name || 'the shop'} upon trip completion.`
                : 'Deposit Status: NOT COLLECTED. Collect exact cash at doorstep.'}
            </Text>
          </View>
        </Card>
      </ScrollView>

      {/* Pinned Bottom Delivery Action Bar */}
      <View style={styles.bottomActionBar}>
        {isReady && (
          <View style={styles.actionButtonWrapper}>
            <Button
              title="Confirm Store Pickup"
              variant="primary"
              size="lg"
              loading={actionLoading}
              disabled={actionLoading}
              onPress={() => setActiveModal('pickup')}
              icon={<Ionicons name="bag-check-outline" size={20} color={colors.charcoal} />}
              style={styles.fullWidthButton}
            />
            <Text style={styles.actionHelperText}>
              Verify package items before leaving the store
            </Text>
          </View>
        )}

        {isOut && !isCodCollected && (
          <View style={styles.actionButtonWrapper}>
            <Button
              title={`Collect Cash (₹${order.totalAmount})`}
              variant="primary"
              size="lg"
              loading={actionLoading}
              disabled={actionLoading}
              onPress={() => setActiveModal('collect_cod')}
              icon={<Ionicons name="cash-outline" size={20} color={colors.charcoal} />}
              style={styles.fullWidthButton}
            />
            <Text style={styles.actionHelperText}>
              Step 1: Collect exact cash from customer before delivery
            </Text>
          </View>
        )}

        {isOut && isCodCollected && (
          <View style={styles.actionButtonWrapper}>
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
            <Text style={styles.actionHelperText}>
              Step 2: Cash collected. Hand over package to customer
            </Text>
          </View>
        )}

        {isDelivered && (
          <View style={styles.actionButtonWrapper}>
            <Button
              title="Back to Task Board"
              variant="outline"
              size="lg"
              onPress={onBack}
              icon={<Ionicons name="arrow-back-outline" size={18} color={colors.charcoal} />}
              style={styles.fullWidthButton}
            />
          </View>
        )}
      </View>

      {/* Confirmation Modals */}
      <Modal
        visible={activeModal !== null}
        transparent={true}
        animationType="fade"
        onRequestClose={() => !actionLoading && setActiveModal(null)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            {/* Modal Type: Confirm Pickup */}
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
                  Confirming pickup moves this order to "Out for Delivery" and begins live GPS location tracking for the customer.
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
                    title="Yes, Picked Up"
                    variant="primary"
                    size="md"
                    loading={actionLoading}
                    disabled={actionLoading}
                    onPress={executePickup}
                    style={styles.modalHalfButton}
                  />
                </View>
              </>
            )}

            {/* Modal Type: Collect Cash */}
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
                <Text style={styles.modalSubnote}>
                  This amount will be recorded as "Held by Rider" until you deposit it at the store.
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

            {/* Modal Type: Mark Delivered */}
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
                <Text style={styles.modalSubnote}>
                  Payment has already been collected. Marking as delivered will stop GPS tracking and complete this delivery.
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
    lineHeight: 20,
  },
  retryButton: {
    marginTop: spacing.sm,
  },
  scrollContent: {
    padding: spacing.lg,
    paddingBottom: 120, // ensure space for sticky bottom action bar
  },

  // Stepper
  stepperContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F9FAFB',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    borderRadius: radii.md,
    marginBottom: spacing.md,
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  stepItem: {
    alignItems: 'center',
    gap: 4,
  },
  stepCircle: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepCirclePending: {
    backgroundColor: '#E5E7EB',
  },
  stepCircleActive: {
    backgroundColor: colors.primaryYellow,
    borderWidth: 2,
    borderColor: colors.charcoal,
  },
  stepCircleDone: {
    backgroundColor: '#10B981',
  },
  stepNumText: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.bold,
    color: colors.textSecondary,
  },
  stepNumTextActive: {
    color: colors.charcoal,
  },
  stepLabel: {
    fontSize: 11,
    fontWeight: typography.weights.medium,
    color: colors.textSecondary,
  },
  stepLabelActive: {
    color: colors.charcoal,
    fontWeight: typography.weights.bold,
  },
  stepConnector: {
    flex: 1,
    height: 2,
    backgroundColor: '#E5E7EB',
    marginHorizontal: spacing.xs,
    marginBottom: 16,
  },
  stepConnectorActive: {
    backgroundColor: '#10B981',
  },

  // Live GPS Banner Card
  gpsBannerCard: {
    backgroundColor: '#F0FDF4',
    borderColor: '#BBF7D0',
    padding: spacing.md,
    marginBottom: spacing.md,
    gap: spacing.xs,
  },
  gpsHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  gpsTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  gpsPulseDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  gpsDotActive: {
    backgroundColor: '#10B981',
  },
  gpsDotWarning: {
    backgroundColor: '#F59E0B',
  },
  gpsDotPending: {
    backgroundColor: '#9CA3AF',
  },
  gpsTitleText: {
    fontSize: 11,
    fontWeight: typography.weights.heavy,
    color: '#166534',
    letterSpacing: 0.5,
  },
  gpsDetailsRow: {
    gap: 2,
    marginTop: 2,
  },
  gpsSyncText: {
    fontSize: typography.sizes.xs,
    color: '#14532D',
  },
  boldText: {
    fontWeight: typography.weights.bold,
  },
  gpsAccuracyText: {
    fontSize: 10,
    color: '#15803D',
  },
  gpsWarningText: {
    fontSize: typography.sizes.xs,
    color: '#92400E',
    fontWeight: typography.weights.medium,
  },
  gpsFixButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FEE2E2',
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: radii.sm,
    alignSelf: 'flex-start',
    marginTop: 4,
  },
  gpsFixButtonText: {
    fontSize: 11,
    fontWeight: typography.weights.bold,
    color: '#991B1B',
  },

  // Navigation Card
  navigationCard: {
    padding: spacing.md,
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
    marginBottom: spacing.md,
    gap: spacing.sm,
  },
  navHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  navIconBox: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#FEF3C7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  navTitleGroup: {
    flex: 1,
  },
  navCardTitle: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.bold,
    color: '#854D0E',
  },
  navCardSub: {
    fontSize: typography.sizes.xs,
    color: '#92400E',
    fontWeight: typography.weights.semibold,
  },
  coordDisplayBox: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    backgroundColor: colors.white,
    padding: spacing.sm,
    borderRadius: radii.sm,
    borderWidth: 1,
    borderColor: '#FEF3C7',
    gap: spacing.sm,
  },
  coordCol: {
    flex: 1,
    gap: 2,
  },
  coordLabel: {
    fontSize: 9,
    fontWeight: typography.weights.bold,
    color: colors.textSecondary,
    letterSpacing: 0.3,
  },
  coordValue: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.medium,
    color: colors.charcoal,
  },
  navigateButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    backgroundColor: colors.primaryYellow,
    paddingVertical: 11,
    paddingHorizontal: spacing.md,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.charcoal,
  },
  navigateButtonText: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.bold,
    color: colors.charcoal,
  },

  // Alerts & Celebration
  successAlert: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: '#ECFDF5',
    borderColor: '#A7F3D0',
    borderWidth: 1,
    padding: spacing.sm,
    borderRadius: radii.sm,
    marginBottom: spacing.md,
  },
  successAlertText: {
    fontSize: typography.sizes.xs,
    color: '#065F46',
    fontWeight: typography.weights.semibold,
    flex: 1,
  },
  celebrationCard: {
    backgroundColor: '#ECFDF5',
    borderColor: '#A7F3D0',
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  celebrationHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  celebrationIconBox: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#D1FAE5',
    alignItems: 'center',
    justifyContent: 'center',
  },
  celebrationTextGroup: {
    flex: 1,
  },
  celebrationTitle: {
    fontSize: typography.sizes.md,
    fontWeight: typography.weights.bold,
    color: '#065F46',
  },
  celebrationSubtitle: {
    fontSize: typography.sizes.xs,
    color: '#047857',
    marginTop: 2,
    lineHeight: 16,
  },

  // Status Card
  statusCard: {
    padding: spacing.md,
    backgroundColor: colors.surfaceSubtle,
    marginBottom: spacing.md,
    gap: spacing.xs,
  },
  statusHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  statusCardLabel: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.bold,
    color: colors.textSecondary,
    letterSpacing: 0.5,
  },
  statusCardValue: {
    fontSize: typography.sizes.md,
    fontWeight: typography.weights.bold,
    color: colors.charcoal,
    marginTop: 2,
  },
  timestampRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: spacing.xs,
  },
  timestampText: {
    fontSize: typography.sizes.xs,
    color: colors.textSecondary,
  },

  // Section Cards
  sectionCard: {
    padding: spacing.md,
    marginBottom: spacing.md,
    gap: spacing.sm,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  sectionIconBadge: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#FEF08A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  customerIconBadge: {
    backgroundColor: '#FEE2E2',
  },
  sectionTitleGroup: {
    flex: 1,
  },
  cardHeaderTitle: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.bold,
    color: colors.charcoal,
  },
  cardHeaderSub: {
    fontSize: typography.sizes.xs,
    color: colors.textSecondary,
  },
  detailBlock: {
    paddingVertical: spacing.xs,
    gap: 2,
  },
  primaryEntityName: {
    fontSize: typography.sizes.md,
    fontWeight: typography.weights.bold,
    color: colors.charcoal,
  },
  entityAddress: {
    fontSize: typography.sizes.sm,
    color: colors.textSecondary,
    lineHeight: 18,
  },
  instructionsBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.xs,
    backgroundColor: '#FEF3C7',
    padding: spacing.sm,
    borderRadius: radii.sm,
    marginTop: spacing.xs,
  },
  instructionsText: {
    fontSize: typography.sizes.xs,
    color: '#92400E',
    flex: 1,
    fontWeight: typography.weights.medium,
  },
  callActionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    backgroundColor: colors.primaryYellow,
    paddingVertical: 10,
    paddingHorizontal: spacing.md,
    borderRadius: radii.md,
    marginTop: spacing.xs,
  },
  callActionText: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.bold,
    color: colors.charcoal,
  },

  // Items List
  itemsList: {
    gap: spacing.sm,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.xs,
  },
  itemQtyBadge: {
    backgroundColor: colors.lightGrey,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radii.sm,
    marginRight: spacing.sm,
  },
  itemQtyText: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.bold,
    color: colors.charcoal,
  },
  itemName: {
    flex: 1,
    fontSize: typography.sizes.sm,
    color: colors.charcoal,
  },
  itemPrice: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.bold,
    color: colors.charcoal,
    marginLeft: spacing.sm,
  },

  // COD Card
  codCard: {
    padding: spacing.md,
    backgroundColor: '#FFFDF0',
    borderColor: '#FDE68A',
    gap: spacing.md,
  },
  codHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: '#FEF3C7',
    paddingBottom: spacing.sm,
  },
  codCardHeading: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.bold,
    color: '#92400E',
    letterSpacing: 0.5,
  },
  codAmountBig: {
    fontSize: typography.sizes.xxl,
    fontWeight: typography.weights.heavy,
    color: colors.charcoal,
    marginTop: 2,
  },
  codBreakdown: {
    gap: spacing.xs,
  },
  breakdownRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  breakdownLabel: {
    fontSize: typography.sizes.xs,
    color: colors.textSecondary,
  },
  breakdownValue: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.medium,
    color: colors.charcoal,
  },
  totalRow: {
    borderTopWidth: 1,
    borderTopColor: '#FEF3C7',
    paddingTop: spacing.xs,
    marginTop: spacing.xs,
  },
  totalLabel: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.bold,
    color: colors.charcoal,
  },
  totalValue: {
    fontSize: typography.sizes.md,
    fontWeight: typography.weights.heavy,
    color: colors.charcoal,
  },
  depositNoticeBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    padding: spacing.sm,
    borderRadius: radii.sm,
  },
  depositNoticePending: {
    backgroundColor: '#FEF3C7',
  },
  depositNoticeCollected: {
    backgroundColor: '#DBEAFE',
  },
  depositNoticeText: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.semibold,
    flex: 1,
    lineHeight: 16,
  },
  depositTextPending: {
    color: '#92400E',
  },
  depositTextCollected: {
    color: '#1E40AF',
  },

  // Sticky Bottom Action Bar
  bottomActionBar: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: colors.white,
    borderTopWidth: 1,
    borderTopColor: colors.borderGrey,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.xl,
    shadowColor: colors.charcoal,
    shadowOffset: { width: 0, height: -3 },
    shadowOpacity: 0.1,
    shadowRadius: 5,
    elevation: 8,
  },
  actionButtonWrapper: {
    gap: spacing.xs,
  },
  fullWidthButton: {
    width: '100%',
  },
  actionHelperText: {
    fontSize: typography.sizes.xs,
    color: colors.textSecondary,
    textAlign: 'center',
    marginTop: 2,
  },

  // Modal Styles
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.xl,
  },
  modalContent: {
    backgroundColor: colors.white,
    borderRadius: radii.lg,
    padding: spacing.xl,
    width: '100%',
    maxWidth: 380,
    alignItems: 'center',
    shadowColor: colors.charcoal,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 10,
    elevation: 10,
  },
  modalIconBox: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: '#FEF08A',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
  },
  modalCashIconBox: {
    backgroundColor: '#FEF3C7',
  },
  modalDeliveredIconBox: {
    backgroundColor: '#D1FAE5',
  },
  modalTitle: {
    fontSize: typography.sizes.lg,
    fontWeight: typography.weights.bold,
    color: colors.charcoal,
    textAlign: 'center',
    marginBottom: spacing.xs,
  },
  modalAmountBox: {
    backgroundColor: '#FFFDF0',
    borderColor: '#FDE68A',
    borderWidth: 1,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.lg,
    borderRadius: radii.md,
    alignItems: 'center',
    marginVertical: spacing.sm,
  },
  modalAmountLabel: {
    fontSize: 10,
    fontWeight: typography.weights.bold,
    color: '#92400E',
    letterSpacing: 0.5,
  },
  modalAmountValue: {
    fontSize: 28,
    fontWeight: typography.weights.heavy,
    color: colors.charcoal,
    marginTop: 2,
  },
  modalBody: {
    fontSize: typography.sizes.sm,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 20,
    marginVertical: spacing.xs,
  },
  modalBoldText: {
    color: colors.charcoal,
    fontWeight: typography.weights.bold,
  },
  modalSubnote: {
    fontSize: typography.sizes.xs,
    color: colors.textMuted,
    textAlign: 'center',
    marginTop: spacing.xs,
    marginBottom: spacing.lg,
    fontStyle: 'italic',
  },
  modalButtonRow: {
    flexDirection: 'row',
    gap: spacing.md,
    width: '100%',
  },
  modalHalfButton: {
    flex: 1,
  },
});

export default DeliveryDetailsScreen;
