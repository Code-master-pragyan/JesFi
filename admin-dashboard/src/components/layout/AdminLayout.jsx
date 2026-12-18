import React, { useState, useEffect } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import socketService from '../../api/socket';
import { isProductionPortalHost } from '../../utils/portalDomain';
import {
  Shield,
  LayoutDashboard,
  Building2,
  Store,
  CreditCard,
  LogOut,
  Menu,
  X,
  Users,
  ShoppingBag,
  Truck,
  Image as ImageIcon,
  Radio,
  ChevronRight,
  Settings,
  Bell,
  Ticket
} from 'lucide-react';

const ADMIN_NAV = [
  { path: '/admin', label: 'Console & Dispatch', icon: LayoutDashboard, end: true },
  { path: '/admin/showcase', label: 'Homepage Showcase', icon: ImageIcon },
  { path: '/admin/towns', label: 'Towns & Coverage', icon: Building2 },
  { path: '/admin/shops', label: 'Merchant Shops', icon: Store },
  { path: '/admin/orders', label: 'District Orders', icon: ShoppingBag },
  { path: '/admin/riders', label: 'Fleet & Users', icon: Users },
  { path: '/admin/coupons', label: 'Coupon Codes', icon: Ticket },
  { path: '/admin/notifications', label: 'Push Notifications', icon: Bell },
  { path: '/admin/finance', label: 'Platform Financials', icon: CreditCard },
  { path: '/admin/settings', label: 'Security & Settings', icon: Settings }
];

