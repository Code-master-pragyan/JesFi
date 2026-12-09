/**
 * JesFi Customer Mobile App — Centralized Network Configuration (Stage 6.2.8)
 *
 * Supports Three Development Connection Modes:
 *   MODE A (LAN):      http://<LAN_IP>:5000       (Wi-Fi testing)
 *   MODE B (ADB):      http://127.0.0.1:5000      (USB Cable via adb reverse tcp:5000 tcp:5000)
 *   MODE C (EMULATOR): http://10.0.2.2:5000       (Android Studio Emulator)
 *   MODE D (MANUAL):   Custom IP override
 *   PRODUCTION:        Production backend endpoint
 */

import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { io } from 'socket.io-client';

export type NetworkMode = 'lan' | 'adb' | 'emulator' | 'manual' | 'production';

export interface NetworkConfigState {
  mode: NetworkMode;
  serverRootUrl: string; // e.g. http://192.168.1.41:5000
  apiBaseUrl: string;    // e.g. http://192.168.1.41:5000/api
  socketUrl: string;     // e.g. http://192.168.1.41:5000
  port: number;
  customHost?: string;
  isDev: boolean;
}

const STORAGE_KEY_MODE = '@jesfi_dev_network_mode';
const STORAGE_KEY_HOST = '@jesfi_dev_network_custom_host';

// Default port for JesFi backend
const DEFAULT_PORT = 5000;

// Default LAN IP configured in environment or fallback
const ENV_API_URL = process.env.EXPO_PUBLIC_API_URL ? process.env.EXPO_PUBLIC_API_URL.replace(/\/$/, '') : '';
const ENV_SOCKET_URL = process.env.EXPO_PUBLIC_SOCKET_URL ? process.env.EXPO_PUBLIC_SOCKET_URL.replace(/\/$/, '') : '';

// Extract host/ip from ENV_API_URL if available
function extractHostFromUrl(url: string): string {
  try {
    const match = url.match(/^https?:\/\/([^:/]+)/);
    return match ? match[1] : '';
  } catch {
    return '';
  }
}

const defaultLanHost = extractHostFromUrl(ENV_API_URL) || '192.168.1.41';

