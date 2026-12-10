import apiClient, { ApiError } from '../api/client';
import authStorageService from './authStorageService';
import { RiderUser } from '../types';

export interface LoginCredentials {
  email: string;
  password: string;
}

export interface LoginResponse {
  message: string;
  token: string;
  user: RiderUser;
}

export interface ProfileResponse extends RiderUser {
  token?: string;
}

export interface ResetPasswordPayload {
  email: string;
  otp: string;
  newPassword: string;
  confirmPassword: string;
}

export const authService = {
  /**
   * Authenticates delivery partner with email & password.
   * Enforces that authenticated role must strictly be 'rider'.
   */
  async login(credentials: LoginCredentials): Promise<{ token: string; user: RiderUser }> {
    const email = credentials.email.trim().toLowerCase();
    const password = credentials.password;

    if (!email || !password) {
      throw new Error('Email and password are required.');
    }

    const response = await apiClient.post<LoginResponse>('/auth/login', {
      email,
      password,
    });

    const { token, user } = response;

    if (!token || !user) {
      throw new Error('Malformed authentication response from server.');
    }

    // Role-Based Security Barrier: Strictly allow 'rider' role only
    if (user.role !== 'rider') {
      throw new Error(
        'Access denied. This application is strictly reserved for authorized JesFi delivery partners.'
      );
    }

    if (user.isActive === false) {
      throw new Error('Rider account is deactivated. Please contact dispatch support.');
    }

    // Configure API client bearer token and persist session
    apiClient.setAuthToken(token);
    await authStorageService.saveSession(token, user);

    return { token, user };
  },

  /**
   * Retrieves fresh profile for the currently authenticated rider (and optional refreshed token).
   */
  async getProfile(tokenOverride?: string): Promise<RiderUser & { refreshedToken?: string }> {
    const headers = tokenOverride
      ? { Authorization: `Bearer ${tokenOverride}` }
      : undefined;

    const res = await apiClient.get<ProfileResponse>('/auth/me', headers);

    if (res.role !== 'rider') {
      throw new Error('Access denied. User is not a registered delivery partner.');
    }

    if (res.isActive === false) {
      throw new ApiError('Rider account is deactivated. Please contact dispatch support.', 403);
    }

    const { token: refreshedToken, ...user } = res;
    return { ...user, refreshedToken };
  },

  /**
   * Restores persisted session on application launch and verifies against the backend.
   * Preserves cached session during temporary network/offline errors so active riders stay signed in.
   */
  async restoreSession(): Promise<{ token: string; user: RiderUser } | null> {
    const token = await authStorageService.getToken();
    const cachedUser = await authStorageService.getUser();

    if (!token || !cachedUser) {
      return null;
    }

    try {
      apiClient.setAuthToken(token);
      const { refreshedToken, ...freshUser } = await this.getProfile(token);
      const activeToken = refreshedToken || token;
      apiClient.setAuthToken(activeToken);
      await authStorageService.saveSession(activeToken, freshUser);
      return { token: activeToken, user: freshUser };
    } catch (err: any) {
      const status = err?.status;
      if (status === 0 || status === 408) {
        // Offline / timeout on the road: keep cached rider session intact
        console.warn('[authService] Backend unreachable on startup; using cached rider session.');
        apiClient.setAuthToken(token);
        return { token, user: cachedUser };
      }

      // Explicit rejection (401/403 or non-rider role): clear session
      console.warn('[authService] Persisted session rejected:', err?.message);
      await this.logout();
      return null;
    }
  },

  /**
   * Requests a 6-digit password reset code via email.
   */
  async requestPasswordReset(email: string): Promise<{ message: string }> {
    const normalized = email.trim().toLowerCase();
    if (!normalized) {
      throw new Error('Please enter your registered email address.');
    }
    return apiClient.post<{ message: string }>('/auth/forgot-password', { email: normalized });
  },

  /**
   * Verifies the 6-digit email OTP and sets a new password.
   */
  async resetPassword(payload: ResetPasswordPayload): Promise<{ message: string }> {
    return apiClient.post<{ message: string }>('/auth/reset-password', {
      email: payload.email.trim().toLowerCase(),
      otp: payload.otp.trim(),
      newPassword: payload.newPassword,
      confirmPassword: payload.confirmPassword,
    });
  },

  /**
   * Logs out the rider and cleans local session state.
   */
  async logout(): Promise<void> {
    apiClient.setAuthToken(null);
    await authStorageService.clearSession();
  },
};

export default authService;
