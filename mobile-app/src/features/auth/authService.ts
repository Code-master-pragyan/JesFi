/**
 * JesFi Production Customer Authentication Service (Stage 6.2.2 Remediation)
 *
 * Exclusively communicates with authoritative backend authentication endpoints:
 * - POST /api/auth/otp/request
 * - POST /api/auth/otp/verify
 * - GET  /api/auth/me
 *
 * Security Invariants:
 * 1. Zero mock tokens or fabricated JWT bypasses.
 * 2. Failed backend requests strictly remain failures; no silent fallbacks.
 * 3. Enforces customer-only role boundary: Non-customer roles are rejected.
 * 4. Stored tokens must be genuine backend-issued JWTs.
 */

import { Platform } from 'react-native';
import { authStorageService, StoredUser } from '../../services/authStorageService';
import { API_URL } from '../../services/api';

export interface CustomerUser {
  id: string;
  _id?: string;
  name: string;
  phone: string;
  email?: string;
  role: 'customer';
  coins?: number;
  addresses?: any[];
  shop?: any;
  town?: any;
}

export interface GuestUser {
  id: string;
  name: string;
  phone: string;
  role: 'guest';
}

export type CustomerSessionUser = CustomerUser | GuestUser;

export interface AuthResult {
  success: boolean;
  user?: CustomerUser;
  token?: string;
  error?: string;
  message?: string;
  demoCode?: string;
  isNetworkError?: boolean;
}

export interface RestoreSessionResult {
  authenticated: boolean;
  user: CustomerUser | null;
  token: string | null;
  error?: string;
  isNetworkError?: boolean;
}

/**
 * Standard test credentials for development/testing environments.
 * These match the backend development seed OTP configuration.
 */
export const TEST_CREDENTIALS = {
  countryCode: '+91',
  phone: '9999900000',
  otp: '123456'
} as const;

export const DEMO_CREDENTIALS = TEST_CREDENTIALS;

/**
 * Safely decode JWT payload without external library dependencies.
 */
export function decodeJwtPayload(token: string): any {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    let decoded = '';
    if (typeof atob === 'function') {
      decoded = atob(base64);
    } else if (typeof Buffer !== 'undefined') {
      decoded = Buffer.from(base64, 'base64').toString('utf8');
    } else {
      return null;
    }
    return JSON.parse(decoded);
  } catch {
    return null;
  }
}

class AuthService {
  /**
   * Request a 6-digit OTP from the backend.
   * Calls POST /api/auth/otp/request.
   * Strictly reports errors if network fails or backend rejects; never fabricates success.
   */
  async requestOtp(phone: string): Promise<AuthResult> {
    const cleaned = phone.replace(/\D/g, '').slice(-10);
    if (cleaned.length !== 10) {
      return {
        success: false,
        error: 'Please enter a valid 10-digit Indian mobile number.'
      };
    }

    try {
      const res = await fetch(`${API_URL}/api/auth/otp/request`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: cleaned })
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return {
          success: false,
          error: data.message || 'Failed to request verification code.'
        };
      }

