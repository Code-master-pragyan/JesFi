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

export function isCancellationError(err) {
  return Boolean(err && (err.isAborted || err.name === 'AbortError'));
}

export async function request(path, opts = {}, token = '') {
  const safeOpts = opts || {};
  const currentBase = String(networkConfig.getServerRootUrl() || '').replace(/\/+$/, '').replace(/\/api$/i, '');
  const rawPath = String(path || '');
  const normalizedPath = rawPath.startsWith('/') ? rawPath : `/${rawPath}`;
  const apiPath = normalizedPath === '/api' || normalizedPath.startsWith('/api/')
    ? normalizedPath
    : `/api${normalizedPath}`;
  const headers = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: 'Bearer ' + token } : {}),
    ...(safeOpts.headers || {})
  };

  const externalSignal = safeOpts.signal;
  const method = String(safeOpts.method || 'GET').toUpperCase();
  const isIdempotentRead = method === 'GET' || method === 'HEAD';
  const maxAttempts = isIdempotentRead ? 2 : 1;
  const timeoutMs = typeof safeOpts.timeoutMs === 'number' ? safeOpts.timeoutMs : 15000;

  let lastError = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (externalSignal?.aborted) {
      const cancelErr = new Error('Request cancelled');
      cancelErr.name = 'AbortError';
      cancelErr.isAborted = true;
      throw cancelErr;
    }

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    let timedOut = false;
    const timeoutId = controller
      ? setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, timeoutMs)
      : null;

    const onExternalAbort = () => controller?.abort();
    if (controller && externalSignal && typeof externalSignal.addEventListener === 'function') {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }

    try {
      const response = await fetch(currentBase + apiPath, {
        ...safeOpts,
        headers,
        ...(controller ? { signal: controller.signal } : {})
      });
      const contentType = String(response.headers?.get?.('content-type') || '').toLowerCase();
      const rawData = await response.json().catch(() => ({}));
      const data = rawData && typeof rawData === 'object' ? rawData : {};

      if (response.ok && contentType && !contentType.includes('application/json') && !rawData) {
        const proxyErr = new Error('Unexpected response received from server. Please try again.');
        proxyErr.isNetworkError = true;
        throw proxyErr;
      }

      if (!response.ok) {
        const isTransientGateway = response.status === 502 || response.status === 504;
        if (isIdempotentRead && isTransientGateway && attempt < maxAttempts) {
          const retryAfterRaw = response.headers?.get?.('retry-after');
          const retryAfterSec = retryAfterRaw ? Number(retryAfterRaw) : NaN;
          const backoffMs =
            Number.isFinite(retryAfterSec) && retryAfterSec > 0
              ? Math.min(5000, retryAfterSec * 1000)
              : Math.min(3500, Math.round((700 * Math.pow(2, attempt - 1)) * (0.5 + Math.random() * 0.5)));
          await new Promise((r) => setTimeout(r, backoffMs));
          continue;
        }
        const error = new Error(data.message || `Request failed (${response.status})`);
        error.status = response.status;
        if (data.code) error.code = data.code;
        error.data = data;
        throw error;
      }
      return data;
    } catch (err) {
      if (err?.status) throw err;
      if (externalSignal?.aborted || (!timedOut && isCancellationError(err))) {
        const cancelErr = new Error('Request cancelled');
        cancelErr.name = 'AbortError';
        cancelErr.isAborted = true;
        throw cancelErr;
      }
      const isTimeoutErr = err?.name === 'AbortError' || timedOut;
      if (isIdempotentRead && attempt < maxAttempts) {
        lastError = err;
        const backoffMs = Math.min(3000, Math.round((600 * Math.pow(2, attempt - 1)) * (0.5 + Math.random() * 0.5)));
        await new Promise((r) => setTimeout(r, backoffMs));
        continue;
      }
      if (isTimeoutErr) {
        const timeoutErr = new Error('Request timed out. Please check your internet connection and try again.');
        timeoutErr.isTimeout = true;
        timeoutErr.isNetworkError = true;
        throw timeoutErr;
      }
      const isDevMode = typeof __DEV__ !== 'undefined' && Boolean(__DEV__);
      const netErr = new Error(
        isDevMode
          ? `Cannot connect to JesFi server at ${currentBase}.\nCheck that the backend is running and your device is on the same Wi-Fi network.`
          : 'Unable to reach JesFi servers. Please check your internet connection and try again.'
      );
      netErr.originalError = err || lastError;
      netErr.isNetworkError = true;
      throw netErr;
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
      if (externalSignal && typeof externalSignal.removeEventListener === 'function') {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
    }
  }
}

export { networkConfig };
