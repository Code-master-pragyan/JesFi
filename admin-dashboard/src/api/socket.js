/**
 * Centralized Socket.IO Client Service for Admin Dashboard
 * Manages authenticated WebSocket connection for shop managers and super admins.
 * Auto-joins role rooms on server (shop:shopId, user:userId).
 */

import { io } from 'socket.io-client';
import { getToken } from './client';

const resolveSocketUrl = () => {
  if (import.meta.env.VITE_SOCKET_URL) {
    return import.meta.env.VITE_SOCKET_URL.replace(/\/api\/?$/, '');
  }
  if (import.meta.env.VITE_API_URL) {
    return import.meta.env.VITE_API_URL.replace(/\/api\/?$/, '');
  }
  // In browser environments, dynamically target the serving host so phones & laptops on LAN connect seamlessly
  if (typeof window !== 'undefined' && window.location && window.location.hostname) {
    const proto = window.location.protocol;
    const host = window.location.hostname;
    return `${proto}//${host}:5000`;
  }
  return 'http://localhost:5000';
};

const SOCKET_URL = resolveSocketUrl();

class DashboardSocketService {
  constructor() {
    this.socket = null;
    this.currentToken = null;
    this.status = 'disconnected';
    this.statusListeners = new Set();
  }

  getStatus() {
    return this.status;
  }

  isConnected() {
    return this.socket !== null && this.socket.connected;
  }

  setStatus(newStatus) {
    if (this.status !== newStatus) {
      this.status = newStatus;
      this.statusListeners.forEach((listener) => {
        try {
          listener(newStatus);
        } catch (e) {
          console.warn('[dashboardSocket] Listener error:', e);
        }
      });
    }
  }

  subscribeStatus(listener) {
    this.statusListeners.add(listener);
    listener(this.status);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  connect(token) {
    const activeToken = token || getToken();
    if (!activeToken) {
      this.disconnect();
      return null;
    }

    if (this.socket && this.currentToken === activeToken && this.socket.connected) {
      return this.socket;
    }

    if (this.socket) {
      this.socket.disconnect();
      this.socket = null;
    }

    this.currentToken = activeToken;
    this.setStatus('connecting');

    this.socket = io(SOCKET_URL, {
      auth: { token: activeToken },
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: 10,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
      timeout: 10000
    });

    this.socket.on('connect', () => {
      this.setStatus('connected');
    });

    this.socket.on('disconnect', (reason) => {
      this.setStatus('disconnected');
    });

    this.socket.on('connect_error', (error) => {
      this.setStatus('error');
    });

    return this.socket;
  }

  disconnect() {
    if (this.socket) {
      this.socket.removeAllListeners();
      this.socket.disconnect();
      this.socket = null;
    }
    this.currentToken = null;
    this.setStatus('disconnected');
  }

  /**
   * Listen to an event safely with cleanup function returned
   */
  on(event, handler) {
    if (!this.socket) {
      this.connect();
    }
    if (this.socket) {
      this.socket.on(event, handler);
      return () => {
        if (this.socket) {
          this.socket.off(event, handler);
        }
      };
    }
    return () => {};
  }
}

export const socketService = new DashboardSocketService();
export default socketService;
