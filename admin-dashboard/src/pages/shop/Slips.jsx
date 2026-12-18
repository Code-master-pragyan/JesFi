import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { getShopSlips, getSlipById, confirmSlipOrder, cancelSlipOrder } from '../../api/slips';
import socketService from '../../api/socket';

import PageHeader from '../../components/common/PageHeader';
import Card from '../../components/common/Card';
import Badge from '../../components/common/Badge';
import Button from '../../components/common/Button';
import EmptyState from '../../components/common/EmptyState';
import QuotationBuilderModal from '../../components/slips/QuotationBuilderModal';

import {
  FileText,
  Search,
  RefreshCw,
  Clock,
  CheckCircle2,
  AlertCircle,
  Eye,
  Radio,
  ArrowUpDown,
  Phone,
  MapPin,
  Calendar,
  X,
  Maximize2,
  Minimize2,
  ZoomIn,
  ZoomOut,
  Truck
} from 'lucide-react';

const STATUS_TABS = [
  { id: 'all', label: 'All Slips' },
  { id: 'submitted', label: 'New / Awaiting Review' },
  { id: 'quoted', label: 'Quotation Sent' },
  { id: 'converted', label: 'Converted to Order' },
  { id: 'rejected', label: 'Declined' }
];

const STATUS_BADGE_VARIANTS = {
  submitted: 'warning',
  reviewing: 'primary',
  quoted: 'primary',
  accepted: 'success',
  converted: 'success',
  rejected: 'danger'
};

