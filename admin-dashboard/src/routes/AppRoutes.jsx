import React from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import RoleGuard from './RoleGuard';

// Auth Pages
import Login from '../pages/auth/Login';

// Shop Manager Pages & Layout
import ShopLayout from '../components/layout/ShopLayout';
import ShopOverview from '../pages/shop/Overview';
import ShopShops from '../pages/shop/Shops';
import ShopProducts from '../pages/shop/Products';
import ShopOrders from '../pages/shop/Orders';
import ShopSlips from '../pages/shop/Slips';
import ShopRiders from '../pages/shop/Riders';
import ShopSettings from '../pages/shop/Settings';

// Super Admin Pages & Layout
import AdminLayout from '../components/layout/AdminLayout';
import AdminDashboard from '../pages/admin/Dashboard';
import AdminShowcase from '../pages/admin/Showcase';
import AdminTowns from '../pages/admin/Towns';
import AdminShops from '../pages/admin/Shops';
import AdminOrders from '../pages/admin/Orders';
import AdminRiders from '../pages/admin/Riders';
import AdminFinance from '../pages/admin/Finance';
import AdminSettings from '../pages/admin/Settings';

/**
 * Root Redirector: inspects active authenticated role and directs user to legitimate portal
 */
function RootRedirect() {
  const { isAuthenticated, role, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F3F4F6]">
        <div className="w-10 h-10 border-4 border-gray-200 border-t-[#FFE500] rounded-full animate-spin" />
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  if (role === 'super_admin') {
    return <Navigate to="/admin" replace />;
  }

  if (role === 'shop_manager') {
    return <Navigate to="/shop" replace />;
  }

  return <Navigate to="/login" replace />;
}

export default function AppRoutes() {
  return (
    <Routes>
      {/* Root redirection based on role */}
      <Route path="/" element={<RootRedirect />} />

      {/* Public Login & Password Recovery Routes */}
      <Route path="/login" element={<Login />} />
      <Route path="/forgot-password" element={<Login initialMode="forgot" />} />

      {/* Shop Manager Portal — Strictly guarded for shop_manager */}
      <Route
        path="/shop"
        element={
          <RoleGuard allowedRoles={['shop_manager']}>
            <ShopLayout />
          </RoleGuard>
        }
      >
        <Route index element={<ShopOverview />} />
        <Route path="shops" element={<ShopShops />} />
        <Route path="products" element={<ShopProducts />} />
        <Route path="orders" element={<ShopOrders />} />
        <Route path="slips" element={<ShopSlips />} />
        <Route path="riders" element={<ShopRiders />} />
        <Route path="settings" element={<ShopSettings />} />
      </Route>

      {/* Super Admin Portal — Strictly guarded for super_admin */}
      <Route
        path="/admin"
        element={
          <RoleGuard allowedRoles={['super_admin']}>
            <AdminLayout />
          </RoleGuard>
        }
      >
        <Route index element={<AdminDashboard />} />
        <Route path="showcase" element={<AdminShowcase />} />
        <Route path="towns" element={<AdminTowns />} />
        <Route path="shops" element={<AdminShops />} />
        <Route path="orders" element={<AdminOrders />} />
        <Route path="riders" element={<AdminRiders />} />
        <Route path="finance" element={<AdminFinance />} />
        <Route path="settings" element={<AdminSettings />} />
      </Route>

      {/* Catch-all unknown paths */}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
