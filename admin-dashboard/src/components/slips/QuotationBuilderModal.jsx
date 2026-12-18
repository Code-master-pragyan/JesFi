import React, { useState, useEffect } from 'react';
import Modal from '../common/Modal';
import Button from '../common/Button';
import Badge from '../common/Badge';
import { submitSlipQuotation } from '../../api/slips';
import {
  FileText,
  Plus,
  Trash2,
  ZoomIn,
  ZoomOut,
  RotateCw,
  IndianRupee,
  AlertCircle,
  CheckCircle2,
  Package,
  User,
  Phone,
  MapPin,
  ExternalLink,
  Maximize2
} from 'lucide-react';

const STATUS_CONFIG = {
  submitted: { label: 'New Slip', variant: 'warning' },
  reviewing: { label: 'Reviewing', variant: 'primary' },
  quoted: { label: 'Quotation Sent', variant: 'primary' },
  accepted: { label: 'Accepted', variant: 'success' },
  rejected: { label: 'Declined by Customer', variant: 'danger' },
  converted: { label: 'Converted to Order', variant: 'success' }
};

export default function QuotationBuilderModal({
  isOpen,
  onClose,
  slip,
  onQuotationSubmitted,
  onOpenFullscreen,
  onDirectConfirm,
  onCancelSlip
}) {
  const [items, setItems] = useState([]);
  const [operatorNotes, setOperatorNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const [imageZoom, setImageZoom] = useState(1);

  // Initialize or populate from existing slip
  useEffect(() => {
    if (!isOpen || !slip) {
      setItems([]);
      setOperatorNotes('');
      setError(null);
      setImageZoom(1);
      return;
    }

    if (Array.isArray(slip.quotedItems) && slip.quotedItems.length > 0) {
      setItems(
        slip.quotedItems.map((item) => ({
          name: item.name || '',
          price: item.price !== undefined ? String(item.price) : '',
          quantity: item.quantity !== undefined ? Number(item.quantity) : 1,
          unit: item.unit || '1 unit',
          product: item.product || null
        }))
      );
    } else {
      // Default to 1 empty quotation row
      setItems([{ name: '', price: '', quantity: 1, unit: '1 unit', product: null }]);
    }

    setOperatorNotes(slip.operatorNotes || '');
    setError(null);
  }, [isOpen, slip]);

  if (!slip) return null;

  const slipId = slip._id || slip.id || '';
  const shortId = slipId ? `#${slipId.slice(-6).toUpperCase()}` : 'Slip';
  const statusInfo = STATUS_CONFIG[slip.status] || { label: slip.status, variant: 'neutral' };
  const canEditQuotation = ['submitted', 'reviewing', 'quoted'].includes(slip.status);

  // Row operations
  const handleAddItem = () => {
    setItems((prev) => [...prev, { name: '', price: '', quantity: 1, unit: '1 unit', product: null }]);
  };

  const handleRemoveItem = (index) => {
    setItems((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleItemChange = (index, field, value) => {
    setItems((prev) => {
      const updated = [...prev];
      updated[index] = { ...updated[index], [field]: value };
      return updated;
    });
  };

  // Live client calculation (re-verified authoritatively on backend)
  const calculateSubtotal = () => {
    return items.reduce((sum, item) => {
      const price = parseFloat(item.price) || 0;
      const qty = parseInt(item.quantity) || 1;
      return sum + price * qty;
    }, 0);
  };

  const subtotal = Math.round(calculateSubtotal() * 100) / 100;
  const deliveryFee = slip?.deliveryFee !== undefined ? slip.deliveryFee : 0;
  const totalAmount = subtotal + deliveryFee;

  // Submit quotation to backend
  const handleSubmit = async () => {
    // Validate rows
    if (items.length === 0) {
      setError('Please add at least one item to the quotation.');
      return;
    }

    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (!it.name.trim()) {
        setError(`Row #${i + 1}: Item name is required.`);
        return;
      }
      const price = parseFloat(it.price);
      if (isNaN(price) || price < 0) {
        setError(`Row #${i + 1} (${it.name}): Please specify a valid price.`);
        return;
      }
    }

    setError(null);
    setSubmitting(true);
    try {
      const payload = {
        quotedItems: items.map((it) => ({
          name: it.name.trim(),
          price: parseFloat(it.price) || 0,
          quantity: parseInt(it.quantity) || 1,
          unit: it.unit || '1 unit',
          product: it.product || null
        })),
        operatorNotes: operatorNotes.trim()
      };

      const res = await submitSlipQuotation(slipId, payload);
      if (onQuotationSubmitted) {
        onQuotationSubmitted(res.data || slip);
      }
      onClose();
    } catch (err) {
      setError(err.message || 'Failed to submit quotation.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`Shopping Slip Review & Quotation Builder — ${shortId}`}
      subtitle={`Digitize handwritten items, calculate pricing, and send formal quotation`}
      maxWidth="max-w-5xl"
    >
      <div className="space-y-5">
        {/* Customer Context Banner */}
        <div className="p-4 rounded-xl bg-gray-50 border border-gray-200 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="text-sm font-black text-[#171717]">{slip.customerName}</span>
              <Badge variant={statusInfo.variant}>{statusInfo.label}</Badge>
            </div>
            {slip.phone && (
              <div className="flex items-center gap-1.5 text-xs text-gray-600">
                <Phone size={12} className="text-gray-400" />
                <a href={`tel:${slip.phone}`} className="hover:text-blue-600 font-semibold">
                  {slip.phone}
                </a>
              </div>
            )}
            {slip.deliveryAddress?.address && (
              <div className="flex items-center gap-1.5 text-xs text-gray-700">
                <MapPin size={12} className="text-red-500 shrink-0" />
                <span className="truncate max-w-md">{slip.deliveryAddress.address}</span>
              </div>
            )}
          </div>

          {slip.notes && (
            <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 max-w-sm">
              <span className="font-bold">Customer Note: </span>
              {slip.notes}
            </div>
          )}
        </div>

        {/* Split Screen Workspace: Image Left, Quotation Builder Right */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Column: Image Viewer (5 cols) */}
          <div className="lg:col-span-5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-gray-500 uppercase tracking-wider flex items-center gap-1.5">
                <FileText size={14} /> Uploaded Slip Image
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setImageZoom((z) => Math.min(2.5, z + 0.25))}
                  className="p-1 rounded-md border border-gray-200 bg-white hover:bg-gray-50 text-gray-600"
                  title="Zoom In"
                >
                  <ZoomIn size={14} />
                </button>
                <button
                  type="button"
                  onClick={() => setImageZoom((z) => Math.max(1, z - 0.25))}
                  className="p-1 rounded-md border border-gray-200 bg-white hover:bg-gray-50 text-gray-600"
                  title="Zoom Out"
                >
                  <ZoomOut size={14} />
                </button>
                <button
                  type="button"
                  onClick={() => setImageZoom(1)}
                  className="p-1 rounded-md border border-gray-200 bg-white hover:bg-gray-50 text-gray-600"
                  title="Reset Zoom"
                >
                  <RotateCw size={14} />
                </button>
                <a
                  href={slip.imageUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="p-1 rounded-md border border-gray-200 bg-white hover:bg-gray-50 text-gray-600 ml-1"
                  title="Open full size in new tab"
                >
                  <ExternalLink size={14} />
                </a>
              </div>
            </div>

            <div
              className="border border-gray-200 rounded-xl bg-gray-900 overflow-hidden flex items-center justify-center min-h-[240px] sm:min-h-[380px] max-h-[340px] sm:max-h-[500px] relative group cursor-pointer"
              onClick={() => slip.imageUrl && onOpenFullscreen && onOpenFullscreen(slip)}
              title="Click to open full screen"
            >
              {slip.imageUrl ? (
                <div className="overflow-auto w-full h-full p-2 flex items-center justify-center">
                  <img
                    src={slip.imageUrl}
                    alt="Customer handwritten slip"
                    style={{ transform: `scale(${imageZoom})`, transformOrigin: 'top center' }}
                    className="max-h-[460px] object-contain transition-transform duration-150 rounded"
                  />
                  {onOpenFullscreen && (
                    <span className="absolute bottom-2 right-2 px-2.5 py-1 rounded-lg bg-black/75 text-white text-[11px] font-bold flex items-center gap-1">
                      <Maximize2 size={12} /> Full Screen
                    </span>
                  )}
                </div>
              ) : (
                <div className="p-8 text-center text-gray-400 text-xs">
                  No image attached to this shopping slip.
                </div>
              )}
            </div>
            <p className="text-[11px] text-gray-500 italic text-center">
              Click zoom buttons or "open in new tab" to view high-resolution handwriting.
            </p>
          </div>

          {/* Right Column: Quotation Item Table & Price Builder (7 cols) */}
          <div className="lg:col-span-7 space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-gray-500 uppercase tracking-wider flex items-center gap-1.5">
                <Package size={14} /> Quoted Line Items ({items.length})
              </span>
              {canEditQuotation && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={handleAddItem}
                  icon={Plus}
                >
                  Add Item
                </Button>
              )}
            </div>

            {/* Error Message */}
            {error && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-[#E52222] font-bold flex items-center gap-2">
                <AlertCircle size={16} className="shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {/* Items Table */}
            <div className="border border-gray-200 rounded-xl overflow-hidden bg-white">
              <div className="max-h-64 overflow-y-auto divide-y divide-gray-100">
                {items.map((item, idx) => {
                  const lineTotal = (parseFloat(item.price) || 0) * (parseInt(item.quantity) || 1);

                  return (
                    <div key={idx} className="p-3 hover:bg-gray-50/50 flex items-center gap-2 text-xs">
                      <span className="w-5 text-gray-400 font-bold text-center">{idx + 1}</span>

                      {/* Item Name */}
                      <input
                        type="text"
                        placeholder="Product name (e.g. Aashirvaad Atta)"
                        value={item.name}
                        disabled={!canEditQuotation || submitting}
                        onChange={(e) => handleItemChange(idx, 'name', e.target.value)}
                        className="flex-1 px-2.5 py-1.5 text-xs font-medium border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
                      />

                      {/* Unit / Weight */}
                      <input
                        type="text"
                        placeholder="Unit (e.g. 1 kg)"
                        value={item.unit}
                        disabled={!canEditQuotation || submitting}
                        onChange={(e) => handleItemChange(idx, 'unit', e.target.value)}
                        className="w-20 px-2 py-1.5 text-xs font-medium border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
                      />

                      {/* Qty */}
                      <input
                        type="number"
                        min="1"
                        placeholder="Qty"
                        value={item.quantity}
                        disabled={!canEditQuotation || submitting}
                        onChange={(e) => handleItemChange(idx, 'quantity', Math.max(1, parseInt(e.target.value) || 1))}
                        className="w-14 px-2 py-1.5 text-xs font-bold border border-gray-300 rounded-lg text-center focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
                      />

                      {/* Unit Price */}
                      <div className="relative w-24">
                        <span className="absolute left-2 top-1/2 -translate-y-1/2 text-gray-400 font-bold">₹</span>
                        <input
                          type="number"
                          step="0.5"
                          min="0"
                          placeholder="0.00"
                          value={item.price}
                          disabled={!canEditQuotation || submitting}
                          onChange={(e) => handleItemChange(idx, 'price', e.target.value)}
                          className="w-full pl-5 pr-2 py-1.5 text-xs font-bold border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
                        />
                      </div>

                      {/* Line Total */}
                      <div className="w-20 text-right font-extrabold text-[#171717]">
                        ₹{lineTotal.toFixed(2)}
                      </div>

                      {/* Delete Action */}
                      {canEditQuotation && items.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleRemoveItem(idx)}
                          disabled={submitting}
                          className="p-1.5 text-gray-400 hover:text-red-500 rounded-lg transition"
                          title="Remove Item"
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Operator Notes Field */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-gray-700">
                Store Notes to Customer (Optional)
              </label>
              <textarea
                rows={2}
                placeholder="Add replacement notes, delivery timings, or instructions for customer..."
                value={operatorNotes}
                disabled={!canEditQuotation || submitting}
                onChange={(e) => setOperatorNotes(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
              />
            </div>

            {/* Price Breakdown Card */}
            <div className="p-4 rounded-xl bg-gray-50 border border-gray-200 space-y-2 text-xs">
              <div className="flex justify-between text-gray-600">
                <span>Quotation Subtotal</span>
                <span className="font-bold">₹{subtotal.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-gray-600">
                <span>Delivery Fee (₹8/km Route Distance)</span>
                <span className="font-bold">
                  {deliveryFee > 0 ? `₹${deliveryFee.toFixed(2)}` : 'Calculated at Submission'}
                </span>
              </div>
              <div className="pt-2 border-t border-gray-200 flex justify-between text-sm font-black text-[#171717]">
                <span>Total Quoted Amount</span>
                <span className="text-base text-green-700">₹{totalAmount.toFixed(2)}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Modal Actions */}
      <div className="px-4 py-3 sm:px-6 sm:py-4 bg-gray-50 border-t border-gray-200 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 -mx-4 sm:-mx-6 -mb-4 sm:-mb-5 mt-4">
        <span className="text-[11px] sm:text-xs text-gray-500">
          {canEditQuotation
            ? 'Submitting will immediately send this formal quotation to the customer mobile app.'
            : `Quotation is in read-only status: ${slip.status}.`}
        </span>
        <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2 sm:gap-3">
          <Button variant="secondary" onClick={onClose} disabled={submitting} className="w-full sm:w-auto justify-center">
            Close
          </Button>
          {canEditQuotation && onCancelSlip && (
            <Button
              variant="danger"
              onClick={() => onCancelSlip(slip)}
              disabled={submitting}
              className="w-full sm:w-auto justify-center"
            >
              Cancel Slip
            </Button>
          )}
          {canEditQuotation && onDirectConfirm && (
            <Button
              variant="secondary"
              onClick={() => onDirectConfirm(slip)}
              disabled={submitting}
              className="w-full sm:w-auto justify-center"
            >
              Confirm Order Directly
            </Button>
          )}
          {canEditQuotation && (
            <Button
              variant="primary"
              onClick={handleSubmit}
              loading={submitting}
              icon={CheckCircle2}
              className="w-full sm:w-auto justify-center"
            >
              {slip.status === 'quoted' ? 'Update Quotation' : 'Send Quotation to Customer'}
            </Button>
          )}
        </div>
      </div>
    </Modal>
  );
}
