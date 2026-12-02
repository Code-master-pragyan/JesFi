import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { loginUser, getMe } from '../api/auth';
import { getToken, setToken, clearToken } from '../api/client';

const AuthContext = createContext(null);

const ALLOWED_ROLES = ['super_admin', 'shop_manager'];

export function AuthProvider({ children }) {
  const [tokenState, setTokenState] = useState(getToken());
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const logout = useCallback(() => {
    clearToken();
    setTokenState('');
    setUser(null);
  }, []);

  // Restore authenticated session on mount
  useEffect(() => {
    let isMounted = true;

    async function restoreSession() {
      const storedToken = getToken();
      if (!storedToken) {
        if (isMounted) setLoading(false);
        return;
      }

      try {
        const userData = await getMe();
        if (!userData || !ALLOWED_ROLES.includes(userData.role)) {
          // Reject roles that are not authorized for administrative portals (e.g. customer, rider)
          logout();
        } else {
          if (isMounted) {
            setUser(userData);
            setTokenState(storedToken);
          }
        }
      } catch (err) {
        // Token invalid, expired, or backend unreachable
        logout();
      } finally {
        if (isMounted) setLoading(false);
      }
    }

    restoreSession();

    // Listen for 401 expiration events dispatched by API client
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
   * @param {string} email
   * @param {string} password
   * @returns {Promise<{ user: object, role: string }>}
   */
  const login = async (email, password) => {
    setLoading(true);
    try {
      const result = await loginUser(email, password);
      const authenticatedUser = result.user;

      if (!authenticatedUser || !ALLOWED_ROLES.includes(authenticatedUser.role)) {
        throw new Error('Access denied: Portal access is restricted to store managers and administrators.');
      }

      // Persist token and state
      setToken(result.token);
      setTokenState(result.token);
      setUser(authenticatedUser);

      return {
        user: authenticatedUser,
        role: authenticatedUser.role
      };
    } finally {
      setLoading(false);
    }
  };

  /**
   * Refreshes user details from backend (e.g. after shop profile update)
   */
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
    isAuthenticated: Boolean(tokenState && user),
    loading,
    login,
    logout,
    refreshUser
  };

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}

export default AuthContext;
