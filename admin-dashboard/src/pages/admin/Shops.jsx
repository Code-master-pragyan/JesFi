import React, { useState, useEffect } from 'react';
import {
  Store,
  Plus,
  Search,
  Filter,
  RefreshCw,
  Edit,
  Eye,
  Power,
  UserCheck,
  Building2,
  Phone,
  MapPin,
  Clock,
  DollarSign,
  Package,
  CheckCircle,
  AlertCircle,
  Compass,
  ExternalLink,
  SlidersHorizontal,
  FileText
} from 'lucide-react';
import PageHeader from '../../components/common/PageHeader';
import Card from '../../components/common/Card';
import Badge from '../../components/common/Badge';
import Button from '../../components/common/Button';
import Modal from '../../components/common/Modal';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import { geocodeAddress } from '../../api/geocoding';
import {
  getAdminShops,
  getAdminShopDetails,
  createAdminShop,
  updateAdminShop,
  toggleAdminShopStatus,
  assignAdminShopManager,
  getAdminTowns,
  getAdminUsers
} from '../../api/admin';

import { JESFI_CATEGORIES } from '../../constants/categories';
import CustomSelect from '../../components/common/CustomSelect';
import ShopImageUploader from '../../components/shops/ShopImageUploader';
import ShopLocationPickerMap from '../../components/shops/ShopLocationPickerMap';

const SHOP_CATEGORIES = JESFI_CATEGORIES;

