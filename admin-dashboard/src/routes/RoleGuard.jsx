import React from 'react';
import { Navigate, useLocation, Outlet } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import {
  AUTH_LOGIN_URL,
  getPortalInfoForRole,
  isAuthHost,
  isProductionPortalHost,
  isRoleAllowedOnHost,
} from '../utils/portalDomain';

export default function RoleGuard({ allowedRoles = [], children }) {
  const { isAuthenticated, role, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#F3F4F6]">
        <div className="w-12 h-12 border-4 border-[#E5E7EB] border-t-[#FFE500] rounded-full animate-spin mb-4" />
        <p className="text-sm font-bold text-[#171717]">Verifying JesFi credentials...</p>
      </div>
    );
  }

  // Not authenticated -> send to https://authentication.jesfi.in/login in production
  if (!isAuthenticated) {
    if (isProductionPortalHost() && !isAuthHost()) {
      window.location.replace(AUTH_LOGIN_URL);
      return null;
    }
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  // Authenticated, but on wrong subdomain for their role
  if (!isRoleAllowedOnHost(role)) {
    const targetPortal = getPortalInfoForRole(role);
    if (targetPortal?.homeUrl) {
      window.location.replace(targetPortal.homeUrl);
      return null;
    }
    window.location.replace(AUTH_LOGIN_URL);
    return null;
  }

  // Cross-role route boundary enforcement (for localhost or sub-routes)
  if (allowedRoles.length > 0 && !allowedRoles.includes(role)) {
    if (isProductionPortalHost()) {
      const targetPortal = getPortalInfoForRole(role);
      if (targetPortal?.homeUrl) {
        window.location.replace(targetPortal.homeUrl);
        return null;
      }
    }
    if (role === 'super_admin') {
      return <Navigate to="/admin" replace />;
    }
    if (role === 'shop_manager') {
      return <Navigate to="/shop" replace />;
    }
    return <Navigate to="/login" replace />;
  }

  return children ? <>{children}</> : <Outlet />;
}