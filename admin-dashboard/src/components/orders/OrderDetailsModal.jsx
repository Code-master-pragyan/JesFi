import React, { useState, useEffect } from 'react';
import Modal from '../common/Modal';
import Button from '../common/Button';
import Badge from '../common/Badge';
import { useAuth } from '../../context/AuthContext';
import {
  User,
  Phone,
  MapPin,
  FileText,
  Clock,
  Package,
  CheckCircle2,
  AlertCircle,
  Truck,
  IndianRupee,
  Calendar,
  Layers,
  ChevronRight
} from 'lucide-react';

const STATUS_CONFIG = {
  pending: { label: 'New / Pending', variant: 'warning', icon: Clock },
  confirmed: { label: 'Confirmed', variant: 'primary', icon: CheckCircle2 },
  preparing: { label: 'Preparing', variant: 'primary', icon: Package },
  ready_for_pickup: { label: 'Ready for Pickup', variant: 'success', icon: Truck },
  out_for_delivery: { label: 'Out for Delivery', variant: 'dark', icon: Truck },
  delivered: { label: 'Delivered', variant: 'success', icon: CheckCircle2 },
  cancelled: { label: 'Cancelled', variant: 'danger', icon: AlertCircle }
};

function formatRelativeTime(dateString) {
  if (!dateString) return '';
  const now = new Date();
  const date = new Date(dateString);
  const diffMs = now - date;
  if (isNaN(diffMs)) return '';
  const diffMins = Math.floor(diffMs / 60000);
  if (diffMins < 1) return 'Just now';
  if (diffMins === 1) return '1 min ago';
  if (diffMins < 60) return `${diffMins} mins ago`;
  const diffHours = Math.floor(diffMins / 60);
  if (diffHours === 1) return '1 hour ago';
  if (diffHours < 24) return `${diffHours} hours ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return 'Yesterday';
  return `${diffDays} days ago`;
}

export default function OrderDetailsModal({
  isOpen,
  onClose,
  order,
  onConfirm,
  onPreparing,
  onReady,
  onOpenAssignRider,
  actionLoading = false
}) {
  const { user } = useAuth();
  const [days, setDays] = useState('');
  const [hours, setHours] = useState('');
  const [minutes, setMinutes] = useState('');
  const [isTimeSaved, setIsTimeSaved] = useState(false);
  const [timeError, setTimeError] = useState('');
  const [showReadyInput, setShowReadyInput] = useState(false);

  const numDays = Math.min(30, Math.max(0, parseInt(days, 10) || 0));
  const numHours = Math.min(23, Math.max(0, parseInt(hours, 10) || 0));
  const numMinutes = Math.min(59, Math.max(0, parseInt(minutes, 10) || 0));
  const totalEstimatedMinutes = numDays * 1440 + numHours * 60 + numMinutes;

  useEffect(() => {
    setDays('');
    setHours('');
    setMinutes('');
    setIsTimeSaved(false);
    setTimeError('');
    setShowReadyInput(false);
  }, [order?._id, order?.id, isOpen]);

  if (!order) return null;

  const statusConfig = STATUS_CONFIG[order.status] || {
    label: order.status,
    variant: 'neutral',
    icon: Clock
  };
  const StatusIcon = statusConfig.icon;

  const orderId = order._id || order.id || '';
  const shortId = orderId ? `#${orderId.slice(-6).toUpperCase()}` : 'Order';
  const formattedDate = order.createdAt
    ? new Date(order.createdAt).toLocaleString('en-IN', {
        dateStyle: 'medium',
        timeStyle: 'short'
      })
    : 'Recently';
  const timeAgo = formatRelativeTime(order.createdAt);

  const handleConfirmAction = () => {
    if (onConfirm) onConfirm(orderId);
  };

  const handlePreparingAction = () => {
    if (onPreparing) onPreparing(orderId);
  };

  const handleTimeFieldChange = (setter, rawValue, maxVal) => {
    const digitsOnly = String(rawValue ?? '').replace(/\D/g, '');
    if (digitsOnly === '') {
      setter('');
    } else {
      const clamped = Math.min(maxVal, parseInt(digitsOnly, 10));
      setter(String(clamped));
    }
    setIsTimeSaved(false);
    setTimeError('');
  };

  const handleSaveTime = () => {
    if (totalEstimatedMinutes < 1) {
      setTimeError('Please enter at least 1 minute before saving.');
      setIsTimeSaved(false);
      return;
    }
    setTimeError('');
    setIsTimeSaved(true);
  };

  const handleReadyAction = async () => {
    if (!isTimeSaved || totalEstimatedMinutes < 1) return;
    if (onReady) {
      await onReady(orderId, totalEstimatedMinutes);
      setShowReadyInput(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`Order Details ${shortId}`}
      subtitle={`Customer Placed: ${formattedDate}${timeAgo ? ` (${timeAgo})` : ''}`}
      maxWidth="max-w-3xl"
    >
      <div className="space-y-5">
        {/* Status & Quick Action Banner */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 p-4 rounded-xl bg-gray-50 border border-gray-200">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white border border-gray-200 flex items-center justify-center shadow-xs">
              <StatusIcon size={20} className="text-[#171717]" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Current Status</span>
                <Badge variant={statusConfig.variant}>{statusConfig.label}</Badge>
              </div>
              <p className="text-xs text-gray-600 mt-0.5">
                {order.status === 'pending' && 'Requires store review and confirmation to reserve stock.'}
                {order.status === 'confirmed' && 'Stock reserved. Ready to start preparation.'}
                {order.status === 'preparing' && 'Items being packed in kitchen / fulfillment area.'}
                {order.status === 'ready_for_pickup' && 'Packed & waiting for delivery partner pickup.'}
                {order.status === 'out_for_delivery' && 'On the way to customer address.'}
                {order.status === 'delivered' && 'Successfully delivered and completed.'}
                {order.status === 'cancelled' && `Cancelled. ${order.cancellationReason || ''}`}
              </p>

              {/* Order Placement Timestamp Callout for Order Acceptance */}
              <div className="flex items-center gap-1.5 mt-2 text-xs font-semibold text-gray-800 bg-white px-2.5 py-1 rounded-md border border-gray-200 shadow-xs inline-flex">
                <Clock size={13} className="text-amber-600 shrink-0" />
                <span>
                  Customer Placed Order: <strong className="text-gray-900">{formattedDate}</strong>
                  {timeAgo && <span className="text-amber-700 ml-1 font-bold">({timeAgo})</span>}
                </span>
              </div>
            </div>
          </div>

          {/* Contextual Action Button */}
          <div className="w-full sm:w-auto flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            {order.status === 'pending' && (
              <Button
                variant="primary"
                onClick={handleConfirmAction}
                loading={actionLoading}
                icon={CheckCircle2}
                className="w-full sm:w-auto"
              >
                Confirm Order
              </Button>
            )}

            {order.status === 'confirmed' && (
              <Button
                variant="primary"
                onClick={handlePreparingAction}
                loading={actionLoading}
                icon={Package}
                className="w-full sm:w-auto"
              >
                Start Preparing
              </Button>
            )}

            {order.status === 'preparing' && !showReadyInput && (
              <Button
                variant="primary"
                onClick={() => setShowReadyInput(true)}
                icon={Truck}
                className="w-full sm:w-auto"
              >
                Mark Ready for Pickup
              </Button>
            )}

            {order.status === 'ready_for_pickup' && !order.rider && (
              <Button
                variant="primary"
                onClick={() => {
                  if (onOpenAssignRider) onOpenAssignRider(order);
                }}
                icon={Truck}
                className="w-full sm:w-auto"
              >
                Assign Rider
              </Button>
            )}

            {order.status === 'ready_for_pickup' && order.rider && (
              <div className="text-xs text-amber-700 bg-amber-50 px-3 py-1.5 rounded-lg border border-amber-200 font-semibold flex items-center gap-1.5">
                <Truck size={14} /> Assigned to {order.rider.name || 'Rider'}
              </div>
            )}
          </div>
        </div>

        {/* Ready for Pickup Days / Hours / Minutes Input Flyout */}
        {showReadyInput && (
          <div className="p-4 rounded-xl bg-[#FFE500]/10 border border-[#FFE500] space-y-3 animate-in fade-in duration-200">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-xs font-bold text-[#171717] uppercase tracking-wider">
                Commit Estimated Delivery Time
              </h4>
              <span className="text-xs font-semibold text-gray-700 bg-white px-2.5 py-1 rounded-md border border-gray-200">
                Total: {numDays > 0 ? `${numDays}d ` : ''}{numHours > 0 ? `${numHours}h ` : ''}{numMinutes}m ({totalEstimatedMinutes} mins)
              </span>
            </div>
            <p className="text-xs text-gray-600">
              Set the exact time to reach (Days, Hours, Minutes) and click <strong>Save Time</strong> before marking ready:
            </p>
            <div className="grid grid-cols-3 gap-3 max-w-md">
              <div>
                <label className="block text-[11px] font-bold text-gray-600 uppercase mb-1">Days</label>
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  placeholder="0"
                  value={days}
                  onChange={(e) => handleTimeFieldChange(setDays, e.target.value, 30)}
                  className="w-full px-3 py-2 text-sm font-bold bg-white border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-gray-600 uppercase mb-1">Hours</label>
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  placeholder="0"
                  value={hours}
                  onChange={(e) => handleTimeFieldChange(setHours, e.target.value, 23)}
                  className="w-full px-3 py-2 text-sm font-bold bg-white border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-gray-600 uppercase mb-1">Minutes</label>
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  placeholder="25"
                  value={minutes}
                  onChange={(e) => handleTimeFieldChange(setMinutes, e.target.value, 59)}
                  className="w-full px-3 py-2 text-sm font-bold bg-white border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
                />
              </div>
            </div>
            {timeError && (
              <p className="text-xs font-semibold text-red-600">{timeError}</p>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <Button
                variant={isTimeSaved ? 'success' : 'secondary'}
                size="sm"
                onClick={handleSaveTime}
                disabled={actionLoading}
              >
                {isTimeSaved ? 'Time Saved ✓' : 'Save Time'}
              </Button>
              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setShowReadyInput(false);
                    setIsTimeSaved(false);
                    setTimeError('');
                  }}
                  disabled={actionLoading}
                >
                  Cancel
                </Button>
                <span
                  className="inline-flex"
                  title={!isTimeSaved ? 'First save the exact time to reach' : ''}
                >
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={handleReadyAction}
                    loading={actionLoading}
                    disabled={!isTimeSaved || totalEstimatedMinutes < 1 || actionLoading}
                  >
                    Confirm & Mark Ready
                  </Button>
                </span>
              </div>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Customer & Delivery Address Card */}
          <div className="p-4 rounded-xl border border-gray-200 space-y-3 bg-white">
            <div className="flex items-center gap-2 text-xs font-bold text-gray-500 uppercase tracking-wider">
              <User size={14} className="text-[#171717]" /> Customer & Delivery Details
            </div>
            <div>
              <p className="text-sm font-bold text-[#171717]">{order.customerName}</p>
              {order.phone && (
                <div className="flex items-center gap-1.5 text-xs text-gray-600 mt-1">
                  <Phone size={12} className="text-gray-400" />
                  <a href={`tel:${order.phone}`} className="hover:text-blue-600 font-medium">
                    {order.phone}
                  </a>
                </div>
              )}
            </div>

            {/* Order Placed Time Details */}
            <div className="pt-2 border-t border-gray-100 flex items-center justify-between text-xs">
              <span className="text-gray-500 font-medium flex items-center gap-1.5">
                <Clock size={13} className="text-amber-600" /> Order Placed Time
              </span>
              <span className="font-bold text-gray-900">
                {formattedDate} {timeAgo && <span className="text-amber-700 font-semibold">({timeAgo})</span>}
              </span>
            </div>

            <div className="pt-2 border-t border-gray-100">
              <div className="flex items-start gap-1.5 text-xs text-gray-700">
                <MapPin size={14} className="text-red-500 shrink-0 mt-0.5" />
                <span className="font-medium leading-relaxed">{order.address}</span>
              </div>
              {order.instructions && (
                <div className="mt-2 p-2.5 rounded-lg bg-amber-50/60 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
                  <FileText size={14} className="text-amber-700 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-bold">Delivery Note: </span>
                    {order.instructions}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Assigned Delivery Partner Details */}
          <div className="p-4 rounded-xl border border-gray-200 space-y-3 bg-white">
            <div className="flex items-center gap-2 text-xs font-bold text-gray-500 uppercase tracking-wider">
              <Truck size={14} className="text-[#171717]" /> Delivery Partner
            </div>
            {order.rider ? (
              <div className="space-y-2">
                <p className="text-sm font-bold text-[#171717]">{order.rider.name || 'Assigned Rider'}</p>
                {order.rider.phone && (
                  <div className="flex items-center gap-1.5 text-xs text-gray-600">
                    <Phone size={12} className="text-gray-400" />
                    <a href={`tel:${order.rider.phone}`} className="hover:text-blue-600 font-medium">
                      {order.rider.phone}
                    </a>
                  </div>
                )}
                {order.estimatedDeliveryMinutes && (
                  <div className="text-xs text-gray-600">
                    <span className="font-semibold">Committed Time: </span>
                    {order.estimatedDeliveryMinutes} mins
                  </div>
                )}
              </div>
            ) : (
              <div className="py-3 text-center space-y-2">
                <p className="text-xs text-gray-500">No rider assigned yet.</p>
                {['ready_for_pickup', 'preparing', 'confirmed'].includes(order.status) && onOpenAssignRider && (
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={Truck}
                    onClick={() => {
                      onClose();
                      onOpenAssignRider(order);
                    }}
                  >
                    Assign Delivery Partner
                  </Button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Order Items Table */}
        <div className="border border-gray-200 rounded-xl overflow-hidden">
          <div className="px-4 py-3 bg-gray-50 border-b border-gray-200 flex items-center justify-between">
            <span className="text-xs font-bold text-gray-700 uppercase tracking-wider flex items-center gap-2">
              <Package size={14} /> Itemized Order List (
              {order.items?.length || 0} {order.items?.length === 1 ? 'product' : 'products'} · {(order.items || []).reduce((sum, it) => sum + Math.max(1, Number(it.quantity) || 1), 0)} total qty)
            </span>
            {Array.isArray(order.shops) && order.shops.length > 1 && (
              <span className="text-xs font-semibold text-amber-800 bg-amber-50 px-2.5 py-1 rounded-md border border-amber-200">
                Combined Order: {order.shops.length} Shops in {order.town?.name || 'Town'}
              </span>
            )}
          </div>
          <div className="divide-y divide-gray-100 max-h-60 overflow-y-auto">
            {(order.items || []).map((item, idx) => {
              const lineTotal = (item.price || 0) * (item.quantity || 1);
              const unitText = item.variantLabel || item.unit || '';
              return (
                <div key={idx} className="p-3 sm:px-4 flex items-center justify-between gap-3 text-sm hover:bg-gray-50/50">
                  <div className="flex items-center gap-3 min-w-0">
                    {item.image ? (
                      <img
                        src={item.image}
                        alt={item.name}
                        className="w-10 h-10 object-cover rounded-lg border border-gray-200 shrink-0"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-lg bg-gray-100 border border-gray-200 flex items-center justify-center shrink-0">
                        <Package size={16} className="text-gray-400" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="inline-flex items-center justify-center px-2 py-0.5 rounded-md bg-[#FFE500] text-[#171717] font-black text-xs shrink-0">
                          {item.quantity || 1}×
                        </span>
                        <p className="font-bold text-[#171717] truncate">{item.name}</p>
                        {unitText && (
                          <span className="text-[11px] px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 font-bold border border-amber-200 shrink-0">
                            {unitText}
                          </span>
                        )}
                        {item.shopName && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-gray-100 text-gray-700 font-semibold border border-gray-200 shrink-0">
                            🏬 {item.shopName}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-gray-500">
                        ₹{(item.retailPrice !== undefined ? item.retailPrice : item.price)?.toFixed(2)} × {item.quantity || 1}{unitText ? ` (${unitText})` : ''}
                        {user?.role === 'super_admin' && item.wholesalePrice !== undefined && (
                          <span className="text-[10px] text-gray-400 ml-1.5 font-normal">
                            (Wholesale: ₹{item.wholesalePrice.toFixed(2)}, Margin: ₹{(item.lineMargin ?? ((item.retailPrice || item.price) - item.wholesalePrice)).toFixed(2)})
                          </span>
                        )}
                        {user?.role === 'shop_manager' && item.wholesalePrice !== undefined && (
                          <span className="text-[10px] text-emerald-600 ml-1.5 font-semibold">
                            (Wholesale: ₹{item.wholesalePrice.toFixed(2)})
                          </span>
                        )}
                      </p>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="font-extrabold text-[#171717]">₹{lineTotal.toFixed(2)}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Financial Breakdown & Settlement */}
        <div className="p-4 rounded-xl bg-gray-50 border border-gray-200 space-y-2">
          <div className="flex justify-between text-xs text-gray-600">
            <span>Customer Retail Subtotal</span>
            <span>₹{(order.subtotal || 0).toFixed(2)}</span>
          </div>

          {user?.role === 'super_admin' && (
            <>
              <div className="flex justify-between text-xs text-gray-600">
                <span>Shop Wholesale Total</span>
                <span>₹{(order.financials?.totalWholesaleValue || order.financials?.shopPayoutAmount || 0).toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-xs text-emerald-700 font-semibold">
                <span>JesFi Gross Product Margin</span>
                <span>₹{(order.financials?.totalProductMargin || order.financials?.platformCommissionAmount || 0).toFixed(2)}</span>
              </div>
            </>
          )}

          {user?.role === 'shop_manager' && (
            <div className="flex justify-between text-xs text-emerald-700 font-semibold">
              <span>Wholesale Amount Payable to Shop</span>
              <span>₹{(order.financials?.shopPayoutAmount || order.financials?.totalWholesaleValue || 0).toFixed(2)}</span>
            </div>
          )}

          <div className="flex justify-between text-xs text-gray-600">
            <span>Delivery Fee (₹8/km Route Distance)</span>
            <span>
              ₹{Math.round(order.deliveryFee || 0)}
              {order.deliveryDistanceKm ? ` (${order.deliveryDistanceKm} km)` : ''}
            </span>
          </div>
          {(order.coinDiscount > 0 || order.coinsApplied > 0) && (
            <div className="flex justify-between text-xs text-emerald-700 font-semibold">
              <span>JesFi Coins Used ({order.coinsApplied || order.coinDiscount} Coins)</span>
              <span>-₹{Math.round(order.coinDiscount || order.coinsApplied || 0)}</span>
            </div>
          )}
          {order.couponDiscount > 0 && (
            <div className="flex justify-between text-xs text-emerald-700 font-semibold">
              <span>Coupon Applied ({order.couponCode || 'COUPON'})</span>
              <span>-₹{Math.round(order.couponDiscount)}</span>
            </div>
          )}
          <div className="pt-2 border-t border-gray-200 flex justify-between text-sm font-extrabold text-[#171717]">
            <span>Total Payable {order.payment?.method === 'UPI' ? '(UPI)' : '(COD)'}</span>
            <span className="text-base text-green-700">₹{Math.round(order.totalAmount || 0)}</span>
          </div>
          <div className="pt-1 flex items-center justify-between text-xs text-gray-500">
            <span>Payment Method:</span>
            <span className="font-bold text-[#171717]">
              {order.payment?.method === 'UPI' ? 'UPI / Online' : 'Cash on Delivery (COD)'}
            </span>
          </div>
          <div className="flex items-center justify-between text-xs text-gray-500">
            <span>Collection Status:</span>
            <span className={`font-bold ${order.payment?.status === 'collected' ? 'text-green-600' : 'text-amber-600'}`}>
              {order.payment?.status === 'collected' ? 'Collected by Rider' : 'Pending Delivery Collection'}
            </span>
          </div>
        </div>

        {/* Lifecycle Status History Audit */}
        {Array.isArray(order.statusHistory) && order.statusHistory.length > 0 && (
          <div className="border-t border-gray-100 pt-4">
            <h4 className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-3">
              Order Status Audit Trail
            </h4>
            <div className="space-y-2">
              {order.statusHistory.map((step, idx) => (
                <div key={idx} className="flex items-center justify-between text-xs py-1">
                  <div className="flex items-center gap-2">
                    <div className="w-2 h-2 rounded-full bg-[#FFE500]" />
                    <span className="font-bold text-gray-800 capitalize">
                      {step.status?.replace(/_/g, ' ')}
                    </span>
                  </div>
                  <span className="text-gray-500">
                    {step.at ? new Date(step.at).toLocaleString('en-IN') : 'Recorded'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Modal Footer */}
      <div className="px-4 py-3 sm:px-6 sm:py-4 bg-gray-50 border-t border-gray-200 flex items-center justify-end -mx-4 sm:-mx-6 -mb-4 sm:-mb-5 mt-4">
        <Button variant="secondary" onClick={onClose} className="w-full sm:w-auto justify-center">
          Close
        </Button>
      </div>
    </Modal>
  );
}
