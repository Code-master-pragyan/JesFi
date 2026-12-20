import React, { useState, useEffect } from 'react';
import {
  Truck,
  Plus,
  Search,
  RefreshCw,
  Edit,
  Power,
  Trash2,
  Building2,
  Phone,
  Mail,
  ShieldCheck,
  AlertCircle,
  Package,
  CheckCircle,
  Users,
  Route
} from 'lucide-react';
import RiderDateFilterBar from '../../components/riders/RiderDateFilterBar';
import RiderTripsModal from '../../components/riders/RiderTripsModal';
import { getTodayIstDateStr, formatDateDisplayLabel, formatKm } from '../../utils/dateUtils';
import PageHeader from '../../components/common/PageHeader';
import Card from '../../components/common/Card';
import Badge from '../../components/common/Badge';
import Button from '../../components/common/Button';
import Modal from '../../components/common/Modal';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import {
  getAdminRiders,
  createAdminRider,
  updateAdminRider,
  toggleAdminRiderStatus,
  deleteAdminRider,
  toggleLocationManagerStatus,
  deleteLocationManager,
  getAdminTowns,
  getAdminUsers
} from '../../api/admin';

export default function AdminRiders() {
  const [activeTab, setActiveTab] = useState('riders'); // 'riders' | 'all_users'
  const [riders, setRiders] = useState([]);
  const [users, setUsers] = useState([]);
  const [towns, setTowns] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Filters & Pagination
  const [search, setSearch] = useState('');
  const [selectedTown, setSelectedTown] = useState('');
  const [selectedStatus, setSelectedStatus] = useState('');
  const [selectedDate, setSelectedDate] = useState(getTodayIstDateStr());
  const [tripsModalRider, setTripsModalRider] = useState(null);
  const [userRoleFilter, setUserRoleFilter] = useState('customer');
  const [roleCounts, setRoleCounts] = useState({
    all: 0,
    customer: 0,
    rider: 0,
    shop_manager: 0,
    super_admin: 0
  });
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);

  // Modals
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isStatusDialogOpen, setIsStatusDialogOpen] = useState(false);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [actionTarget, setActionTarget] = useState(null); // rider or manager for status/delete actions

  // Selected Rider
  const [selectedRider, setSelectedRider] = useState(null);

  // Form State
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    phone: '',
    password: '',
    town: ''
  });
  const [formSubmitting, setFormSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  // Load towns for dropdown
  const loadTowns = async () => {
    try {
      const res = await getAdminTowns({ limit: 100 });
      setTowns(res.data || []);
    } catch {
      // Ignore
    }
  };

  const fetchRiders = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await getAdminRiders({
        search: search.trim(),
        town: selectedTown,
        isActive: selectedStatus,
        date: selectedDate,
        page,
        limit: 10
      });
      if (res && res.success) {
        setRiders(res.data || []);
        setTotalPages(res.pages || 1);
        setTotalCount(res.total || 0);
      }
    } catch (err) {
      setError(err.message || 'Failed to retrieve delivery fleet.');
    } finally {
      setLoading(false);
    }
  };

  const fetchUsers = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await getAdminUsers({
        search: search.trim(),
        role: userRoleFilter,
        page,
        limit: 10
      });
      if (res && res.success) {
        setUsers(res.data || []);
        setTotalPages(res.pages || 1);
        setTotalCount(res.total || 0);
        if (res.roleCounts) {
          setRoleCounts(res.roleCounts);
        }
      }
    } catch (err) {
      setError(err.message || 'Failed to retrieve users.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTowns();
  }, []);

  useEffect(() => {
    if (activeTab === 'riders') {
      fetchRiders();
    } else {
      fetchUsers();
    }
  }, [page, activeTab, selectedTown, selectedStatus, selectedDate, userRoleFilter]);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    setPage(1);
    if (activeTab === 'riders') fetchRiders();
    else fetchUsers();
  };

  // Open Create Rider
  const handleOpenCreate = () => {
    setFormData({
      name: '',
      email: '',
      phone: '+91',
      password: '',
      town: ''
    });
    setFormError('');
    setIsCreateOpen(true);
  };

  // Open Edit Rider
  const handleOpenEdit = (rider) => {
    setSelectedRider(rider);
    setFormData({
      name: rider.name,
      email: rider.email,
      phone: rider.phone,
      password: '',
      town: rider.town?._id || rider.town || ''
    });
    setFormError('');
    setIsEditOpen(true);
  };

  // Submit Create Rider
  const handleCreateSubmit = async (e) => {
    e.preventDefault();
    setFormError('');

    if (!formData.name.trim()) return setFormError('Rider name is required.');
    if (!formData.email.trim()) return setFormError('Email address is required.');
    if (!formData.phone.trim()) return setFormError('Phone number is required.');
    if (!formData.password || formData.password.length < 6) {
      return setFormError('Password must be at least 6 characters.');
    }

    setFormSubmitting(true);
    try {
      await createAdminRider({
        name: formData.name.trim(),
        email: formData.email.trim().toLowerCase(),
        phone: formData.phone.trim(),
        password: formData.password,
        town: formData.town || null
      });
      setIsCreateOpen(false);
      fetchRiders();
    } catch (err) {
      setFormError(err.message || 'Failed to provision rider.');
    } finally {
      setFormSubmitting(false);
    }
  };

  // Submit Edit Rider
  const handleEditSubmit = async (e) => {
    e.preventDefault();
    setFormError('');

    if (!formData.name.trim()) return setFormError('Rider name is required.');
    if (!formData.phone.trim()) return setFormError('Phone number is required.');

    setFormSubmitting(true);
    try {
      await updateAdminRider(selectedRider._id, {
        name: formData.name.trim(),
        phone: formData.phone.trim(),
        town: formData.town || null
      });
      setIsEditOpen(false);
      fetchRiders();
    } catch (err) {
      setFormError(err.message || 'Failed to update rider.');
    } finally {
      setFormSubmitting(false);
    }
  };

  // Toggle Rider or Manager Active Status
  const handleConfirmToggleStatus = async () => {
    const target = actionTarget || selectedRider;
    if (!target) return;
    try {
      if (target.role === 'shop_manager') {
        await toggleLocationManagerStatus(target._id, !target.isActive);
      } else {
        await toggleAdminRiderStatus(target._id, !target.isActive);
      }
      setIsStatusDialogOpen(false);
      setActionTarget(null);
      if (activeTab === 'riders') fetchRiders();
      else fetchUsers();
    } catch (err) {
      alert(err.message || 'Failed to update account status.');
    }
  };

  // Delete Rider or Manager Account Permanently
  const handleConfirmDeleteAccount = async () => {
    const target = actionTarget || selectedRider;
    if (!target) return;
    try {
      if (target.role === 'shop_manager') {
        await deleteLocationManager(target._id);
      } else {
        await deleteAdminRider(target._id);
      }
      setIsDeleteDialogOpen(false);
      setActionTarget(null);
      if (activeTab === 'riders') fetchRiders();
      else fetchUsers();
    } catch (err) {
      alert(err.message || 'Failed to delete account.');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Delivery Fleet & User Directory"
        subtitle="Provision town riders, manage delivery fleets, and audit platform account access"
        badge={<Badge variant="warning">{totalCount} {activeTab === 'riders' ? 'Riders' : 'Users'}</Badge>}
        action={
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              icon={RefreshCw}
              onClick={activeTab === 'riders' ? fetchRiders : fetchUsers}
              loading={loading}
            >
              Refresh
            </Button>
            {activeTab === 'riders' && (
              <Button
                variant="primary"
                size="sm"
                icon={Plus}
                onClick={handleOpenCreate}
              >
                Provision Rider
              </Button>
            )}
          </div>
        }
      />

      {error && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 flex items-center gap-3 text-red-700 text-sm">
          <AlertCircle size={18} />
          <span>{error}</span>
        </div>
      )}

      {/* Tabs */}
      <div className="flex gap-2 border-b border-gray-200 pb-2">
        <button
          onClick={() => {
            setActiveTab('riders');
            setPage(1);
          }}
          className={`px-4 py-2 rounded-xl text-xs font-extrabold transition flex items-center gap-2 ${
            activeTab === 'riders'
              ? 'bg-[#171717] text-white shadow-xs'
              : 'text-gray-500 hover:text-gray-900 bg-white'
          }`}
        >
          <Truck size={14} />
          <span>Town Delivery Fleets</span>
        </button>
        <button
          onClick={() => {
            setActiveTab('all_users');
            setPage(1);
          }}
          className={`px-4 py-2 rounded-xl text-xs font-extrabold transition flex items-center gap-2 ${
            activeTab === 'all_users'
              ? 'bg-[#171717] text-white shadow-xs'
              : 'text-gray-500 hover:text-gray-900 bg-white'
          }`}
        >
          <Users size={14} />
          <span>Platform Users (All Roles)</span>
        </button>
      </div>

      {/* Per-Day Delivery KM Date Selector & Summary */}
      {activeTab === 'riders' && (
        <div className="space-y-3">
          <RiderDateFilterBar
            selectedDate={selectedDate}
            onChangeDate={(nextDate) => {
              setSelectedDate(nextDate);
              setPage(1);
            }}
          />
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <Card className="p-3.5 bg-white border-l-4 border-l-blue-500">
              <span className="text-[11px] font-bold text-slate-500 uppercase block">
                Fleet Delivery KM ({formatDateDisplayLabel(selectedDate)})
              </span>
              <span className="text-xl font-black text-slate-900 mt-1 block font-mono">
                {formatKm(riders.reduce((sum, r) => sum + (Number(r.dailyDistanceKm) || 0), 0))}
              </span>
            </Card>
            <Card className="p-3.5 bg-white border-l-4 border-l-emerald-500">
              <span className="text-[11px] font-bold text-slate-500 uppercase block">
                Completed Deliveries ({formatDateDisplayLabel(selectedDate)})
              </span>
              <span className="text-xl font-black text-emerald-700 mt-1 block font-mono">
                {riders.reduce((sum, r) => sum + (Number(r.dailyDeliveredCount) || 0), 0)}
              </span>
            </Card>
            <Card className="p-3.5 bg-white border-l-4 border-l-amber-500 col-span-2 sm:col-span-1">
              <span className="text-[11px] font-bold text-slate-500 uppercase block">
                Active Riders on Page
              </span>
              <span className="text-xl font-black text-slate-900 mt-1 block font-mono">
                {riders.filter((r) => r.isActive).length} / {riders.length}
              </span>
            </Card>
          </div>
        </div>
      )}

      {/* Filters Bar */}
      <Card>
        <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
          <form onSubmit={handleSearchSubmit} className="flex-1 w-full sm:w-auto relative">
            <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              placeholder={activeTab === 'riders' ? 'Search riders by name, phone or email...' : 'Search users...'}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-10 pr-4 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs text-[#171717] focus:outline-hidden focus:border-[#FFE500]"
            />
          </form>

          {activeTab === 'riders' ? (
            <div className="flex items-center gap-2.5 w-full sm:w-auto">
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
                  <option key={t._id} value={t._id}>{t.name}</option>
                ))}
              </select>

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
          ) : (
            <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto">
              {[
                { id: 'customer', label: 'Customers', count: roleCounts.customer },
                { id: 'rider', label: 'Riders', count: roleCounts.rider },
                { id: 'shop_manager', label: 'Managers', count: roleCounts.shop_manager },
                { id: 'super_admin', label: 'Admins', count: roleCounts.super_admin },
                { id: '', label: 'All', count: roleCounts.all }
              ].map((cat) => (
                <button
                  key={cat.id || 'all'}
                  type="button"
                  onClick={() => {
                    setUserRoleFilter(cat.id);
                    setPage(1);
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-extrabold transition flex items-center gap-1.5 border ${
                    userRoleFilter === cat.id
                      ? 'bg-[#171717] text-white border-[#171717]'
                      : 'bg-gray-50 text-gray-600 border-gray-200 hover:bg-gray-100'
                  }`}
                >
                  <span>{cat.label}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold ${
                      userRoleFilter === cat.id
                        ? 'bg-[#FFE500] text-[#171717]'
                        : 'bg-gray-200 text-gray-700'
                    }`}
                  >
                    {cat.count}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </Card>

      {/* Main Table & Mobile Cards */}
      <Card className="overflow-hidden p-0 bg-white">
        {/* Desktop Table View (>= 768px) */}
        <div className="hidden md:block overflow-x-auto">
          {activeTab === 'riders' ? (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-extrabold uppercase text-slate-500 tracking-wider">
                  <th className="py-3.5 px-6">Delivery Partner</th>
                  <th className="py-3.5 px-6">Contact</th>
                  <th className="py-3.5 px-6">Assigned Town</th>
                  <th className="py-3.5 px-6">Active Deliveries</th>
                  <th className="py-3.5 px-6">KM ({formatDateDisplayLabel(selectedDate)})</th>
                  <th className="py-3.5 px-6">Completed</th>
                  <th className="py-3.5 px-6">COD Held</th>
                  <th className="py-3.5 px-6">Status</th>
                  <th className="py-3.5 px-6 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {riders.length === 0 ? (
                  <tr>
                    <td colSpan="9" className="py-12 text-center text-slate-400 font-semibold">
                      {loading ? 'Loading delivery fleet...' : 'No riders found.'}
                    </td>
                  </tr>
                ) : (
                  riders.map((r) => (
                    <tr key={r._id} className="hover:bg-slate-50/75 transition-colors">
                      <td className="py-4 px-6 font-extrabold text-slate-900">
                        <div className="flex items-center gap-2">
                          <Truck size={16} className="text-amber-500" />
                          <span className="font-display text-sm font-bold">{r.name}</span>
                        </div>
                      </td>
                      <td className="py-4 px-6">
                        <div className="text-slate-800 font-semibold font-mono">{r.phone}</div>
                        <div className="text-[10px] text-slate-400 truncate max-w-[160px]">{r.email}</div>
                      </td>
                      <td className="py-4 px-6 text-slate-700 font-medium">
                        {r.town?.name || 'All Towns (District-Wide)'}
                      </td>
                      <td className="py-4 px-6">
                        <span className={`px-2 py-0.5 rounded-full font-extrabold text-[11px] ${
                          (r.stats?.activeDeliveriesCount ?? r.activeDeliveries ?? 0) > 0
                            ? 'bg-blue-100 text-blue-700'
                            : 'bg-slate-100 text-slate-500'
                        }`}>
                          {r.stats?.activeDeliveriesCount ?? r.activeDeliveries ?? 0} active
                        </span>
                      </td>
                      <td className="py-4 px-6">
                        <button
                          type="button"
                          onClick={() => setTripsModalRider(r)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-900 border border-blue-200 font-mono font-extrabold text-xs transition"
                          title="View pickup-to-delivery KM breakdown"
                        >
                          <Route size={13} className="text-blue-600" />
                          <span>{formatKm(r.dailyDistanceKm)}</span>
                          <span className="text-[10px] font-sans font-semibold text-blue-700">
                            ({r.dailyDeliveredCount || 0})
                          </span>
                        </button>
                      </td>
                      <td className="py-4 px-6 font-extrabold text-slate-900 font-mono">
                        {r.stats?.completedDeliveriesCount || 0}
                      </td>
                      <td className="py-4 px-6 font-mono font-extrabold text-amber-700">
                        ₹{Number(r.stats?.pendingCodAmount || 0).toLocaleString('en-IN')}
                      </td>
                      <td className="py-4 px-6">
                        <Badge variant={r.isActive ? 'success' : 'neutral'}>
                          {r.isActive ? 'Active' : 'Deactivated'}
                        </Badge>
                      </td>
                      <td className="py-4 px-6 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            onClick={() => handleOpenEdit(r)}
                            title="Edit Rider"
                            className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-xl transition"
                          >
                            <Edit size={16} />
                          </button>
                          <button
                            onClick={() => {
                              setSelectedRider(r);
                              setActionTarget({ ...r, role: 'rider' });
                              setIsStatusDialogOpen(true);
                            }}
                            title={r.isActive ? 'Deactivate Rider' : 'Activate Rider'}
                            className={`p-2 rounded-xl transition ${
                              r.isActive ? 'text-amber-600 hover:bg-amber-50' : 'text-emerald-600 hover:bg-emerald-50'
                            }`}
                          >
                            <Power size={16} />
                          </button>
                          <button
                            onClick={() => {
                              setSelectedRider(r);
                              setActionTarget({ ...r, role: 'rider' });
                              setIsDeleteDialogOpen(true);
                            }}
                            title="Delete Rider Account"
                            className="p-2 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded-xl transition"
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-extrabold uppercase text-slate-500 tracking-wider">
                  <th className="py-3.5 px-6">User</th>
                  <th className="py-3.5 px-6">Role</th>
                  <th className="py-3.5 px-6">Phone</th>
                  <th className="py-3.5 px-6">Town / Shop Association</th>
                  <th className="py-3.5 px-6">Status</th>
                  <th className="py-3.5 px-6">Created Date</th>
                  <th className="py-3.5 px-6 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {users.length === 0 ? (
                  <tr>
                    <td colSpan="7" className="py-12 text-center text-slate-400 font-semibold">
                      {loading ? 'Loading users...' : 'No users found.'}
                    </td>
                  </tr>
                ) : (
                  users.map((u) => (
                    <tr key={u._id} className="hover:bg-slate-50/75 transition-colors">
                      <td className="py-4 px-6 font-bold text-slate-900">
                        <div>{u.name}</div>
                        <div className="text-[10px] text-slate-400 font-normal">{u.email}</div>
                      </td>
                      <td className="py-4 px-6">
                        <span className="px-2 py-0.5 bg-slate-100 text-slate-800 rounded font-bold text-[10px] uppercase tracking-wider">
                          {u.role}
                        </span>
                      </td>
                      <td className="py-4 px-6 font-medium text-slate-700 font-mono">{u.phone || '—'}</td>
                      <td className="py-4 px-6 text-slate-600">
                        {u.town?.name ? `${u.town.name} (Town)` : ''}
                        {u.shop?.name ? `${u.shop.name} (Shop)` : ''}
                        {!u.town?.name && !u.shop?.name ? (u.role === 'rider' ? 'All Towns' : '—') : ''}
                      </td>
                      <td className="py-4 px-6">
                        <Badge variant={u.isActive ? 'success' : 'neutral'}>
                          {u.isActive ? 'Active' : 'Inactive'}
                        </Badge>
                      </td>
                      <td className="py-4 px-6 text-slate-400 text-[11px]">
                        {new Date(u.createdAt).toLocaleDateString()}
                      </td>
                      <td className="py-4 px-6 text-right">
                        {(u.role === 'rider' || u.role === 'shop_manager') ? (
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              onClick={() => {
                                setActionTarget(u);
                                setIsStatusDialogOpen(true);
                              }}
                              title={u.isActive ? 'Deactivate Account' : 'Activate Account'}
                              className={`p-2 rounded-xl transition ${
                                u.isActive ? 'text-amber-600 hover:bg-amber-50' : 'text-emerald-600 hover:bg-emerald-50'
                              }`}
                            >
                              <Power size={15} />
                            </button>
                            <button
                              onClick={() => {
                                setActionTarget(u);
                                setIsDeleteDialogOpen(true);
                              }}
                              title="Delete Account Permanently"
                              className="p-2 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded-xl transition"
                            >
                              <Trash2 size={15} />
                            </button>
                          </div>
                        ) : (
                          <span className="text-[10px] text-slate-300">—</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}
        </div>

        {/* Mobile Stacked Card View (< 768px) */}
        <div className="block md:hidden divide-y divide-slate-100">
          {activeTab === 'riders' ? (
            riders.length === 0 ? (
              <div className="py-12 text-center text-slate-400 text-xs font-semibold">
                {loading ? 'Loading delivery fleet...' : 'No riders found.'}
              </div>
            ) : (
              riders.map((r) => (
                <div key={r._id} className="p-4 space-y-3 bg-white">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Truck size={18} className="text-amber-500 shrink-0" />
                      <div>
                        <h4 className="font-display font-bold text-sm text-slate-900">{r.name}</h4>
                        <p className="text-[11px] text-slate-400">{r.town?.name || 'All Towns (District-Wide)'}</p>
                      </div>
                    </div>
                    <Badge variant={r.isActive ? 'success' : 'neutral'}>
                      {r.isActive ? 'Active' : 'Deactivated'}
                    </Badge>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-xs py-1">
                    <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                      <span className="text-[10px] text-slate-400 uppercase font-bold block">Contact</span>
                      <a href={`tel:${r.phone}`} className="font-mono text-xs font-bold text-blue-600 block truncate mt-0.5">
                        {r.phone}
                      </a>
                    </div>
                    <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                      <span className="text-[10px] text-slate-400 uppercase font-bold block">COD Held</span>
                      <span className="font-mono text-xs font-black text-amber-700 block mt-0.5">
                        ₹{Number(r.stats?.pendingCodAmount || 0).toLocaleString('en-IN')}
                      </span>
                    </div>
                  </div>

                  <div className="p-2.5 rounded-xl bg-blue-50/70 border border-blue-200/80 flex items-center justify-between gap-2 text-xs">
                    <div>
                      <span className="text-[10px] font-extrabold uppercase text-blue-800 block">
                        Delivery KM ({formatDateDisplayLabel(selectedDate)})
                      </span>
                      <span className="font-mono font-black text-sm text-slate-900">
                        {formatKm(r.dailyDistanceKm)}
                      </span>
                      <span className="text-[11px] font-semibold text-blue-700 ml-1.5">
                        ({r.dailyDeliveredCount || 0} trips)
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setTripsModalRider(r)}
                      className="px-2.5 py-1.5 rounded-lg bg-white border border-blue-300 text-blue-900 font-bold text-[11px] flex items-center gap-1"
                    >
                      <Route size={12} />
                      <span>Trips</span>
                    </button>
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs">
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 bg-blue-50 text-blue-700 rounded-md font-bold text-[10px]">
                        {r.stats?.activeDeliveriesCount ?? r.activeDeliveries ?? 0} active
                      </span>
                      <span className="text-slate-400 text-[11px]">
                        {r.stats?.completedDeliveriesCount || 0} done
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => handleOpenEdit(r)}
                        className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-bold transition min-h-[40px] flex items-center gap-1"
                      >
                        <Edit size={14} />
                        <span>Edit</span>
                      </button>
                      <button
                        onClick={() => {
                          setSelectedRider(r);
                          setActionTarget({ ...r, role: 'rider' });
                          setIsStatusDialogOpen(true);
                        }}
                        className={`px-3 py-2 rounded-xl text-xs font-bold transition min-h-[40px] flex items-center gap-1 ${
                          r.isActive ? 'text-amber-700 bg-amber-50 hover:bg-amber-100' : 'text-emerald-700 bg-emerald-50 hover:bg-emerald-100'
                        }`}
                      >
                        <Power size={14} />
                        <span>{r.isActive ? 'Deactivate' : 'Activate'}</span>
                      </button>
                      <button
                        onClick={() => {
                          setSelectedRider(r);
                          setActionTarget({ ...r, role: 'rider' });
                          setIsDeleteDialogOpen(true);
                        }}
                        className="px-3 py-2 rounded-xl text-xs font-bold text-rose-600 bg-rose-50 hover:bg-rose-100 transition min-h-[40px] flex items-center gap-1"
                      >
                        <Trash2 size={14} />
                        <span>Delete</span>
                      </button>
                    </div>
                  </div>
                </div>
              ))
            )
          ) : (
            users.length === 0 ? (
              <div className="py-12 text-center text-slate-400 text-xs font-semibold">
                {loading ? 'Loading users...' : 'No users found.'}
              </div>
            ) : (
              users.map((u) => (
                <div key={u._id} className="p-4 space-y-2 bg-white">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h4 className="font-bold text-sm text-slate-900">{u.name}</h4>
                      <p className="text-[11px] text-slate-400 font-mono">{u.email}</p>
                    </div>
                    <Badge variant={u.isActive ? 'success' : 'neutral'}>
                      {u.isActive ? 'Active' : 'Inactive'}
                    </Badge>
                  </div>
                  <div className="flex items-center justify-between text-xs pt-1 border-t border-slate-100">
                    <span className="px-2 py-0.5 bg-slate-100 text-slate-800 rounded font-bold text-[10px] uppercase">
                      {u.role}
                    </span>
                    <span className="font-mono text-slate-600 text-xs">{u.phone || '—'}</span>
                  </div>
                </div>
              ))
            )
          )}
        </div>

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="p-4 border-t border-[#E5E7EB] flex items-center justify-between text-xs text-gray-500 font-medium">
            <span>Page {page} of {totalPages}</span>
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

      {/* Modal: Provision Rider */}
      <Modal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        title="Provision Town Delivery Partner"
        subtitle="Create dedicated rider account with station assignment"
      >
        <form onSubmit={handleCreateSubmit} className="space-y-4 text-xs">
          {formError && (
            <div className="p-3 bg-red-50 text-red-700 rounded-xl border border-red-200">
              {formError}
            </div>
          )}

          <div>
            <label className="block font-bold text-gray-700 mb-1">Full Name *</label>
            <input
              type="text"
              required
              placeholder="e.g. Arun Kumar"
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              className="w-full px-3.5 py-2 bg-gray-50 border border-gray-200 rounded-xl font-semibold text-[#171717]"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-gray-700 mb-1">Email Address *</label>
              <input
                type="email"
                required
                placeholder="rider@jesfi.local"
                value={formData.email}
                onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                className="w-full px-3.5 py-2 bg-gray-50 border border-gray-200 rounded-xl text-[#171717]"
              />
            </div>
            <div>
              <label className="block font-bold text-gray-700 mb-1">Phone Number *</label>
              <input
                type="text"
                required
                placeholder="+919876500000"
                value={formData.phone}
                onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                className="w-full px-3.5 py-2 bg-gray-50 border border-gray-200 rounded-xl text-[#171717]"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-gray-700 mb-1">Base Town (Optional — Cross-Town Enabled)</label>
              <select
                value={formData.town}
                onChange={(e) => setFormData({ ...formData, town: e.target.value })}
                className="w-full px-3.5 py-2 bg-gray-50 border border-gray-200 rounded-xl font-semibold text-[#171717]"
              >
                <option value="">All Towns (District-Wide)</option>
                {towns.map((t) => (
                  <option key={t._id} value={t._id}>{t.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-bold text-gray-700 mb-1">Temporary Password *</label>
              <input
                type="password"
                required
                placeholder="Min 6 characters"
                value={formData.password}
                onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                className="w-full px-3.5 py-2 bg-gray-50 border border-gray-200 rounded-xl text-[#171717]"
              />
            </div>
          </div>

          <div className="pt-2 flex justify-end gap-2">
            <Button variant="outline" size="sm" type="button" onClick={() => setIsCreateOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" type="submit" loading={formSubmitting}>
              Provision Partner
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal: Edit Rider */}
      <Modal
        isOpen={isEditOpen}
        onClose={() => setIsEditOpen(false)}
        title={`Edit Rider: ${selectedRider?.name}`}
        subtitle="Update contact phone or stationed town"
      >
        <form onSubmit={handleEditSubmit} className="space-y-4 text-xs">
          {formError && (
            <div className="p-3 bg-red-50 text-red-700 rounded-xl border border-red-200">
              {formError}
            </div>
          )}

          <div>
            <label className="block font-bold text-gray-700 mb-1">Full Name *</label>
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
              <label className="block font-bold text-gray-700 mb-1">Phone Number *</label>
              <input
                type="text"
                required
                value={formData.phone}
                onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                className="w-full px-3.5 py-2 bg-gray-50 border border-gray-200 rounded-xl text-[#171717]"
              />
            </div>
            <div>
              <label className="block font-bold text-gray-700 mb-1">Base Town (Optional — Cross-Town Enabled)</label>
              <select
                value={formData.town}
                onChange={(e) => setFormData({ ...formData, town: e.target.value })}
                className="w-full px-3.5 py-2 bg-gray-50 border border-gray-200 rounded-xl font-semibold text-[#171717]"
              >
                <option value="">All Towns (District-Wide)</option>
                {towns.map((t) => (
                  <option key={t._id} value={t._id}>{t.name}</option>
                ))}
              </select>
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

      {/* Confirmation Status Dialog */}
      <ConfirmDialog
        isOpen={isStatusDialogOpen}
        onClose={() => {
          setIsStatusDialogOpen(false);
          setActionTarget(null);
        }}
        onConfirm={handleConfirmToggleStatus}
        title={
          (actionTarget || selectedRider)?.isActive
            ? `Deactivate ${(actionTarget || selectedRider)?.role === 'shop_manager' ? 'Manager' : 'Rider'}?`
            : `Activate ${(actionTarget || selectedRider)?.role === 'shop_manager' ? 'Manager' : 'Rider'}?`
        }
        message={
          (actionTarget || selectedRider)?.isActive
            ? `Are you sure you want to deactivate ${(actionTarget || selectedRider)?.name}? They will not be able to log in until reactivated.`
            : `Activate ${(actionTarget || selectedRider)?.name} so they can log in again.`
        }
        confirmText={(actionTarget || selectedRider)?.isActive ? 'Deactivate' : 'Activate'}
        variant={(actionTarget || selectedRider)?.isActive ? 'danger' : 'primary'}
      />

      {/* Confirmation Permanent Delete Dialog */}
      <ConfirmDialog
        isOpen={isDeleteDialogOpen}
        onClose={() => {
          setIsDeleteDialogOpen(false);
          setActionTarget(null);
        }}
        onConfirm={handleConfirmDeleteAccount}
        title={`Delete ${(actionTarget || selectedRider)?.role === 'shop_manager' ? 'Manager' : 'Rider'} Account?`}
        message={`This will permanently delete ${(actionTarget || selectedRider)?.name}'s account. This action cannot be undone.`}
        confirmText="Delete Permanently"
        variant="danger"
      />

      {/* Per-Day Delivery KM Breakdown Modal */}
      <RiderTripsModal
        isOpen={Boolean(tripsModalRider)}
        onClose={() => setTripsModalRider(null)}
        rider={tripsModalRider}
        selectedDate={selectedDate}
      />
    </div>
  );
}
