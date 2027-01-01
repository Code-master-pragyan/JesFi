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
import { colors } from '../design-system/tokens';
import { RouteStep } from '../types';
import { decodePolyline } from '../utils/geo';

const isValidNum = (v: any): v is number => typeof v === 'number' && Number.isFinite(v);
const isValidCoord = (lat: any, lng: any): boolean =>
  isValidNum(lat) &&
  isValidNum(lng) &&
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
  timestamp?: number;
}

export interface RiderShopWaypoint {
  id?: string;
  name: string;
  lat: number;
  lng: number;
}

export interface GoogleInAppMapProps {
  currentLocation?: MapCoordinate | null;
  destinationLocation?: { lat: number; lng: number };
  shopLocation?: { lat: number; lng: number };
  additionalShops?: RiderShopWaypoint[];
  shopName?: string;
  customerAddress?: string;
  customerName?: string;
  routeGeometry?: string | null;
  steps?: RouteStep[];
  routeProvider?: string;
  routeDistanceKm?: number | null;
  durationMinutes?: number | null;
  onRefreshRoute?: () => void;
  isLoadingRoute?: boolean;
  height?: number;
  style?: ViewStyle;
  borderless?: boolean;
  topControlsLeftOffset?: number;
  recenterBottomOffset?: number;
  isLiveTracking?: boolean;
}

