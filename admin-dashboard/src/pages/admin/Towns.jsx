import React, { useState, useEffect } from 'react';
import {
  Building2,
  Plus,
  Search,
  Filter,
  RefreshCw,
  Edit,
  Eye,
  EyeOff,
  Power,
  MapPin,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Store,
  Truck,
  Package,
  UserPlus,
  UserCheck,
  Compass,
  ExternalLink,
  SlidersHorizontal
} from 'lucide-react';
import PageHeader from '../../components/common/PageHeader';
import Card from '../../components/common/Card';
import Badge from '../../components/common/Badge';
import Button from '../../components/common/Button';
import Modal from '../../components/common/Modal';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import {
  getAdminTowns,
  getAdminTownDetails,
  createAdminTown,
  updateAdminTown,
  toggleAdminTownStatus,
  createLocationManager,
  toggleLocationManagerStatus,
  deleteLocationManager
} from '../../api/admin';
import { geocodeAddress } from '../../api/geocoding';
import ShopLocationPickerMap from '../../components/shops/ShopLocationPickerMap';

export default function AdminTowns() {
  const [towns, setTowns] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState(''); // '' | 'true' | 'false'
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);

  // Modals state
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isDetailsOpen, setIsDetailsOpen] = useState(false);
  const [isStatusDialogOpen, setIsStatusDialogOpen] = useState(false);
  const [isManagerModalOpen, setIsManagerModalOpen] = useState(false);

  // Selected town for view/edit/status/manager
  const [selectedTown, setSelectedTown] = useState(null);
  const [detailsStats, setDetailsStats] = useState(null);
  const [detailsLoading, setDetailsLoading] = useState(false);

  // Location Manager Form State
  const [managerForm, setManagerForm] = useState({
    name: '',
    email: '',
    phone: '',
    password: ''
  });
  const [managerSubmitting, setManagerSubmitting] = useState(false);
  const [managerError, setManagerError] = useState('');

  // Form State
  const [formData, setFormData] = useState({
    name: '',
    district: '',
    address: '',
    lng: '',
    lat: '',
    serviceRadiusKm: '20',
    isActive: true
  });
  const [formSubmitting, setFormSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [geocodingLoading, setGeocodingLoading] = useState(false);
  const [geocodedData, setGeocodedData] = useState(null);
  const [showManualCoords, setShowManualCoords] = useState(false);

  // Town Manager Registration embedded inside Create Town
  const [registerManagerWithTown, setRegisterManagerWithTown] = useState(true);
  const [showManagerPassword, setShowManagerPassword] = useState(false);
  const [createManagerForm, setCreateManagerForm] = useState({
    name: '',
    email: '',
    phone: '',
    password: ''
  });

  const fetchTowns = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await getAdminTowns({
        search: search.trim(),
        isActive: statusFilter,
        page,
        limit: 10
      });
      if (res && res.success) {
        setTowns(res.data || []);
        setTotalPages(res.pages || 1);
        setTotalCount(res.total || 0);
      }
    } catch (err) {
      setError(err.message || 'Failed to load towns.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchTowns();
  }, [page, statusFilter]);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    setPage(1);
    fetchTowns();
  };

  // Open Details Modal
  const handleOpenDetails = async (town) => {
    setSelectedTown(town);
    setIsDetailsOpen(true);
    setDetailsLoading(true);
    try {
      const res = await getAdminTownDetails(town._id);
      if (res && res.success && res.data) {
        setDetailsStats(res.data.stats || {});
      }
    } catch {
      setDetailsStats({});
    } finally {
      setDetailsLoading(false);
    }
  };

  // Geocoding Helper: Calculates Coordinates from Address or Name
  const handleCalculateLocation = async () => {
    const query = formData.address.trim() || formData.name.trim();
    if (!query) {
      setFormError('Please enter a town name or physical address to calculate location.');
      return;
    }
    setGeocodingLoading(true);
    setFormError('');
    try {
      const res = await geocodeAddress(query, formData.district.trim() || '');
      if (res && res.success && res.data) {
        setFormData(prev => ({
          ...prev,
          lng: String(res.data.lng),
          lat: String(res.data.lat)
        }));
        setGeocodedData(res.data);
      }
    } catch (err) {
      setFormError(err.message || 'Geocoding failed. Please check the address or enter a major landmark.');
    } finally {
      setGeocodingLoading(false);
    }
  };

  // Open Edit Modal
  const handleOpenEdit = (town) => {
    setSelectedTown(town);
    setFormData({
      name: town.name,
      district: town.district || '',
      address: '',
      lng: town.location?.coordinates ? String(town.location.coordinates[0]) : '',
      lat: town.location?.coordinates ? String(town.location.coordinates[1]) : '',
      serviceRadiusKm: String(town.serviceRadiusKm || 20),
      isActive: town.isActive
    });
    setGeocodedData(null);
    setFormError('');
    setIsEditOpen(true);
  };

  // Open Create Modal
  const handleOpenCreate = () => {
    setFormData({
      name: '',
      district: '',
      address: '',
      lng: '',
      lat: '',
      serviceRadiusKm: '20',
      isActive: true
    });
    setGeocodedData(null);
    setCreateManagerForm({
      name: '',
      email: '',
      phone: '',
      password: ''
    });
    setRegisterManagerWithTown(true);
    setShowManagerPassword(false);
    setFormError('');
    setIsCreateOpen(true);
  };

  // Submit Create with Auto-Geocoding and Embedded Manager Provisioning
  const handleCreateSubmit = async (e) => {
    e.preventDefault();
    setFormError('');

    if (!formData.name.trim()) return setFormError('Town name is required.');
    const radius = parseFloat(formData.serviceRadiusKm) || 20;
    if (isNaN(radius) || radius < 1) return setFormError('Service radius must be at least 1 km.');
    if (isNaN(radius) || radius < 1) return setFormError('Service radius must be at least 1 km.');

    let lng = parseFloat(formData.lng);
    let lat = parseFloat(formData.lat);

    // If coordinates haven't been resolved, calculate via geocoder now
    if (isNaN(lng) || isNaN(lat)) {
      setGeocodingLoading(true);
      try {
        const query = formData.address.trim() || formData.name.trim();
        const geoRes = await geocodeAddress(query, formData.district.trim() || '');
        if (geoRes && geoRes.success && geoRes.data) {
          lng = geoRes.data.lng;
          lat = geoRes.data.lat;
        } else {
          return setFormError('Could not resolve GPS coordinates for this address. Please click "Fine-Tune Coordinates" to enter latitude/longitude.');
        }
      } catch (err) {
        return setFormError('GPS geocoding failed: ' + (err.message || 'Address not recognized') + '. Please click "Fine-Tune Coordinates" to enter coordinates manually.');
      } finally {
        setGeocodingLoading(false);
      }
    }

    if (registerManagerWithTown) {
      if (!createManagerForm.name.trim()) return setFormError('Manager full name is required.');
      if (!createManagerForm.email.trim()) return setFormError('Manager login email is required.');
      if (!createManagerForm.password || createManagerForm.password.length < 6) {
        return setFormError('Manager login password must be at least 6 characters.');
      }
    }

    setFormSubmitting(true);
    try {
      const payload = {
        name: formData.name.trim(),
        district: formData.district.trim(),
        address: formData.address.trim(),
        location: {
          type: 'Point',
          coordinates: [lng, lat]
        },
        serviceRadiusKm: radius,
        isActive: formData.isActive
      };

      if (registerManagerWithTown && createManagerForm.email.trim()) {
        payload.manager = {
          name: createManagerForm.name.trim(),
          email: createManagerForm.email.trim(),
          phone: createManagerForm.phone.trim(),
          password: createManagerForm.password
        };
      }

      await createAdminTown(payload);
      setIsCreateOpen(false);
      fetchTowns();
    } catch (err) {
      setFormError(err.message || 'Failed to create town.');
    } finally {
      setFormSubmitting(false);
    }
  };

  // Submit Edit
  const handleEditSubmit = async (e) => {
    e.preventDefault();
    setFormError('');
    if (!formData.name.trim()) return setFormError('Town name is required.');
    const radius = parseFloat(formData.serviceRadiusKm) || 20;
    if (isNaN(radius) || radius < 1) return setFormError('Service radius must be at least 1 km.');

    let lng = parseFloat(formData.lng);
    let lat = parseFloat(formData.lat);

    if (formData.address.trim() && (isNaN(lng) || isNaN(lat))) {
      setGeocodingLoading(true);
      try {
        const geoRes = await geocodeAddress(formData.address.trim(), formData.district.trim() || '');
        if (geoRes && geoRes.success && geoRes.data) {
          lng = geoRes.data.lng;
          lat = geoRes.data.lat;
        }
      } catch (err) {
        // preserve existing coordinates
        lng = selectedTown.location?.coordinates?.[0] || 92.0354;
        lat = selectedTown.location?.coordinates?.[1] || 26.4385;
      } finally {
        setGeocodingLoading(false);
      }
    }

    setFormSubmitting(true);
    try {
      await updateAdminTown(selectedTown._id, {
        name: formData.name.trim(),
        district: formData.district.trim(),
        location: {
          type: 'Point',
          coordinates: [lng, lat]
        },
        serviceRadiusKm: radius
      });
      setIsEditOpen(false);
      fetchTowns();
    } catch (err) {
      setFormError(err.message || 'Failed to update town.');
    } finally {
      setFormSubmitting(false);
    }
  };

  // Toggle Status
  const handleConfirmToggleStatus = async () => {
    if (!selectedTown) return;
    try {
      await toggleAdminTownStatus(selectedTown._id, !selectedTown.isActive);
      setIsStatusDialogOpen(false);
      fetchTowns();
    } catch (err) {
      alert(err.message || 'Failed to update town status.');
    }
  };

  // Location Manager Management Handlers
  const handleOpenManagerModal = (town) => {
    setSelectedTown(town);
    setManagerForm({
      name: town.manager?.name || '',
      email: town.manager?.email || '',
      phone: town.manager?.phone || '',
      password: ''
    });
    setManagerError('');
    setIsManagerModalOpen(true);
  };

  const handleManagerSubmit = async (e) => {
    e.preventDefault();
    if (!selectedTown) return;
    setManagerSubmitting(true);
    setManagerError('');
    try {
      await createLocationManager({
        ...managerForm,
        townId: selectedTown._id
      });
      setIsManagerModalOpen(false);
      fetchTowns();
    } catch (err) {
      setManagerError(err.message || 'Failed to assign location manager.');
    } finally {
      setManagerSubmitting(false);
    }
  };

  const handleDeactivateManager = async (managerId) => {
    if (!window.confirm('Deactivate this Location Manager and unassign them from the town?')) return;
    try {
      await toggleLocationManagerStatus(managerId, false);
      setIsManagerModalOpen(false);
      fetchTowns();
    } catch (err) {
      alert(err.message || 'Failed to deactivate manager.');
    }
  };

  const handleRemoveManager = async (managerId) => {
    if (!window.confirm('Permanently delete this Location Manager account? This cannot be undone.')) return;
    try {
      await deleteLocationManager(managerId);
      setIsManagerModalOpen(false);
      fetchTowns();
    } catch (err) {
      alert(err.message || 'Failed to delete manager.');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Towns & Geographic Coverage"
        subtitle="Manage launch towns, GPS boundaries, and hyperlocal delivery radii across the district"
        badge={<Badge variant="warning">{totalCount} Towns Configured</Badge>}
        action={
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              icon={RefreshCw}
              onClick={fetchTowns}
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
              Add Town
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

      {/* Filter and Search Bar */}
      <Card>
        <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
          <form onSubmit={handleSearchSubmit} className="flex-1 w-full sm:w-auto relative">
            <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              placeholder="Search towns by name..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-10 pr-4 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs text-[#171717] focus:outline-hidden focus:border-[#FFE500] focus:bg-white transition"
            />
          </form>

          <div className="flex items-center gap-3 w-full sm:w-auto">
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              className="px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs font-semibold text-gray-700 focus:outline-hidden focus:border-[#FFE500]"
            >
              <option value="">All Statuses</option>
              <option value="true">Active Only</option>
              <option value="false">Inactive Only</option>
            </select>
          </div>
        </div>
      </Card>

      {/* Towns Table & Mobile Cards */}
      <Card className="overflow-hidden p-0 bg-white">
        {/* Desktop Table View (>= 768px) */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-extrabold uppercase text-slate-500 tracking-wider">
                <th className="py-3.5 px-6">Town Name</th>
                <th className="py-3.5 px-6">District</th>
                <th className="py-3.5 px-6">Location Manager</th>
                <th className="py-3.5 px-6">Coordinates (Lng, Lat)</th>
                <th className="py-3.5 px-6">Service Radius</th>
                <th className="py-3.5 px-6">Status</th>
                <th className="py-3.5 px-6 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {towns.length === 0 ? (
                <tr>
                  <td colSpan="7" className="py-12 text-center text-slate-400 font-semibold">
                    {loading ? 'Loading towns...' : 'No towns found matching criteria.'}
                  </td>
                </tr>
              ) : (
                towns.map((t) => (
                  <tr key={t._id} className="hover:bg-slate-50/75 transition-colors">
                    <td className="py-4 px-6 font-extrabold text-slate-900">
                      <div className="flex items-center gap-2">
                        <Building2 size={16} className="text-amber-500" />
                        <span className="font-display text-sm font-bold">{t.name}</span>
                      </div>
                    </td>
                    <td className="py-4 px-6 text-slate-600 font-medium">{t.district || 'Darrang'}</td>
                    <td className="py-4 px-6">
                      {t.manager ? (
                        <div className="flex items-center gap-2">
                          <div className="w-7 h-7 rounded-full bg-emerald-100 text-emerald-800 flex items-center justify-center font-bold text-xs">
                            {t.manager.name?.charAt(0)?.toUpperCase() || 'M'}
                          </div>
                          <div>
                            <span className="font-bold text-slate-900 block">{t.manager.name}</span>
                            <span className="text-[11px] text-slate-500 font-mono block">{t.manager.phone || t.manager.email}</span>
                          </div>
                        </div>
                      ) : (
                        <button
                          onClick={() => handleOpenManagerModal(t)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 text-[11px] font-bold hover:bg-amber-100 transition"
                        >
                          <UserPlus size={13} />
                          <span>Assign Manager</span>
                        </button>
                      )}
                    </td>
                    <td className="py-4 px-6 font-mono text-[11px] text-slate-500">
                      {t.location?.coordinates ? `${t.location.coordinates[0].toFixed(4)}, ${t.location.coordinates[1].toFixed(4)}` : '—'}
                    </td>
                    <td className="py-4 px-6 font-semibold text-slate-700">
                      <span className="px-2 py-0.5 bg-blue-50 text-blue-700 border border-blue-200/60 rounded-md font-mono text-[11px]">
                        {t.serviceRadiusKm || 10} km
                      </span>
                    </td>
                    <td className="py-4 px-6">
                      <Badge variant={t.isActive ? 'success' : 'neutral'}>
                        {t.isActive ? 'Active' : 'Inactive'}
                      </Badge>
                    </td>
                    <td className="py-4 px-6 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          onClick={() => handleOpenManagerModal(t)}
                          title={t.manager ? 'Reassign / Update Manager' : 'Assign Location Manager'}
                          className="p-2 text-slate-500 hover:text-emerald-600 hover:bg-emerald-50 rounded-xl transition"
                        >
                          <UserPlus size={16} />
                        </button>
                        <button
                          onClick={() => handleOpenDetails(t)}
                          title="View Operational Metrics"
                          className="p-2 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded-xl transition"
                        >
                          <Eye size={16} />
                        </button>
                        <button
                          onClick={() => handleOpenEdit(t)}
                          title="Edit Town"
                          className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-xl transition"
                        >
                          <Edit size={16} />
                        </button>
                        <button
                          onClick={() => {
                            setSelectedTown(t);
                            setIsStatusDialogOpen(true);
                          }}
                          title={t.isActive ? 'Deactivate Town' : 'Activate Town'}
                          className={`p-2 rounded-xl transition ${
                            t.isActive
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
          {towns.length === 0 ? (
            <div className="py-12 text-center text-slate-400 text-xs font-semibold">
              {loading ? 'Loading towns...' : 'No towns found matching criteria.'}
            </div>
          ) : (
            towns.map((t) => (
              <div key={t._id} className="p-4 space-y-3 bg-white">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Building2 size={18} className="text-amber-500 shrink-0" />
                    <div>
                      <h4 className="font-display font-bold text-sm text-slate-900">{t.name}</h4>
                      <p className="text-[11px] text-slate-400">{t.district || 'Darrang'}</p>
                    </div>
                  </div>
                  <Badge variant={t.isActive ? 'success' : 'neutral'}>
                    {t.isActive ? 'Active' : 'Inactive'}
                  </Badge>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs py-1">
                  <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                    <span className="text-[10px] text-slate-400 uppercase font-bold block">Coverage Radius</span>
                    <span className="font-mono font-bold text-blue-700 text-xs mt-0.5 block">{t.serviceRadiusKm || 10} km</span>
                  </div>
                  <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                    <span className="text-[10px] text-slate-400 uppercase font-bold block">Coordinates</span>
                    <span className="font-mono text-[11px] text-slate-600 truncate mt-0.5 block">
                      {t.location?.coordinates ? `${t.location.coordinates[0].toFixed(2)}, ${t.location.coordinates[1].toFixed(2)}` : '—'}
                    </span>
                  </div>
                </div>

                {/* Location Manager Snippet */}
                <div className="bg-slate-50 p-3 rounded-xl border border-slate-100 flex items-center justify-between gap-2">
                  {t.manager ? (
                    <div className="flex items-center gap-2 truncate">
                      <div className="w-7 h-7 rounded-full bg-emerald-100 text-emerald-800 flex items-center justify-center font-bold text-xs shrink-0">
                        {t.manager.name?.charAt(0)?.toUpperCase() || 'M'}
                      </div>
                      <div className="truncate">
                        <span className="font-bold text-xs text-slate-900 block truncate">{t.manager.name}</span>
                        <span className="text-[10px] text-slate-500 font-mono block truncate">{t.manager.phone || t.manager.email}</span>
                      </div>
                    </div>
                  ) : (
                    <span className="text-xs text-slate-400 italic">No manager assigned</span>
                  )}
                  <button
                    onClick={() => handleOpenManagerModal(t)}
                    className="px-2.5 py-1.5 bg-amber-50 text-amber-800 border border-amber-200 rounded-lg text-xs font-bold hover:bg-amber-100 transition shrink-0 min-h-[36px]"
                  >
                    {t.manager ? 'Reassign' : '+ Assign'}
                  </button>
                </div>

                {/* Mobile Action Bar */}
                <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                  <button
                    onClick={() => handleOpenDetails(t)}
                    className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-bold transition min-h-[40px] flex items-center gap-1.5"
                  >
                    <Eye size={14} />
                    <span>Metrics</span>
                  </button>
                  <button
                    onClick={() => handleOpenEdit(t)}
                    className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-bold transition min-h-[40px] flex items-center gap-1.5"
                  >
                    <Edit size={14} />
                    <span>Edit</span>
                  </button>
                  <button
                    onClick={() => {
                      setSelectedTown(t);
                      setIsStatusDialogOpen(true);
                    }}
                    className={`px-3 py-2 rounded-xl text-xs font-bold transition min-h-[40px] flex items-center gap-1.5 ${
                      t.isActive
                        ? 'text-rose-600 bg-rose-50 hover:bg-rose-100'
                        : 'text-emerald-700 bg-emerald-50 hover:bg-emerald-100'
                    }`}
                  >
                    <Power size={14} />
                    <span>{t.isActive ? 'Deactivate' : 'Activate'}</span>
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Pagination footer */}
        {totalPages > 1 && (
          <div className="p-4 border-t border-[#E5E7EB] flex items-center justify-between text-xs text-gray-500 font-medium">
            <span>Page {page} of {totalPages} ({totalCount} towns)</span>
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

      {/* Modal: View Town Details */}
      <Modal
        isOpen={isDetailsOpen}
        onClose={() => setIsDetailsOpen(false)}
        title={selectedTown?.name || 'Town Details'}
        subtitle={`District: ${selectedTown?.district || 'Darrang'}`}
      >
        {detailsLoading ? (
          <div className="py-10 text-center text-xs text-gray-400 font-semibold">Loading operational metrics...</div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div className="bg-gray-50 p-3.5 rounded-xl border border-gray-100">
                <span className="text-[11px] font-bold text-gray-500 block">Active Shops</span>
                <span className="text-xl font-extrabold text-[#171717] mt-1 block">
                  {detailsStats?.activeShopsCount ?? 0} / {detailsStats?.totalShopsCount ?? 0}
                </span>
              </div>
              <div className="bg-gray-50 p-3.5 rounded-xl border border-gray-100">
                <span className="text-[11px] font-bold text-gray-500 block">Stationed Riders</span>
                <span className="text-xl font-extrabold text-[#171717] mt-1 block">
                  {detailsStats?.activeRidersCount ?? 0} Active
                </span>
              </div>
              <div className="bg-gray-50 p-3.5 rounded-xl border border-gray-100">
                <span className="text-[11px] font-bold text-gray-500 block">Total Orders</span>
                <span className="text-xl font-extrabold text-[#171717] mt-1 block">
                  {detailsStats?.totalOrdersCount ?? 0}
                </span>
              </div>
            </div>

            <div className="bg-gray-50 p-3.5 rounded-xl border border-gray-100 text-xs space-y-1.5">
              <div className="flex justify-between">
                <span className="text-gray-500">Service Coverage Radius:</span>
                <span className="font-bold text-[#171717]">{selectedTown?.serviceRadiusKm} km</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">Center Pin Coordinates:</span>
                <span className="font-mono text-gray-700">
                  {selectedTown?.location?.coordinates ? `${selectedTown.location.coordinates[0]}, ${selectedTown.location.coordinates[1]}` : '—'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">Delivered Orders:</span>
                <span className="font-bold text-emerald-600">{detailsStats?.deliveredOrdersCount ?? 0}</span>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Modal: Create Town */}
      <Modal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        title="Onboard New Launch Town"
        subtitle="Establish geographic coverage boundary and center GPS point"
      >
        <form onSubmit={handleCreateSubmit} className="space-y-4 text-xs">
          {formError && (
            <div className="p-3 bg-red-50 text-red-700 rounded-xl border border-red-200">
              {formError}
            </div>
          )}

          <div>
            <label className="block font-bold text-gray-700 mb-1">Town Name *</label>
            <input
              type="text"
              required
              placeholder="e.g. Central Town"
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              className="w-full px-3.5 py-2 bg-gray-50 border border-gray-200 rounded-xl font-semibold text-[#171717]"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-gray-700 mb-1">District</label>
              <input
                type="text"
                placeholder="e.g. Kamrup Metro, Darrang"
                value={formData.district}
                onChange={(e) => setFormData({ ...formData, district: e.target.value })}
                className="w-full px-3.5 py-2 bg-gray-50 border border-gray-200 rounded-xl text-[#171717]"
              />
            </div>
            <div>
              <label className="block font-bold text-gray-700 mb-1">Service Radius (km) *</label>
              <input
                type="number"
                min="1"
                step="any"
                required
                value={formData.serviceRadiusKm}
                onChange={(e) => setFormData({ ...formData, serviceRadiusKm: e.target.value })}
                className="w-full px-3.5 py-2 bg-gray-50 border border-gray-200 rounded-xl text-[#171717]"
              />
            </div>
          </div>

          {/* Physical Address & Auto-Geocoding */}
          <div>
            <label className="block font-bold text-gray-700 mb-1">
              Hub Physical Address / Central Landmark *
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                required
                placeholder="e.g. Civil Hospital, Mangaldai"
                value={formData.address}
                onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                className="w-full px-3.5 py-2 bg-gray-50 border border-gray-200 rounded-xl font-medium text-[#171717]"
              />
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={handleCalculateLocation}
                loading={geocodingLoading}
                icon={Compass}
                className="shrink-0 font-bold"
              >
                Calculate Location
              </Button>
            </div>

            {/* Quick-Select Landmark Chips for Darrang */}
            <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="text-gray-400 font-bold text-[10px] uppercase">Quick Select:</span>
              {[
                'Civil Hospital, Mangaldai',
                'Gandhi Maidan, Mangaldai',
                'Kharupetia Market',
                'Sipajhar Bus Stand',
                'Dalgaon Chowk',
                'Dhula',
                'PIN 784125'
              ].map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={async () => {
                    const query = chip.replace('PIN ', '');
                    setFormData(prev => ({ ...prev, address: query }));
                    setGeocodingLoading(true);
                    setFormError('');
                    try {
                      const res = await geocodeAddress(query, formData.district.trim() || '');
                      if (res && res.success && res.data) {
                        setFormData(prev => ({
                          ...prev,
                          address: query,
                          lng: String(res.data.lng),
                          lat: String(res.data.lat)
                        }));
                        setGeocodedData(res.data);
                      }
                    } catch (err) {
                      setFormError(err.message || 'Geocoding failed.');
                    } finally {
                      setGeocodingLoading(false);
                    }
                  }}
                  className="px-2 py-0.5 bg-gray-100 hover:bg-[#FFE500]/40 hover:border-amber-400 border border-gray-200 rounded-md text-gray-700 transition font-medium"
                >
                  {chip}
                </button>
              ))}
            </div>

            <p className="text-[11px] text-gray-500 mt-1.5">
              💡 <strong>Best format:</strong> <code>[Landmark/Hospital/Market], [Town]</code> (e.g. <em>Civil Hospital, Mangaldai</em>, <em>Daily Market, Kharupetia</em>, or PIN code like <em>784125</em>). Avoid shop unit numbers.
            </p>
          </div>

          <ShopLocationPickerMap
            lat={formData.lat}
            lng={formData.lng}
            entityLabel="Town"
            onChange={({ lat: nextLat, lng: nextLng }) => {
              setFormData((prev) => ({
                ...prev,
                lat: String(nextLat),
                lng: String(nextLng),
              }));
              setGeocodedData({ lat: nextLat, lng: nextLng });
            }}
          />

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
                Town Hub Pin Fine-Tuning (Optional)
              </span>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] font-bold text-gray-600 mb-0.5">Latitude (° N)</label>
                  <input
                    type="number"
                    step="0.0001"
                    placeholder="26.4385"
                    value={formData.lat}
                    onChange={(e) => setFormData(prev => ({ ...prev, lat: e.target.value }))}
                    className="w-full px-3 py-1.5 bg-white border border-gray-200 rounded-lg font-mono text-xs focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-gray-600 mb-0.5">Longitude (° E)</label>
                  <input
                    type="number"
                    step="0.0001"
                    placeholder="92.0354"
                    value={formData.lng}
                    onChange={(e) => setFormData(prev => ({ ...prev, lng: e.target.value }))}
                    className="w-full px-3 py-1.5 bg-white border border-gray-200 rounded-lg font-mono text-xs focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Calculated Coordinates Badge / Display - Fully Responsive for Desktop & Mobile */}
          {formData.lat && formData.lng && (
            <div className="p-3 sm:p-3.5 bg-emerald-50/90 border border-emerald-200/90 rounded-xl text-emerald-950 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <div className="w-8 h-8 rounded-lg bg-emerald-100 border border-emerald-200/60 text-emerald-700 flex items-center justify-center shrink-0">
                  <MapPin size={16} className="text-emerald-700" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-extrabold text-xs text-emerald-950">GPS Coordinates Detected</span>
                    <span className="hidden sm:inline-block w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
                    <span className="text-[11px] font-mono font-bold text-emerald-800 bg-white/80 border border-emerald-200/80 px-2 py-0.5 rounded-md shrink-0">
                      {Number(formData.lat).toFixed(4)}° N, {Number(formData.lng).toFixed(4)}° E
                    </span>
                  </div>
                  {geocodedData?.displayName && (
                    <p className="text-[11px] text-emerald-700/90 truncate mt-0.5" title={geocodedData.displayName}>
                      📍 {geocodedData.displayName}
                    </p>
                  )}
                </div>
              </div>
              <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0 pt-2 sm:pt-0 border-t border-emerald-200/60 sm:border-0">
                <Badge variant="success" className="px-2 py-0.5 text-[10px] font-bold shrink-0 whitespace-nowrap">Auto-Geocoded</Badge>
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



          {/* Direct Town Location Manager Registration */}
          <div className="pt-3 border-t border-gray-200 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <UserPlus size={16} className="text-[#171717]" />
                <span className="font-extrabold text-[#171717] text-xs uppercase tracking-wider">
                  Assign Town Manager
                </span>
              </div>
              <label className="flex items-center gap-2 cursor-pointer text-xs font-bold text-gray-700">
                <input
                  type="checkbox"
                  checked={registerManagerWithTown}
                  onChange={(e) => setRegisterManagerWithTown(e.target.checked)}
                  className="w-4 h-4 rounded text-[#171717] focus:ring-[#FFE500]"
                />
                <span>Register Manager Login Profile</span>
              </label>
            </div>

            {registerManagerWithTown && (
              <div className="p-3.5 bg-gray-50 border border-gray-200 rounded-xl space-y-3">
                <p className="text-[11px] text-gray-600 leading-snug">
                  This profile enables the Town Manager to immediately log in at <code className="bg-white px-1 py-0.5 rounded border border-gray-200">/login</code> to manage orders, products, and shops in this town.
                </p>

                <div>
                  <label className="block font-bold text-gray-700 mb-1">Manager Full Name *</label>
                  <input
                    type="text"
                    required={registerManagerWithTown}
                    placeholder="e.g. Rahul Sharma"
                    value={createManagerForm.name}
                    onChange={(e) => setCreateManagerForm({ ...createManagerForm, name: e.target.value })}
                    className="w-full px-3.5 py-2 bg-white border border-gray-200 rounded-xl font-medium text-[#171717]"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-gray-700 mb-1">Manager Login Email *</label>
                    <input
                      type="email"
                      required={registerManagerWithTown}
                      placeholder="manager.mangaldai@jesfi.local"
                      value={createManagerForm.email}
                      onChange={(e) => setCreateManagerForm({ ...createManagerForm, email: e.target.value })}
                      className="w-full px-3.5 py-2 bg-white border border-gray-200 rounded-xl font-medium text-[#171717]"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-gray-700 mb-1">Contact Phone Number *</label>
                    <input
                      type="tel"
                      required={registerManagerWithTown}
                      placeholder="+91 9876543210"
                      value={createManagerForm.phone}
                      onChange={(e) => setCreateManagerForm({ ...createManagerForm, phone: e.target.value })}
                      className="w-full px-3.5 py-2 bg-white border border-gray-200 rounded-xl font-medium text-[#171717]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-bold text-gray-700 mb-1">Login Password * (min 6 characters)</label>
                  <div className="relative">
                    <input
                      type={showManagerPassword ? 'text' : 'password'}
                      required={registerManagerWithTown}
                      minLength={6}
                      placeholder="Create a strong password"
                      value={createManagerForm.password}
                      onChange={(e) => setCreateManagerForm({ ...createManagerForm, password: e.target.value })}
                      className="w-full pl-3.5 pr-10 py-2 bg-white border border-gray-200 rounded-xl font-mono text-[#171717]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowManagerPassword(!showManagerPassword)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                    >
                      {showManagerPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="pt-2 flex justify-end gap-2">
            <Button variant="outline" size="sm" type="button" onClick={() => setIsCreateOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" type="submit" loading={formSubmitting}>
              Create Town
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal: Edit Town */}
      <Modal
        isOpen={isEditOpen}
        onClose={() => setIsEditOpen(false)}
        title={`Edit Town: ${selectedTown?.name}`}
        subtitle="Update service radius or location boundaries"
      >
        <form onSubmit={handleEditSubmit} className="space-y-4 text-xs">
          {formError && (
            <div className="p-3 bg-red-50 text-red-700 rounded-xl border border-red-200">
              {formError}
            </div>
          )}

          <div>
            <label className="block font-bold text-gray-700 mb-1">Town Name *</label>
            <input
              type="text"
              required
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              className="w-full px-3.5 py-2 bg-gray-50 border border-gray-200 rounded-xl font-semibold text-[#171717]"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-gray-700 mb-1">District</label>
              <input
                type="text"
                placeholder="e.g. Kamrup Metro, Darrang"
                value={formData.district}
                onChange={(e) => setFormData({ ...formData, district: e.target.value })}
                className="w-full px-3.5 py-2 bg-gray-50 border border-gray-200 rounded-xl text-[#171717]"
              />
            </div>
            <div>
              <label className="block font-bold text-gray-700 mb-1">Service Radius (km) *</label>
              <input
                type="number"
                min="1"
                step="any"
                required
                value={formData.serviceRadiusKm}
                onChange={(e) => setFormData({ ...formData, serviceRadiusKm: e.target.value })}
                className="w-full px-3.5 py-2 bg-gray-50 border border-gray-200 rounded-xl text-[#171717]"
              />
            </div>
          </div>

          <div>
            <label className="block font-bold text-gray-700 mb-1">
              Update Address / Landmark
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="Enter new landmark or street to recalculate coordinates..."
                value={formData.address}
                onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                className="w-full px-3.5 py-2 bg-gray-50 border border-gray-200 rounded-xl font-medium text-[#171717]"
              />
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={handleCalculateLocation}
                loading={geocodingLoading}
                icon={Compass}
                className="shrink-0 font-bold"
              >
                Recalculate
              </Button>
            </div>
          </div>

          {formData.lat && formData.lng && (
            <div className="p-3 sm:p-3.5 bg-emerald-50/90 border border-emerald-200/90 rounded-xl text-emerald-950 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <div className="w-8 h-8 rounded-lg bg-emerald-100 border border-emerald-200/60 text-emerald-700 flex items-center justify-center shrink-0">
                  <MapPin size={16} className="text-emerald-700" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-extrabold text-xs text-emerald-950">GPS Coordinates Detected</span>
                    <span className="hidden sm:inline-block w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
                    <span className="text-[11px] font-mono font-bold text-emerald-800 bg-white/80 border border-emerald-200/80 px-2 py-0.5 rounded-md shrink-0">
                      {Number(formData.lat).toFixed(4)}° N, {Number(formData.lng).toFixed(4)}° E
                    </span>
                  </div>
                  {geocodedData?.displayName ? (
                    <p className="text-[11px] text-emerald-700/90 truncate mt-0.5" title={geocodedData.displayName}>
                      📍 {geocodedData.displayName}
                    </p>
                  ) : (
                    <p className="text-[11px] text-emerald-700/90 truncate mt-0.5">
                      📍 {formData.address || `${formData.name}${formData.district ? `, ${formData.district}` : ''}, Assam`}
                    </p>
                  )}
                </div>
              </div>
              <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0 pt-2 sm:pt-0 border-t border-emerald-200/60 sm:border-0">
                <Badge variant="success" className="px-2 py-0.5 text-[10px] font-bold shrink-0 whitespace-nowrap">Auto-Geocoded</Badge>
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

          {/* Optional Manual GPS Fine-Tuning in Edit Modal */}
          <ShopLocationPickerMap
            lat={formData.lat}
            lng={formData.lng}
            entityLabel="Town"
            onChange={({ lat: nextLat, lng: nextLng }) => {
              setFormData((prev) => ({
                ...prev,
                lat: String(nextLat),
                lng: String(nextLng),
              }));
              setGeocodedData({ lat: nextLat, lng: nextLng });
            }}
          />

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
                Town Hub Pin Fine-Tuning (Optional)
              </span>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] font-bold text-gray-600 mb-0.5">Latitude (° N)</label>
                  <input
                    type="number"
                    step="0.0001"
                    placeholder="26.4385"
                    value={formData.lat}
                    onChange={(e) => setFormData(prev => ({ ...prev, lat: e.target.value }))}
                    className="w-full px-3 py-1.5 bg-white border border-gray-200 rounded-lg font-mono text-xs focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-gray-600 mb-0.5">Longitude (° E)</label>
                  <input
                    type="number"
                    step="0.0001"
                    placeholder="92.0354"
                    value={formData.lng}
                    onChange={(e) => setFormData(prev => ({ ...prev, lng: e.target.value }))}
                    className="w-full px-3 py-1.5 bg-white border border-gray-200 rounded-lg font-mono text-xs focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
                  />
                </div>
              </div>
            </div>
          )}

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

      {/* Modal: Assign / Provision Location Manager */}
      <Modal
        isOpen={isManagerModalOpen}
        onClose={() => setIsManagerModalOpen(false)}
        title={`Location Manager: ${selectedTown?.name}`}
        subtitle="1 Location = 1 Manager. The manager has full authority to manage all shops and products in this town."
      >
        <form onSubmit={handleManagerSubmit} className="space-y-4 text-xs">
          {managerError && (
            <div className="p-3 bg-red-50 text-red-700 rounded-xl border border-red-200">
              {managerError}
            </div>
          )}

          {selectedTown?.manager && (
            <div className="p-3 bg-emerald-50 rounded-xl border border-emerald-200 text-emerald-800 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="font-bold">Currently Assigned Manager</p>
                <p className="text-[11px] text-emerald-700 font-mono mt-0.5 truncate">
                  {selectedTown.manager.name} ({selectedTown.manager.phone || selectedTown.manager.email})
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => handleDeactivateManager(selectedTown.manager._id || selectedTown.manager.id)}
                  className="px-2.5 py-1 text-[11px] font-bold text-amber-800 bg-amber-100 hover:bg-amber-200 rounded-lg transition"
                >
                  Deactivate
                </button>
                <button
                  type="button"
                  onClick={() => handleRemoveManager(selectedTown.manager._id || selectedTown.manager.id)}
                  className="px-2.5 py-1 text-[11px] font-bold text-red-700 bg-red-100 hover:bg-red-200 rounded-lg transition"
                >
                  Delete
                </button>
              </div>
            </div>
          )}

          <div>
            <label className="block font-bold text-gray-700 mb-1">Manager Full Name *</label>
            <input
              type="text"
              required
              placeholder="e.g. Rahul Sharma"
              value={managerForm.name}
              onChange={(e) => setManagerForm({ ...managerForm, name: e.target.value })}
              className="w-full px-3.5 py-2 bg-gray-50 border border-gray-200 rounded-xl font-semibold text-[#171717]"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-gray-700 mb-1">Email Address *</label>
              <input
                type="email"
                required
                placeholder="manager@jesfi.in"
                value={managerForm.email}
                onChange={(e) => setManagerForm({ ...managerForm, email: e.target.value })}
                className="w-full px-3.5 py-2 bg-gray-50 border border-gray-200 rounded-xl text-[#171717]"
              />
            </div>
            <div>
              <label className="block font-bold text-gray-700 mb-1">Phone Number (10 digits) *</label>
              <input
                type="tel"
                required
                placeholder="9876543210"
                value={managerForm.phone}
                onChange={(e) => setManagerForm({ ...managerForm, phone: e.target.value })}
                className="w-full px-3.5 py-2 bg-gray-50 border border-gray-200 rounded-xl text-[#171717]"
              />
            </div>
          </div>

          <div>
            <label className="block font-bold text-gray-700 mb-1">
              {selectedTown?.manager ? 'New Password (leave blank to keep current)' : 'Password (min 6 characters) *'}
            </label>
            <input
              type="password"
              required={!selectedTown?.manager}
              minLength={6}
              placeholder="••••••••"
              value={managerForm.password}
              onChange={(e) => setManagerForm({ ...managerForm, password: e.target.value })}
              className="w-full px-3.5 py-2 bg-gray-50 border border-gray-200 rounded-xl font-mono text-[#171717]"
            />
          </div>

          <div className="pt-2 flex justify-end gap-2">
            <Button variant="outline" size="sm" type="button" onClick={() => setIsManagerModalOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" type="submit" loading={managerSubmitting}>
              {selectedTown?.manager ? 'Update Manager' : 'Assign Manager'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Confirmation Dialog for Status Toggle */}
      <ConfirmDialog
        isOpen={isStatusDialogOpen}
        onClose={() => setIsStatusDialogOpen(false)}
        onConfirm={handleConfirmToggleStatus}
        title={selectedTown?.isActive ? 'Deactivate Town?' : 'Activate Town?'}
        message={
          selectedTown?.isActive
            ? `Are you sure you want to deactivate ${selectedTown?.name}? Shops in this town will no longer receive customer orders until reactivated.`
            : `Activate ${selectedTown?.name} to allow partner shops and delivery partners to service customers.`
        }
        confirmText={selectedTown?.isActive ? 'Deactivate Town' : 'Activate Town'}
        variant={selectedTown?.isActive ? 'danger' : 'primary'}
      />
    </div>
  );
}
