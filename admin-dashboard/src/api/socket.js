/**
 * Centralized Socket.IO Client Service for Admin & Manager Dashboard
 * Supports both Bearer token auth (localhost) and HttpOnly cookie auth (*.jesfi.in),
 * preserves event listeners across reconnects, and avoids destroying connecting sockets.
 */

import { io } from 'socket.io-client';
import { getToken } from './client';
import { isProductionPortalHost } from '../utils/portalDomain';

const resolveSocketUrl = () => {
  if (import.meta.env.VITE_SOCKET_URL) {
    return import.meta.env.VITE_SOCKET_URL.replace(/\/api\/?$/, '');
  }
  if (import.meta.env.VITE_API_URL) {
    return import.meta.env.VITE_API_URL.replace(/\/api\/?$/, '');
  }
  // Dynamically target serving host on LAN/production fallback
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
    this.currentAuthKey = null;
    this.status = 'disconnected';
    this.statusListeners = new Set();
    this.eventListeners = new Map();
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

  bindAllRegisteredListeners(targetSocket) {
    for (const [event, handlers] of this.eventListeners.entries()) {
      for (const handler of handlers) {
        targetSocket.off(event, handler);
        targetSocket.on(event, handler);
      }
    }
  }

  connect(token, allowCookieAuth = false) {
    const activeToken = token || getToken();
    const canUseCookieAuth = Boolean(allowCookieAuth) || isProductionPortalHost();

    if (!activeToken && !canUseCookieAuth) {
      this.disconnect();
      return null;
    }

    const desiredAuthKey = activeToken || '__cookie__';

    // Reuse existing connected OR currently-connecting socket so child pages never kill parent listeners
    if (this.socket && this.currentAuthKey === desiredAuthKey) {
      if (this.socket.connected || this.socket.active) {
        return this.socket;
      }
    }

    if (this.socket) {
      this.socket.removeAllListeners();
      this.socket.disconnect();
      this.socket = null;
    }

    this.currentAuthKey = desiredAuthKey;
    this.setStatus('connecting');

    this.socket = io(SOCKET_URL, {
      auth: activeToken ? { token: activeToken } : {},
      withCredentials: true,
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
      timeout: 15000
    });

    this.socket.on('connect', () => {
      this.setStatus('connected');
    });

    this.socket.on('disconnect', () => {
      this.setStatus('disconnected');
    });

    this.socket.on('connect_error', () => {
      this.setStatus('error');
    });

    this.bindAllRegisteredListeners(this.socket);

    return this.socket;
  }

  disconnect() {
    if (this.socket) {
      this.socket.removeAllListeners();
      this.socket.disconnect();
      this.socket = null;
    }
    this.currentAuthKey = null;
    this.setStatus('disconnected');
  }

  /**
   * Listen to an event safely with persistence across reconnects and cleanup returned.
   */
  on(event, handler) {
    if (!event || typeof handler !== 'function') return () => {};

    if (!this.eventListeners.has(event)) {
      this.eventListeners.set(event, new Set());
    }
    this.eventListeners.get(event).add(handler);

    if (!this.socket) {
      this.connect(null, isProductionPortalHost());
    }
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
      if (this.socket) {
        this.socket.off(event, handler);
      }
    };
  }
}

export const socketService = new DashboardSocketService();
export default socketService;
