import { Platform, Linking } from 'react-native';
import * as Location from 'expo-location';
import riderSocketService from './riderSocketService';
import riderOrderService from './riderOrderService';

export type TrackingState =
  | 'idle'
  | 'permission_required'
  | 'gps_disabled'
  | 'waiting_for_gps'
  | 'active'
  | 'interrupted'
  | 'stopped';

export interface LocationCoordinates {
  lat: number;
  lng: number;
  accuracy?: number | null;
  heading?: number | null;
  speed?: number | null;
  timestamp?: number;
}

export interface TrackingStatusInfo {
  state: TrackingState;
  activeOrderId: string | null;
  currentLocation: LocationCoordinates | null;
  lastSyncedAt: Date | null;
  syncTransport: 'socket' | 'rest' | null;
  errorMessage: string | null;
  isGpsEnabled: boolean;
}

export type BackgroundDisclosurePresenter = () => Promise<boolean>;

class RiderLocationService {
  private activeOrderId: string | null = null;
  private currentToken: string | null = null;
  private locationSubscription: Location.LocationSubscription | null = null;
  private startingOrderId: string | null = null;
  private startTrackingPromise: Promise<boolean> | null = null;
  private backgroundDisclosurePresenter: BackgroundDisclosurePresenter | null = null;
  private backgroundDisclosureDeclinedThisSession: boolean = false;
  private backgroundDisclosureAutoPromptedThisSession: boolean = false;
  private pendingBackgroundRequest: Promise<boolean> | null = null;

  private state: TrackingState = 'idle';
  private currentLocation: LocationCoordinates | null = null;
  private lastSyncedAt: Date | null = null;
  private syncTransport: 'socket' | 'rest' | null = null;
  private errorMessage: string | null = null;
  private isGpsEnabled: boolean = true;

  private statusListeners: Set<(status: TrackingStatusInfo) => void> = new Set();
  private pendingCoord: {
    lat: number;
    lng: number;
    heading?: number | null;
    speed?: number | null;
    timestamp?: number;
  } | null = null;
  private lastEmittedTimestamp: number = 0;
  private isSyncing: boolean = false;

  private notifyListeners() {
    const info = this.getStatus();
    this.statusListeners.forEach((listener) => {
      try {
        listener(info);
      } catch (err) {
        console.warn('[riderLocationService] Listener error:', err);
      }
    });
  }

  public getStatus(): TrackingStatusInfo {
    return {
      state: this.state,
      activeOrderId: this.activeOrderId,
      currentLocation: this.currentLocation,
      lastSyncedAt: this.lastSyncedAt,
      syncTransport: this.syncTransport,
      errorMessage: this.errorMessage,
      isGpsEnabled: this.isGpsEnabled,
    };
  }

