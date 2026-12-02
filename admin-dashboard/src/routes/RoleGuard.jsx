import React from 'react';
import { Navigate, useLocation, Outlet } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { isRoleAllowedOnHost } from '../utils/portalDomain';

/**
 * Role-Based Access Control Route Guard
 * Enforces authenticated session and authorized role access.
 *
 * @param {object} props
 * @param {string[]} props.allowedRoles - e.g. ['super_admin'] or ['shop_manager']
 * @param {React.ReactNode} [props.children] - Child elements or renders Outlet
 */
export default function RoleGuard({ allowedRoles = [], children }) {
  const { isAuthenticated, role, loading } = useAuth();
  const location = useLocation();

  // Display clean loading indicator during initial session restoration
  if (loading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#F3F4F6]">
        <div className="w-12 h-12 border-4 border-[#E5E7EB] border-t-[#FFE500] rounded-full animate-spin mb-4" />
        <p className="text-sm font-bold text-[#171717]">Verifying JesFi credentials...</p>
      </div>
    );
  }

  // If not authenticated or role is not permitted on this production domain, redirect to /login
  if (!isAuthenticated || !isRoleAllowedOnHost(role)) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  // Cross-role boundary enforcement
  if (allowedRoles.length > 0 && !allowedRoles.includes(role)) {
    // Redirect authorized users to their respective legitimate portal
    if (role === 'super_admin') {
      return <Navigate to="/admin" replace />;
    }
    if (role === 'shop_manager') {
      return <Navigate to="/shop" replace />;
    }
    // Reject unknown or unauthorized roles
    return <Navigate to="/login" replace />;
  }

  return children ? <>{children}</> : <Outlet />;
}
