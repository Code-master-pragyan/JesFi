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
  serverRootUrl: string; // e.g. http://192.168.1.41:5000 or https://api.jesfi.in
  apiBaseUrl: string;    // e.g. http://192.168.1.41:5000/api or https://api.jesfi.in/api
  socketUrl: string;     // e.g. http://192.168.1.41:5000 or https://api.jesfi.in
  port: number;
  customHost?: string;
  isDev: boolean;
  rejectedUnsafeEnv?: boolean;
}

const STORAGE_KEY_MODE = '@jesfi_dev_network_mode';
const STORAGE_KEY_HOST = '@jesfi_dev_network_custom_host';

export const DEFAULT_PRODUCTION_API_ROOT = 'https://api.jesfi.in';
const DEFAULT_PORT = 5000;

export function normalizeServerRootUrl(rawUrl?: string | null): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password || parsed.search || parsed.hash) return null;
    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    if (cleanPath !== '' && cleanPath !== '/api') return null;
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return null;
  }
}

export function isUnsafeProductionHost(hostname: string): boolean {
  const host = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '10.0.2.2' ||
    host === '10.0.3.2' ||
    host.endsWith('.local') ||
    host.startsWith('127.') ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    host.startsWith('169.254.')
  ) {
    return true;
  }
  const m172 = host.match(/^172\.(\d+)\./);
  if (m172) {
    const second = Number(m172[1]);
    if (second >= 16 && second <= 31) return true;
  }
  if (!host.includes('.')) return true;
  return false;
}

export function validateProductionEndpointUrl(rawUrl?: string | null): {
  ok: boolean;
  rootUrl: string | null;
  reason?: string;
} {
  const rootUrl = normalizeServerRootUrl(rawUrl);
  if (!rootUrl) {
    return { ok: false, rootUrl: null, reason: 'Malformed endpoint URL' };
  }
  const parsed = new URL(rootUrl);
  if (parsed.protocol !== 'https:') {
    return { ok: false, rootUrl: null, reason: 'Production endpoint must use HTTPS' };
  }
  if (isUnsafeProductionHost(parsed.hostname)) {
    return { ok: false, rootUrl: null, reason: 'Production endpoint cannot target localhost, emulator, or private LAN hosts' };
  }
  return { ok: true, rootUrl };
}

export function resolveNetworkConfigForEnv(opts: {
  envApiUrl?: string;
  envSocketUrl?: string;
  nodeEnv?: string;
  isDevRuntime?: boolean;
} = {}): {
  mode: NetworkMode;
  serverRootUrl: string;
  apiBaseUrl: string;
  socketUrl: string;
  rejectedUnsafeEnv: boolean;
} {
  const rawApi = typeof opts.envApiUrl === 'string' ? opts.envApiUrl.trim() : '';
  const rawSocket = typeof opts.envSocketUrl === 'string' ? opts.envSocketUrl.trim() : '';
  const isProdRuntime = opts.nodeEnv === 'production' || opts.isDevRuntime === false;
  const normalizedApi = normalizeServerRootUrl(rawApi);

  if (isProdRuntime || (normalizedApi && normalizedApi.startsWith('https://'))) {
    let rejectedUnsafeEnv = false;
    let serverRootUrl = DEFAULT_PRODUCTION_API_ROOT;

    if (rawApi) {
      const check = validateProductionEndpointUrl(rawApi);
      if (check.ok && check.rootUrl) {
        serverRootUrl = check.rootUrl;
      } else {
        rejectedUnsafeEnv = true;
        console.warn(`[networkConfig] Rejected unsafe production API URL (${check.reason}); using ${DEFAULT_PRODUCTION_API_ROOT}`);
      }
    }

    let socketUrl = serverRootUrl;
    if (rawSocket) {
      const sockCheck = validateProductionEndpointUrl(rawSocket);
      if (sockCheck.ok && sockCheck.rootUrl) {
        socketUrl = sockCheck.rootUrl;
      } else {
        rejectedUnsafeEnv = true;
        console.warn(`[networkConfig] Rejected unsafe production Socket URL (${sockCheck.reason}); using ${serverRootUrl}`);
      }
    }

    return {
      mode: 'production',
      serverRootUrl,
      apiBaseUrl: `${serverRootUrl}/api`,
      socketUrl,
      rejectedUnsafeEnv,
    };
  }

  let mode: NetworkMode = 'lan';
  if (rawApi.includes('127.0.0.1') || rawApi.includes('localhost')) {
    mode = 'adb';
  } else if (rawApi.includes('10.0.2.2')) {
    mode = 'emulator';
  }

  let host = '192.168.1.41';
  if (mode === 'adb') host = '127.0.0.1';
  else if (mode === 'emulator') host = '10.0.2.2';
  else if (normalizedApi) {
    try {
      host = new URL(normalizedApi).hostname || host;
    } catch {}
  }

  const root = `http://${host}:${DEFAULT_PORT}`;
  return {
    mode,
    serverRootUrl: root,
    apiBaseUrl: `${root}/api`,
    socketUrl: normalizeServerRootUrl(rawSocket) || root,
    rejectedUnsafeEnv: false,
  };
}

