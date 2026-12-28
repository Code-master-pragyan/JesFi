import React, { useEffect, useState } from 'react';
import { Truck, CheckCircle2, AlertCircle, Save } from 'lucide-react';
import Card from '../common/Card';
import Button from '../common/Button';
import { getAdminDeliveryRate, updateAdminDeliveryRate } from '../../api/admin';

const PRESET_FIXED_FEES = [
  { label: 'Free (₹0)', value: 0 },
  { label: '₹10 Fixed', value: 10 },
  { label: '₹20 Fixed', value: 20 },
  { label: '₹30 Fixed', value: 30 },
];

function sanitizeNumericText(raw) {
  return String(raw || '')
    .replace(/[^0-9.]/g, '')
    .replace(/(\..*)\./g, '$1');
}

export default function DeliveryRateSettingsCard() {
  const [feeInput, setFeeInput] = useState('10');
  const [activeFee, setActiveFee] = useState(10);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const res = await getAdminDeliveryRate();
        const fee = Number(res?.data?.defaultFixedFee ?? res?.data?.ratePerKm);
        if (mounted && Number.isFinite(fee)) {
          setActiveFee(fee);
          setFeeInput(String(fee));
        }
      } catch (err) {
        if (mounted) {
          setError(err?.message || 'Failed to load default fixed delivery charge.');
        }
      } finally {
        if (mounted) setLoading(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  const handleSave = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    const cleaned = sanitizeNumericText(feeInput);
    if (cleaned === '' || cleaned === '.') {
      setError('Please enter a valid fixed delivery charge between ₹0 and ₹1000.');
      return;
    }

    const parsed = Number(cleaned);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1000) {
      setError('Please enter a valid fixed delivery charge between ₹0 and ₹1000.');
      return;
    }

    setSaving(true);
    try {
      const res = await updateAdminDeliveryRate(parsed);
      const updated = Number(res?.data?.defaultFixedFee ?? res?.data?.ratePerKm);
      const finalFee = Number.isFinite(updated) ? updated : parsed;
      setActiveFee(finalFee);
      setFeeInput(String(finalFee));
      setSuccess(`Default fixed delivery charge updated to ₹${finalFee}. Every category with per-KM OFF will use ₹${finalFee} immediately.`);
    } catch (err) {
      setError(err?.message || 'Failed to update default fixed delivery charge.');
    } finally {
      setSaving(false);
    }
  };

  const previewFee = Number.isFinite(Number(feeInput)) && feeInput !== '' ? Number(feeInput) : activeFee;

  return (
    <Card
      title="Default Fixed Delivery Charge (₹)"
      subtitle="Flat delivery charge applied to every category where per-KM pricing is turned OFF."
    >
      <form onSubmit={handleSave} className="space-y-4">
        {error && (
          <div className="flex items-start gap-2.5 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">
            <AlertCircle size={16} className="text-rose-600 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {success && (
          <div className="flex items-start gap-2.5 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium">
            <CheckCircle2 size={16} className="text-emerald-600 shrink-0 mt-0.5" />
            <span>{success}</span>
          </div>
        )}

        <div className="flex items-center justify-between p-3.5 rounded-xl bg-slate-50 border border-slate-200">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#FFE500] text-slate-900 flex items-center justify-center">
              <Truck size={20} />
            </div>
            <div>
              <div className="text-xs font-bold text-slate-500 uppercase tracking-wider">Default Fixed Charge</div>
              <div className="text-lg font-black text-slate-900">
                {loading ? 'Loading...' : `₹${activeFee} flat`}
              </div>
            </div>
          </div>
          <div className="text-right">
            <div className="text-[11px] font-semibold text-slate-500">When Category Toggle is OFF</div>
            <div className="text-sm font-extrabold text-slate-900">₹{Math.round(previewFee)}</div>
          </div>
        </div>

        {/* Quick Presets */}
        <div>
          <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-1.5">
            Quick Presets
          </label>
          <div className="flex flex-wrap gap-2">
            {PRESET_FIXED_FEES.map((preset) => {
              const isSelected = Number(feeInput) === preset.value && feeInput !== '';
              return (
                <button
                  key={preset.value}
                  type="button"
                  onClick={() => {
                    setFeeInput(String(preset.value));
                    setError('');
                    setSuccess('');
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition ${
                    isSelected
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-200 hover:border-slate-400'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Custom Fixed Charge Input (text input without spinner arrows) */}
        <div className="flex flex-col sm:flex-row sm:items-end gap-3">
          <div className="flex-1">
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              Custom Fixed Delivery Charge (₹)
            </label>
            <input
              type="text"
              inputMode="decimal"
              value={feeInput}
              onChange={(e) => {
                setFeeInput(sanitizeNumericText(e.target.value));
                setError('');
                setSuccess('');
              }}
              disabled={loading || saving}
              placeholder="e.g. 10"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#FFE500] focus:border-slate-900"
              required
            />
          </div>

          <Button
            type="submit"
            variant="primary"
            loading={saving}
            disabled={loading || saving}
            className="sm:w-auto w-full"
          >
            <Save size={15} className="mr-1.5" />
            Save Fixed Charge
          </Button>
        </div>
      </form>
    </Card>
  );
}
