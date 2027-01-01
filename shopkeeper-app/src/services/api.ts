const DEFAULT_API_ROOT = 'https://api.jesfi.in';

let unauthorizedHandler: (() => void) | null = null;

export function registerUnauthorizedHandler(cb: (() => void) | null) {
  unauthorizedHandler = cb;
}

export function normalizeShopkeeperRootUrl(rawUrl?: string | null): string | null {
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

export function resolveShopkeeperNetworkConfig(opts: {
  envApiUrl?: string;
  envSocketUrl?: string;
  nodeEnv?: string;
  isDevRuntime?: boolean;
} = {}): { apiBaseUrl: string; socketBaseUrl: string; serverRootUrl: string; rejectedUnsafeEnv: boolean } {
  const rawApi = typeof opts.envApiUrl === 'string' ? opts.envApiUrl.trim() : '';
  const rawSocket = typeof opts.envSocketUrl === 'string' ? opts.envSocketUrl.trim() : '';
  const isProdRuntime = opts.nodeEnv === 'production' || opts.isDevRuntime === false;

  let rejectedUnsafeEnv = false;
  let serverRootUrl = normalizeShopkeeperRootUrl(rawApi) || DEFAULT_API_ROOT;

  if (isProdRuntime) {
    serverRootUrl = DEFAULT_API_ROOT;
    if (rawApi) {
      const candidate = normalizeShopkeeperRootUrl(rawApi);
      if (candidate && candidate.startsWith('https://') && !isUnsafeProductionHost(new URL(candidate).hostname)) {
        serverRootUrl = candidate;
      } else {
        rejectedUnsafeEnv = true;
      }
    }
  } else if (rawApi && !normalizeShopkeeperRootUrl(rawApi)) {
    rejectedUnsafeEnv = true;
    serverRootUrl = DEFAULT_API_ROOT;
  }

  let socketBaseUrl = serverRootUrl;
  if (rawSocket) {
    const candidateSocket = normalizeShopkeeperRootUrl(rawSocket);
    if (isProdRuntime) {
      if (candidateSocket && candidateSocket.startsWith('https://') && !isUnsafeProductionHost(new URL(candidateSocket).hostname)) {
        socketBaseUrl = candidateSocket;
      } else {
        rejectedUnsafeEnv = true;
        socketBaseUrl = serverRootUrl;
      }
    } else if (candidateSocket) {
      socketBaseUrl = candidateSocket;
    } else {
      rejectedUnsafeEnv = true;
    }
  }

  return {
    serverRootUrl,
    apiBaseUrl: `${serverRootUrl}/api`,
    socketBaseUrl,
    rejectedUnsafeEnv,
  };
}

const IS_DEV_RUNTIME = typeof __DEV__ !== 'undefined' ? __DEV__ : process.env.NODE_ENV !== 'production';

export function getApiBaseUrl(): string {
  return resolveShopkeeperNetworkConfig({
    envApiUrl: process.env.EXPO_PUBLIC_API_URL,
    envSocketUrl: process.env.EXPO_PUBLIC_SOCKET_URL,
    nodeEnv: process.env.NODE_ENV,
    isDevRuntime: IS_DEV_RUNTIME,
  }).apiBaseUrl;
}

export function getSocketBaseUrl(): string {
  return resolveShopkeeperNetworkConfig({
    envApiUrl: process.env.EXPO_PUBLIC_API_URL,
    envSocketUrl: process.env.EXPO_PUBLIC_SOCKET_URL,
    nodeEnv: process.env.NODE_ENV,
    isDevRuntime: IS_DEV_RUNTIME,
  }).socketBaseUrl;
}

export async function apiRequest<T = any>(
  path: string,
  options: RequestInit = {},
  token?: string
): Promise<T> {
  const baseUrl = getApiBaseUrl();
  const url = `${baseUrl}${path.startsWith('/') ? path : `/${path}`}`;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined)
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeout = setTimeout(() => controller?.abort(), 15000);

  try {
    const res = await fetch(url, {
      ...options,
      headers,
      signal: controller?.signal
    });
    const text = await res.text();
    let json: any = null;
    try {
      json = text ? JSON.parse(text) : {};
    } catch {
      json = { success: false, message: text || `HTTP ${res.status}` };
    }

    if (!res.ok) {
      if (res.status === 401 && token && unauthorizedHandler) {
        unauthorizedHandler();
      }
      const err: any = new Error(json?.message || `Request failed (${res.status})`);
      err.status = res.status;
      err.data = json;
      throw err;
    }

    return json as T;
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      const timeoutErr: any = new Error('Connection timed out. Retrying...');
      timeoutErr.isTimeout = true;
      throw timeoutErr;
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}