const IS_DEV_RUNTIME = typeof __DEV__ !== 'undefined' ? __DEV__ : process.env.NODE_ENV !== 'production';
const IS_PRODUCTION_LOCKED = !IS_DEV_RUNTIME || process.env.NODE_ENV === 'production';

// Default LAN IP configured in environment or fallback
const ENV_API_URL = normalizeServerRootUrl(process.env.EXPO_PUBLIC_API_URL) || '';
const ENV_SOCKET_URL = normalizeServerRootUrl(process.env.EXPO_PUBLIC_SOCKET_URL) || '';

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

function resolveUrlsForMode(mode: NetworkMode, customHost?: string): { serverRootUrl: string; socketUrl: string; rejectedUnsafeEnv: boolean } {
  if (mode === 'production' || IS_PRODUCTION_LOCKED) {
    const resolved = resolveNetworkConfigForEnv({
      envApiUrl: process.env.EXPO_PUBLIC_API_URL,
      envSocketUrl: process.env.EXPO_PUBLIC_SOCKET_URL,
      nodeEnv: process.env.NODE_ENV,
      isDevRuntime: IS_DEV_RUNTIME,
    });
    return {
      serverRootUrl: resolved.serverRootUrl,
      socketUrl: resolved.socketUrl,
      rejectedUnsafeEnv: resolved.rejectedUnsafeEnv,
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
    rejectedUnsafeEnv: false,
  };
}

const initialResolved = resolveNetworkConfigForEnv({
  envApiUrl: process.env.EXPO_PUBLIC_API_URL,
  envSocketUrl: process.env.EXPO_PUBLIC_SOCKET_URL,
  nodeEnv: process.env.NODE_ENV,
  isDevRuntime: IS_DEV_RUNTIME,
});

// Global active state
let activeState: NetworkConfigState = {
  mode: initialResolved.mode,
  serverRootUrl: initialResolved.serverRootUrl,
  apiBaseUrl: initialResolved.apiBaseUrl,
  socketUrl: initialResolved.socketUrl,
  port: DEFAULT_PORT,
  isDev: IS_DEV_RUNTIME,
  rejectedUnsafeEnv: initialResolved.rejectedUnsafeEnv,
};

// Listeners for network config changes
const listeners = new Set<(config: NetworkConfigState) => void>();

// Asynchronously hydrate persisted mode on app startup (development only)
(async () => {
  try {
    if (IS_PRODUCTION_LOCKED || initialResolved.mode === 'production') {
      return;
    }
    const [savedMode, savedHost] = await Promise.all([
      AsyncStorage.getItem(STORAGE_KEY_MODE),
      AsyncStorage.getItem(STORAGE_KEY_HOST),
    ]);

    if (
      savedMode &&
      !ENV_API_URL.startsWith('https://') &&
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
    const effectiveMode: NetworkMode = IS_PRODUCTION_LOCKED ? 'production' : mode;
    const urls = resolveUrlsForMode(effectiveMode, customHost);
    activeState = {
      ...activeState,
      mode: effectiveMode,
      serverRootUrl: urls.serverRootUrl,
      apiBaseUrl: `${urls.serverRootUrl}/api`,
      socketUrl: urls.socketUrl,
      customHost: effectiveMode === 'production' ? undefined : (customHost || undefined),
      rejectedUnsafeEnv: urls.rejectedUnsafeEnv,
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
