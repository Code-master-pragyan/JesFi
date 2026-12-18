import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  isSoundEnabled,
  setSoundEnabled,
  subscribeSoundEnabled,
  unlockManagerAudio
} from '../../utils/managerNotificationSound';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import {
  getShopOrders,
  getOrderDetails,
  confirmOrder,
  markOrderPreparing,
  markOrderReady
} from '../../api/orders';
import { getLocationShops } from '../../api/shops';
import socketService from '../../api/socket';

import PageHeader from '../../components/common/PageHeader';
import Card from '../../components/common/Card';
import Badge from '../../components/common/Badge';
import Button from '../../components/common/Button';
import EmptyState from '../../components/common/EmptyState';
import OrderDetailsModal from '../../components/orders/OrderDetailsModal';
import AssignRiderModal from '../../components/orders/AssignRiderModal';

import {
  ShoppingBag,
  Search,
  Filter,
  RefreshCw,
  Clock,
  CheckCircle2,
  Package,
  Truck,
  AlertCircle,
  Eye,
  Volume2,
  VolumeX,
  Radio,
  ArrowUpDown,
  Calendar,
  Store,
  X
} from 'lucide-react';

const STATUS_TABS = [
  { id: 'all', label: 'All Orders' },
  { id: 'pending', label: 'New / Pending' },
  { id: 'confirmed', label: 'Confirmed' },
  { id: 'preparing', label: 'Preparing' },
  { id: 'ready_for_pickup', label: 'Ready for Pickup' },
  { id: 'out_for_delivery', label: 'Out for Delivery' },
  { id: 'delivered', label: 'Delivered' },
  { id: 'cancelled', label: 'Cancelled' }
];

const STATUS_BADGE_VARIANTS = {
  pending: 'warning',
  confirmed: 'primary',
  preparing: 'primary',
  ready_for_pickup: 'success',
  out_for_delivery: 'dark',
  delivered: 'success',
  cancelled: 'danger'
};

function formatRelativeTime(dateString) {
  if (!dateString) return '';
  const now = new Date();
  const date = new Date(dateString);
  const diffMs = now - date;
  if (isNaN(diffMs)) return '';
  const diffMins = Math.floor(diffMs / 60000);
  if (diffMins < 1) return 'Just now';
  if (diffMins === 1) return '1m ago';
  if (diffMins < 60) return `${diffMins}m ago`;
  const diffHours = Math.floor(diffMins / 60);
  if (diffHours === 1) return '1h ago';
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return 'Yesterday';
  return `${diffDays}d ago`;
}

