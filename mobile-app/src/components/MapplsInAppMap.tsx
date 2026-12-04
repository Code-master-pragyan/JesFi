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
  DimensionValue,
  Modal,
  SafeAreaView,
  Image,
  PanResponder,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { decodePolyline } from '../utils/geo';

// Check native Mappls module availability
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

const ESRI_STREET_TILE_TEMPLATES = [
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
];

const ESRI_TOPO_TILE_TEMPLATES = [
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
];

type NativeTileLogListener = (log: { message: string; tag: string; level: string }) => void;
const nativeTileLogListeners = new Set<NativeTileLogListener>();

const SLIPPY_TILE_SIZE = 256;

function latLngToMercatorWorld(lat: number, lng: number, zoom: number): { x: number; y: number } {
  const scale = Math.pow(2, zoom) * SLIPPY_TILE_SIZE;
  const clampedLat = Math.max(-85.05112878, Math.min(85.05112878, lat));
  const latRad = (clampedLat * Math.PI) / 180;
  const x = ((lng + 180) / 360) * scale;
  const y = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * scale;
  return { x, y };
}

function SlippyMapTile({
  primaryUri,
  fallbackUri,
  left,
  top,
  size = SLIPPY_TILE_SIZE,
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
  const MapplsGL = require('mappls-map-react-native');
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

    // Allow Mappls native HTTP stack to load external street raster tiles cleanly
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

    // Intercept Mappls native logger so unprovisioned license warnings do not trigger console.error / LogBox,
    // while forwarding external raster tile load failures to active map components for automatic failover.
    const MapplsLogger = MapplsGL.Logger;
    if (MapplsLogger && typeof MapplsLogger.setLogCallback === 'function') {
      MapplsLogger.setLogCallback((log: any) => {
        const msg = String(log?.message || '');
        const tag = String(log?.tag || '');
        const level = String(log?.level || '');
        if (nativeTileLogListeners.size > 0) {
          nativeTileLogListeners.forEach((listener) => {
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
} catch (err) {
  // Graceful fallback for non-native / Expo Go environments
}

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

export { decodePolyline } from '../utils/geo';

export interface MapplsInAppMapProps {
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
}

/**
 * Customer App Live Road Map Component (Mappls Native + Vector Road Fallback)
 *
 * Features:
 * - Renders customer's Home ordering pin ("Your Home") + live heading-rotated Rider Bike pin + Shop pickup pins.
 * - Renders verified Mappls road route polyline connecting active rider/shop to customer home.
 * - Smoothly interpolates bike movement across GPS updates so the rider glides along the road.
 * - Auto-fits camera bounds to display both Rider Bike & Customer Home simultaneously, with Follow Bike toggle.
 */
export const MapplsInAppMap: React.FC<MapplsInAppMapProps> = ({
  riderLocation,
  deliveryLocation,
  shopLocation,
  additionalShops = [],
  customerAddress = 'Your Home',
  shopName = 'Merchant Shop',
  riderName = 'Delivery Partner',
  orderStatus = 'out_for_delivery',
  routeGeometry,
  distanceKm,
  durationMinutes,
  isStale = false,
  staleSeconds = 0,
  height = 460,
  style,
  routeLoading = false,
  routeError = null,
}) => {
  const [cameraMode, setCameraMode] = useState<'fit' | 'follow' | 'home'>('fit');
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
  const [canvasSize, setCanvasSize] = useState<{ width: number; height: number }>({ width: 320, height: 380 });

  const shortPlaceName = useMemo(() => {
    const raw = String(customerAddress || '').trim();
    if (!raw || raw === 'Your Home') return 'Your Home';
    const firstPart = raw.split(',')[0].trim();
    if (firstPart.length <= 24) return firstPart;
    return `${firstPart.slice(0, 21)}...`;
  }, [customerAddress]);

  const pulseAnim = useRef(new Animated.Value(1)).current;
  const cameraRef = useRef<any>(null);

  // Smoothly interpolated rider bike position
  const [displayRiderLoc, setDisplayRiderLoc] = useState<MapCoordinate | null>(
    riderLocation && isValidCoord(riderLocation.lat, riderLocation.lng) ? riderLocation : null
  );
  const prevRiderRef = useRef<MapCoordinate | null>(displayRiderLoc);
  const animFrameRef = useRef<number | null>(null);

  useEffect(() => {
    if (!riderLocation || !isValidCoord(riderLocation.lat, riderLocation.lng)) {
      setDisplayRiderLoc(null);
      prevRiderRef.current = null;
      return;
    }

    const start = prevRiderRef.current;
    const target: MapCoordinate = { ...riderLocation };

    if (!start || !isValidCoord(start.lat, start.lng)) {
      prevRiderRef.current = target;
      setDisplayRiderLoc(target);
      return;
    }

    // Skip animation if movement is negligible (< ~1m)
    if (Math.abs(start.lat - target.lat) < 0.00001 && Math.abs(start.lng - target.lng) < 0.00001) {
      prevRiderRef.current = target;
      setDisplayRiderLoc(target);
      return;
    }

    if (animFrameRef.current) {
      cancelAnimationFrame(animFrameRef.current);
    }

    const durationMs = 750;
    const startTime = Date.now();

    const step = () => {
      const elapsed = Date.now() - startTime;
      const t = Math.min(1, elapsed / durationMs);
      // Ease-out cubic interpolation
      const eased = 1 - Math.pow(1 - t, 3);

      const lat = start.lat + (target.lat - start.lat) * eased;
      const lng = start.lng + (target.lng - start.lng) * eased;
      const current: MapCoordinate = {
        ...target,
        lat,
        lng,
      };
      setDisplayRiderLoc(current);
      prevRiderRef.current = current;

      if (t < 1) {
        animFrameRef.current = requestAnimationFrame(step);
      } else {
        prevRiderRef.current = target;
      }
    };

    animFrameRef.current = requestAnimationFrame(step);
    return () => {
      if (animFrameRef.current) {
        cancelAnimationFrame(animFrameRef.current);
      }
    };
  }, [riderLocation?.lat, riderLocation?.lng, riderLocation?.heading, riderLocation?.updatedAt]);

  // Check if native Mappls SDK module is loaded in current runtime
  const isNativeSupported = useMemo(() => {
    return (
      Platform.OS === 'android' &&
      !nativeMapFailed &&
      !forceStreetTiles &&
      Boolean(NativeMapView) &&
      Boolean(NativeModules.MGLModule || NativeModules.RCTMGLModule)
    );
  }, [nativeMapFailed, forceStreetTiles]);

  // Swap Mappls restricted OkHttpClient cleanly after style finishes loading, then mount RasterSource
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

  // Ensure MapplsMapConfiguration.setAllowOtherUrls(true) completes on Android UI thread before mounting NativeMapView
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
      if (!cancelled) {
        setNativeTilesAllowed(true);
      }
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

  // Safety fallback in case onDidFinishLoadingStyle already fired before listener attachment
  useEffect(() => {
    if (!isNativeSupported || !nativeTilesAllowed || rasterReady) return;
    const timer = setTimeout(() => {
      activateCleanTileClient();
    }, 650);
    return () => clearTimeout(timer);
  }, [isNativeSupported, nativeTilesAllowed, rasterReady]);

  // Monitor MapplsLogger for external raster tile errors and automatically failover
  useEffect(() => {
    if (!isNativeSupported) return;
    let failureCount = 0;
    const listener: NativeTileLogListener = ({ message }) => {
      const m = message.toLowerCase();
      const isExternalRasterError =
        m.includes('jesfi-base-map-source') ||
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
    nativeTileLogListeners.add(listener);
    return () => {
      nativeTileLogListeners.delete(listener);
    };
  }, [isNativeSupported, nativeTileProvider]);

  const activeRider = displayRiderLoc || (riderLocation && isValidCoord(riderLocation.lat, riderLocation.lng) ? riderLocation : null);

  // Deduplicated shop pins (supports both single-shop and multi-shop same-town orders)
  const shopPins = useMemo<ShopMapWaypoint[]>(() => {
    const list: ShopMapWaypoint[] = [];
    const seen = new Set<string>();

    const pushShop = (s: ShopMapWaypoint) => {
      if (!isValidCoord(s.lat, s.lng)) return;
      const key = `${s.lat.toFixed(5)},${s.lng.toFixed(5)}`;
      if (seen.has(key)) return;
      seen.add(key);
      list.push(s);
    };

    if (shopLocation && isValidCoord(shopLocation.lat, shopLocation.lng)) {
      pushShop({ id: 'primary-shop', name: shopName, lat: shopLocation.lat, lng: shopLocation.lng });
    }
    if (Array.isArray(additionalShops)) {
      additionalShops.forEach((s, idx) => {
        pushShop({ id: s.id || `shop-${idx}`, name: s.name || shopName, lat: s.lat, lng: s.lng });
      });
    }
    return list;
  }, [shopLocation, additionalShops, shopName]);

  // Decode verified Mappls road route polyline coordinates ([lng, lat][])
  const decodedRouteCoords = useMemo<[number, number][]>(() => {
    if (routeGeometry && typeof routeGeometry === 'string' && routeGeometry.trim().length > 0) {
      const decoded = decodePolyline(routeGeometry);
      const valid = decoded.filter((c) => Array.isArray(c) && c.length === 2 && isValidCoord(c[1], c[0]));
      if (valid.length >= 2) {
        return valid;
      }
    }
    return [];
  }, [routeGeometry]);

  // Build GeoJSON route polyline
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

    const fallbackCoords: [number, number][] = [];
    if (activeRider && isValidCoord(activeRider.lat, activeRider.lng)) {
      fallbackCoords.push([activeRider.lng, activeRider.lat]);
    } else if (shopPins[0]) {
      fallbackCoords.push([shopPins[0].lng, shopPins[0].lat]);
    }
    if (deliveryLocation && isValidCoord(deliveryLocation.lat, deliveryLocation.lng)) {
      fallbackCoords.push([deliveryLocation.lng, deliveryLocation.lat]);
    }
    if (fallbackCoords.length < 2) return null;

    return {
      type: 'Feature' as const,
      properties: {},
      geometry: {
        type: 'LineString' as const,
        coordinates: fallbackCoords,
      },
    };
  }, [decodedRouteCoords, activeRider, shopPins, deliveryLocation]);

  // Compute geographic bounding box across all visible pins and route points
  const bounds = useMemo(() => {
    const points: { lat: number; lng: number }[] = [];
    if (deliveryLocation && isValidCoord(deliveryLocation.lat, deliveryLocation.lng)) {
      points.push(deliveryLocation);
    }
    if (activeRider && isValidCoord(activeRider.lat, activeRider.lng)) {
      points.push({ lat: activeRider.lat, lng: activeRider.lng });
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
      minLat: minLat - latSpan * 0.2,
      maxLat: maxLat + latSpan * 0.2,
      minLng: minLng - lngSpan * 0.2,
      maxLng: maxLng + lngSpan * 0.2,
      rawMinLat: minLat,
      rawMaxLat: maxLat,
      rawMinLng: minLng,
      rawMaxLng: maxLng,
    };
  }, [deliveryLocation, activeRider, shopPins, decodedRouteCoords]);

  // Single center coordinate fallback
  const centerCoord = useMemo<[number, number]>(() => {
    if (cameraMode === 'follow' && activeRider && isValidCoord(activeRider.lat, activeRider.lng)) {
      return [activeRider.lng, activeRider.lat];
    }
    if (cameraMode === 'home' && deliveryLocation && isValidCoord(deliveryLocation.lat, deliveryLocation.lng)) {
      return [deliveryLocation.lng, deliveryLocation.lat];
    }
    if (activeRider && isValidCoord(activeRider.lat, activeRider.lng)) {
      return [activeRider.lng, activeRider.lat];
    }
    if (deliveryLocation && isValidCoord(deliveryLocation.lat, deliveryLocation.lng)) {
      return [deliveryLocation.lng, deliveryLocation.lat];
    }
    if (shopPins[0]) {
      return [shopPins[0].lng, shopPins[0].lat];
    }
    return [91.8322, 26.1811];
  }, [cameraMode, activeRider, deliveryLocation, shopPins]);

  // Update native Mappls camera cleanly (supports auto-fit bounds + Follow Bike mode)
  useEffect(() => {
    if (!isNativeSupported || !cameraRef.current) return;
    try {
      const hasMultiplePoints =
        cameraMode === 'fit' &&
        ((activeRider && deliveryLocation) || (shopPins.length > 0 && deliveryLocation) || decodedRouteCoords.length >= 2);

      if (hasMultiplePoints && typeof cameraRef.current.fitBounds === 'function') {
        const ne: [number, number] = [bounds.rawMaxLng ?? bounds.maxLng, bounds.rawMaxLat ?? bounds.maxLat];
        const sw: [number, number] = [bounds.rawMinLng ?? bounds.minLng, bounds.rawMinLat ?? bounds.minLat];
        cameraRef.current.fitBounds(ne, sw, [68, 52, 82, 52], 550);
      } else if (isValidCoord(centerCoord[1], centerCoord[0]) && typeof cameraRef.current.setCamera === 'function') {
        cameraRef.current.setCamera({
          centerCoordinate: centerCoord,
          zoomLevel,
          animationDuration: 550,
        });
      }
    } catch (e) {
      // Safe catch for camera animation
    }
  }, [cameraMode, centerCoord, zoomLevel, bounds, isNativeSupported, activeRider, deliveryLocation, shopPins.length, decodedRouteCoords.length]);

  // Pulse animation for active rider bike marker
  useEffect(() => {
    if (!isStale && activeRider) {
      const pulse = Animated.loop(
        Animated.sequence([
          Animated.timing(pulseAnim, {
            toValue: 1.3,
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
    } else {
      pulseAnim.setValue(1);
    }
  }, [isStale, Boolean(activeRider), pulseAnim]);

  // Web Mercator viewport math with continuous fractional zoom for razor-sharp street tiles & pinch-to-zoom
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
      const usableW = Math.max(120, width - 96);
      const usableH = Math.max(120, heightPx - 120);
      const nw0 = latLngToMercatorWorld(bounds.rawMaxLat!, bounds.rawMinLng!, 0);
      const se0 = latLngToMercatorWorld(bounds.rawMinLat!, bounds.rawMaxLng!, 0);
      const spanX0 = Math.max(1e-6, se0.x - nw0.x);
      const spanY0 = Math.max(1e-6, se0.y - nw0.y);
      const fitZoomX = Math.log2(usableW / spanX0);
      const fitZoomY = Math.log2(usableH / spanY0);
      baseZoom = Math.min(16.8, Math.max(10.5, Math.min(fitZoomX, fitZoomY)));
      centerShiftX = -16; // leave clean room for right-side control bar
      centerShiftY = 22;  // leave clean room below top status pills
    }

    baseZoomRef.current = baseZoom;
    const effectiveZoom = Math.min(18.2, Math.max(10.0, baseZoom + userZoomDelta));
    const tileZoom = Math.min(17, Math.max(10, Math.round(effectiveZoom + 0.25)));
    const tileScale = Math.pow(2, effectiveZoom - tileZoom);
    const tileDisplaySize = SLIPPY_TILE_SIZE * tileScale;

    const centerWorld = latLngToMercatorWorld(targetLat, targetLng, effectiveZoom);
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
          key: `tile-${tileZoom}-${tx}-${ty}`,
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

  // Project geographic coordinate into exact screen pixel positions for Slippy Street Tile Map
  const projectToPixel = (lat?: number, lng?: number): { x: number; y: number; left: number; top: number } => {
    if (lat === undefined || lng === undefined || !isValidCoord(lat, lng)) {
      const cx = canvasSize.width / 2;
      const cy = canvasSize.height / 2;
      return { x: cx, y: cy, left: cx, top: cy };
    }
    const world = latLngToMercatorWorld(lat, lng, slippyViewport.zoom);
    const x = world.x - slippyViewport.minWorldX;
    const y = world.y - slippyViewport.minWorldY;
    return { x, y, left: x, top: y };
  };

  // Precompute road route line segments aligned strictly with Web Mercator Slippy tiles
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
      const p1 = projectToPixel(sampled[i][1], sampled[i][0]);
      const p2 = projectToPixel(sampled[i + 1][1], sampled[i + 1][0]);

      const dx = p2.x - p1.x;
      const dy = p2.y - p1.y;
      const length = Math.hypot(dx, dy);
      if (length < 1) continue;

      const angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
      segments.push({
        key: `seg-${i}`,
        left: (p1.x + p2.x) / 2 - length / 2,
        top: (p1.y + p2.y) / 2 - 2.5,
        width: length + 2,
        angleDeg,
      });
    }
    return segments;
  }, [isNativeSupported, routeGeoJson, canvasSize, slippyViewport]);

  const riderPos = projectToPixel(activeRider?.lat, activeRider?.lng);
  const destPos = projectToPixel(deliveryLocation?.lat, deliveryLocation?.lng);

  const formattedTime = useMemo(() => {
    if (!riderLocation?.updatedAt) return null;
    const d = new Date(riderLocation.updatedAt);
    return isNaN(d.getTime())
      ? null
      : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }, [riderLocation?.updatedAt]);

  const handleRecenter = () => {
    panOffsetRef.current = { x: 0, y: 0 };
    userZoomDeltaRef.current = 0;
    setPanOffset({ x: 0, y: 0 });
    setUserZoomDelta(0);
    setCameraMode((prev) => (prev === 'fit' && activeRider ? 'follow' : 'fit'));
    setZoomLevel(15);
  };

  const renderMapInner = (fullScreenMode: boolean) => (
    <View style={[styles.container, fullScreenMode ? styles.fullScreenContainer : { height }, !fullScreenMode && style]}>
      {/* Map Header Status Banner */}
      <View style={styles.topStatusOverlay}>
          <View style={styles.providerBadge}>
            <Ionicons name="map" size={12} color="#1E3A8A" style={{ marginRight: 4 }} />
            <Text style={styles.providerText}>
              {isNativeSupported ? 'Mappls Native Map' : 'JesFi Street Map'}
            </Text>
          </View>

        {isStale ? (
          <View style={styles.staleBadge} accessibilityLabel="GPS Stale">
            <Ionicons name="warning" size={12} color="#B45309" style={{ marginRight: 4 }} />
            <Text style={styles.staleText}>
              Stale GPS ({staleSeconds > 0 ? `${staleSeconds}s` : 'paused'})
            </Text>
          </View>
        ) : orderStatus !== 'out_for_delivery' ? (
          <View style={styles.waitingBadge}>
            <Ionicons name="navigate-circle-outline" size={12} color="#374151" style={{ marginRight: 4 }} />
            <Text style={styles.waitingText}>
              {orderStatus === 'delivered' ? 'Delivered to Home' : 'Verified Route Preview'}
            </Text>
          </View>
        ) : !activeRider ? (
          <View style={styles.waitingBadge}>
            <Ionicons name="time" size={12} color="#4B5563" style={{ marginRight: 4 }} />
            <Text style={styles.waitingText}>Waiting for rider GPS</Text>
          </View>
        ) : (
          <View style={styles.liveBadge}>
            <View style={styles.liveDot} />
            <Text style={styles.liveText}>Live GPS</Text>
          </View>
        )}
      </View>

      {/* Map View Area: Native Mappls MapView or Projected Road Canvas */}
      <View
        style={styles.canvasContainer}
        onLayout={(e) => {
          const { width, height: h } = e.nativeEvent.layout;
          if (width > 0 && h > 0) {
            setCanvasSize({ width, height: h });
          }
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
              onMapError={(e: any) => {
                console.warn('[MapplsInAppMap] Native MapView Error:', e);
                setNativeMapFailed(true);
              }}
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
                key={`jesfi-raster-${nativeTileProvider}`}
                id="jesfi-base-map-source"
                tileUrlTemplates={
                  nativeTileProvider === 'esri_topo' ? ESRI_TOPO_TILE_TEMPLATES : ESRI_STREET_TILE_TEMPLATES
                }
                tileSize={256}
                minZoomLevel={0}
                maxZoomLevel={17}
              >
                <NativeRasterLayer
                  id="jesfi-base-map-layer"
                  sourceID="jesfi-base-map-source"
                  belowLayerID={routeGeoJson ? 'jesfi-route-casing' : undefined}
                  style={{ rasterOpacity: 1 }}
                />
              </NativeRasterSource>
            )}

            {/* Verified Mappls Road Route Polyline Layer (Casing + Inner Line) */}
            {routeGeoJson && NativeShapeSource && NativeLineLayer && (
              <NativeShapeSource id="jesfi-route-source" shape={routeGeoJson}>
                <NativeLineLayer
                  id="jesfi-route-casing"
                  style={{
                    lineColor: '#92400E',
                    lineWidth: 8,
                    lineCap: 'round',
                    lineJoin: 'round',
                    lineOpacity: 0.4,
                  }}
                />
                <NativeLineLayer
                  id="jesfi-route-line"
                  aboveLayerID="jesfi-route-casing"
                  style={{
                    lineColor: '#F59E0B',
                    lineWidth: 4.5,
                    lineCap: 'round',
                    lineJoin: 'round',
                  }}
                />
              </NativeShapeSource>
            )}

            {/* Merchant Shop Marker(s) with Visible Place Label */}
            {(NativeMarkerView || NativePointAnnotation) &&
              shopPins.map((shopPinItem, idx) =>
                NativeMarkerView ? (
                  <NativeMarkerView
                    key={shopPinItem.id || `shop-${idx}`}
                    coordinate={[shopPinItem.lng, shopPinItem.lat]}
                    anchor={{ x: 0.5, y: 0.5 }}
                  >
                    <View collapsable={false}>
                      <TouchableOpacity
                        style={styles.shopPinWrap}
                        onPress={() => setCameraMode('fit')}
                        activeOpacity={0.85}
                      >
                        <View style={styles.shopPin}>
                          <Ionicons name="storefront" size={14} color="#FFFFFF" />
                        </View>
                        <View style={styles.shopTagPill}>
                          <Text style={styles.shopTagText} numberOfLines={1}>
                            {shopPinItem.name}
                          </Text>
                        </View>
                      </TouchableOpacity>
                    </View>
                  </NativeMarkerView>
                ) : (
                  <NativePointAnnotation
                    key={shopPinItem.id || `shop-${idx}`}
                    id={`jesfi-shop-pin-${idx}`}
                    coordinate={[shopPinItem.lng, shopPinItem.lat]}
                    title={shopPinItem.name}
                    onSelected={() => setCameraMode('fit')}
                  >
                    <View collapsable={false} style={styles.shopPinWrap}>
                      <View style={styles.shopPin}>
                        <Ionicons name="storefront" size={14} color="#FFFFFF" />
                      </View>
                      <View style={styles.shopTagPill}>
                        <Text style={styles.shopTagText} numberOfLines={1}>
                          {shopPinItem.name}
                        </Text>
                      </View>
                    </View>
                  </NativePointAnnotation>
                )
              )}

            {/* Customer Home Pin (Ordering Location with Place Label) */}
            {(NativeMarkerView || NativePointAnnotation) &&
              deliveryLocation &&
              isValidCoord(deliveryLocation.lat, deliveryLocation.lng) &&
              (NativeMarkerView ? (
                <NativeMarkerView
                  coordinate={[deliveryLocation.lng, deliveryLocation.lat]}
                  anchor={{ x: 0.5, y: 0.5 }}
                >
                  <View collapsable={false}>
                    <TouchableOpacity
                      style={styles.homePinWrap}
                      onPress={() => setCameraMode('home')}
                      activeOpacity={0.85}
                    >
                      <View style={styles.destPin}>
                        <Ionicons name="home" size={15} color="#FFFFFF" />
                      </View>
                      <View style={styles.homeTagPill}>
                        <Text style={styles.homeTagText} numberOfLines={1}>
                          {shortPlaceName}
                        </Text>
                      </View>
                    </TouchableOpacity>
                  </View>
                </NativeMarkerView>
              ) : (
                <NativePointAnnotation
                  id="jesfi-dest-pin"
                  coordinate={[deliveryLocation.lng, deliveryLocation.lat]}
                  title={shortPlaceName}
                  onSelected={() => setCameraMode('home')}
                >
                  <View collapsable={false} style={styles.homePinWrap}>
                    <View style={styles.destPin}>
                      <Ionicons name="home" size={15} color="#FFFFFF" />
                    </View>
                    <View style={styles.homeTagPill}>
                      <Text style={styles.homeTagText} numberOfLines={1}>
                        {shortPlaceName}
                      </Text>
                    </View>
                  </View>
                </NativePointAnnotation>
              ))}

            {/* Live Rider Bike Marker */}
            {(NativeMarkerView || NativePointAnnotation) &&
              activeRider &&
              isValidCoord(activeRider.lat, activeRider.lng) &&
              (NativeMarkerView ? (
                <NativeMarkerView
                  coordinate={[activeRider.lng, activeRider.lat]}
                  anchor={{ x: 0.5, y: 0.5 }}
                >
                  <View collapsable={false}>
                    <TouchableOpacity
                      style={styles.bikePinWrap}
                      onPress={() => setCameraMode('follow')}
                      activeOpacity={0.85}
                    >
                      <View
                        style={[
                          styles.riderPin,
                          activeRider.heading !== undefined && activeRider.heading !== null
                            ? { transform: [{ rotate: `${activeRider.heading}deg` }] }
                            : null,
                        ]}
                      >
                        <Ionicons name="bicycle" size={17} color="#FFFFFF" />
                      </View>
                      <View style={styles.riderTagPill}>
                        <Text style={styles.riderTagText} numberOfLines={1}>
                          {riderName}
                        </Text>
                      </View>
                    </TouchableOpacity>
                  </View>
                </NativeMarkerView>
              ) : (
                <NativePointAnnotation
                  id="jesfi-rider-pin"
                  coordinate={[activeRider.lng, activeRider.lat]}
                  title={riderName}
                  onSelected={() => setCameraMode('follow')}
                >
                  <View collapsable={false} style={styles.bikePinWrap}>
                    <View
                      style={[
                        styles.riderPin,
                        activeRider.heading !== undefined && activeRider.heading !== null
                          ? { transform: [{ rotate: `${activeRider.heading}deg` }] }
                          : null,
                      ]}
                    >
                      <Ionicons name="bicycle" size={17} color="#FFFFFF" />
                    </View>
                    <View style={styles.riderTagPill}>
                      <Text style={styles.riderTagText} numberOfLines={1}>
                        {riderName}
                      </Text>
                    </View>
                  </View>
                </NativePointAnnotation>
              ))}
          </NativeMapView>
          ) : (
            <View style={styles.gridBackground} />
          )
        ) : (
          /* Real Web Mercator Slippy Street Tile Map (roads, rivers, parks & place names) */
          <View style={StyleSheet.absoluteFillObject} {...panResponder.panHandlers}>
            <View style={[styles.gridBackground, { overflow: 'hidden' }]} pointerEvents="none">
              {slippyViewport.tiles.map((tile) => (
                <SlippyMapTile
                  key={tile.key}
                  primaryUri={tile.primaryUri}
                  fallbackUri={tile.fallbackUri}
                  left={tile.left}
                  top={tile.top}
                  size={tile.size}
                />
              ))}
            </View>

            {/* Real Projected Road Route Segments (Casing + Inner Line) */}
            <View style={styles.routeContainer} pointerEvents="none">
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

            {/* Shop Marker(s) */}
            {shopPins.map((shopPinItem, idx) => {
              const sPos = projectToPixel(shopPinItem.lat, shopPinItem.lng);
              return (
                <TouchableOpacity
                  key={shopPinItem.id || `shop-fb-${idx}`}
                  style={[styles.markerWrapper, { left: sPos.left, top: sPos.top }]}
                  onPress={() => setCameraMode('fit')}
                  activeOpacity={0.8}
                >
                  <View style={styles.shopPin}>
                    <Ionicons name="storefront" size={13} color="#FFFFFF" />
                  </View>
                  <Text style={styles.pinLabel} numberOfLines={1}>
                    {shopPinItem.name}
                  </Text>
                </TouchableOpacity>
              );
            })}

            {/* Customer Home Location Marker */}
            {deliveryLocation && isValidCoord(deliveryLocation.lat, deliveryLocation.lng) && (
              <TouchableOpacity
                style={[styles.markerWrapper, { left: destPos.left, top: destPos.top }]}
                onPress={() => setCameraMode('home')}
                activeOpacity={0.8}
              >
                <View style={styles.destPin}>
                  <Ionicons name="home" size={15} color="#FFFFFF" />
                </View>
                <Text style={styles.destPinLabel} numberOfLines={1}>
                  {shortPlaceName}
                </Text>
              </TouchableOpacity>
            )}

            {/* Live Rider Bike Marker with Heading & Pulse */}
            {activeRider && (
              <TouchableOpacity
                style={[styles.markerWrapper, { left: riderPos.left, top: riderPos.top }]}
                onPress={() => setCameraMode('follow')}
                activeOpacity={0.8}
              >
                <Animated.View
                  style={[
                    styles.riderPulseRing,
                    {
                      transform: [{ scale: pulseAnim }],
                      opacity: isStale ? 0.3 : 0.7,
                    },
                  ]}
                />
                <View
                  style={[
                    styles.riderPin,
                    activeRider.heading !== undefined && activeRider.heading !== null
                      ? { transform: [{ rotate: `${activeRider.heading}deg` }] }
                      : null,
                  ]}
                >
                  <Ionicons name="bicycle" size={17} color="#FFFFFF" />
                </View>
                <Text style={styles.riderPinLabel} numberOfLines={1}>
                  {riderName}
                </Text>
              </TouchableOpacity>
            )}
          </View>
        )}
      </View>

      {/* Map Floating Viewport Controls (Layers + Expand + Zoom + Recenter) */}
      <View style={styles.viewportControls}>
        <TouchableOpacity
          style={styles.controlBtn}
          onPress={() => {
            if (nativeMapFailed) {
              setNativeMapFailed(false);
              setForceStreetTiles(false);
            } else {
              setForceStreetTiles((prev) => !prev);
            }
          }}
          activeOpacity={0.7}
          accessibilityLabel="Switch street map style"
        >
          <Ionicons name="layers-outline" size={16} color={forceStreetTiles || nativeMapFailed ? '#B45309' : '#1F2937'} />
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.controlBtn}
          onPress={() => setIsFullScreen((prev) => !prev)}
          activeOpacity={0.7}
          accessibilityLabel={fullScreenMode ? 'Exit full screen map' : 'Expand map full screen'}
        >
          <Ionicons name={fullScreenMode ? 'contract-outline' : 'expand-outline'} size={16} color="#1F2937" />
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.controlBtn}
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
          activeOpacity={0.7}
          accessibilityLabel="Zoom in"
        >
          <Ionicons name="add" size={16} color="#1F2937" />
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.controlBtn}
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
          activeOpacity={0.7}
          accessibilityLabel="Zoom out"
        >
          <Ionicons name="remove" size={16} color="#1F2937" />
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.controlBtn, styles.recenterBtn]}
          onPress={handleRecenter}
          activeOpacity={0.7}
          accessibilityLabel="Recenter map route"
        >
          <Ionicons
            name={cameraMode === 'follow' ? 'scan-outline' : 'bicycle'}
            size={15}
            color="#92400E"
          />
        </TouchableOpacity>
      </View>

      {/* Floating Map Mode Indicator Pill */}
      <TouchableOpacity
        style={styles.modeTogglePill}
        onPress={handleRecenter}
        activeOpacity={0.85}
      >
        <Ionicons
          name={cameraMode === 'follow' ? 'bicycle' : 'git-compare-outline'}
          size={12}
          color="#171717"
          style={{ marginRight: 4 }}
        />
        <Text style={styles.modeToggleText}>
          {cameraMode === 'follow' ? 'Following Bike' : 'Showing Full Route'}
        </Text>
      </TouchableOpacity>

      {/* In-App Telemetry Footer */}
      <View style={styles.telemetryFooter}>
        <View style={styles.telemetryCol}>
          <Text style={styles.telemetryLabel}>REMAINING DISTANCE</Text>
          <Text style={styles.telemetryValue}>
            {routeLoading
              ? 'Loading route...'
              : distanceKm !== undefined && distanceKm !== null && distanceKm > 0
              ? `${distanceKm.toFixed(1)} km`
              : routeError
              ? 'Route unavailable'
              : !activeRider && orderStatus === 'out_for_delivery'
              ? 'Waiting for rider GPS'
              : 'Route unavailable'}
          </Text>
        </View>

        <View style={styles.telemetryDivider} />

        <View style={styles.telemetryCol}>
          <Text style={styles.telemetryLabel}>ESTIMATED DRIVE TIME</Text>
          <Text style={styles.telemetryValue}>
            {routeLoading
              ? 'Calculating...'
              : durationMinutes !== undefined && durationMinutes !== null && durationMinutes > 0
              ? `${durationMinutes} mins`
              : 'Unavailable'}
          </Text>
        </View>

        <View style={styles.telemetryDivider} />

        <View style={styles.telemetryCol}>
          <Text style={styles.telemetryLabel}>LAST SYNC</Text>
          <Text style={styles.telemetryValueSecondary}>
            {formattedTime || (orderStatus === 'out_for_delivery' ? 'Connecting...' : 'Ready')}
          </Text>
        </View>
      </View>
    </View>
  );

  return (
    <>
      {renderMapInner(false)}
      <Modal
        visible={isFullScreen}
        animationType="slide"
        onRequestClose={() => setIsFullScreen(false)}
      >
        <SafeAreaView style={styles.fullScreenSafeArea}>
          <View style={styles.fullScreenHeader}>
            <View style={{ flex: 1, marginRight: 12 }}>
              <Text style={styles.fullScreenTitle} numberOfLines={1}>
                Live Mappls Route
              </Text>
              <Text style={styles.fullScreenSubtitle} numberOfLines={1}>
                {shopPins[0]?.name || shopName} → {shortPlaceName}
              </Text>
            </View>
            <TouchableOpacity
              style={styles.fullScreenCloseBtn}
              onPress={() => setIsFullScreen(false)}
              activeOpacity={0.8}
              accessibilityLabel="Close full screen map"
            >
              <Ionicons name="close" size={20} color="#111827" />
            </TouchableOpacity>
          </View>
          {renderMapInner(true)}
        </SafeAreaView>
      </Modal>
    </>
  );
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: '#F3F4F6',
    borderRadius: 16,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    position: 'relative',
    marginVertical: 8,
  },
  topStatusOverlay: {
    position: 'absolute',
    top: 10,
    left: 10,
    right: 10,
    zIndex: 20,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  providerBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.95)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#BFDBFE',
    elevation: 2,
  },
  providerText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#1E3A8A',
    letterSpacing: 0.3,
  },
  liveBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(236, 253, 245, 0.95)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#A7F3D0',
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#10B981',
    marginRight: 5,
  },
  liveText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#047857',
  },
  staleBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(254, 243, 199, 0.95)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  staleText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#B45309',
  },
  waitingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.94)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#D1D5DB',
  },
  waitingText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#374151',
  },
  canvasContainer: {
    flex: 1,
    position: 'relative',
    backgroundColor: '#E5E7EB',
  },
  gridBackground: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#E2E8F0',
  },
  gridHorizontal1: {
    position: 'absolute',
    top: '33%',
    left: 0,
    right: 0,
    height: 1,
    backgroundColor: '#CBD5E1',
  },
  gridHorizontal2: {
    position: 'absolute',
    top: '66%',
    left: 0,
    right: 0,
    height: 1,
    backgroundColor: '#CBD5E1',
  },
  gridVertical1: {
    position: 'absolute',
    left: '33%',
    top: 0,
    bottom: 0,
    width: 1,
    backgroundColor: '#CBD5E1',
  },
  gridVertical2: {
    position: 'absolute',
    left: '66%',
    top: 0,
    bottom: 0,
    width: 1,
    backgroundColor: '#CBD5E1',
  },
  simulatedRoad1: {
    position: 'absolute',
    top: '48%',
    left: 0,
    right: 0,
    height: 10,
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: '#CBD5E1',
    opacity: 0.75,
  },
  simulatedRoad2: {
    position: 'absolute',
    left: '52%',
    top: 0,
    bottom: 0,
    width: 10,
    backgroundColor: '#FFFFFF',
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: '#CBD5E1',
    opacity: 0.75,
  },
  routeContainer: {
    ...StyleSheet.absoluteFillObject,
  },
  routeSegmentCasing: {
    position: 'absolute',
    height: 8.5,
    backgroundColor: 'rgba(146, 64, 14, 0.35)',
    borderRadius: 4.5,
  },
  routeSegment: {
    position: 'absolute',
    height: 5,
    backgroundColor: '#F59E0B',
    borderRadius: 3,
    opacity: 0.98,
  },
  markerWrapper: {
    position: 'absolute',
    alignItems: 'center',
    marginLeft: -17,
    marginTop: -17,
    zIndex: 10,
  },
  riderPulseRing: {
    position: 'absolute',
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(16, 185, 129, 0.38)',
    top: -4,
    left: -4,
  },
  bikePinWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  riderPin: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#10B981',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2.5,
    borderColor: '#FFFFFF',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 3,
    elevation: 5,
  },
  riderPinLabel: {
    fontSize: 9,
    fontWeight: '800',
    color: '#065F46',
    backgroundColor: 'rgba(255, 255, 255, 0.94)',
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
    marginTop: 2,
    maxWidth: 95,
  },
  homePinWrap: {
    alignItems: 'center',
  },
  destPin: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#EF4444',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2.5,
    borderColor: '#FFFFFF',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 3,
    elevation: 5,
  },
  homeTagPill: {
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
    marginTop: 2,
    borderWidth: 1,
    borderColor: '#FECACA',
    maxWidth: 130,
  },
  homeTagText: {
    fontSize: 9,
    fontWeight: '800',
    color: '#991B1B',
  },
  shopPinWrap: {
    alignItems: 'center',
  },
  shopTagPill: {
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
    marginTop: 2,
    borderWidth: 1,
    borderColor: '#FDE68A',
    maxWidth: 130,
  },
  shopTagText: {
    fontSize: 9,
    fontWeight: '800',
    color: '#78350F',
  },
  riderTagPill: {
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
    marginTop: 2,
    borderWidth: 1,
    borderColor: '#A7F3D0',
    maxWidth: 110,
  },
  riderTagText: {
    fontSize: 9,
    fontWeight: '800',
    color: '#065F46',
  },
  fullScreenSafeArea: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  fullScreenContainer: {
    flex: 1,
    borderRadius: 0,
    borderWidth: 0,
    marginVertical: 0,
  },
  fullScreenHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E5E7EB',
  },
  fullScreenTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#111827',
  },
  fullScreenSubtitle: {
    fontSize: 12,
    fontWeight: '600',
    color: '#6B7280',
    marginTop: 2,
  },
  fullScreenCloseBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  destPinLabel: {
    fontSize: 9,
    fontWeight: '800',
    color: '#991B1B',
    backgroundColor: 'rgba(255, 255, 255, 0.94)',
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
    marginTop: 2,
    maxWidth: 95,
  },
  shopPin: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: '#D97706',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#FFFFFF',
    elevation: 3,
  },
  pinLabel: {
    fontSize: 8,
    fontWeight: '700',
    color: '#78350F',
    backgroundColor: 'rgba(255, 255, 255, 0.9)',
    paddingHorizontal: 4,
    borderRadius: 3,
    marginTop: 2,
    maxWidth: 85,
  },
  viewportControls: {
    position: 'absolute',
    right: 10,
    bottom: 62,
    zIndex: 20,
    backgroundColor: 'rgba(255, 255, 255, 0.94)',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#D1D5DB',
    overflow: 'hidden',
    elevation: 3,
  },
  controlBtn: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
    borderBottomWidth: 1,
    borderBottomColor: '#E5E7EB',
  },
  recenterBtn: {
    borderBottomWidth: 0,
    backgroundColor: '#FEF3C7',
  },
  modeTogglePill: {
    position: 'absolute',
    left: 10,
    top: 44,
    zIndex: 20,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 229, 0, 0.95)',
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#EAB308',
    elevation: 3,
  },
  modeToggleText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#171717',
  },
  telemetryFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: '#E5E7EB',
  },
  telemetryCol: {
    flex: 1,
    alignItems: 'center',
  },
  telemetryDivider: {
    width: 1,
    height: 24,
    backgroundColor: '#E5E7EB',
  },
  telemetryLabel: {
    fontSize: 8,
    fontWeight: '800',
    color: '#6B7280',
    letterSpacing: 0.4,
    marginBottom: 2,
  },
  telemetryValue: {
    fontSize: 12,
    fontWeight: '900',
    color: '#111827',
  },
  telemetryValueSecondary: {
    fontSize: 11,
    fontWeight: '700',
    color: '#4B5563',
  },
});
