import apiClient from '../api/client';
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
   * Retrieves fresh profile for the currently authenticated rider.
   */
  async getProfile(tokenOverride?: string): Promise<RiderUser> {
    const headers = tokenOverride
      ? { Authorization: `Bearer ${tokenOverride}` }
      : undefined;

    const user = await apiClient.get<RiderUser>('/auth/me', headers);

    if (user.role !== 'rider') {
      throw new Error('Access denied. User is not a registered delivery partner.');
    }

    return user;
  },

  /**
   * Restores persisted session on application launch and verifies against the backend.
   */
  async restoreSession(): Promise<{ token: string; user: RiderUser } | null> {
    const token = await authStorageService.getToken();
    const cachedUser = await authStorageService.getUser();

    if (!token || !cachedUser) {
      return null;
    }

    try {
      apiClient.setAuthToken(token);
      // Validate session with live backend context
      const freshUser = await this.getProfile(token);
      await authStorageService.saveSession(token, freshUser);
      return { token, user: freshUser };
    } catch (err: any) {
      // Clear expired or invalidated session
      console.warn('[authService] Persisted session invalid or expired:', err.message);
      await this.logout();
      return null;
    }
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
