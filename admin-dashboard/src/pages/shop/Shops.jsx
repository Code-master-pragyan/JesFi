import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import socketService from '../../api/socket';
import {
  getLocationTown,
  getLocationShops,
  createLocationShop,
  updateLocationShop,
  deleteLocationShop
} from '../../api/shops';
import PageHeader from '../../components/common/PageHeader';
import Card from '../../components/common/Card';
import Badge from '../../components/common/Badge';
import Button from '../../components/common/Button';
import Modal from '../../components/common/Modal';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import ShopImageUploader from '../../components/shops/ShopImageUploader';
import {
  Store,
  Plus,
  Search,
  Filter,
  RefreshCw,
  Edit2,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Phone,
  MapPin,
  Clock,
  Package,
  ShoppingBag,
  Power,
  ExternalLink,
  ChevronRight,
  SlidersHorizontal,
  Building2,
  Compass,
  FileText
} from 'lucide-react';
import { geocodeAddress, reverseGeocode } from '../../api/geocoding';
import { JESFI_CATEGORIES } from '../../constants/categories';
import ShopLocationPickerMap from '../../components/shops/ShopLocationPickerMap';

const CATEGORIES = JESFI_CATEGORIES;

export default function ShopShops() {
  const { user, town, shop, token, isAuthenticated } = useAuth();
  const navigate = useNavigate();

  const [townData, setTownData] = useState(null);
  const [shops, setShops] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState({ type: '', message: '' });

  // Filters
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('all');

  // Modal State
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [editingShop, setEditingShop] = useState(null);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [shopToDelete, setShopToDelete] = useState(null);

  // Form State
  const [formData, setFormData] = useState({
    name: '',
    category: 'Grocery',
    phone: '',
    shopkeeperName: '',
    shopkeeperEmail: '',
    shopkeeperPhone: '',
    address: '',
    description: '',
    notes: '',
    opensAt: '08:00',
    closesAt: '21:00',
    commissionRate: 10,
    lat: '',
    lng: '',
    image: ''
  });
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [actionLoadingId, setActionLoadingId] = useState(null);
  const [geocodingShop, setGeocodingShop] = useState(false);
  const [shopCoords, setShopCoords] = useState(null);
  const [showManualCoords, setShowManualCoords] = useState(false);

  const townName = townData?.name || town?.name || shop?.town?.name || 'Assigned Town';
  const districtName = townData?.district || town?.district || '';

  const fetchShops = useCallback(async (isSilent = false) => {
    if (!isSilent) setLoading(true);
    setError('');
    try {
      const [townRes, shopsRes] = await Promise.all([
        getLocationTown().catch(() => ({ data: null })),
        getLocationShops()
      ]);

      if (townRes && townRes.data) {
        setTownData(townRes.data.town || townRes.data);
      }
      if (shopsRes && shopsRes.data) {
        setShops(shopsRes.data);
      }
    } catch (err) {
      setError(err.message || 'Failed to load town shops.');
    } finally {
      if (!isSilent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchShops();
  }, [fetchShops]);

  useEffect(() => {
    if (!isAuthenticated) return;
    socketService.connect(token, isAuthenticated);

    const unsubShopStatus = socketService.on('shop:status_changed', (payload) => {
      if (!payload || typeof payload.isAcceptingOrders !== 'boolean') return;
      setShops((prev) =>
        prev.map((s) => {
          const id = String(s._id || s.id || '');
          if (payload.shopId && id !== String(payload.shopId)) return s;
          return {
            ...s,
            isAcceptingOrders: payload.isAcceptingOrders,
            ...(payload.isActive !== undefined ? { isActive: payload.isActive } : {})
          };
        })
      );
    });

    return () => {
      unsubShopStatus();
    };
  }, [token, isAuthenticated]);

  // Auto-dismiss toast
  useEffect(() => {
    if (feedback.message) {
      const timer = setTimeout(() => setFeedback({ type: '', message: '' }), 4000);
      return () => clearTimeout(timer);
    }
  }, [feedback]);

  const openCreateModal = () => {
    setFormData({
      name: '',
      category: 'Grocery',
      phone: '',
      shopkeeperName: '',
      shopkeeperEmail: '',
      shopkeeperPhone: '',
      address: '',
      description: '',
      notes: '',
      opensAt: '08:00',
      closesAt: '21:00',
      commissionRate: 10,
      lat: '',
      lng: '',
      image: ''
    });
    setShopCoords(null);
    setShowManualCoords(false);
    setFormError('');
    setIsAddOpen(true);
  };

  const openEditModal = (targetShop) => {
    setEditingShop(targetShop);
    const coords = targetShop.location?.coordinates;
    const hasValidCoords = Array.isArray(coords) && coords.length === 2 && Number.isFinite(coords[0]) && Number.isFinite(coords[1]);

    setFormData({
      name: targetShop.name || '',
      category: targetShop.category || 'Grocery',
      phone: targetShop.phone || '',
      shopkeeperName: targetShop.shopkeeperName || '',
      shopkeeperEmail: targetShop.shopkeeperEmail || '',
      shopkeeperPhone: targetShop.shopkeeperPhone || targetShop.phone || '',
      address: targetShop.address || '',
      description: targetShop.description || '',
      notes: targetShop.notes || '',
      opensAt: targetShop.operatingHours?.opensAt || '08:00',
      closesAt: targetShop.operatingHours?.closesAt || '21:00',
      commissionRate: targetShop.commissionRate !== undefined ? targetShop.commissionRate : 10,
      lat: hasValidCoords ? String(coords[1]) : '',
      lng: hasValidCoords ? String(coords[0]) : '',
      image: targetShop.image || targetShop.logo || ''
    });
    if (hasValidCoords) {
      setShopCoords({ lat: coords[1], lng: coords[0] });
    } else {
      setShopCoords(null);
    }
    setShowManualCoords(false);
    setFormError('');
    setIsEditOpen(true);
  };

  const handleGeocodeShopAddress = async () => {
    if (!formData.address.trim()) {
      setFormError('Please enter physical store address before calculating location.');
      return;
    }
    setGeocodingShop(true);
    setFormError('');
    try {
      const res = await geocodeAddress(formData.address.trim(), districtName || townName);
      if (res && res.success && res.data) {
        setShopCoords(res.data);
        setFormData(prev => ({
          ...prev,
          lat: String(res.data.lat),
          lng: String(res.data.lng)
        }));
      } else {
        setFormError('Could not geocode store address. Please specify street, area, or landmark.');
      }
    } catch (err) {
      setFormError(err.message || 'Geocoding failed for store address.');
    } finally {
      setGeocodingShop(false);
    }
  };

  const handleSaveShop = async (e) => {
    e.preventDefault();
    setFormError('');

    if (!formData.name.trim()) {
      setFormError('Shop name is required.');
      return;
    }
    if (!formData.address.trim()) {
      setFormError('Physical store address is required.');
      return;
    }
    if (!formData.phone.trim()) {
      setFormError('Contact phone number is required.');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        name: formData.name.trim(),
        category: formData.category,
        address: formData.address.trim(),
        phone: formData.phone.trim(),
        shopkeeperName: formData.shopkeeperName.trim(),
        shopkeeperEmail: formData.shopkeeperEmail.trim(),
        shopkeeperPhone: (formData.shopkeeperPhone || formData.phone).trim(),
        description: formData.description.trim(),
        notes: formData.notes.trim(),
        operatingHours: {
          opensAt: formData.opensAt || '08:00',
          closesAt: formData.closesAt || '21:00'
        },
        commissionRate:
          formData.commissionRate !== '' && formData.commissionRate !== undefined && !isNaN(Number(formData.commissionRate))
            ? Number(formData.commissionRate)
            : 10,
        image: formData.image || '',
        logo: formData.image || ''
      };

      if (formData.lat && formData.lng) {
        payload.location = {
          type: 'Point',
          coordinates: [parseFloat(formData.lng), parseFloat(formData.lat)]
        };
      }

      if (editingShop) {
        await updateLocationShop(editingShop._id || editingShop.id, payload);
        setFeedback({ type: 'success', message: `Shop "${formData.name}" updated successfully.` });
        setIsEditOpen(false);
      } else {
        await createLocationShop(payload);
        setFeedback({ type: 'success', message: `New shop "${formData.name}" added to ${townName} successfully.` });
        setIsAddOpen(false);
      }
      await fetchShops(true);
    } catch (err) {
      setFormError(err.message || 'Failed to save shop details.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleShopStatus = async (targetShop) => {
    const sId = targetShop._id || targetShop.id;
    if (actionLoadingId) return;
    setActionLoadingId(sId);
    const currentlyOpen = targetShop.isActive !== false && targetShop.isAcceptingOrders !== false;
    const nextOpen = !currentlyOpen;
    try {
      await updateLocationShop(sId, {
        isActive: true,
        isAcceptingOrders: nextOpen
      });
      setFeedback({
        type: 'success',
        message: `Shop "${targetShop.name}" is now ${nextOpen ? 'OPEN' : 'CLOSED'} in the customer app.`
      });
      await fetchShops(true);
    } catch (err) {
      setFeedback({ type: 'error', message: err.message || 'Failed to update shop open/close status.' });
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleToggleOrders = async (targetShop) => {
    const sId = targetShop._id || targetShop.id;
    if (actionLoadingId) return;
    setActionLoadingId(sId);
    try {
      const newStatus = targetShop.isAcceptingOrders === false;
      await updateLocationShop(sId, { isAcceptingOrders: newStatus });
      setShops(prev => prev.map(s => (s._id === sId ? { ...s, isAcceptingOrders: newStatus } : s)));
      setFeedback({
        type: 'success',
        message: `Shop "${targetShop.name}" is now ${newStatus ? 'accepting orders' : 'paused'}.`
      });
    } catch (err) {
      alert(err.message || 'Failed to update shop operating status.');
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleDeleteShop = async () => {
    if (!shopToDelete) return;
    const sId = shopToDelete._id || shopToDelete.id;
    setSubmitting(true);
    try {
      await deleteLocationShop(sId);
      setFeedback({ type: 'success', message: `Shop "${shopToDelete.name}" deactivated successfully.` });
      setIsDeleteOpen(false);
      setShopToDelete(null);
      await fetchShops(true);
    } catch (err) {
      alert(err.message || 'Failed to deactivate shop.');
    } finally {
      setSubmitting(false);
    }
  };

  // Filtered Shops
  const filteredShops = shops.filter(s => {
    const matchesSearch = !search ||
      s.name?.toLowerCase().includes(search.toLowerCase()) ||
      s.address?.toLowerCase().includes(search.toLowerCase()) ||
      s.phone?.includes(search);
    const matchesCategory = categoryFilter === 'All' || s.category === categoryFilter;
    const matchesStatus = statusFilter === 'all'
      ? true
      : statusFilter === 'active'
      ? s.isActive !== false
      : s.isActive === false;
    return matchesSearch && matchesCategory && matchesStatus;
  });

  const totalShops = shops.length;
  const activeShops = shops.filter(s => s.isActive !== false).length;
  const acceptingShops = shops.filter(s => s.isAcceptingOrders !== false).length;
  const totalProducts = shops.reduce((acc, s) => acc + (s.productCount || 0), 0);

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <PageHeader
        title={`${townName} Shops & Outlets`}
        subtitle={`Town Location Manager Console · ${districtName} · Manage all local stores, products, and inventory`}
        action={
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => fetchShops(false)}
              disabled={loading}
              className="flex items-center gap-1.5"
            >
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
              Refresh
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={openCreateModal}
              className="flex items-center gap-1.5 bg-[#FFE500] hover:bg-[#F2DA00] text-[#171717] font-bold"
            >
              <Plus size={16} />
              Add Shop in {townName}
            </Button>
          </div>
        }
      />

      {/* Toast Feedback */}
      {feedback.message && (
        <div
          className={`p-4 rounded-xl flex items-center justify-between text-sm font-semibold transition-all ${
            feedback.type === 'success'
              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
              : 'bg-red-50 text-red-800 border border-red-200'
          }`}
        >
          <div className="flex items-center gap-2.5">
            {feedback.type === 'success' ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />}
            <span>{feedback.message}</span>
          </div>
          <button
            onClick={() => setFeedback({ type: '', message: '' })}
            className="text-gray-400 hover:text-gray-600 font-bold"
          >
            ✕
          </button>
        </div>
      )}

      {/* Town Context Banner */}
      <div className="bg-gradient-to-r from-[#171717] to-zinc-800 text-white rounded-2xl p-5 shadow-sm border border-zinc-700 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-xl bg-[#FFE500] flex items-center justify-center text-[#171717] font-black shrink-0">
            <Building2 size={24} />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-black text-white">{townName} Commercial Hub</h2>
              <span className="text-[10px] uppercase tracking-wider bg-emerald-500/20 text-emerald-300 px-2 py-0.5 rounded-full font-bold border border-emerald-500/30">
                1 Location = 1 Manager
              </span>
            </div>
            <p className="text-xs text-gray-300 mt-0.5">
              You are the designated Town Manager. You manage all merchant outlets, inventory catalogs, and local dispatch in this territory.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 w-full sm:w-auto shrink-0">
          <Button
            variant="primary"
            size="sm"
            onClick={() => navigate('/shop/products')}
            className="flex-1 sm:flex-initial text-xs text-[#171717] font-extrabold bg-[#FFE500] hover:bg-[#ebd300] shadow-sm text-center justify-center"
          >
            View Town Products
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => navigate('/shop/orders')}
            className="flex-1 sm:flex-initial text-xs text-[#171717] font-extrabold bg-[#FFE500] hover:bg-[#ebd300] shadow-sm text-center justify-center"
          >
            View Town Orders
          </Button>
        </div>
      </div>

      {/* Metrics Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="p-4 bg-white border border-[#E5E7EB] rounded-xl shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase text-gray-500">Total Town Shops</span>
            <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
              <Store size={16} />
            </div>
          </div>
          <div className="text-2xl font-black text-[#171717] mt-2">{totalShops}</div>
          <div className="text-[11px] text-gray-500 mt-1">Registered in {townName}</div>
        </Card>

        <Card className="p-4 bg-white border border-[#E5E7EB] rounded-xl shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase text-gray-500">Active Stores</span>
            <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <CheckCircle2 size={16} />
            </div>
          </div>
          <div className="text-2xl font-black text-emerald-600 mt-2">{activeShops}</div>
          <div className="text-[11px] text-gray-500 mt-1">Live customer discovery</div>
        </Card>

        <Card className="p-4 bg-white border border-[#E5E7EB] rounded-xl shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase text-gray-500">Accepting Orders</span>
            <div className="w-8 h-8 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center">
              <Power size={16} />
            </div>
          </div>
          <div className="text-2xl font-black text-amber-600 mt-2">{acceptingShops}</div>
          <div className="text-[11px] text-gray-500 mt-1">Order queue enabled</div>
        </Card>

        <Card className="p-4 bg-white border border-[#E5E7EB] rounded-xl shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase text-gray-500">Active Products</span>
            <div className="w-8 h-8 rounded-lg bg-purple-50 text-purple-600 flex items-center justify-center">
              <Package size={16} />
            </div>
          </div>
          <div className="text-2xl font-black text-purple-600 mt-2">{totalProducts}</div>
          <div className="text-[11px] text-gray-500 mt-1">Across all town stores</div>
        </Card>
      </div>

      {/* Filter and Search Bar */}
      <Card className="p-4 bg-white border border-[#E5E7EB] rounded-xl shadow-xs">
        <div className="flex flex-col md:flex-row gap-3">
          <div className="flex-1 relative">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" size={16} />
            <input
              type="text"
              placeholder={`Search shops in ${townName} by name, address, phone...`}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-10 pr-4 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
            />
          </div>

          <div className="grid grid-cols-2 gap-2 w-full md:flex md:items-center md:w-auto overflow-x-auto pb-1 md:pb-0">
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="px-3 py-2 border border-gray-200 rounded-lg text-sm bg-white font-medium text-gray-700 focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
            >
              <option value="All">All Categories</option>
              {CATEGORIES.map(cat => (
                <option key={cat} value={cat}>{cat}</option>
              ))}
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-2 border border-gray-200 rounded-lg text-sm bg-white font-medium text-gray-700 focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
            >
              <option value="all">All Status</option>
              <option value="active">Active Only</option>
              <option value="inactive">Inactive Only</option>
            </select>
          </div>
        </div>
      </Card>

      {/* Shops Grid */}
      {loading ? (
        <div className="p-12 text-center bg-white rounded-2xl border border-gray-200">
          <div className="w-10 h-10 border-4 border-gray-200 border-t-[#FFE500] rounded-full animate-spin mx-auto mb-3" />
          <p className="text-sm font-semibold text-gray-600">Loading shops in {townName}...</p>
        </div>
      ) : filteredShops.length === 0 ? (
        <div className="p-12 text-center bg-white rounded-2xl border border-gray-200">
          <Store className="w-12 h-12 text-gray-300 mx-auto mb-3" />
          <h3 className="text-base font-bold text-gray-800">No Shops Found</h3>
          <p className="text-xs text-gray-500 mt-1 max-w-sm mx-auto">
            {search || categoryFilter !== 'All'
              ? 'No shops match your current filter parameters. Try clearing your search.'
              : `No shops have been added to ${townName} yet. Add the first shop to start building your town catalog.`}
          </p>
          <Button
            variant="primary"
            size="sm"
            icon={Plus}
            onClick={openCreateModal}
            className="mt-4 bg-[#FFE500] hover:bg-[#F2DA00] text-[#171717] font-bold"
          >
            Add New Shop
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {filteredShops.map((s) => {
            const isPaused = s.isAcceptingOrders === false;
            const isInactive = s.isActive === false;
            const sId = s._id || s.id;

            return (
              <Card
                key={sId}
                className="bg-white border border-[#E5E7EB] hover:border-gray-300 rounded-2xl p-5 shadow-xs transition-all flex flex-col justify-between"
              >
                <div>
                  {/* Card Header */}
                  <div className="flex items-start justify-between gap-3 mb-3">
                    <div className="flex items-center gap-3">
                      {(s.image || s.logo) ? (
                        <img
                          src={s.image || s.logo}
                          alt={s.name}
                          className="w-11 h-11 rounded-xl object-cover shrink-0 border border-gray-200 bg-white"
                        />
                      ) : (
                        <div className="w-11 h-11 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center font-black shrink-0 border border-amber-200">
                          <Store size={20} />
                        </div>
                      )}
                      <div>
                        <h3 className="font-extrabold text-base text-[#171717] leading-tight">{s.name}</h3>
                        <span className="inline-block mt-0.5 text-xs text-gray-500 font-semibold">{s.category}</span>
                      </div>
                    </div>

                    <div className="flex flex-col items-end gap-1">
                      {isInactive ? (
                        <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-gray-100 text-gray-600 border border-gray-200">
                          Inactive
                        </span>
                      ) : (
                        <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                          Active
                        </span>
                      )}

                      <button
                        onClick={() => handleToggleOrders(s)}
                        disabled={actionLoadingId === sId}
                        className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full border transition-all inline-flex items-center gap-1 disabled:opacity-60 disabled:cursor-not-allowed ${
                          isPaused
                            ? 'bg-amber-50 text-amber-700 border-amber-200 hover:bg-amber-100'
                            : 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                        }`}
                        title="Click to toggle order acceptance"
                      >
                        {actionLoadingId === sId ? (
                          <span className="w-2.5 h-2.5 border-2 border-current border-t-transparent rounded-full animate-spin shrink-0" />
                        ) : null}
                        <span>
                          {actionLoadingId === sId ? 'Updating...' : (isPaused ? 'Orders: Paused' : 'Orders: Open')}
                        </span>
                      </button>
                    </div>
                  </div>

                  {/* Shop Details */}
                  <div className="space-y-2 py-3 border-y border-gray-100 text-xs text-gray-600">
                    <div className="flex items-start gap-2">
                      <MapPin size={14} className="text-gray-400 mt-0.5 shrink-0" />
                      <span className="truncate leading-snug">{s.address}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Phone size={14} className="text-gray-400 shrink-0" />
                      <span>{s.phone}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Clock size={14} className="text-gray-400 shrink-0" />
                      <span>
                        {s.operatingHours?.opensAt || '08:00'} - {s.operatingHours?.closesAt || '21:00'}
                      </span>
                    </div>
                  </div>

                  {/* Metrics Badges */}
                  <div className="grid grid-cols-2 gap-2 mt-3 pt-1">
                    <div className="bg-gray-50 p-2.5 rounded-xl border border-gray-100 text-center">
                      <div className="text-xs text-gray-500 font-medium">Products</div>
                      <div className="text-base font-black text-gray-800 mt-0.5">{s.productCount || 0}</div>
                    </div>
                    <div className="bg-gray-50 p-2.5 rounded-xl border border-gray-100 text-center">
                      <div className="text-xs text-gray-500 font-medium">Orders</div>
                      <div className="text-base font-black text-gray-800 mt-0.5">{s.orderCount || 0}</div>
                    </div>
                  </div>

                  {/* Structured Shop Notes */}
                  <div className="mt-3 p-3 rounded-xl bg-amber-50/70 border border-amber-200/80">
                    <div className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-amber-900 mb-1">
                      <FileText size={12} className="text-amber-700 shrink-0" />
                      <span>Shop Notes</span>
                    </div>
                    {s.notes ? (
                      <p className="text-xs text-gray-800 leading-relaxed whitespace-pre-line break-words">
                        {s.notes}
                      </p>
                    ) : (
                      <p className="text-[11px] text-amber-800/60 italic">
                        No notes added yet. Edit shop to add notes.
                      </p>
                    )}
                  </div>
                </div>

                {/* Card Actions */}
                <div className="pt-4 mt-4 border-t border-gray-100 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => navigate(`/shop/products?shopId=${sId}`)}
                      className="flex-1 flex items-center justify-center gap-1.5 text-xs font-bold text-[#171717] hover:bg-gray-50"
                    >
                      <Package size={14} />
                      Manage Products
                    </Button>

                    <button
                      type="button"
                      disabled={actionLoadingId === sId}
                      onClick={() => handleToggleShopStatus(s)}
                      className={`px-3 py-2 rounded-xl text-xs font-extrabold transition border flex items-center gap-1.5 ${
                        s.isActive !== false && s.isAcceptingOrders !== false
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                          : 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100'
                      }`}
                      title={
                        s.isActive !== false && s.isAcceptingOrders !== false
                          ? 'Close this shop'
                          : 'Open this shop'
                      }
                    >
                      <Power size={13} />
                      {actionLoadingId === sId
                        ? 'Updating...'
                        : s.isActive !== false && s.isAcceptingOrders !== false
                        ? 'Open'
                        : 'Closed'}
                    </button>
                  </div>

                  <div className="flex items-center justify-end gap-1">
                    <button
                      onClick={() => openEditModal(s)}
                      className="p-2 text-gray-500 hover:text-gray-800 hover:bg-gray-100 rounded-lg transition-all"
                      title="Edit shop details"
                    >
                      <Edit2 size={15} />
                    </button>
                    <button
                      onClick={() => {
                        setShopToDelete(s);
                        setIsDeleteOpen(true);
                      }}
                      className="p-2 text-red-500 hover:text-red-700 hover:bg-red-50 rounded-lg transition-all"
                      title="Deactivate shop"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Add / Edit Shop Modal */}
      <Modal
        isOpen={isAddOpen || isEditOpen}
        onClose={() => {
          setIsAddOpen(false);
          setIsEditOpen(false);
          setEditingShop(null);
        }}
        title={editingShop ? `Edit Shop: ${editingShop.name}` : `Add New Shop in ${townName}`}
      >
        <form onSubmit={handleSaveShop} className="space-y-4">
          {formError && (
            <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-xl text-xs font-semibold flex items-center gap-2">
              <AlertCircle size={16} />
              <span>{formError}</span>
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-gray-700 mb-1">Shop Name *</label>
            <input
              type="text"
              required
              placeholder="e.g. City Bakers, Metro Supermarket"
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
            />
          </div>

          <ShopImageUploader
            value={formData.image}
            onChange={(url) => setFormData((prev) => ({ ...prev, image: url }))}
          />

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">Category *</label>
              <select
                value={formData.category}
                onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
              >
                {CATEGORIES.map(cat => (
                  <option key={cat} value={cat}>{cat}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">Contact Phone *</label>
              <input
                type="text"
                required
                placeholder="+91 9876543210"
                value={formData.phone}
                onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-gray-700 mb-1">
              Physical Store Address *
            </label>
            <div className="flex gap-2">
              <textarea
                rows={2}
                required
                placeholder="Shop number, building, market, street, locality..."
                value={formData.address}
                onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
              />
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={handleGeocodeShopAddress}
                loading={geocodingShop}
                icon={Compass}
                className="shrink-0 font-bold self-start mt-0.5"
              >
                Verify GPS
              </Button>
            </div>
            <p className="text-[11px] text-gray-500 mt-1">
              Type address &amp; click Verify GPS to jump nearby, then drop or drag the pin below onto the exact storefront.
            </p>
          </div>

          <ShopLocationPickerMap
            lat={formData.lat}
            lng={formData.lng}
            entityLabel="Shop"
            fallbackCenter={
              Array.isArray(townData?.location?.coordinates) && townData.location.coordinates.length === 2
                ? { lat: townData.location.coordinates[1], lng: townData.location.coordinates[0] }
                : undefined
            }
            onChange={({ lat: nextLat, lng: nextLng }) => {
              setFormData((prev) => ({
                ...prev,
                lat: String(nextLat),
                lng: String(nextLng)
              }));
              reverseGeocode(nextLat, nextLng)
                .then((res) => {
                  if (res?.success && res?.data?.displayName) {
                    setShopCoords({ lat: nextLat, lng: nextLng, displayName: res.data.displayName });
                  }
                })
                .catch(() => {});
            }}
          />

          {/* Calculated Coordinates Badge - Fully Responsive for Desktop & Mobile */}
          {formData.lat && formData.lng && (
            <div className="p-3 sm:p-3.5 bg-emerald-50/90 border border-emerald-200/90 rounded-xl text-emerald-950 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <div className="w-8 h-8 rounded-lg bg-emerald-100 border border-emerald-200/60 text-emerald-700 flex items-center justify-center shrink-0">
                  <MapPin size={16} className="text-emerald-700" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-extrabold text-xs text-emerald-950">Storefront GPS Calibrated</span>
                    <span className="hidden sm:inline-block w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
                    <span className="text-[11px] font-mono font-bold text-emerald-800 bg-white/80 border border-emerald-200/80 px-2 py-0.5 rounded-md shrink-0">
                      {Number(formData.lat).toFixed(4)}° N, {Number(formData.lng).toFixed(4)}° E
                    </span>
                  </div>
                  {shopCoords?.displayName && (
                    <p className="text-[11px] text-emerald-700/90 truncate mt-0.5" title={shopCoords.displayName}>
                      📍 {shopCoords.displayName}
                    </p>
                  )}
                </div>
              </div>
              <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0 pt-2 sm:pt-0 border-t border-emerald-200/60 sm:border-0">
                <Badge variant="success" className="px-2 py-0.5 text-[10px] font-bold shrink-0 whitespace-nowrap">Geocoded</Badge>
                <a
                  href={`https://www.google.com/maps?q=${formData.lat},${formData.lng}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-2.5 py-1.5 bg-white hover:bg-emerald-100/80 border border-emerald-300 rounded-lg text-xs font-bold text-emerald-800 flex items-center gap-1.5 shrink-0 whitespace-nowrap shadow-2xs transition active:scale-95"
                >
                  <span className="whitespace-nowrap">Verify on Map</span>
                  <ExternalLink size={12} className="shrink-0" />
                </a>
              </div>
            </div>
          )}

          {/* Optional Manual GPS Fine-Tuning */}
          <div className="flex items-center justify-between pt-0.5">
            <button
              type="button"
              onClick={() => setShowManualCoords(!showManualCoords)}
              className="text-[11px] font-bold text-amber-900 hover:text-amber-950 flex items-center gap-1.5 transition cursor-pointer"
            >
              <SlidersHorizontal size={12} className="text-amber-700" />
              <span>{showManualCoords ? 'Hide Manual Coordinates' : 'Fine-Tune Coordinates (Latitude / Longitude)'}</span>
            </button>
            {formData.lat && formData.lng && (
              <span className="text-[10px] text-gray-400">
                Tip: Copy exact coords from Google Maps if needed
              </span>
            )}
          </div>

          {showManualCoords && (
            <div className="p-3 bg-amber-50/70 border border-amber-200 rounded-xl space-y-2">
              <span className="block text-[11px] font-bold text-amber-900 uppercase tracking-wide">
                Storefront Pin Fine-Tuning (Optional)
              </span>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] font-bold text-gray-600 mb-0.5">Latitude (° N)</label>
                  <input
                    type="number"
                    step="0.0001"
                    placeholder="26.1811"
                    value={formData.lat}
                    onChange={(e) => {
                      const val = e.target.value;
                      setFormData(prev => ({ ...prev, lat: val }));
                      setShopCoords(prev => ({ ...(prev || {}), lat: parseFloat(val) || 0 }));
                    }}
                    className="w-full px-3 py-1.5 bg-white border border-gray-200 rounded-lg font-mono text-xs focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-gray-600 mb-0.5">Longitude (° E)</label>
                  <input
                    type="number"
                    step="0.0001"
                    placeholder="91.8322"
                    value={formData.lng}
                    onChange={(e) => {
                      const val = e.target.value;
                      setFormData(prev => ({ ...prev, lng: val }));
                      setShopCoords(prev => ({ ...(prev || {}), lng: parseFloat(val) || 0 }));
                    }}
                    className="w-full px-3 py-1.5 bg-white border border-gray-200 rounded-lg font-mono text-xs focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
                  />
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">Opens At</label>
              <input
                type="time"
                value={formData.opensAt}
                onChange={(e) => setFormData({ ...formData, opensAt: e.target.value })}
                className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">Closes At</label>
              <input
                type="time"
                value={formData.closesAt}
                onChange={(e) => setFormData({ ...formData, closesAt: e.target.value })}
                className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">Commission Rate (%) (Optional)</label>
              <input
                type="number"
                min="0"
                max="100"
                placeholder="10"
                value={formData.commissionRate}
                onChange={(e) => setFormData({ ...formData, commissionRate: e.target.value })}
                className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-gray-700 mb-1">Description (Optional)</label>
            <input
              type="text"
              placeholder="e.g. Fresh daily baked goods and confections"
              value={formData.description}
              onChange={(e) => setFormData({ ...formData, description: e.target.value })}
              className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-gray-700 mb-1">Shop Notes (Optional)</label>
            <textarea
              rows={3}
              placeholder="Save important store notes (pickup instructions, owner preferences, payment reminders, etc.)..."
              value={formData.notes}
              onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
              className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
            />
          </div>

          <div className="p-3 bg-amber-50/60 border border-amber-200 rounded-xl space-y-2.5">
            <span className="block text-[11px] font-extrabold text-amber-900 uppercase tracking-wide">
              Shopkeeper App Login Details
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Shopkeeper Name *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Ramesh Das"
                  value={formData.shopkeeperName}
                  onChange={(e) => setFormData({ ...formData, shopkeeperName: e.target.value })}
                  className="w-full px-3 py-2 bg-white border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Shopkeeper Phone *</label>
                <input
                  type="tel"
                  required
                  placeholder="10-digit login number"
                  value={formData.shopkeeperPhone}
                  onChange={(e) => setFormData({ ...formData, shopkeeperPhone: e.target.value })}
                  className="w-full px-3 py-2 bg-white border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">Shopkeeper Email (Optional)</label>
              <input
                type="email"
                placeholder="shopkeeper@example.com"
                value={formData.shopkeeperEmail}
                onChange={(e) => setFormData({ ...formData, shopkeeperEmail: e.target.value })}
                className="w-full px-3 py-2 bg-white border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
              />
            </div>
          </div>

          <div className="pt-3 border-t border-gray-100 flex items-center justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setIsAddOpen(false);
                setIsEditOpen(false);
                setEditingShop(null);
              }}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              disabled={submitting}
              className="bg-[#FFE500] hover:bg-[#F2DA00] text-[#171717] font-bold"
            >
              {submitting ? 'Saving Shop...' : editingShop ? 'Update Shop' : 'Create Shop'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Deactivate Shop Confirmation */}
      <ConfirmDialog
        isOpen={isDeleteOpen}
        onClose={() => {
          setIsDeleteOpen(false);
          setShopToDelete(null);
        }}
        onConfirm={handleDeleteShop}
        title={`Deactivate Shop: ${shopToDelete?.name}?`}
        message="Deactivating this shop will hide its storefront and products from the customer app. Existing past orders will remain intact for reporting."
        confirmText={submitting ? 'Deactivating...' : 'Deactivate Shop'}
        variant="danger"
      />
    </div>
  );
}
