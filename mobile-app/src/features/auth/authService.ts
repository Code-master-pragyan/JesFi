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
import { networkConfig } from '../../services/api';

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

export type OtpAuthType = 'phone' | 'email';

export interface RequestOtpParams {
  type: OtpAuthType;
  identifier: string;
  phone?: string;
  channel?: 'whatsapp' | 'email';
}

export interface VerifyOtpParams {
  type: OtpAuthType;
  identifier: string;
  code: string;
  phone?: string;
}

function normalizePhone10(raw?: string): string {
  if (!raw || typeof raw !== 'string') return '';
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2);
  }
  return digits.slice(-10);
}

function isValidIndianPhone(cleaned: string): boolean {
  return /^[6-9]\d{9}$/.test(cleaned);
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim().toLowerCase());
}

class AuthService {
  /**
   * Request a 6-digit OTP from the backend.
   * Supports both WhatsApp (phone) primary flow and Brevo Email + delivery phone fallback.
   */
  async requestOtp(paramsOrPhone: string | RequestOtpParams): Promise<AuthResult> {
    const params: RequestOtpParams =
      typeof paramsOrPhone === 'string'
        ? { type: 'phone', identifier: paramsOrPhone, channel: 'whatsapp' }
        : paramsOrPhone;

    const authType: OtpAuthType = params.type === 'email' ? 'email' : 'phone';
    let payloadBody: Record<string, string>;

    if (authType === 'phone') {
      const cleanedPhone = normalizePhone10(params.identifier);
      if (!isValidIndianPhone(cleanedPhone)) {
        return {
          success: false,
          error: 'Please enter a valid 10-digit Indian mobile number.'
        };
      }
      payloadBody = {
        type: 'phone',
        identifier: cleanedPhone,
        phone: cleanedPhone,
        channel: params.channel || 'whatsapp'
      };
    } else {
      const cleanedEmail = (params.identifier || '').trim().toLowerCase();
      const cleanedPhone = normalizePhone10(params.phone);
      if (!isValidEmail(cleanedEmail)) {
        return {
          success: false,
          error: 'Please enter a valid email address.'
        };
      }
      if (!isValidIndianPhone(cleanedPhone)) {
        return {
          success: false,
          error: 'Please enter a valid 10-digit delivery phone number.'
        };
      }
      payloadBody = {
        type: 'email',
        identifier: cleanedEmail,
        phone: cleanedPhone,
        channel: 'email'
      };
    }

    try {
      const res = await fetch(`${networkConfig.getServerRootUrl()}/api/auth/otp/request`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payloadBody)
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
        message: data.message || 'Verification code sent.'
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
   * Supports both WhatsApp (phone) and Email + delivery phone verification.
   */
  async verifyOtp(paramsOrPhone: string | VerifyOtpParams, legacyOtp?: string): Promise<AuthResult> {
    const params: VerifyOtpParams =
      typeof paramsOrPhone === 'string'
        ? { type: 'phone', identifier: paramsOrPhone, code: legacyOtp || '' }
        : paramsOrPhone;

    const authType: OtpAuthType = params.type === 'email' ? 'email' : 'phone';
    const cleanedOtp = (params.code || '').trim();
    let payloadBody: Record<string, string>;
    let fallbackPhone = '';

    if (authType === 'phone') {
      const cleanedPhone = normalizePhone10(params.identifier);
      if (!isValidIndianPhone(cleanedPhone)) {
        return {
          success: false,
          error: 'Please enter a valid 10-digit Indian mobile number.'
        };
      }
      fallbackPhone = cleanedPhone;
      payloadBody = {
        type: 'phone',
        identifier: cleanedPhone,
        phone: cleanedPhone,
        code: cleanedOtp,
        otp: cleanedOtp
      };
    } else {
      const cleanedEmail = (params.identifier || '').trim().toLowerCase();
      const cleanedPhone = normalizePhone10(params.phone);
      if (!isValidEmail(cleanedEmail)) {
        return {
          success: false,
          error: 'Please enter a valid email address.'
        };
      }
      if (!isValidIndianPhone(cleanedPhone)) {
        return {
          success: false,
          error: 'Please enter a valid 10-digit delivery phone number.'
        };
      }
      fallbackPhone = cleanedPhone;
      payloadBody = {
        type: 'email',
        identifier: cleanedEmail,
        phone: cleanedPhone,
        code: cleanedOtp,
        otp: cleanedOtp
      };
    }

    if (!cleanedOtp || cleanedOtp.length !== 6) {
      return {
        success: false,
        error: 'Please enter the complete 6-digit verification code.'
      };
    }

    try {
      const response = await fetch(`${networkConfig.getServerRootUrl()}/api/auth/otp/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payloadBody)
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
        phone: data.user.phone || fallbackPhone,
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
        message: data.message || 'Verified successfully.'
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
  async validateSession(token: string): Promise<{ success: boolean; user?: CustomerUser; token?: string; error?: string; status?: number; isNetworkError?: boolean }> {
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
      const response = await fetch(`${networkConfig.getServerRootUrl()}/api/auth/me`, {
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
        token: typeof data.token === 'string' && data.token ? data.token : token,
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
        const activeToken = validation.token || token;
        await authStorageService.saveAuth(activeToken, validation.user as StoredUser);
        return {
          authenticated: true,
          user: validation.user,
          token: activeToken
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

      // Only clear storage on explicit 401/403 token rejection
      if (validation.status === 401 || validation.status === 403) {
        await authStorageService.clearAuth().catch(() => {});
      }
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
