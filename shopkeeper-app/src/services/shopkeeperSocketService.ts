import { io, Socket } from 'socket.io-client';
import { getSocketBaseUrl } from './api';

type EventHandler = (payload: any) => void;
type StatusListener = (connected: boolean) => void;

class ShopkeeperSocketService {
  private socket: Socket | null = null;
  private activeToken: string = '';
  private statusListeners = new Set<StatusListener>();
  private eventListeners = new Map<string, Set<EventHandler>>();

  private bindAllRegisteredListeners(targetSocket: Socket) {
    for (const [event, handlers] of this.eventListeners.entries()) {
      for (const handler of handlers) {
        targetSocket.off(event, handler);
        targetSocket.on(event, handler);
      }
    }
  }

  connect(token: string) {
    if (!token) return;
    if (this.socket && this.activeToken === token) {
      if (!this.socket.connected && !this.socket.active) {
        this.socket.connect();
      }
      return;
    }
    if (this.socket) {
      this.socket.removeAllListeners();
      this.socket.disconnect();
      this.socket = null;
    }

    this.activeToken = token;
    const socketUrl = getSocketBaseUrl();
    this.socket = io(socketUrl, {
      auth: { token },
      transports: ['polling', 'websocket'],
      upgrade: true,
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1500,
      reconnectionDelayMax: 8000,
      timeout: 20000
    });

    this.socket.on('connect', () => {
      this.statusListeners.forEach((cb) => cb(true));
    });

    this.socket.on('disconnect', () => {
      this.statusListeners.forEach((cb) => cb(false));
    });

    this.socket.on('connect_error', (err) => {
      console.warn('[ShopkeeperSocket] Connect error:', err?.message || err);
      this.statusListeners.forEach((cb) => cb(false));
    });

    this.bindAllRegisteredListeners(this.socket);
  }

  disconnect() {
    this.activeToken = '';
    if (this.socket) {
      this.socket.removeAllListeners();
      this.socket.disconnect();
      this.socket = null;
    }
    this.statusListeners.forEach((cb) => cb(false));
  }

  isConnected(): boolean {
    return Boolean(this.socket?.connected);
  }

  subscribeStatus(cb: StatusListener): () => void {
    this.statusListeners.add(cb);
    cb(this.isConnected());
    return () => {
      this.statusListeners.delete(cb);
    };
  }

  on(event: string, handler: EventHandler): () => void {
    if (!event || typeof handler !== 'function') return () => {};
    if (!this.eventListeners.has(event)) {
      this.eventListeners.set(event, new Set());
    }
    this.eventListeners.get(event)!.add(handler);

    if (this.socket) {
      this.socket.off(event, handler);
      this.socket.on(event, handler);
    }

    return () => {
      const set = this.eventListeners.get(event);
      if (set) {
        set.delete(handler);
        if (set.size === 0) {
          this.eventListeners.delete(event);
        }
      }
      this.socket?.off(event, handler);
    };
  }
}

export const shopkeeperSocketService = new ShopkeeperSocketService();
