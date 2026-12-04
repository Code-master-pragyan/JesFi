import React, { useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { isProductionPortalHost } from '../../utils/portalDomain';
import {
  LayoutDashboard,
  Store,
  Package,
  ShoppingBag,
  FileText,
  Truck,
  Settings,
  LogOut,
  MapPin,
  Menu,
  X,
  Building2,
  ShieldCheck,
  ChevronRight
} from 'lucide-react';
import Badge from '../common/Badge';

const NAV_ITEMS = [
  { path: '/shop', label: 'Town Overview', icon: LayoutDashboard, end: true },
  { path: '/shop/shops', label: 'Town Shops', icon: Store },
  { path: '/shop/products', label: 'Products & Stock', icon: Package },
  { path: '/shop/orders', label: 'Town Orders', icon: ShoppingBag },
  { path: '/shop/slips', label: 'Shopping Slips', icon: FileText },
  { path: '/shop/riders', label: 'Delivery Fleet', icon: Truck },
  { path: '/shop/settings', label: 'Location Settings', icon: Settings }
];

export default function ShopLayout() {
  const { user, shop, town, logout } = useAuth();
  const navigate = useNavigate();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handleLogout = async () => {
    await logout();
    if (!isProductionPortalHost()) {
      navigate('/login', { replace: true });
    }
  };

  // Derive authoritative location identity
  const townName = town?.name || (typeof shop?.town === 'object' ? shop?.town?.name : null) || shop?.name || 'Assigned Town';
  const districtName = town?.district || 'Darrang District, Assam';

  return (
    <div className="min-h-screen md:h-screen md:overflow-hidden bg-[#F8FAFC] flex flex-col md:flex-row font-sans">
      {/* Mobile Top Bar */}
      <div className="md:hidden bg-[#171717] text-white px-4 py-2.5 flex items-center justify-between sticky top-0 z-50 shadow-md">
        <Link to="/shop" className="flex items-center gap-2 min-w-0" onClick={() => setMobileMenuOpen(false)}>
          <img
            src="/branding/jesfi-text-white.png"
            alt="JesFi"
            className="h-6 w-auto object-contain shrink-0"
          />
          <div className="border-l border-zinc-700 pl-2 min-w-0">
            <div className="font-black text-xs text-white leading-tight truncate max-w-[170px]">{townName}</div>
            <div className="text-[10px] text-[#FFE500] font-bold leading-tight flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse shrink-0" />
              Town Manager
            </div>
          </div>
        </Link>
        <button
          onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
          className="p-2 text-gray-200 hover:text-white rounded-lg hover:bg-zinc-800 transition min-w-[40px] min-h-[40px] flex items-center justify-center"
          aria-label="Toggle navigation menu"
        >
          {mobileMenuOpen ? <X size={20} /> : <Menu size={20} />}
        </button>
      </div>

      {/* Mobile Backdrop Overlay */}
      {mobileMenuOpen && (
        <div
          onClick={() => setMobileMenuOpen(false)}
          className="fixed inset-0 bg-black/60 z-30 md:hidden backdrop-blur-xs transition-opacity"
        />
      )}

      {/* Sidebar Navigation */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-64 bg-white border-r border-[#E2E8F0] flex flex-col justify-between transform transition-transform duration-200 ease-in-out md:translate-x-0 md:static md:h-screen md:shrink-0 ${mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
          }`}
      >
        <div className="flex-1 flex flex-col min-h-0">
          {/* Brand & Location Header */}
          <div className="shrink-0 p-5 border-b border-[#E2E8F0]">
            <div className="flex items-center justify-between mb-1.5">
              <Link to="/shop" className="flex items-center gap-2 group">
                <img
                  src="/branding/jesfi-text.png"
                  alt="JesFi"
                  className="h-7 w-auto object-contain transition-transform group-hover:scale-105"
                />
              </Link>
              <span className="text-[9px] px-2 py-0.5 rounded-full bg-[#FFE500] text-[#171717] font-black uppercase tracking-wider">
                MANAGER
              </span>
            </div>
            <span className="block text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-3">
              Town Location Console
            </span>

            {/* Dynamic Location Identity Card */}
            <div className="bg-[#F8FAFC] p-3.5 rounded-xl border border-slate-200/80">
              <div className="flex items-center gap-2 text-xs font-black text-[#171717] truncate">
                <Building2 size={15} className="text-[#171717] shrink-0" />
                <span className="truncate">{townName}</span>
              </div>
              <div className="flex items-center gap-1.5 text-[11px] text-gray-500 mt-1 truncate">
                <MapPin size={12} className="shrink-0 text-gray-400" />
                <span className="truncate">{districtName}</span>
              </div>
              <div className="mt-2.5 pt-2 border-t border-slate-200 flex items-center justify-between">
                <span className="text-[10px] uppercase tracking-wider font-extrabold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-md border border-blue-200">
                  Town Manager
                </span>
                <span className="inline-flex items-center gap-1 text-[10px] text-emerald-700 font-bold">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  Active Hub
                </span>
              </div>
            </div>
          </div>

          {/* Navigation Links */}
          <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.path}
                  to={item.path}
                  end={item.end}
                  onClick={() => setMobileMenuOpen(false)}
                  className={({ isActive }) =>
                    `flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-bold transition duration-150 ${isActive
                      ? 'bg-[#171717] text-[#FFE500] shadow-sm'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-[#171717]'
                    }`
                  }
                >
                  {({ isActive }) => (
                    <>
                      <div className="flex items-center gap-3">
                        <Icon size={17} className={isActive ? 'text-[#FFE500]' : 'text-slate-500'} />
                        <span>{item.label}</span>
                      </div>
                      <ChevronRight size={14} className={isActive ? 'text-[#FFE500] opacity-100' : 'text-slate-400 opacity-40'} />
                    </>
                  )}
                </NavLink>
              );
            })}
          </nav>
        </div>

        {/* Manager Profile & Bottom Logout */}
        <div className="shrink-0 p-4 border-t border-[#E2E8F0] bg-white mt-auto">
          <div className="flex items-center justify-between">
            <div className="truncate mr-2">
              <p className="text-xs font-bold text-[#171717] truncate">{user?.name || 'Town Manager'}</p>
              <p className="text-[10px] text-gray-400 truncate">{user?.email}</p>
            </div>
            <button
              onClick={handleLogout}
              title="Sign Out"
              className="p-2 text-gray-400 hover:text-[#E52222] hover:bg-red-50 rounded-lg transition"
            >
              <LogOut size={16} />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 md:h-screen md:overflow-y-auto">
        {/* Desktop Top Header */}
        <header className="hidden md:flex shrink-0 bg-white border-b border-[#E2E8F0] px-8 py-3.5 items-center justify-between sticky top-0 z-30 shadow-xs">
          <div className="flex items-center gap-3">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 ring-4 ring-emerald-100" />
            <span className="text-xs font-extrabold text-[#171717]">{townName} Location Hub</span>
            <span className="text-gray-300">&bull;</span>
            <span className="text-xs text-gray-500 font-medium flex items-center gap-1">
              <MapPin size={12} /> {districtName}
            </span>
          </div>

          <div className="flex items-center gap-3">
            <div className="text-right">
              <div className="text-xs font-bold text-[#171717]">{user?.name}</div>
              <div className="text-[10px] text-gray-400 font-semibold uppercase tracking-wider">
                Location Manager
              </div>
            </div>
          </div>
        </header>

        {/* Dynamic Route Outlet */}
        <main className="flex-1 p-3.5 sm:p-6 md:p-8 max-w-7xl mx-auto w-full pb-24 md:pb-8">
          <Outlet />
        </main>

        {/* Mobile Bottom Navigation Bar */}
        <nav className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-white/95 backdrop-blur-md border-t border-slate-200 px-2 py-1.5 shadow-[0_-4px_16px_rgba(0,0,0,0.06)] flex items-center justify-around">
          <NavLink
            to="/shop"
            end
            className={({ isActive }) =>
              `flex flex-col items-center justify-center py-1 px-2.5 rounded-xl transition ${isActive ? 'text-[#171717] font-black' : 'text-slate-500 font-semibold hover:text-slate-800'
              }`
            }
          >
            {({ isActive }) => (
              <>
                <div className={`p-1 rounded-lg ${isActive ? 'bg-[#FFE500]' : ''}`}>
                  <LayoutDashboard size={18} />
                </div>
                <span className="text-[10px] mt-0.5">Overview</span>
              </>
            )}
          </NavLink>
          <NavLink
            to="/shop/shops"
            className={({ isActive }) =>
              `flex flex-col items-center justify-center py-1 px-2.5 rounded-xl transition ${isActive ? 'text-[#171717] font-black' : 'text-slate-500 font-semibold hover:text-slate-800'
              }`
            }
          >
            {({ isActive }) => (
              <>
                <div className={`p-1 rounded-lg ${isActive ? 'bg-[#FFE500]' : ''}`}>
                  <Store size={18} />
                </div>
                <span className="text-[10px] mt-0.5">Shops</span>
              </>
            )}
          </NavLink>
          <NavLink
            to="/shop/orders"
            className={({ isActive }) =>
              `flex flex-col items-center justify-center py-1 px-2.5 rounded-xl transition ${isActive ? 'text-[#171717] font-black' : 'text-slate-500 font-semibold hover:text-slate-800'
              }`
            }
          >
            {({ isActive }) => (
              <>
                <div className={`p-1 rounded-lg ${isActive ? 'bg-[#FFE500]' : ''}`}>
                  <ShoppingBag size={18} />
                </div>
                <span className="text-[10px] mt-0.5">Orders</span>
              </>
            )}
          </NavLink>
          <NavLink
            to="/shop/products"
            className={({ isActive }) =>
              `flex flex-col items-center justify-center py-1 px-2.5 rounded-xl transition ${isActive ? 'text-[#171717] font-black' : 'text-slate-500 font-semibold hover:text-slate-800'
              }`
            }
          >
            {({ isActive }) => (
              <>
                <div className={`p-1 rounded-lg ${isActive ? 'bg-[#FFE500]' : ''}`}>
                  <Package size={18} />
                </div>
                <span className="text-[10px] mt-0.5">Products</span>
              </>
            )}
          </NavLink>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            className="flex flex-col items-center justify-center py-1 px-2.5 rounded-xl text-slate-500 font-semibold hover:text-slate-800"
          >
            <div className="p-1 rounded-lg">
              <Menu size={18} />
            </div>
            <span className="text-[10px] mt-0.5">More</span>
          </button>
        </nav>
      </div>
    </div>
  );
}
