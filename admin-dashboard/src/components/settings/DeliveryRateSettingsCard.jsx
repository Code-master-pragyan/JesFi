import React, { useEffect, useState } from 'react';
import { Truck, CheckCircle2, AlertCircle, Save } from 'lucide-react';
import Card from '../common/Card';
import Button from '../common/Button';
import { getAdminDeliveryRate, updateAdminDeliveryRate } from '../../api/admin';

const PRESET_RATES = [
  { label: 'Free (₹0/km)', value: 0 },
  { label: 'Offer (₹5/km)', value: 5 },
  { label: 'Standard (₹8/km)', value: 8 },
  { label: 'Peak (₹10/km)', value: 10 },
];

export default function DeliveryRateSettingsCard() {
  const [rateInput, setRateInput] = useState('8');
  const [activeRate, setActiveRate] = useState(8);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const res = await getAdminDeliveryRate();
        const rate = Number(res?.data?.ratePerKm);
        if (mounted && Number.isFinite(rate)) {
          setActiveRate(rate);
          setRateInput(String(rate));
        }
      } catch (err) {
        if (mounted) {
          setError(err?.message || 'Failed to load current delivery rate.');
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

    const parsed = Number(rateInput);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
      setError('Please enter a valid rate between ₹0 and ₹100 per km.');
      return;
    }

    setSaving(true);
    try {
      const res = await updateAdminDeliveryRate(parsed);
      const updated = Number(res?.data?.ratePerKm);
      const finalRate = Number.isFinite(updated) ? updated : parsed;
      setActiveRate(finalRate);
      setRateInput(String(finalRate));
      setSuccess(`Delivery rate updated to ₹${finalRate}/km. All new carts and checkouts will use this rate immediately.`);
    } catch (err) {
      setError(err?.message || 'Failed to update delivery rate.');
    } finally {
      setSaving(false);
    }
  };

  const previewRate = Number.isFinite(Number(rateInput)) && Number(rateInput) >= 0 ? Number(rateInput) : activeRate;

  return (
    <Card
      title="Delivery Fee Rate (₹ per km)"
      subtitle="Dynamically adjust the per-kilometer delivery fee for offers or standard pricing."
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
              <div className="text-xs font-bold text-slate-500 uppercase tracking-wider">Current Active Rate</div>
              <div className="text-lg font-black text-slate-900">
                {loading ? 'Loading...' : `₹${activeRate} / km`}
              </div>
            </div>
          </div>
          <div className="text-right">
            <div className="text-[11px] font-semibold text-slate-500">Example (3 km)</div>
            <div className="text-sm font-extrabold text-slate-900">₹{Math.round(3 * previewRate)}</div>
          </div>
        </div>

        {/* Quick Offer Presets */}
        <div>
          <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-1.5">
            Quick Presets
          </label>
          <div className="flex flex-wrap gap-2">
            {PRESET_RATES.map((preset) => {
              const isSelected = Number(rateInput) === preset.value;
              return (
                <button
                  key={preset.value}
                  type="button"
                  onClick={() => {
                    setRateInput(String(preset.value));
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

        {/* Custom Rate Input */}
        <div className="flex flex-col sm:flex-row sm:items-end gap-3">
          <div className="flex-1">
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              Custom Rate (₹ per km)
            </label>
            <input
              type="number"
              min="0"
              max="100"
              step="0.5"
              value={rateInput}
              onChange={(e) => setRateInput(e.target.value)}
              disabled={loading || saving}
              placeholder="e.g. 5"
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
            Save Rate
          </Button>
        </div>
      </form>
    </Card>
  );
}