export default function ShopOrders() {
  const { user, shop, town, token, isAuthenticated } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const paramShopId = searchParams.get('shopId') || '';

  const shopName = shop?.name || user?.shop?.name || 'Local Store';
  const townName = town?.name || (typeof shop?.town === 'object' ? shop?.town?.name : null) || user?.town?.name || 'Assigned Town';

  // Orders & Multi-Shop State
  const [selectedShopId, setSelectedShopId] = useState(paramShopId);
  const [shopsInTown, setShopsInTown] = useState([]);
  const [orders, setOrders] = useState([]);
  const [summary, setSummary] = useState({
    total: 0,
    pending: 0,
    confirmed: 0,
    preparing: 0,
    ready_for_pickup: 0,
    out_for_delivery: 0,
    delivered: 0,
    cancelled: 0
  });

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [selectedTab, setSelectedTab] = useState('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [sortOrder, setSortOrder] = useState('newest'); // 'newest' | 'oldest'

  // Load all shops in manager's town for filtering
  useEffect(() => {
    async function loadTownShops() {
      try {
        const res = await getLocationShops();
        if (res && res.data) {
          setShopsInTown(Array.isArray(res.data) ? res.data : []);
        }
      } catch (err) {
        console.error('Failed to load town shops:', err);
      }
    }
    loadTownShops();
  }, []);

  // Sync paramShopId from URL if changed
  useEffect(() => {
    setSelectedShopId(paramShopId);
  }, [paramShopId]);

  // Modal State
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isAssignModalOpen, setIsAssignModalOpen] = useState(false);
  const [orderToAssign, setOrderToAssign] = useState(null);
  const [loadingAction, setLoadingAction] = useState(null);

  // Audio alerts & Real-time State
  const [audioEnabled, setAudioEnabled] = useState(() => isSoundEnabled());
  const [socketConnected, setSocketConnected] = useState(false);
  const [toastMessage, setToastMessage] = useState(null);

  const toastTimerRef = useRef(null);
  const fetchOrdersRef = useRef(null);

  useEffect(() => {
    return subscribeSoundEnabled((enabled) => setAudioEnabled(enabled));
  }, []);

  const showToast = (message, type = 'success') => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToastMessage({ text: message, type });
    toastTimerRef.current = setTimeout(() => {
      setToastMessage(null);
    }, 4000);
  };

  // Load orders from backend
  const fetchOrders = useCallback(async (isSilent = false) => {
    if (!isSilent) setLoading(true);
    setError(null);
    try {
      const res = await getShopOrders({
        status: selectedTab,
        search: searchTerm,
        shopId: selectedShopId || undefined,
        limit: 100
      });

      if (res && res.data) {
        setOrders(res.data);
        if (res.summary) {
          setSummary(res.summary);
        }
      }
    } catch (err) {
      setError(err.message || 'Failed to load town orders.');
    } finally {
      if (!isSilent) setLoading(false);
    }
  }, [selectedTab, searchTerm, selectedShopId]);

  // Keep latest fetchOrders in ref so socket & polling listeners never tear down on filter switches
  useEffect(() => {
    fetchOrdersRef.current = fetchOrders;
  }, [fetchOrders]);

  // Initial fetch and on filter change
  useEffect(() => {
    fetchOrders();
  }, [fetchOrders]);

  // Socket.IO real-time connection, event listeners, and 15s polling safety net
  useEffect(() => {
    if (!isAuthenticated) return;

    socketService.connect(token, isAuthenticated);
    setSocketConnected(socketService.isConnected());

    const refreshSilent = () => {
      if (fetchOrdersRef.current) {
        fetchOrdersRef.current(true);
      }
    };

    const unsubStatus = socketService.subscribeStatus((status) => {
      setSocketConnected(status === 'connected');
      if (status === 'connected') {
        refreshSilent();
      }
    });

    // Listen to new orders incoming to this shop or town (sound & banner handled globally in ShopLayout)
    const unsubNewOrder = socketService.on('shop:new_order', (payload) => {
      showToast(`New Order #${String(payload?.orderId || '').slice(-6).toUpperCase()} received from ${payload?.customerName || 'Customer'}!`, 'info');
      refreshSilent();
    });

    const unsubOrderCreated = socketService.on('order:created', (payload) => {
      showToast(`New Order #${String(payload?.orderId || '').slice(-6).toUpperCase()} received from ${payload?.customerName || 'Customer'}!`, 'info');
      refreshSilent();
    });

    const unsubConfirmed = socketService.on('order:confirmed', refreshSilent);
    const unsubPreparing = socketService.on('order:preparing', refreshSilent);
    const unsubReady = socketService.on('order:ready_for_pickup', refreshSilent);

    const unsubRiderAssigned = socketService.on('order:rider_assigned', (payload) => {
      showToast(`Rider assigned to order #${String(payload?.orderId || '').slice(-6).toUpperCase()}!`, 'info');
      refreshSilent();
    });

    const unsubOutForDelivery = socketService.on('order:out_for_delivery', refreshSilent);
    const unsubDelivered = socketService.on('order:delivered', refreshSilent);

    const unsubCancelled = socketService.on('order:cancelled', (payload) => {
      showToast(`Order #${String(payload?.orderId || '').slice(-6).toUpperCase()} was cancelled.`, 'warning');
      refreshSilent();
    });

    const onExternalRefresh = () => refreshSilent();
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        socketService.connect(token, isAuthenticated);
        refreshSilent();
      }
    };

    window.addEventListener('jesfi:orders_refresh', onExternalRefresh);
    document.addEventListener('visibilitychange', onVisibilityChange);
    const pollInterval = setInterval(refreshSilent, 15000);

    return () => {
      unsubStatus();
      unsubNewOrder();
      unsubOrderCreated();
      unsubConfirmed();
      unsubPreparing();
      unsubReady();
      unsubRiderAssigned();
      unsubOutForDelivery();
      unsubDelivered();
      unsubCancelled();
      window.removeEventListener('jesfi:orders_refresh', onExternalRefresh);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      clearInterval(pollInterval);
    };
  }, [token, isAuthenticated]);

  // Handle Order Inspection
  const handleOpenOrder = async (order) => {
    setSelectedOrder(order);
    setIsModalOpen(true);
    // Refresh latest detailed order from backend
    try {
      const res = await getOrderDetails(order._id || order.id);
      if (res && res.data) {
        setSelectedOrder(res.data);
      }
    } catch {
      // Keep existing object if fetch fails
    }
  };

  // Open Assign Rider Modal
  const handleOpenAssignRider = (order) => {
    setOrderToAssign(order);
    setIsAssignModalOpen(true);
  };

  const handleRiderAssigned = (updatedOrder, assignedRider) => {
    showToast(`Order assigned to ${assignedRider?.name || 'delivery partner'}!`, 'success');
    if (selectedOrder && (selectedOrder._id || selectedOrder.id) === (updatedOrder._id || updatedOrder.id)) {
      setSelectedOrder(updatedOrder);
    }
    fetchOrders(true);
  };

  // Order Lifecycle Actions
  const handleConfirmOrder = async (orderId) => {
    setLoadingAction({ orderId, type: 'confirm' });
    try {
      const res = await confirmOrder(orderId);
      showToast('Order confirmed successfully. Stock deducted.', 'success');
      if (res.data) setSelectedOrder(res.data);
      fetchOrders(true);
    } catch (err) {
      showToast(err.message || 'Failed to confirm order.', 'danger');
    } finally {
      setLoadingAction(null);
    }
  };

  const handleStartPreparing = async (orderId) => {
    setLoadingAction({ orderId, type: 'prepare' });
    try {
      const res = await markOrderPreparing(orderId);
      showToast('Order marked as preparing in kitchen/fulfillment.', 'success');
      if (res.data) setSelectedOrder(res.data);
      fetchOrders(true);
    } catch (err) {
      showToast(err.message || 'Failed to update order status.', 'danger');
    } finally {
      setLoadingAction(null);
    }
  };

  const handleMarkReady = async (orderId, minutes) => {
    setLoadingAction({ orderId, type: 'ready' });
    try {
      const res = await markOrderReady(orderId, minutes);
      showToast(`Order marked ready! Committed delivery: ${minutes} mins.`, 'success');
      if (res.data) setSelectedOrder(res.data);
      fetchOrders(true);
    } catch (err) {
      showToast(err.message || 'Failed to mark order ready.', 'danger');
    } finally {
      setLoadingAction(null);
    }
  };

  // Sort orders in memory
  const sortedOrders = [...orders].sort((a, b) => {
    const timeA = new Date(a.createdAt || 0).getTime();
    const timeB = new Date(b.createdAt || 0).getTime();
    return sortOrder === 'newest' ? timeB - timeA : timeA - timeB;
  });

  return (
    <div className="space-y-6">
      {/* Toast Alert Banner */}
      {toastMessage && (
        <div
          className={`fixed top-4 right-4 z-50 px-4 py-3 rounded-xl shadow-lg border text-sm font-bold flex items-center gap-3 animate-in fade-in slide-in-from-top duration-200 ${
            toastMessage.type === 'danger'
              ? 'bg-red-50 border-red-200 text-[#E52222]'
              : toastMessage.type === 'warning'
              ? 'bg-amber-50 border-amber-200 text-amber-900'
              : toastMessage.type === 'info'
              ? 'bg-blue-50 border-blue-200 text-blue-900'
              : 'bg-green-50 border-green-200 text-green-900'
          }`}
        >
          <span>{toastMessage.text}</span>
          <button
            onClick={() => setToastMessage(null)}
            className="opacity-70 hover:opacity-100 p-1"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* Page Header */}
      <PageHeader
        title={`${townName} Orders & Dispatch`}
        subtitle={`Live fulfillment dispatch and order processing board for all stores across ${townName}`}
        action={
          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                const next = !audioEnabled;
                setSoundEnabled(next);
                setAudioEnabled(next);
                if (next) unlockManagerAudio();
              }}
              title={audioEnabled ? 'Mute new order chime' : 'Enable new order chime'}
              className="p-2.5 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-gray-700 transition"
            >
              {audioEnabled ? <Volume2 size={16} className="text-[#171717]" /> : <VolumeX size={16} className="text-gray-400" />}
            </button>
            <Button
              variant="secondary"
              size="md"
              icon={RefreshCw}
              onClick={() => fetchOrders(false)}
              disabled={loading}
            >
              Refresh
            </Button>
          </div>
        }
        badge={
          <div className="flex items-center gap-2">
            <Badge variant="primary">{summary.total || 0} Town Orders</Badge>
            <Badge variant={socketConnected ? 'success' : 'neutral'}>
              <span className="flex items-center gap-1.5">
                <Radio size={12} className={socketConnected ? 'animate-pulse text-green-600' : 'text-gray-400'} />
                {socketConnected ? 'Live Feed Connected' : 'Feed Offline (Polling)'}
              </span>
            </Badge>
          </div>
        }
      />

      {/* KPI Order Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
        <Card className="p-4 border-l-4 border-l-amber-400 bg-white">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-gray-500 uppercase tracking-wider">New Orders</span>
            <Clock size={16} className="text-amber-500" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-black text-[#171717]">{summary.pending || 0}</span>
            <span className="text-xs text-amber-600 font-semibold">Requires Action</span>
          </div>
        </Card>

        <Card className="p-4 border-l-4 border-l-yellow-400 bg-white">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-gray-500 uppercase tracking-wider">Confirmed</span>
            <CheckCircle2 size={16} className="text-yellow-500" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-black text-[#171717]">{summary.confirmed || 0}</span>
            <span className="text-xs text-gray-500 font-medium">Stock Reserved</span>
          </div>
        </Card>

        <Card className="p-4 border-l-4 border-l-blue-400 bg-white">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-gray-500 uppercase tracking-wider">Preparing</span>
            <Package size={16} className="text-blue-500" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-black text-[#171717]">{summary.preparing || 0}</span>
            <span className="text-xs text-blue-600 font-medium">Packing Items</span>
          </div>
        </Card>

        <Card className="p-4 border-l-4 border-l-green-400 bg-white">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-gray-500 uppercase tracking-wider">Ready for Pickup</span>
            <Truck size={16} className="text-green-500" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-black text-[#171717]">{summary.ready_for_pickup || 0}</span>
            <span className="text-xs text-green-600 font-medium">Waiting for Rider</span>
          </div>
        </Card>

        <Card className="p-4 border-l-4 border-l-gray-400 bg-white col-span-2 sm:col-span-1">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-gray-500 uppercase tracking-wider">Delivered</span>
            <CheckCircle2 size={16} className="text-gray-500" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-black text-[#171717]">{summary.delivered || 0}</span>
            <span className="text-xs text-gray-500 font-medium">Completed</span>
          </div>
        </Card>
      </div>

      {/* Filter Tabs & Search Controls */}
      <div className="bg-white rounded-2xl border border-gray-200 p-4 space-y-4 shadow-xs">
        {/* Status Navigation Tabs */}
        <div className="flex items-center gap-1 overflow-x-auto pb-2 border-b border-gray-100 scrollbar-none">
          {STATUS_TABS.map((tab) => {
            const count = tab.id === 'all' ? summary.total : (summary[tab.id] || 0);
            const isActive = selectedTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setSelectedTab(tab.id)}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition flex items-center gap-2 ${
                  isActive
                    ? 'bg-[#171717] text-white shadow-xs'
                    : 'text-gray-600 hover:bg-gray-100'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-extrabold ${
                    isActive ? 'bg-[#FFE500] text-[#171717]' : 'bg-gray-200 text-gray-700'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Search, Store & Sort Toolbar */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              placeholder="Search by customer name, phone, or order ID..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-10 pr-4 py-2 text-xs font-medium border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#FFE500] bg-gray-50 focus:bg-white"
            />
            {searchTerm && (
              <button
                onClick={() => setSearchTerm('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
              >
                <X size={14} />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <div className="relative flex-1 min-w-[140px] sm:min-w-[180px]">
              <select
                value={selectedShopId}
                onChange={(e) => {
                  setSelectedShopId(e.target.value);
                  if (e.target.value) {
                    setSearchParams({ shopId: e.target.value });
                  } else {
                    setSearchParams({});
                  }
                }}
                className="w-full pl-8 pr-4 py-2 text-xs font-bold border border-gray-300 rounded-xl bg-white hover:bg-gray-50 text-gray-800 focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
              >
                <option value="">All Stores in {townName}</option>
                {shopsInTown.map((s) => (
                  <option key={s._id} value={s._id}>
                    {s.name} ({s.category})
                  </option>
                ))}
              </select>
              <Store size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-500 pointer-events-none" />
            </div>

            <button
              onClick={() => setSortOrder(sortOrder === 'newest' ? 'oldest' : 'newest')}
              className="px-3 py-2 text-xs font-bold border border-gray-300 rounded-xl bg-white hover:bg-gray-50 text-gray-700 flex items-center gap-1.5 transition"
            >
              <ArrowUpDown size={14} />
              <span>{sortOrder === 'newest' ? 'Newest First' : 'Oldest First'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Orders List / Table */}
      {loading ? (
        <div className="bg-white rounded-2xl border border-gray-200 p-8 space-y-4">
          <div className="animate-pulse space-y-3">
            {[...Array(5)].map((_, i) => (
              <div key={i} className="h-16 bg-gray-100 rounded-xl" />
            ))}
          </div>
        </div>
      ) : error ? (
        <div className="bg-white rounded-2xl border border-red-200 p-8 text-center space-y-3">
          <AlertCircle size={32} className="mx-auto text-red-500" />
          <p className="text-sm font-bold text-red-800">{error}</p>
          <Button variant="secondary" size="sm" onClick={() => fetchOrders(false)}>
            Try Again
          </Button>
        </div>
      ) : sortedOrders.length === 0 ? (
        <EmptyState
          icon={ShoppingBag}
          title={
            searchTerm
              ? 'No matching orders found'
              : selectedTab === 'all'
              ? 'No orders placed yet'
              : `No orders in '${selectedTab.replace(/_/g, ' ')}' status`
          }
          description={
            searchTerm
              ? `No orders matched your search "${searchTerm}". Try another keyword or clear search.`
              : 'Customer orders placed for your shop will appear here in real time.'
          }
          action={
            searchTerm ? (
              <Button variant="secondary" size="sm" onClick={() => setSearchTerm('')}>
                Clear Search
              </Button>
            ) : null
          }
        />
      ) : (
        <div className="bg-white rounded-2xl border border-gray-200 shadow-xs overflow-hidden">
          {/* Mobile Orders List View */}
          <div className="md:hidden divide-y divide-gray-100">
            {sortedOrders.map((ord) => {
              const ordId = ord._id || ord.id;
              const shortId = `#${ordId.slice(-6).toUpperCase()}`;
              const formattedTime = new Date(ord.createdAt).toLocaleTimeString('en-IN', {
                hour: '2-digit',
                minute: '2-digit'
              });
              const formattedDate = new Date(ord.createdAt).toLocaleDateString('en-IN', {
                month: 'short',
                day: 'numeric'
              });
              const itemCount = (ord.items || []).reduce((acc, i) => acc + (i.quantity || 1), 0);
              const timeAgo = formatRelativeTime(ord.createdAt);

              return (
                <div
                  key={`m-${ordId}`}
                  className="p-4 space-y-3 bg-white hover:bg-gray-50/50 transition cursor-pointer"
                  onClick={() => handleOpenOrder(ord)}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-extrabold text-[#171717] text-sm">{shortId}</span>
                      <span className={`text-xs flex items-center gap-1 font-semibold ${ord.status === 'pending' ? 'text-amber-700 bg-amber-50 px-2 py-0.5 rounded border border-amber-200' : 'text-gray-500'}`}>
                        <Clock size={11} className={ord.status === 'pending' ? 'text-amber-600' : 'text-gray-400'} />
                        {formattedDate}, {formattedTime}
                        {timeAgo && <span className="font-normal opacity-90">({timeAgo})</span>}
                      </span>
                    </div>
                    <Badge variant={STATUS_BADGE_VARIANTS[ord.status] || 'neutral'}>
                      {String(ord.status || '').replace(/_/g, ' ').toUpperCase()}
                    </Badge>
                  </div>

                  <div className="p-2.5 rounded-xl bg-gray-50 border border-gray-100 space-y-1.5 text-xs">
                    <div className="flex items-center gap-1.5 text-gray-800 font-bold">
                      <Store size={12} className="text-gray-500 shrink-0" />
                      {ord.shops && ord.shops.length > 1 ? (
                        <div className="flex flex-col flex-1 min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate">{ord.shops.length} Shops Combined</span>
                            <span className="text-[10px] bg-amber-100 text-amber-800 font-bold px-1.5 py-0.5 rounded-full">Same Town</span>
                          </div>
                          <span className="text-[10px] text-gray-500 font-normal truncate">
                            {ord.shops.map((s) => s.name || s).join(', ')}
                          </span>
                        </div>
                      ) : (
                        <>
                          <span className="truncate">{ord.shop?.name || shopName}</span>
                          <span className="text-[10px] text-gray-400 font-normal">({ord.shop?.category || 'Store'})</span>
                        </>
                      )}
                    </div>
                    <div className="text-gray-700">
                      <span className="font-semibold">{ord.customerName}</span>
                      <span className="text-gray-500 text-[11px] block truncate">{ord.address}</span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <div>
                      <div className="font-black text-[#171717] text-sm">
                        ₹{Math.round(ord.totalAmount || 0)}
                        <span className="text-[11px] font-normal text-gray-500 ml-1">COD</span>
                      </div>
                      <span className="text-[11px] text-gray-600 font-semibold block">
                        {ord.items?.length || 0} {(ord.items?.length || 0) === 1 ? 'product' : 'products'} · {itemCount} qty
                      </span>
                      {Array.isArray(ord.items) && ord.items.length > 0 && (
                        <span className="text-[10px] text-gray-500 block truncate max-w-[190px]">
                          {ord.items
                            .map((it) => {
                              const unitLabel = it.variantLabel || it.unit;
                              return `${it.quantity || 1}× ${it.name}${unitLabel ? ` (${unitLabel})` : ''}`;
                            })
                            .join(', ')}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                      {ord.status === 'pending' && (
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => handleConfirmOrder(ordId)}
                          loading={loadingAction?.orderId === ordId && loadingAction?.type === 'confirm'}
                          disabled={loadingAction?.orderId === ordId}
                        >
                          Confirm
                        </Button>
                      )}
                      {ord.status === 'confirmed' && (
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => handleStartPreparing(ordId)}
                          loading={loadingAction?.orderId === ordId && loadingAction?.type === 'prepare'}
                          disabled={loadingAction?.orderId === ordId}
                        >
                          Prepare
                        </Button>
                      )}
                      {ord.status === 'preparing' && (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => handleOpenOrder(ord)}
                        >
                          Ready...
                        </Button>
                      )}
                      {ord.status === 'ready_for_pickup' && !ord.rider && (
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => handleOpenAssignModal(ord)}
                        >
                          Assign Rider
                        </Button>
                      )}
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleOpenOrder(ord)}
                        className="text-xs"
                      >
                        Details
                      </Button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop Table View */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-gray-50 border-b border-gray-200 text-xs font-bold text-gray-500 uppercase tracking-wider">
                <tr>
                  <th className="px-6 py-4 whitespace-nowrap">Order ID & Date</th>
                  <th className="px-6 py-4 whitespace-nowrap min-w-[140px]">Store Outlet</th>
                  <th className="px-6 py-4">Customer Details</th>
                  <th className="px-6 py-4 whitespace-nowrap">Items</th>
                  <th className="px-6 py-4 whitespace-nowrap">Total Amount</th>
                  <th className="px-6 py-4 whitespace-nowrap min-w-[130px]">Status</th>
                  <th className="px-6 py-4 whitespace-nowrap min-w-[140px]">Next Action</th>
                  <th className="px-6 py-4 text-right whitespace-nowrap">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {sortedOrders.map((ord) => {
                  const ordId = ord._id || ord.id;
                  const shortId = `#${ordId.slice(-6).toUpperCase()}`;
                  const formattedTime = new Date(ord.createdAt).toLocaleTimeString('en-IN', {
                    hour: '2-digit',
                    minute: '2-digit'
                  });
                  const formattedDate = new Date(ord.createdAt).toLocaleDateString('en-IN', {
                    month: 'short',
                    day: 'numeric'
                  });

                  const itemCount = (ord.items || []).reduce((acc, i) => acc + (i.quantity || 1), 0);
                  const timeAgo = formatRelativeTime(ord.createdAt);

                  return (
                    <tr
                      key={ordId}
                      className="hover:bg-gray-50/70 transition duration-150 cursor-pointer"
                      onClick={() => handleOpenOrder(ord)}
                    >
                      {/* Order ID & Time */}
                      <td className="px-6 py-4 whitespace-nowrap">
                        <div className="font-extrabold text-[#171717]">{shortId}</div>
                        <div className={`text-xs flex items-center gap-1 mt-0.5 font-semibold ${ord.status === 'pending' ? 'text-amber-700' : 'text-gray-500'}`}>
                          <Clock size={12} className={ord.status === 'pending' ? 'text-amber-600' : 'text-gray-400'} />
                          {formattedDate}, {formattedTime}
                        </div>
                        {timeAgo && (
                          <div className={`text-[11px] font-medium mt-0.5 ${ord.status === 'pending' ? 'text-amber-700 font-bold' : 'text-gray-400'}`}>
                            Placed {timeAgo}
                          </div>
                        )}
                      </td>

                      {/* Store Outlet */}
                      <td className="px-6 py-4 whitespace-nowrap min-w-[140px]">
                        {ord.shops && ord.shops.length > 1 ? (
                          <div>
                            <div className="flex items-center gap-1.5">
                              <span className="font-bold text-[#171717]">{ord.shops.length} Stores Combined</span>
                              <span className="text-[10px] bg-amber-100 text-amber-800 font-bold px-1.5 py-0.5 rounded-full">Same Town</span>
                            </div>
                            <div className="text-[11px] text-gray-500 font-medium truncate max-w-[200px]" title={ord.shops.map((s) => s.name || s).join(', ')}>
                              {ord.shops.map((s) => s.name || s).join(', ')}
                            </div>
                          </div>
                        ) : (
                          <div>
                            <div className="font-bold text-[#171717]">{ord.shop?.name || shopName}</div>
                            <div className="text-[11px] text-gray-500 font-medium">{ord.shop?.category || 'Retail Store'}</div>
                          </div>
                        )}
                      </td>

                      {/* Customer */}
                      <td className="px-6 py-4">
                        <div className="font-bold text-[#171717]">{ord.customerName}</div>
                        <div className="text-xs text-gray-500 truncate max-w-xs">{ord.address}</div>
                      </td>

                      {/* Item Count & Quantities */}
                      <td className="px-6 py-4">
                        <div className="font-bold text-gray-800 whitespace-nowrap">
                          {ord.items?.length || 0} {(ord.items?.length || 0) === 1 ? 'product' : 'products'} · {itemCount} qty
                        </div>
                        {Array.isArray(ord.items) && ord.items.length > 0 && (
                          <div
                            className="text-[11px] text-gray-500 truncate max-w-[200px]"
                            title={ord.items
                              .map((it) => {
                                const unitLabel = it.variantLabel || it.unit;
                                return `${it.quantity || 1}× ${it.name}${unitLabel ? ` (${unitLabel})` : ''}`;
                              })
                              .join(', ')}
                          >
                            {ord.items
                              .map((it) => {
                                const unitLabel = it.variantLabel || it.unit;
                                return `${it.quantity || 1}× ${it.name}${unitLabel ? ` (${unitLabel})` : ''}`;
                              })
                              .join(', ')}
                          </div>
                        )}
                      </td>

                      {/* Financial Total */}
                      <td className="px-6 py-4 whitespace-nowrap">
                        <div className="font-black text-[#171717]">₹{Math.round(ord.totalAmount || 0)}</div>
                        <div className="text-[11px] text-gray-500 font-medium">COD</div>
                      </td>

                      {/* Status Badge */}
                      <td className="px-6 py-4 whitespace-nowrap min-w-[130px] align-middle">
                        <Badge variant={STATUS_BADGE_VARIANTS[ord.status] || 'neutral'}>
                          {String(ord.status || '').replace(/_/g, ' ').toUpperCase()}
                        </Badge>
                      </td>

                      {/* Next Quick Action */}
                      <td className="px-6 py-4 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                        {ord.status === 'pending' && (
                          <Button
                            variant="primary"
                            size="sm"
                            onClick={() => handleConfirmOrder(ordId)}
                            loading={loadingAction?.orderId === ordId && loadingAction?.type === 'confirm'}
                            disabled={loadingAction?.orderId === ordId}
                          >
                            Confirm
                          </Button>
                        )}
                        {ord.status === 'confirmed' && (
                          <Button
                            variant="primary"
                            size="sm"
                            onClick={() => handleStartPreparing(ordId)}
                            loading={loadingAction?.orderId === ordId && loadingAction?.type === 'prepare'}
                            disabled={loadingAction?.orderId === ordId}
                          >
                            Prepare
                          </Button>
                        )}
                        {ord.status === 'preparing' && (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => handleOpenOrder(ord)}
                          >
                            Ready...
                          </Button>
                        )}
                        {ord.status === 'ready_for_pickup' && !ord.rider && (
                          <Button
                            variant="primary"
                            size="sm"
                            icon={Truck}
                            onClick={() => handleOpenAssignRider(ord)}
                          >
                            Assign Rider
                          </Button>
                        )}
                        {ord.status === 'ready_for_pickup' && ord.rider && (
                          <span className="text-xs text-amber-700 font-semibold flex items-center gap-1">
                            <Truck size={12} /> Awaiting Pickup ({ord.rider.name?.split(' ')[0] || 'Rider'})
                          </span>
                        )}
                        {ord.status === 'out_for_delivery' && (
                          <span className="text-xs text-gray-600 font-semibold">On Route</span>
                        )}
                        {ord.status === 'delivered' && (
                          <span className="text-xs text-green-700 font-semibold">Completed</span>
                        )}
                        {ord.status === 'cancelled' && (
                          <span className="text-xs text-red-600 font-semibold">Cancelled</span>
                        )}
                      </td>

                      {/* Detail View Arrow */}
                      <td className="px-6 py-4 text-right whitespace-nowrap">
                        <button
                          onClick={() => handleOpenOrder(ord)}
                          className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition"
                        >
                          <Eye size={18} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Detailed Order Modal */}
      <OrderDetailsModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        order={selectedOrder}
        onConfirm={handleConfirmOrder}
        onPreparing={handleStartPreparing}
        onReady={handleMarkReady}
        onOpenAssignRider={handleOpenAssignRider}
        actionLoading={Boolean(
          loadingAction && loadingAction.orderId === (selectedOrder?._id || selectedOrder?.id)
        )}
      />

      {/* Assign Rider Modal */}
      <AssignRiderModal
        isOpen={isAssignModalOpen}
        onClose={() => {
          setIsAssignModalOpen(false);
          setOrderToAssign(null);
        }}
        order={orderToAssign}
        onAssigned={handleRiderAssigned}
      />
    </div>
  );
}
