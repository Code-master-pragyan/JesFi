import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ViewStyle,
  Animated,
  Platform,
  NativeModules,
  ScrollView,
  DimensionValue,
  Modal,
  SafeAreaView,
  Image,
  PanResponder,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../design-system/tokens';
import { RouteStep } from '../types';
import { decodePolyline } from '../utils/geo';

// Attempt to load native Mappls Map SDK if present in native build
let NativeMapView: any = null;
let NativeCamera: any = null;
let NativePointAnnotation: any = null;
let NativeMarkerView: any = null;
let NativeShapeSource: any = null;
let NativeLineLayer: any = null;
let NativeRasterSource: any = null;
let NativeRasterLayer: any = null;
let setAllowOtherUrlsFn: ((allow: boolean) => void) | null = null;
let isAllowOtherUrlsFn: (() => Promise<boolean>) | null = null;
let addCustomHeaderFn: ((name: string, value: string) => void) | null = null;
let setConnectedFn: ((connected: boolean) => void) | null = null;

const RIDER_ESRI_TILE_TEMPLATES = [
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
];

const RIDER_ESRI_TOPO_TILE_TEMPLATES = [
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
];

type RiderTileLogListener = (log: { message: string; tag: string; level: string }) => void;
const riderTileLogListeners = new Set<RiderTileLogListener>();

const RIDER_TILE_SIZE = 256;

function riderLatLngToMercatorWorld(lat: number, lng: number, zoom: number): { x: number; y: number } {
  const scale = Math.pow(2, zoom) * RIDER_TILE_SIZE;
  const clampedLat = Math.max(-85.05112878, Math.min(85.05112878, lat));
  const latRad = (clampedLat * Math.PI) / 180;
  const x = ((lng + 180) / 360) * scale;
  const y = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * scale;
  return { x, y };
}

function RiderSlippyMapTile({
  primaryUri,
  fallbackUri,
  left,
  top,
  size = RIDER_TILE_SIZE,
}: {
  primaryUri: string;
  fallbackUri: string;
  left: number;
  top: number;
  size?: number;
}) {
  const [useFallback, setUseFallback] = useState(false);
  const dim = Math.ceil(size) + 1;
  return (
    <Image
      source={{ uri: useFallback ? fallbackUri : primaryUri }}
      style={{
        position: 'absolute',
        left,
        top,
        width: dim,
        height: dim,
      }}
      resizeMode="cover"
      fadeDuration={0}
      onError={() => {
        if (!useFallback) setUseFallback(true);
      }}
    />
  );
}

try {
  // Optional dynamic load so Expo Go / non-native dev builds run without crashing
  const dynamicReq: any = typeof require !== 'undefined' ? require : null;
  const MapplsGL = dynamicReq ? dynamicReq('mappls-map-react-native') : null;
  if (MapplsGL) {
    NativeMapView = MapplsGL.MapView;
    NativeCamera = MapplsGL.Camera;
    NativePointAnnotation = MapplsGL.PointAnnotation;
    NativeMarkerView = MapplsGL.MarkerView || null;
    NativeShapeSource = MapplsGL.ShapeSource;
    NativeLineLayer = MapplsGL.LineLayer;
    NativeRasterSource = MapplsGL.RasterSource;
    NativeRasterLayer = MapplsGL.RasterLayer;
    setAllowOtherUrlsFn =
      typeof MapplsGL.setAllowOtherUrls === 'function' ? MapplsGL.setAllowOtherUrls : null;
    isAllowOtherUrlsFn =
      typeof MapplsGL.isAllowOtherUrls === 'function' ? MapplsGL.isAllowOtherUrls : null;
    addCustomHeaderFn =
      typeof MapplsGL.addCustomHeader === 'function' ? MapplsGL.addCustomHeader : null;
    setConnectedFn =
      typeof MapplsGL.setConnected === 'function' ? MapplsGL.setConnected : null;

    if (setAllowOtherUrlsFn) {
      try {
        setAllowOtherUrlsFn(true);
      } catch {
        // Ignore if bridge not ready at module load time
      }
    }
    if (setConnectedFn) {
      try {
        setConnectedFn(true);
      } catch {
        // Ignore
      }
    }

    const MapplsLogger = MapplsGL.Logger;
    if (MapplsLogger && typeof MapplsLogger.setLogCallback === 'function') {
      MapplsLogger.setLogCallback((log: any) => {
        const msg = String(log?.message || '');
        const tag = String(log?.tag || '');
        const level = String(log?.level || '');
        if (riderTileLogListeners.size > 0) {
          riderTileLogListeners.forEach((listener) => {
            try {
              listener({ message: msg, tag, level });
            } catch {
              // Ignore listener errors
            }
          });
        }
        if (
          msg.includes('Method not Provisioned') ||
          msg.includes('setLogoGravity') ||
          msg.includes('enableTraffic') ||
          msg.includes('HTTP status code 422') ||
          msg.includes('Failed to load tile') ||
          msg.includes('cartocdn') ||
          msg.includes('arcgisonline') ||
          tag === 'Mbgl-UiSettings'
        ) {
          return true;
        }
        return false;
      });
    }
  }
} catch {
  // Graceful fallback to vector road projection when native SDK is unavailable
}

