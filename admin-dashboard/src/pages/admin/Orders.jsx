import React, { useState, useEffect, useRef } from 'react';
import socketService from '../../api/socket';
import { useAuth } from '../../context/AuthContext';
import {
  ShoppingBag,
  Search,
  Filter,
  RefreshCw,
  Eye,
  CheckCircle,
  XCircle,
  AlertCircle,
  Store,
  Truck,
  Building2,
  Calendar,
  Clock,
  ArrowRight,
  Phone,
  MapPin
} from 'lucide-react';
import PageHeader from '../../components/common/PageHeader';
import Card from '../../components/common/Card';
import Badge from '../../components/common/Badge';
import Button from '../../components/common/Button';
import Modal from '../../components/common/Modal';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import {
  getAdminOrders,
  getAdminOrderDetails,
  confirmAdminOrder,
  cancelAdminOrder,
  getAdminTowns,
  getAdminShops
} from '../../api/admin';

const ORDER_STATUSES = [
  'pending',
  'confirmed',
  'preparing',
  'ready_for_pickup',
  'out_for_delivery',
  'delivered',
  'cancelled'
];

export default function AdminOrders() {
  const { token, isAuthenticated } = useAuth();
  const [orders, setOrders] = useState([]);
  const [towns, setTowns] = useState([]);
  const [shops, setShops] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Filters
  const [selectedTown, setSelectedTown] = useState('');
  const [selectedShop, setSelectedShop] = useState('');
  const [selectedStatus, setSelectedStatus] = useState('');
  const [selectedDepositStatus, setSelectedDepositStatus] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);

  // Modals
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [orderDetails, setOrderDetails] = useState(null);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [isDetailsOpen, setIsDetailsOpen] = useState(false);
  const [isCancelDialogOpen, setIsCancelDialogOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('Administrative intervention');

  const loadReferenceData = async () => {
    try {
      const [townsRes, shopsRes] = await Promise.all([
        getAdminTowns({ limit: 100 }),
        getAdminShops({ limit: 100 })
      ]);
      setTowns(townsRes.data || []);
      setShops(shopsRes.data || []);
    } catch {
      // Ignore
    }
  };

  const fetchOrders = async (isSilent = false) => {
    if (!isSilent) setLoading(true);
    setError('');
    try {
      const res = await getAdminOrders({
        town: selectedTown,
        shop: selectedShop,
        status: selectedStatus,
        depositStatus: selectedDepositStatus,
        search: searchQuery.trim(),
        page,
        limit: 15
      });
      if (res && res.success) {
        setOrders(res.data || []);
        setTotalPages(res.pages || 1);
        setTotalCount(res.total || 0);
      }
    } catch (err) {
      setError(err.message || 'Failed to retrieve district orders.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadReferenceData();
  }, []);

  const fetchOrdersRef = useRef(null);
  fetchOrdersRef.current = fetchOrders;

  useEffect(() => {
    fetchOrders(false);
  }, [page, selectedTown, selectedShop, selectedStatus, selectedDepositStatus, searchQuery]);

  useEffect(() => {
    if (!isAuthenticated) return;
    socketService.connect(token, isAuthenticated);

    const refreshSilent = () => {
      if (fetchOrdersRef.current) fetchOrdersRef.current(true);
    };

    const unsub = socketService.on('orders:changed', refreshSilent);
    const unsubStatus = socketService.subscribeStatus((st) => {
      if (st === 'connected') refreshSilent();
    });
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        socketService.connect(token, isAuthenticated);
        refreshSilent();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    const pollId = setInterval(refreshSilent, 20000);

    return () => {
      unsub();
      unsubStatus();
      document.removeEventListener('visibilitychange', onVisibility);
      clearInterval(pollId);
    };
  }, [token, isAuthenticated]);

  // Open Details Modal
  const handleOpenDetails = async (order) => {
    setSelectedOrder(order);
    setIsDetailsOpen(true);
    setDetailsLoading(true);
    try {
      const res = await getAdminOrderDetails(order._id);
      if (res && res.success) {
        setOrderDetails(res.data);
      }
    } catch {
      setOrderDetails(order);
    } finally {
      setDetailsLoading(false);
    }
  };

  // Confirm Order Action
  const handleConfirmOrder = async (orderId) => {
    try {
      await confirmAdminOrder(orderId);
      fetchOrders();
    } catch (err) {
      alert(err.message || 'Failed to confirm order.');
    }
  };

  // Cancel Order Action
  const handleCancelOrderSubmit = async () => {
    if (!selectedOrder) return;
    try {
      await cancelAdminOrder(selectedOrder._id, cancelReason);
      setIsCancelDialogOpen(false);
      fetchOrders();
    } catch (err) {
      alert(err.message || 'Failed to cancel order.');
    }
  };

  const getStatusBadgeVariant = (status) => {
    switch (status) {
      case 'delivered': return 'success';
      case 'out_for_delivery': return 'info';
      case 'ready_for_pickup': return 'primary';
      case 'preparing': case 'confirmed': return 'neutral';
      case 'pending': return 'warning';
      case 'cancelled': return 'danger';
      default: return 'neutral';
    }
  };

  const getDepositBadgeVariant = (depositStatus) => {
    switch (depositStatus) {
      case 'settled': return 'success';
      case 'deposited_at_shop': return 'info';
      case 'held_by_rider': return 'warning';
      default: return 'neutral';
    }
  };

  const getDepositLabel = (depositStatus) => {
    switch (depositStatus) {
      case 'settled': return 'SETTLED';
      case 'deposited_at_shop': return 'DEPOSITED AT SHOP';
      case 'held_by_rider': return 'HELD BY RIDER';
      case 'not_collected': case 'pending': return 'NOT COLLECTED';
      default: return String(depositStatus || 'NOT COLLECTED').replace(/_/g, ' ').toUpperCase();
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="District-Wide Order Management"
        subtitle="Live inspection, lifecycle tracking, and dispatch control across all towns and shops"
        badge={<Badge variant="warning">{totalCount} District Orders</Badge>}
        action={
          <Button
            variant="outline"
            size="sm"
            icon={RefreshCw}
            onClick={fetchOrders}
            loading={loading}
          >
            Refresh
          </Button>
        }
      />

      {error && (
        <div className="bg-rose-50 border border-rose-200 rounded-xl p-4 flex items-center gap-3 text-rose-700 text-sm">
          <AlertCircle size={18} className="shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Filters Bar */}
      <Card className="bg-white p-4 space-y-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            fetchOrders();
          }}
          className="relative"
        >
          <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            placeholder="Search by Order ID (e.g. #A1B2C3), customer name, or phone..."
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setPage(1);
            }}
            className="w-full pl-10 pr-20 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-[#171717] focus:outline-hidden focus:ring-2 focus:ring-[#FFE600] transition"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setPage(1);
              }}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-bold text-slate-500 hover:text-slate-800"
            >
              Clear
            </button>
          )}
        </form>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          {/* Town Filter */}
          <div>
            <label className="block text-[11px] font-bold text-slate-500 mb-1">Town</label>
            <select
              value={selectedTown}
              onChange={(e) => {
                setSelectedTown(e.target.value);
                setPage(1);
              }}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-semibold text-slate-700 focus:outline-hidden focus:ring-2 focus:ring-[#FFE600] transition"
            >
              <option value="">All Towns</option>
              {towns.map((t) => (
                <option key={t._id} value={t._id}>{t.name}</option>
              ))}
            </select>
          </div>

          {/* Shop Filter */}
          <div>
            <label className="block text-[11px] font-bold text-slate-500 mb-1">Merchant Shop</label>
            <select
              value={selectedShop}
              onChange={(e) => {
                setSelectedShop(e.target.value);
                setPage(1);
              }}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-semibold text-slate-700 focus:outline-hidden focus:ring-2 focus:ring-[#FFE600] transition"
            >
              <option value="">All Shops</option>
              {shops.map((s) => (
                <option key={s._id} value={s._id}>{s.name}</option>
              ))}
            </select>
          </div>

          {/* Lifecycle Status Filter */}
          <div>
            <label className="block text-[11px] font-bold text-slate-500 mb-1">Order Status</label>
            <select
              value={selectedStatus}
              onChange={(e) => {
                setSelectedStatus(e.target.value);
                setPage(1);
              }}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-semibold text-slate-700 focus:outline-hidden focus:ring-2 focus:ring-[#FFE600] transition"
            >
              <option value="">All Statuses</option>
              {ORDER_STATUSES.map((s) => (
                <option key={s} value={s}>{s.replace(/_/g, ' ').toUpperCase()}</option>
              ))}
            </select>
          </div>

          {/* COD Deposit Status Filter */}
          <div>
            <label className="block text-[11px] font-bold text-slate-500 mb-1">COD Deposit Status</label>
            <select
              value={selectedDepositStatus}
              onChange={(e) => {
                setSelectedDepositStatus(e.target.value);
                setPage(1);
              }}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-semibold text-slate-700 focus:outline-hidden focus:ring-2 focus:ring-[#FFE600] transition"
            >
              <option value="">All Deposit States</option>
              <option value="pending">Pending Collection</option>
              <option value="held_by_rider">Held by Rider</option>
              <option value="deposited_at_shop">Deposited at Shop</option>
              <option value="settled">Settled</option>
            </select>
          </div>
        </div>
      </Card>

      {/* Orders Container: Dual-Mode (Desktop Table + Mobile Cards) */}
      <Card className="overflow-hidden p-0 bg-white">
        {/* Desktop Table View (>= 768px) */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-extrabold uppercase text-slate-500 tracking-wider">
                <th className="py-3.5 px-6">Order ID</th>
                <th className="py-3.5 px-6">Customer</th>
                <th className="py-3.5 px-6">Shop & Town</th>
                <th className="py-3.5 px-6">Total Amount</th>
                <th className="py-3.5 px-6 whitespace-nowrap min-w-[150px]">Lifecycle Status</th>
                <th className="py-3.5 px-6 whitespace-nowrap min-w-[150px]">COD Deposit</th>
                <th className="py-3.5 px-6">Assigned Rider</th>
                <th className="py-3.5 px-6 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {orders.length === 0 ? (
                <tr>
                  <td colSpan="8" className="py-12 text-center text-slate-400 font-semibold">
                    {loading ? 'Loading district orders...' : 'No orders found matching filters.'}
                  </td>
                </tr>
              ) : (
                orders.map((o) => (
                  <tr key={o._id} className="hover:bg-slate-50/75 transition-colors">
                    <td className="py-4 px-6 font-extrabold text-slate-900">
                      <div className="font-mono text-xs">#{String(o._id).slice(-6).toUpperCase()}</div>
                      <div className="text-[10px] text-slate-400 font-normal">
                        {new Date(o.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} &bull;{' '}
                        {new Date(o.createdAt).toLocaleDateString()}
                      </div>
                    </td>
                    <td className="py-4 px-6">
                      <div className="font-bold text-slate-900">{o.customer?.name || o.customerName || 'Customer'}</div>
                      <div className="text-[11px] text-slate-400 font-mono">{o.customer?.phone || o.phone}</div>
                    </td>
                    <td className="py-4 px-6">
                      {o.shops && o.shops.length > 1 ? (
                        <div>
                          <div className="flex items-center gap-1.5">
                            <span className="font-semibold text-slate-800">{o.shops.length} Shops Combined</span>
                            <span className="text-[9px] bg-amber-100 text-amber-800 font-bold px-1.5 py-0.5 rounded-full">Same Town</span>
                          </div>
                          <div className="text-[10px] text-slate-500 truncate max-w-[160px]" title={o.shops.map((s) => s.name || s).join(', ')}>
                            {o.shops.map((s) => s.name || s).join(', ')}
                          </div>
                          <div className="text-[10px] text-slate-400">{o.town?.name || 'Town'}</div>
                        </div>
                      ) : (
                        <div>
                          <div className="font-semibold text-slate-800">{o.shop?.name || 'Shop'}</div>
                          <div className="text-[10px] text-slate-400">{o.town?.name || 'Town'}</div>
                        </div>
                      )}
                    </td>
                    <td className="py-4 px-6">
                      <div className="font-mono font-black text-sm text-slate-900">₹{Math.round(o.totalAmount || 0)}</div>
                      <div className="text-[10px] text-slate-400">Fee ₹{Math.round(o.deliveryFee || 0)}</div>
                    </td>
                    <td className="py-4 px-6 whitespace-nowrap min-w-[150px] align-middle">
                      <Badge variant={getStatusBadgeVariant(o.status)}>
                        {String(o.status || '').replace(/_/g, ' ').toUpperCase()}
                      </Badge>
                    </td>
                    <td className="py-4 px-6 whitespace-nowrap min-w-[150px] align-middle">
                      <Badge variant={getDepositBadgeVariant(o.payment?.depositStatus)}>
                        {getDepositLabel(o.payment?.depositStatus)}
                      </Badge>
                    </td>
                    <td className="py-4 px-6 text-slate-700 font-medium">
                      {o.rider?.name || <span className="text-slate-400 italic">Unassigned</span>}
                    </td>
                    <td className="py-4 px-6 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          onClick={() => handleOpenDetails(o)}
                          title="View Full Specifications"
                          className="p-2 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded-xl transition"
                        >
                          <Eye size={16} />
                        </button>
                        {o.status === 'pending' && (
                          <button
                            onClick={() => handleConfirmOrder(o._id)}
                            title="Confirm Order"
                            className="p-2 text-emerald-600 hover:bg-emerald-50 rounded-xl transition"
                          >
                            <CheckCircle size={16} />
                          </button>
                        )}
                        {['pending', 'confirmed'].includes(o.status) && (
                          <button
                            onClick={() => {
                              setSelectedOrder(o);
                              setIsCancelDialogOpen(true);
                            }}
                            title="Cancel Order"
                            className="p-2 text-rose-500 hover:bg-rose-50 rounded-xl transition"
                          >
                            <XCircle size={16} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Mobile Stacked Card View (< 768px) */}
        <div className="block md:hidden divide-y divide-slate-100">
          {orders.length === 0 ? (
            <div className="py-12 text-center text-slate-400 text-xs font-semibold">
              {loading ? 'Loading district orders...' : 'No orders found matching filters.'}
            </div>
          ) : (
            orders.map((o) => (
              <div key={o._id} className="p-4 space-y-3 bg-white">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="font-mono font-black text-sm text-slate-900">
                      #{String(o._id).slice(-6).toUpperCase()}
                    </span>
                    <p className="text-[10px] text-slate-400 mt-0.5">
                      {new Date(o.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} &bull;{' '}
                      {new Date(o.createdAt).toLocaleDateString()}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap justify-end">
                    <Badge variant={getStatusBadgeVariant(o.status)}>
                      {String(o.status || '').replace(/_/g, ' ').toUpperCase()}
                    </Badge>
                    <Badge variant={getDepositBadgeVariant(o.payment?.depositStatus)}>
                      {getDepositLabel(o.payment?.depositStatus)}
                    </Badge>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs py-1">
                  <div>
                    <span className="text-[10px] text-slate-400 uppercase font-bold block">Customer</span>
                    <span className="font-bold text-slate-900 block truncate">{o.customer?.name || o.customerName || 'Customer'}</span>
                    <span className="text-slate-500 text-[11px] font-mono">{o.customer?.phone || o.phone}</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 uppercase font-bold block">Shop / Town</span>
                    {o.shops && o.shops.length > 1 ? (
                      <div>
                        <span className="font-semibold text-slate-800 block truncate">
                          {o.shops.length} Shops Combined
                        </span>
                        <span className="text-slate-400 text-[11px]">{o.town?.name || 'Town'}</span>
                      </div>
                    ) : (
                      <div>
                        <span className="font-semibold text-slate-800 block truncate">{o.shop?.name || 'Shop'}</span>
                        <span className="text-slate-400 text-[11px]">{o.town?.name || 'Town'}</span>
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                  <div>
                    <span className="text-[10px] text-slate-400 uppercase font-bold block">Amount</span>
                    <span className="font-mono font-black text-base text-slate-900">₹{Math.round(o.totalAmount || 0)}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => handleOpenDetails(o)}
                      className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-bold transition min-h-[40px] flex items-center gap-1.5"
                    >
                      <Eye size={14} />
                      <span>Details</span>
                    </button>
                    {o.status === 'pending' && (
                      <button
                        onClick={() => handleConfirmOrder(o._id)}
                        className="px-3 py-2 bg-[#FFE600] hover:bg-yellow-400 text-slate-950 rounded-xl text-xs font-black transition min-h-[40px]"
                      >
                        Confirm
                      </button>
                    )}
                    {['pending', 'confirmed'].includes(o.status) && (
                      <button
                        onClick={() => {
                          setSelectedOrder(o);
                          setIsCancelDialogOpen(true);
                        }}
                        className="px-2.5 py-2 text-rose-600 hover:bg-rose-50 rounded-xl text-xs font-bold transition min-h-[40px]"
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="p-4 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500 font-medium">
            <span>Page {page} of {totalPages} ({totalCount} total orders)</span>
            <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
              <Button
                variant="outline"
                size="sm"
                disabled={page <= 1}
                onClick={() => setPage(p => p - 1)}
              >
                Previous
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={page >= totalPages}
                onClick={() => setPage(p => p + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        )}
      </Card>

      {/* Modal: Full Order Details */}
      <Modal
        isOpen={isDetailsOpen}
        onClose={() => setIsDetailsOpen(false)}
        title={`Order Specifications: #${String(selectedOrder?._id || '').slice(-6).toUpperCase()}`}
        subtitle={`${selectedOrder?.shop?.name} &bull; ${selectedOrder?.town?.name}`}
        maxWidth="max-w-3xl"
      >
        {detailsLoading ? (
          <div className="py-12 text-center text-xs text-slate-400 font-semibold">Loading order details...</div>
        ) : (
          <div className="space-y-4 text-xs">
            {/* Customer & Delivery Context */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-100">
                <span className="text-[11px] font-bold text-slate-500 block">Customer Information</span>
                <p className="font-bold text-slate-900 mt-1">{orderDetails?.customer?.name || orderDetails?.customerName}</p>
                <p className="text-slate-500 font-mono">{orderDetails?.customer?.phone || orderDetails?.phone}</p>
                <p className="text-slate-400 mt-1">{orderDetails?.address}</p>
              </div>
              <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-100">
                <span className="text-[11px] font-bold text-slate-500 block">Fulfillment Details</span>
                {orderDetails?.shops && orderDetails?.shops.length > 1 ? (
                  <div className="mt-1">
                    <p className="font-bold text-slate-900">{orderDetails.shops.length} Shops Combined</p>
                    <p className="text-[11px] text-slate-500">{orderDetails.shops.map((s) => s.name || s).join(', ')}</p>
                  </div>
                ) : (
                  <p className="font-bold text-slate-900 mt-1">{orderDetails?.shop?.name}</p>
                )}
                <p className="text-slate-500 mt-1">Assigned Rider: <span className="font-semibold text-slate-800">{orderDetails?.rider?.name || 'Unassigned'}</span></p>
                <p className="text-slate-400 mt-1">Payment Method: Cash on Delivery (COD)</p>
                {orderDetails?.createdAt && (
                  <div className="mt-2 pt-2 border-t border-slate-200 flex items-center gap-1.5 font-semibold text-slate-700">
                    <Clock size={12} className="text-amber-600 shrink-0" />
                    <span>Order Placed: {new Date(orderDetails.createdAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</span>
                  </div>
                )}
              </div>
            </div>

            {/* Itemized Products */}
            <div className="border border-slate-200 rounded-xl overflow-hidden">
              <div className="bg-slate-50 px-4 py-2 border-b border-slate-200 font-bold text-slate-700">
                Ordered Items ({(orderDetails?.items || []).length})
              </div>
              <div className="divide-y divide-slate-100 max-h-48 overflow-y-auto">
                {(orderDetails?.items || []).map((it, idx) => (
                  <div key={idx} className="px-4 py-2.5 flex items-center justify-between">
                    <div>
                      <span className="font-bold text-slate-900">{it.name}</span>
                      {it.shopName && (
                        <span className="ml-2 text-[10px] bg-slate-200 text-slate-700 px-1.5 py-0.5 rounded font-medium">
                          🏬 {it.shopName}
                        </span>
                      )}
                      <span className="text-slate-400 ml-2">x {it.quantity}</span>
                    </div>
                    <span className="font-mono font-bold text-slate-800">₹{it.price * it.quantity}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Financial Breakdown */}
            <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-100 space-y-2">
              <div className="flex justify-between text-slate-500">
                <span>Items Subtotal:</span>
                <span className="font-mono font-medium text-slate-700">₹{orderDetails?.subtotal}</span>
              </div>
              <div className="flex justify-between text-slate-500">
                <span>Delivery Logistics Fee:</span>
                <span className="font-mono font-medium text-slate-700">₹{Math.round(orderDetails?.deliveryFee || 0)}</span>
              </div>
              <div className="flex justify-between text-slate-900 font-black border-t border-slate-200 pt-2 text-sm">
                <span>Grand Total:</span>
                <span className="font-mono text-base text-slate-900">₹{Math.round(orderDetails?.totalAmount || 0)}</span>
              </div>
            </div>

            {/* Action Bar */}
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              {orderDetails?.status === 'pending' && (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    handleConfirmOrder(orderDetails._id);
                    setIsDetailsOpen(false);
                  }}
                >
                  Confirm Order
                </Button>
              )}
              {['pending', 'confirmed'].includes(orderDetails?.status) && (
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => {
                    setIsDetailsOpen(false);
                    setIsCancelDialogOpen(true);
                  }}
                >
                  Cancel Order
                </Button>
              )}
              <Button variant="outline" size="sm" onClick={() => setIsDetailsOpen(false)}>
                Close
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Modal: Administrative Cancellation Dialog */}
      <ConfirmDialog
        isOpen={isCancelDialogOpen}
        onClose={() => setIsCancelDialogOpen(false)}
        onConfirm={handleCancelOrderSubmit}
        title="Confirm Order Cancellation"
        message={`Are you sure you want to cancel order #${String(selectedOrder?._id || '').slice(-6).toUpperCase()}? This will release reserved inventory back to the merchant.`}
        confirmText="Cancel Order"
        variant="danger"
      >
        <div className="mt-3 text-xs">
          <label className="block text-[11px] font-bold text-slate-500 mb-1">Administrative Cancellation Reason</label>
          <input
            type="text"
            value={cancelReason}
            onChange={(e) => setCancelReason(e.target.value)}
            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-medium text-slate-800"
            placeholder="e.g. Out of delivery zone, customer request"
          />
        </div>
      </ConfirmDialog>
    </div>
  );
}