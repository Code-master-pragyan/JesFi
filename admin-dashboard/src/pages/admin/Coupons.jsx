import React, { useEffect, useState } from 'react';
import { Ticket, Plus, Trash2, Sparkles, RefreshCw, AlertCircle, CheckCircle2 } from 'lucide-react';
import { getAdminCoupons, createAdminCoupon, deleteAdminCoupon } from '../../api/admin';

function generateRandomSixCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i += 1) {
    out += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return out;
}

export default function Coupons() {
  const [coupons, setCoupons] = useState([]);
  const [loading, setLoading] = useState(true);
  const [code, setCode] = useState('');
  const [discountAmount, setDiscountAmount] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [feedback, setFeedback] = useState(null);

  const loadCoupons = async () => {
    setLoading(true);
    try {
      const res = await getAdminCoupons();
      setCoupons(Array.isArray(res?.data) ? res.data : []);
    } catch (err) {
      setFeedback({ type: 'error', text: err?.message || 'Failed to load coupon codes.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCoupons();
  }, []);

  const handleCodeChange = (val) => {
    const cleaned = String(val || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
    setCode(cleaned);
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    setFeedback(null);
    if (!/^[A-Z0-9]{6}$/.test(code)) {
      setFeedback({ type: 'error', text: 'Coupon code must be exactly 6 uppercase letters or digits.' });
      return;
    }
    const amt = Number(discountAmount);
    if (!Number.isFinite(amt) || amt < 1) {
      setFeedback({ type: 'error', text: 'Enter a valid discount amount (minimum ₹1).' });
      return;
    }

    setSubmitting(true);
    try {
      const res = await createAdminCoupon({ code, discountAmount: amt });
      setFeedback({ type: 'success', text: res?.message || `Coupon ${code} created!` });
      setCode('');
      setDiscountAmount('');
      await loadCoupons();
    } catch (err) {
      setFeedback({ type: 'error', text: err?.message || 'Failed to create coupon code.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (coupon) => {
    setFeedback(null);
    setDeletingId(coupon.id);
    try {
      const res = await deleteAdminCoupon(coupon.id);
      setFeedback({ type: 'success', text: res?.message || `Coupon ${coupon.code} removed.` });
      setCoupons((prev) => prev.filter((c) => c.id !== coupon.id));
    } catch (err) {
      setFeedback({ type: 'error', text: err?.message || 'Failed to remove coupon.' });
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-6 max-w-5xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black text-[#171717] flex items-center gap-2.5">
            <span className="p-2 rounded-xl bg-[#FFE500] text-[#171717]">
              <Ticket size={22} />
            </span>
            Coupon Codes
          </h1>
          <p className="text-sm text-gray-500 mt-1">
            Create 6-character discount codes for customers (single use per customer account, deducted from final payable total).
          </p>
        </div>

        <button
          type="button"
          onClick={loadCoupons}
          disabled={loading}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white border border-gray-200 text-xs font-bold text-gray-700 hover:bg-gray-50"
        >
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          Refresh
        </button>
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-xl flex items-center gap-2.5 text-sm font-semibold ${
            feedback.type === 'success'
              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
              : 'bg-red-50 text-red-700 border border-red-200'
          }`}
        >
          {feedback.type === 'success' ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Create Coupon Card */}
      <form onSubmit={handleCreate} className="bg-white rounded-2xl border border-gray-200 p-5 space-y-4">
        <h2 className="text-sm font-extrabold text-[#171717] uppercase tracking-wider">
          Create New 6-Character Coupon
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
          <div>
            <label className="block text-xs font-bold text-gray-600 mb-1.5">
              6-Char Code (Uppercase) *
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={code}
                onChange={(e) => handleCodeChange(e.target.value)}
                placeholder="e.g. SAVE50"
                maxLength={6}
                className="flex-1 px-3.5 py-2.5 rounded-xl border border-gray-300 text-sm font-black tracking-widest uppercase focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
              />
              <button
                type="button"
                onClick={() => setCode(generateRandomSixCode())}
                title="Generate Random 6-Char Code"
                className="px-3 py-2.5 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-bold inline-flex items-center gap-1"
              >
                <Sparkles size={14} />
                Auto
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-gray-600 mb-1.5">
              Discount Amount (₹) *
            </label>
            <input
              type="number"
              min="1"
              step="1"
              value={discountAmount}
              onChange={(e) => setDiscountAmount(e.target.value)}
              placeholder="e.g. 50"
              className="w-full px-3.5 py-2.5 rounded-xl border border-gray-300 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
            />
          </div>

          <div>
            <button
              type="submit"
              disabled={submitting}
              className="w-full px-4 py-2.5 rounded-xl bg-[#FFE500] hover:bg-[#f5dc00] text-[#171717] text-sm font-extrabold inline-flex items-center justify-center gap-2 disabled:opacity-60"
            >
              <Plus size={16} />
              {submitting ? 'Creating...' : 'Create Coupon'}
            </button>
          </div>
        </div>
      </form>

      {/* Active Coupons List */}
      <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
        <div className="px-5 py-3.5 bg-gray-50 border-b border-gray-200 flex items-center justify-between">
          <h2 className="text-xs font-extrabold text-gray-700 uppercase tracking-wider">
            Active Coupon Codes ({coupons.length})
          </h2>
          <span className="text-xs text-gray-500">Removing a coupon immediately disables it in Checkout</span>
        </div>

        {loading ? (
          <div className="p-8 text-center text-sm text-gray-500">Loading coupons...</div>
        ) : coupons.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <Ticket size={32} className="mx-auto text-gray-300" />
            <p className="text-sm font-bold text-gray-700">No active coupon codes yet</p>
            <p className="text-xs text-gray-500">Create a 6-character code above to offer flat order discounts.</p>
          </div>
        ) : (
          <div className="divide-y divide-gray-100">
            {coupons.map((c) => (
              <div key={c.id} className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 hover:bg-gray-50/60">
                <div className="flex items-center gap-4">
                  <span className="px-3 py-1.5 rounded-lg bg-[#FFF5B8] border border-[#FFE500] text-sm font-black tracking-widest text-[#171717]">
                    {c.code}
                  </span>
                  <div>
                    <p className="text-sm font-extrabold text-[#171717]">
                      ₹{c.discountAmount} OFF <span className="text-xs font-semibold text-gray-500">(incl. delivery)</span>
                    </p>
                    <p className="text-xs text-gray-500">
                      Used by <strong>{c.usageCount || 0}</strong> {c.usageCount === 1 ? 'customer' : 'customers'}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={deletingId === c.id}
                  onClick={() => handleDelete(c)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 text-xs font-bold disabled:opacity-50"
                >
                  <Trash2 size={14} />
                  {deletingId === c.id ? 'Removing...' : 'Remove'}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
