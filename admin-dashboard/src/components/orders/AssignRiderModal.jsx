import React, { useState, useEffect } from 'react';
import Modal from '../common/Modal';
import Button from '../common/Button';
import Badge from '../common/Badge';
import EmptyState from '../common/EmptyState';
import { getTownRiders, assignRiderToOrder } from '../../api/riders';
import {
  Truck,
  User,
  Phone,
  CheckCircle2,
  Clock,
  AlertCircle,
  MapPin,
  Search,
  Package,
  Radio
} from 'lucide-react';

export default function AssignRiderModal({
  isOpen,
  onClose,
  order,
  onAssigned
}) {
  const [riders, setRiders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [selectedRiderId, setSelectedRiderId] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');

  // Load riders for manager's designated town
  useEffect(() => {
    if (!isOpen) {
      setSelectedRiderId('');
      setSearchTerm('');
      return;
    }

    let isMounted = true;
    async function fetchRiders() {
      setLoading(true);
      setError(null);
      try {
        const data = await getTownRiders();
        if (isMounted) {
          setRiders(Array.isArray(data) ? data : []);
        }
      } catch (err) {
        if (isMounted) {
          setError(err.message || 'Failed to load eligible delivery partners.');
        }
      } finally {
        if (isMounted) setLoading(false);
      }
    }

    fetchRiders();

    return () => {
      isMounted = false;
    };
  }, [isOpen]);

  if (!order) return null;

  const orderId = order._id || order.id || '';
  const shortId = orderId ? `#${orderId.slice(-6).toUpperCase()}` : 'Order';

  // Filter riders by search query
  const filteredRiders = riders.filter((r) => {
    if (!searchTerm.trim()) return true;
    const term = searchTerm.toLowerCase();
    const nameMatch = r.name?.toLowerCase().includes(term);
    const phoneMatch = r.phone?.includes(term);
    return nameMatch || phoneMatch;
  });

  const selectedRider = riders.find((r) => (r._id || r.id) === selectedRiderId);

  const handleConfirmAssignment = async () => {
    if (!selectedRiderId) return;

    setSubmitting(true);
    try {
      const res = await assignRiderToOrder(orderId, selectedRiderId);
      if (onAssigned) {
        onAssigned(res.data || order, selectedRider);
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
      subtitle={`Select an available rider from the district fleet (cross-town delivery enabled)`}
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
            <span className="text-xs font-bold text-gray-500 block">Total Amount (COD)</span>
            <span className="text-base font-black text-green-700">₹{(order.totalAmount || 0).toFixed(2)}</span>
          </div>
        </div>

        {/* Search Bar */}
        <div className="relative">
          <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            type="text"
            placeholder="Search delivery partner by name or phone..."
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
            title={searchTerm ? 'No matching riders found' : 'No delivery partners available'}
            description={
              searchTerm
                ? `No riders matched "${searchTerm}".`
                : 'There are currently no active delivery partners available in the district fleet.'
            }
          />
        ) : (
          <div className="space-y-2">
            <div className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-2">
              Available Delivery Partners ({filteredRiders.length})
            </div>
            <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
              {filteredRiders.map((rider) => {
                const rId = rider._id || rider.id;
                const isSelected = selectedRiderId === rId;
                const isBusy = rider.availabilityStatus === 'busy';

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
                        <div className="flex items-center gap-2">
                          <p className="font-extrabold text-[#171717] text-sm truncate">{rider.name}</p>
                          <Badge variant={isBusy ? 'warning' : 'success'}>
                            {isBusy ? 'Busy (On Trip)' : 'Available'}
                          </Badge>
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

                    <div className="shrink-0 flex items-center">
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
              Assigning <strong className="text-[#171717]">{selectedRider.name}</strong> to deliver order{' '}
              <strong className="text-[#171717]">{shortId}</strong>. The order will appear immediately on the rider's active task board.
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