export default function AdminLayout() {
  const { user, token, isAuthenticated, logout } = useAuth();
  const navigate = useNavigate();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    if (!isAuthenticated) return;
    socketService.connect(token, isAuthenticated);
  }, [token, isAuthenticated]);

  const handleLogout = async () => {
    await logout();
    if (!isProductionPortalHost()) {
      navigate('/login', { replace: true });
    }
  };

  return (
    <div className="min-h-screen md:h-screen md:overflow-hidden bg-[#F8FAFC] flex flex-col md:flex-row font-sans text-slate-900">
      {/* Mobile Top Bar */}
      <div className="md:hidden bg-slate-950 text-white px-4 py-3 flex items-center justify-between sticky top-0 z-50 border-b border-slate-800 shadow-sm">
        <Link to="/admin" className="flex items-center gap-2.5">
          <img
            src="/branding/jesfi-text-white.png"
            alt="JesFi"
            className="h-6 w-auto object-contain"
          />
          <div className="border-l border-slate-800 pl-2">
            <div className="font-extrabold text-[11px] text-white leading-tight font-display tracking-wide">Admin</div>
            <div className="text-[9px] text-slate-400 leading-tight font-medium">District Operations</div>
          </div>
        </Link>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-emerald-950/80 border border-emerald-800/60 text-[10px] font-bold text-emerald-400">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
            <span>Live</span>
          </div>
          <button
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="p-2 text-slate-300 hover:text-white rounded-lg active:bg-slate-800"
            aria-label="Toggle navigation menu"
          >
            {mobileMenuOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>
      </div>

      {/* Mobile Backdrop Overlay */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs z-40 md:hidden transition-opacity duration-200"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Sidebar Navigation */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 w-72 bg-slate-950 text-white flex flex-col justify-between transform transition-transform duration-200 ease-in-out md:translate-x-0 md:static md:h-screen md:shrink-0 border-r border-slate-800/80 ${mobileMenuOpen ? 'translate-x-0 shadow-2xl' : '-translate-x-full'
          }`}
      >
        <div className="flex-1 flex flex-col min-h-0">
          {/* Brand Header */}
          <div className="shrink-0 p-5 border-b border-slate-800/80">
            <div className="flex items-center justify-between">
              <Link to="/admin" className="flex items-center gap-2.5 group">
                <img
                  src="/branding/jesfi-text-white.png"
                  alt="JesFi"
                  className="h-7 w-auto object-contain transition-transform group-hover:scale-105"
                />
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 font-mono font-bold tracking-wider">PRO</span>
              </Link>

              {/* Close Button for Mobile Drawer */}
              <button
                onClick={() => setMobileMenuOpen(false)}
                className="md:hidden p-1.5 text-slate-400 hover:text-white rounded-lg"
              >
                <X size={18} />
              </button>
            </div>
            <span className="block text-[10px] font-extrabold text-[#FFE600] uppercase tracking-wider mt-2">Super Admin Console</span>

            <div className="mt-4 bg-slate-900/90 p-2.5 rounded-xl border border-slate-800 flex items-center justify-between text-xs">
              <div className="flex items-center gap-2 text-slate-300 font-semibold truncate">
                <Shield size={14} className="text-[#FFE600] shrink-0" />
                <span className="truncate">District Hub: Darrang, Assam</span>
              </div>
              <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" title="System Online" />
            </div>
          </div>

          {/* Navigation Links */}
          <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
            {ADMIN_NAV.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.path}
                  to={item.path}
                  end={item.end}
                  onClick={() => setMobileMenuOpen(false)}
                  className={({ isActive }) =>
                    `flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-bold transition duration-150 ${isActive
                      ? 'bg-[#FFE600] text-slate-950 font-black shadow-xs'
                      : 'text-slate-400 hover:bg-slate-900 hover:text-white'
                    }`
                  }
                >
                  {({ isActive }) => (
                    <>
                      <div className="flex items-center gap-3">
                        <Icon size={18} className={isActive ? 'text-slate-950' : 'text-slate-400'} />
                        <span className="tracking-wide">{item.label}</span>
                      </div>
                      {isActive && <ChevronRight size={14} className="text-slate-950/70" />}
                    </>
                  )}
                </NavLink>
              );
            })}
          </nav>
        </div>

        {/* Admin Profile & Logout */}
        <div className="shrink-0 p-4 border-t border-slate-800/80 bg-slate-900/70 mt-auto">
          <div className="flex items-center justify-between">
            <Link
              to="/admin/settings"
              onClick={() => setMobileMenuOpen(false)}
              className="flex items-center gap-2.5 min-w-0 mr-2 group hover:opacity-90 transition"
              title="Open Security & Credentials"
            >
              <div className="w-8 h-8 rounded-full bg-[#FFE600] text-slate-950 font-black flex items-center justify-center text-xs shrink-0 font-display group-hover:ring-2 group-hover:ring-[#FFE600]/40">
                {user?.name?.charAt(0)?.toUpperCase() || 'A'}
              </div>
              <div className="truncate">
                <p className="text-xs font-bold text-white truncate group-hover:text-[#FFE600] transition-colors">{user?.name || 'Super Admin'}</p>
                <p className="text-[10px] text-slate-400 truncate font-mono">{user?.email || 'admin@jesfi.in'}</p>
              </div>
            </Link>
            <div className="flex items-center gap-1 shrink-0">
              <Link
                to="/admin/settings"
                onClick={() => setMobileMenuOpen(false)}
                title="Security Settings"
                className="p-2 text-slate-400 hover:text-[#FFE600] hover:bg-slate-800 rounded-lg transition"
              >
                <Settings size={16} />
              </Link>
              <button
                onClick={handleLogout}
                title="Sign Out"
                className="p-2 text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 rounded-lg transition"
              >
                <LogOut size={16} />
              </button>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 md:h-screen md:overflow-y-auto">
        {/* Desktop Header */}
        <header className="hidden md:flex shrink-0 bg-white border-b border-slate-200/80 px-8 py-3.5 items-center justify-between sticky top-0 z-30 shadow-xs">
          <div className="flex items-center gap-2.5 text-xs">
            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-100 font-bold text-slate-700">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              <span>Platform Live</span>
            </div>
            <span className="text-slate-300">&bull;</span>
            <span className="text-slate-500 font-medium">District Coverage: Darrang, Assam (4 Launch Towns)</span>
            <span className="text-slate-300">&bull;</span>
            <span className="text-slate-500 font-mono text-[11px]">20km Geofenced Dispatch</span>
          </div>

          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-full bg-[#FFE600] text-slate-950 font-black flex items-center justify-center text-xs shrink-0 font-display">
              {user?.name?.charAt(0)?.toUpperCase() || 'A'}
            </div>
            <div className="text-right">
              <div className="text-xs font-extrabold text-slate-900">{user?.name}</div>
              <div className="text-[10px] font-bold text-emerald-600 uppercase tracking-wider font-mono">Super Administrator</div>
            </div>
          </div>
        </header>

        {/* Dynamic Route Outlet with Responsive Content Padding */}
        <main className="flex-1 p-3.5 sm:p-6 lg:p-8 max-w-7xl mx-auto w-full">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
