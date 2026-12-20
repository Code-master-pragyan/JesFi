import React, { useState, useEffect, useCallback, useMemo } from 'react';
import Modal from '../common/Modal';
import Button from '../common/Button';
import Badge from '../common/Badge';
import EmptyState from '../common/EmptyState';
import { useAuth } from '../../context/AuthContext';
import { getTownRiders, assignRiderToOrder } from '../../api/riders';
import socketService from '../../api/socket';
import {
  Truck,
  Phone,
  CheckCircle2,
  AlertCircle,
  MapPin,
  Search,
  Building2,
  Users,
  ArrowRight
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

export default function AssignRiderModal({
  isOpen,
  onClose,
  order,
  onAssigned
}) {
  const { user, shop, town, token } = useAuth();
  const [riders, setRiders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [selectedRiderId, setSelectedRiderId] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [riderCategory, setRiderCategory] = useState('town'); // 'town' | 'all'
  const [hasInitializedCategory, setHasInitializedCategory] = useState(false);

  const targetTownId = useMemo(() => {
    return (
      getEntityId(order?.town) ||
      getEntityId(town) ||
      getEntityId(shop?.town) ||
      getEntityId(user?.town) ||
      ''
    );
  }, [order?.town, town, shop?.town, user?.town]);

  const targetTownName = useMemo(() => {
    return (
      order?.town?.name ||
      town?.name ||
      (typeof shop?.town === 'object' ? shop?.town?.name : null) ||
      (typeof user?.town === 'object' ? user?.town?.name : null) ||
      'This Town'
    );
  }, [order?.town, town, shop?.town, user?.town]);

  const fetchRiders = useCallback(async (isSilent = false) => {
    if (!isSilent) setLoading(true);
    setError(null);
    try {
      const data = await getTownRiders();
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
      setError(err.message || 'Failed to load eligible delivery partners.');
    } finally {
      if (!isSilent) setLoading(false);
    }
  }, [targetTownId, hasInitializedCategory]);

  // Reset modal state and fetch riders on open
  useEffect(() => {
    if (!isOpen) {
      setSelectedRiderId('');
      setSearchTerm('');
      setHasInitializedCategory(false);
      return;
    }

    fetchRiders(false);
  }, [isOpen, fetchRiders]);

  // Keep rider availability live while modal is open
  useEffect(() => {
    if (!isOpen || !token) return;
    socketService.connect(token);

    const refreshSilent = () => fetchRiders(true);
    const unsubAssigned = socketService.on('order:rider_assigned', refreshSilent);
    const unsubPickedUp = socketService.on('order:out_for_delivery', refreshSilent);
    const unsubDelivered = socketService.on('order:delivered', refreshSilent);
    const unsubCancelled = socketService.on('order:cancelled', refreshSilent);

    return () => {
      unsubAssigned();
      unsubPickedUp();
      unsubDelivered();
      unsubCancelled();
    };
  }, [isOpen, token, fetchRiders]);

  const townRiders = useMemo(() => {
    if (!targetTownId) return [];
    return riders.filter((r) => getEntityId(r.town) === targetTownId);
  }, [riders, targetTownId]);

  const sortRidersForSelection = useCallback(
    (list) => {
      return [...list].sort((a, b) => {
        const aBusy = isRiderOnDelivery(a) ? 1 : 0;
        const bBusy = isRiderOnDelivery(b) ? 1 : 0;
        if (aBusy !== bBusy) return aBusy - bBusy; // Inactive (free) riders first

        if (targetTownId) {
          const aSameTown = getEntityId(a.town) === targetTownId ? 0 : 1;
          const bSameTown = getEntityId(b.town) === targetTownId ? 0 : 1;
          if (aSameTown !== bSameTown) return aSameTown - bSameTown;
        }

        return (a.name || '').localeCompare(b.name || '');
      });
    },
    [targetTownId]
  );

  const sortedTownRiders = useMemo(() => sortRidersForSelection(townRiders), [townRiders, sortRidersForSelection]);
  const sortedAllRiders = useMemo(() => sortRidersForSelection(riders), [riders, sortRidersForSelection]);

  const townInactiveCount = useMemo(
    () => townRiders.filter((r) => !isRiderOnDelivery(r)).length,
    [townRiders]
  );
  const allInactiveCount = useMemo(
    () => riders.filter((r) => !isRiderOnDelivery(r)).length,
    [riders]
  );

  const categoryRiders = riderCategory === 'town' ? sortedTownRiders : sortedAllRiders;

  // Filter active category riders by search query
  const filteredRiders = useMemo(() => {
    if (!searchTerm.trim()) return categoryRiders;
    const term = searchTerm.toLowerCase();
    return categoryRiders.filter((r) => {
      const nameMatch = r.name?.toLowerCase().includes(term);
      const phoneMatch = r.phone?.includes(term);
      const townMatch = r.town?.name?.toLowerCase().includes(term);
      return nameMatch || phoneMatch || townMatch;
    });
  }, [categoryRiders, searchTerm]);

  if (!order) return null;

  const orderId = order._id || order.id || '';
  const shortId = orderId ? `#${orderId.slice(-6).toUpperCase()}` : 'Order';
  const selectedRider = riders.find((r) => (r._id || r.id) === selectedRiderId);

  const handleConfirmAssignment = async () => {
    if (!selectedRiderId) return;

    setSubmitting(true);
    setError(null);
    try {
      const res = await assignRiderToOrder(orderId, selectedRiderId);
      if (onAssigned) {
        onAssigned(res.data || order, {
          ...selectedRider,
          availabilityStatus: 'busy',
          deliveryStatus: 'on_delivery'
        });
      }
      onClose();
    } catch (err) {
      setError(err.message || 'Failed to assign delivery partner.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`Assign Delivery Partner — ${shortId}`}
      subtitle={`Select from ${targetTownName} riders or expand to All Riders across the district`}
      maxWidth="max-w-2xl"
    >
      <div className="space-y-4">
        {/* Order Context Summary Banner */}
        <div className="p-4 rounded-xl bg-gray-50 border border-gray-200 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-gray-500 uppercase tracking-wider">Customer:</span>
              <span className="text-sm font-extrabold text-[#171717]">{order.customerName}</span>
            </div>
            <div className="flex items-center gap-1.5 text-xs text-gray-600 mt-1">
              <MapPin size={13} className="text-red-500 shrink-0" />
              <span className="truncate max-w-sm">{order.address}</span>
            </div>
          </div>
          <div className="text-left sm:text-right shrink-0">
            <span className="text-xs font-bold text-gray-500 block">Total Amount ({order.payment?.method === 'UPI' ? 'UPI' : 'COD'})</span>
            <span className="text-base font-black text-green-700">₹{(order.totalAmount || 0).toFixed(2)}</span>
          </div>
        </div>

        {/* Category Switcher: Town Riders vs All Riders */}
        <div className="grid grid-cols-2 gap-2 p-1 bg-gray-100 rounded-xl border border-gray-200">
          <button
            type="button"
            onClick={() => setRiderCategory('town')}
            className={`px-3 py-2.5 rounded-lg text-xs font-bold transition flex items-center justify-center gap-2 ${
              riderCategory === 'town'
                ? 'bg-white text-[#171717] shadow-xs ring-1 ring-black/5'
                : 'text-gray-600 hover:text-gray-900'
            }`}
          >
            <Building2 size={14} className={riderCategory === 'town' ? 'text-amber-600' : 'text-gray-400'} />
            <span>Town Riders ({townRiders.length})</span>
            <span className="px-1.5 py-0.5 rounded-md text-[10px] bg-gray-100 text-gray-700">
              {townInactiveCount} free
            </span>
          </button>

          <button
            type="button"
            onClick={() => setRiderCategory('all')}
            className={`px-3 py-2.5 rounded-lg text-xs font-bold transition flex items-center justify-center gap-2 ${
              riderCategory === 'all'
                ? 'bg-white text-[#171717] shadow-xs ring-1 ring-black/5'
                : 'text-gray-600 hover:text-gray-900'
            }`}
          >
            <Users size={14} className={riderCategory === 'all' ? 'text-amber-600' : 'text-gray-400'} />
            <span>All Riders ({riders.length})</span>
            <span className="px-1.5 py-0.5 rounded-md text-[10px] bg-gray-100 text-gray-700">
              {allInactiveCount} free
            </span>
          </button>
        </div>

        {/* Helpful fallback prompts when Town Riders has none or all are on delivery */}
        {!loading && riderCategory === 'all' && townRiders.length === 0 && riders.length > 0 && (
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-center justify-between gap-3">
            <span>
              No delivery partners are stationed in <strong>{targetTownName}</strong>. Showing <strong>All Riders</strong> across the district so you can pick an available rider.
            </span>
          </div>
        )}

        {!loading && riderCategory === 'town' && townRiders.length > 0 && townInactiveCount === 0 && allInactiveCount > 0 && (
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <span>
              All riders in <strong>{targetTownName}</strong> are currently <strong>On Delivery</strong>. {allInactiveCount} inactive {allInactiveCount === 1 ? 'rider is' : 'riders are'} free in <strong>All Riders</strong>.
            </span>
            <button
              type="button"
              onClick={() => setRiderCategory('all')}
              className="inline-flex items-center gap-1 font-extrabold text-[#171717] bg-[#FFE500] hover:bg-amber-300 px-3 py-1.5 rounded-lg shrink-0 transition"
            >
              <span>View All Riders</span>
              <ArrowRight size={13} />
            </button>
          </div>
        )}

        {/* Search Bar */}
        <div className="relative">
          <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            type="text"
            placeholder={
              riderCategory === 'town'
                ? `Search ${targetTownName} riders by name or phone...`
                : 'Search all riders by name, phone, or town...'
            }
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-10 pr-4 py-2 text-xs font-medium border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#FFE500] bg-gray-50 focus:bg-white"
          />
        </div>

        {/* Error Banner */}
        {error && (
          <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-[#E52222] font-bold flex items-center gap-2">
            <AlertCircle size={16} className="shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Rider List */}
        {loading ? (
          <div className="space-y-3">
            {[...Array(3)].map((_, i) => (
              <div key={i} className="h-16 bg-gray-100 rounded-xl animate-pulse" />
            ))}
          </div>
        ) : filteredRiders.length === 0 ? (
          <EmptyState
            icon={Truck}
            title={
              searchTerm
                ? 'No matching riders found'
                : riderCategory === 'town'
                  ? `No riders stationed in ${targetTownName}`
                  : 'No delivery partners available'
            }
            description={
              searchTerm
                ? `No riders matched "${searchTerm}" in ${riderCategory === 'town' ? targetTownName : 'All Riders'}.`
                : riderCategory === 'town'
                  ? `There are no riders registered for ${targetTownName}. You can select an available rider from All Riders.`
                  : 'There are currently no active delivery partners available in the district fleet.'
            }
            action={
              !searchTerm && riderCategory === 'town' && riders.length > 0 ? (
                <Button variant="primary" size="sm" onClick={() => setRiderCategory('all')}>
                  Select from All Riders ({riders.length})
                </Button>
              ) : null
            }
          />
        ) : (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs font-bold text-gray-500 uppercase tracking-wider mb-2">
              <span>
                {riderCategory === 'town' ? `${targetTownName} Riders` : 'All District Riders'} ({filteredRiders.length})
              </span>
              <span className="normal-case font-semibold text-gray-400">
                Inactive = free to assign · On Delivery = active order
              </span>
            </div>
            <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
              {filteredRiders.map((rider) => {
                const rId = rider._id || rider.id;
                const isSelected = selectedRiderId === rId;
                const onDelivery = isRiderOnDelivery(rider);
                const riderTownLabel = rider.town?.name || 'All Towns';
                const isLocalTown = targetTownId && getEntityId(rider.town) === targetTownId;

                return (
                  <div
                    key={rId}
                    onClick={() => setSelectedRiderId(rId)}
                    className={`p-3.5 rounded-xl border transition-all cursor-pointer flex items-center justify-between gap-3 ${
                      isSelected
                        ? 'border-[#FFE500] bg-[#FFE500]/10 shadow-xs ring-1 ring-[#FFE500]'
                        : 'border-gray-200 hover:border-gray-300 hover:bg-gray-50 bg-white'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className={`w-10 h-10 rounded-xl flex items-center justify-center font-bold text-sm shrink-0 ${
                        isSelected ? 'bg-[#FFE500] text-[#171717]' : 'bg-gray-100 text-gray-700'
                      }`}>
                        {rider.name ? rider.name.charAt(0).toUpperCase() : 'R'}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="font-extrabold text-[#171717] text-sm truncate">{rider.name}</p>
                          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold ${
                            isLocalTown ? 'bg-amber-50 text-amber-800 border border-amber-200' : 'bg-gray-100 text-gray-600'
                          }`}>
                            <MapPin size={10} /> {riderTownLabel}
                          </span>
                        </div>
                        <div className="flex items-center gap-3 text-xs text-gray-500 mt-0.5">
                          {rider.phone && (
                            <span className="flex items-center gap-1">
                              <Phone size={11} /> {rider.phone}
                            </span>
                          )}
                          <span>
                            {rider.assignedOrdersCount || 0} active {rider.assignedOrdersCount === 1 ? 'task' : 'tasks'}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="shrink-0 flex items-center gap-2.5">
                      <Badge variant={onDelivery ? 'warning' : 'neutral'}>
                        {onDelivery ? 'On Delivery' : 'Inactive'}
                      </Badge>
                      <div className={`w-5 h-5 rounded-full border flex items-center justify-center ${
                        isSelected ? 'border-[#171717] bg-[#171717]' : 'border-gray-300'
                      }`}>
                        {isSelected && <div className="w-2 h-2 rounded-full bg-[#FFE500]" />}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Selected Rider Confirmation Summary */}
        {selectedRider && (
          <div className="p-4 rounded-xl bg-amber-50/70 border border-amber-200 text-xs text-amber-900 space-y-1">
            <div className="font-bold flex items-center gap-1.5">
              <CheckCircle2 size={14} className="text-amber-700" /> Ready to Assign:
            </div>
            <p>
              Assigning <strong className="text-[#171717]">{selectedRider.name}</strong> ({selectedRider.town?.name || 'All Towns'}) to deliver order{' '}
              <strong className="text-[#171717]">{shortId}</strong>. Once confirmed, this rider will be marked as <strong>On Delivery</strong> and the order will appear on their task board.
            </p>
          </div>
        )}
      </div>

      {/* Modal Actions */}
      <div className="px-4 py-3 sm:px-6 sm:py-4 bg-gray-50 border-t border-gray-200 flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2.5 sm:gap-3 -mx-4 sm:-mx-6 -mb-4 sm:-mb-5 mt-4">
        <Button variant="secondary" onClick={onClose} disabled={submitting} className="w-full sm:w-auto justify-center">
          Cancel
        </Button>
        <Button
          variant="primary"
          onClick={handleConfirmAssignment}
          disabled={!selectedRiderId || submitting}
          loading={submitting}
          icon={Truck}
          className="w-full sm:w-auto justify-center"
        >
          Confirm Assignment
        </Button>
      </div>
    </Modal>
  );
}
