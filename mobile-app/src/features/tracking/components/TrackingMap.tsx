import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { OrderStatus } from '../../../services/orderService';
import { formatDistanceKm } from '../../../services/trackingSocketService';
import { MapplsInAppMap, ShopMapWaypoint } from '../../../components/MapplsInAppMap';

export interface TrackingMapProps {
  orderStatus: OrderStatus;
  shopName: string;
  shopAddress?: string;
  shopLocation?: { lat?: number; lng?: number; coordinates?: [number, number] };
  additionalShops?: ShopMapWaypoint[];
  deliveryAddress: string;
  deliveryLocation?: { lat: number; lng: number };
  riderLocation?: { lat: number; lng: number; heading?: number | null; speed?: number | null; updatedAt?: string } | null;
  riderName?: string;
  isStale?: boolean;
  staleSeconds?: number;
  distanceKm?: number | null;
  durationMinutes?: number | null;
  routeGeometry?: string | null;
  routeLoading?: boolean;
  routeError?: string | null;
}

export const TrackingMap: React.FC<TrackingMapProps> = ({
  orderStatus,
  shopName,
  shopAddress,
  shopLocation,
  additionalShops = [],
  deliveryAddress,
  deliveryLocation,
  riderLocation,
  riderName,
  isStale = false,
  staleSeconds = 0,
  distanceKm = null,
  durationMinutes = null,
  routeGeometry = null,
  routeLoading = false,
  routeError = null,
}) => {
  const normStatus = String(orderStatus || '').toLowerCase().trim();
  const isOutForDelivery = normStatus === 'out_for_delivery';
  const isDelivered = normStatus === 'delivered';
  const isCancelled = normStatus === 'cancelled';

  // Coordinate numeric validity check
  const isValidNumber = (val: any): val is number => typeof val === 'number' && Number.isFinite(val);
  const isValidCoordinatePair = (lat?: any, lng?: any): boolean =>
    isValidNumber(lat) && isValidNumber(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180 && !(lat === 0 && lng === 0);

  // Extract shop lat/lng
  let shopLat: number | undefined = shopLocation?.lat;
  let shopLng: number | undefined = shopLocation?.lng;
  if (Array.isArray(shopLocation?.coordinates) && shopLocation.coordinates.length >= 2) {
    // GeoJSON [longitude, latitude]
    shopLng = shopLocation.coordinates[0];
    shopLat = shopLocation.coordinates[1];
  }

  // Extract customer home lat/lng
  const destLat = deliveryLocation?.lat;
  const destLng = deliveryLocation?.lng;

  // Extract rider lat/lng
  const riderLat = riderLocation?.lat;
  const riderLng = riderLocation?.lng;

  const hasValidRiderCoords = isValidCoordinatePair(riderLat, riderLng);
  const hasValidShopCoords = isValidCoordinatePair(shopLat, shopLng);
  const hasValidDestCoords = isValidCoordinatePair(destLat, destLng);

  // Show interactive Mappls road map whenever order has valid coordinates and is not cancelled
  const canShowMap = !isCancelled && (hasValidDestCoords || hasValidShopCoords || hasValidRiderCoords);

  return (
    <View style={styles.container}>
      {/* Map Header */}
      <View style={styles.headerRow}>
        <View style={styles.headerTitleWrap}>
          <Ionicons name="map-outline" size={15} color="#171717" style={{ marginRight: 6 }} />
          <Text style={styles.sectionHeader}>Live Mappls Route & Tracking</Text>
        </View>
        <View style={styles.inAppOnlyPill}>
          <Ionicons name="shield-checkmark-outline" size={11} color="#065F46" style={{ marginRight: 3 }} />
          <Text style={styles.inAppOnlyText}>In-App Navigation</Text>
        </View>
      </View>

      {/* Embedded Mappls In-App Map or Fallback Information Card */}
      {canShowMap ? (
        <MapplsInAppMap
          riderLocation={isOutForDelivery && hasValidRiderCoords ? riderLocation : null}
          deliveryLocation={hasValidDestCoords ? { lat: destLat!, lng: destLng! } : undefined}
          shopLocation={hasValidShopCoords ? { lat: shopLat!, lng: shopLng! } : undefined}
          additionalShops={additionalShops}
          customerAddress={deliveryAddress}
          shopName={shopName}
          riderName={riderName}
          orderStatus={orderStatus}
          routeGeometry={routeGeometry}
          distanceKm={distanceKm}
          durationMinutes={durationMinutes}
          isStale={isStale}
          staleSeconds={staleSeconds}
          routeLoading={routeLoading}
          routeError={routeError}
          height={460}
        />
      ) : (
        <View style={styles.preAssignmentCard}>
          <View style={styles.preAssignmentIconWrap}>
            <Ionicons name="navigate-circle-outline" size={32} color="#059669" />
          </View>
          <Text style={styles.preAssignmentTitle}>Live Map Tracking</Text>
          <Text style={styles.preAssignmentSubtitle}>
            Live map tracking will be available when a delivery partner accepts and picks up your order.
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

      {/* Visual Route Canvas */}
      <View style={styles.canvasCard}>
        {/* Live Status Banner */}
        <View style={styles.canvasStatusBar}>
          {isOutForDelivery && hasValidRiderCoords ? (
            <View style={styles.activeBanner}>
              <View style={styles.livePulseDot} />
              <Text style={styles.activeBannerText}>
                {riderName || 'Rider'} is on the move •{' '}
                {routeLoading
                  ? 'Calculating route...'
                  : typeof distanceKm === 'number' && Number.isFinite(distanceKm) && distanceKm > 0
                  ? formatDistanceKm(distanceKm)
                  : 'Live GPS active'}
              </Text>
            </View>
          ) : isOutForDelivery ? (
            <View style={styles.activeBanner}>
              <View style={styles.livePulseDot} />
              <Text style={styles.activeBannerText}>
                {riderName || 'Rider'} picked up your order • Waiting for GPS...
              </Text>
            </View>
          ) : isDelivered ? (
            <View style={styles.deliveredBanner}>
              <Ionicons name="checkmark-circle" size={14} color="#15803D" style={{ marginRight: 5 }} />
              <Text style={styles.deliveredBannerText}>Order Delivered Successfully</Text>
            </View>
          ) : isCancelled ? (
            <View style={styles.cancelledBanner}>
              <Ionicons name="alert-circle" size={14} color="#DC2626" style={{ marginRight: 5 }} />
              <Text style={styles.cancelledBannerText}>Order Delivery Cancelled</Text>
            </View>
          ) : (
            <View style={styles.waitingBanner}>
              <Ionicons name="hourglass-outline" size={14} color="#B45309" style={{ marginRight: 5 }} />
              <Text style={styles.waitingBannerText}>
                {normStatus === 'ready_for_pickup'
                  ? 'Packed & awaiting delivery partner'
                  : 'Preparing items at store'}
              </Text>
            </View>
          )}
        </View>

        {/* Path Journey Nodes */}
        <View style={styles.journeyWrapper}>
          {/* Node 1: Store */}
          <View style={styles.journeyNodeRow}>
            <View style={styles.storeIconNode}>
              <Ionicons name="storefront" size={13} color="#FFFFFF" />
            </View>
            <View style={styles.nodeTextContent}>
              <Text style={styles.nodeCategoryLabel}>DISPATCH STORE</Text>
              <Text style={styles.nodeNameText} numberOfLines={1}>
                {additionalShops.length > 1
                  ? additionalShops.map((s) => s.name).join(', ')
                  : shopName}
              </Text>
              {!!shopAddress && (
                <Text style={styles.nodeSubText} numberOfLines={1}>
                  {shopAddress}
                </Text>
              )}
            </View>
          </View>

          {/* Path Track with Moving Rider Node */}
          <View style={styles.trackContainer}>
            <View style={styles.trackLine} />

            {/* Rider Pin on the Track */}
            {isOutForDelivery && (
              <View style={styles.riderTrackNode}>
                <View style={styles.riderPinBubble}>
                  <Ionicons name="bicycle" size={14} color="#171717" />
                </View>
                <View style={styles.riderTrackDetails}>
                  <Text style={styles.riderTrackBadge}>LIVE RIDER</Text>
                  {typeof distanceKm === 'number' && Number.isFinite(distanceKm) && distanceKm > 0 && (
                    <Text style={styles.riderDistanceText}>
                      {formatDistanceKm(distanceKm)}
                    </Text>
                  )}
                </View>
              </View>
            )}

            {!isOutForDelivery && (
              <View style={styles.trackPlaceholder}>
                <Text style={styles.trackPlaceholderText}>
                  {isDelivered
                    ? 'Delivered to destination'
                    : isCancelled
                    ? 'Delivery cancelled'
                    : 'Dispatch route prepared'}
                </Text>
              </View>
            )}
          </View>

          {/* Node 2: Customer Home Location */}
          <View style={styles.journeyNodeRow}>
            <View style={styles.destIconNode}>
              <Ionicons name="home" size={14} color="#FFFFFF" />
            </View>
            <View style={styles.nodeTextContent}>
              <Text style={styles.nodeCategoryLabel}>DELIVERY ADDRESS</Text>
              <Text style={styles.nodeNameText} numberOfLines={2}>
                {deliveryAddress || 'Your Home'}
              </Text>
              {hasValidDestCoords && (
                <Text style={styles.nodeSubText}>
                  GPS: {destLat!.toFixed(4)}, {destLng!.toFixed(4)}
                </Text>
              )}
            </View>
          </View>
        </View>

        {/* Footer Coordinate Summary */}
        {hasValidRiderCoords && isOutForDelivery && (
          <View style={styles.coordsFooter}>
            <Ionicons name="radio-outline" size={12} color="#6B7280" style={{ marginRight: 4 }} />
            <Text style={styles.coordsFooterText}>
              Rider GPS: {riderLat!.toFixed(4)}, {riderLng!.toFixed(4)}
              {riderLocation?.updatedAt ? ` • ${new Date(riderLocation.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''}
            </Text>
          </View>
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    marginBottom: 10,
    width: '100%',
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  headerTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  sectionHeader: {
    fontSize: 13,
    fontWeight: '700',
    color: '#111827',
    letterSpacing: 0.1,
  },
  inAppOnlyPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ECFDF5',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#A7F3D0',
  },
  inAppOnlyText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#065F46',
  },
  canvasCard: {
    backgroundColor: '#F9FAFB',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    overflow: 'hidden',
    marginTop: 8,
  },
  canvasStatusBar: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderBottomWidth: 1,
    borderBottomColor: '#E5E7EB',
    backgroundColor: '#FFFFFF',
  },
  activeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  livePulseDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#16A34A',
    marginRight: 6,
  },
  activeBannerText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#15803D',
  },
  deliveredBanner: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  deliveredBannerText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#15803D',
  },
  cancelledBanner: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  cancelledBannerText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#DC2626',
  },
  waitingBanner: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  waitingBannerText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#B45309',
  },
  journeyWrapper: {
    padding: 12,
  },
  journeyNodeRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  storeIconNode: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#171717',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  destIconNode: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#DC2626',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  nodeTextContent: {
    flex: 1,
  },
  nodeCategoryLabel: {
    fontSize: 9,
    fontWeight: '800',
    color: '#6B7280',
    letterSpacing: 0.6,
    marginBottom: 1,
  },
  nodeNameText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#111827',
  },
  nodeSubText: {
    fontSize: 11,
    color: '#6B7280',
    marginTop: 1,
  },
  trackContainer: {
    position: 'relative',
    paddingVertical: 12,
    paddingLeft: 12,
  },
  trackLine: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 12,
    width: 2,
    backgroundColor: '#E5E7EB',
  },
  riderTrackNode: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 18,
  },
  riderPinBubble: {
    position: 'absolute',
    left: 1,
    top: 0,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#FFE500',
    borderWidth: 1.5,
    borderColor: '#171717',
    alignItems: 'center',
    justifyContent: 'center',
  },
  riderTrackDetails: {
    paddingLeft: 18,
  },
  riderTrackBadge: {
    fontSize: 9,
    fontWeight: '800',
    color: '#B45309',
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  riderDistanceText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#111827',
    marginTop: 2,
  },
  trackPlaceholder: {
    paddingLeft: 18,
  },
  trackPlaceholderText: {
    fontSize: 10,
    fontStyle: 'italic',
    color: '#9CA3AF',
  },
  coordsFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F3F4F6',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderTopWidth: 1,
    borderTopColor: '#E5E7EB',
  },
  coordsFooterText: {
    fontSize: 10,
    color: '#6B7280',
    fontWeight: '500',
  },
  preAssignmentCard: {
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  preAssignmentIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#ECFDF5',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
    borderWidth: 1,
    borderColor: '#A7F3D0',
  },
  preAssignmentTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#065F46',
    marginBottom: 3,
    textAlign: 'center',
  },
  preAssignmentSubtitle: {
    fontSize: 11,
    color: '#047857',
    textAlign: 'center',
    lineHeight: 15,
    paddingHorizontal: 6,
    marginBottom: 8,
  },
  preAssignmentStatusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#D1FAE5',
  },
  preAssignmentDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#10B981',
    marginRight: 5,
  },
  preAssignmentStatusText: {
    fontSize: 10,
    fontWeight: '600',
    color: '#065F46',
  },
});
