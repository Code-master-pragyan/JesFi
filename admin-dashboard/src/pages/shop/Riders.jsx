import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useAuth } from '../../context/AuthContext';
import { getTownRiders } from '../../api/riders';
import socketService from '../../api/socket';

import PageHeader from '../../components/common/PageHeader';
import Card from '../../components/common/Card';
import Badge from '../../components/common/Badge';
import Button from '../../components/common/Button';
import EmptyState from '../../components/common/EmptyState';
import RiderDateFilterBar from '../../components/riders/RiderDateFilterBar';
import RiderTripsModal from '../../components/riders/RiderTripsModal';
import { getTodayIstDateStr, formatDateDisplayLabel, formatKm } from '../../utils/dateUtils';

import {
  Truck,
  Search,
  RefreshCw,
  Phone,
  Mail,
  CheckCircle2,
  Clock,
  AlertCircle,
  Package,
  Radio,
  ArrowUpDown,
  Navigation,
  X,
  Building2,
  Users,
  Route
} from 'lucide-react';

function isRiderOnDelivery(rider) {
  return (
    rider?.deliveryStatus === 'on_delivery' ||
    rider?.availabilityStatus === 'busy' ||
    (rider?.assignedOrdersCount || 0) > 0 ||
    (rider?.activeDeliveriesCount || 0) > 0
  );
}

function getEntityId(val) {
  if (!val) return '';
  if (typeof val === 'object') return String(val._id || val.id || '');
  return String(val);
}