function resolveUrlsForMode(mode: NetworkMode, customHost?: string): { serverRootUrl: string; socketUrl: string } {
  if (mode === 'production' && ENV_API_URL) {
    return {
      serverRootUrl: ENV_API_URL,
      socketUrl: ENV_SOCKET_URL || ENV_API_URL.replace(/\/api\/?$/, ''),
    };
  }

  let host = defaultLanHost;
  if (mode === 'adb') {
    host = '127.0.0.1';
  } else if (mode === 'emulator') {
    host = '10.0.2.2';
  } else if (mode === 'manual' && customHost) {
    host = customHost.replace(/^https?:\/\//, '').replace(/:[0-9]+$/, '').replace(/\/.*$/, '');
  } else if (mode === 'lan') {
    host = defaultLanHost;
  }

  const root = `http://${host}:${DEFAULT_PORT}`;
  return {
    serverRootUrl: root,
    socketUrl: root,
  };
}

// Determine initial mode
function getInitialMode(): NetworkMode {
  if (process.env.NODE_ENV === 'production' || ENV_API_URL.startsWith('https://')) {
    return 'production';
  }
  if (ENV_API_URL.includes('127.0.0.1') || ENV_API_URL.includes('localhost')) {
    return 'adb';
  }
  if (ENV_API_URL.includes('10.0.2.2')) {
    return 'emulator';
  }
  return 'lan';
}

const initialMode = getInitialMode();
const initialUrls = resolveUrlsForMode(initialMode);

// Global active state
let activeState: NetworkConfigState = {
  mode: initialMode,
  serverRootUrl: initialUrls.serverRootUrl,
  apiBaseUrl: `${initialUrls.serverRootUrl}/api`,
  socketUrl: initialUrls.socketUrl,
  port: DEFAULT_PORT,
  isDev: typeof __DEV__ !== 'undefined' ? __DEV__ : process.env.NODE_ENV !== 'production',
};

// Listeners for network config changes
const listeners = new Set<(config: NetworkConfigState) => void>();

// Asynchronously hydrate persisted mode on app startup
(async () => {
  try {
    const [savedMode, savedHost] = await Promise.all([
      AsyncStorage.getItem(STORAGE_KEY_MODE),
      AsyncStorage.getItem(STORAGE_KEY_HOST),
    ]);

    if (
      savedMode &&
      !ENV_API_URL.startsWith('https://') &&
      process.env.NODE_ENV !== 'production' &&
      ['lan', 'adb', 'emulator', 'manual'].includes(savedMode)
    ) {
      const urls = resolveUrlsForMode(savedMode as NetworkMode, savedHost || undefined);
      activeState = {
        ...activeState,
        mode: savedMode as NetworkMode,
        serverRootUrl: urls.serverRootUrl,
        apiBaseUrl: `${urls.serverRootUrl}/api`,
        socketUrl: urls.socketUrl,
        customHost: savedHost || undefined,
      };
      listeners.forEach((l) => {
        try {
          l(activeState);
        } catch {}
      });
    }
  } catch (e) {
    // Non-blocking fallback
  }
})();

export const networkConfig = {
  get(): NetworkConfigState {
    return { ...activeState };
  },

  getServerRootUrl(): string {
    return activeState.serverRootUrl;
  },

  getApiBaseUrl(): string {
    return activeState.apiBaseUrl;
  },

  getSocketUrl(): string {
    return activeState.socketUrl;
  },

  getMode(): NetworkMode {
    return activeState.mode;
  },

  async setMode(mode: NetworkMode, customHost?: string): Promise<NetworkConfigState> {
    const urls = resolveUrlsForMode(mode, customHost);
    activeState = {
      ...activeState,
      mode,
      serverRootUrl: urls.serverRootUrl,
      apiBaseUrl: `${urls.serverRootUrl}/api`,
      socketUrl: urls.socketUrl,
      customHost: customHost || undefined,
    };

    try {
      await AsyncStorage.setItem(STORAGE_KEY_MODE, mode);
      if (customHost) {
        await AsyncStorage.setItem(STORAGE_KEY_HOST, customHost);
      } else {
        await AsyncStorage.removeItem(STORAGE_KEY_HOST);
      }
    } catch {}

    listeners.forEach((l) => {
      try {
        l({ ...activeState });
      } catch {}
    });

    return { ...activeState };
  },

  subscribe(listener: (config: NetworkConfigState) => void): () => void {
    listeners.add(listener);
    listener({ ...activeState });
    return () => {
      listeners.delete(listener);
    };
  },

  /**
   * Performs an authoritative health-check probe against backend /api/health.
   */
  async checkHealth(timeoutMs = 3500): Promise<{
    ok: boolean;
    status: number;
    latencyMs: number;
    data?: any;
    error?: string;
  }> {
    const start = Date.now();
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    const healthUrl = `${activeState.serverRootUrl}/api/health`;

    try {
      const res = await fetch(healthUrl, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller?.signal,
      });
      if (timer) clearTimeout(timer);
      const latencyMs = Date.now() - start;
      const data = await res.json().catch(() => ({}));
      return {
        ok: res.ok,
        status: res.status,
        latencyMs,
        data,
      };
    } catch (err: any) {
      if (timer) clearTimeout(timer);
      const latencyMs = Date.now() - start;
      return {
        ok: false,
        status: 0,
        latencyMs,
        error: err.name === 'AbortError' ? `Timeout after ${timeoutMs}ms` : (err.message || 'Network unreachable'),
      };
    }
  },

  /**
   * Quick Socket.IO handshake probe to test real-time connectivity.
   */
  async testSocket(token?: string, timeoutMs = 4000): Promise<{
    ok: boolean;
    latencyMs: number;
    message?: string;
    error?: string;
  }> {
    return new Promise((resolve) => {
      const start = Date.now();
      let finished = false;

      const testSocket = io(activeState.socketUrl, {
        auth: token ? { token } : undefined,
        transports: ['websocket', 'polling'],
        timeout: timeoutMs,
        reconnection: false,
        autoConnect: true,
      });

      const timer = setTimeout(() => {
        if (!finished) {
          finished = true;
          testSocket.disconnect();
          resolve({
            ok: false,
            latencyMs: Date.now() - start,
            error: `Timeout after ${timeoutMs}ms`,
          });
        }
      }, timeoutMs);

      testSocket.on('connect', () => {
        if (!finished) {
          finished = true;
          clearTimeout(timer);
          const latencyMs = Date.now() - start;
          testSocket.disconnect();
          resolve({ ok: true, latencyMs, message: 'Connected' });
        }
      });

      testSocket.on('connect_error', (err) => {
        if (!finished) {
          finished = true;
          clearTimeout(timer);
          const latencyMs = Date.now() - start;
          testSocket.disconnect();

          // Server rejected with auth error means Socket.IO transport is 100% ONLINE & responding!
          const isAuthChallenge =
            err.message && err.message.toLowerCase().includes('authentication failed');

          if (isAuthChallenge) {
            resolve({
              ok: true,
              latencyMs,
              message: token ? 'Auth Error' : 'Online (Guest)',
            });
          } else {
            resolve({
              ok: false,
              latencyMs,
              error: err.message || 'Connect error',
            });
          }
        }
      });
    });
  },
};

export default networkConfig;