  public subscribeStatus(listener: (status: TrackingStatusInfo) => void): () => void {
    this.statusListeners.add(listener);
    listener(this.getStatus());
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  /**
   * Registers the UI modal presenter that shows the Google Play Prominent Disclosure
   * before requesting ACCESS_BACKGROUND_LOCATION.
   */
  public registerBackgroundDisclosurePresenter(
    presenter: BackgroundDisclosurePresenter
  ): () => void {
    this.backgroundDisclosurePresenter = presenter;
    return () => {
      if (this.backgroundDisclosurePresenter === presenter) {
        this.backgroundDisclosurePresenter = null;
      }
    };
  }

  /**
   * Resets per-session disclosure prompt memory on logout.
   */
  public resetBackgroundDisclosureSession(): void {
    this.backgroundDisclosureDeclinedThisSession = false;
    this.backgroundDisclosureAutoPromptedThisSession = false;
  }

  /**
   * Checks current permission status without prompting user.
   */
  public async checkPermissions(): Promise<{
    foregroundGranted: boolean;
    backgroundGranted: boolean;
    canAskAgain: boolean;
  }> {
    try {
      const foreground = await Location.getForegroundPermissionsAsync();
      const background = await Location.getBackgroundPermissionsAsync().catch(() => ({
        status: 'undetermined' as const,
        canAskAgain: true,
      }));
      return {
        foregroundGranted: foreground.status === 'granted',
        backgroundGranted: background.status === 'granted',
        canAskAgain: foreground.canAskAgain,
      };
    } catch (err: any) {
      console.warn('[riderLocationService] Failed to check permissions:', err);
      return { foregroundGranted: false, backgroundGranted: false, canAskAgain: true };
    }
  }

  /**
   * Verifies background location permission, displaying the Prominent Disclosure modal
   * before invoking Android's system foreground/background location dialogs when not yet granted.
   */
  public async requestBackgroundPermissions(options?: { forcePrompt?: boolean }): Promise<boolean> {
    if (Platform.OS !== 'android' && Platform.OS !== 'ios') {
      return true;
    }

    try {
      const background = await Location.getBackgroundPermissionsAsync();
      if (background.status === 'granted') {
        return true;
      }

      if (
        !options?.forcePrompt &&
        (this.backgroundDisclosureDeclinedThisSession ||
          this.backgroundDisclosureAutoPromptedThisSession)
      ) {
        return false;
      }

      if (!this.backgroundDisclosurePresenter) {
        return false;
      }

      if (this.pendingBackgroundRequest) {
        return this.pendingBackgroundRequest;
      }

      this.pendingBackgroundRequest = (async () => {
        try {
          this.backgroundDisclosureAutoPromptedThisSession = true;
          const accepted = await this.backgroundDisclosurePresenter!();
          if (!accepted) {
            this.backgroundDisclosureDeclinedThisSession = true;
            return false;
          }

          this.backgroundDisclosureDeclinedThisSession = false;

          // On Android 11+, foreground permission must be granted before background permission can be requested.
          const foreground = await Location.getForegroundPermissionsAsync();
          if (foreground.status !== 'granted') {
            const fgRes = await Location.requestForegroundPermissionsAsync();
            if (fgRes.status !== 'granted') {
              return false;
            }
          }

          const { status } = await Location.requestBackgroundPermissionsAsync();
          return status === 'granted';
        } catch (err) {
          console.warn('[riderLocationService] Background permission request failed:', err);
          return false;
        } finally {
          this.pendingBackgroundRequest = null;
        }
      })();

      return this.pendingBackgroundRequest;
    } catch (err) {
      console.warn('[riderLocationService] Failed to check background permission:', err);
      return false;
    }
  }

  /**
   * Prompts the rider for location permission.
   */
  public async requestPermissions(): Promise<boolean> {
    try {
      const servicesEnabled = await Location.hasServicesEnabledAsync();
      this.isGpsEnabled = servicesEnabled;

      if (!servicesEnabled) {
        this.state = 'gps_disabled';
        this.errorMessage = 'Device GPS location services are disabled. Please enable GPS in device settings.';
        this.notifyListeners();
        return false;
      }

      const { status } = await Location.requestForegroundPermissionsAsync();
      const granted = status === 'granted';

      if (!granted) {
        this.state = 'permission_required';
        this.errorMessage = 'Location permission is required during deliveries to broadcast live order progress to customers.';
        this.notifyListeners();
        return false;
      }

      this.errorMessage = null;
      if (this.state === 'permission_required' || this.state === 'gps_disabled') {
        this.state = 'idle';
      }
      this.notifyListeners();
      return true;
    } catch (err: any) {
      this.errorMessage = err.message || 'Failed to request location permissions.';
      this.notifyListeners();
      return false;
    }
  }

  /**
   * Acquires immediate single-shot GPS location fix.
   */
  public async getCurrentLocation(): Promise<LocationCoordinates | null> {
    try {
      const hasPermission = await this.checkPermissions();
      if (!hasPermission.foregroundGranted) {
        const granted = await this.requestPermissions();
        if (!granted) return null;
      }

      const pos = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.High,
      });

      const coords: LocationCoordinates = {
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        accuracy: pos.coords.accuracy,
        heading: pos.coords.heading,
        speed: pos.coords.speed,
        timestamp: pos.timestamp,
      };

      this.currentLocation = coords;
      this.notifyListeners();
      return coords;
    } catch (err: any) {
      console.warn('[riderLocationService] Failed to acquire current fix:', err);
      return null;
    }
  }

  /**
   * Starts real-time location tracking for an active order during out_for_delivery.
   */
  public async startTracking(orderId: string, token: string): Promise<boolean> {
    if (!orderId || !orderId.trim()) {
      throw new Error('Valid orderId is required to start location tracking.');
    }
    if (!token) {
      throw new Error('Authenticated session token is required for location tracking.');
    }

    // If already tracking this exact order, avoid re-subscribing
    if (this.activeOrderId === orderId && this.locationSubscription) {
      return true;
    }

    // Deduplicate concurrent startTracking calls for the same order
    if (this.startingOrderId === orderId && this.startTrackingPromise) {
      return this.startTrackingPromise;
    }

    this.startingOrderId = orderId;
    const runStart = async (): Promise<boolean> => {
      // Stop any existing tracking
      await this.stopTracking();

      this.activeOrderId = orderId;
      this.currentToken = token;
      this.state = 'waiting_for_gps';
      this.errorMessage = null;
      this.notifyListeners();

      // 1. Verify foreground permissions and GPS hardware
      const hasPerms = await this.requestPermissions();
      if (!hasPerms) {
        return false;
      }

      // 2. Initialize Socket connection for real-time delivery events
      try {
        riderSocketService.connect(token);
        riderSocketService.joinOrder(orderId);
      } catch (e) {
        console.warn('[riderLocationService] Socket initialization deferred to REST fallback:', e);
      }

      // 3. Obtain initial location immediately
      const initialCoords = await this.getCurrentLocation();
      if (initialCoords) {
        await this.transmitCoordinate(
          orderId,
          initialCoords.lat,
          initialCoords.lng,
          initialCoords.heading,
          initialCoords.speed,
          initialCoords.timestamp
        );
      }

      // 4. Start location watcher with balanced outdoor interval
      try {
        this.locationSubscription = await Location.watchPositionAsync(
          {
            accuracy: Location.Accuracy.High,
            timeInterval: 10000, // 10 seconds between updates
            distanceInterval: 15, // 15 meters distance threshold
          },
          async (location) => {
            const coords: LocationCoordinates = {
              lat: location.coords.latitude,
              lng: location.coords.longitude,
              accuracy: location.coords.accuracy,
              heading: location.coords.heading,
              speed: location.coords.speed,
              timestamp: location.timestamp,
            };

            this.currentLocation = coords;
            await this.transmitCoordinate(
              orderId,
              coords.lat,
              coords.lng,
              coords.heading,
              coords.speed,
              coords.timestamp
            );
          }
        );

        this.state = 'active';
        this.notifyListeners();

        // 5. Check / request background location strictly after Prominent Disclosure consent;
        // if user chooses "Not now", foreground tracking continues working uninterrupted.
        this.requestBackgroundPermissions().catch(() => false);

        return true;
      } catch (err: any) {
        this.state = 'interrupted';
        this.errorMessage = err.message || 'Failed to start GPS location listener.';
        this.notifyListeners();
        return false;
      }
    };

    this.startTrackingPromise = runStart().finally(() => {
      if (this.startingOrderId === orderId) {
        this.startingOrderId = null;
        this.startTrackingPromise = null;
      }
    });

    return this.startTrackingPromise;
  }

  /**
   * Dual transport transmission: Socket.IO primary with automatic REST fallback.
   * Discards stale coordinates and queues only the latest position during brief disconnections.
   */
  private async transmitCoordinate(
    orderId: string,
    lat: number,
    lng: number,
    heading?: number | null,
    speed?: number | null,
    timestamp?: number
  ): Promise<void> {
    if (this.isSyncing) {
      // Keep only latest coordinate in queue
      this.pendingCoord = { lat, lng, heading, speed, timestamp };
      return;
    }

    this.isSyncing = true;
    this.errorMessage = null;
    const monotonicTs = Math.max(Number(timestamp) || 0, Date.now(), this.lastEmittedTimestamp + 1);
    this.lastEmittedTimestamp = monotonicTs;

    try {
      // Strategy 1: Socket.IO (Primary)
      if (riderSocketService.isConnected()) {
        try {
          await riderSocketService.emitLocationUpdate(orderId, lat, lng, {
            heading,
            speed,
            timestamp: monotonicTs,
          });
          this.lastSyncedAt = new Date();
          this.syncTransport = 'socket';
          this.state = 'active';
          this.notifyListeners();
          return;
        } catch (socketErr: any) {
          if (String(socketErr?.message || '').toLowerCase().includes('out-of-order')) {
            // Stale timestamp discarded by server; do not warn or retry over REST
            return;
          }
          // Socket delivery failed, immediately fall through to REST
          console.warn('[riderLocationService] Socket transmission failed, falling back to REST:', socketErr);
        }
      }

      // Strategy 2: REST API Fallback
      const restResult = await riderOrderService.updateLocation(orderId, {
        lat,
        lng,
        heading,
        speed,
        timestamp: monotonicTs,
      });
      this.lastSyncedAt = restResult.updatedAt ? new Date(restResult.updatedAt) : new Date();
      this.syncTransport = 'rest';
      this.state = 'active';
      this.notifyListeners();
    } catch (err: any) {
      this.state = 'interrupted';
      this.errorMessage = err.message || 'Network interrupted. Location will re-sync upon connection.';
      this.notifyListeners();
    } finally {
      this.isSyncing = false;
      // Drain latest pending coordinate if any queued
      if (this.pendingCoord && this.activeOrderId === orderId) {
        const next = this.pendingCoord;
        this.pendingCoord = null;
        this.transmitCoordinate(orderId, next.lat, next.lng, next.heading, next.speed, next.timestamp);
      }
    }
  }

  /**
   * Stops tracking, clears listeners, and resets state (e.g. after delivery completion or logout).
   */
  public async stopTracking(): Promise<void> {
    if (this.locationSubscription) {
      this.locationSubscription.remove();
      this.locationSubscription = null;
    }

    this.activeOrderId = null;
    this.currentToken = null;
    this.pendingCoord = null;
    this.state = 'stopped';
    this.syncTransport = null;
    this.errorMessage = null;
    this.notifyListeners();
  }

  /**
   * Launches supported external navigation app to customer delivery destination.
   * Android: Google Maps geo intent
   * iOS: Apple Maps
   * Universal: Google Maps web URL
   */
  public async openTurnByTurnNavigation(
    destLat: number,
    destLng: number,
    label?: string
  ): Promise<void> {
    if (!destLat || !destLng || isNaN(destLat) || isNaN(destLng)) {
      throw new Error('Destination coordinates are invalid or missing.');
    }

    const cleanLabel = encodeURIComponent(label || 'Customer Delivery');

    if (Platform.OS === 'android') {
      const navUrl = `google.navigation:q=${destLat},${destLng}&mode=d`;
      const googleMapsUrl = `https://www.google.com/maps/dir/?api=1&destination=${destLat},${destLng}&travelmode=driving`;
      const geoUrl = `geo:${destLat},${destLng}?q=${destLat},${destLng}(${cleanLabel})`;

      try {
        await Linking.openURL(navUrl);
        return;
      } catch {
        try {
          await Linking.openURL(googleMapsUrl);
          return;
        } catch {
          await Linking.openURL(geoUrl);
          return;
        }
      }
    }

    if (Platform.OS === 'ios') {
      const appleMapsUrl = `maps:0,0?q=${cleanLabel}@${destLat},${destLng}`;
      const canOpenApple = await Linking.canOpenURL(appleMapsUrl).catch(() => false);
      if (canOpenApple) {
        await Linking.openURL(appleMapsUrl);
        return;
      }
    }

    // Universal Web Fallback
    const webMapsUrl = `https://www.google.com/maps/dir/?api=1&destination=${destLat},${destLng}`;
    await Linking.openURL(webMapsUrl);
  }

  /**
   * Calculates straight-line distance in kilometers using the Haversine formula.
   */
  public calculateDistanceKm(
    lat1: number,
    lon1: number,
    lat2: number,
    lon2: number
  ): number {
    if (!lat1 || !lon1 || !lat2 || !lon2) return 0;
    const R = 6371; // Earth radius in km
    const dLat = ((lat2 - lat1) * Math.PI) / 180;
    const dLon = ((lon2 - lon1) * Math.PI) / 180;
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos((lat1 * Math.PI) / 180) *
        Math.cos((lat2 * Math.PI) / 180) *
        Math.sin(dLon / 2) *
        Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return Math.round(R * c * 10) / 10;
  }
}

export const riderLocationService = new RiderLocationService();
export default riderLocationService;