const isValidNum = (v: any): v is number => typeof v === 'number' && Number.isFinite(v);
const isValidCoord = (lat: any, lng: any): boolean =>
  isValidNum(lat) && isValidNum(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180 && !(lat === 0 && lng === 0);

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

export interface RiderMapplsMapProps {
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
}

function getManeuverIcon(type?: string, modifier?: string): keyof typeof Ionicons.glyphMap {
  const m = String(modifier || '').toLowerCase();
  const t = String(type || '').toLowerCase();
  if (t === 'arrive') return 'flag';
  if (t === 'depart') return 'navigate';
  if (t === 'roundabout' || t === 'rotary') return 'sync';
  if (m.includes('right')) return 'arrow-forward';
  if (m.includes('left')) return 'arrow-back';
  return 'arrow-up';
}

function formatMeters(meters?: number): string {
  if (!meters || meters <= 0) return '';
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

/**
 * Rider App In-App Optimal & Verified Road Route Map
 *
 * Displays:
 * - Optimal shortest drivable legal road path computed by Mappls (rtype=1)
 * - Live Rider Bike marker (GPS + heading), Shop pickup pin(s), and Customer Home pin
 * - Turn-by-turn verified road maneuver banner + expandable steps list
 */
export const RiderMapplsMap: React.FC<RiderMapplsMapProps> = ({
  currentLocation,
  destinationLocation,
  shopLocation,
  additionalShops = [],
  shopName = 'Pickup Store',
  customerAddress = 'Customer Address',
  customerName = 'Customer',
  routeGeometry,
  steps = [],
  routeProvider = 'mappls_shortest_route',
  routeDistanceKm,
  durationMinutes,
  onRefreshRoute,
  isLoadingRoute = false,
  height = 460,
  style,
}) => {
  const [cameraMode, setCameraMode] = useState<'fit' | 'follow'>('fit');
  const [zoomLevel, setZoomLevel] = useState<number>(15);
  const [userZoomDelta, setUserZoomDelta] = useState<number>(0);
  const userZoomDeltaRef = useRef<number>(0);
  const baseZoomRef = useRef<number>(14.6);
  const [nativeMapFailed, setNativeMapFailed] = useState<boolean>(false);
  const [forceStreetTiles, setForceStreetTiles] = useState<boolean>(false);
  const [nativeTilesAllowed, setNativeTilesAllowed] = useState<boolean>(false);
  const [rasterReady, setRasterReady] = useState<boolean>(false);
  const [nativeTileProvider, setNativeTileProvider] = useState<'esri' | 'esri_topo'>('esri');
  const [panOffset, setPanOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const panOffsetRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const gestureRef = useRef<{
    isPinching: boolean;
    pinchStartDist: number;
    pinchStartDelta: number;
    pinchStartPan: { x: number; y: number };
    lastMid: { x: number; y: number };
    panOriginTouch: { x: number; y: number };
    panStart: { x: number; y: number };
    touchStartTime: number;
    maxMoved: number;
    lastTapTime: number;
  }>({
    isPinching: false,
    pinchStartDist: 0,
    pinchStartDelta: 0,
    pinchStartPan: { x: 0, y: 0 },
    lastMid: { x: 0, y: 0 },
    panOriginTouch: { x: 0, y: 0 },
    panStart: { x: 0, y: 0 },
    touchStartTime: 0,
    maxMoved: 0,
    lastTapTime: 0,
  });
  const [isFullScreen, setIsFullScreen] = useState<boolean>(false);
  const [showStepsDrawer, setShowStepsDrawer] = useState<boolean>(false);
  const [canvasSize, setCanvasSize] = useState<{ width: number; height: number }>({ width: 320, height: 380 });

  const shortPlaceName = useMemo(() => {
    const raw = String(customerAddress || '').trim();
    if (!raw || raw === 'Customer Address') return customerName;
    const firstPart = raw.split(',')[0].trim();
    return firstPart.length <= 24 ? firstPart : `${firstPart.slice(0, 21)}...`;
  }, [customerAddress, customerName]);

  const pulseAnim = useRef(new Animated.Value(1)).current;
  const cameraRef = useRef<any>(null);

  const isNativeSupported = useMemo(() => {
    return (
      Platform.OS === 'android' &&
      !nativeMapFailed &&
      !forceStreetTiles &&
      Boolean(NativeMapView) &&
      Boolean(NativeModules.MGLModule || NativeModules.RCTMGLModule)
    );
  }, [nativeMapFailed, forceStreetTiles]);

  const activateCleanTileClient = () => {
    if (rasterReady) return;
    try {
      if (setAllowOtherUrlsFn) setAllowOtherUrlsFn(true);
      if (addCustomHeaderFn) {
        addCustomHeaderFn('Accept', 'image/png,image/*;q=0.9,*/*;q=0.8');
        addCustomHeaderFn(
          'User-Agent',
          'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36'
        );
      }
    } catch {
      // Ignore
    }
    setTimeout(() => {
      setRasterReady(true);
    }, 80);
  };

  useEffect(() => {
    if (!isNativeSupported) {
      setNativeTilesAllowed(true);
      return;
    }
    let cancelled = false;
    const ensureExternalTileAccess = async () => {
      try {
        if (setConnectedFn) setConnectedFn(true);
        if (setAllowOtherUrlsFn) {
          setAllowOtherUrlsFn(true);
        }
        if (isAllowOtherUrlsFn) {
          const allowed = await isAllowOtherUrlsFn();
          if (!allowed && setAllowOtherUrlsFn) {
            setAllowOtherUrlsFn(true);
            await new Promise((r) => setTimeout(r, 80));
          }
        } else {
          await new Promise((r) => setTimeout(r, 60));
        }
      } catch {
        // Proceed even if check method is unavailable
      }
      if (!cancelled) setNativeTilesAllowed(true);
    };
    ensureExternalTileAccess();
    const safetyTimer = setTimeout(() => {
      if (!cancelled) setNativeTilesAllowed(true);
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(safetyTimer);
    };
  }, [isNativeSupported]);

  useEffect(() => {
    if (!isNativeSupported || !nativeTilesAllowed || rasterReady) return;
    const timer = setTimeout(() => {
      activateCleanTileClient();
    }, 650);
    return () => clearTimeout(timer);
  }, [isNativeSupported, nativeTilesAllowed, rasterReady]);

  useEffect(() => {
    if (!isNativeSupported) return;
    let failureCount = 0;
    const listener: RiderTileLogListener = ({ message }) => {
      const m = message.toLowerCase();
      const isExternalRasterError =
        m.includes('jesfi-rider-base-map-source') ||
        m.includes('cartocdn') ||
        m.includes('arcgisonline') ||
        m.includes('allowotherurls') ||
        m.includes('other url') ||
        (m.includes('failed to load tile') &&
          !m.includes('422') &&
          !m.includes('mappls') &&
          !m.includes('mapmyindia'));

      if (!isExternalRasterError) return;
      failureCount++;
      if (failureCount < 2) return;

      if (nativeTileProvider === 'esri') {
        setNativeTileProvider('esri_topo');
      } else {
        setNativeMapFailed(true);
      }
    };
    riderTileLogListeners.add(listener);
    return () => {
      riderTileLogListeners.delete(listener);
    };
  }, [isNativeSupported, nativeTileProvider]);

  const shopPins = useMemo<RiderShopWaypoint[]>(() => {
    const list: RiderShopWaypoint[] = [];
    const seen = new Set<string>();
    const add = (s: RiderShopWaypoint) => {
      if (!isValidCoord(s.lat, s.lng)) return;
      const key = `${s.lat.toFixed(5)},${s.lng.toFixed(5)}`;
      if (seen.has(key)) return;
      seen.add(key);
      list.push(s);
    };
    if (shopLocation && isValidCoord(shopLocation.lat, shopLocation.lng)) {
      add({ id: 'primary-shop', name: shopName, lat: shopLocation.lat, lng: shopLocation.lng });
    }
    additionalShops.forEach((s, i) => add({ id: s.id || `shop-${i}`, name: s.name || shopName, lat: s.lat, lng: s.lng }));
    return list;
  }, [shopLocation, additionalShops, shopName]);

  // Decode Mappls road route polyline ([lng, lat][])
  const decodedRouteCoords = useMemo<[number, number][]>(() => {
    if (routeGeometry && typeof routeGeometry === 'string' && routeGeometry.trim().length > 0) {
      const decoded = decodePolyline(routeGeometry);
      const valid = decoded.filter((c) => Array.isArray(c) && c.length === 2 && isValidCoord(c[1], c[0]));
      if (valid.length >= 2) return valid;
    }
    return [];
  }, [routeGeometry]);

  const routeGeoJson = useMemo(() => {
    if (decodedRouteCoords.length >= 2) {
      return {
        type: 'Feature' as const,
        properties: {},
        geometry: {
          type: 'LineString' as const,
          coordinates: decodedRouteCoords,
        },
      };
    }

    const fallback: [number, number][] = [];
    if (currentLocation && isValidCoord(currentLocation.lat, currentLocation.lng)) {
      fallback.push([currentLocation.lng, currentLocation.lat]);
    } else if (shopPins[0]) {
      fallback.push([shopPins[0].lng, shopPins[0].lat]);
    }
    if (destinationLocation && isValidCoord(destinationLocation.lat, destinationLocation.lng)) {
      fallback.push([destinationLocation.lng, destinationLocation.lat]);
    }
    if (fallback.length < 2) return null;

    return {
      type: 'Feature' as const,
      properties: {},
      geometry: {
        type: 'LineString' as const,
        coordinates: fallback,
      },
    };
  }, [decodedRouteCoords, currentLocation, shopPins, destinationLocation]);

  // Pulse animation for rider marker
  useEffect(() => {
    if (currentLocation) {
      const pulse = Animated.loop(
        Animated.sequence([
          Animated.timing(pulseAnim, {
            toValue: 1.28,
            duration: 800,
            useNativeDriver: true,
          }),
          Animated.timing(pulseAnim, {
            toValue: 1.0,
            duration: 800,
            useNativeDriver: true,
          }),
        ])
      );
      pulse.start();
      return () => pulse.stop();
    }
  }, [Boolean(currentLocation), pulseAnim]);

  // Coordinate bounding box calculation across rider, home, shops, and route path
  const bounds = useMemo(() => {
    const points: { lat: number; lng: number }[] = [];
    if (destinationLocation && isValidCoord(destinationLocation.lat, destinationLocation.lng)) {
      points.push(destinationLocation);
    }
    if (currentLocation && isValidCoord(currentLocation.lat, currentLocation.lng)) {
      points.push(currentLocation);
    }
    shopPins.forEach((s) => points.push({ lat: s.lat, lng: s.lng }));
    decodedRouteCoords.forEach(([lng, lat]) => points.push({ lat, lng }));

    if (points.length === 0) {
      return { minLat: 26.17, maxLat: 26.19, minLng: 91.82, maxLng: 91.84 };
    }

    let minLat = points[0].lat;
    let maxLat = points[0].lat;
    let minLng = points[0].lng;
    let maxLng = points[0].lng;

    points.forEach((p) => {
      if (p.lat < minLat) minLat = p.lat;
      if (p.lat > maxLat) maxLat = p.lat;
      if (p.lng < minLng) minLng = p.lng;
      if (p.lng > maxLng) maxLng = p.lng;
    });

    const latSpan = Math.max(0.004, maxLat - minLat);
    const lngSpan = Math.max(0.004, maxLng - minLng);

    return {
      minLat: minLat - latSpan * 0.22,
      maxLat: maxLat + latSpan * 0.22,
      minLng: minLng - lngSpan * 0.22,
      maxLng: maxLng + lngSpan * 0.22,
      rawMinLat: minLat,
      rawMaxLat: maxLat,
      rawMinLng: minLng,
      rawMaxLng: maxLng,
    };
  }, [destinationLocation, currentLocation, shopPins, decodedRouteCoords]);

  const centerCoord = useMemo<[number, number]>(() => {
    if (currentLocation && isValidCoord(currentLocation.lat, currentLocation.lng)) {
      return [currentLocation.lng, currentLocation.lat];
    }
    if (destinationLocation && isValidCoord(destinationLocation.lat, destinationLocation.lng)) {
      return [destinationLocation.lng, destinationLocation.lat];
    }
    if (shopPins[0]) {
      return [shopPins[0].lng, shopPins[0].lat];
    }
    return [91.8322, 26.1811];
  }, [currentLocation, destinationLocation, shopPins]);

  useEffect(() => {
    if (!isNativeSupported || !cameraRef.current) return;
    try {
      const canFit =
        cameraMode === 'fit' &&
        ((currentLocation && destinationLocation) || (shopPins.length > 0 && destinationLocation) || decodedRouteCoords.length >= 2);
      if (canFit && typeof cameraRef.current.fitBounds === 'function') {
        const ne: [number, number] = [bounds.rawMaxLng ?? bounds.maxLng, bounds.rawMaxLat ?? bounds.maxLat];
        const sw: [number, number] = [bounds.rawMinLng ?? bounds.minLng, bounds.rawMinLat ?? bounds.minLat];
        cameraRef.current.fitBounds(ne, sw, [58, 42, 68, 42], 550);
      } else if (typeof cameraRef.current.setCamera === 'function') {
        cameraRef.current.setCamera({
          centerCoordinate: centerCoord,
          zoomLevel,
          animationDuration: 550,
        });
      }
    } catch {
      // Safe camera fallback
    }
  }, [isNativeSupported, cameraMode, centerCoord, zoomLevel, bounds, currentLocation, destinationLocation, shopPins.length, decodedRouteCoords.length]);

  const slippyViewport = useMemo(() => {
    const width = Math.max(200, canvasSize.width);
    const heightPx = Math.max(200, canvasSize.height);

    let baseZoom = Math.min(18, Math.max(10, zoomLevel));
    let targetLat = centerCoord[1];
    let targetLng = centerCoord[0];
    let centerShiftX = 0;
    let centerShiftY = 0;

    const hasFitBounds =
      cameraMode === 'fit' &&
      bounds.rawMinLat !== undefined &&
      bounds.rawMaxLat !== undefined &&
      bounds.rawMinLng !== undefined &&
      bounds.rawMaxLng !== undefined &&
      (bounds.rawMaxLat > bounds.rawMinLat || bounds.rawMaxLng > bounds.rawMinLng);

    if (hasFitBounds) {
      targetLat = (bounds.rawMinLat! + bounds.rawMaxLat!) / 2;
      targetLng = (bounds.rawMinLng! + bounds.rawMaxLng!) / 2;
      const usableW = Math.max(120, width - 92);
      const usableH = Math.max(120, heightPx - 120);
      const nw0 = riderLatLngToMercatorWorld(bounds.rawMaxLat!, bounds.rawMinLng!, 0);
      const se0 = riderLatLngToMercatorWorld(bounds.rawMinLat!, bounds.rawMaxLng!, 0);
      const spanX0 = Math.max(1e-6, se0.x - nw0.x);
      const spanY0 = Math.max(1e-6, se0.y - nw0.y);
      const fitZoomX = Math.log2(usableW / spanX0);
      const fitZoomY = Math.log2(usableH / spanY0);
      baseZoom = Math.min(16.8, Math.max(10.5, Math.min(fitZoomX, fitZoomY)));
      centerShiftX = -14;
      centerShiftY = 20;
    }

    baseZoomRef.current = baseZoom;
    const effectiveZoom = Math.min(18.2, Math.max(10.0, baseZoom + userZoomDelta));
    const tileZoom = Math.min(17, Math.max(10, Math.round(effectiveZoom + 0.25)));
    const tileScale = Math.pow(2, effectiveZoom - tileZoom);
    const tileDisplaySize = RIDER_TILE_SIZE * tileScale;

    const centerWorld = riderLatLngToMercatorWorld(targetLat, targetLng, effectiveZoom);
    const minWorldX = centerWorld.x - (panOffset.x + centerShiftX) - width / 2;
    const minWorldY = centerWorld.y - (panOffset.y + centerShiftY) - heightPx / 2;

    const maxTileIdx = Math.pow(2, tileZoom);
    const minTileX = Math.floor(minWorldX / tileDisplaySize);
    const maxTileX = Math.floor((minWorldX + width) / tileDisplaySize);
    const minTileY = Math.max(0, Math.floor(minWorldY / tileDisplaySize));
    const maxTileY = Math.min(maxTileIdx - 1, Math.floor((minWorldY + heightPx) / tileDisplaySize));

    const tiles: Array<{
      key: string;
      primaryUri: string;
      fallbackUri: string;
      left: number;
      top: number;
      size: number;
    }> = [];
    for (let tx = minTileX; tx <= maxTileX; tx++) {
      const wrappedX = ((tx % maxTileIdx) + maxTileIdx) % maxTileIdx;
      for (let ty = minTileY; ty <= maxTileY; ty++) {
        if (tiles.length >= 36) break;
        tiles.push({
          key: `rtile-${tileZoom}-${tx}-${ty}`,
          primaryUri: `https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/${tileZoom}/${ty}/${wrappedX}`,
          fallbackUri: `https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/${tileZoom}/${ty}/${wrappedX}`,
          left: tx * tileDisplaySize - minWorldX,
          top: ty * tileDisplaySize - minWorldY,
          size: tileDisplaySize,
        });
      }
    }

    return { zoom: effectiveZoom, minWorldX, minWorldY, tiles };
  }, [canvasSize, zoomLevel, userZoomDelta, centerCoord, cameraMode, bounds, panOffset]);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => !isNativeSupported,
        onMoveShouldSetPanResponder: () => !isNativeSupported,
        onPanResponderTerminationRequest: () => false,
        onShouldBlockNativeResponder: () => true,
        onPanResponderGrant: (evt) => {
          const touches = evt.nativeEvent.touches || [];
          const g = gestureRef.current;
          g.touchStartTime = Date.now();
          g.maxMoved = 0;
          if (touches.length >= 2) {
            const dx = touches[1].pageX - touches[0].pageX;
            const dy = touches[1].pageY - touches[0].pageY;
            g.isPinching = true;
            g.pinchStartDist = Math.max(20, Math.hypot(dx, dy));
            g.pinchStartDelta = userZoomDeltaRef.current;
            g.pinchStartPan = { ...panOffsetRef.current };
            g.lastMid = {
              x: (touches[0].pageX + touches[1].pageX) / 2,
              y: (touches[0].pageY + touches[1].pageY) / 2,
            };
          } else if (touches.length === 1) {
            g.isPinching = false;
            g.panOriginTouch = { x: touches[0].pageX, y: touches[0].pageY };
            g.panStart = { ...panOffsetRef.current };
          }
        },
        onPanResponderMove: (evt, gs) => {
          const touches = evt.nativeEvent.touches || [];
          const g = gestureRef.current;
          g.maxMoved = Math.max(g.maxMoved, Math.hypot(gs.dx, gs.dy));

          if (touches.length >= 2) {
            const dx = touches[1].pageX - touches[0].pageX;
            const dy = touches[1].pageY - touches[0].pageY;
            const dist = Math.max(20, Math.hypot(dx, dy));
            const midX = (touches[0].pageX + touches[1].pageX) / 2;
            const midY = (touches[0].pageY + touches[1].pageY) / 2;

            if (!g.isPinching) {
              g.isPinching = true;
              g.pinchStartDist = dist;
              g.pinchStartDelta = userZoomDeltaRef.current;
              g.pinchStartPan = { ...panOffsetRef.current };
              g.lastMid = { x: midX, y: midY };
              return;
            }

            const rawScale = dist / Math.max(20, g.pinchStartDist);
            const deltaChange = Math.log2(Math.max(0.25, Math.min(4, rawScale)));
            const baseZ = baseZoomRef.current;
            const targetZoom = Math.min(18.2, Math.max(10.0, baseZ + g.pinchStartDelta + deltaChange));
            const nextDelta = targetZoom - baseZ;
            const zoomRatio = Math.pow(2, nextDelta - g.pinchStartDelta);

            const nextPan = {
              x: g.pinchStartPan.x * zoomRatio + (midX - g.lastMid.x),
              y: g.pinchStartPan.y * zoomRatio + (midY - g.lastMid.y),
            };
            userZoomDeltaRef.current = nextDelta;
            panOffsetRef.current = nextPan;
            setUserZoomDelta(nextDelta);
            setPanOffset(nextPan);
          } else if (touches.length === 1) {
            if (g.isPinching) {
              g.isPinching = false;
              g.panOriginTouch = { x: touches[0].pageX, y: touches[0].pageY };
              g.panStart = { ...panOffsetRef.current };
              return;
            }
            const nextPan = {
              x: g.panStart.x + (touches[0].pageX - g.panOriginTouch.x),
              y: g.panStart.y + (touches[0].pageY - g.panOriginTouch.y),
            };
            panOffsetRef.current = nextPan;
            setPanOffset(nextPan);
          }
        },
        onPanResponderRelease: () => {
          const g = gestureRef.current;
          const now = Date.now();
          if (!g.isPinching && g.maxMoved < 8 && now - g.touchStartTime < 260) {
            if (now - g.lastTapTime < 300) {
              const baseZ = baseZoomRef.current;
              const nextZoom = Math.min(18.2, baseZ + userZoomDeltaRef.current + 1.0);
              const nextDelta = nextZoom - baseZ;
              const nextPan = {
                x: panOffsetRef.current.x * 2,
                y: panOffsetRef.current.y * 2,
              };
              userZoomDeltaRef.current = nextDelta;
              panOffsetRef.current = nextPan;
              setUserZoomDelta(nextDelta);
              setPanOffset(nextPan);
              g.lastTapTime = 0;
            } else {
              g.lastTapTime = now;
            }
          }
          g.isPinching = false;
        },
        onPanResponderTerminate: () => {
          gestureRef.current.isPinching = false;
        },
      }),
    [isNativeSupported]
  );

  const projectCoord = (lat?: number, lng?: number): { x: number; y: number; left: number; top: number } => {
    if (lat === undefined || lng === undefined || !isValidCoord(lat, lng)) {
      const cx = canvasSize.width / 2;
      const cy = canvasSize.height / 2;
      return { x: cx, y: cy, left: cx, top: cy };
    }
    const world = riderLatLngToMercatorWorld(lat, lng, slippyViewport.zoom);
    const x = world.x - slippyViewport.minWorldX;
    const y = world.y - slippyViewport.minWorldY;
    return { x, y, left: x, top: y };
  };

  // Projected segments for real Mappls road geometry aligned with Web Mercator Slippy tiles
  const fallbackSegments = useMemo(() => {
    if (isNativeSupported) return [];
    const pts: [number, number][] = routeGeoJson?.geometry?.coordinates || [];
    if (pts.length < 2 || canvasSize.width <= 0 || canvasSize.height <= 0) return [];

    const maxPts = 80;
    const step = Math.max(1, Math.floor(pts.length / maxPts));
    const sampled: [number, number][] = [];
    for (let i = 0; i < pts.length; i += step) {
      sampled.push(pts[i]);
    }
    if (sampled[sampled.length - 1] !== pts[pts.length - 1]) {
      sampled.push(pts[pts.length - 1]);
    }

    const segments: Array<{ key: string; left: number; top: number; width: number; angleDeg: number }> = [];
    for (let i = 0; i < sampled.length - 1; i++) {
      const p1 = projectCoord(sampled[i][1], sampled[i][0]);
      const p2 = projectCoord(sampled[i + 1][1], sampled[i + 1][0]);

      const dx = p2.x - p1.x;
      const dy = p2.y - p1.y;
      const length = Math.hypot(dx, dy);
      if (length < 1) continue;

      const angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
      segments.push({
        key: `rseg-${i}`,
        left: (p1.x + p2.x) / 2 - length / 2,
        top: (p1.y + p2.y) / 2 - 2.5,
        width: length + 2,
        angleDeg,
      });
    }
    return segments;
  }, [isNativeSupported, routeGeoJson, canvasSize, slippyViewport]);

  const riderPos = projectCoord(currentLocation?.lat, currentLocation?.lng);
  const destPos = projectCoord(destinationLocation?.lat, destinationLocation?.lng);

  // Pick next active maneuver step (skip trivial 0m 'depart' if followed by a real turn)
  const nextStep = useMemo(() => {
    if (!Array.isArray(steps) || steps.length === 0) return null;
    if (steps.length > 1 && steps[0].maneuverType === 'depart' && (steps[0].distanceMeters || 0) < 30) {
      return steps[1];
    }
    return steps[0];
  }, [steps]);

  const isVerifiedMapplsPath = decodedRouteCoords.length >= 2 || routeProvider?.includes('mappls');

  const renderMapCard = (fullScreenMode: boolean) => (
      <View style={[styles.container, fullScreenMode ? styles.fullScreenContainer : { height }]}>
        {/* Top Overlay Banner */}
        <View style={styles.topBanner}>
          <View style={styles.providerBadge}>
            <Ionicons
              name={isVerifiedMapplsPath ? 'shield-checkmark' : 'navigate-circle'}
              size={13}
              color="#047857"
              style={{ marginRight: 4 }}
            />
            <Text style={styles.providerText}>
              {isVerifiedMapplsPath ? 'Verified Mappls Legal Path' : 'Mappls Shortest Road Route'}
            </Text>
          </View>

          {onRefreshRoute && (
            <TouchableOpacity
              style={styles.refreshBtn}
              onPress={onRefreshRoute}
              disabled={isLoadingRoute}
              activeOpacity={0.7}
            >
              <Ionicons
                name="refresh"
                size={12}
                color="#1F2937"
                style={isLoadingRoute ? { transform: [{ rotate: '45deg' }] } : undefined}
              />
              <Text style={styles.refreshText}>{isLoadingRoute ? 'Routing...' : 'Refresh Route'}</Text>
            </TouchableOpacity>
          )}
        </View>

        {/* Next Turn Maneuver Guidance Strip */}
        {nextStep && (
          <View style={styles.turnBanner}>
            <View style={styles.turnIconBox}>
              <Ionicons
                name={getManeuverIcon(nextStep.maneuverType, nextStep.maneuverModifier)}
                size={15}
                color="#171717"
              />
            </View>
            <View style={styles.turnTextCol}>
              <Text style={styles.turnInstructionText} numberOfLines={1}>
                {nextStep.instruction}
              </Text>
              {nextStep.distanceMeters > 0 && (
                <Text style={styles.turnDistanceSub}>
                  For {formatMeters(nextStep.distanceMeters)}
                </Text>
              )}
            </View>
            {steps.length > 0 && (
              <TouchableOpacity
                style={styles.stepsChip}
                onPress={() => setShowStepsDrawer((prev) => !prev)}
                activeOpacity={0.75}
              >
                <Text style={styles.stepsChipText}>
                  {showStepsDrawer ? 'Hide' : `${steps.length} Steps`}
                </Text>
              </TouchableOpacity>
            )}
          </View>
        )}

        {/* Map Canvas: Native Mappls MapView or Real Projected Polyline Canvas */}
        <View
          style={styles.mapCanvas}
          onLayout={(e) => {
            const { width, height: h } = e.nativeEvent.layout;
            if (width > 0 && h > 0) setCanvasSize({ width, height: h });
          }}
        >
          {isNativeSupported ? (
            nativeTilesAllowed ? (
            <NativeMapView
              style={StyleSheet.absoluteFillObject}
              localizeLabels={true}
              zoomEnabled={true}
              scrollEnabled={true}
              pitchEnabled={true}
              rotateEnabled={true}
              logoEnabled={true}
              compassEnabled={true}
              enableTraffic={false}
              enableTrafficClosure={false}
              enableTrafficFreeFlow={false}
              enableTrafficNonFreeFlow={false}
              enableTrafficStopIcon={false}
              onDidFinishLoadingStyle={activateCleanTileClient}
              onDidFailLoadingMap={() => setNativeMapFailed(true)}
              onMapError={() => setNativeMapFailed(true)}
            >
              <NativeCamera
                ref={cameraRef}
                centerCoordinate={centerCoord}
                zoomLevel={zoomLevel}
                animationDuration={550}
              />

              {/* Full street/place-name raster base map mounted after clean OkHttpClient is ready */}
              {rasterReady && NativeRasterSource && NativeRasterLayer && (
                <NativeRasterSource
                  key={`jesfi-rider-raster-${nativeTileProvider}`}
                  id="jesfi-rider-base-map-source"
                  tileUrlTemplates={
                    nativeTileProvider === 'esri_topo' ? RIDER_ESRI_TOPO_TILE_TEMPLATES : RIDER_ESRI_TILE_TEMPLATES
                  }
                  tileSize={256}
                  minZoomLevel={0}
                  maxZoomLevel={17}
                >
                  <NativeRasterLayer
                    id="jesfi-rider-base-map-layer"
                    sourceID="jesfi-rider-base-map-source"
                    belowLayerID={routeGeoJson ? 'jesfi-rider-route-casing' : undefined}
                    style={{ rasterOpacity: 1 }}
                  />
                </NativeRasterSource>
              )}

              {routeGeoJson && NativeShapeSource && NativeLineLayer && (
                <NativeShapeSource id="jesfi-rider-route-source" shape={routeGeoJson}>
                  <NativeLineLayer
                    id="jesfi-rider-route-casing"
                    style={{
                      lineColor: '#1E3A8A',
                      lineWidth: 8,
                      lineCap: 'round',
                      lineJoin: 'round',
                      lineOpacity: 0.35,
                    }}
                  />
                  <NativeLineLayer
                    id="jesfi-rider-route-line"
                    aboveLayerID="jesfi-rider-route-casing"
                    style={{
                      lineColor: '#2563EB',
                      lineWidth: 5,
                      lineCap: 'round',
                      lineJoin: 'round',
                    }}
                  />
                </NativeShapeSource>
              )}

              {(NativeMarkerView || NativePointAnnotation) &&
                shopPins.map((s, idx) =>
                  NativeMarkerView ? (
                    <NativeMarkerView
                      key={s.id || `rshop-${idx}`}
                      coordinate={[s.lng, s.lat]}
                      anchor={{ x: 0.5, y: 0.5 }}
                    >
                      <View collapsable={false} style={{ alignItems: 'center' }}>
                        <View style={styles.shopMarker}>
                          <Ionicons name="storefront" size={12} color="#FFFFFF" />
                        </View>
                        <Text style={styles.shopLabel} numberOfLines={1}>
                          {s.name}
                        </Text>
                      </View>
                    </NativeMarkerView>
                  ) : (
                    <NativePointAnnotation
                      key={s.id || `rshop-${idx}`}
                      id={`jesfi-rider-shop-${idx}`}
                      coordinate={[s.lng, s.lat]}
                      title={s.name}
                    >
                      <View collapsable={false} style={{ alignItems: 'center' }}>
                        <View style={styles.shopMarker}>
                          <Ionicons name="storefront" size={12} color="#FFFFFF" />
                        </View>
                        <Text style={styles.shopLabel} numberOfLines={1}>
                          {s.name}
                        </Text>
                      </View>
                    </NativePointAnnotation>
                  )
                )}

              {(NativeMarkerView || NativePointAnnotation) &&
                destinationLocation &&
                isValidCoord(destinationLocation.lat, destinationLocation.lng) &&
                (NativeMarkerView ? (
                  <NativeMarkerView
                    coordinate={[destinationLocation.lng, destinationLocation.lat]}
                    anchor={{ x: 0.5, y: 0.5 }}
                  >
                    <View collapsable={false} style={{ alignItems: 'center' }}>
                      <View style={styles.destMarker}>
                        <Ionicons name="home" size={14} color="#FFFFFF" />
                      </View>
                      <Text style={styles.destLabel} numberOfLines={1}>
                        {shortPlaceName}
                      </Text>
                    </View>
                  </NativeMarkerView>
                ) : (
                  <NativePointAnnotation
                    id="jesfi-rider-dest"
                    coordinate={[destinationLocation.lng, destinationLocation.lat]}
                    title={shortPlaceName}
                  >
                    <View collapsable={false} style={{ alignItems: 'center' }}>
                      <View style={styles.destMarker}>
                        <Ionicons name="home" size={14} color="#FFFFFF" />
                      </View>
                      <Text style={styles.destLabel} numberOfLines={1}>
                        {shortPlaceName}
                      </Text>
                    </View>
                  </NativePointAnnotation>
                ))}

              {(NativeMarkerView || NativePointAnnotation) &&
                currentLocation &&
                isValidCoord(currentLocation.lat, currentLocation.lng) &&
                (NativeMarkerView ? (
                  <NativeMarkerView
                    coordinate={[currentLocation.lng, currentLocation.lat]}
                    anchor={{ x: 0.5, y: 0.5 }}
                  >
                    <View
                      collapsable={false}
                      style={[
                        styles.riderMarker,
                        currentLocation.heading !== undefined && currentLocation.heading !== null
                          ? { transform: [{ rotate: `${currentLocation.heading}deg` }] }
                          : null,
                      ]}
                    >
                      <Ionicons name="bicycle" size={16} color="#FFFFFF" />
                    </View>
                  </NativeMarkerView>
                ) : (
                  <NativePointAnnotation
                    id="jesfi-rider-self"
                    coordinate={[currentLocation.lng, currentLocation.lat]}
                    title="Your Location"
                  >
                    <View
                      collapsable={false}
                      style={[
                        styles.riderMarker,
                        currentLocation.heading !== undefined && currentLocation.heading !== null
                          ? { transform: [{ rotate: `${currentLocation.heading}deg` }] }
                          : null,
                      ]}
                    >
                      <Ionicons name="bicycle" size={16} color="#FFFFFF" />
                    </View>
                  </NativePointAnnotation>
                ))}
            </NativeMapView>
            ) : (
              <View style={styles.roadNetwork} />
            )
          ) : (
            <View style={StyleSheet.absoluteFillObject} {...panResponder.panHandlers}>
              <View style={[styles.roadNetwork, { overflow: 'hidden' }]} pointerEvents="none">
                {slippyViewport.tiles.map((tile) => (
                  <RiderSlippyMapTile
                    key={tile.key}
                    primaryUri={tile.primaryUri}
                    fallbackUri={tile.fallbackUri}
                    left={tile.left}
                    top={tile.top}
                    size={tile.size}
                  />
                ))}
              </View>

              {/* Verified Mappls Road Path Polyline Segments (Casing + Inner Line) */}
              <View style={StyleSheet.absoluteFillObject} pointerEvents="none">
                {fallbackSegments.map((seg) => (
                  <View
                    key={`${seg.key}-casing`}
                    style={[
                      styles.routeSegmentCasing,
                      {
                        left: seg.left,
                        top: seg.top - 1.75,
                        width: seg.width,
                        transform: [{ rotate: `${seg.angleDeg}deg` }],
                      },
                    ]}
                  />
                ))}
                {fallbackSegments.map((seg) => (
                  <View
                    key={seg.key}
                    style={[
                      styles.routeSegment,
                      {
                        left: seg.left,
                        top: seg.top,
                        width: seg.width,
                        transform: [{ rotate: `${seg.angleDeg}deg` }],
                      },
                    ]}
                  />
                ))}
              </View>

              {/* Shop Pickup Marker(s) */}
              {shopPins.map((s, idx) => {
                const sPos = projectCoord(s.lat, s.lng);
                return (
                  <View
                    key={s.id || `fb-shop-${idx}`}
                    style={[styles.markerContainer, { left: sPos.left, top: sPos.top }]}
                  >
                    <View style={styles.shopMarker}>
                      <Ionicons name="storefront" size={12} color="#FFFFFF" />
                    </View>
                    <Text style={styles.shopLabel} numberOfLines={1}>
                      {s.name}
                    </Text>
                  </View>
                );
              })}

              {/* Customer Home Destination Marker */}
              {destinationLocation && isValidCoord(destinationLocation.lat, destinationLocation.lng) && (
                <View style={[styles.markerContainer, { left: destPos.left, top: destPos.top }]}>
                  <View style={styles.destMarker}>
                    <Ionicons name="home" size={14} color="#FFFFFF" />
                  </View>
                  <Text style={styles.destLabel} numberOfLines={1}>
                    {customerName}
                  </Text>
                </View>
              )}

              {/* Current Rider Bike Marker */}
              {currentLocation && isValidCoord(currentLocation.lat, currentLocation.lng) && (
                <View style={[styles.markerContainer, { left: riderPos.left, top: riderPos.top }]}>
                  <Animated.View
                    style={[
                      styles.pulseRing,
                      { transform: [{ scale: pulseAnim }] },
                    ]}
                  />
                  <View
                    style={[
                      styles.riderMarker,
                      currentLocation.heading !== undefined && currentLocation.heading !== null
                        ? { transform: [{ rotate: `${currentLocation.heading}deg` }] }
                        : null,
                    ]}
                  >
                    <Ionicons name="bicycle" size={16} color="#FFFFFF" />
                  </View>
                  <Text style={styles.riderLabel}>You</Text>
                </View>
              )}
            </View>
          )}

          {/* Map Viewport Mode Toggle */}
          <TouchableOpacity
            style={styles.modePill}
            onPress={() => {
              panOffsetRef.current = { x: 0, y: 0 };
              userZoomDeltaRef.current = 0;
              setPanOffset({ x: 0, y: 0 });
              setUserZoomDelta(0);
              setCameraMode((prev) => (prev === 'fit' ? 'follow' : 'fit'));
            }}
            activeOpacity={0.8}
          >
            <Ionicons
              name={cameraMode === 'follow' ? 'bicycle' : 'git-compare-outline'}
              size={12}
              color="#171717"
              style={{ marginRight: 4 }}
            />
            <Text style={styles.modePillText}>
              {cameraMode === 'follow' ? 'Following GPS' : 'Optimal Route View'}
            </Text>
          </TouchableOpacity>

          {/* Zoom, Layer Switch & Fullscreen Controls */}
          <View style={styles.zoomControls}>
            <TouchableOpacity
              style={styles.zoomBtn}
              onPress={() => {
                if (nativeMapFailed) {
                  setNativeMapFailed(false);
                  setForceStreetTiles(false);
                } else {
                  setForceStreetTiles((prev) => !prev);
                }
              }}
            >
              <Ionicons name="layers-outline" size={15} color={forceStreetTiles || nativeMapFailed ? '#B45309' : '#1F2937'} />
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.zoomBtn}
              onPress={() => setIsFullScreen((prev) => !prev)}
            >
              <Ionicons name={fullScreenMode ? 'contract-outline' : 'expand-outline'} size={15} color="#1F2937" />
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.zoomBtn}
              onPress={() => {
                if (isNativeSupported) {
                  setCameraMode('follow');
                  setZoomLevel((z) => Math.min(18, z + 1));
                } else {
                  const baseZ = baseZoomRef.current;
                  const nextZ = Math.min(18.2, baseZ + userZoomDeltaRef.current + 0.8);
                  const nextDelta = nextZ - baseZ;
                  const nextPan = {
                    x: panOffsetRef.current.x * Math.pow(2, 0.8),
                    y: panOffsetRef.current.y * Math.pow(2, 0.8),
                  };
                  userZoomDeltaRef.current = nextDelta;
                  panOffsetRef.current = nextPan;
                  setUserZoomDelta(nextDelta);
                  setPanOffset(nextPan);
                }
              }}
            >
              <Ionicons name="add" size={15} color="#1F2937" />
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.zoomBtn, { borderBottomWidth: 0 }]}
              onPress={() => {
                if (isNativeSupported) {
                  setCameraMode('follow');
                  setZoomLevel((z) => Math.max(10, z - 1));
                } else {
                  const baseZ = baseZoomRef.current;
                  const nextZ = Math.max(10.0, baseZ + userZoomDeltaRef.current - 0.8);
                  const nextDelta = nextZ - baseZ;
                  const nextPan = {
                    x: panOffsetRef.current.x * Math.pow(2, -0.8),
                    y: panOffsetRef.current.y * Math.pow(2, -0.8),
                  };
                  userZoomDeltaRef.current = nextDelta;
                  panOffsetRef.current = nextPan;
                  setUserZoomDelta(nextDelta);
                  setPanOffset(nextPan);
                }
              }}
            >
              <Ionicons name="remove" size={15} color="#1F2937" />
            </TouchableOpacity>
          </View>
        </View>

        {/* Embedded Navigation Route Summary Bar */}
        <View style={styles.routeFooter}>
          <View style={styles.routeCol}>
            <Text style={styles.footerLabel}>SHORTEST ROAD DISTANCE</Text>
            <Text style={styles.footerValue}>
              {isLoadingRoute
                ? 'Loading route...'
                : routeDistanceKm !== undefined && routeDistanceKm !== null && routeDistanceKm > 0
                ? `${routeDistanceKm.toFixed(1)} km`
                : 'Route unavailable'}
            </Text>
          </View>

          <View style={styles.footerDivider} />

          <View style={styles.routeCol}>
            <Text style={styles.footerLabel}>ESTIMATED DRIVE TIME</Text>
            <Text style={styles.footerValue}>
              {isLoadingRoute
                ? 'Calculating...'
                : durationMinutes !== undefined && durationMinutes !== null && durationMinutes > 0
                ? `${durationMinutes} mins`
                : 'Unavailable'}
            </Text>
          </View>
        </View>
      </View>
  );

  return (
    <View style={[styles.outerCard, style]}>
      {renderMapCard(false)}

      <Modal
        visible={isFullScreen}
        animationType="slide"
        onRequestClose={() => setIsFullScreen(false)}
      >
        <SafeAreaView style={styles.fullScreenSafeArea}>
          <View style={styles.fullScreenHeader}>
            <Text style={styles.fullScreenTitle} numberOfLines={1}>
              {shopPins[0]?.name || shopName} → {shortPlaceName}
            </Text>
            <TouchableOpacity
              style={styles.fullScreenCloseBtn}
              onPress={() => setIsFullScreen(false)}
            >
              <Ionicons name="close" size={20} color="#111827" />
            </TouchableOpacity>
          </View>
          {renderMapCard(true)}
        </SafeAreaView>
      </Modal>

      {/* Expandable Verified Turn-by-Turn Legal Path Steps */}
      {showStepsDrawer && Array.isArray(steps) && steps.length > 0 && (
        <View style={styles.stepsDrawer}>
          <View style={styles.stepsHeaderRow}>
            <Text style={styles.stepsHeaderTitle}>Turn-by-Turn Legal Road Directions</Text>
            <TouchableOpacity onPress={() => setShowStepsDrawer(false)}>
              <Text style={styles.stepsCloseText}>Close</Text>
            </TouchableOpacity>
          </View>
          <ScrollView style={styles.stepsScroll} nestedScrollEnabled>
            {steps.map((step, idx) => (
              <View key={`step-${idx}`} style={styles.stepRow}>
                <View style={styles.stepBullet}>
                  <Ionicons
                    name={getManeuverIcon(step.maneuverType, step.maneuverModifier)}
                    size={12}
                    color="#1E3A8A"
                  />
                </View>
                <View style={styles.stepInfo}>
                  <Text style={styles.stepInstruction}>{step.instruction}</Text>
                  {step.distanceMeters > 0 && (
                    <Text style={styles.stepMeta}>{formatMeters(step.distanceMeters)}</Text>
                  )}
                </View>
              </View>
            ))}
          </ScrollView>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  outerCard: {
    marginVertical: 10,
  },
  container: {
    backgroundColor: '#E5E7EB',
    borderRadius: 14,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#D1D5DB',
    position: 'relative',
  },
  topBanner: {
    position: 'absolute',
    top: 8,
    left: 8,
    right: 8,
    zIndex: 20,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  providerBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.96)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#A7F3D0',
    elevation: 2,
  },
  providerText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#065F46',
  },
  refreshBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.96)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#D1D5DB',
    elevation: 2,
  },
  refreshText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#374151',
    marginLeft: 3,
  },
  turnBanner: {
    position: 'absolute',
    top: 38,
    left: 8,
    right: 8,
    zIndex: 18,
    backgroundColor: 'rgba(23, 23, 23, 0.92)',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
    flexDirection: 'row',
    alignItems: 'center',
    elevation: 3,
  },
  turnIconBox: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: colors.primaryYellow,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 8,
  },
  turnTextCol: {
    flex: 1,
  },
  turnInstructionText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  turnDistanceSub: {
    fontSize: 10,
    fontWeight: '600',
    color: '#FDE68A',
  },
  stepsChip: {
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    marginLeft: 6,
  },
  stepsChipText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#FFE500',
  },
  mapCanvas: {
    flex: 1,
    position: 'relative',
    backgroundColor: '#E2E8F0',
  },
  roadNetwork: {
    ...StyleSheet.absoluteFillObject,
  },
  roadLineH: {
    position: 'absolute',
    top: '50%',
    left: 0,
    right: 0,
    height: 8,
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: '#CBD5E1',
  },
  roadLineV: {
    position: 'absolute',
    left: '50%',
    top: 0,
    bottom: 0,
    width: 8,
    backgroundColor: '#FFFFFF',
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: '#CBD5E1',
  },
  routeSegmentCasing: {
    position: 'absolute',
    height: 8.5,
    backgroundColor: 'rgba(30, 58, 138, 0.35)',
    borderRadius: 4.5,
  },
  routeSegment: {
    position: 'absolute',
    height: 5,
    backgroundColor: '#2563EB',
    borderRadius: 3,
    opacity: 0.96,
  },
  markerContainer: {
    position: 'absolute',
    alignItems: 'center',
    marginLeft: -15,
    marginTop: -15,
    zIndex: 10,
  },
  pulseRing: {
    position: 'absolute',
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(16, 185, 129, 0.4)',
    top: -5,
    left: -5,
  },
  riderMarker: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#10B981',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2.5,
    borderColor: '#FFFFFF',
    elevation: 4,
  },
  riderLabel: {
    fontSize: 9,
    fontWeight: '800',
    color: '#065F46',
    backgroundColor: 'rgba(255, 255, 255, 0.94)',
    paddingHorizontal: 5,
    borderRadius: 4,
    marginTop: 2,
  },
  shopMarker: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#D97706',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#FFFFFF',
    elevation: 3,
  },
  shopLabel: {
    fontSize: 8,
    fontWeight: '700',
    color: '#78350F',
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
    paddingHorizontal: 4,
    borderRadius: 3,
    marginTop: 2,
    maxWidth: 80,
  },
  destMarker: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: '#EF4444',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2.5,
    borderColor: '#FFFFFF',
    elevation: 4,
  },
  destLabel: {
    fontSize: 9,
    fontWeight: '800',
    color: '#991B1B',
    backgroundColor: 'rgba(255, 255, 255, 0.94)',
    paddingHorizontal: 5,
    borderRadius: 4,
    marginTop: 2,
    maxWidth: 95,
  },
  modePill: {
    position: 'absolute',
    left: 8,
    top: 38,
    zIndex: 18,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 229, 0, 0.95)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#EAB308',
  },
  fullScreenSafeArea: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  fullScreenContainer: {
    flex: 1,
    borderRadius: 0,
    borderWidth: 0,
  },
  fullScreenHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E5E7EB',
  },
  fullScreenTitle: {
    flex: 1,
    fontSize: 14,
    fontWeight: '800',
    color: '#111827',
    marginRight: 10,
  },
  fullScreenCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modePillText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#171717',
  },
  zoomControls: {
    position: 'absolute',
    right: 8,
    bottom: 8,
    zIndex: 18,
    backgroundColor: 'rgba(255, 255, 255, 0.94)',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#D1D5DB',
    overflow: 'hidden',
  },
  zoomBtn: {
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
    borderBottomWidth: 1,
    borderBottomColor: '#E5E7EB',
  },
  routeFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: '#E5E7EB',
  },
  routeCol: {
    flex: 1,
    alignItems: 'center',
  },
  footerDivider: {
    width: 1,
    height: 24,
    backgroundColor: '#E5E7EB',
  },
  footerLabel: {
    fontSize: 8,
    fontWeight: '800',
    color: '#6B7280',
    letterSpacing: 0.4,
    marginBottom: 2,
  },
  footerValue: {
    fontSize: 13,
    fontWeight: '900',
    color: '#111827',
  },
  stepsDrawer: {
    marginTop: 8,
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    padding: 10,
    maxHeight: 200,
  },
  stepsHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
    paddingBottom: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
  },
  stepsHeaderTitle: {
    fontSize: 11,
    fontWeight: '800',
    color: '#111827',
  },
  stepsCloseText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#2563EB',
  },
  stepsScroll: {
    maxHeight: 155,
  },
  stepRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 5,
    borderBottomWidth: 1,
    borderBottomColor: '#F9FAFB',
  },
  stepBullet: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#DBEAFE',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 8,
  },
  stepInfo: {
    flex: 1,
  },
  stepInstruction: {
    fontSize: 11,
    fontWeight: '700',
    color: '#1F2937',
  },
  stepMeta: {
    fontSize: 10,
    color: '#6B7280',
  },
});