      return {
        success: true,
        message: data.message || `Verification code sent to +91 ${cleaned}.`,
        demoCode: data.demoCode
      };
    } catch {
      return {
        success: false,
        error: 'Unable to connect to JesFi server. Please check your network connection and try again.',
        isNetworkError: true
      };
    }
  }

  /**
   * Verify entered OTP with the authoritative backend.
   * Calls POST /api/auth/otp/verify.
   * Validates role boundary: Non-customer roles are strictly rejected.
   * Strictly reports errors on failure; NEVER falls back to mock token.
   */
  async verifyOtp(phone: string, otp: string): Promise<AuthResult> {
    const cleanedPhone = phone.replace(/\D/g, '').slice(-10);
    const cleanedOtp = otp.trim();

    if (cleanedPhone.length !== 10) {
      return {
        success: false,
        error: 'Please enter a valid 10-digit Indian mobile number.'
      };
    }

    if (!cleanedOtp || cleanedOtp.length !== 6) {
      return {
        success: false,
        error: 'Please enter the complete 6-digit verification code.'
      };
    }

    try {
      const response = await fetch(`${API_URL}/api/auth/otp/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: cleanedPhone, otp: cleanedOtp })
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        return {
          success: false,
          error: data.message || 'Invalid verification code. Please check and try again.'
        };
      }

      if (!data.token || !data.user) {
        return {
          success: false,
          error: 'Invalid authentication response received from server.'
        };
      }

      // Security check: Customer application is strictly restricted to customers
      if (data.user.role !== 'customer') {
        return {
          success: false,
          error: 'Access restricted: This application is for customers only. Please use the JesFi Rider or Admin portal.'
        };
      }

      const customerUser: CustomerUser = {
        id: data.user.id || data.user._id,
        _id: data.user._id || data.user.id,
        name: data.user.name || 'JesFi Customer',
        phone: data.user.phone || `+91 ${cleanedPhone}`,
        email: data.user.email,
        role: 'customer',
        coins: data.user.coins ?? 0,
        addresses: data.user.addresses || [],
        shop: data.user.shop || null,
        town: data.user.town || null
      };

      return {
        success: true,
        user: customerUser,
        token: data.token,
        message: data.message || 'Phone verified successfully.'
      };
    } catch {
      return {
        success: false,
        error: 'Unable to connect to verification server. Please check your network connection and try again.',
        isNetworkError: true
      };
    }
  }

  /**
   * Validate a session token by fetching user profile from GET /api/auth/me.
   * Returns authoritative user object or error status.
   */
  async validateSession(token: string): Promise<{ success: boolean; user?: CustomerUser; error?: string; status?: number; isNetworkError?: boolean }> {
    if (!token || typeof token !== 'string' || !token.trim()) {
      return { success: false, error: 'Authentication token is missing.' };
    }

    // Inspect JWT payload format & expiration locally before network call
    const payload = decodeJwtPayload(token);
    if (!payload) {
      return { success: false, error: 'Malformed or invalid authentication token format.', status: 401 };
    }

    if (payload.exp && Date.now() >= payload.exp * 1000) {
      return { success: false, error: 'Authentication token has expired. Please sign in again.', status: 401 };
    }

    if (payload.role && payload.role !== 'customer') {
      return {
        success: false,
        error: 'Access restricted: This application is for customers only. Please use the JesFi Rider or Admin portal.',
        status: 403
      };
    }

    try {
      const response = await fetch(`${API_URL}/api/auth/me`, {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        }
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        return {
          success: false,
          error: data.message || 'Authentication failed. Please sign in again.',
          status: response.status
        };
      }

      if (data.role !== 'customer') {
        return {
          success: false,
          error: 'Access restricted: This application is for customers only. Please use the JesFi Rider or Admin portal.',
          status: 403
        };
      }

      const customerUser: CustomerUser = {
        id: data.id || data._id,
        _id: data._id || data.id,
        name: data.name || 'JesFi Customer',
        phone: data.phone || '',
        email: data.email,
        role: 'customer',
        coins: data.coins ?? 0,
        addresses: data.addresses || [],
        shop: data.shop || null,
        town: data.town || null
      };

      return {
        success: true,
        user: customerUser,
        status: 200
      };
    } catch {
      return {
        success: false,
        error: 'Network connection unavailable. Please check your connection.',
        isNetworkError: true
      };
    }
  }

  /**
   * Restore persisted session on application startup.
   * Loads token from AsyncStorage and validates with GET /api/auth/me.
   * - If valid: returns authenticated session and saves refreshed user.
   * - If expired or invalid: clears storage and returns unauthenticated.
   * - If network error: preserves token in storage, but returns unauthenticated with isNetworkError flag.
   */
  async restoreSession(): Promise<RestoreSessionResult> {
    try {
      const { token, user: storedUser } = await authStorageService.loadAuth();
      if (!token) {
        return { authenticated: false, user: null, token: null };
      }

      const validation = await this.validateSession(token);
      if (validation.success && validation.user) {
        await authStorageService.saveAuth(token, validation.user as StoredUser);
        return {
          authenticated: true,
          user: validation.user,
          token
        };
      }

      if (validation.isNetworkError) {
        // Safe retry state: server is unreachable, do not clear token from storage
        return {
          authenticated: false,
          user: null,
          token,
          isNetworkError: true,
          error: validation.error
        };
      }

      // Token rejected by backend (401, 403, expired, or non-customer): clean up storage
      await authStorageService.clearAuth();
      return {
        authenticated: false,
        user: null,
        token: null,
        error: validation.error || 'Session expired. Please sign in again.'
      };
    } catch (err: any) {
      return {
        authenticated: false,
        user: null,
        token: null,
        error: err.message || 'Failed to restore session.'
      };
    }
  }

  /**
   * Create an unauthenticated guest session for browsing without login.
   * Note: Strictly does NOT issue or fabricate an authentication token.
   */
  createGuestSession(): GuestUser {
    return {
      id: 'guest',
      name: 'Guest Shopper',
      phone: '',
      role: 'guest'
    };
  }

  /**
   * Perform customer logout by clearing stored authentication token and user context.
   */
  async logout(): Promise<void> {
    await authStorageService.clearAuth();
  }
}

export const authService = new AuthService();
export default authService;
