import { io, Socket } from 'socket.io-client';
import { API_URL } from './api';

export type TrackingConnectionState = 'connecting' | 'live' | 'reconnecting' | 'disconnected';

export interface RiderLocationUpdate {
  orderId: string;
  location: {
    lat: number;
    lng: number;
    heading?: number | null;
    speed?: number | null;
  };
  updatedAt?: string;
}

export interface TrackingCallbacks {
  onStatusChange?: (event: string, payload: any) => void;
  onRiderLocation?: (payload: RiderLocationUpdate) => void;
  onConnectionChange?: (status: TrackingConnectionState) => void;
}

/**
 * Calculates straight-line distance in kilometers between two coordinates using the Haversine formula.
 */
export function calculateHaversineKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  if (
    lat1 === undefined ||
    lon1 === undefined ||
    lat2 === undefined ||
    lon2 === undefined ||
    isNaN(lat1) ||
    isNaN(lon1) ||
    isNaN(lat2) ||
    isNaN(lon2)
  ) {
    return 0;
  }

  const R = 6371; // Earth's radius in kilometers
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

/**
 * Formats a distance in kilometers into a human-friendly string.
 */
export function formatDistanceKm(km: number): string {
  if (typeof km !== 'number' || !Number.isFinite(km)) return '';
  if (km <= 0) return 'Arriving now';
  if (km < 1) {
    const meters = Math.round(km * 1000);
    return `${meters} m away`;
  }
  return `${km.toFixed(1)} km away`;
}

class TrackingSocketService {
  private socket: Socket | null = null;
  private currentToken: string = '';
  private currentOrderId: string | null = null;
  private callbacks: TrackingCallbacks | null = null;
  private connectionState: TrackingConnectionState = 'disconnected';

  private setConnectionState(newState: TrackingConnectionState) {
    if (this.connectionState !== newState) {
      this.connectionState = newState;
      if (this.callbacks?.onConnectionChange) {
        this.callbacks.onConnectionChange(newState);
      }
    }
  }

  public getConnectionState(): TrackingConnectionState {
    return this.connectionState;
  }

  /**
   * Initializes or returns existing Socket.IO connection.
   */
  public initSocket(token: string): Socket {
    if (this.socket && this.currentToken === token && this.socket.connected) {
      return this.socket;
    }

    if (this.socket) {
      this.socket.disconnect();
      this.socket = null;
    }

    this.currentToken = token;
    this.setConnectionState('connecting');

    const socketUrl = API_URL.replace(/\/api\/?$/, '');

    this.socket = io(socketUrl, {
      auth: { token },
      extraHeaders: {
        Authorization: `Bearer ${token}`
      },
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: 25,
      reconnectionDelay: 1500,
      reconnectionDelayMax: 15000,
      randomizationFactor: 0.5,
      timeout: 12000
    });

    this.socket.on('connect', () => {
      this.setConnectionState('live');
      if (this.currentOrderId) {
        // Re-join order room upon connect or reconnect
        this.socket?.emit('order:join', { orderId: this.currentOrderId });
        this.socket?.emit('order:watch', { orderId: this.currentOrderId });
      }
    });

    this.socket.on('disconnect', (reason) => {
      if (reason === 'io server disconnect' || reason === 'io client disconnect') {
        this.setConnectionState('disconnected');
      } else {
        this.setConnectionState('reconnecting');
      }
    });

    this.socket.on('connect_error', () => {
      this.setConnectionState('disconnected');
    });

    if (this.socket.io && typeof this.socket.io.on === 'function') {
      this.socket.io.on('reconnect_attempt', () => {
        this.setConnectionState('reconnecting');
      });

      this.socket.io.on('reconnect', () => {
        this.setConnectionState('live');
        if (this.currentOrderId) {
          this.socket?.emit('order:join', { orderId: this.currentOrderId });
          this.socket?.emit('order:watch', { orderId: this.currentOrderId });
        }
      });
    }

    // Wire real-time status and rider location listeners
    const statusEvents = [
      'order:confirmed',
      'order:preparing',
      'order:ready_for_pickup',
      'order:rider_assigned',
      'order:out_for_delivery',
      'order:delivered',
      'order:cancelled'
    ];

    statusEvents.forEach((eventName) => {
      this.socket?.on(eventName, (payload: any) => {
        if (this.callbacks?.onStatusChange) {
          this.callbacks.onStatusChange(eventName, payload);
        }
      });
    });

    this.socket.on('rider:location_updated', (payload: RiderLocationUpdate) => {
      if (this.callbacks?.onRiderLocation) {
        this.callbacks.onRiderLocation(payload);
      }
    });

    return this.socket;
  }

  /**
   * Subscribes to real-time events for a specific order.
   */
  public subscribeToOrder(orderId: string, token: string, callbacks: TrackingCallbacks) {
    if (!orderId || !token) return;

    // If switching orders, leave the previous one
    if (this.currentOrderId && this.currentOrderId !== orderId) {
      this.unsubscribeFromOrder(this.currentOrderId);
    }

    this.currentOrderId = orderId;
    this.callbacks = callbacks;

    const s = this.initSocket(token);

    if (s.connected) {
      this.setConnectionState('live');
      s.emit('order:join', { orderId });
      s.emit('order:watch', { orderId });
    } else {
      this.setConnectionState('connecting');
    }
  }

  /**
   * Unsubscribes from the order room and detaches callbacks.
   */
  public unsubscribeFromOrder(orderId: string) {
    if (this.socket && this.socket.connected && orderId) {
      this.socket.emit('order:leave', { orderId });
    }
    if (this.currentOrderId === orderId) {
      this.currentOrderId = null;
      this.callbacks = null;
    }
  }

  /**
   * Completely disconnects socket.
   */
  public disconnect() {
    if (this.currentOrderId) {
      this.unsubscribeFromOrder(this.currentOrderId);
    }
    if (this.socket) {
      this.socket.disconnect();
      this.socket = null;
    }
    this.currentToken = '';
    this.setConnectionState('disconnected');
  }
}

export const trackingSocketService = new TrackingSocketService();