export default function AdminShops() {
  const [shops, setShops] = useState([]);
  const [towns, setTowns] = useState([]);
  const [managers, setManagers] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Filters & Pagination
  const [search, setSearch] = useState('');
  const [selectedTown, setSelectedTown] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('');
  const [selectedStatus, setSelectedStatus] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);

  // Modals
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isDetailsOpen, setIsDetailsOpen] = useState(false);
  const [isAssignManagerOpen, setIsAssignManagerOpen] = useState(false);
  const [isStatusDialogOpen, setIsStatusDialogOpen] = useState(false);

  // Selected Shop
  const [activeShop, setActiveShop] = useState(null);
  const [shopDetailsStats, setShopDetailsStats] = useState(null);
  const [detailsLoading, setDetailsLoading] = useState(false);

  // Form State
  const [formData, setFormData] = useState({
    name: '',
    town: '',
    category: 'Grocery',
    address: '',
    lng: '',
    lat: '',
    phone: '',
    shopkeeperName: '',
    shopkeeperEmail: '',
    shopkeeperPhone: '',
    manager: '',
    commissionRate: '10',
    opensAt: '08:00',
    closesAt: '21:00',
    notes: '',
    image: ''
  });
  const [formSubmitting, setFormSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [assignedManagerId, setAssignedManagerId] = useState('');
  const [geocodingShop, setGeocodingShop] = useState(false);
  const [shopCoords, setShopCoords] = useState(null);
  const [showManualCoords, setShowManualCoords] = useState(false);

  // Load supporting dropdown data (towns & managers)
  const loadReferenceData = async () => {
    try {
      const [townsRes, usersRes] = await Promise.all([
        getAdminTowns({ limit: 100 }).catch(() => ({ data: [] })),
        getAdminUsers({ role: 'shop_manager', limit: 100 }).catch(() => ({ data: [] }))
      ]);
      setTowns(townsRes.data || []);
      setManagers(usersRes.data || []);
    } catch {
      // Ignore reference load errors
    }
  };

  const fetchShops = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await getAdminShops({
        search: search.trim(),
        town: selectedTown,
        category: selectedCategory,
        isActive: selectedStatus,
        page,
        limit: 10
      });
      if (res && res.success) {
        setShops(res.data || []);
        setTotalPages(res.pages || 1);
        setTotalCount(res.total || 0);
      }
    } catch (err) {
      setError(err.message || 'Failed to retrieve shops.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadReferenceData();
  }, []);

  useEffect(() => {
    fetchShops();
  }, [page, selectedTown, selectedCategory, selectedStatus]);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    setPage(1);
    fetchShops();
  };

  // Open Details Modal
  const handleOpenDetails = async (shop) => {
    setActiveShop(shop);
    setIsDetailsOpen(true);
    setDetailsLoading(true);
    try {
      const res = await getAdminShopDetails(shop._id);
      if (res && res.success && res.data) {
        setShopDetailsStats(res.data.stats || {});
      }
    } catch {
      setShopDetailsStats({});
    } finally {
      setDetailsLoading(false);
    }
  };

  // Open Edit Modal
  const handleOpenEdit = (shop) => {
    setActiveShop(shop);
    const coords = shop.location?.coordinates;
    const hasValidCoords = Array.isArray(coords) && coords.length === 2 && !isNaN(coords[0]) && !isNaN(coords[1]);
    setFormData({
      name: shop.name,
      town: shop.town?._id || shop.town || '',
      category: shop.category || 'Grocery',
      address: shop.address || '',
      lng: hasValidCoords ? String(coords[0]) : '',
      lat: hasValidCoords ? String(coords[1]) : '',
      phone: shop.phone || '',
      shopkeeperName: shop.shopkeeperName || '',
      shopkeeperEmail: shop.shopkeeperEmail || '',
      shopkeeperPhone: shop.shopkeeperPhone || shop.phone || '',
      manager: shop.manager?._id || shop.manager || '',
      commissionRate: String(shop.commissionRate ?? 10),
      opensAt: shop.operatingHours?.opensAt || '08:00',
      closesAt: shop.operatingHours?.closesAt || '21:00',
      notes: shop.notes || '',
      image: shop.image || shop.logo || ''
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

  // Open Create Modal
  const handleOpenCreate = () => {
    const firstTown = towns[0];
    const townCoords = firstTown?.location?.coordinates;
    const hasTownCoords = Array.isArray(townCoords) && townCoords.length === 2;
    setFormData({
      name: '',
      town: firstTown?._id || '',
      category: 'Grocery',
      address: '',
      lng: hasTownCoords ? String(townCoords[0]) : '',
      lat: hasTownCoords ? String(townCoords[1]) : '',
      phone: '',
      shopkeeperName: '',
      shopkeeperEmail: '',
      shopkeeperPhone: '',
      manager: managers[0]?._id || '',
      commissionRate: '10',
      opensAt: '08:00',
      closesAt: '21:00',
      notes: '',
      image: ''
    });
    setShopCoords(hasTownCoords ? { lat: townCoords[1], lng: townCoords[0] } : null);
    setShowManualCoords(false);
    setFormError('');
    setIsCreateOpen(true);
  };

  // Auto-geocode shop address for Super Admin
  const handleGeocodeShopAddress = async () => {
    if (!formData.address.trim()) {
      setFormError('Please enter physical store address before verifying GPS.');
      return;
    }
    setGeocodingShop(true);
    setFormError('');
    try {
      const townObj = towns.find(t => (t._id || t.id) === formData.town);
      const districtContext = townObj?.district || townObj?.name || '';
      const res = await geocodeAddress(formData.address.trim(), districtContext);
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

  // Open Assign Manager Modal
  const handleOpenAssignManager = (shop) => {
    setActiveShop(shop);
    setAssignedManagerId(shop.manager?._id || '');
    setFormError('');
    setIsAssignManagerOpen(true);
  };

  // Submit Create Shop
  const handleCreateSubmit = async (e) => {
    e.preventDefault();
    setFormError('');
    const lng = parseFloat(formData.lng);
    const lat = parseFloat(formData.lat);
    const commRate = parseFloat(formData.commissionRate);

    if (!formData.name.trim()) return setFormError('Shop name is required.');
    if (!formData.town) return setFormError('Town selection is required.');
    if (!formData.address.trim()) return setFormError('Physical address is required.');
    if (isNaN(lng) || isNaN(lat)) return setFormError('Valid GPS coordinates are required.');

    setFormSubmitting(true);
    try {
      await createAdminShop({
        name: formData.name.trim(),
        town: formData.town,
        category: formData.category,
        address: formData.address.trim(),
        location: {
          type: 'Point',
          coordinates: [lng, lat]
        },
        phone: formData.phone.trim(),
        shopkeeperName: formData.shopkeeperName.trim(),
        shopkeeperEmail: formData.shopkeeperEmail.trim(),
        shopkeeperPhone: (formData.shopkeeperPhone || formData.phone).trim(),
        commissionRate: isNaN(commRate) ? 10 : commRate,
        operatingHours: {
          opensAt: formData.opensAt,
          closesAt: formData.closesAt
        },
        notes: formData.notes.trim(),
        image: formData.image || '',
        logo: formData.image || ''
      });
      setIsCreateOpen(false);
      fetchShops();
      loadReferenceData(); // Refresh manager availability
    } catch (err) {
      setFormError(err.message || 'Failed to onboard shop.');
    } finally {
      setFormSubmitting(false);
    }
  };

  // Submit Edit Shop
  const handleEditSubmit = async (e) => {
    e.preventDefault();
    setFormError('');
    const lng = parseFloat(formData.lng);
    const lat = parseFloat(formData.lat);
    const commRate = parseFloat(formData.commissionRate);

    if (!formData.name.trim()) return setFormError('Shop name is required.');
    if (!formData.address.trim()) return setFormError('Physical address is required.');
    if (isNaN(lng) || isNaN(lat)) return setFormError('Valid GPS coordinates are required.');

    setFormSubmitting(true);
    try {
      await updateAdminShop(activeShop._id, {
        name: formData.name.trim(),
        category: formData.category,
        address: formData.address.trim(),
        location: {
          type: 'Point',
          coordinates: [lng, lat]
        },
        phone: formData.phone.trim(),
        shopkeeperName: formData.shopkeeperName.trim(),
        shopkeeperEmail: formData.shopkeeperEmail.trim(),
        shopkeeperPhone: (formData.shopkeeperPhone || formData.phone).trim(),
        commissionRate: isNaN(commRate) ? 10 : commRate,
        operatingHours: {
          opensAt: formData.opensAt,
          closesAt: formData.closesAt
        },
        notes: formData.notes.trim(),
        image: formData.image || '',
        logo: formData.image || ''
      });
      setIsEditOpen(false);
      fetchShops();
    } catch (err) {
      setFormError(err.message || 'Failed to update shop.');
    } finally {
      setFormSubmitting(false);
    }
  };

  // Submit Assign Manager
  const handleAssignManagerSubmit = async (e) => {
    e.preventDefault();
    if (!assignedManagerId) return setFormError('Please select a manager.');

    setFormSubmitting(true);
    try {
      await assignAdminShopManager(activeShop._id, assignedManagerId);
      setIsAssignManagerOpen(false);
      fetchShops();
      loadReferenceData();
    } catch (err) {
      setFormError(err.message || 'Failed to assign manager.');
    } finally {
      setFormSubmitting(false);
    }
  };

  // Toggle Shop Active Status
  const handleConfirmToggleStatus = async () => {
    if (!activeShop) return;
    try {
      await toggleAdminShopStatus(activeShop._id, !activeShop.isActive);
      setIsStatusDialogOpen(false);
      fetchShops();
    } catch (err) {
      alert(err.message || 'Failed to toggle shop status.');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Merchant Shops Administration"
        subtitle="Onboard partner merchants, assign shop managers, and audit multi-store operations"
        badge={<Badge variant="warning">{totalCount} Partner Stores</Badge>}
        action={
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              icon={RefreshCw}
              onClick={fetchShops}
              loading={loading}
            >
              Refresh
            </Button>
            <Button
              variant="primary"
              size="sm"
              icon={Plus}
              onClick={handleOpenCreate}
            >
              Onboard Shop
            </Button>
          </div>
        }
      />

      {error && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 flex items-center gap-3 text-red-700 text-sm">
          <AlertCircle size={18} />
          <span>{error}</span>
        </div>
      )}

      {/* Filters and Search Bar */}
      <Card>
        <div className="flex flex-col lg:flex-row items-center justify-between gap-4">
          <form onSubmit={handleSearchSubmit} className="flex-1 w-full lg:w-auto relative">
            <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              placeholder="Search shops by name..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-10 pr-4 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs text-[#171717] focus:outline-hidden focus:border-[#FFE500]"
            />
          </form>

          <div className="flex items-center gap-2.5 flex-wrap w-full lg:w-auto">
            {/* Town Filter */}
            <select
              value={selectedTown}
              onChange={(e) => {
                setSelectedTown(e.target.value);
                setPage(1);
              }}
              className="px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs font-semibold text-gray-700"
            >
              <option value="">All Towns</option>
              {towns.map((t) => (
                <option key={t._id} value={t._id}>
                  {t.name}
                </option>
              ))}
            </select>

            {/* Category Filter */}
            <select
              value={selectedCategory}
              onChange={(e) => {
                setSelectedCategory(e.target.value);
                setPage(1);
              }}
              className="px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs font-semibold text-gray-700"
            >
              <option value="">All Categories</option>
              {SHOP_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            {/* Status Filter */}
            <select
              value={selectedStatus}
              onChange={(e) => {
                setSelectedStatus(e.target.value);
                setPage(1);
              }}
              className="px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs font-semibold text-gray-700"
            >
              <option value="">All Statuses</option>
              <option value="true">Active Only</option>
              <option value="false">Inactive Only</option>
            </select>
          </div>
        </div>
      </Card>

      {/* Shops Table & Mobile Cards */}
      <Card className="overflow-hidden p-0 bg-white">
        {/* Desktop Table View (>= 768px) */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-extrabold uppercase text-slate-500 tracking-wider">
                <th className="py-3.5 px-6">Shop Name</th>
                <th className="py-3.5 px-6">Town</th>
                <th className="py-3.5 px-6">Category</th>
                <th className="py-3.5 px-6">Manager</th>
                <th className="py-3.5 px-6">Commission</th>
                <th className="py-3.5 px-6">Admin Status</th>
                <th className="py-3.5 px-6">Operational</th>
                <th className="py-3.5 px-6 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {shops.length === 0 ? (
                <tr>
                  <td colSpan="8" className="py-12 text-center text-slate-400 font-semibold">
                    {loading ? 'Loading shops...' : 'No shops found.'}
                  </td>
                </tr>
              ) : (
                shops.map((s) => (
                  <tr key={s._id} className="hover:bg-slate-50/75 transition-colors">
                    <td className="py-4 px-6 font-extrabold text-slate-900">
                      <div className="flex items-start gap-2">
                        <Store size={16} className="text-amber-500 mt-0.5 shrink-0" />
                        <div className="min-w-0 max-w-[230px]">
                          <span className="font-display text-sm font-bold block truncate">{s.name}</span>
                          {s.notes ? (
                            <p
                              className="text-[11px] font-medium text-amber-800 bg-amber-50/80 border border-amber-200/70 rounded-md px-2 py-0.5 mt-1 line-clamp-2 whitespace-pre-line"
                              title={s.notes}
                            >
                              {s.notes}
                            </p>
                          ) : null}
                        </div>
                      </div>
                    </td>
                    <td className="py-4 px-6 text-slate-600 font-medium">
                      {s.town?.name || 'Central Town'}
                    </td>
                    <td className="py-4 px-6">
                      <span className="px-2 py-0.5 bg-slate-100 text-slate-700 rounded-md font-bold text-[11px]">
                        {s.category}
                      </span>
                    </td>
                    <td className="py-4 px-6">
                      {s.manager ? (
                        <div>
                          <div className="font-bold text-slate-900">{s.manager.name}</div>
                          <div className="text-[10px] text-slate-400 font-mono">{s.manager.phone || s.manager.email}</div>
                        </div>
                      ) : (
                        <span className="text-amber-600 font-bold text-[11px]">Unassigned</span>
                      )}
                    </td>
                    <td className="py-4 px-6 font-mono font-extrabold text-slate-900">
                      {s.commissionRate ?? 10}%
                    </td>
                    <td className="py-4 px-6">
                      <Badge variant={s.isActive ? 'success' : 'neutral'}>
                        {s.isActive ? 'Active' : 'Deactivated'}
                      </Badge>
                    </td>
                    <td className="py-4 px-6">
                      <span className={`inline-flex items-center gap-1.5 text-[11px] font-bold ${
                        s.isAcceptingOrders !== false ? 'text-emerald-600' : 'text-slate-400'
                      }`}>
                        <span className={`w-2 h-2 rounded-full ${
                          s.isAcceptingOrders !== false ? 'bg-emerald-500 animate-pulse' : 'bg-slate-300'
                        }`} />
                        {s.isAcceptingOrders !== false ? 'Accepting' : 'Paused'}
                      </span>
                    </td>
                    <td className="py-4 px-6 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          onClick={() => handleOpenDetails(s)}
                          title="View Performance & Analytics"
                          className="p-2 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded-xl transition"
                        >
                          <Eye size={16} />
                        </button>
                        <button
                          onClick={() => handleOpenEdit(s)}
                          title="Edit Shop Details"
                          className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-xl transition"
                        >
                          <Edit size={16} />
                        </button>
                        <button
                          onClick={() => handleOpenAssignManager(s)}
                          title="Assign Shop Manager"
                          className="p-2 text-slate-500 hover:text-amber-600 hover:bg-amber-50 rounded-xl transition"
                        >
                          <UserCheck size={16} />
                        </button>
                        <button
                          onClick={() => {
                            setActiveShop(s);
                            setIsStatusDialogOpen(true);
                          }}
                          title={s.isActive ? 'Deactivate Shop' : 'Activate Shop'}
                          className={`p-2 rounded-xl transition ${
                            s.isActive
                              ? 'text-rose-500 hover:bg-rose-50'
                              : 'text-emerald-600 hover:bg-emerald-50'
                          }`}
                        >
                          <Power size={16} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Mobile Stacked Card View (< 768px) */}
        <div className="block md:hidden divide-y divide-slate-100">
          {shops.length === 0 ? (
            <div className="py-12 text-center text-slate-400 text-xs font-semibold">
              {loading ? 'Loading shops...' : 'No shops found.'}
            </div>
          ) : (
            shops.map((s) => (
              <div key={s._id} className="p-4 space-y-3 bg-white">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Store size={18} className="text-amber-500 shrink-0" />
                    <div>
                      <h4 className="font-display font-bold text-sm text-slate-900">{s.name}</h4>
                      <p className="text-[11px] text-slate-400">{s.town?.name || 'Central Town'}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap justify-end">
                    <span className="px-2 py-0.5 bg-slate-100 text-slate-700 rounded-md font-bold text-[10px]">
                      {s.category}
                    </span>
                    <Badge variant={s.isActive ? 'success' : 'neutral'}>
                      {s.isActive ? 'Active' : 'Deactivated'}
                    </Badge>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs py-1">
                  <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                    <span className="text-[10px] text-slate-400 uppercase font-bold block">Commission & Status</span>
                    <div className="flex items-center justify-between mt-0.5">
                      <span className="font-mono font-bold text-slate-900 text-xs">{s.commissionRate ?? 10}%</span>
                      <span className={`inline-flex items-center gap-1 text-[10px] font-bold ${
                        s.isAcceptingOrders !== false ? 'text-emerald-600' : 'text-slate-400'
                      }`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${
                          s.isAcceptingOrders !== false ? 'bg-emerald-500' : 'bg-slate-300'
                        }`} />
                        {s.isAcceptingOrders !== false ? 'Live' : 'Paused'}
                      </span>
                    </div>
                  </div>
                  <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                    <span className="text-[10px] text-slate-400 uppercase font-bold block">Assigned Manager</span>
                    <span className="font-bold text-xs text-slate-900 truncate mt-0.5 block">
                      {s.manager?.name || 'Unassigned'}
                    </span>
                  </div>
                </div>

                {/* Structured Shop Notes */}
                <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200/80">
                  <div className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-amber-900 mb-1">
                    <FileText size={12} className="text-amber-700 shrink-0" />
                    <span>Shop Notes</span>
                  </div>
                  {s.notes ? (
                    <p className="text-xs text-slate-800 leading-relaxed whitespace-pre-line break-words">
                      {s.notes}
                    </p>
                  ) : (
                    <p className="text-[11px] text-amber-800/60 italic">
                      No notes saved for this shop.
                    </p>
                  )}
                </div>

                {/* Mobile Actions */}
                <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100">
                  <button
                    onClick={() => handleOpenDetails(s)}
                    className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-bold transition min-h-[40px] flex items-center gap-1.5"
                  >
                    <Eye size={14} />
                    <span>Stats</span>
                  </button>
                  <button
                    onClick={() => handleOpenAssignManager(s)}
                    className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-bold transition min-h-[40px] flex items-center gap-1.5"
                  >
                    <UserCheck size={14} />
                    <span>Manager</span>
                  </button>
                  <button
                    onClick={() => handleOpenEdit(s)}
                    className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-bold transition min-h-[40px] flex items-center gap-1.5"
                  >
                    <Edit size={14} />
                    <span>Edit</span>
                  </button>
                  <button
                    onClick={() => {
                      setActiveShop(s);
                      setIsStatusDialogOpen(true);
                    }}
                    className={`px-3 py-2 rounded-xl text-xs font-bold transition min-h-[40px] flex items-center gap-1.5 ${
                      s.isActive
                        ? 'text-rose-600 bg-rose-50 hover:bg-rose-100'
                        : 'text-emerald-700 bg-emerald-50 hover:bg-emerald-100'
                    }`}
                  >
                    <Power size={14} />
                    <span>{s.isActive ? 'Deactivate' : 'Activate'}</span>
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="p-4 border-t border-[#E5E7EB] flex items-center justify-between text-xs text-gray-500 font-medium">
            <span>Page {page} of {totalPages} ({totalCount} shops)</span>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={page <= 1}
                onClick={() => setPage(p => p - 1)}
              >
                Previous
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={page >= totalPages}
                onClick={() => setPage(p => p + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        )}
      </Card>

      {/* Modal: View Shop Details & Performance */}
      <Modal
        isOpen={isDetailsOpen}
        onClose={() => setIsDetailsOpen(false)}
        title={activeShop?.name || 'Shop Details'}
        subtitle={`${activeShop?.category} in ${activeShop?.town?.name || 'Central Town'}`}
      >
        {detailsLoading ? (
          <div className="py-10 text-center text-xs text-gray-400 font-semibold">Loading shop metrics...</div>
        ) : (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="bg-gray-50 p-3 rounded-xl border border-gray-100">
                <span className="text-[11px] font-bold text-gray-500 block">Total Catalog</span>
                <span className="text-lg font-black text-[#171717] mt-0.5 block">
                  {shopDetailsStats?.totalProducts ?? 0} ({shopDetailsStats?.inStockProducts ?? 0} in stock)
                </span>
              </div>
              <div className="bg-gray-50 p-3 rounded-xl border border-gray-100">
                <span className="text-[11px] font-bold text-gray-500 block">Delivered Orders</span>
                <span className="text-lg font-black text-emerald-600 mt-0.5 block">
                  {shopDetailsStats?.deliveredOrders ?? 0}
                </span>
              </div>
              <div className="bg-gray-50 p-3 rounded-xl border border-gray-100">
                <span className="text-[11px] font-bold text-gray-500 block">Gross Revenue</span>
                <span className="text-lg font-black text-[#171717] mt-0.5 block">
                  ₹{Number(shopDetailsStats?.grossRevenue ?? 0).toLocaleString('en-IN')}
                </span>
              </div>
              <div className="bg-gray-50 p-3 rounded-xl border border-gray-100">
                <span className="text-[11px] font-bold text-gray-500 block">Platform Comm.</span>
                <span className="text-lg font-black text-[#171717] mt-0.5 block">
                  ₹{Number(shopDetailsStats?.grossCommission ?? 0).toLocaleString('en-IN')}
                </span>
              </div>
            </div>

            <div className="bg-gray-50 p-3.5 rounded-xl border border-gray-100 space-y-2">
              <div className="flex justify-between">
                <span className="text-gray-500">Address:</span>
                <span className="font-semibold text-gray-800 text-right max-w-xs">{activeShop?.address}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">Contact Phone:</span>
                <span className="font-semibold text-gray-800">{activeShop?.phone}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">Assigned Manager:</span>
                <span className="font-bold text-gray-900">{activeShop?.manager?.name || 'None'} ({activeShop?.manager?.email})</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">Commission Rate:</span>
                <span className="font-extrabold text-[#171717]">{activeShop?.commissionRate}%</span>
              </div>
            </div>

            <div className="bg-amber-50/70 p-3.5 rounded-xl border border-amber-200/80 space-y-1">
              <div className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-amber-900">
                <FileText size={13} className="text-amber-700" />
                <span>Shop Notes</span>
              </div>
              <p className="text-xs text-gray-800 leading-relaxed whitespace-pre-line break-words">
                {activeShop?.notes || 'No notes recorded for this shop.'}
              </p>
            </div>
          </div>
        )}
      </Modal>

      {/* Modal: Onboard Shop */}
      <Modal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        title="Onboard Partner Merchant Shop"
        subtitle="Establish storefront in a launch town (managed automatically by that town's Location Manager)"
      >
        <form onSubmit={handleCreateSubmit} className="space-y-4 text-xs">
          {formError && (
            <div className="p-3 bg-red-50 text-red-700 rounded-xl border border-red-200">
              {formError}
            </div>
          )}

          <div>
            <label className="block font-bold text-gray-700 mb-1">Shop Name *</label>
            <input
              type="text"
              required
              placeholder="e.g. City Supermarket"
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              className="w-full px-3.5 py-2 bg-gray-50 border border-gray-200 rounded-xl font-semibold text-[#171717]"
            />
          </div>

          <ShopImageUploader
            value={formData.image}
            onChange={(url) => setFormData((prev) => ({ ...prev, image: url }))}
          />

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-bold text-gray-700 mb-1">Town *</label>
              <select
                required
                value={formData.town}
                onChange={(e) => setFormData({ ...formData, town: e.target.value })}
                className="w-full px-3.5 py-2 bg-gray-50 border border-gray-200 rounded-xl font-semibold text-[#171717]"
              >
                <option value="" disabled>Select Town</option>
                {towns.map((t) => (
                  <option key={t._id} value={t._id}>{t.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-bold text-gray-700 mb-1">Category *</label>
              <CustomSelect
                value={formData.category}
                onChange={(val) => setFormData({ ...formData, category: val })}
                options={SHOP_CATEGORIES}
              />
            </div>
            <div>
              <label className="block font-bold text-gray-700 mb-1">Commission Rate (%) (Optional)</label>
              <input
                type="number"
                min="0"
                max="100"
                placeholder="10"
                value={formData.commissionRate}
                onChange={(e) => setFormData({ ...formData, commissionRate: e.target.value })}
                className="w-full px-3.5 py-2 bg-gray-50 border border-gray-200 rounded-xl text-[#171717]"
              />
            </div>
          </div>

          <div>
            <label className="block font-bold text-gray-700 mb-1">Physical Address *</label>
            <div className="flex gap-2">
              <input
                type="text"
                required
                placeholder="e.g. Shop 12, Main Bazaar, Central Town"
                value={formData.address}
                onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                className="flex-1 px-3.5 py-2 bg-gray-50 border border-gray-200 rounded-xl text-[#171717] focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
              />
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={handleGeocodeShopAddress}
                loading={geocodingShop}
                icon={Compass}
                className="shrink-0 font-bold"
              >
                Verify GPS
              </Button>
            </div>
            <p className="text-[11px] text-gray-500 mt-1">
              Click Verify GPS to jump near the address, or click/drag the pin on the map for exact storefront coordinates.
            </p>
          </div>

          <ShopLocationPickerMap
            lat={formData.lat}
            lng={formData.lng}
            entityLabel="Shop"
            onChange={({ lat: nextLat, lng: nextLng }) => {
              setFormData((prev) => ({
                ...prev,
                lat: String(nextLat),
                lng: String(nextLng)
              }));
            }}
            heightClass="h-52"
          />

          {/* Calibrated Coordinates Badge */}
          {formData.lat && formData.lng && (
            <div className="p-3 bg-emerald-50/90 border border-emerald-200/90 rounded-xl text-emerald-950 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <div className="w-8 h-8 rounded-lg bg-emerald-100 border border-emerald-200/60 text-emerald-700 flex items-center justify-center shrink-0">
                  <MapPin size={16} className="text-emerald-700" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-extrabold text-xs text-emerald-950">Storefront GPS Calibrated</span>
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
              <div className="flex items-center gap-2 shrink-0">
                <Badge variant="success" className="px-2 py-0.5 text-[10px] font-bold">Geocoded</Badge>
                <a
                  href={`https://www.google.com/maps?q=${formData.lat},${formData.lng}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-2.5 py-1.5 bg-white hover:bg-emerald-100/80 border border-emerald-300 rounded-lg text-xs font-bold text-emerald-800 flex items-center gap-1.5 shadow-2xs transition"
                >
                  <span>Verify on Map</span>
                  <ExternalLink size={12} />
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

          <div>
            <label className="block font-bold text-gray-700 mb-1">Shop Contact Phone *</label>
            <input
              type="text"
              required
              value={formData.phone}
              onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
              className="w-full px-3.5 py-2 bg-gray-50 border border-gray-200 rounded-xl text-[#171717]"
            />
          </div>

          <div>
            <label className="block font-bold text-gray-700 mb-1">Shop Notes (Optional)</label>
            <textarea
              rows={3}
              placeholder="Write important notes for this shop (owner instructions, pickup notes, payout terms, etc.)..."
              value={formData.notes}
              onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
              className="w-full px-3.5 py-2 bg-gray-50 border border-gray-200 rounded-xl text-[#171717] focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
            />
          </div>

          <div className="p-3 bg-amber-50/60 border border-amber-200 rounded-xl space-y-2.5">
            <span className="block text-[11px] font-extrabold text-amber-900 uppercase tracking-wide">
              Shopkeeper App Login Details
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block font-bold text-gray-700 mb-1">Shopkeeper Name *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Ramesh Das"
                  value={formData.shopkeeperName}
                  onChange={(e) => setFormData({ ...formData, shopkeeperName: e.target.value })}
                  className="w-full px-3 py-2 bg-white border border-gray-200 rounded-xl text-[#171717]"
                />
              </div>
              <div>
                <label className="block font-bold text-gray-700 mb-1">Shopkeeper Phone *</label>
                <input
                  type="tel"
                  required
                  placeholder="10-digit login number"
                  value={formData.shopkeeperPhone}
                  onChange={(e) => setFormData({ ...formData, shopkeeperPhone: e.target.value })}
                  className="w-full px-3 py-2 bg-white border border-gray-200 rounded-xl text-[#171717]"
                />
              </div>
            </div>
            <div>
              <label className="block font-bold text-gray-700 mb-1">Shopkeeper Email (Optional)</label>
              <input
                type="email"
                placeholder="shopkeeper@example.com"
                value={formData.shopkeeperEmail}
                onChange={(e) => setFormData({ ...formData, shopkeeperEmail: e.target.value })}
                className="w-full px-3 py-2 bg-white border border-gray-200 rounded-xl text-[#171717]"
              />
            </div>
          </div>

          <div className="pt-2 flex justify-end gap-2">
            <Button variant="outline" size="sm" type="button" onClick={() => setIsCreateOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" type="submit" loading={formSubmitting}>
              Onboard Store
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal: Edit Shop */}
      <Modal
        isOpen={isEditOpen}
        onClose={() => setIsEditOpen(false)}
        title={`Edit Shop: ${activeShop?.name}`}
        subtitle="Update address, phone, or commission rate"
      >
        <form onSubmit={handleEditSubmit} className="space-y-4 text-xs">
          {formError && (
            <div className="p-3 bg-red-50 text-red-700 rounded-xl border border-red-200">
              {formError}
            </div>
          )}

          <div>
            <label className="block font-bold text-gray-700 mb-1">Shop Name *</label>
            <input
              type="text"
              required
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              className="w-full px-3.5 py-2 bg-gray-50 border border-gray-200 rounded-xl font-semibold text-[#171717]"
            />
          </div>

          <ShopImageUploader
            value={formData.image}
            onChange={(url) => setFormData((prev) => ({ ...prev, image: url }))}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-gray-700 mb-1">Category *</label>
              <CustomSelect
                value={formData.category}
                onChange={(val) => setFormData({ ...formData, category: val })}
                options={SHOP_CATEGORIES}
              />
            </div>
            <div>
              <label className="block font-bold text-gray-700 mb-1">Commission Rate (%) (Optional)</label>
              <input
                type="number"
                min="0"
                max="100"
                placeholder="10"
                value={formData.commissionRate}
                onChange={(e) => setFormData({ ...formData, commissionRate: e.target.value })}
                className="w-full px-3.5 py-2 bg-gray-50 border border-gray-200 rounded-xl text-[#171717]"
              />
            </div>
          </div>

          <div>
            <label className="block font-bold text-gray-700 mb-1">Physical Address *</label>
            <div className="flex gap-2">
              <input
                type="text"
                required
                placeholder="e.g. Narengi Tiniali, Guwahati"
                value={formData.address}
                onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                className="flex-1 px-3.5 py-2 bg-gray-50 border border-gray-200 rounded-xl text-[#171717] focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
              />
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={handleGeocodeShopAddress}
                loading={geocodingShop}
                icon={Compass}
                className="shrink-0 font-bold"
              >
                Verify GPS
              </Button>
            </div>
            <p className="text-[11px] text-gray-500 mt-1">
              Click Verify GPS to jump near the address, or click/drag the pin on the map for exact storefront coordinates.
            </p>
          </div>

          <ShopLocationPickerMap
            lat={formData.lat}
            lng={formData.lng}
            entityLabel="Shop"
            onChange={({ lat: nextLat, lng: nextLng }) => {
              setFormData((prev) => ({
                ...prev,
                lat: String(nextLat),
                lng: String(nextLng)
              }));
            }}
            heightClass="h-52"
          />

          {/* Calibrated Coordinates Badge */}
          {formData.lat && formData.lng && (
            <div className="p-3 bg-emerald-50/90 border border-emerald-200/90 rounded-xl text-emerald-950 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <div className="w-8 h-8 rounded-lg bg-emerald-100 border border-emerald-200/60 text-emerald-700 flex items-center justify-center shrink-0">
                  <MapPin size={16} className="text-emerald-700" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-extrabold text-xs text-emerald-950">Storefront GPS Calibrated</span>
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
              <div className="flex items-center gap-2 shrink-0">
                <Badge variant="success" className="px-2 py-0.5 text-[10px] font-bold">Geocoded</Badge>
                <a
                  href={`https://www.google.com/maps?q=${formData.lat},${formData.lng}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-2.5 py-1.5 bg-white hover:bg-emerald-100/80 border border-emerald-300 rounded-lg text-xs font-bold text-emerald-800 flex items-center gap-1.5 shadow-2xs transition"
                >
                  <span>Verify on Map</span>
                  <ExternalLink size={12} />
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

          <div>
            <label className="block font-bold text-gray-700 mb-1">Shop Contact Phone *</label>
            <input
              type="text"
              required
              value={formData.phone}
              onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
              className="w-full px-3.5 py-2 bg-gray-50 border border-gray-200 rounded-xl text-[#171717]"
            />
          </div>

          <div>
            <label className="block font-bold text-gray-700 mb-1">Shop Notes (Optional)</label>
            <textarea
              rows={3}
              placeholder="Write important notes for this shop (owner instructions, pickup notes, payout terms, etc.)..."
              value={formData.notes}
              onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
              className="w-full px-3.5 py-2 bg-gray-50 border border-gray-200 rounded-xl text-[#171717] focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
            />
          </div>

          <div className="p-3 bg-amber-50/60 border border-amber-200 rounded-xl space-y-2.5">
            <span className="block text-[11px] font-extrabold text-amber-900 uppercase tracking-wide">
              Shopkeeper App Login Details
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block font-bold text-gray-700 mb-1">Shopkeeper Name *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Ramesh Das"
                  value={formData.shopkeeperName}
                  onChange={(e) => setFormData({ ...formData, shopkeeperName: e.target.value })}
                  className="w-full px-3 py-2 bg-white border border-gray-200 rounded-xl text-[#171717]"
                />
              </div>
              <div>
                <label className="block font-bold text-gray-700 mb-1">Shopkeeper Phone *</label>
                <input
                  type="tel"
                  required
                  placeholder="10-digit login number"
                  value={formData.shopkeeperPhone}
                  onChange={(e) => setFormData({ ...formData, shopkeeperPhone: e.target.value })}
                  className="w-full px-3 py-2 bg-white border border-gray-200 rounded-xl text-[#171717]"
                />
              </div>
            </div>
            <div>
              <label className="block font-bold text-gray-700 mb-1">Shopkeeper Email (Optional)</label>
              <input
                type="email"
                placeholder="shopkeeper@example.com"
                value={formData.shopkeeperEmail}
                onChange={(e) => setFormData({ ...formData, shopkeeperEmail: e.target.value })}
                className="w-full px-3 py-2 bg-white border border-gray-200 rounded-xl text-[#171717]"
              />
            </div>
          </div>

          <div className="pt-2 flex justify-end gap-2">
            <Button variant="outline" size="sm" type="button" onClick={() => setIsEditOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" type="submit" loading={formSubmitting}>
              Save Changes
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal: Assign Shop Manager */}
      <Modal
        isOpen={isAssignManagerOpen}
        onClose={() => setIsAssignManagerOpen(false)}
        title={`Assign Manager: ${activeShop?.name}`}
        subtitle="Select an active user with shop_manager credentials"
      >
        <form onSubmit={handleAssignManagerSubmit} className="space-y-4 text-xs">
          {formError && (
            <div className="p-3 bg-red-50 text-red-700 rounded-xl border border-red-200">
              {formError}
            </div>
          )}

          <div>
            <label className="block font-bold text-gray-700 mb-1">Select Shop Manager *</label>
            <select
              required
              value={assignedManagerId}
              onChange={(e) => setAssignedManagerId(e.target.value)}
              className="w-full px-3.5 py-2 bg-gray-50 border border-gray-200 rounded-xl font-semibold text-[#171717]"
            >
              <option value="" disabled>Choose a manager</option>
              {managers.map((m) => (
                <option key={m._id} value={m._id}>
                  {m.name} ({m.email}) {m.shop ? `— Assigned to ${m.shop?.name || 'Shop'}` : ''}
                </option>
              ))}
            </select>
          </div>

          <div className="pt-2 flex justify-end gap-2">
            <Button variant="outline" size="sm" type="button" onClick={() => setIsAssignManagerOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" type="submit" loading={formSubmitting}>
              Confirm Assignment
            </Button>
          </div>
        </form>
      </Modal>

      {/* Confirm Status Toggle Dialog */}
      <ConfirmDialog
        isOpen={isStatusDialogOpen}
        onClose={() => setIsStatusDialogOpen(false)}
        onConfirm={handleConfirmToggleStatus}
        title={activeShop?.isActive ? 'Deactivate Shop?' : 'Activate Shop?'}
        message={
          activeShop?.isActive
            ? `Are you sure you want to administratively deactivate ${activeShop?.name}? Customers will not be able to browse or place orders from this store.`
            : `Activate ${activeShop?.name} to allow customers to order groceries from this store.`
        }
        confirmText={activeShop?.isActive ? 'Deactivate Store' : 'Activate Store'}
        variant={activeShop?.isActive ? 'danger' : 'primary'}
      />
    </div>
  );
}
