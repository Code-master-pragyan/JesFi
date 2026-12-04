import { networkConfig } from './networkConfig';

/**
 * JesFi Rider App — Centralized Environment & Network Configuration
 * Connects directly to the existing JesFi Version 2.0 backend infrastructure
 * with multi-mode support (LAN, ADB Reverse USB, Emulator).
 * Supports EXPO_PUBLIC_API_URL, EXPO_PUBLIC_SOCKET_URL, and 10.0.2.2 emulator fallback via networkConfig.
 */
export const config = {
  // Base HTTP API endpoint (e.g. http://10.0.2.2:5000/api or http://192.168.1.41:5000/api)
  get apiBaseUrl(): string {
    return networkConfig.getApiBaseUrl();
  },

  // Raw server root URL (for uploads and health checks)
  get serverRootUrl(): string {
    return networkConfig.getServerRootUrl();
  },

  // Socket.IO server connection URL
  get socketUrl(): string {
    return networkConfig.getSocketUrl();
  },

  // HTTP Request timeout in milliseconds
  requestTimeoutMs: 15000,

  // GPS tracking intervals
  locationIntervalMs: 5000,
  locationFastestIntervalMs: 3000,

  // App Identity
  appName: 'JesFi Rider',
  appVersion: '1.0.0',
  bundleId: 'com.jesfi.rider',
};

export { networkConfig };
export default config;