export const GoogleInAppMap: React.FC<GoogleInAppMapProps> = ({
  currentLocation,
  destinationLocation,
  shopLocation,
  additionalShops = [],
  shopName = 'Pickup Shop',
  customerAddress = 'Customer Destination',
  customerName = 'Customer',
  routeGeometry,
  routeDistanceKm,
  durationMinutes,
  onRefreshRoute,
  isLoadingRoute = false,
  height = 300,
  style,
  borderless = false,
  topControlsLeftOffset = 10,
  recenterBottomOffset = 12,
  isLiveTracking = false,
}) => {
  const mapRef = useRef<MapView | null>(null);
  const fullMapRef = useRef<MapView | null>(null);
  const [followRider, setFollowRider] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const insets = useSafeAreaInsets();
  const topControlsOffset = isFullscreen
    ? Math.max(insets.top + 8, Platform.OS === 'android' ? (StatusBar.currentHeight || 32) + 14 : 52)
    : 10;

  const hasRider = isValidCoord(currentLocation?.lat, currentLocation?.lng);
  const hasDest = isValidCoord(destinationLocation?.lat, destinationLocation?.lng);
  const hasShop = isValidCoord(shopLocation?.lat, shopLocation?.lng);

  const routeCoordinates = useMemo(() => {
    const decoded = decodePolyline(routeGeometry);
    if (decoded.length >= 2) {
      return decoded.map(([lng, lat]) => ({ latitude: lat, longitude: lng }));
    }
    const fallback: { latitude: number; longitude: number }[] = [];
    if (hasRider) fallback.push({ latitude: currentLocation!.lat, longitude: currentLocation!.lng });
    else if (hasShop) fallback.push({ latitude: shopLocation!.lat, longitude: shopLocation!.lng });
    if (hasDest) fallback.push({ latitude: destinationLocation!.lat, longitude: destinationLocation!.lng });
    return fallback;
  }, [routeGeometry, hasRider, hasShop, hasDest, currentLocation, shopLocation, destinationLocation]);

  const initialRegion: Region = useMemo(() => {
    const targetLat = hasRider
      ? currentLocation!.lat
      : hasShop
        ? shopLocation!.lat
        : hasDest
          ? destinationLocation!.lat
          : 26.1445;
    const targetLng = hasRider
      ? currentLocation!.lng
      : hasShop
        ? shopLocation!.lng
        : hasDest
          ? destinationLocation!.lng
          : 91.7362;
    return {
      latitude: targetLat,
      longitude: targetLng,
      latitudeDelta: 0.008,
      longitudeDelta: 0.008,
    };
  }, [hasRider, hasShop, hasDest, currentLocation, shopLocation, destinationLocation]);

  const animateToRiderPov = useCallback(
    (ref: React.RefObject<MapView | null>) => {
      if (!ref.current) return;
      try {
        if (hasRider) {
          ref.current.animateCamera(
            {
              center: { latitude: currentLocation!.lat, longitude: currentLocation!.lng },
              heading: isValidNum(currentLocation?.heading) ? currentLocation!.heading : 0,
              pitch: isLiveTracking ? 45 : 30,
              zoom: isLiveTracking ? 17.8 : 16.8,
            },
            { duration: 600 }
          );
        } else if (routeCoordinates.length >= 2) {
          ref.current.fitToCoordinates(routeCoordinates, {
            edgePadding: { top: 48, right: 48, bottom: 48, left: 48 },
            animated: true,
          });
        }
      } catch {
        // Ignore transient native map errors during unmount or before layout
      }
    },
    [hasRider, currentLocation, routeCoordinates, isLiveTracking]
  );

  // When transitioning into live delivery tracking after pickup, snap camera to closer rider POV
  useEffect(() => {
    if (isLiveTracking) {
      setFollowRider(true);
      animateToRiderPov(isFullscreen ? fullMapRef : mapRef);
    }
  }, [isLiveTracking]);

  useEffect(() => {
    if (!followRider) return;
    animateToRiderPov(isFullscreen ? fullMapRef : mapRef);
  }, [
    followRider,
    isFullscreen,
    currentLocation?.lat,
    currentLocation?.lng,
    currentLocation?.heading,
    animateToRiderPov,
  ]);

  const handleRecenter = () => {
    setFollowRider(true);
    animateToRiderPov(isFullscreen ? fullMapRef : mapRef);
  };

  const renderMapContent = (ref: React.RefObject<MapView | null>, containerHeight: number | '100%') => (
    <View style={[styles.mapBox, containerHeight === '100%' ? styles.fullMapBox : { height: containerHeight }]}>
      <MapView
        ref={ref}
        provider={PROVIDER_GOOGLE}
        style={StyleSheet.absoluteFill}
        initialRegion={initialRegion}
        showsUserLocation
        showsMyLocationButton={false}
        showsCompass
        showsTraffic={false}
        onPanDrag={() => {
          if (followRider) setFollowRider(false);
        }}
      >
        {hasShop && (
          <Marker
            coordinate={{ latitude: shopLocation!.lat, longitude: shopLocation!.lng }}
            title={shopName}
            description="Pickup Location"
            pinColor="#2563EB"
          />
        )}

        {additionalShops
          .filter((s) => isValidCoord(s.lat, s.lng))
          .map((s, idx) => (
            <Marker
              key={s.id || `shop-${idx}`}
              coordinate={{ latitude: s.lat, longitude: s.lng }}
              title={s.name || 'Pickup Stop'}
              description="Additional Pickup"
              pinColor="#3B82F6"
            />
          ))}

        {hasDest && (
          <Marker
            coordinate={{ latitude: destinationLocation!.lat, longitude: destinationLocation!.lng }}
            title={customerName}
            description={customerAddress}
            pinColor="#DC2626"
          />
        )}

        {hasRider && (
          <Marker
            coordinate={{ latitude: currentLocation!.lat, longitude: currentLocation!.lng }}
            title="You (Rider)"
            rotation={isValidNum(currentLocation?.heading) ? currentLocation!.heading : 0}
            flat
            tracksViewChanges={false}
            anchor={{ x: 0.5, y: 0.5 }}
          >
            <View style={styles.riderMarker}>
              <Ionicons name="navigate" size={16} color="#FFFFFF" />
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
            {isValidNum(routeDistanceKm) ? `${routeDistanceKm.toFixed(1)} km` : 'Route'}
            {isValidNum(durationMinutes) ? ` • ${Math.round(durationMinutes)} min` : ''}
          </Text>
        </View>

        <View style={styles.actionButtonsRow}>
          {onRefreshRoute && (
            <TouchableOpacity
              style={styles.iconBtn}
              onPress={onRefreshRoute}
              disabled={isLoadingRoute}
              accessibilityLabel="Refresh route"
            >
              <Ionicons
                name="refresh"
                size={18}
                color={isLoadingRoute ? '#9CA3AF' : colors.charcoal}
              />
            </TouchableOpacity>
          )}
          <TouchableOpacity
            style={styles.iconBtn}
            onPress={() => setIsFullscreen((prev) => !prev)}
            accessibilityLabel={isFullscreen ? 'Exit fullscreen map' : 'Fullscreen map'}
          >
            <Ionicons name={isFullscreen ? 'contract' : 'expand'} size={18} color={colors.charcoal} />
          </TouchableOpacity>
        </View>
      </View>

      {/* Recenter Button */}
      <TouchableOpacity
        style={[
          styles.recenterBtn,
          { bottom: isFullscreen ? 24 : recenterBottomOffset },
          followRider && styles.recenterBtnActive,
        ]}
        onPress={handleRecenter}
        accessibilityLabel="Recenter on rider"
      >
        <Ionicons
          name="locate"
          size={20}
          color={followRider ? '#FFFFFF' : colors.charcoal}
        />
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
    color: colors.charcoal,
  },
  actionButtonsRow: {
    flexDirection: 'row',
    gap: 8,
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
  recenterBtnActive: {
    backgroundColor: '#F97316',
  },
  riderMarker: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: '#F97316',
    borderWidth: 2.5,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
  },
});