export default function ShopSlips() {
  const { user, shop, town, token, isAuthenticated } = useAuth();
  const navigate = useNavigate();
  const shopName = shop?.name || user?.shop?.name || 'Assigned Shop';
  const townName = town?.name || (typeof shop?.town === 'object' ? shop?.town?.name : null) || 'Designated Town';

  const [slips, setSlips] = useState([]);
  const [summary, setSummary] = useState({
    total: 0,
    submitted: 0,
    reviewing: 0,
    quoted: 0,
    accepted: 0,
    rejected: 0,
    converted: 0
  });

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [selectedTab, setSelectedTab] = useState('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [sortOrder, setSortOrder] = useState('newest'); // 'newest' | 'oldest'

  // Modal & Fullscreen Viewer State
  const [selectedSlip, setSelectedSlip] = useState(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [fullscreenSlip, setFullscreenSlip] = useState(null);
  const [fullscreenZoom, setFullscreenZoom] = useState(1);
  const [actionBusyId, setActionBusyId] = useState(null);

  // Real-time State & Toasts
  const [socketConnected, setSocketConnected] = useState(false);
  const [toastMessage, setToastMessage] = useState(null);
  const toastTimerRef = useRef(null);

  const showToast = (message, type = 'success') => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToastMessage({ text: message, type });
    toastTimerRef.current = setTimeout(() => {
      setToastMessage(null);
    }, 4000);
  };

  const fetchSlips = useCallback(async (isSilent = false) => {
    if (!isSilent) setLoading(true);
    setError(null);
    try {
      const res = await getShopSlips({
        status: selectedTab,
        search: searchTerm
      });

      if (res && res.data) {
        setSlips(res.data);
        if (res.summary) {
          setSummary(res.summary);
        }
      }
    } catch (err) {
      setError(err.message || 'Failed to load shopping slips.');
    } finally {
      if (!isSilent) setLoading(false);
    }
  }, [selectedTab, searchTerm]);

  useEffect(() => {
    fetchSlips();
  }, [fetchSlips]);

  // Socket.IO real-time connection, event listeners, and 15s live poll
  useEffect(() => {
    if (!isAuthenticated) return;

    socketService.connect(token, isAuthenticated);
    setSocketConnected(socketService.isConnected());

    const unsubStatus = socketService.subscribeStatus((status) => {
      setSocketConnected(status === 'connected');
      if (status === 'connected') fetchSlips(true);
    });

    const unsubSlipsChanged = socketService.on('slips:changed', (payload) => {
      if (payload?.event === 'submitted') {
        showToast('New shopping slip received from customer!', 'info');
      } else if (payload?.event === 'converted') {
        showToast('Shopping slip confirmed and converted into live order!', 'success');
      } else if (payload?.event === 'cancelled' || payload?.event === 'rejected') {
        showToast('Shopping slip was cancelled.', 'warning');
      }
      fetchSlips(true);
    });

    const onExternalRefresh = () => fetchSlips(true);
    window.addEventListener('jesfi:slips_refresh', onExternalRefresh);
    const pollId = setInterval(() => fetchSlips(true), 15000);

    return () => {
      unsubStatus();
      unsubSlipsChanged();
      window.removeEventListener('jesfi:slips_refresh', onExternalRefresh);
      clearInterval(pollId);
    };
  }, [token, isAuthenticated, fetchSlips]);

  const handleDirectConfirmSlip = async (slip) => {
    const slipId = slip?._id || slip?.id;
    if (!slipId || actionBusyId) return;
    setActionBusyId(`confirm:${slipId}`);
    try {
      const res = await confirmSlipOrder(slipId, {
        itemsTotal: Number(slip.subtotal) || 0,
        operatorNotes: slip.operatorNotes || ''
      });
      showToast('Slip confirmed! Customer notified & order moved to Orders.', 'success');
      if (selectedSlip && (selectedSlip._id || selectedSlip.id) === slipId && res?.data) {
        setSelectedSlip(res.data);
      }
      fetchSlips(true);
    } catch (err) {
      showToast(err.message || 'Failed to confirm shopping slip.', 'danger');
    } finally {
      setActionBusyId(null);
    }
  };

  const handleCancelSlip = async (slip) => {
    const slipId = slip?._id || slip?.id;
    if (!slipId || actionBusyId) return;
    setActionBusyId(`cancel:${slipId}`);
    try {
      const res = await cancelSlipOrder(slipId, 'Cancelled by store manager');
      showToast('Shopping slip cancelled and customer notified.', 'warning');
      if (selectedSlip && (selectedSlip._id || selectedSlip.id) === slipId && res?.data) {
        setSelectedSlip(res.data);
      }
      fetchSlips(true);
    } catch (err) {
      showToast(err.message || 'Failed to cancel shopping slip.', 'danger');
    } finally {
      setActionBusyId(null);
    }
  };

  const handleOpenSlip = async (slip) => {
    setSelectedSlip(slip);
    setIsModalOpen(true);
    try {
      const detailed = await getSlipById(slip._id || slip.id);
      if (detailed) setSelectedSlip(detailed);
    } catch {
      // Keep existing object
    }
  };

  const handleQuotationSubmitted = (updatedSlip) => {
    showToast('Itemized quotation submitted and sent to customer app!', 'success');
    if (selectedSlip && (selectedSlip._id || selectedSlip.id) === (updatedSlip._id || updatedSlip.id)) {
      setSelectedSlip(updatedSlip);
    }
    fetchSlips(true);
  };

  // Sort slips in memory
  const sortedSlips = [...slips].sort((a, b) => {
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
          <button onClick={() => setToastMessage(null)} className="opacity-70 hover:opacity-100 p-1">
            <X size={14} />
          </button>
        </div>
      )}

      {/* Page Header */}
      <PageHeader
        title={`${townName} Shopping Slips`}
        subtitle={`Digitize handwritten grocery slips, quote items, and fulfill custom orders across ${townName}`}
        action={
          <Button
            variant="secondary"
            size="md"
            icon={RefreshCw}
            onClick={() => fetchSlips(false)}
            disabled={loading}
          >
            Refresh Slips
          </Button>
        }
        badge={
          <div className="flex items-center gap-2">
            <Badge variant="primary">{summary.total || 0} Slips</Badge>
            <Badge variant={socketConnected ? 'success' : 'neutral'}>
              <span className="flex items-center gap-1.5">
                <Radio size={12} className={socketConnected ? 'animate-pulse text-green-600' : 'text-gray-400'} />
                {socketConnected ? 'Live Slips Feed' : 'Offline'}
              </span>
            </Badge>
          </div>
        }
      />

      {/* Metric Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <Card className="p-4 border-l-4 border-l-amber-500 bg-white">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-gray-500 uppercase tracking-wider">Awaiting Review</span>
            <Clock size={16} className="text-amber-500" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-black text-[#171717]">{summary.submitted || 0}</span>
            <span className="text-xs text-amber-600 font-semibold">Needs Quotation</span>
          </div>
        </Card>

        <Card className="p-4 border-l-4 border-l-blue-500 bg-white">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-gray-500 uppercase tracking-wider">Quotation Sent</span>
            <FileText size={16} className="text-blue-500" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-black text-[#171717]">{summary.quoted || 0}</span>
            <span className="text-xs text-blue-600 font-medium">Customer Reviewing</span>
          </div>
        </Card>

        <Card className="p-4 border-l-4 border-l-green-500 bg-white">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-gray-500 uppercase tracking-wider">Converted to Order</span>
            <CheckCircle2 size={16} className="text-green-500" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-black text-[#171717]">{summary.converted || 0}</span>
            <span className="text-xs text-green-600 font-medium">Customer Accepted</span>
          </div>
        </Card>

        <Card className="p-4 border-l-4 border-l-gray-400 bg-white">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-gray-500 uppercase tracking-wider">Total Received</span>
            <FileText size={16} className="text-gray-500" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-black text-[#171717]">{summary.total || 0}</span>
            <span className="text-xs text-gray-500 font-medium">All Lifetime Slips</span>
          </div>
        </Card>
      </div>

      {/* Filter and Navigation Toolbar */}
      <div className="bg-white rounded-2xl border border-gray-200 p-4 space-y-4 shadow-xs">
        {/* Status Tabs */}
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

        {/* Search & Sort Controls */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              placeholder="Search by customer name, phone, or slip ID..."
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

          <div className="flex items-center gap-2 self-end sm:self-auto">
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

      {/* Slips List Table */}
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
          <Button variant="secondary" size="sm" onClick={() => fetchSlips(false)}>
            Try Again
          </Button>
        </div>
      ) : sortedSlips.length === 0 ? (
        <EmptyState
          icon={FileText}
          title={
            searchTerm
              ? 'No matching shopping slips'
              : selectedTab === 'all'
              ? 'No customer shopping slips received yet'
              : `No shopping slips in '${selectedTab.replace(/_/g, ' ')}' status`
          }
          description={
            searchTerm
              ? `No slips matched your search "${searchTerm}".`
              : 'Customer handwritten shopping slips uploaded for your store will appear here for quotation and fulfillment.'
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
          {/* Mobile Slips Cards View */}
          <div className="md:hidden divide-y divide-gray-100">
            {sortedSlips.map((slip) => {
              const slipId = slip._id || slip.id;
              const shortId = `#${slipId.slice(-6).toUpperCase()}`;
              const formattedDate = new Date(slip.createdAt).toLocaleDateString('en-IN', {
                month: 'short',
                day: 'numeric'
              });
              const formattedTime = new Date(slip.createdAt).toLocaleTimeString('en-IN', {
                hour: '2-digit',
                minute: '2-digit'
              });

              return (
                <div
                  key={`m-${slipId}`}
                  className="p-4 space-y-3 bg-white hover:bg-gray-50/50 transition cursor-pointer"
                  onClick={() => handleOpenSlip(slip)}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-extrabold text-[#171717] text-sm">{shortId}</span>
                      <span className="text-xs text-gray-500 flex items-center gap-1">
                        <Clock size={11} />
                        {formattedDate}, {formattedTime}
                      </span>
                    </div>
                    <Badge variant={STATUS_BADGE_VARIANTS[slip.status] || 'neutral'}>
                      {String(
                        slip.status === 'submitted'
                          ? 'NEW SLIP'
                          : slip.status === 'converted'
                          ? 'ORDER PLACED'
                          : slip.status?.replace(/_/g, ' ')
                      ).toUpperCase()}
                    </Badge>
                  </div>

                  <div className="flex items-start gap-3 p-2.5 rounded-xl bg-gray-50 border border-gray-100">
                    {slip.imageUrl ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setFullscreenZoom(1);
                          setFullscreenSlip(slip);
                        }}
                        className="relative w-14 h-14 rounded-lg overflow-hidden border border-gray-200 shrink-0 group"
                        title="Click to view full screen"
                      >
                        <img
                          src={slip.imageUrl}
                          alt="Slip thumbnail"
                          className="w-full h-full object-cover"
                        />
                        <span className="absolute bottom-0.5 right-0.5 bg-black/70 text-white rounded p-0.5">
                          <Maximize2 size={10} />
                        </span>
                      </button>
                    ) : (
                      <div className="w-14 h-14 rounded-lg bg-gray-200/60 border border-gray-200 flex items-center justify-center text-[10px] text-gray-500 font-bold shrink-0">
                        No Slip
                      </div>
                    )}
                    <div className="min-w-0 flex-1 text-xs">
                      <span className="font-bold text-[#171717] block truncate">{slip.customerName}</span>
                      {slip.phone && <span className="text-gray-500 block mt-0.5">{slip.phone}</span>}
                      <span className="text-[11px] text-gray-600 block mt-0.5 truncate">
                        Store: {slip.shop?.name || shopName}
                      </span>
                      {slip.deliveryAddress?.address && (
                        <span className="text-[11px] text-gray-500 block mt-0.5 truncate">
                          Address: {slip.deliveryAddress.address}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 flex-wrap pt-0.5">
                    <div>
                      {slip.totalQuotedAmount ? (
                        <div>
                          <span className="font-black text-[#171717] text-sm">₹{slip.totalQuotedAmount.toFixed(2)}</span>
                          <span className="text-[10px] text-gray-500 block">
                            {slip.quotedItems?.length || 0} quoted items
                          </span>
                        </div>
                      ) : (
                        <span className="text-xs text-gray-400 italic">Slip Image Order</span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                      {['submitted', 'reviewing', 'quoted'].includes(slip.status) && (
                        <>
                          <Button
                            variant="primary"
                            size="sm"
                            loading={actionBusyId === `confirm:${slipId}`}
                            disabled={Boolean(actionBusyId)}
                            onClick={() => handleDirectConfirmSlip(slip)}
                            className="text-xs"
                          >
                            Confirm
                          </Button>
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={Boolean(actionBusyId)}
                            onClick={() => handleOpenSlip(slip)}
                            className="text-xs"
                          >
                            Quote
                          </Button>
                          <Button
                            variant="danger"
                            size="sm"
                            loading={actionBusyId === `cancel:${slipId}`}
                            disabled={Boolean(actionBusyId)}
                            onClick={() => handleCancelSlip(slip)}
                            className="text-xs"
                          >
                            Cancel
                          </Button>
                        </>
                      )}
                      {slip.status === 'converted' && (
                        <Button
                          variant="primary"
                          size="sm"
                          icon={Truck}
                          onClick={() => navigate('/shop/orders')}
                          className="text-xs"
                        >
                          Assign Rider
                        </Button>
                      )}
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
                  <th className="px-6 py-4 whitespace-nowrap">Slip ID & Date</th>
                  <th className="px-6 py-4 whitespace-nowrap min-w-[130px]">Store Outlet</th>
                  <th className="px-6 py-4">Customer Details</th>
                  <th className="px-6 py-4 whitespace-nowrap">Handwritten Slip</th>
                  <th className="px-6 py-4 whitespace-nowrap">Quotation Total</th>
                  <th className="px-6 py-4 whitespace-nowrap min-w-[120px]">Status</th>
                  <th className="px-6 py-4 whitespace-nowrap">Action</th>
                  <th className="px-6 py-4 text-right whitespace-nowrap">Review</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {sortedSlips.map((slip) => {
                  const slipId = slip._id || slip.id;
                  const shortId = `#${slipId.slice(-6).toUpperCase()}`;
                  const formattedDate = new Date(slip.createdAt).toLocaleDateString('en-IN', {
                    month: 'short',
                    day: 'numeric'
                  });
                  const formattedTime = new Date(slip.createdAt).toLocaleTimeString('en-IN', {
                    hour: '2-digit',
                    minute: '2-digit'
                  });

                  return (
                    <tr
                      key={slipId}
                      className="hover:bg-gray-50/70 transition duration-150 cursor-pointer"
                      onClick={() => handleOpenSlip(slip)}
                    >
                      {/* Slip ID & Date */}
                      <td className="px-6 py-4 whitespace-nowrap">
                        <div className="font-extrabold text-[#171717]">{shortId}</div>
                        <div className="text-xs text-gray-500 flex items-center gap-1 mt-0.5">
                          <Clock size={12} />
                          {formattedDate}, {formattedTime}
                        </div>
                      </td>

                      {/* Store Outlet */}
                      <td className="px-6 py-4 whitespace-nowrap min-w-[130px]">
                        <div className="font-bold text-[#171717]">{slip.shop?.name || shopName}</div>
                        <div className="text-[10px] text-gray-400 font-medium">{slip.shop?.category || 'Retail Store'}</div>
                      </td>

                      {/* Customer */}
                      <td className="px-6 py-4 max-w-[240px]">
                        <div className="font-bold text-[#171717]">{slip.customerName}</div>
                        {slip.phone && (
                          <div className="text-xs text-gray-500">{slip.phone}</div>
                        )}
                        {slip.deliveryAddress?.address && (
                          <div className="text-[11px] text-gray-500 truncate mt-0.5" title={slip.deliveryAddress.address}>
                            {slip.deliveryAddress.address}
                          </div>
                        )}
                      </td>

                      {/* Handwritten Image Thumbnail (Click to Fullscreen) */}
                      <td className="px-6 py-4 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                        {slip.imageUrl ? (
                          <button
                            type="button"
                            onClick={() => {
                              setFullscreenZoom(1);
                              setFullscreenSlip(slip);
                            }}
                            className="relative w-12 h-12 rounded-lg overflow-hidden border border-gray-200 hover:ring-2 hover:ring-[#FFE500] transition group"
                            title="Click for full screen"
                          >
                            <img
                              src={slip.imageUrl}
                              alt="Slip thumbnail"
                              className="w-full h-full object-cover group-hover:scale-105 transition"
                            />
                            <span className="absolute bottom-0.5 right-0.5 bg-black/70 text-white rounded p-0.5">
                              <Maximize2 size={9} />
                            </span>
                          </button>
                        ) : (
                          <div className="w-12 h-12 rounded-lg bg-gray-100 border border-gray-200 flex items-center justify-center text-xs text-gray-400">
                            No Img
                          </div>
                        )}
                      </td>

                      {/* Quoted Total */}
                      <td className="px-6 py-4 whitespace-nowrap">
                        {slip.totalQuotedAmount ? (
                          <div>
                            <span className="font-black text-[#171717]">₹{slip.totalQuotedAmount.toFixed(2)}</span>
                            <span className="text-[11px] text-gray-500 block">
                              {slip.quotedItems?.length || 0} quoted items
                            </span>
                          </div>
                        ) : (
                          <span className="text-xs text-gray-400 italic">Not Quoted Yet</span>
                        )}
                      </td>

                      {/* Status */}
                      <td className="px-6 py-4 whitespace-nowrap min-w-[120px] align-middle">
                        <Badge variant={STATUS_BADGE_VARIANTS[slip.status] || 'neutral'}>
                          {String(
                            slip.status === 'submitted'
                              ? 'NEW SLIP'
                              : slip.status === 'converted'
                              ? 'ORDER PLACED'
                              : slip.status?.replace(/_/g, ' ')
                          ).toUpperCase()}
                        </Badge>
                      </td>

                      {/* Contextual Action Button */}
                      <td className="px-6 py-4 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center gap-1.5">
                          {['submitted', 'reviewing', 'quoted'].includes(slip.status) && (
                            <>
                              <Button
                                variant="primary"
                                size="sm"
                                loading={actionBusyId === `confirm:${slipId}`}
                                disabled={Boolean(actionBusyId)}
                                onClick={() => handleDirectConfirmSlip(slip)}
                              >
                                Confirm Order
                              </Button>
                              <Button
                                variant="secondary"
                                size="sm"
                                disabled={Boolean(actionBusyId)}
                                onClick={() => handleOpenSlip(slip)}
                              >
                                Quote
                              </Button>
                              <Button
                                variant="danger"
                                size="sm"
                                loading={actionBusyId === `cancel:${slipId}`}
                                disabled={Boolean(actionBusyId)}
                                onClick={() => handleCancelSlip(slip)}
                              >
                                Cancel
                              </Button>
                            </>
                          )}
                          {slip.status === 'converted' && (
                            <Button
                              variant="secondary"
                              size="sm"
                              icon={Truck}
                              onClick={() => navigate('/shop/orders')}
                            >
                              Manage / Assign Rider
                            </Button>
                          )}
                          {slip.status === 'rejected' && (
                            <span className="text-xs text-red-600 font-bold">Cancelled</span>
                          )}
                        </div>
                      </td>

                      {/* View Drawer Arrow */}
                      <td className="px-6 py-4 text-right whitespace-nowrap">
                        <button
                          onClick={() => handleOpenSlip(slip)}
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

      {/* Split-Screen Quotation Builder Modal */}
      <QuotationBuilderModal
        isOpen={isModalOpen}
        onClose={() => {
          setIsModalOpen(false);
          setSelectedSlip(null);
        }}
        slip={selectedSlip}
        onQuotationSubmitted={handleQuotationSubmitted}
        onOpenFullscreen={(s) => {
          setFullscreenZoom(1);
          setFullscreenSlip(s);
        }}
        onDirectConfirm={handleDirectConfirmSlip}
        onCancelSlip={handleCancelSlip}
      />

      {/* Fullscreen Slip Image Viewer Modal (with Minimize button) */}
      {fullscreenSlip && (
        <div className="fixed inset-0 z-[70] bg-black/95 flex flex-col">
          <div className="flex items-center justify-between px-4 py-3 bg-zinc-900 border-b border-zinc-800 text-white gap-3">
            <div className="min-w-0">
              <div className="text-xs font-black text-[#FFE500] uppercase tracking-wider truncate">
                Shopping Slip #{String(fullscreenSlip._id || fullscreenSlip.id || '').slice(-6).toUpperCase()} · {fullscreenSlip.shop?.name || shopName}
              </div>
              <div className="text-[11px] text-zinc-300 truncate">
                {fullscreenSlip.customerName} {fullscreenSlip.deliveryAddress?.address ? `• ${fullscreenSlip.deliveryAddress.address}` : ''}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setFullscreenZoom((z) => Math.max(1, z - 0.25))}
                className="p-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-white"
                title="Zoom Out"
              >
                <ZoomOut size={16} />
              </button>
              <button
                type="button"
                onClick={() => setFullscreenZoom((z) => Math.min(3, z + 0.25))}
                className="p-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-white"
                title="Zoom In"
              >
                <ZoomIn size={16} />
              </button>
              <button
                type="button"
                onClick={() => {
                  setFullscreenSlip(null);
                  setFullscreenZoom(1);
                }}
                className="px-3 py-1.5 rounded-lg bg-[#FFE500] text-[#171717] text-xs font-black flex items-center gap-1.5"
              >
                <Minimize2 size={14} />
                <span>Minimize</span>
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-auto flex items-center justify-center p-4">
            <img
              src={fullscreenSlip.imageUrl}
              alt="Fullscreen shopping slip"
              style={{ transform: `scale(${fullscreenZoom})`, transformOrigin: 'center center' }}
              className="max-w-full max-h-full object-contain transition-transform duration-150 rounded-lg"
            />
          </div>
        </div>
      )}
    </div>
  );
}
