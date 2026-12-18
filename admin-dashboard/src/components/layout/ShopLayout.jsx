import React, { useState, useEffect, useCallback } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { isProductionPortalHost } from '../../utils/portalDomain';
import socketService from '../../api/socket';
import { getShopOrders } from '../../api/orders';
import {
  bindGlobalAudioUnlock,
  isSoundEnabled,
  setSoundEnabled,
  subscribeSoundEnabled,
  playManagerOrderBell,
  shouldAlertOrder,
  subscribeAudioUnlock,
  triggerOsNotificationFallback,
  unlockManagerAudio
} from '../../utils/managerNotificationSound';
import {
  enableManagerWebPush,
  getWebPushStatus,
  sendTestWebPush
} from '../../api/webPush';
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
  ChevronRight,
  Bell,
  BellRing,
  Volume2,
  VolumeX
} from 'lucide-react';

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
  const { user, shop, town, token, isAuthenticated, logout } = useAuth();
  const navigate = useNavigate();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [soundOn, setSoundOn] = useState(() => isSoundEnabled());
  const [audioReady, setAudioReady] = useState(false);
  const [socketConnected, setSocketConnected] = useState(false);
  const [pushStatus, setPushStatus] = useState({ supported: false, permission: 'default', subscribed: false });
  const [enablingAlerts, setEnablingAlerts] = useState(false);
  const [liveAlert, setLiveAlert] = useState(null);
  const knownPendingIdsRef = React.useRef(null);

  useEffect(() => {
    bindGlobalAudioUnlock();
    const unsubAudio = subscribeAudioUnlock((unlocked) => setAudioReady(unlocked));
    const unsubPref = subscribeSoundEnabled((enabled) => setSoundOn(enabled));

    let active = true;
    getWebPushStatus().then(async (status) => {
      if (!active) return;
      setPushStatus(status);
      if (status.supported && status.permission === 'granted' && isAuthenticated) {
        const res = await enableManagerWebPush({ requestPermission: false }).catch(() => null);
        if (active && res?.ok) {
          setPushStatus({ supported: true, permission: 'granted', subscribed: true });
        }
      }
    });

    return () => {
      active = false;
      unsubAudio();
      unsubPref();
    };
  }, [isAuthenticated]);

  const handleIncomingOrderAlert = useCallback(async (payload) => {
    const orderId = payload?.orderId || payload?._id || payload?.id || '';
    if (!shouldAlertOrder(orderId)) return;

    const itemCount = Array.isArray(payload?.items)
      ? payload.items.reduce((acc, it) => acc + Math.max(1, Number(it.quantity) || 1), 0)
      : 0;
    const priceLabel = Math.round(Number(payload?.totalAmount || payload?.subtotal || 0));
    const shopNames = Array.from(
      new Set((payload?.items || []).map((it) => it.shopName).filter(Boolean))
    ).join(', ');

    const played = await playManagerOrderBell();
    // If browser suspended autoplay after a page refresh OR tab is hidden, fire OS notification sound fallback
    if (!played || (typeof document !== 'undefined' && document.hidden)) {
      triggerOsNotificationFallback({
        orderId,
        title: `🔔 New Order #${String(orderId).slice(-6).toUpperCase()} • ₹${priceLabel}`,
        body: `${payload?.customerName || 'Customer'}${shopNames ? ` (${shopNames})` : ''} · ${itemCount} items`
      });
    }

    setLiveAlert({
      variant: 'new_order',
      orderId,
      customerName: payload?.customerName || 'Customer',
      priceLabel,
      itemCount,
      shopNames
    });
  }, []);

  const handleOrderCancelledAlert = useCallback(async (payload) => {
    const orderId = payload?.orderId || payload?._id || payload?.id || '';
    if (!shouldAlertOrder(`cancel_${orderId}`)) return;

    const priceLabel = Math.round(Number(payload?.totalAmount || payload?.subtotal || 0));
    const reason = payload?.cancellationReason ? String(payload.cancellationReason) : 'Cancelled by customer';

    const played = await playManagerOrderBell();
    if (!played || (typeof document !== 'undefined' && document.hidden)) {
      triggerOsNotificationFallback({
        orderId,
        title: `❌ Order #${String(orderId).slice(-6).toUpperCase()} Cancelled`,
        body: `${payload?.customerName || 'Customer'} cancelled order (₹${priceLabel}) · ${reason}`
      });
    }

    setLiveAlert({
      variant: 'cancelled',
      orderId,
      customerName: payload?.customerName || 'Customer',
      priceLabel,
      reason
    });
    window.dispatchEvent(new CustomEvent('jesfi:orders_refresh'));
  }, []);

  const handleSlipChangedAlert = useCallback(async (payload) => {
    window.dispatchEvent(new CustomEvent('jesfi:slips_refresh'));
    const evt = payload?.event;
    if (evt !== 'submitted' && evt !== 'cancelled') return;

    const slipId = payload?.slipId || '';
    if (!shouldAlertOrder(`slip_${slipId}_${evt}`)) return;

    const isCancel = evt === 'cancelled';
    const played = await playManagerOrderBell();
    if (!played || (typeof document !== 'undefined' && document.hidden)) {
      triggerOsNotificationFallback({
        orderId: slipId,
        title: isCancel
          ? `❌ Shopping Slip #${String(slipId).slice(-6).toUpperCase()} Cancelled`
          : `📝 New Shopping Slip #${String(slipId).slice(-6).toUpperCase()}`,
        body: isCancel
          ? `${payload?.customerName || 'Customer'} cancelled their shopping slip`
          : `${payload?.customerName || 'Customer'}${payload?.shopName ? ` (${payload.shopName})` : ''} · ${payload?.address || 'New slip uploaded'}`
      });
    }

    setLiveAlert({
      variant: isCancel ? 'cancelled' : 'new_slip',
      orderId: slipId,
      customerName: payload?.customerName || 'Customer',
      priceLabel: 0,
      shopNames: payload?.shopName || '',
      reason: payload?.reason || 'Shopping slip cancelled',
      targetPath: '/shop/slips'
    });
  }, []);

  useEffect(() => {
    if (!liveAlert) return;
    const timer = setTimeout(() => setLiveAlert(null), 12000);
    return () => clearTimeout(timer);
  }, [liveAlert]);

  useEffect(() => {
    if (!isAuthenticated) return;
    socketService.connect(token, isAuthenticated);

    const unsubStatus = socketService.subscribeStatus((st) => {
      setSocketConnected(st === 'connected');
    });
    const unsubCreated = socketService.on('order:created', handleIncomingOrderAlert);
    const unsubShopOrder = socketService.on('shop:new_order', handleIncomingOrderAlert);
    const unsubCancelled = socketService.on('order:cancelled', handleOrderCancelledAlert);
    const unsubSlipsChanged = socketService.on('slips:changed', handleSlipChangedAlert);

    const onSwMessage = (event) => {
      if (event?.data?.type === 'JESFI_PUSH_ORDER') {
        if (shouldAlertOrder(event.data.orderId)) {
          playManagerOrderBell();
        }
        window.dispatchEvent(new CustomEvent('jesfi:orders_refresh'));
      }
    };
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', onSwMessage);
    }

    // 12-second pending-order backup sync so mobile browsers or dropped sockets never miss live orders
    let cancelled = false;
    const checkPendingOrders = async (seedOnly = false) => {
      try {
        const res = await getShopOrders({ status: 'pending', limit: 20 });
        if (cancelled || !res?.data) return;
        const list = Array.isArray(res.data) ? res.data : [];
        const currentIds = new Set(list.map((o) => String(o._id || o.id)));

        if (knownPendingIdsRef.current === null || seedOnly) {
          knownPendingIdsRef.current = currentIds;
          return;
        }

        let foundNew = false;
        for (const o of list) {
          const id = String(o._id || o.id);
          if (!knownPendingIdsRef.current.has(id)) {
            foundNew = true;
            knownPendingIdsRef.current.add(id);
            handleIncomingOrderAlert({
              orderId: id,
              customerName: o.customerName,
              totalAmount: o.totalAmount,
              subtotal: o.subtotal,
              items: o.items
            });
          }
        }
        knownPendingIdsRef.current = currentIds;
        if (foundNew) {
          window.dispatchEvent(new CustomEvent('jesfi:orders_refresh'));
        }
      } catch {
        // Silent background poll
      }
    };

    checkPendingOrders(true);
    const pollId = setInterval(() => checkPendingOrders(false), 12000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        socketService.connect(token, isAuthenticated);
        checkPendingOrders(false);
        window.dispatchEvent(new CustomEvent('jesfi:orders_refresh'));
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      cancelled = true;
      clearInterval(pollId);
      document.removeEventListener('visibilitychange', onVisibility);
      unsubStatus();
      unsubCreated();
      unsubShopOrder();
      unsubCancelled();
      unsubSlipsChanged();
      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('message', onSwMessage);
      }
    };
  }, [token, isAuthenticated, handleIncomingOrderAlert, handleOrderCancelledAlert, handleSlipChangedAlert]);

  const handleEnableAlerts = async () => {
    setEnablingAlerts(true);
    try {
      await unlockManagerAudio();
      setSoundEnabled(true);
      setSoundOn(true);
      await playManagerOrderBell(true);

      const res = await enableManagerWebPush({ requestPermission: true });
      const status = await getWebPushStatus();
      setPushStatus(status);
      if (res?.ok) {
        await sendTestWebPush().catch(() => {});
      }
    } finally {
      setEnablingAlerts(false);
    }
  };

  const handleToggleSound = async () => {
    const next = !soundOn;
    setSoundEnabled(next);
    setSoundOn(next);
    if (next) {
      await unlockManagerAudio();
      await playManagerOrderBell(true);
    }
  };

  const handleTestAlert = async () => {
    await unlockManagerAudio();
    await playManagerOrderBell(true);
    if (pushStatus.subscribed) {
      await sendTestWebPush().catch(() => {});
    }
  };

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
        <div className="flex items-center gap-1.5">
          {!pushStatus.subscribed ? (
            <button
              type="button"
              onClick={handleEnableAlerts}
              disabled={enablingAlerts}
              className="px-2.5 py-1.5 rounded-lg bg-[#FFE500] text-[#171717] text-[11px] font-black flex items-center gap-1 shadow-sm active:scale-95 transition"
            >
              <BellRing size={13} />
              <span>{enablingAlerts ? 'Enabling...' : 'Enable Alerts'}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handleToggleSound}
              title={soundOn ? 'Order sound ON' : 'Order sound muted'}
              className={`px-2 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 transition ${
                soundOn ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40' : 'bg-zinc-800 text-zinc-400'
              }`}
            >
              {soundOn ? <Volume2 size={14} /> : <VolumeX size={14} />}
              <span>{soundOn ? (audioReady ? 'Sound' : 'Tap Sound') : 'Muted'}</span>
            </button>
          )}
          <button
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="p-2 text-gray-200 hover:text-white rounded-lg hover:bg-zinc-800 transition min-w-[40px] min-h-[40px] flex items-center justify-center"
            aria-label="Toggle navigation menu"
          >
            {mobileMenuOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>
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
            {/* Desktop Order Alert & Sound Controls */}
            <div className="flex items-center gap-2">
              {!pushStatus.subscribed ? (
                <button
                  type="button"
                  onClick={handleEnableAlerts}
                  disabled={enablingAlerts}
                  className="px-3 py-1.5 rounded-xl bg-[#FFE500] hover:bg-[#f5dc00] text-[#171717] text-xs font-extrabold flex items-center gap-1.5 shadow-xs transition"
                >
                  <BellRing size={14} />
                  <span>{enablingAlerts ? 'Enabling...' : 'Enable Order Alerts'}</span>
                </button>
              ) : (
                <span className="px-2.5 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-bold flex items-center gap-1.5">
                  <Bell size={13} />
                  Background Push Active
                </span>
              )}

              <button
                type="button"
                onClick={handleToggleSound}
                className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-bold flex items-center gap-1.5 transition ${
                  soundOn
                    ? 'bg-slate-50 border-slate-200 text-[#171717] hover:bg-slate-100'
                    : 'bg-red-50 border-red-200 text-red-700'
                }`}
              >
                {soundOn ? <Volume2 size={14} /> : <VolumeX size={14} />}
                <span>{soundOn ? (audioReady ? 'Sound On' : 'Tap to Unlock Sound') : 'Sound Muted'}</span>
              </button>

              <button
                type="button"
                onClick={handleTestAlert}
                className="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 text-[11px] font-bold transition"
                title="Test notification sound and browser push"
              >
                Test Alert
              </button>
            </div>

            <div className="h-6 w-px bg-slate-200" />

            <div className="text-right">
              <div className="text-xs font-bold text-[#171717]">{user?.name}</div>
              <div className="text-[10px] text-gray-400 font-semibold uppercase tracking-wider">
                Location Manager
              </div>
            </div>
          </div>
        </header>

        {/* Post-Refresh Browser Audio Unlock Prompt (browsers pause Web Audio until 1st tap after reload) */}
        {soundOn && !audioReady && (
          <button
            type="button"
            onClick={() => unlockManagerAudio().then(() => playManagerOrderBell(true))}
            className="w-full bg-amber-50 border-b border-amber-200 px-4 py-2 text-xs font-extrabold text-amber-900 flex items-center justify-center gap-2 hover:bg-amber-100 transition"
          >
            <Volume2 size={14} className="text-amber-700 shrink-0" />
            <span>Tap here once after refresh to activate live in-browser order bell sound</span>
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-200 text-amber-950 font-black">
              {socketConnected ? 'LIVE' : 'SYNCING'}
            </span>
          </button>
        )}

        {/* Live Floating New / Cancelled Order Banner */}
        {liveAlert && (
          <div
            className={`fixed top-14 md:top-16 right-3 left-3 md:left-auto md:right-6 z-50 md:w-96 rounded-2xl p-4 shadow-2xl border flex items-start gap-3 ${
              liveAlert.variant === 'cancelled'
                ? 'bg-red-950 text-white border-red-700'
                : 'bg-[#171717] text-white border-zinc-700'
            }`}
          >
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                liveAlert.variant === 'cancelled'
                  ? 'bg-red-500 text-white'
                  : 'bg-[#FFE500] text-[#171717]'
              }`}
            >
              <BellRing size={20} />
            </div>
            <div className="flex-1 min-w-0">
              <div
                className={`text-xs font-black uppercase tracking-wider ${
                  liveAlert.variant === 'cancelled' ? 'text-red-300' : 'text-[#FFE500]'
                }`}
              >
                {liveAlert.variant === 'cancelled'
                  ? (liveAlert.targetPath === '/shop/slips'
                      ? `Slip Cancelled #${String(liveAlert.orderId).slice(-6).toUpperCase()}`
                      : `Order Cancelled #${String(liveAlert.orderId).slice(-6).toUpperCase()}`)
                  : liveAlert.variant === 'new_slip'
                    ? `New Shopping Slip #${String(liveAlert.orderId).slice(-6).toUpperCase()}`
                    : `New Order #${String(liveAlert.orderId).slice(-6).toUpperCase()}`}
              </div>
              <div className="text-sm font-bold text-white truncate mt-0.5">
                {liveAlert.customerName}
                {liveAlert.variant !== 'new_slip' ? ` • ₹${liveAlert.priceLabel}` : ''}
              </div>
              <div className="text-[11px] text-zinc-300 truncate">
                {liveAlert.variant === 'cancelled'
                  ? liveAlert.reason
                  : (liveAlert.shopNames || `${liveAlert.itemCount || 0} items`)}
              </div>
              <div className="mt-2.5 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const dest = liveAlert.targetPath || '/shop/orders';
                    setLiveAlert(null);
                    navigate(dest);
                  }}
                  className={`px-3 py-1 rounded-lg text-xs font-black ${
                    liveAlert.variant === 'cancelled'
                      ? 'bg-white text-red-950'
                      : 'bg-[#FFE500] text-[#171717]'
                  }`}
                >
                  {liveAlert.targetPath === '/shop/slips' ? 'Open Slips' : 'Open Orders'}
                </button>
                <button
                  type="button"
                  onClick={() => setLiveAlert(null)}
                  className="px-2.5 py-1 rounded-lg bg-white/10 text-zinc-200 text-xs font-bold"
                >
                  Dismiss
                </button>
              </div>
            </div>
          </div>
        )}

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
