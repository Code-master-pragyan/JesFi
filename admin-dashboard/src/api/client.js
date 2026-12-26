/**
 * Centralized API Client for JesFi Unified Dashboard
 * Supports JSON and Multipart requests with automatic JWT Bearer injection,
 * consistent HTTP 401 handling, and meaningful error extraction.
 */

import { isProductionPortalHost } from '../utils/portalDomain.js';

const DEFAULT_PRODUCTION_API_ORIGIN = 'https://api.jesfi.in';
const DEFAULT_PRODUCTION_API_BASE = `${DEFAULT_PRODUCTION_API_ORIGIN}/api`;

export function normalizeDashboardRootUrl(rawUrl) {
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

export function isUnsafeDashboardProductionHost(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host.endsWith('.local') ||
    host.startsWith('127.') ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    host.startsWith('169.254.')
  ) {
    return true;
  }
  const m172 = host.match(/^172\.(\d+)\./);
  if (m172 && Number(m172[1]) >= 16 && Number(m172[1]) <= 31) return true;
  return !host.includes('.');
}

export function resolveDashboardEndpoints({
  viteApiUrl = import.meta.env?.VITE_API_URL,
  viteSocketUrl = import.meta.env?.VITE_SOCKET_URL,
  hostname = typeof window !== 'undefined' && window.location ? window.location.hostname : '',
  protocol = typeof window !== 'undefined' && window.location ? window.location.protocol : '',
  isProdBuild = Boolean(import.meta.env?.PROD),
} = {}) {
  const normalizedHost = String(hostname || '').toLowerCase();
  const isProdPortal = isProductionPortalHost(normalizedHost);
  const isLocalDevHost = Boolean(
    normalizedHost && (
      normalizedHost === 'localhost' ||
      normalizedHost === '127.0.0.1' ||
      isUnsafeDashboardProductionHost(normalizedHost)
    )
  );
  const mustEnforceProd = isProdPortal || (isProdBuild && !isLocalDevHost);

  if (mustEnforceProd) {
    let apiOrigin = DEFAULT_PRODUCTION_API_ORIGIN;
    if (typeof viteApiUrl === 'string' && viteApiUrl.trim()) {
      const candidate = normalizeDashboardRootUrl(viteApiUrl);
      if (candidate && candidate.startsWith('https://') && !isUnsafeDashboardProductionHost(new URL(candidate).hostname)) {
        apiOrigin = candidate;
      }
    }

    let socketUrl = apiOrigin;
    if (typeof viteSocketUrl === 'string' && viteSocketUrl.trim()) {
      const candidateSock = normalizeDashboardRootUrl(viteSocketUrl);
      if (candidateSock && candidateSock.startsWith('https://') && !isUnsafeDashboardProductionHost(new URL(candidateSock).hostname)) {
        socketUrl = candidateSock;
      }
    }

    return {
      apiOrigin,
      apiBase: `${apiOrigin}/api`,
      socketUrl,
      mode: 'production',
    };
  }

  let apiOrigin = normalizeDashboardRootUrl(viteApiUrl);
  if (!apiOrigin) {
    if (normalizedHost) {
      const proto = protocol === 'https:' ? 'https:' : 'http:';
      apiOrigin = `${proto}//${normalizedHost}:5000`;
    } else {
      apiOrigin = 'http://localhost:5000';
    }
  }

  const socketUrl = normalizeDashboardRootUrl(viteSocketUrl) || apiOrigin;
  return {
    apiOrigin,
    apiBase: `${apiOrigin}/api`,
    socketUrl,
    mode: 'development',
  };
}

const resolvedEndpoints = resolveDashboardEndpoints();
export const API_BASE = resolvedEndpoints.apiBase;
export const API_ORIGIN = resolvedEndpoints.apiOrigin;
export const DEFAULT_PROD_API = DEFAULT_PRODUCTION_API_BASE;
const TOKEN_KEY = 'jesfi_admin_token';

export const getToken = () => {
  try {
    return localStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
};

export const setToken = (token) => {
  try {
    if (token) {
      localStorage.setItem(TOKEN_KEY, token);
    } else {
      localStorage.removeItem(TOKEN_KEY);
    }
  } catch {
    // LocalStorage unavailable
  }
};

export const clearToken = () => {
  try {
    localStorage.removeItem(TOKEN_KEY);
  } catch {
    // LocalStorage unavailable
  }
};

// Custom API Error preserving status and backend message
export class ApiError extends Error {
  constructor(message, status = 500, data = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
  }
}

/**
 * Universal request wrapper
 * @param {string} endpoint - API path e.g. '/auth/login'
 * @param {object} options - Fetch options (method, headers, body)
 */
export async function apiClient(endpoint, options = {}) {
  const token = getToken();
  const headers = { ...options.headers };

  // Inject Bearer token if available
  if (token && !headers['Authorization']) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  // If body is NOT FormData, default to application/json
  const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;
  if (!isFormData && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  const url = `${API_BASE}${endpoint.startsWith('/') ? endpoint : `/${endpoint}`}`;

  let response;
  try {
    response = await fetch(url, {
      ...options,
      credentials: options.credentials || 'include',
      headers
    });
  } catch (networkErr) {
    throw new ApiError(networkErr.message || 'Network connection failed. Backend unreachable.', 0);
  }

  let data = null;
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    data = await response.json().catch(() => ({}));
  } else {
    data = await response.text().catch(() => '');
  }

  // Handle 401 Unauthorized: clear session and dispatch custom event for AuthContext / navigation
  if (response.status === 401) {
    clearToken();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('jesfi:auth_expired'));
    }
    const message = (data && data.message) || 'Session expired. Please sign in again.';
    throw new ApiError(message, 401, data);
  }

  if (!response.ok) {
    const message = (data && (data.message || data.error)) || `Request failed with status ${response.status}`;
    throw new ApiError(message, response.status, data);
  }

  return data;
}

export default apiClient;
