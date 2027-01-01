import { io, Socket } from 'socket.io-client';
import { config } from '../config/env';

export type SocketConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'reconnecting';

export interface LocationUpdateAck {
  success: boolean;
  orderId?: string;
  location?: {
    lat: number;
    lng: number;
    updatedAt?: string;
  };
  message?: string;
}

class RiderSocketService {
  private socket: Socket | null = null;
  private currentToken: string | null = null;
  private status: SocketConnectionStatus = 'disconnected';
  private statusListeners: Set<(status: SocketConnectionStatus) => void> = new Set();
  private notificationListeners: Set<(notification: any) => void> = new Set();

  private setStatus(newStatus: SocketConnectionStatus) {
    if (this.status !== newStatus) {
      this.status = newStatus;
      this.statusListeners.forEach((listener) => {
        try {
          listener(newStatus);
        } catch (e) {
          console.warn('[riderSocketService] Error in status listener:', e);
        }
      });
    }
  }

  public getStatus(): SocketConnectionStatus {
    return this.status;
  }

  public isConnected(): boolean {
    return this.socket !== null && this.socket.connected && this.status === 'connected';
  }

  public subscribeStatus(listener: (status: SocketConnectionStatus) => void): () => void {
    this.statusListeners.add(listener);
    listener(this.status);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  public subscribeNotifications(listener: (notification: any) => void): () => void {
    this.notificationListeners.add(listener);
    return () => {
      this.notificationListeners.delete(listener);
    };
  }

  /**
   * Initializes or reuses authenticated Socket.IO connection.
   */
  public connect(token: string): Socket {
    if (!token) {
      throw new Error('Token is required to establish Socket.IO connection.');
    }

    if (this.socket && this.currentToken === token && this.socket.connected) {
      return this.socket;
    }

    if (this.socket) {
      this.socket.disconnect();
      this.socket = null;
    }

    this.currentToken = token;
    this.setStatus('connecting');

    this.socket = io(config.socketUrl, {
      auth: { token },
      extraHeaders: {
        Authorization: `Bearer ${token}`,
      },
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: 25,
      reconnectionDelay: 1500,
      reconnectionDelayMax: 15000,
      randomizationFactor: 0.5,
      timeout: 12000,
    });

    this.socket.on('connect', () => {
      this.setStatus('connected');
    });

    this.socket.on('disconnect', (reason) => {
      if (reason === 'io server disconnect' || reason === 'io client disconnect') {
        this.setStatus('disconnected');
      } else {
        this.setStatus('reconnecting');
      }
    });

    this.socket.on('connect_error', () => {
      this.setStatus('disconnected');
    });

    this.socket.on('reconnect_attempt', () => {
      this.setStatus('reconnecting');
    });

    this.socket.on('reconnect', () => {
      this.setStatus('connected');
    });

    this.socket.on('notification:new', (payload) => {
      this.notificationListeners.forEach((listener) => {
        try {
          listener(payload);
        } catch (e) {
          console.warn('[riderSocketService] Error in notification listener:', e);
        }
      });
    });

    return this.socket;
  }

  /**
   * Joins an order room to receive order updates.
   */
  public joinOrder(orderId: string): void {
    if (this.socket && this.socket.connected) {
      this.socket.emit('order:join', { orderId });
    }
  }

  /**
   * Transmits live GPS coordinate update to backend via Socket.IO ('rider:location_update').
   * Returns a promise that resolves with the server acknowledgment.
   */
  public emitLocationUpdate(
    orderId: string,
    lat: number,
    lng: number,
    options?: {
      heading?: number | null;
      speed?: number | null;
      timestamp?: number | string | Date;
    }
  ): Promise<LocationUpdateAck> {
    return new Promise((resolve, reject) => {
      if (!this.socket || !this.socket.connected) {
        return reject(new Error('Socket.IO is disconnected. Fallback to REST.'));
      }

      let ackTimeout: NodeJS.Timeout | null = setTimeout(() => {
        ackTimeout = null;
        reject(new Error('Socket location update timed out.'));
      }, 5000);

      this.socket.emit(
        'rider:location_update',
        {
          orderId,
          lat,
          lng,
          heading: options?.heading,
          speed: options?.speed,
          timestamp: options?.timestamp || new Date().toISOString(),
        },
        (ack: LocationUpdateAck) => {
          if (ackTimeout) {
            clearTimeout(ackTimeout);
            ackTimeout = null;
          }

          if (ack && ack.success) {
            resolve(ack);
          } else {
            reject(new Error(ack?.message || 'Server rejected location update.'));
          }
        }
      );
    });
  }

  /**
   * Disconnects the socket and clears listeners upon logout.
   */
  public disconnect(): void {
    if (this.socket) {
      this.socket.removeAllListeners();
      this.socket.disconnect();
      this.socket = null;
    }
    this.currentToken = null;
    this.setStatus('disconnected');
  }
}

export const riderSocketService = new RiderSocketService();
export default riderSocketService;
