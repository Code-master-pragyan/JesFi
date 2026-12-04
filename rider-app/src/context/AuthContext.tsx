import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { RiderUser } from '../types';
import authService, { LoginCredentials } from '../services/authService';
import apiClient from '../api/client';
import riderLocationService from '../services/riderLocationService';
import riderSocketService from '../services/riderSocketService';

export interface AuthContextType {
  token: string | null;
  user: RiderUser | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (credentials: LoginCredentials) => Promise<void>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<RiderUser | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  const logout = useCallback(async () => {
    try {
      await riderLocationService.stopTracking();
      riderSocketService.disconnect();
      await authService.logout();
    } finally {
      setToken(null);
      setUser(null);
    }
  }, []);

  const refreshUser = useCallback(async () => {
    if (!token) return;
    try {
      const fresh = await authService.getProfile();
      setUser(fresh);
    } catch (err) {
      console.warn('[AuthContext] Failed to refresh profile:', err);
    }
  }, [token]);

  const login = useCallback(async (credentials: LoginCredentials) => {
    const session = await authService.login(credentials);
    setToken(session.token);
    setUser(session.user);
  }, []);

  // Listen for unauthorized 401 events across the app
  useEffect(() => {
    apiClient.setOnUnauthorized(() => {
      logout();
    });
  }, [logout]);

  // Restore persisted session on startup
  useEffect(() => {
    let isMounted = true;

    async function initializeSession() {
      try {
        const session = await authService.restoreSession();
        if (isMounted && session) {
          setToken(session.token);
          setUser(session.user);
        }
      } catch (err) {
        console.warn('[AuthContext] Session restoration error:', err);
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    }

    initializeSession();

    return () => {
      isMounted = false;
    };
  }, []);

  const value: AuthContextType = {
    token,
    user,
    isAuthenticated: Boolean(token && user),
    isLoading,
    login,
    logout,
    refreshUser,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

export default AuthContext;