export default function ShopRiders() {
  const { user, shop, town, token } = useAuth();
  const townName = town?.name || (typeof shop?.town === 'object' ? shop?.town?.name : null) || 'Designated Town';
  const targetTownId = getEntityId(town) || getEntityId(shop?.town) || getEntityId(user?.town);

  const [riders, setRiders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedDate, setSelectedDate] = useState(getTodayIstDateStr());
  const [tripsModalRider, setTripsModalRider] = useState(null);
  const [riderCategory, setRiderCategory] = useState('town'); // 'town' | 'all'
  const [hasInitializedCategory, setHasInitializedCategory] = useState(false);
  const [statusFilter, setStatusFilter] = useState('all'); // 'all' | 'available' | 'busy'
  const [sortOrder, setSortOrder] = useState('name'); // 'name' | 'workload'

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

  const fetchRiders = useCallback(async (isSilent = false) => {
    if (!isSilent) setLoading(true);
    setError(null);
    try {
      const data = await getTownRiders(undefined, selectedDate);
      const list = Array.isArray(data) ? data : [];
      setRiders(list);
      if (!isSilent && !hasInitializedCategory) {
        const hasTownMatch = targetTownId
          ? list.some((r) => getEntityId(r.town) === targetTownId)
          : false;
        setRiderCategory(hasTownMatch ? 'town' : 'all');
        setHasInitializedCategory(true);
      }
    } catch (err) {
      setError(err.message || 'Failed to load town delivery partners.');
    } finally {
      if (!isSilent) setLoading(false);
    }
  }, [targetTownId, hasInitializedCategory, selectedDate]);

  useEffect(() => {
    fetchRiders();
  }, [fetchRiders]);

  // Socket.IO event listeners
  useEffect(() => {
    if (!token) return;

    socketService.connect(token);
    setSocketConnected(socketService.isConnected());

    const unsubStatus = socketService.subscribeStatus((status) => {
      setSocketConnected(status === 'connected');
    });

    // Refresh riders upon assignment, pickup, or delivery
    const unsubAssigned = socketService.on('order:rider_assigned', () => {
      fetchRiders(true);
    });

    const unsubPickedUp = socketService.on('order:out_for_delivery', () => {
      fetchRiders(true);
    });

    const unsubDelivered = socketService.on('order:delivered', () => {
      fetchRiders(true);
    });

    const unsubCancelled = socketService.on('order:cancelled', () => {
      fetchRiders(true);
    });

    return () => {
      unsubStatus();
      unsubAssigned();
      unsubPickedUp();
      unsubDelivered();
      unsubCancelled();
    };
  }, [token, fetchRiders]);

  // Split riders into Town Riders vs All Riders
  const townRiders = targetTownId
    ? riders.filter((r) => getEntityId(r.town) === targetTownId)
    : [];
  const categoryRiders = riderCategory === 'town' ? townRiders : riders;

  // Calculate real backend-derived KPI metrics for active category
  const totalRiders = categoryRiders.length;
  const availableRiders = categoryRiders.filter((r) => !isRiderOnDelivery(r)).length;
  const busyRiders = categoryRiders.filter((r) => isRiderOnDelivery(r)).length;
  const activeDeliveries = categoryRiders.reduce((acc, r) => acc + (r.assignedOrdersCount || r.activeDeliveriesCount || 0), 0);
  const totalDailyKm = categoryRiders.reduce((acc, r) => acc + (Number(r.dailyDistanceKm) || 0), 0);
  const totalDailyDeliveries = categoryRiders.reduce((acc, r) => acc + (Number(r.dailyDeliveredCount) || 0), 0);
  const dateLabel = formatDateDisplayLabel(selectedDate);

  // Filter riders
  const filteredRiders = categoryRiders.filter((r) => {
    const onDelivery = isRiderOnDelivery(r);
    // Status filter
    if (statusFilter === 'available' && onDelivery) return false;
    if (statusFilter === 'busy' && !onDelivery) return false;

    // Search query
    if (searchTerm.trim()) {
      const term = searchTerm.toLowerCase();
      const matchName = r.name?.toLowerCase().includes(term);
      const matchPhone = r.phone?.includes(term);
      const matchEmail = r.email?.toLowerCase().includes(term);
      const matchTown = r.town?.name?.toLowerCase().includes(term);
      return matchName || matchPhone || matchEmail || matchTown;
    }
    return true;
  });

  // Sort riders (default: Inactive/free riders first, then alphabetically or by workload)
  const sortedRiders = [...filteredRiders].sort((a, b) => {
    if (sortOrder === 'workload') {
      return (b.assignedOrdersCount || 0) - (a.assignedOrdersCount || 0);
    }
    const aBusy = isRiderOnDelivery(a) ? 1 : 0;
    const bBusy = isRiderOnDelivery(b) ? 1 : 0;
    if (aBusy !== bBusy) return aBusy - bBusy;
    return (a.name || '').localeCompare(b.name || '');
  });

  return (
    <div className="space-y-6">
      {/* Toast Alert Banner */}
      {toastMessage && (
        <div className="fixed top-4 right-4 z-50 px-4 py-3 rounded-xl shadow-lg border text-sm font-bold flex items-center gap-3 bg-green-50 border-green-200 text-green-900 animate-in fade-in slide-in-from-top duration-200">
          <span>{toastMessage.text}</span>
          <button onClick={() => setToastMessage(null)} className="opacity-70 hover:opacity-100 p-1">
            <X size={14} />
          </button>
        </div>
      )}

      {/* Page Header */}
      <PageHeader
        title="District Delivery Fleet"
        subtitle={`All active delivery partners available for ${townName} and cross-town dispatch`}
        action={
          <Button
            variant="secondary"
            size="md"
            icon={RefreshCw}
            onClick={() => fetchRiders(false)}
            disabled={loading}
          >
            Refresh Fleet
          </Button>
        }
        badge={
          <div className="flex items-center gap-2">
            <Badge variant="primary">{totalRiders} Active Riders</Badge>
            <Badge variant={socketConnected ? 'success' : 'neutral'}>
              <span className="flex items-center gap-1.5">
                <Radio size={12} className={socketConnected ? 'animate-pulse text-green-600' : 'text-gray-400'} />
                {socketConnected ? 'Fleet Live' : 'Offline'}
              </span>
            </Badge>
          </div>
        }
      />

      {/* Metric Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
        <Card className="p-4 border-l-4 border-l-blue-500 bg-white">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-gray-500 uppercase tracking-wider">Total Fleet</span>
            <Truck size={16} className="text-blue-500" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-black text-[#171717]">{totalRiders}</span>
            <span className="text-xs text-gray-500 font-medium">
              {riderCategory === 'town' ? townName : 'All Towns'}
            </span>
          </div>
        </Card>

        <Card className="p-4 border-l-4 border-l-slate-400 bg-white">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-gray-500 uppercase tracking-wider">Inactive (Free)</span>
            <CheckCircle2 size={16} className="text-emerald-500" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-black text-[#171717]">{availableRiders}</span>
            <span className="text-xs text-emerald-700 font-semibold">Not in Delivery</span>
          </div>
        </Card>

        <Card className="p-4 border-l-4 border-l-amber-500 bg-white">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-gray-500 uppercase tracking-wider">On Delivery</span>
            <Clock size={16} className="text-amber-500" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-black text-[#171717]">{busyRiders}</span>
            <span className="text-xs text-amber-600 font-semibold">En Route</span>
          </div>
        </Card>

        <Card className="p-4 border-l-4 border-l-purple-500 bg-white">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-gray-500 uppercase tracking-wider">Active Deliveries</span>
            <Package size={16} className="text-purple-500" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-black text-[#171717]">{activeDeliveries}</span>
            <span className="text-xs text-gray-500 font-medium">Orders Dispatched</span>
          </div>
        </Card>

        <Card className="p-4 border-l-4 border-l-emerald-500 bg-white col-span-2 sm:col-span-1">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-gray-500 uppercase tracking-wider">KM ({dateLabel})</span>
            <Route size={16} className="text-emerald-600" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-black text-[#171717]">{formatKm(totalDailyKm)}</span>
            <span className="text-xs text-emerald-700 font-semibold">{totalDailyDeliveries} delivered</span>
          </div>
        </Card>
      </div>

      {/* Date Filter Bar for Per-Day Delivery KM */}
      <RiderDateFilterBar selectedDate={selectedDate} onChangeDate={setSelectedDate} />

      {/* Filter and Search Bar */}
      <div className="bg-white rounded-2xl border border-gray-200 p-4 space-y-4 shadow-xs">
        {/* Category Switcher: Town Riders vs All Riders */}
        <div className="flex flex-wrap items-center gap-2 pb-3 border-b border-gray-100">
          <span className="text-xs font-bold text-gray-500 uppercase tracking-wider mr-1">Category:</span>
          <button
            type="button"
            onClick={() => setRiderCategory('town')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition flex items-center gap-2 border ${
              riderCategory === 'town'
                ? 'bg-[#FFE500]/20 border-[#FFE500] text-[#171717]'
                : 'bg-gray-50 border-gray-200 text-gray-600 hover:bg-gray-100'
            }`}
          >
            <Building2 size={14} />
            <span>Town Riders ({townRiders.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setRiderCategory('all')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition flex items-center gap-2 border ${
              riderCategory === 'all'
                ? 'bg-[#FFE500]/20 border-[#FFE500] text-[#171717]'
                : 'bg-gray-50 border-gray-200 text-gray-600 hover:bg-gray-100'
            }`}
          >
            <Users size={14} />
            <span>All Riders ({riders.length})</span>
          </button>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          {/* Search Box */}
          <div className="relative flex-1 max-w-md">
            <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              placeholder="Search rider by name, phone, email, or town..."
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

          {/* Status Tabs & Sort */}
          <div className="flex flex-wrap items-center justify-between sm:justify-start gap-2 w-full sm:w-auto">
            <div className="flex items-center bg-gray-100 p-1 rounded-xl text-xs font-bold overflow-x-auto">
              <button
                onClick={() => setStatusFilter('all')}
                className={`px-3 py-1.5 rounded-lg transition ${
                  statusFilter === 'all' ? 'bg-white text-[#171717] shadow-xs' : 'text-gray-600 hover:text-gray-900'
                }`}
              >
                All ({totalRiders})
              </button>
              <button
                onClick={() => setStatusFilter('available')}
                className={`px-3 py-1.5 rounded-lg transition ${
                  statusFilter === 'available' ? 'bg-white text-[#171717] shadow-xs' : 'text-gray-600 hover:text-gray-900'
                }`}
              >
                Inactive ({availableRiders})
              </button>
              <button
                onClick={() => setStatusFilter('busy')}
                className={`px-3 py-1.5 rounded-lg transition ${
                  statusFilter === 'busy' ? 'bg-white text-[#171717] shadow-xs' : 'text-gray-600 hover:text-gray-900'
                }`}
              >
                On Delivery ({busyRiders})
              </button>
            </div>

            <button
              onClick={() => setSortOrder(sortOrder === 'name' ? 'workload' : 'name')}
              className="px-3 py-2 text-xs font-bold border border-gray-300 rounded-xl bg-white hover:bg-gray-50 text-gray-700 flex items-center gap-1.5 transition"
            >
              <ArrowUpDown size={14} />
              <span>{sortOrder === 'name' ? 'By Name' : 'By Workload'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Rider Fleet Cards Grid */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[...Array(6)].map((_, i) => (
            <div key={i} className="h-44 bg-gray-100 rounded-2xl animate-pulse" />
          ))}
        </div>
      ) : error ? (
        <div className="bg-white rounded-2xl border border-red-200 p-8 text-center space-y-3">
          <AlertCircle size={32} className="mx-auto text-red-500" />
          <p className="text-sm font-bold text-red-800">{error}</p>
          <Button variant="secondary" size="sm" onClick={() => fetchRiders(false)}>
            Try Again
          </Button>
        </div>
      ) : sortedRiders.length === 0 ? (
        <EmptyState
          icon={Truck}
          title={
            searchTerm
              ? 'No matching riders found'
              : riderCategory === 'town'
                ? `No riders stationed in ${townName}`
                : 'No delivery partners available'
          }
          description={
            searchTerm
              ? `No riders matched "${searchTerm}". Try another keyword or clear search.`
              : riderCategory === 'town'
                ? `There are currently no active delivery partners stationed in ${townName}. Switch to All Riders to view the full fleet.`
                : 'There are currently no active delivery partners available.'
          }
          action={
            searchTerm ? (
              <Button variant="secondary" size="sm" onClick={() => setSearchTerm('')}>
                Clear Search
              </Button>
            ) : riderCategory === 'town' && riders.length > 0 ? (
              <Button variant="primary" size="sm" onClick={() => setRiderCategory('all')}>
                View All Riders ({riders.length})
              </Button>
            ) : null
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {sortedRiders.map((rider) => {
            const rId = rider._id || rider.id;
            const isBusy = isRiderOnDelivery(rider);

            return (
              <div
                key={rId}
                className="bg-white rounded-2xl border border-gray-200 p-5 shadow-xs hover:border-gray-300 hover:shadow-sm transition space-y-4"
              >
                {/* Rider Header */}
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 rounded-2xl bg-gray-100 border border-gray-200 flex items-center justify-center text-lg font-black text-[#171717] shadow-2xs">
                      {rider.name ? rider.name.charAt(0).toUpperCase() : 'R'}
                    </div>
                    <div>
                      <h4 className="font-extrabold text-[#171717] text-base leading-snug">{rider.name}</h4>
                      <p className="text-xs text-gray-500 mt-0.5">
                        Station: <span className="font-semibold text-gray-700">{rider.town?.name || 'All Towns'}</span>
                      </p>
                    </div>
                  </div>
                  <Badge variant={isBusy ? 'warning' : 'neutral'}>
                    {isBusy ? 'On Delivery' : 'Inactive'}
                  </Badge>
                </div>

                {/* Contact Information */}
                <div className="space-y-1.5 pt-2 border-t border-gray-100 text-xs">
                  {rider.phone ? (
                    <div className="flex items-center gap-2 text-gray-700">
                      <Phone size={13} className="text-gray-400 shrink-0" />
                      <a href={`tel:${rider.phone}`} className="hover:text-blue-600 font-semibold">
                        {rider.phone}
                      </a>
                    </div>
                  ) : (
                    <div className="text-gray-400 italic">No phone number recorded</div>
                  )}
                  {rider.email && (
                    <div className="flex items-center gap-2 text-gray-600 truncate">
                      <Mail size={13} className="text-gray-400 shrink-0" />
                      <span className="truncate">{rider.email}</span>
                    </div>
                  )}
                </div>

                {/* Workload & Active Tasks */}
                <div className="p-3 rounded-xl bg-gray-50 border border-gray-200/80 flex items-center justify-between text-xs">
                  <div>
                    <span className="text-gray-500 block">Assigned Tasks</span>
                    <span className="font-extrabold text-sm text-[#171717]">
                      {rider.assignedOrdersCount || 0}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="text-gray-500 block">Active Trips</span>
                    <span className={`font-extrabold text-sm ${isBusy ? 'text-amber-600' : 'text-gray-700'}`}>
                      {rider.activeDeliveriesCount || 0}
                    </span>
                  </div>
                </div>

                {/* Per-Day Delivery KM Summary */}
                <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-200/80 flex items-center justify-between gap-2 text-xs">
                  <div>
                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-blue-800 block">
                      Delivery KM ({dateLabel})
                    </span>
                    <div className="flex items-baseline gap-2 mt-0.5">
                      <span className="font-mono font-black text-base text-[#171717]">
                        {formatKm(rider.dailyDistanceKm)}
                      </span>
                      <span className="text-[11px] font-semibold text-blue-800">
                        · {rider.dailyDeliveredCount || 0} {rider.dailyDeliveredCount === 1 ? 'delivery' : 'deliveries'}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setTripsModalRider(rider)}
                    className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-blue-100/70 border border-blue-300 text-blue-900 font-bold text-[11px] flex items-center gap-1 shrink-0 transition"
                  >
                    <Route size={12} />
                    <span>Trips</span>
                  </button>
                </div>

                {/* Location / Status Indicator */}
                <div className="flex items-center justify-between text-[11px] text-gray-500 pt-1">
                  <span className="flex items-center gap-1">
                    <CheckCircle2 size={12} className="text-green-600" /> Account Active
                  </span>
                  {rider.lastLocation && (
                    <span className="flex items-center gap-1 text-gray-600">
                      <Navigation size={11} className="text-blue-500" /> GPS Synced
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Per-Day Delivery KM Breakdown Modal */}
      <RiderTripsModal
        isOpen={Boolean(tripsModalRider)}
        onClose={() => setTripsModalRider(null)}
        rider={tripsModalRider}
        selectedDate={selectedDate}
      />
    </div>
  );
}
