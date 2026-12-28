import React, { useEffect, useState } from 'react';
import { Tags, CheckCircle2, AlertCircle, Save } from 'lucide-react';
import Card from '../common/Card';
import Button from '../common/Button';
import { JESFI_CATEGORIES } from '../../constants/categories';
import { getAdminCategoryDeliveryFees, updateAdminCategoryDeliveryFees } from '../../api/admin';

function buildInitialFeesState() {
  const map = {};
  for (const cat of JESFI_CATEGORIES) {
    map[cat] = { enabled: false, fixedFee: '0' };
  }
  return map;
}

function sanitizeNumericText(raw) {
  return String(raw || '')
    .replace(/[^0-9.]/g, '')
    .replace(/(\..*)\./g, '$1');
}

export default function CategoryFixedDeliveryCard() {
  const [categories, setCategories] = useState(JESFI_CATEGORIES);
  const [fees, setFees] = useState(buildInitialFeesState);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const res = await getAdminCategoryDeliveryFees();
        const serverCats = Array.isArray(res?.data?.categories) && res.data.categories.length > 0
          ? res.data.categories
          : JESFI_CATEGORIES;
        const serverFees = res?.data?.fees || {};
        if (mounted) {
          setCategories(serverCats);
          const next = {};
          for (const cat of serverCats) {
            const entry = serverFees[cat];
            next[cat] = {
              enabled: Boolean(entry?.enabled),
              fixedFee: entry?.fixedFee !== undefined && entry?.fixedFee !== null ? String(entry.fixedFee) : '0'
            };
          }
          setFees(next);
        }
      } catch (err) {
        if (mounted) {
          setError(err?.message || 'Failed to load category delivery settings.');
        }
      } finally {
        if (mounted) setLoading(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  const handleToggle = (category, enabled) => {
    setError('');
    setSuccess('');
    setFees((prev) => ({
      ...prev,
      [category]: {
        enabled,
        fixedFee: prev[category]?.fixedFee ?? '0'
      }
    }));
  };

  const handlePriceChange = (category, rawValue) => {
    setError('');
    setSuccess('');
    const cleaned = sanitizeNumericText(rawValue);
    setFees((prev) => ({
      ...prev,
      [category]: {
        enabled: prev[category]?.enabled ?? true,
        fixedFee: cleaned
      }
    }));
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    const payload = {};
    for (const cat of categories) {
      const entry = fees[cat] || { enabled: false, fixedFee: '0' };
      const cleaned = sanitizeNumericText(entry.fixedFee);
      if (entry.enabled && (cleaned === '' || cleaned === '.')) {
        setError(`Please enter a valid number for "${cat}".`);
        return;
      }
      const num = Number(cleaned === '' ? 0 : cleaned);
      if (entry.enabled && (!Number.isFinite(num) || num < 0 || num > 1000)) {
        const unitLabel = cat === 'Others' ? 'Fixed delivery fee' : 'Per-KM rate';
        setError(`${unitLabel} for "${cat}" must be between ₹0 and ₹1000.`);
        return;
      }
      payload[cat] = {
        enabled: Boolean(entry.enabled),
        fixedFee: Number.isFinite(num) && num >= 0 ? Math.round(num * 100) / 100 : 0
      };
    }

    setSaving(true);
    try {
      const res = await updateAdminCategoryDeliveryFees(payload);
      const savedFees = res?.data?.fees || payload;
      const synced = {};
      for (const cat of categories) {
        const entry = savedFees[cat] || payload[cat];
        synced[cat] = {
          enabled: Boolean(entry?.enabled),
          fixedFee: String(entry?.fixedFee ?? 0)
        };
      }
      setFees(synced);
      setSuccess('Category delivery settings saved. All apps, carts, checkouts, and Razorpay totals will reflect this immediately.');
    } catch (err) {
      setError(err?.message || 'Failed to save category delivery settings.');
    } finally {
      setSaving(false);
    }
  };

  const activeCount = categories.filter((c) => fees[c]?.enabled).length;

  return (
    <Card
      title="Category Delivery Pricing (Per-KM / Godown Fixed)"
      subtitle="Turn ON to charge ₹ per km for standard categories, or a fixed ₹ amount for Others (Godown). OFF uses the Default Fixed Charge above."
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
            <div className="w-10 h-10 rounded-xl bg-[#FFE500] text-slate-900 flex items-center justify-center shrink-0">
              <Tags size={20} />
            </div>
            <div>
              <div className="text-xs font-bold text-slate-500 uppercase tracking-wider">Category Overrides Active</div>
              <div className="text-sm font-black text-slate-900">
                {loading ? 'Loading...' : `${activeCount} of ${categories.length} categories enabled`}
              </div>
            </div>
          </div>
          <span className="text-[11px] font-semibold text-slate-500 hidden sm:inline">
            OFF = Default Fixed Charge
          </span>
        </div>

        <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden bg-white">
          {categories.map((cat) => {
            const entry = fees[cat] || { enabled: false, fixedFee: '0' };
            const isEnabled = Boolean(entry.enabled);
            const isOthers = cat === 'Others';

            return (
              <div
                key={cat}
                className={`p-3 sm:px-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition ${
                  isEnabled ? 'bg-amber-50/40' : 'bg-white'
                }`}
              >
                <div className="flex items-center justify-between sm:justify-start gap-2.5 min-w-0">
                  <span className="text-sm font-bold text-slate-900 truncate">{cat}</span>
                  {isOthers && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-slate-900 text-[#FFE500] uppercase tracking-wide shrink-0">
                      Godown Fixed
                    </span>
                  )}
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                      isEnabled
                        ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                        : 'bg-slate-100 text-slate-500 border border-slate-200'
                    }`}
                  >
                    {isEnabled
                      ? (isOthers ? `Fixed ₹${entry.fixedFee || 0}` : `₹${entry.fixedFee || 0} / km`)
                      : 'Default Fixed'}
                  </span>
                </div>

                <div className="flex items-center gap-2.5 justify-between sm:justify-end">
                  {isEnabled && (
                    <div className="flex items-center rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 focus-within:border-slate-900 focus-within:ring-1 focus-within:ring-slate-900 w-32">
                      <span className="text-xs font-extrabold text-slate-500 mr-1">₹</span>
                      <input
                        type="text"
                        inputMode="decimal"
                        disabled={loading || saving}
                        value={entry.fixedFee}
                        onChange={(e) => handlePriceChange(cat, e.target.value)}
                        placeholder="0"
                        aria-label={isOthers ? `Fixed delivery price for ${cat}` : `Per km delivery rate for ${cat}`}
                        className="w-full text-xs font-bold text-slate-900 bg-transparent outline-none"
                      />
                      {!isOthers && (
                        <span className="text-[11px] font-bold text-slate-400 ml-1 shrink-0">/km</span>
                      )}
                    </div>
                  )}

                  <div
                    className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 shrink-0"
                    role="group"
                    aria-label={`${cat} delivery pricing toggle`}
                  >
                    <button
                      type="button"
                      disabled={loading || saving}
                      onClick={() => handleToggle(cat, false)}
                      className={`px-3 py-1 rounded-md text-xs font-extrabold transition ${
                        !isEnabled
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      OFF
                    </button>
                    <button
                      type="button"
                      disabled={loading || saving}
                      onClick={() => handleToggle(cat, true)}
                      className={`px-3 py-1 rounded-md text-xs font-extrabold transition ${
                        isEnabled
                          ? 'bg-emerald-600 text-white shadow-xs'
                          : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      ON
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <div className="pt-1 flex justify-end">
          <Button
            type="submit"
            variant="primary"
            size="sm"
            loading={saving}
            disabled={loading || saving}
            icon={Save}
            className="w-full sm:w-auto bg-[#FFE500] hover:bg-[#FFE500]/90 text-slate-950 font-black shadow-xs"
          >
            Save Category Delivery Settings
          </Button>
        </div>
      </form>
    </Card>
  );
}
