import { config } from '../config/env';

export interface ApiResponse<T = any> {
  data: T;
  status: number;
}

export class ApiError extends Error {
  status: number;
  data: any;

  constructor(message: string, status: number, data?: any) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
  }
}

class ApiClient {
  private token: string | null = null;
  private onUnauthorizedCallback: (() => void) | null = null;

  setAuthToken(token: string | null) {
    this.token = token;
  }

  getAuthToken(): string | null {
    return this.token;
  }

  setOnUnauthorized(callback: () => void) {
    this.onUnauthorizedCallback = callback;
  }

  async request<T = any>(
    endpoint: string,
    options: RequestInit = {}
  ): Promise<T> {
    const safeOptions = options || {};
    const url = endpoint.startsWith('http')
      ? endpoint
      : `${config.apiBaseUrl}${endpoint.startsWith('/') ? '' : '/'}${endpoint}`;

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...((safeOptions.headers as Record<string, string>) || {}),
    };

    if (this.token && !headers['Authorization']) {
      headers['Authorization'] = `Bearer ${this.token}`;
    }

    const method = String(safeOptions.method || 'GET').toUpperCase();
    const isIdempotentRead = method === 'GET' || method === 'HEAD';
    const maxAttempts = isIdempotentRead ? 2 : 1;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), config.requestTimeoutMs);

      try {
        const response = await fetch(url, {
          ...safeOptions,
          headers,
          signal: controller.signal,
        });

        clearTimeout(timeoutId);

        const contentType = response.headers.get('content-type') || '';
        let data: any = null;

        if (contentType.includes('application/json')) {
          data = await response.json();
        } else {
          const text = await response.text();
          try {
            data = JSON.parse(text);
          } catch {
            data = text;
          }
        }

        if (!response.ok) {
          const isTransientGateway = response.status === 502 || response.status === 504;
          if (isIdempotentRead && isTransientGateway && attempt < maxAttempts) {
            await new Promise((r) => setTimeout(r, 500 + Math.round(Math.random() * 300)));
            continue;
          }

          if (response.status === 401 && this.onUnauthorizedCallback) {
            this.onUnauthorizedCallback();
          }

          const errorMessage =
            (data && typeof data === 'object' && (data.message || data.error)) ||
            `Request failed with status ${response.status}`;

          throw new ApiError(errorMessage, response.status, data);
        }

        return data as T;
      } catch (err: any) {
        clearTimeout(timeoutId);

        if (err instanceof ApiError) {
          throw err;
        }

        if (isIdempotentRead && attempt < maxAttempts) {
          await new Promise((r) => setTimeout(r, 500 + Math.round(Math.random() * 300)));
          continue;
        }

        if (err?.name === 'AbortError') {
          throw new ApiError('Request timed out. Please check your connection.', 408);
        }

        throw new ApiError(
          err?.message || 'Network request failed. Please check your internet connection.',
          0
        );
      }
    }

    throw new ApiError('Network request failed. Please check your internet connection.', 0);
  }

  get<T = any>(endpoint: string, headers?: Record<string, string>): Promise<T> {
    return this.request<T>(endpoint, { method: 'GET', headers });
  }

  post<T = any>(endpoint: string, body?: any, headers?: Record<string, string>): Promise<T> {
    return this.request<T>(endpoint, {
      method: 'POST',
      body: body ? JSON.stringify(body) : undefined,
      headers,
    });
  }

  patch<T = any>(endpoint: string, body?: any, headers?: Record<string, string>): Promise<T> {
    return this.request<T>(endpoint, {
      method: 'PATCH',
      body: body ? JSON.stringify(body) : undefined,
      headers,
    });
  }

  delete<T = any>(endpoint: string, headers?: Record<string, string>): Promise<T> {
    return this.request<T>(endpoint, { method: 'DELETE', headers });
  }
}

export const apiClient = new ApiClient();
export default apiClient;
