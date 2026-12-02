import React, { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import { getMyShopProfile, updateShopSettings, updateShopOperatingStatus } from '../../api/shops';

import PageHeader from '../../components/common/PageHeader';
import Card from '../../components/common/Card';
import Badge from '../../components/common/Badge';
import Button from '../../components/common/Button';

import {
  Store,
  Clock,
  Phone,
  MapPin,
  Save,
  CheckCircle2,
  AlertCircle,
  Power,
  ShieldCheck,
  Building,
  HelpCircle,
  X
} from 'lucide-react';

export default function ShopSettings() {
  const { user, refreshUser } = useAuth();

  const [shop, setShop] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [togglingStatus, setTogglingStatus] = useState(false);
  const [error, setError] = useState(null);
  const [successMessage, setSuccessMessage] = useState(null);

  // Editable Form Fields
  const [formData, setFormData] = useState({
    name: '',
    phone: '',
    address: '',
    description: '',
    logo: '',
    opensAt: '08:00',
    closesAt: '21:00'
  });

  useEffect(() => {
    let isMounted = true;
    async function loadShop() {
      setLoading(true);
      setError(null);
      try {
        const res = await getMyShopProfile();
        if (isMounted && res && res.data) {
          setShop(res.data);
          setFormData({
            name: res.data.name || '',
            phone: res.data.phone || '',
            address: res.data.address || '',
            description: res.data.description || '',
            logo: res.data.logo || '',
            opensAt: res.data.operatingHours?.opensAt || '08:00',
            closesAt: res.data.operatingHours?.closesAt || '21:00'
          });
        }
      } catch (err) {
        if (isMounted) setError(err.message || 'Failed to load shop settings.');
      } finally {
        if (isMounted) setLoading(false);
      }
    }
    loadShop();
    return () => { isMounted = false; };
  }, []);

  // Toggle Open/Closed Status
  const handleToggleOperatingStatus = async () => {
    if (!shop) return;
    const newStatus = !shop.isAcceptingOrders;
    setTogglingStatus(true);
    setError(null);
    try {
      const res = await updateShopOperatingStatus(newStatus);
      setShop((prev) => ({ ...prev, isAcceptingOrders: newStatus }));
      setSuccessMessage(res.message || `Store is now ${newStatus ? 'open' : 'closed'}.`);
      if (refreshUser) refreshUser();
    } catch (err) {
      setError(err.message || 'Failed to update store status.');
    } finally {
      setTogglingStatus(false);
    }
  };

  // Save Settings
  const handleSave = async (e) => {
    e.preventDefault();
    if (!formData.name.trim()) {
      setError('Shop name is required.');
      return;
    }
    if (!formData.phone.trim()) {
      setError('Contact phone is required.');
      return;
    }
    if (!formData.address.trim()) {
      setError('Physical address is required.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const payload = {
        name: formData.name.trim(),
        phone: formData.phone.trim(),
        address: formData.address.trim(),
        description: formData.description.trim(),
        logo: formData.logo.trim(),
        operatingHours: {
          opensAt: formData.opensAt.trim(),
          closesAt: formData.closesAt.trim()
        }
      };

      const res = await updateShopSettings(payload);
      if (res && res.data) {
        setShop(res.data);
        setSuccessMessage('Store settings updated successfully.');
        if (refreshUser) refreshUser();
      }
    } catch (err) {
      setError(err.message || 'Failed to save settings.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="h-20 bg-gray-100 rounded-2xl" />
        <div className="h-64 bg-gray-100 rounded-2xl" />
      </div>
    );
  }

  const isAccepting = shop?.isAcceptingOrders !== false;
  const townName = shop?.town?.name || user?.town?.name || 'Assigned Town Hub';

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      {/* Toast Feedback */}
      {successMessage && (
        <div className="p-4 rounded-xl bg-green-50 border border-green-200 text-xs font-bold text-green-900 flex items-center justify-between animate-in fade-in duration-200">
          <div className="flex items-center gap-2">
            <CheckCircle2 size={16} className="text-green-600" />
            <span>{successMessage}</span>
          </div>
          <button onClick={() => setSuccessMessage(null)} className="opacity-70 hover:opacity-100">
            <X size={14} />
          </button>
        </div>
      )}

      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-xs font-bold text-[#E52222] flex items-center justify-between animate-in fade-in duration-200">
          <div className="flex items-center gap-2">
            <AlertCircle size={16} className="text-red-600" />
            <span>{error}</span>
          </div>
          <button onClick={() => setError(null)} className="opacity-70 hover:opacity-100">
            <X size={14} />
          </button>
        </div>
      )}

      {/* Header */}
      <PageHeader
        title={`${townName} Location & Hub Operations`}
        subtitle={`Town profile parameters, operating controls, and outlet configuration for ${townName}`}
        badge={
          <Badge variant={isAccepting ? 'success' : 'danger'}>
            <span className="flex items-center gap-1.5">
              <span className={`w-2 h-2 rounded-full ${isAccepting ? 'bg-green-500 animate-pulse' : 'bg-red-500'}`} />
              {isAccepting ? 'Town Hub Active' : 'Town Hub Paused'}
            </span>
          </Badge>
        }
      />

      {/* Town Location Manager Governance Card */}
      <Card className="p-6 bg-slate-900 text-white border border-slate-800 rounded-2xl">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full bg-[#FFE500] text-[#171717] text-[11px] font-black uppercase tracking-wider">
                Town Location Manager
              </span>
              <span className="text-xs text-slate-400 font-medium">
                Autonomous Town Jurisdiction
              </span>
            </div>
            <h3 className="text-lg font-black tracking-tight mt-1">{user?.name || 'Location Manager'}</h3>
            <p className="text-xs text-slate-400">
              Directly responsible for all stores, products, orders, and rider dispatches within {townName} (Strict 20km delivery radius).
            </p>
          </div>
          <div className="text-right">
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">Assigned Town</span>
            <span className="text-sm font-black text-[#FFE500]">{townName}</span>
          </div>
        </div>
      </Card>

      {/* Operating Status Control Banner */}
      <Card className="p-6 bg-white border border-gray-200">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <h3 className="text-base font-extrabold text-[#171717]">Town Hub Operating Status</h3>
              <Badge variant={isAccepting ? 'success' : 'danger'}>
                {isAccepting ? 'Open & Dispatching' : 'Paused'}
              </Badge>
            </div>
            <p className="text-xs text-gray-600 max-w-xl">
              {isAccepting
                ? `Stores in ${townName} are actively discoverable on the mobile app and customer orders can be placed.`
                : `Store orders in ${townName} are temporarily paused. Existing orders remain manageable, but checkout is blocked.`}
            </p>
          </div>

          <Button
            variant={isAccepting ? 'danger' : 'primary'}
            size="md"
            icon={Power}
            loading={togglingStatus}
            onClick={handleToggleOperatingStatus}
          >
            {isAccepting ? 'Pause Town Orders' : 'Activate Town Orders'}
          </Button>
        </div>
      </Card>

      {/* Settings Form */}
      <form onSubmit={handleSave} className="space-y-6">
        {/* Basic Store Info */}
        <Card className="p-6 space-y-4 bg-white border border-gray-200">
          <h3 className="text-sm font-extrabold text-[#171717] uppercase tracking-wider flex items-center gap-2 pb-3 border-b border-gray-100">
            <Store size={16} /> Commercial Hub Profile & Operations
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-gray-700">Town Hub / Commercial Office Name</label>
              <input
                type="text"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                required
                className="w-full px-3.5 py-2 text-xs font-medium border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-gray-700">Hub Contact Phone Number</label>
              <input
                type="text"
                value={formData.phone}
                onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                required
                className="w-full px-3.5 py-2 text-xs font-medium border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-bold text-gray-700">Commercial Hub Office Address</label>
            <input
              type="text"
              value={formData.address}
              onChange={(e) => setFormData({ ...formData, address: e.target.value })}
              required
              className="w-full px-3.5 py-2 text-xs font-medium border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-bold text-gray-700">Hub Territory Description</label>
            <textarea
              rows={2}
              value={formData.description}
              onChange={(e) => setFormData({ ...formData, description: e.target.value })}
              placeholder="Fresh grocery, daily dairy, and packaged goods delivered in Darrang district, Assam..."
              className="w-full px-3.5 py-2 text-xs font-medium border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
            />
          </div>
        </Card>

        {/* Operating Hours */}
        <Card className="p-6 space-y-4 bg-white border border-gray-200">
          <h3 className="text-sm font-extrabold text-[#171717] uppercase tracking-wider flex items-center gap-2 pb-3 border-b border-gray-100">
            <Clock size={16} /> Daily Operating Hours
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-gray-700">Opening Time</label>
              <input
                type="time"
                value={formData.opensAt}
                onChange={(e) => setFormData({ ...formData, opensAt: e.target.value })}
                required
                className="w-full px-3.5 py-2 text-xs font-bold border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-gray-700">Closing Time</label>
              <input
                type="time"
                value={formData.closesAt}
                onChange={(e) => setFormData({ ...formData, closesAt: e.target.value })}
                required
                className="w-full px-3.5 py-2 text-xs font-bold border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
              />
            </div>
          </div>
        </Card>

        {/* Protected Super Admin Parameters (Read-Only) */}
        <Card className="p-6 space-y-4 bg-gray-50/70 border border-gray-200">
          <div className="flex items-center justify-between pb-3 border-b border-gray-200">
            <h3 className="text-sm font-extrabold text-[#171717] uppercase tracking-wider flex items-center gap-2">
              <ShieldCheck size={16} className="text-blue-600" /> Platform & District Parameters (Super Admin Governed)
            </h3>
            <span className="text-[11px] font-bold text-gray-500">Read-Only</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
            <div>
              <span className="text-gray-500 block">Designated Town</span>
              <span className="font-extrabold text-sm text-[#171717]">{townName}</span>
            </div>
            <div>
              <span className="text-gray-500 block">Shop Category</span>
              <span className="font-extrabold text-sm text-[#171717]">{shop?.category || 'Grocery'}</span>
            </div>
            <div>
              <span className="text-gray-500 block">Platform Commission Rate</span>
              <span className="font-extrabold text-sm text-[#171717]">{shop?.commissionRate || 10}%</span>
            </div>
          </div>
          <p className="text-[11px] text-gray-500 italic">
            Town assignment, category classification, and platform commission rates are centrally configured by Super Admin platform management.
          </p>
        </Card>

        {/* Submit Actions */}
        <div className="flex justify-end gap-3 pt-2">
          <Button
            type="submit"
            variant="primary"
            size="md"
            icon={Save}
            loading={saving}
            className="w-full sm:w-auto justify-center"
          >
            Save Changes
          </Button>
        </div>
      </form>
    </div>
  );
}
