import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import socketService from '../../api/socket';
// Modernized centralized client: apiClient('/orders') wrapped by getAdminOrders
import {
  getAdminDashboard,
  getAdminOrders,
  getAdminSlips,
  getAdminRiders,
  confirmAdminOrder,
  readyAdminOrder,
  assignAdminOrderRider
} from '../../api/admin';
import {
  ShoppingBag,
  Truck,
  FileText,
  RefreshCw,
  AlertCircle,
  Building2,
  Store,
  ArrowRight,
  TrendingUp,
  ShieldCheck,
  Package,
  UserCheck,
  Clock,
  Phone,
  MapPin
} from 'lucide-react';
import PageHeader from '../../components/common/PageHeader';
import Card from '../../components/common/Card';
import Badge from '../../components/common/Badge';

export default function AdminDashboard() {
  const [tab, setTab] = useState('orders'); // 'orders' | 'slips' | 'riders'
  const [dashboardData, setDashboardData] = useState(null);
  const [orders, setOrders] = useState([]);
  const [slips, setSlips] = useState([]);
  const [riders, setRiders] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [actionLoading, setActionLoading] = useState({});

  const fetchData = async () => {
    setLoading(true);
    setError('');
    try {
      const [dashRes, ordersRes, slipsRes, ridersRes] = await Promise.all([
        getAdminDashboard().catch(() => null),
        getAdminOrders({ limit: 15 }).catch(() => ({ data: [] })),
        getAdminSlips({ limit: 15 }).catch(() => ({ data: [] })),
        getAdminRiders({ limit: 20 }).catch(() => ({ data: [] }))
      ]);

      if (dashRes && dashRes.success && dashRes.data) {
        setDashboardData(dashRes.data);
      }
      setOrders(ordersRes?.data || (Array.isArray(ordersRes) ? ordersRes : []));
      setSlips(slipsRes?.data || (Array.isArray(slipsRes) ? slipsRes : []));
      setRiders(ridersRes?.data || (Array.isArray(ridersRes) ? ridersRes : []));
    } catch (err) {
      setError(err.message || 'Failed to fetch platform dashboard data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();

    // Secure WebSocket event subscription via centralized socketService
    const unsubOrders = socketService.on('orders:changed', fetchData);
    const unsubSlips = socketService.on('slips:changed', fetchData);

    return () => {
      unsubOrders();
      unsubSlips();
    };
  }, []);

  const handleConfirm = async (orderId) => {
    setActionLoading(prev => ({ ...prev, [orderId]: true }));
    try {
      await confirmAdminOrder(orderId);
      await fetchData();
    } catch (err) {
      alert(err.message || 'Failed to confirm order.');
    } finally {
      setActionLoading(prev => ({ ...prev, [orderId]: false }));
    }
  };

  const handleReady = async (orderId) => {
    setActionLoading(prev => ({ ...prev, [orderId]: true }));
    try {
      await readyAdminOrder(orderId);
      await fetchData();
    } catch (err) {
      alert(err.message || 'Failed to mark order ready.');
    } finally {
      setActionLoading(prev => ({ ...prev, [orderId]: false }));
    }
  };

  const handleAssignRider = async (orderId, riderId) => {
    if (!riderId) return;
    setActionLoading(prev => ({ ...prev, [orderId]: true }));
    try {
      await assignAdminOrderRider(orderId, riderId);
      await fetchData();
    } catch (err) {
      alert(err.message || 'Failed to assign rider.');
    } finally {
      setActionLoading(prev => ({ ...prev, [orderId]: false }));
    }
  };

  const kpis = dashboardData?.kpis || {};
  const ordersByStatus = dashboardData?.ordersByStatus || {};
  const codSummary = dashboardData?.codSummary || {};

  return (
    <div className="space-y-6">
      <PageHeader
        title="Super Admin Control & Dispatch Console"
        subtitle="Platform-wide KPIs, real-time dispatch monitoring, and district operations"
        badge={<Badge variant="warning">District Hub</Badge>}
        action={
          <button
            onClick={fetchData}
            disabled={loading}
            className="flex items-center gap-2 px-3.5 py-2.5 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 shadow-xs transition active:scale-95 min-h-[44px]"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            <span>Refresh</span>
          </button>
        }
      />

      {error && (
        <div className="bg-rose-50 border border-rose-200 rounded-xl p-4 flex items-center gap-3 text-rose-700 text-sm">
          <AlertCircle size={18} className="shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* 1. Real-time Platform KPIs Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
        <Link to="/admin/towns" className="block group">
          <Card className="hover:border-slate-300 transition-all shadow-xs group-hover:shadow-sm bg-white p-4 sm:p-5">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Active Towns</p>
                <p className="font-display text-2xl sm:text-3xl font-black text-slate-900 mt-1">{kpis.activeTowns ?? '—'}</p>
              </div>
              <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                <Building2 size={20} />
              </div>
            </div>
            <p className="text-[11px] text-slate-400 mt-3 flex items-center gap-1 group-hover:text-blue-600 font-semibold transition">
              <span>Coverage & Radii</span>
              <ArrowRight size={12} />
            </p>
          </Card>
        </Link>

        <Link to="/admin/shops" className="block group">
          <Card className="hover:border-slate-300 transition-all shadow-xs group-hover:shadow-sm bg-white p-4 sm:p-5">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Active Shops</p>
                <p className="font-display text-2xl sm:text-3xl font-black text-slate-900 mt-1">{kpis.activeShops ?? '—'}</p>
              </div>
              <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
                <Store size={20} />
              </div>
            </div>
            <p className="text-[11px] text-slate-400 mt-3 flex items-center gap-1 group-hover:text-amber-600 font-semibold transition">
              <span>Merchant Directory</span>
              <ArrowRight size={12} />
            </p>
          </Card>
        </Link>

        <Link to="/admin/riders" className="block group">
          <Card className="hover:border-slate-300 transition-all shadow-xs group-hover:shadow-sm bg-white p-4 sm:p-5">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Active Fleet</p>
                <p className="font-display text-2xl sm:text-3xl font-black text-slate-900 mt-1">{kpis.activeRiders ?? '—'}</p>
              </div>
              <div className="w-10 h-10 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center shrink-0">
                <Truck size={20} />
              </div>
            </div>
            <p className="text-[11px] text-slate-400 mt-3 flex items-center gap-1 group-hover:text-purple-600 font-semibold transition">
              <span>Delivery Fleet</span>
              <ArrowRight size={12} />
            </p>
          </Card>
        </Link>

        <Link to="/admin/finance" className="block group">
          <Card className="hover:border-slate-300 transition-all shadow-xs group-hover:shadow-sm bg-white p-4 sm:p-5">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Delivered GMV</p>
                <p className="font-mono text-xl sm:text-2xl font-black text-slate-900 mt-1">₹{Number(kpis.grossRevenue || 0).toLocaleString('en-IN')}</p>
              </div>
              <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                <TrendingUp size={20} />
              </div>
            </div>
            <p className="text-[11px] text-emerald-600 mt-3 flex items-center gap-1 font-semibold">
              <span className="font-mono">Net: ₹{Number(kpis.netPlatformRevenue || 0).toLocaleString('en-IN')}</span>
            </p>
          </Card>
        </Link>
      </div>

      {/* 2. Order Lifecycle Pipeline & COD Status */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-6">
        <div className="lg:col-span-2">
          <Card className="bg-white p-4 sm:p-5">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                <Package size={16} className="text-amber-500" />
                <span>District Order Lifecycle Pipeline</span>
              </h3>
              <Link to="/admin/orders" className="text-xs font-bold text-blue-600 hover:text-blue-700 flex items-center gap-1">
                <span>All Orders</span>
                <ArrowRight size={12} />
              </Link>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3">
              <div className="bg-amber-50/70 border border-amber-200/70 rounded-xl p-3">
                <p className="text-[11px] font-bold text-amber-800">Pending</p>
                <p className="font-display text-xl sm:text-2xl font-black text-amber-950 mt-1">{ordersByStatus.pending || 0}</p>
              </div>
              <div className="bg-blue-50/70 border border-blue-200/70 rounded-xl p-3">
                <p className="text-[11px] font-bold text-blue-800">Confirmed / Prep</p>
                <p className="font-display text-xl sm:text-2xl font-black text-blue-950 mt-1">{(ordersByStatus.confirmed || 0) + (ordersByStatus.preparing || 0)}</p>
              </div>
              <div className="bg-indigo-50/70 border border-indigo-200/70 rounded-xl p-3">
                <p className="text-[11px] font-bold text-indigo-800">Out for Delivery</p>
                <p className="font-display text-xl sm:text-2xl font-black text-indigo-950 mt-1">{ordersByStatus.out_for_delivery || 0}</p>
              </div>
              <div className="bg-emerald-50/70 border border-emerald-200/70 rounded-xl p-3">
                <p className="text-[11px] font-bold text-emerald-800">Delivered</p>
                <p className="font-display text-xl sm:text-2xl font-black text-emerald-950 mt-1">{ordersByStatus.delivered || 0}</p>
              </div>
            </div>
          </Card>
        </div>

        <div>
          <Card className="bg-white p-4 sm:p-5">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                <ShieldCheck size={16} className="text-emerald-600" />
                <span>COD Holdings & Deposits</span>
              </h3>
              <Link to="/admin/finance" className="text-xs font-bold text-blue-600 hover:text-blue-700">
                Reconcile
              </Link>
            </div>
            <div className="space-y-2.5 text-xs">
              <div className="flex justify-between items-center py-1.5 border-b border-slate-100">
                <span className="text-slate-500">Collected Cash:</span>
                <span className="font-mono font-extrabold text-slate-900">₹{Number(codSummary.totalCollected || 0).toLocaleString('en-IN')}</span>
              </div>
              <div className="flex justify-between items-center py-1.5 border-b border-slate-100">
                <span className="text-slate-500">Held by Riders:</span>
                <span className="font-mono font-extrabold text-amber-600">₹{Number(codSummary.heldByRiders || 0).toLocaleString('en-IN')}</span>
              </div>
              <div className="flex justify-between items-center py-1.5 border-b border-slate-100">
                <span className="text-slate-500">Deposited at Shops:</span>
                <span className="font-mono font-extrabold text-blue-600">₹{Number(codSummary.depositedAtShops || 0).toLocaleString('en-IN')}</span>
              </div>
              <div className="flex justify-between items-center py-1.5">
                <span className="text-slate-500">Settled to Platform:</span>
                <span className="font-mono font-extrabold text-emerald-600">₹{Number(codSummary.settled || 0).toLocaleString('en-IN')}</span>
              </div>
            </div>
          </Card>
        </div>
      </div>

      {/* 3. Live Dispatch Console (Responsive Dual-Mode) */}
      <Card className="bg-white p-4 sm:p-6">
        <div className="border-b border-slate-200 pb-4 mb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-extrabold text-slate-900">Live Dispatch Operations</h3>
            <p className="text-xs text-slate-500 mt-0.5">Real-time status updates and delivery fleet allocation</p>
          </div>
          <div className="flex bg-slate-100 p-1 rounded-xl self-start sm:self-auto overflow-x-auto max-w-full">
            <button
              onClick={() => setTab('orders')}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold transition whitespace-nowrap min-h-[38px] ${
                tab === 'orders' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              <ShoppingBag size={14} />
              <span>Live Orders</span>
              <span className="ml-1 px-1.5 py-0.5 bg-slate-200 text-slate-700 text-[10px] rounded-full font-mono">
                {orders.length}
              </span>
            </button>
            <button
              onClick={() => setTab('slips')}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold transition whitespace-nowrap min-h-[38px] ${
                tab === 'slips' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              <FileText size={14} />
              <span>Shopping Slips</span>
              <span className="ml-1 px-1.5 py-0.5 bg-slate-200 text-slate-700 text-[10px] rounded-full font-mono">
                {slips.length}
              </span>
            </button>
            <button
              onClick={() => setTab('riders')}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold transition whitespace-nowrap min-h-[38px] ${
                tab === 'riders' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              <Truck size={14} />
              <span>Active Fleet</span>
              <span className="ml-1 px-1.5 py-0.5 bg-slate-200 text-slate-700 text-[10px] rounded-full font-mono">
                {riders.length}
              </span>
            </button>
          </div>
        </div>

        {/* Tab 1: Live Orders */}
        {tab === 'orders' && (
          <div className="space-y-3">
            {orders.length === 0 ? (
              <div className="text-center py-12 text-slate-400 text-xs font-semibold">
                No active orders at this moment.
              </div>
            ) : (
              orders.map((o) => {
                const orderId = o._id || o.id;
                const isBusy = !!actionLoading[orderId];
                return (
                  <div
                    key={orderId}
                    className="p-4 border border-slate-200 rounded-xl hover:border-slate-300 transition-all bg-white flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-xs"
                  >
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono font-extrabold text-sm text-slate-900">
                          #{String(orderId).slice(-6).toUpperCase()}
                        </span>
                        <Badge
                          variant={
                            o.status === 'delivered'
                              ? 'success'
                              : o.status === 'out_for_delivery'
                              ? 'info'
                              : o.status === 'pending'
                              ? 'warning'
                              : 'neutral'
                          }
                        >
                          {String(o.status || '').replace(/_/g, ' ').toUpperCase()}
                        </Badge>
                        <span className="text-xs text-slate-400 font-medium flex items-center gap-1">
                          <Clock size={12} />
                          {new Date(o.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </div>
                      <div className="text-xs text-slate-600 mt-1.5 flex flex-wrap items-center gap-x-2">
                        <span className="font-bold text-slate-900">{o.customerName || o.customer?.name || 'Customer'}</span>
                        <span className="text-slate-400">&bull;</span>
                        <span className="text-slate-500">{o.phone || o.customer?.phone}</span>
                        <span className="text-slate-400">&bull;</span>
                        <span className="font-mono font-extrabold text-slate-900">₹{o.totalAmount}</span>
                      </div>
                      {o.address && (
                        <p className="text-[11px] text-slate-400 mt-1 flex items-center gap-1 truncate max-w-lg">
                          <MapPin size={12} className="shrink-0 text-slate-400" />
                          <span className="truncate">{o.address}</span>
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-2 flex-wrap pt-2 md:pt-0 border-t md:border-t-0 border-slate-100">
                      {/* Action buttons */}
                      {o.status === 'pending' && (
                        <button
                          onClick={() => handleConfirm(orderId)}
                          disabled={isBusy}
                          className="px-3.5 py-2 bg-[#FFE600] hover:bg-yellow-400 text-slate-950 rounded-xl text-xs font-black transition shadow-xs active:scale-95 disabled:opacity-50 min-h-[40px]"
                        >
                          {isBusy ? 'Processing...' : 'Confirm Order'}
                        </button>
                      )}
                      {(o.status === 'confirmed' || o.status === 'preparing') && (
                        <button
                          onClick={() => handleReady(orderId)}
                          disabled={isBusy}
                          className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition shadow-xs active:scale-95 disabled:opacity-50 min-h-[40px]"
                        >
                          {isBusy ? 'Processing...' : 'Mark Ready'}
                        </button>
                      )}
                      {/* Rider Assign Dropdown */}
                      {o.status !== 'delivered' && o.status !== 'cancelled' && (
                        <select
                          onChange={(e) => {
                            if (e.target.value) {
                              handleAssignRider(orderId, e.target.value);
                            }
                          }}
                          defaultValue=""
                          disabled={isBusy}
                          className="px-3 py-2 border border-slate-200 rounded-xl text-xs font-medium text-slate-700 bg-white hover:border-slate-300 transition min-h-[40px]"
                        >
                          <option value="" disabled>
                            {o.rider ? `Assigned: ${o.rider?.name || 'Rider'}` : 'Assign Rider'}
                          </option>
                          {riders.map((r) => (
                            <option key={r._id || r.id} value={r._id || r.id}>
                              {r.name} ({r.town?.name || 'All Towns'}) · {(r.activeDeliveries || 0) > 0 ? 'On Delivery' : 'Inactive'}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* Tab 2: Shopping Slips */}
        {tab === 'slips' && (
          <div className="space-y-3">
            {slips.length === 0 ? (
              <div className="text-center py-12 text-slate-400 text-xs font-semibold">
                No active shopping slips at this moment.
              </div>
            ) : (
              slips.map((s) => (
                <div
                  key={s._id || s.id}
                  className="p-4 border border-slate-200 rounded-xl bg-white flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-xs"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-extrabold text-sm text-slate-900">
                        Slip #{String(s._id || s.id).slice(-6).toUpperCase()}
                      </span>
                      <Badge
                        variant={
                          s.status === 'quoted'
                            ? 'info'
                            : s.status === 'converted'
                            ? 'success'
                            : s.status === 'rejected'
                            ? 'danger'
                            : 'warning'
                        }
                      >
                        {String(s.status || '').toUpperCase()}
                      </Badge>
                    </div>
                    <p className="text-xs text-slate-600 mt-1">
                      Customer: <span className="font-bold text-slate-900">{s.customer?.name || 'Customer'}</span> ({s.customer?.phone})
                    </p>
                    <p className="text-[11px] text-slate-400 mt-0.5">{s.notes || 'Photo shopping list'}</p>
                  </div>
                  {s.quotation?.total && (
                    <div className="text-left md:text-right pt-2 md:pt-0 border-t md:border-t-0 border-slate-100">
                      <span className="text-[10px] text-slate-400 uppercase font-bold block">Quotation</span>
                      <span className="font-mono text-base font-black text-slate-900">₹{s.quotation.total}</span>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        )}

        {/* Tab 3: Active Fleet */}
        {tab === 'riders' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {riders.length === 0 ? (
              <div className="col-span-full text-center py-12 text-slate-400 text-xs font-semibold">
                No delivery fleet found.
              </div>
            ) : (
              riders.map((r) => (
                <div key={r._id || r.id} className="p-4 border border-slate-200 rounded-xl bg-white shadow-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-xs text-slate-900">{r.name}</span>
                    <Badge variant={r.isActive !== false ? 'success' : 'neutral'}>
                      {r.isActive !== false ? 'Active' : 'Inactive'}
                    </Badge>
                  </div>
                  <p className="text-xs text-slate-500 mt-1.5 flex items-center gap-1.5">
                    <Phone size={12} className="text-slate-400" />
                    <span>{r.phone}</span>
                  </p>
                  <p className="text-[11px] text-slate-400 mt-1 truncate">{r.email}</p>
                </div>
              ))
            )}
          </div>
        )}
      </Card>
    </div>
  );
}