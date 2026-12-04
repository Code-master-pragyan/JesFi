import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { loginUser, getMe } from '../api/auth';
import apiClient, { getToken, setToken, clearToken } from '../api/client';
import {
  AUTH_LOGIN_URL,
  isAuthHost,
  isProductionPortalHost,
  isRoleAllowedOnHost,
  getPortalInfoForRole,
} from '../utils/portalDomain';

const AuthContext = createContext(null);

const ALLOWED_ROLES = ['super_admin', 'shop_manager'];

export function AuthProvider({ children }) {
  const [tokenState, setTokenState] = useState(getToken());
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const logout = useCallback(async () => {
    try {
      await Promise.race([
        apiClient('/auth/logout', { method: 'POST' }),
        new Promise((resolve) => setTimeout(resolve, 1500)),
      ]);
    } catch (_) {
      // Proceed with local cleanup even if network fails
    } finally {
      clearToken();

      if (isProductionPortalHost()) {
        window.location.replace(`${AUTH_LOGIN_URL}?logged_out=1`);
        return;
      }

      setTokenState('');
      setUser(null);
    }
  }, []);

  // Restore authenticated session on mount (via HttpOnly cookie on *.jesfi.in or localStorage on localhost)
  useEffect(() => {
    let isMounted = true;

    async function restoreSession() {
      if (typeof window !== 'undefined' && window.location.search.includes('logged_out=1')) {
        clearToken();
        window.history.replaceState({}, '', window.location.pathname);
        if (isMounted) {
          setTokenState('');
          setUser(null);
          setLoading(false);
        }
        return;
      }

      const storedToken = getToken();

      // On localhost without a stored token, skip /auth/me
      if (!storedToken && !isProductionPortalHost()) {
        if (isMounted) setLoading(false);
        return;
      }

      try {
        const userData = await getMe();

        if (!userData || !ALLOWED_ROLES.includes(userData.role)) {
          if (isMounted) {
            setUser(null);
            setLoading(false);
          }
          logout();
          return;
        }

        // If already logged in and visiting authentication.jesfi.in -> bounce to role portal
        if (isAuthHost()) {
          const targetPortal = getPortalInfoForRole(userData.role);
          if (targetPortal?.homeUrl) {
            window.location.replace(targetPortal.homeUrl);
            return;
          }
        }

        // If logged in with wrong role for this subdomain -> bounce to correct subdomain
        if (!isRoleAllowedOnHost(userData.role)) {
          const targetPortal = getPortalInfoForRole(userData.role);
          if (targetPortal?.homeUrl) {
            window.location.replace(targetPortal.homeUrl);
            return;
          }
          logout();
          return;
        }

        if (isMounted) {
          setUser(userData);
          if (storedToken) setTokenState(storedToken);
          setLoading(false);
        }
      } catch (err) {
        // Not logged in or cookie expired
        clearToken();
        if (isMounted) {
          setTokenState('');
          setUser(null);
          setLoading(false);
        }
        // If on admin.jesfi.in or manager.jesfi.in while logged out -> redirect to authentication.jesfi.in/login
        if (isProductionPortalHost() && !isAuthHost()) {
          window.location.replace(AUTH_LOGIN_URL);
        }
      }
    }

    restoreSession();

    const handleAuthExpired = () => {
      logout();
    };

    window.addEventListener('jesfi:auth_expired', handleAuthExpired);
    return () => {
      isMounted = false;
      window.removeEventListener('jesfi:auth_expired', handleAuthExpired);
    };
  }, [logout]);

  /**
   * Universal Login Handler
   */
  const login = async (email, password) => {
    setLoading(true);
    try {
      const result = await loginUser(email, password);
      const authenticatedUser = result.user;

      if (!authenticatedUser || !ALLOWED_ROLES.includes(authenticatedUser.role)) {
        throw new Error('Access denied: Portal access is restricted to store managers and administrators.');
      }

      if (result.token) {
        setToken(result.token);
        setTokenState(result.token);
      }
      setUser(authenticatedUser);

      // Redirect to role's subdomain on production portals
      if (isAuthHost() || !isRoleAllowedOnHost(authenticatedUser.role)) {
        const targetPortal = getPortalInfoForRole(authenticatedUser.role);
        if (targetPortal?.homeUrl) {
          window.location.replace(targetPortal.homeUrl);
        }
      }

      return {
        user: authenticatedUser,
        role: authenticatedUser.role,
      };
    } finally {
      setLoading(false);
    }
  };

  const refreshUser = async () => {
    try {
      const updated = await getMe();
      if (updated && ALLOWED_ROLES.includes(updated.role)) {
        setUser(updated);
      }
    } catch (err) {
      console.warn('Failed to refresh user profile:', err.message);
    }
  };

  const value = {
    user,
    token: tokenState,
    role: user?.role || null,
    shop: user?.shop || null,
    town: user?.town || null,
    // IMPORTANT: On *.jesfi.in subdomains, auth is backed by the HttpOnly cookie so `user` alone confirms authentication
    isAuthenticated: Boolean(user && (tokenState || isProductionPortalHost())),
    loading,
    login,
    logout,
    refreshUser,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}

export default AuthContext;