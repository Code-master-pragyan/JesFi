import React from 'react';
import Modal from '../common/Modal';
import Button from '../common/Button';
import Badge from '../common/Badge';
import { Route, MapPin, Store, Clock, CheckCircle2, Navigation } from 'lucide-react';
import { formatDateDisplayLabel, formatTimeIst, formatKm } from '../../utils/dateUtils';

export default function RiderTripsModal({ isOpen, onClose, rider, selectedDate }) {
  if (!rider) return null;

  const trips = Array.isArray(rider.dailyTrips) ? rider.dailyTrips : [];
  const totalKm = Number(rider.dailyDistanceKm || 0);
  const totalTrips = Number(rider.dailyDeliveredCount || trips.length || 0);
  const dateLabel = formatDateDisplayLabel(selectedDate);

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`${rider.name} — Delivery KM Log`}
      subtitle={`${dateLabel} (${selectedDate}) · Pickup storefront to customer delivery distance`}
      maxWidth="max-w-2xl"
    >
      <div className="space-y-4">
        {/* Daily Summary Banner */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 p-4 rounded-xl bg-amber-50/70 border border-amber-200">
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-amber-900 block">
              Total Delivery KM
            </span>
            <span className="text-xl font-black text-[#171717] mt-0.5 block">
              {formatKm(totalKm)}
            </span>
          </div>
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-amber-900 block">
              Completed Deliveries
            </span>
            <span className="text-xl font-black text-emerald-700 mt-0.5 block">
              {totalTrips}
            </span>
          </div>
          <div className="col-span-2 sm:col-span-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-amber-900 block">
              Station Town
            </span>
            <span className="text-sm font-extrabold text-slate-900 mt-1 block truncate">
              {rider.town?.name || 'All Towns'}
            </span>
          </div>
        </div>

        <p className="text-[11px] text-slate-500 flex items-center gap-1.5">
          <Navigation size={13} className="text-blue-500 shrink-0" />
          <span>
            Calculated from pickup storefront to customer location for completed deliveries only (unaffected by traffic delays).
          </span>
        </p>

        {/* Trip Breakdown List */}
        {trips.length === 0 ? (
          <div className="py-10 text-center bg-slate-50 rounded-xl border border-slate-200 text-xs text-slate-500 font-semibold">
            No completed deliveries recorded for {rider.name} on {dateLabel} ({selectedDate}).
          </div>
        ) : (
          <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
            {trips.map((trip, idx) => (
              <div
                key={trip.orderId || idx}
                className="p-3.5 rounded-xl border border-slate-200 bg-white space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-extrabold text-xs text-[#171717] bg-slate-100 px-2 py-0.5 rounded-md">
                      {trip.orderNumber || `#${String(trip.orderId || '').slice(-6).toUpperCase()}`}
                    </span>
                    <Badge variant="success">Delivered</Badge>
                  </div>
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 text-blue-800 border border-blue-200 font-mono font-black text-xs">
                    <Route size={13} />
                    {formatKm(trip.distanceKm)}
                  </span>
                </div>

                <div className="text-xs text-slate-700 space-y-1">
                  <div className="flex items-center gap-1.5 font-semibold">
                    <Store size={13} className="text-amber-600 shrink-0" />
                    <span className="truncate">Pickup: {trip.shopName || 'Store'}</span>
                  </div>
                  <div className="flex items-start gap-1.5 text-slate-600">
                    <MapPin size={13} className="text-rose-500 shrink-0 mt-0.5" />
                    <span className="line-clamp-2">
                      Drop: {trip.customerName ? `${trip.customerName} — ` : ''}{trip.address || 'Customer Location'}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-[11px] text-slate-500">
                  <span className="inline-flex items-center gap-1">
                    <Clock size={12} />
                    Picked: {formatTimeIst(trip.pickedUpAt)}
                  </span>
                  <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                    <CheckCircle2 size={12} />
                    Delivered: {formatTimeIst(trip.deliveredAt)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="px-4 py-3 bg-gray-50 border-t border-gray-200 flex justify-end -mx-4 sm:-mx-6 -mb-4 sm:-mb-5 mt-4">
        <Button variant="secondary" size="sm" onClick={onClose}>
          Close
        </Button>
      </div>
    </Modal>
  );
}
