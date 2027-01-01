import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ViewStyle,
  Modal,
  Platform,
  StatusBar,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import MapView, { Marker, Polyline, PROVIDER_GOOGLE, Region } from 'react-native-maps';
import { Ionicons } from '@expo/vector-icons';
import { decodePolyline } from '../utils/geo';

const isValidNumber = (val: any): val is number => typeof val === 'number' && Number.isFinite(val);
export const isValidCoord = (lat: any, lng: any): boolean =>
  isValidNumber(lat) &&
  isValidNumber(lng) &&
  lat >= -90 &&
  lat <= 90 &&
  lng >= -180 &&
  lng <= 180 &&
  !(lat === 0 && lng === 0);

export interface MapCoordinate {
  lat: number;
  lng: number;
  heading?: number | null;
  speed?: number | null;
  updatedAt?: string | Date;
}

export interface ShopMapWaypoint {
  id?: string;
  name: string;
  lat: number;
  lng: number;
}

export interface GoogleInAppMapProps {
  riderLocation?: MapCoordinate | null;
  deliveryLocation?: { lat: number; lng: number };
  shopLocation?: { lat: number; lng: number };
  additionalShops?: ShopMapWaypoint[];
  customerAddress?: string;
  shopName?: string;
  riderName?: string;
  orderStatus?: string;
  routeGeometry?: string | null;
  distanceKm?: number | null;
  durationMinutes?: number | null;
  isStale?: boolean;
  staleSeconds?: number;
  height?: number;
  style?: ViewStyle;
  routeLoading?: boolean;
  routeError?: string | null;
  borderless?: boolean;
  topControlsLeftOffset?: number;
  recenterBottomOffset?: number;
}

