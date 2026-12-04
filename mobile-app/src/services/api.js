import { networkConfig } from '../config/networkConfig';

export let API_URL = networkConfig.getServerRootUrl();
export let SOCKET_URL = networkConfig.getSocketUrl();

// Keep exported URLs synchronized with active network mode
networkConfig.subscribe((cfg) => {
  API_URL = cfg.serverRootUrl;
  SOCKET_URL = cfg.socketUrl;
});

/**
 * Perform health-check probe against backend /api/health.
 */
export async function checkBackendHealth(timeoutMs = 4000) {
  return networkConfig.checkHealth(timeoutMs);
}

export async function request(path, opts = {}, token = '') {
  const currentBase = networkConfig.getServerRootUrl();
  const apiPath = path.startsWith('/api/') ? path : '/api' + path;
  const headers = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: 'Bearer ' + token } : {}),
    ...(opts.headers || {})
  };
  
  try {
    const response = await fetch(currentBase + apiPath, { ...opts, headers });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(data.message || `Request failed (${response.status})`);
      error.status = response.status;
      error.data = data;
      throw error;
    }
    return data;
  } catch (err) {
    if (err.status) throw err;
    // Network / connectivity failure
    const netErr = new Error(
      `Cannot connect to JesFi server at ${currentBase}.\n` +
      `Check that the backend is running and your device is on the same Wi-Fi network (or switch to USB ADB mode in Dev Diagnostics).`
    );
    netErr.originalError = err;
    netErr.isNetworkError = true;
    throw netErr;
  }
}

export { networkConfig };
