import React, { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../../context/AuthContext';
import {
  getShopOverviewMetrics,
  getMyShopProfile,
  updateShopOperatingStatus,
  getLocationTown,
  getLocationShops,
  createLocationShop,
  updateLocationShop,
  deleteLocationShop
} from '../../api/shops';
import socketService from '../../api/socket';

import PageHeader from '../../components/common/PageHeader';
import Card from '../../components/common/Card';
import Badge from '../../components/common/Badge';
import Button from '../../components/common/Button';
import Modal from '../../components/common/Modal';

import {
  Store,
  MapPin,
  Clock,
  ShoppingBag,
  Package,
  Truck,
  CheckCircle2,
  AlertCircle,
  FileText,
  IndianRupee,
  RefreshCw,
  Power,
  Calendar,
  Layers,
  ArrowUpRight,
  TrendingUp,
  ShieldCheck,
  Plus,
  Trash2,
  Edit,
  Compass,
  ExternalLink,
  SlidersHorizontal
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { geocodeAddress } from '../../api/geocoding';

const DATE_RANGES = [
  { id: 'today', label: 'Today' },
  { id: '7d', label: 'Last 7 Days' },
  { id: '30d', label: 'Last 30 Days' },
  { id: 'all', label: 'All Time' }
];

export default function ShopOverview() {
  const { user, shop, town, token, isAuthenticated, refreshUser } = useAuth();

  const [range, setRange] = useState('7d');
  const [data, setData] = useState(null);
  const [shopProfile, setShopProfile] = useState(null);
  const [locationTown, setLocationTown] = useState(null);
  const [locationShops, setLocationShops] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [togglingStatus, setTogglingStatus] = useState(false);

  // Add Shop Modal State (Auto-geocoded from address)
  const [isAddShopOpen, setIsAddShopOpen] = useState(false);
  const [shopForm, setShopForm] = useState({
    name: '',
    category: 'Grocery',
    phone: '',
    address: '',
    description: '',
    lat: '',
    lng: ''
  });
  const [shopSubmitting, setShopSubmitting] = useState(false);
  const [shopError, setShopError] = useState('');
  const [geocodingShop, setGeocodingShop] = useState(false);
  const [shopCoords, setShopCoords] = useState(null);
  const [showManualCoords, setShowManualCoords] = useState(false);

  const shopName = shopProfile?.name || shop?.name || 'Local Store';
  const shopCategory = shopProfile?.category || shop?.category || 'Retail Outlet';
  const townName = locationTown?.town?.name || shopProfile?.town?.name || town?.name || user?.town?.name || 'Commercial Hub';
  const isAccepting = shopProfile?.isAcceptingOrders !== false;

  const handleGeocodeOverviewShop = async () => {
    if (!shopForm.address.trim()) {
      setShopError('Please enter shop address before calculating coordinates.');
      return;
    }
    setGeocodingShop(true);
    setShopError('');
    try {
      const res = await geocodeAddress(shopForm.address.trim(), townName);
      if (res && res.success && res.data) {
        setShopCoords(res.data);
        setShopForm(prev => ({
          ...prev,
          lat: String(res.data.lat),
          lng: String(res.data.lng)
        }));
      } else {
        setShopError('Could not geocode shop address. Please verify area or landmark.');
      }
    } catch (err) {
      setShopError(err.message || 'Geocoding failed for store address.');
    } finally {
      setGeocodingShop(false);
    }
  };

  const fetchOverview = useCallback(async (isSilent = false) => {
    if (!isSilent) setLoading(true);
    setError(null);
    try {
      const [metricsRes, profileRes, townRes, shopsRes] = await Promise.all([
        getShopOverviewMetrics(range).catch((err) => {
          console.warn('Overview metrics load warning:', err.message);
          return { data: null };
        }),
        getMyShopProfile().catch(() => ({ data: null })),
        getLocationTown().catch(() => ({ data: null })),
        getLocationShops().catch((err) => {
          console.warn('Failed to load location shops:', err.message);
          return { data: [] };
        })
      ]);

      if (metricsRes && metricsRes.data) setData(metricsRes.data);
      if (profileRes && profileRes.data) setShopProfile(profileRes.data);
      if (townRes && townRes.data) setLocationTown(townRes.data);
      
      const shopsList = Array.isArray(shopsRes?.data)
        ? shopsRes.data
        : (Array.isArray(shopsRes) ? shopsRes : []);
      setLocationShops(shopsList);
    } catch (err) {
      setError(err.message || 'Failed to load town overview.');
    } finally {
      if (!isSilent) setLoading(false);
    }
  }, [range]);

  const handleCreateShop = async (e) => {
    e.preventDefault();
    setShopSubmitting(true);
    setShopError('');
    try {
      const payload = {
        name: shopForm.name,
        category: shopForm.category,
        phone: shopForm.phone,
        address: shopForm.address,
        description: shopForm.description
      };
      if (shopForm.lat && shopForm.lng) {
        payload.location = {
          type: 'Point',
          coordinates: [parseFloat(shopForm.lng), parseFloat(shopForm.lat)]
        };
      }
      await createLocationShop(payload);
      setIsAddShopOpen(false);
      setShopForm({
        name: '',
        category: 'Grocery',
        phone: '',
        address: '',
        description: '',
        lat: '',
        lng: ''
      });
      setShopCoords(null);
      fetchOverview(true);
    } catch (err) {
      setShopError(err.message || 'Failed to create shop.');
    } finally {
      setShopSubmitting(false);
    }
  };

  useEffect(() => {
    fetchOverview();
  }, [fetchOverview]);

  // Real-time socket subscriptions to keep overview fresh
  useEffect(() => {
    if (!isAuthenticated) return;

    socketService.connect(token, isAuthenticated);
    const unsubOrderCreated = socketService.on('order:created', () => fetchOverview(true));
    const unsubOrderConfirmed = socketService.on('order:confirmed', () => fetchOverview(true));
    const unsubOrderDelivered = socketService.on('order:delivered', () => fetchOverview(true));
    const unsubSlipsChanged = socketService.on('slips:changed', () => fetchOverview(true));
    const unsubShopStatus = socketService.on('shop:status_changed', (payload) => {
      if (payload && typeof payload.isAcceptingOrders === 'boolean') {
        setShopProfile((prev) =>
          prev ? { ...prev, isAcceptingOrders: payload.isAcceptingOrders } : prev
        );
      }
      fetchOverview(true);
    });

    return () => {
      unsubOrderCreated();
      unsubOrderConfirmed();
      unsubOrderDelivered();
      unsubSlipsChanged();
      unsubShopStatus();
    };
  }, [token, isAuthenticated, fetchOverview]);

  // Toggle Open/Closed Store status
  const handleToggleOperatingStatus = async () => {
    if (togglingStatus) return;
    const newStatus = !isAccepting;
    setTogglingStatus(true);
    try {
      await updateShopOperatingStatus(newStatus);
      setShopProfile((prev) => (prev ? { ...prev, isAcceptingOrders: newStatus } : { isAcceptingOrders: newStatus }));
      if (refreshUser) refreshUser();
    } catch (err) {
      setError(err.message || 'Failed to update store operating status.');
    } finally {
      setTogglingStatus(false);
    }
  };

  const op = data?.operational || {};
  const fin = data?.financials || {};
  const cod = data?.cod || {};
  const slips = data?.slips || {};
  const products = op?.products || {};
  const dailyTrend = data?.dailyTrend || [];

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <PageHeader
        title={`${townName} Location Manager Console`}
        subtitle={`Commercial Hub Operations, Multi-Store Oversight & District Fulfillment for ${townName}`}
        action={
          <div className="flex items-center gap-3">
            {/* Open / Closed Operating Switch */}
            <button
              onClick={handleToggleOperatingStatus}
              disabled={togglingStatus}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition flex items-center gap-2 border shadow-xs disabled:opacity-60 disabled:cursor-not-allowed ${
                isAccepting
                  ? 'bg-green-50 border-green-200 text-green-900 hover:bg-green-100'
                  : 'bg-red-50 border-red-200 text-[#E52222] hover:bg-red-100'
              }`}
            >
              {togglingStatus ? (
                <span className="w-3.5 h-3.5 border-2 border-current border-t-transparent rounded-full animate-spin shrink-0" />
              ) : (
                <Power size={14} className={isAccepting ? 'text-green-600' : 'text-red-600'} />
              )}
              <span>
                {togglingStatus ? 'Updating...' : (isAccepting ? 'Hub: Open' : 'Hub: Paused')}
              </span>
            </button>

            <Button
              variant="secondary"
              size="md"
              icon={RefreshCw}
              onClick={() => fetchOverview(false)}
              disabled={loading}
              loading={loading}
            >
              Refresh
            </Button>
          </div>
        }
        badge={
          <Badge variant="primary">
            {townName} Commercial Hub
          </Badge>
        }
      />

      {/* Error Feedback Banner */}
      {error && (
        <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs rounded-xl flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertCircle size={16} className="shrink-0 text-red-600" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => setError(null)}
            className="text-red-500 hover:text-red-700 font-bold ml-2 text-base leading-none"
            title="Dismiss error"
          >
            &times;
          </button>
        </div>
      )}

      {/* Tenancy & Quick Operational Banner */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card className="p-4 bg-white border border-gray-200 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#FFE500]/20 flex items-center justify-center text-[#171717] shrink-0 font-bold">
            <Store size={20} />
          </div>
          <div className="min-w-0">
            <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider block">Assigned Town Hub</span>
            <h4 className="text-sm font-extrabold text-[#171717] truncate">{townName}</h4>
            <span className="text-xs text-gray-500">{locationTown?.town?.district || 'Commercial District'}</span>
          </div>
        </Card>

        <Card className="p-4 bg-white border border-gray-200 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
            <Layers size={20} />
          </div>
          <div className="min-w-0">
            <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider block">Stores Under Management</span>
            <h4 className="text-sm font-extrabold text-[#171717] truncate">{locationShops.length} Registered Outlets</h4>
            <Link to="/shop/shops" className="text-xs text-blue-600 font-semibold hover:underline">
              View All Stores &rarr;
            </Link>
          </div>
        </Card>

        <Card className="p-4 bg-white border border-gray-200 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
            <MapPin size={20} />
          </div>
          <div className="min-w-0">
            <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider block">Delivery Coverage</span>
            <h4 className="text-sm font-extrabold text-[#171717] truncate">20km Geofence Radius</h4>
            <span className="text-xs text-gray-500">Auto-Geocoded Town Outlets</span>
          </div>
        </Card>
      </div>

      {/* Location Manager Tenancy & Multi-Shop Management Section */}
      <Card className="p-5 bg-white border border-gray-200">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b border-gray-100 pb-4 mb-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-black uppercase tracking-wider">
                Location Manager
              </span>
              <span className="text-xs text-gray-500 font-semibold">
                Strict 20km Delivery Geofence
              </span>
            </div>
            <h3 className="text-base font-extrabold text-[#171717] mt-1">
              Shops Under {townName} ({locationShops.length})
            </h3>
            <p className="text-xs text-gray-500 mt-0.5">
              You have full authority to add, update, and manage all stores and products in this location.
            </p>
          </div>
          <Button
            variant="primary"
            size="sm"
            icon={Plus}
            onClick={() => setIsAddShopOpen(true)}
          >
            Add New Shop
          </Button>
        </div>

        {locationShops.length === 0 ? (
          <div className="py-8 text-center text-gray-400 text-xs font-semibold">
            No shops registered yet in this location. Click "Add New Shop" to onboard your first store!
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {locationShops.map((s) => (
              <div
                key={s._id}
                className="p-4 rounded-xl border border-gray-200 bg-gray-50/50 hover:bg-white hover:border-[#FFE500] hover:shadow-xs transition"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="px-2 py-0.5 rounded-md bg-white border border-gray-200 text-[10px] font-bold text-gray-600 uppercase tracking-wide">
                      {s.category}
                    </span>
                    <h4 className="text-sm font-extrabold text-[#171717] mt-1.5 truncate">
                      {s.name}
                    </h4>
                    <p className="text-xs text-gray-500 truncate mt-0.5">
                      {s.address}
                    </p>
                  </div>
                  <Badge variant={s.isActive ? 'success' : 'neutral'}>
                    {s.isActive ? 'Active' : 'Inactive'}
                  </Badge>
                </div>

                <div className="mt-3.5 pt-3 border-t border-gray-200/60 flex items-center justify-between text-xs">
                  <Link
                    to={`/shop/orders?shopId=${s._id}`}
                    className="font-bold text-slate-700 hover:text-black flex items-center gap-1"
                  >
                    View Orders &rarr;
                  </Link>
                  <Link
                    to={`/shop/products?shopId=${s._id}`}
                    className="font-bold text-blue-600 hover:underline flex items-center gap-1"
                  >
                    Products ({s.productCount || 0}) &rarr;
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Date Range Selector */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 bg-white p-3.5 rounded-2xl border border-gray-200 shadow-xs">
        <span className="text-xs font-bold text-gray-500 uppercase tracking-wider flex items-center gap-1.5 shrink-0">
          <Calendar size={14} /> Telemetry Range:
        </span>
        <div className="flex items-center gap-1 overflow-x-auto w-full sm:w-auto pb-1 sm:pb-0 scrollbar-none">
          {DATE_RANGES.map((r) => (
            <button
              key={r.id}
              onClick={() => setRange(r.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition ${
                range === r.id
                  ? 'bg-[#171717] text-white shadow-xs'
                  : 'text-gray-600 hover:bg-gray-100'
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>

      {/* SECTION 1: LIVE ORDER PIPELINE METRICS */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-bold text-gray-500 uppercase tracking-wider flex items-center gap-1.5">
            <ShoppingBag size={14} /> Active Order Processing Queue ({range})
          </h3>
          <Link to="/shop/orders" className="text-xs font-bold text-blue-600 hover:underline">
            Open Orders Board &rarr;
          </Link>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <Card className="p-3.5 bg-white border border-gray-200 border-l-4 border-l-blue-500">
            <span className="text-[11px] font-bold text-gray-500 block">Orders Today</span>
            <span className="text-2xl font-black text-[#171717] mt-1 block">{op.ordersTodayCount || 0}</span>
          </Card>

          <Card className="p-3.5 bg-white border border-gray-200 border-l-4 border-l-amber-500">
            <span className="text-[11px] font-bold text-gray-500 block">Needs Review</span>
            <span className="text-2xl font-black text-[#171717] mt-1 block">{op.pendingActionCount || 0}</span>
          </Card>

          <Card className="p-3.5 bg-white border border-gray-200 border-l-4 border-l-yellow-400">
            <span className="text-[11px] font-bold text-gray-500 block">In Kitchen</span>
            <span className="text-2xl font-black text-[#171717] mt-1 block">{op.preparingCount || 0}</span>
          </Card>

          <Card className="p-3.5 bg-white border border-gray-200 border-l-4 border-l-green-500">
            <span className="text-[11px] font-bold text-gray-500 block">Ready for Pickup</span>
            <span className="text-2xl font-black text-[#171717] mt-1 block">{op.readyForPickupCount || 0}</span>
          </Card>

          <Card className="p-3.5 bg-white border border-gray-200 border-l-4 border-l-purple-500">
            <span className="text-[11px] font-bold text-gray-500 block">Out for Delivery</span>
            <span className="text-2xl font-black text-[#171717] mt-1 block">{op.outForDeliveryCount || 0}</span>
          </Card>

          <Card className="p-3.5 bg-white border border-gray-200 border-l-4 border-l-gray-400">
            <span className="text-[11px] font-bold text-gray-500 block">Delivered Orders</span>
            <span className="text-2xl font-black text-[#171717] mt-1 block">{op.completedCount || 0}</span>
          </Card>
        </div>
      </div>

      {/* SECTION 2: FINANCIAL BREAKDOWN & COD SETTLEMENT MONITORING */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Business Reporting Card */}
        <Card className="p-5 space-y-4 bg-white border border-gray-200">
          <div className="flex items-center justify-between pb-3 border-b border-gray-100">
            <div>
              <h3 className="text-sm font-extrabold text-[#171717]">Order Values & Gross Reporting</h3>
              <p className="text-[11px] text-gray-500 mt-0.5">Authoritative backend totals (Excludes cancelled orders)</p>
            </div>
            <Badge variant="neutral">{range}</Badge>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="p-4 rounded-xl bg-gray-50 border border-gray-200/80">
              <span className="text-xs text-gray-500 block">Gross Order Value</span>
              <span className="text-xl font-black text-[#171717] mt-1 block">
                ₹{(fin.grossOrderValue || 0).toFixed(2)}
              </span>
              <span className="text-[11px] text-gray-400 mt-0.5 block">Subtotal + Delivery Fees</span>
            </div>

            <div className="p-4 rounded-xl bg-green-50/60 border border-green-200">
              <span className="text-xs text-green-800 font-semibold block">Delivered Order Value</span>
              <span className="text-xl font-black text-green-900 mt-1 block">
                ₹{(fin.deliveredOrderValue || 0).toFixed(2)}
              </span>
              <span className="text-[11px] text-green-700 mt-0.5 block">Completed Deliveries</span>
            </div>
          </div>

          <div className="space-y-2 pt-2 text-xs text-gray-600 border-t border-gray-100">
            <div className="flex justify-between">
              <span>Gross Product Subtotal:</span>
              <span className="font-bold text-[#171717]">₹{(fin.grossSubtotal || 0).toFixed(2)}</span>
            </div>
            <div className="flex justify-between">
              <span>Customer Delivery Fees:</span>
              <span className="font-bold text-[#171717]">₹{(fin.totalDeliveryFees || 0).toFixed(2)}</span>
            </div>
            <div className="flex justify-between">
              <span>Delivered Product Subtotal:</span>
              <span className="font-bold text-[#171717]">₹{(fin.deliveredSubtotal || 0).toFixed(2)}</span>
            </div>
          </div>
          <p className="text-[11px] text-gray-400 italic">
            * Order value represents gross customer billings. Settlement procedures, platform commission deductions, and net store disbursements remain subject to approved commercial policy.
          </p>
        </Card>

        {/* COD Cash Operations & Visibility Card */}
        <Card className="p-5 space-y-4 bg-white border border-gray-200">
          <div className="flex items-center justify-between pb-3 border-b border-gray-100">
            <div>
              <h3 className="text-sm font-extrabold text-[#171717]">Cash on Delivery (COD) Visibility</h3>
              <p className="text-[11px] text-gray-500 mt-0.5">Monitoring delivery partner cash collections</p>
            </div>
            <Badge variant="warning">Cash In Transit</Badge>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200">
              <span className="text-xs text-amber-800 font-semibold block">COD Pending Collection</span>
              <span className="text-xl font-black text-amber-900 mt-1 block">
                ₹{(cod.pendingCollectionAmount || 0).toFixed(2)}
              </span>
              <span className="text-[11px] text-amber-700 mt-0.5 block">Awaiting Customer Handover</span>
            </div>

            <div className="p-4 rounded-xl bg-blue-50 border border-blue-200">
              <span className="text-xs text-blue-800 font-semibold block">Collected by Rider</span>
              <span className="text-xl font-black text-blue-900 mt-1 block">
                ₹{(cod.collectedByRiderAmount || 0).toFixed(2)}
              </span>
              <span className="text-[11px] text-blue-700 mt-0.5 block">Held by Delivery Partners</span>
            </div>
          </div>

          <div className="space-y-2 pt-2 text-xs text-gray-600 border-t border-gray-100">
            <div className="flex justify-between">
              <span>Deposited at Store:</span>
              <span className="font-bold text-[#171717]">₹{(cod.depositedAtShopAmount || 0).toFixed(2)}</span>
            </div>
            <div className="flex justify-between">
              <span>Settled to Platform / Bank:</span>
              <span className="font-bold text-[#171717]">₹{(cod.settledAmount || 0).toFixed(2)}</span>
            </div>
          </div>
          <p className="text-[11px] text-gray-400 italic">
            * Operational monitoring only. Formal rider cash handover reconciliation procedures are scheduled for future governance stages.
          </p>
        </Card>
      </div>

      {/* SECTION 3: INVENTORY TELEMETRY & SHOPPING SLIP PIPELINE */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Product Catalog & Inventory Card */}
        <Card className="p-5 space-y-4 bg-white border border-gray-200">
          <div className="flex items-center justify-between pb-3 border-b border-gray-100">
            <h3 className="text-sm font-extrabold text-[#171717]">Catalog & Inventory Health</h3>
            <Link to="/shop/products" className="text-xs font-bold text-blue-600 hover:underline">
              Manage Catalog &rarr;
            </Link>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3 text-center">
            <div className="p-3 rounded-xl bg-gray-50 border border-gray-200">
              <span className="text-[11px] text-gray-500 block">Total</span>
              <span className="text-lg font-black text-[#171717]">{products.totalProducts || 0}</span>
            </div>
            <div className="p-3 rounded-xl bg-green-50 border border-green-200 text-green-900">
              <span className="text-[11px] text-green-700 block">Available</span>
              <span className="text-lg font-black">{products.availableProducts || 0}</span>
            </div>
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900">
              <span className="text-[11px] text-amber-700 block">Low Stock</span>
              <span className="text-lg font-black">{products.lowStockProducts || 0}</span>
            </div>
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-[#E52222]">
              <span className="text-[11px] text-red-700 block">Out of Stock</span>
              <span className="text-lg font-black">{products.outOfStockProducts || 0}</span>
            </div>
          </div>
        </Card>

        {/* Shopping Slip Pipeline Card */}
        <Card className="p-5 space-y-4 bg-white border border-gray-200">
          <div className="flex items-center justify-between pb-3 border-b border-gray-100">
            <h3 className="text-sm font-extrabold text-[#171717]">Customer Shopping Slips Pipeline</h3>
            <Link to="/shop/slips" className="text-xs font-bold text-blue-600 hover:underline">
              Review Slips &rarr;
            </Link>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3 text-center">
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900">
              <span className="text-[11px] text-amber-700 block">New / Review</span>
              <span className="text-lg font-black">{slips.submitted || 0}</span>
            </div>
            <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-blue-900">
              <span className="text-[11px] text-blue-700 block">Quoted</span>
              <span className="text-lg font-black">{slips.quoted || 0}</span>
            </div>
            <div className="p-3 rounded-xl bg-green-50 border border-green-200 text-green-900">
              <span className="text-[11px] text-green-700 block">Converted</span>
              <span className="text-lg font-black">{slips.converted || 0}</span>
            </div>
            <div className="p-3 rounded-xl bg-gray-50 border border-gray-200">
              <span className="text-[11px] text-gray-500 block">Total</span>
              <span className="text-lg font-black text-[#171717]">{slips.total || 0}</span>
            </div>
          </div>
        </Card>
      </div>

      {/* SECTION 4: 7-DAY DAILY SALES & ORDER VOLUME TREND */}
      {dailyTrend && dailyTrend.length > 0 && (
        <Card className="p-5 space-y-4 bg-white border border-gray-200">
          <div className="flex items-center justify-between pb-2 border-b border-gray-100">
            <h3 className="text-sm font-extrabold text-[#171717] flex items-center gap-2">
              <TrendingUp size={16} className="text-green-600" /> Recent Daily Trend (Last 7 Days)
            </h3>
            <span className="text-xs text-gray-400">Excludes cancelled orders</span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-gray-400 uppercase font-bold border-b border-gray-100">
                <tr>
                  <th className="py-2.5">Date</th>
                  <th className="py-2.5 text-center">Orders Count</th>
                  <th className="py-2.5 text-right">Daily Sales (COD)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50 font-medium">
                {dailyTrend.map((row) => (
                  <tr key={row._id} className="hover:bg-gray-50/50">
                    <td className="py-2 font-bold text-[#171717]">{row._id}</td>
                    <td className="py-2 text-center text-gray-700">{row.orderCount} orders</td>
                    <td className="py-2 text-right font-black text-green-700">₹{(row.dailySales || 0).toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      {/* Add New Shop to Location Modal */}
      <Modal
        isOpen={isAddShopOpen}
        onClose={() => setIsAddShopOpen(false)}
        title="Add New Shop to Location"
        subtitle={`The new shop will be immediately registered under ${townName} and live in the customer app.`}
      >
        <form onSubmit={handleCreateShop} className="space-y-4 text-xs">
          {shopError && (
            <div className="p-3 bg-red-50 text-red-700 rounded-xl border border-red-200">
              {shopError}
            </div>
          )}

          <div>
            <label className="block font-bold text-gray-700 mb-1">Shop Name *</label>
            <input
              type="text"
              required
              placeholder="e.g. Mangaldai Fresh Mart"
              value={shopForm.name}
              onChange={(e) => setShopForm({ ...shopForm, name: e.target.value })}
              className="w-full px-3.5 py-2 bg-gray-50 border border-gray-200 rounded-xl font-semibold text-[#171717]"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-gray-700 mb-1">Category *</label>
              <select
                value={shopForm.category}
                onChange={(e) => setShopForm({ ...shopForm, category: e.target.value })}
                className="w-full px-3.5 py-2 bg-gray-50 border border-gray-200 rounded-xl font-semibold text-[#171717]"
              >
                <option value="Grocery">Grocery</option>
                <option value="Food">Food</option>
                <option value="Vegetables">Vegetables</option>
                <option value="Fruits">Fruits</option>
                <option value="Fish & Meat">Fish & Meat</option>
                <option value="Beauty & Fashion">Beauty & Fashion</option>
                <option value="Electronics">Electronics</option>
                <option value="Medicine">Medicine</option>
              </select>
            </div>
            <div>
              <label className="block font-bold text-gray-700 mb-1">Phone Number *</label>
              <input
                type="tel"
                required
                placeholder="9876543210"
                value={shopForm.phone}
                onChange={(e) => setShopForm({ ...shopForm, phone: e.target.value })}
                className="w-full px-3.5 py-2 bg-gray-50 border border-gray-200 rounded-xl text-[#171717]"
              />
            </div>
          </div>

          <div>
            <label className="block font-bold text-gray-700 mb-1">Shop Address *</label>
            <div className="flex gap-2">
              <input
                type="text"
                required
                placeholder="e.g. Shop 4B, Main Market Road"
                value={shopForm.address}
                onChange={(e) => setShopForm({ ...shopForm, address: e.target.value })}
                className="w-full px-3.5 py-2 bg-gray-50 border border-gray-200 rounded-xl text-[#171717]"
              />
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={handleGeocodeOverviewShop}
                loading={geocodingShop}
                icon={Compass}
                className="shrink-0 font-bold"
              >
                Verify GPS
              </Button>
            </div>
            <p className="text-[11px] text-gray-500 mt-1">
              Auto-calculates storefront GPS coordinates from address for customer discovery and routing.
            </p>
          </div>

          {shopForm.lat && shopForm.lng ? (
            <div className="p-3 sm:p-3.5 bg-emerald-50/90 border border-emerald-200/90 rounded-xl text-emerald-950 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <div className="w-8 h-8 rounded-lg bg-emerald-100 border border-emerald-200/60 text-emerald-700 flex items-center justify-center shrink-0">
                  <MapPin size={16} className="text-emerald-700" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-extrabold text-xs text-emerald-950">Storefront GPS Calibrated</span>
                    <span className="hidden sm:inline-block w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
                    <span className="text-[11px] font-mono font-bold text-emerald-800 bg-white/80 border border-emerald-200/80 px-2 py-0.5 rounded-md shrink-0">
                      {Number(shopForm.lat).toFixed(4)}° N, {Number(shopForm.lng).toFixed(4)}° E
                    </span>
                  </div>
                  {shopCoords?.displayName && (
                    <p className="text-[11px] text-emerald-700/90 truncate mt-0.5" title={shopCoords.displayName}>
                      📍 {shopCoords.displayName}
                    </p>
                  )}
                </div>
              </div>
              <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0 pt-2 sm:pt-0 border-t border-emerald-200/60 sm:border-0">
                <Badge variant="success" className="px-2 py-0.5 text-[10px] font-bold shrink-0 whitespace-nowrap">Geocoded</Badge>
                <a
                  href={`https://www.google.com/maps?q=${shopForm.lat},${shopForm.lng}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-2.5 py-1.5 bg-white hover:bg-emerald-100/80 border border-emerald-300 rounded-lg text-xs font-bold text-emerald-800 flex items-center gap-1.5 shrink-0 whitespace-nowrap shadow-2xs transition active:scale-95"
                >
                  <span className="whitespace-nowrap">Verify on Map</span>
                  <ExternalLink size={12} className="shrink-0" />
                </a>
              </div>
            </div>
          ) : (
            <div className="p-3 bg-amber-50/60 border border-amber-200/80 rounded-xl text-xs text-amber-800 flex items-center gap-2">
              <MapPin size={16} className="text-amber-600 shrink-0" />
              <span>Coordinates will fallback to <strong>{townName}</strong> center if GPS verification is skipped.</span>
            </div>
          )}

          {/* Optional Manual GPS Fine-Tuning */}
          <div className="flex items-center justify-between pt-0.5">
            <button
              type="button"
              onClick={() => setShowManualCoords(!showManualCoords)}
              className="text-[11px] font-bold text-amber-900 hover:text-amber-950 flex items-center gap-1.5 transition cursor-pointer"
            >
              <SlidersHorizontal size={12} className="text-amber-700" />
              <span>{showManualCoords ? 'Hide Manual Coordinates' : 'Fine-Tune Coordinates (Latitude / Longitude)'}</span>
            </button>
            {shopForm.lat && shopForm.lng && (
              <span className="text-[10px] text-gray-400">
                Tip: Copy exact coords from Google Maps if needed
              </span>
            )}
          </div>

          {showManualCoords && (
            <div className="p-3 bg-amber-50/70 border border-amber-200 rounded-xl space-y-2">
              <span className="block text-[11px] font-bold text-amber-900 uppercase tracking-wide">
                Storefront Pin Fine-Tuning (Optional)
              </span>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] font-bold text-gray-600 mb-0.5">Latitude (° N)</label>
                  <input
                    type="number"
                    step="0.0001"
                    placeholder="26.1811"
                    value={shopForm.lat}
                    onChange={(e) => {
                      const val = e.target.value;
                      setShopForm(prev => ({ ...prev, lat: val }));
                      setShopCoords(prev => ({ ...(prev || {}), lat: parseFloat(val) || 0 }));
                    }}
                    className="w-full px-3 py-1.5 bg-white border border-gray-200 rounded-lg font-mono text-xs focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-gray-600 mb-0.5">Longitude (° E)</label>
                  <input
                    type="number"
                    step="0.0001"
                    placeholder="91.8322"
                    value={shopForm.lng}
                    onChange={(e) => {
                      const val = e.target.value;
                      setShopForm(prev => ({ ...prev, lng: val }));
                      setShopCoords(prev => ({ ...(prev || {}), lng: parseFloat(val) || 0 }));
                    }}
                    className="w-full px-3 py-1.5 bg-white border border-gray-200 rounded-lg font-mono text-xs focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
                  />
                </div>
              </div>
            </div>
          )}

          <div>
            <label className="block font-bold text-gray-700 mb-1">Description (Optional)</label>
            <textarea
              rows={2}
              placeholder="Fresh local groceries and daily essentials..."
              value={shopForm.description}
              onChange={(e) => setShopForm({ ...shopForm, description: e.target.value })}
              className="w-full px-3.5 py-2 bg-gray-50 border border-gray-200 rounded-xl text-[#171717]"
            />
          </div>

          <div className="pt-2 flex justify-end gap-2">
            <Button variant="outline" size="sm" type="button" onClick={() => setIsAddShopOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" type="submit" loading={shopSubmitting}>
              Create & Publish Shop
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