export const GoogleInAppMap: React.FC<GoogleInAppMapProps> = ({
  riderLocation,
  deliveryLocation,
  shopLocation,
  additionalShops = [],
  customerAddress = 'Delivery Address',
  shopName = 'Shop',
  riderName = 'Delivery Partner',
  orderStatus,
  routeGeometry,
  distanceKm,
  durationMinutes,
  isStale = false,
  height = 460,
  style,
  borderless = false,
  topControlsLeftOffset = 10,
  recenterBottomOffset = 12,
}) => {
  const mapRef = useRef<MapView | null>(null);
  const fullMapRef = useRef<MapView | null>(null);
  const hasAutoFittedRef = useRef(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const insets = useSafeAreaInsets();
  const topControlsOffset = isFullscreen
    ? Math.max(insets.top + 8, Platform.OS === 'android' ? (StatusBar.currentHeight || 32) + 14 : 52)
    : 10;

  const normStatus = String(orderStatus || '').toLowerCase().trim();
  const isOutForDelivery = normStatus === 'out_for_delivery';

  const hasRider = isOutForDelivery && isValidCoord(riderLocation?.lat, riderLocation?.lng);
  const hasDest = isValidCoord(deliveryLocation?.lat, deliveryLocation?.lng);
  const hasShop = isValidCoord(shopLocation?.lat, shopLocation?.lng);

  const routeCoordinates = useMemo(() => {
    const decoded = decodePolyline(routeGeometry);
    if (decoded.length >= 2) {
      return decoded.map(([lng, lat]) => ({ latitude: lat, longitude: lng }));
    }
    const fallback: { latitude: number; longitude: number }[] = [];
    if (hasRider) fallback.push({ latitude: riderLocation!.lat, longitude: riderLocation!.lng });
    else if (hasShop) fallback.push({ latitude: shopLocation!.lat, longitude: shopLocation!.lng });
    if (hasDest) fallback.push({ latitude: deliveryLocation!.lat, longitude: deliveryLocation!.lng });
    return fallback;
  }, [routeGeometry, hasRider, hasShop, hasDest, riderLocation, shopLocation, deliveryLocation]);

  const allFitCoordinates = useMemo(() => {
    const pts: { latitude: number; longitude: number }[] = [...routeCoordinates];
    if (hasShop) pts.push({ latitude: shopLocation!.lat, longitude: shopLocation!.lng });
    if (hasDest) pts.push({ latitude: deliveryLocation!.lat, longitude: deliveryLocation!.lng });
    if (hasRider) pts.push({ latitude: riderLocation!.lat, longitude: riderLocation!.lng });
    additionalShops
      .filter((s) => isValidCoord(s.lat, s.lng))
      .forEach((s) => pts.push({ latitude: s.lat, longitude: s.lng }));
    return pts;
  }, [routeCoordinates, hasShop, hasDest, hasRider, shopLocation, deliveryLocation, riderLocation, additionalShops]);

  const initialRegion: Region = useMemo(() => {
    const targetLat = hasRider
      ? riderLocation!.lat
      : hasDest
        ? deliveryLocation!.lat
        : hasShop
          ? shopLocation!.lat
          : 26.1445;
    const targetLng = hasRider
      ? riderLocation!.lng
      : hasDest
        ? deliveryLocation!.lng
        : hasShop
          ? shopLocation!.lng
          : 91.7362;
    return {
      latitude: targetLat,
      longitude: targetLng,
      latitudeDelta: 0.03,
      longitudeDelta: 0.03,
    };
  }, [hasRider, hasDest, hasShop, riderLocation, deliveryLocation, shopLocation]);

  const fitMapToBounds = useCallback(
    (ref: React.RefObject<MapView | null>, animated = true) => {
      if (!ref.current || allFitCoordinates.length === 0) return;
      try {
        if (allFitCoordinates.length === 1) {
          ref.current.animateCamera(
            { center: allFitCoordinates[0], zoom: 15 },
            { duration: animated ? 500 : 0 }
          );
          return;
        }
        ref.current.fitToCoordinates(allFitCoordinates, {
          edgePadding: { top: 64, right: 48, bottom: 64, left: 48 },
          animated,
        });
      } catch {
        // Ignore transient native map errors during unmount or before layout
      }
    },
    [allFitCoordinates]
  );

  useEffect(() => {
    if (!hasAutoFittedRef.current && allFitCoordinates.length > 0) {
      const timer = setTimeout(() => {
        fitMapToBounds(mapRef, true);
        hasAutoFittedRef.current = true;
      }, 250);
      return () => clearTimeout(timer);
    }
  }, [allFitCoordinates.length, fitMapToBounds]);

  useEffect(() => {
    if (isFullscreen && allFitCoordinates.length > 0) {
      const timer = setTimeout(() => {
        fitMapToBounds(fullMapRef, true);
      }, 250);
      return () => clearTimeout(timer);
    }
  }, [isFullscreen, allFitCoordinates.length, fitMapToBounds]);

  const handleRecenter = () => {
    fitMapToBounds(isFullscreen ? fullMapRef : mapRef, true);
  };

  const renderMapContent = (ref: React.RefObject<MapView | null>, containerHeight: number | '100%') => (
    <View style={[styles.mapBox, containerHeight === '100%' ? styles.fullMapBox : { height: containerHeight }]}>
      <MapView
        ref={ref}
        provider={PROVIDER_GOOGLE}
        style={StyleSheet.absoluteFill}
        initialRegion={initialRegion}
        showsCompass
        showsTraffic={false}
        onMapReady={() => fitMapToBounds(ref, false)}
      >
        {hasShop && (
          <Marker
            coordinate={{ latitude: shopLocation!.lat, longitude: shopLocation!.lng }}
            title={shopName}
            description="Pickup Store"
            tracksViewChanges={false}
            anchor={{ x: 0.5, y: 0.5 }}
          >
            <View style={[styles.staticPin, styles.shopPin]}>
              <Ionicons name="storefront" size={14} color="#FFFFFF" />
            </View>
          </Marker>
        )}

        {additionalShops
          .filter((s) => isValidCoord(s.lat, s.lng))
          .map((s, idx) => (
            <Marker
              key={s.id || `shop-${idx}`}
              coordinate={{ latitude: s.lat, longitude: s.lng }}
              title={s.name || 'Pickup Store'}
              description="Additional Pickup"
              tracksViewChanges={false}
              anchor={{ x: 0.5, y: 0.5 }}
            >
              <View style={[styles.staticPin, styles.shopPin]}>
                <Ionicons name="storefront" size={13} color="#FFFFFF" />
              </View>
            </Marker>
          ))}

        {hasDest && (
          <Marker
            coordinate={{ latitude: deliveryLocation!.lat, longitude: deliveryLocation!.lng }}
            title="Your Home"
            description={customerAddress}
            tracksViewChanges={false}
            anchor={{ x: 0.5, y: 0.5 }}
          >
            <View style={[styles.staticPin, styles.homePin]}>
              <Ionicons name="home" size={14} color="#FFFFFF" />
            </View>
          </Marker>
        )}

        {hasRider && (
          <Marker
            coordinate={{ latitude: riderLocation!.lat, longitude: riderLocation!.lng }}
            title={riderName}
            description={isStale ? 'Last known location' : 'Live rider location'}
            rotation={isValidNumber(riderLocation?.heading) ? riderLocation!.heading! : 0}
            flat
            tracksViewChanges={false}
            anchor={{ x: 0.5, y: 0.5 }}
          >
            <View style={styles.riderPin}>
              <Ionicons name="bicycle" size={16} color="#FFFFFF" />
            </View>
          </Marker>
        )}

        {routeCoordinates.length >= 2 && (
          <Polyline
            coordinates={routeCoordinates}
            strokeWidth={5}
            strokeColor="#F97316"
            lineCap="round"
            lineJoin="round"
          />
        )}
      </MapView>

      {/* Top Overlay Controls */}
      <View
        style={[
          styles.topControls,
          { top: topControlsOffset, left: isFullscreen ? 10 : topControlsLeftOffset },
        ]}
        pointerEvents="box-none"
      >
        <View style={styles.metricsPill}>
          <Ionicons name="navigate-circle" size={16} color="#F97316" />
          <Text style={styles.metricsText}>
            {isValidNumber(distanceKm) ? `${distanceKm.toFixed(1)} km` : 'Route'}
            {isValidNumber(durationMinutes) ? ` • ${Math.round(durationMinutes)} min` : ''}
          </Text>
        </View>

        <TouchableOpacity
          style={styles.iconBtn}
          onPress={() => setIsFullscreen((prev) => !prev)}
          accessibilityLabel={isFullscreen ? 'Exit fullscreen map' : 'Fullscreen map'}
        >
          <Ionicons name={isFullscreen ? 'contract' : 'expand'} size={18} color="#171717" />
        </TouchableOpacity>
      </View>

      {/* Recenter Button */}
      <TouchableOpacity
        style={[styles.recenterBtn, { bottom: isFullscreen ? 24 : recenterBottomOffset }]}
        onPress={handleRecenter}
        accessibilityLabel="Recenter map to fit route"
      >
        <Ionicons name="locate" size={20} color="#171717" />
      </TouchableOpacity>
    </View>
  );

  return (
    <View style={[styles.container, borderless && styles.containerBorderless, style]}>
      {!isFullscreen && renderMapContent(mapRef, height)}

      <Modal
        visible={isFullscreen}
        animationType="slide"
        onRequestClose={() => setIsFullscreen(false)}
      >
        {isFullscreen ? (
          <View style={styles.modalSafeArea}>
            {renderMapContent(fullMapRef, '100%')}
          </View>
        ) : null}
      </Modal>
    </View>
  );
};

export default GoogleInAppMap;

const styles = StyleSheet.create({
  container: {
    width: '100%',
    borderRadius: 14,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    backgroundColor: '#F3F4F6',
  },
  containerBorderless: {
    borderRadius: 0,
    borderWidth: 0,
  },
  mapBox: {
    width: '100%',
    position: 'relative',
  },
  fullMapBox: {
    flex: 1,
  },
  modalSafeArea: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  topControls: {
    position: 'absolute',
    top: 10,
    left: 10,
    right: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  metricsPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(255,255,255,0.95)',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 20,
    elevation: 3,
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
  },
  metricsText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#171717',
  },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.95)',
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 3,
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
  },
  recenterBtn: {
    position: 'absolute',
    bottom: 12,
    right: 12,
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 5,
    shadowOffset: { width: 0, height: 2 },
  },
  staticPin: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 3,
  },
  shopPin: {
    backgroundColor: '#2563EB',
  },
  homePin: {
    backgroundColor: '#DC2626',
  },
  riderPin: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#F97316',
    borderWidth: 2.5,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
  },
});
