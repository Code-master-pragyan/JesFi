import React, { useState, useEffect, useRef } from 'react';
import {
  Image as ImageIcon,
  Plus,
  RefreshCw,
  Edit,
  Trash2,
  Power,
  Upload,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Eye,
  ExternalLink,
  Sparkles
} from 'lucide-react';
import PageHeader from '../../components/common/PageHeader';
import Card from '../../components/common/Card';
import Badge from '../../components/common/Badge';
import Button from '../../components/common/Button';
import Modal from '../../components/common/Modal';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import {
  getAdminShowcaseBanners,
  createAdminShowcaseBanner,
  updateAdminShowcaseBanner,
  toggleAdminShowcaseBannerStatus,
  deleteAdminShowcaseBanner
} from '../../api/admin';

export default function AdminShowcase() {
  const [banners, setBanners] = useState([]);
  const [activeBanner, setActiveBanner] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  // Modals state
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [selectedBanner, setSelectedBanner] = useState(null);
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [isStatusDialogOpen, setIsStatusDialogOpen] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);

  // Form State
  const [formData, setFormData] = useState({
    title: '',
    altText: '',
    targetUrl: '',
    aspectRatio: '2.5',
    isActive: true,
    imageUrl: ''
  });
  const [selectedFile, setSelectedFile] = useState(null);
  const [imagePreview, setImagePreview] = useState('');
  const fileInputRef = useRef(null);

  // Fetch banners
  const fetchBanners = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await getAdminShowcaseBanners();
      if (res && res.banners) {
        setBanners(res.banners);
        setActiveBanner(res.activeBanner || null);
      }
    } catch (err) {
      setError(err.message || 'Failed to load showcase banners.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchBanners();
  }, []);

  // Handle Form open for Add
  const handleOpenCreate = () => {
    setIsEditing(false);
    setSelectedBanner(null);
    setFormData({
      title: '',
      altText: '',
      targetUrl: '',
      aspectRatio: '2.5',
      isActive: true,
      imageUrl: ''
    });
    setSelectedFile(null);
    setImagePreview('');
    setIsFormOpen(true);
  };

  // Handle Form open for Edit
  const handleOpenEdit = (banner) => {
    setIsEditing(true);
    setSelectedBanner(banner);
    setFormData({
      title: banner.title || '',
      altText: banner.altText || '',
      targetUrl: banner.targetUrl || '',
      aspectRatio: String(banner.aspectRatio || 2.5),
      isActive: Boolean(banner.isActive),
      imageUrl: banner.imageUrl || ''
    });
    setSelectedFile(null);
    setImagePreview(banner.imageUrl || '');
    setIsFormOpen(true);
  };

  // Handle File Selection
  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Validate format
    const allowed = ['image/jpeg', 'image/png', 'image/webp'];
    if (!allowed.includes(file.mimetype || file.type)) {
      alert('Unsupported file format. Please upload JPEG, PNG, or WebP.');
      return;
    }

    // Validate size (5MB)
    if (file.size > 5 * 1024 * 1024) {
      alert('File size exceeds 5MB limit. Please upload a smaller file.');
      return;
    }

    setSelectedFile(file);
    const reader = new FileReader();
    reader.onload = (uploadEvent) => {
      setImagePreview(uploadEvent.target?.result);
    };
    reader.readAsDataURL(file);
  };

  // Submit Add or Edit Form
  const handleSubmitForm = async (e) => {
    e.preventDefault();
    setError('');

    if (!selectedFile && !formData.imageUrl && !imagePreview) {
      alert('Please upload a banner poster or provide an image.');
      return;
    }

    setActionLoading(true);
    try {
      let payload;
      if (selectedFile) {
        payload = new FormData();
        payload.append('image', selectedFile);
        payload.append('title', formData.title);
        payload.append('altText', formData.altText);
        payload.append('targetUrl', formData.targetUrl);
        payload.append('aspectRatio', formData.aspectRatio);
        payload.append('isActive', formData.isActive);
      } else {
        payload = {
          title: formData.title,
          imageUrl: formData.imageUrl || imagePreview,
          altText: formData.altText,
          targetUrl: formData.targetUrl,
          aspectRatio: Number(formData.aspectRatio) || 2.5,
          isActive: formData.isActive
        };
      }

      if (isEditing && selectedBanner) {
        await updateAdminShowcaseBanner(selectedBanner._id, payload);
        setSuccessMessage('Showcase banner updated successfully.');
      } else {
        await createAdminShowcaseBanner(payload);
        setSuccessMessage('Showcase banner created and published successfully.');
      }

      setIsFormOpen(false);
      fetchBanners();
      setTimeout(() => setSuccessMessage(''), 4000);
    } catch (err) {
      alert(err.message || 'Operation failed.');
    } finally {
      setActionLoading(false);
    }
  };

  // Toggle status dialog trigger
  const handleOpenStatusToggle = (banner) => {
    setSelectedBanner(banner);
    setIsStatusDialogOpen(true);
  };

  // Confirm Status Toggle
  const handleConfirmStatusToggle = async () => {
    if (!selectedBanner) return;
    setActionLoading(true);
    try {
      const nextStatus = !selectedBanner.isActive;
      await toggleAdminShowcaseBannerStatus(selectedBanner._id, nextStatus);
      setIsStatusDialogOpen(false);
      setSuccessMessage(
        nextStatus
          ? `Banner "${selectedBanner.title}" is now LIVE on the customer app.`
          : `Banner "${selectedBanner.title}" deactivated. The space has collapsed on the app.`
      );
      fetchBanners();
      setTimeout(() => setSuccessMessage(''), 4000);
    } catch (err) {
      alert(err.message || 'Failed to update banner status.');
    } finally {
      setActionLoading(false);
    }
  };

  // Open Delete confirmation
  const handleOpenDelete = (banner) => {
    setSelectedBanner(banner);
    setIsDeleteOpen(true);
  };

  // Confirm Delete
  const handleConfirmDelete = async () => {
    if (!selectedBanner) return;
    setActionLoading(true);
    try {
      await deleteAdminShowcaseBanner(selectedBanner._id);
      setIsDeleteOpen(false);
      setSuccessMessage('Showcase banner deleted successfully.');
      fetchBanners();
      setTimeout(() => setSuccessMessage(''), 4000);
    } catch (err) {
      alert(err.message || 'Failed to delete banner.');
    } finally {
      setActionLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <PageHeader
        title="Homepage Showcase"
        subtitle="Manage dynamic promotional showcase banners displayed directly below the category row in the Customer App."
      >
        <div className="flex items-center gap-3">
          <Button
            variant="secondary"
            size="md"
            onClick={fetchBanners}
            disabled={loading}
            icon={RefreshCw}
          >
            Refresh
          </Button>
          <Button
            variant="primary"
            size="md"
            onClick={handleOpenCreate}
            icon={Plus}
          >
            Add Showcase Banner
          </Button>
        </div>
      </PageHeader>

      {/* Success Notification Alert */}
      {successMessage && (
        <div className="p-4 rounded-xl bg-green-50 border border-green-200 text-green-800 text-xs font-semibold flex items-center justify-between animate-in fade-in">
          <div className="flex items-center gap-2">
            <CheckCircle2 size={16} className="text-green-600 shrink-0" />
            <span>{successMessage}</span>
          </div>
          <button onClick={() => setSuccessMessage('')} className="text-green-600 hover:text-green-800 font-bold ml-4">
            ✕
          </button>
        </div>
      )}

      {/* Error Alert */}
      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs font-semibold flex items-center gap-2">
          <AlertCircle size={16} className="text-red-600 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Live Published Banner Spotlight Section */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2">
          <Card className="p-5 sm:p-6 border border-gray-200 shadow-sm">
            <div className="flex items-center justify-between pb-4 mb-4 border-b border-gray-100">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-[#FFE500] text-[#171717] flex items-center justify-center font-black">
                  <Sparkles size={16} />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-[#171717]">Current Live Showcase</h3>
                  <p className="text-[11px] text-gray-500">What customers currently see in the app</p>
                </div>
              </div>
              {activeBanner ? (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-green-100 text-green-800 border border-green-200">
                  <span className="w-2 h-2 rounded-full bg-green-500 animate-pulse" />
                  Live in Customer App
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-gray-100 text-gray-600">
                  <XCircle size={12} />
                  Section Collapsed (No Active Banner)
                </span>
              )}
            </div>

            {activeBanner ? (
              <div className="space-y-4">
                {/* Visual Banner Preview */}
                <div className="relative w-full rounded-2xl overflow-hidden bg-gray-100 border border-gray-200 shadow-inner group">
                  <img
                    src={activeBanner.imageUrl}
                    alt={activeBanner.altText || activeBanner.title}
                    className="w-full h-auto object-cover max-h-64 sm:max-h-72 transition duration-300 group-hover:scale-[1.01]"
                    onError={(e) => {
                      e.target.onerror = null;
                      e.target.src = 'https://placehold.co/800x320/FFE500/171717?text=JesFi+Showcase+Banner';
                    }}
                  />
                  <div className="absolute top-3 right-3 bg-black/75 backdrop-blur-xs text-white text-[10px] font-bold px-2 py-1 rounded-lg">
                    Ratio: {activeBanner.aspectRatio || 2.5}:1
                  </div>
                </div>

                {/* Banner Details & Action Controls */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
                  <div>
                    <h4 className="text-sm font-black text-gray-900">{activeBanner.title}</h4>
                    <p className="text-xs text-gray-500 mt-0.5">{activeBanner.altText || 'No accessibility alt-text specified'}</p>
                    {activeBanner.targetUrl && (
                      <p className="text-[11px] text-blue-600 flex items-center gap-1 mt-1 truncate max-w-md">
                        <ExternalLink size={11} /> {activeBanner.targetUrl}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 self-end sm:self-auto shrink-0">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => handleOpenEdit(activeBanner)}
                      icon={Edit}
                    >
                      Edit
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => handleOpenStatusToggle(activeBanner)}
                      icon={Power}
                      className="text-amber-700 hover:text-amber-800"
                    >
                      Deactivate
                    </Button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="py-10 px-6 text-center rounded-2xl border-2 border-dashed border-gray-200 bg-gray-50/50">
                <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center mx-auto mb-3">
                  <ImageIcon size={24} />
                </div>
                <h4 className="text-sm font-bold text-gray-800">No Showcase Banner is Published</h4>
                <p className="text-xs text-gray-500 max-w-md mx-auto mt-1 leading-relaxed">
                  The homepage showcase slot is currently hidden and collapsed. The "Offers for You" section
                  naturally sits directly beneath the category navigation bar.
                </p>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={handleOpenCreate}
                  icon={Plus}
                  className="mt-4"
                >
                  Publish a Banner
                </Button>
              </div>
            )}
          </Card>
        </div>

        {/* Business Rules & Guidance Panel */}
        <div className="lg:col-span-1">
          <Card className="p-5 sm:p-6 border border-gray-200 shadow-sm bg-gradient-to-br from-white to-gray-50/60 h-full flex flex-col justify-between">
            <div>
              <h3 className="text-xs font-black uppercase tracking-wider text-gray-500 mb-3">
                Showcase Banner Rules
              </h3>
              <ul className="space-y-3 text-xs text-gray-600">
                <li className="flex items-start gap-2">
                  <span className="w-4 h-4 rounded-full bg-[#FFE500] text-[#171717] font-black text-[9px] flex items-center justify-center shrink-0 mt-0.5">1</span>
                  <span><strong>Single Active Banner:</strong> Only 1 banner displays on the home screen at any time. Activating a new banner automatically replaces the old one.</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="w-4 h-4 rounded-full bg-[#FFE500] text-[#171717] font-black text-[9px] flex items-center justify-center shrink-0 mt-0.5">2</span>
                  <span><strong>Dynamic Collapse:</strong> When deactivated or deleted, the space completely collapses without leaving blank space or placeholders.</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="w-4 h-4 rounded-full bg-[#FFE500] text-[#171717] font-black text-[9px] flex items-center justify-center shrink-0 mt-0.5">3</span>
                  <span><strong>Optimal Dimensions:</strong> Recommend panoramic 2.5:1 ratio (e.g. 1000×400 px or 800×320 px) in JPEG, PNG, or WebP up to 5MB.</span>
                </li>
              </ul>
            </div>

            <div className="mt-6 pt-4 border-t border-gray-200 text-[11px] text-gray-400">
              Total uploaded banners: <strong className="text-gray-700">{banners.length}</strong>
            </div>
          </Card>
        </div>
      </div>

      {/* Banner Library / Management Table */}
      <Card className="border border-gray-200 shadow-sm overflow-hidden">
        <div className="p-5 border-b border-gray-100 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-extrabold text-[#171717]">Showcase Banner Library</h3>
            <p className="text-xs text-gray-500">History of all promotional banners in the system</p>
          </div>
          <span className="text-xs font-bold text-gray-400">{banners.length} Banners</span>
        </div>

        {banners.length === 0 ? (
          <div className="p-12 text-center text-slate-400 text-xs">
            No showcase banners found. Click "Add Showcase Banner" to create your first promotion.
          </div>
        ) : (
          <>
            {/* Desktop Table View (>= 768px) */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 text-[11px] font-black uppercase tracking-wider text-slate-500 border-b border-slate-200">
                    <th className="py-3 px-4">Preview</th>
                    <th className="py-3 px-4">Title & Description</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Created Date</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {banners.map((banner) => (
                    <tr key={banner._id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3 px-4">
                        <div className="w-24 h-12 rounded-lg overflow-hidden bg-slate-100 border border-slate-200 shrink-0">
                          <img
                            src={banner.imageUrl}
                            alt={banner.title}
                            className="w-full h-full object-cover"
                            onError={(e) => {
                              e.target.onerror = null;
                              e.target.src = 'https://placehold.co/120x60/FFE600/171717?text=Banner';
                            }}
                          />
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-extrabold text-slate-900">{banner.title}</div>
                        <div className="text-slate-500 text-[11px] truncate max-w-xs">{banner.altText || '—'}</div>
                        {banner.targetUrl && (
                          <div className="text-blue-600 text-[10px] truncate max-w-xs">{banner.targetUrl}</div>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        {banner.isActive ? (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                            Published / Live
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600">
                            Inactive
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-slate-500 text-[11px]">
                        {new Date(banner.createdAt).toLocaleDateString('en-IN', {
                          day: 'numeric',
                          month: 'short',
                          year: 'numeric'
                        })}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            onClick={() => handleOpenStatusToggle(banner)}
                            className={`p-2 rounded-xl border text-xs font-bold transition min-h-[38px] ${
                              banner.isActive
                                ? 'border-amber-200 text-amber-700 bg-amber-50 hover:bg-amber-100'
                                : 'border-emerald-200 text-emerald-700 bg-emerald-50 hover:bg-emerald-100'
                            }`}
                            title={banner.isActive ? 'Deactivate banner' : 'Publish / Make Live'}
                          >
                            <Power size={14} />
                          </button>
                          <button
                            onClick={() => handleOpenEdit(banner)}
                            className="p-2 rounded-xl border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition min-h-[38px]"
                            title="Edit details / replace image"
                          >
                            <Edit size={14} />
                          </button>
                          <button
                            onClick={() => handleOpenDelete(banner)}
                            className="p-2 rounded-xl border border-rose-200 text-rose-600 hover:bg-rose-50 transition min-h-[38px]"
                            title="Delete banner"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Stacked Card View (< 768px) */}
            <div className="block md:hidden divide-y divide-slate-100">
              {banners.map((banner) => (
                <div key={banner._id} className="p-4 space-y-3 bg-white">
                  <div className="flex gap-3">
                    <div className="w-24 h-14 rounded-xl overflow-hidden bg-slate-100 border border-slate-200 shrink-0">
                      <img
                        src={banner.imageUrl}
                        alt={banner.title}
                        className="w-full h-full object-cover"
                        onError={(e) => {
                          e.target.onerror = null;
                          e.target.src = 'https://placehold.co/120x60/FFE600/171717?text=Banner';
                        }}
                      />
                    </div>
                    <div className="flex-1 min-w-0">
                      <h4 className="font-bold text-sm text-slate-900 truncate">{banner.title}</h4>
                      <p className="text-[11px] text-slate-500 truncate mt-0.5">{banner.altText || 'No description'}</p>
                      <div className="mt-1.5">
                        {banner.isActive ? (
                          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                            Live in App
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600">
                            Inactive
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                    <button
                      onClick={() => handleOpenStatusToggle(banner)}
                      className={`px-3 py-2 rounded-xl text-xs font-bold transition min-h-[40px] flex items-center gap-1.5 ${
                        banner.isActive
                          ? 'border border-amber-200 text-amber-700 bg-amber-50 hover:bg-amber-100'
                          : 'border border-emerald-200 text-emerald-700 bg-emerald-50 hover:bg-emerald-100'
                      }`}
                    >
                      <Power size={14} />
                      <span>{banner.isActive ? 'Deactivate' : 'Go Live'}</span>
                    </button>
                    <button
                      onClick={() => handleOpenEdit(banner)}
                      className="px-3 py-2 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-100 text-xs font-bold transition min-h-[40px] flex items-center gap-1.5"
                    >
                      <Edit size={14} />
                      <span>Edit</span>
                    </button>
                    <button
                      onClick={() => handleOpenDelete(banner)}
                      className="p-2 rounded-xl border border-rose-200 text-rose-600 hover:bg-rose-50 text-xs font-bold transition min-h-[40px]"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </Card>

      {/* Modal: Add or Edit Showcase Banner */}
      <Modal
        isOpen={isFormOpen}
        onClose={() => setIsFormOpen(false)}
        title={isEditing ? 'Edit Showcase Banner' : 'Add New Showcase Banner'}
        subtitle={isEditing ? 'Update creative poster or configuration' : 'Upload promotional artwork to display on the Customer Home Screen'}
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleSubmitForm} className="space-y-4">
          {/* Image Upload Area */}
          <div>
            <label className="block text-xs font-bold text-gray-700 mb-1">
              Banner Creative / Poster <span className="text-red-500">*</span>
            </label>

            <input
              type="file"
              ref={fileInputRef}
              onChange={handleFileChange}
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
            />

            {imagePreview ? (
              <div className="relative rounded-xl overflow-hidden border border-gray-300 bg-gray-50 group">
                <img
                  src={imagePreview}
                  alt="Preview"
                  className="w-full h-44 object-cover"
                />
                <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition flex items-center justify-center gap-2">
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    Change Image
                  </Button>
                  <Button
                    type="button"
                    variant="danger"
                    size="sm"
                    onClick={() => {
                      setSelectedFile(null);
                      setImagePreview('');
                      setFormData({ ...formData, imageUrl: '' });
                    }}
                  >
                    Remove
                  </Button>
                </div>
              </div>
            ) : (
              <div
                onClick={() => fileInputRef.current?.click()}
                className="border-2 border-dashed border-gray-300 hover:border-[#FFE500] rounded-xl p-6 text-center cursor-pointer bg-gray-50/50 hover:bg-amber-50/20 transition duration-150"
              >
                <div className="w-10 h-10 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center mx-auto mb-2">
                  <Upload size={18} />
                </div>
                <div className="text-xs font-bold text-gray-800">
                  Click to select banner poster
                </div>
                <div className="text-[10px] text-gray-400 mt-0.5">
                  Supports JPEG, PNG, WebP up to 5 MB
                </div>
              </div>
            )}
          </div>

          {/* Internal Title */}
          <div>
            <label className="block text-xs font-bold text-gray-700 mb-1">
              Internal Title / Campaign Name <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              required
              value={formData.title}
              onChange={(e) => setFormData({ ...formData, title: e.target.value })}
              placeholder="e.g. Festive Grocery Dhamaka 2026"
              className="w-full px-3 py-2 border border-gray-300 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
            />
          </div>

          {/* Accessibility Alt Text */}
          <div>
            <label className="block text-xs font-bold text-gray-700 mb-1">
              Accessibility Alternative Text
            </label>
            <input
              type="text"
              value={formData.altText}
              onChange={(e) => setFormData({ ...formData, altText: e.target.value })}
              placeholder="e.g. Save 50% on fresh mangoes this summer"
              className="w-full px-3 py-2 border border-gray-300 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
            />
          </div>

          {/* Target Link (Optional) */}
          <div>
            <label className="block text-xs font-bold text-gray-700 mb-1">
              Target Link / Destination Route (Optional)
            </label>
            <input
              type="text"
              value={formData.targetUrl}
              onChange={(e) => setFormData({ ...formData, targetUrl: e.target.value })}
              placeholder="e.g. /offers or category:Fruits"
              className="w-full px-3 py-2 border border-gray-300 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
            />
          </div>

          {/* Active / Publish Toggle */}
          <div className="flex items-center justify-between p-3 rounded-xl bg-amber-50/70 border border-amber-200/80">
            <div>
              <span className="block text-xs font-bold text-gray-900">Publish & Set Live Immediately</span>
              <span className="block text-[10px] text-gray-500 leading-tight">
                Replaces any currently active banner on the Customer Home Screen.
              </span>
            </div>
            <label className="relative inline-flex items-center cursor-pointer">
              <input
                type="checkbox"
                checked={formData.isActive}
                onChange={(e) => setFormData({ ...formData, isActive: e.target.checked })}
                className="sr-only peer"
              />
              <div className="w-9 h-5 bg-gray-300 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-[#FFE500]"></div>
            </label>
          </div>

          {/* Actions */}
          <div className="flex justify-end gap-3 pt-3 border-t border-gray-100">
            <Button
              type="button"
              variant="secondary"
              size="md"
              onClick={() => setIsFormOpen(false)}
              disabled={actionLoading}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="md"
              loading={actionLoading}
            >
              {isEditing ? 'Save Changes' : (formData.isActive ? 'Publish Showcase' : 'Save as Draft')}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Confirmation Dialog: Toggle Active Status */}
      <ConfirmDialog
        isOpen={isStatusDialogOpen}
        onClose={() => setIsStatusDialogOpen(false)}
        onConfirm={handleConfirmStatusToggle}
        title={selectedBanner?.isActive ? 'Deactivate Showcase Banner?' : 'Publish Showcase Banner Live?'}
        message={
          selectedBanner?.isActive
            ? `Deactivating "${selectedBanner?.title}" will immediately hide it from the Customer Home Screen and collapse the banner space.`
            : `Publishing "${selectedBanner?.title}" will immediately make it visible to all customers and deactivate any currently active banner.`
        }
        confirmText={selectedBanner?.isActive ? 'Deactivate' : 'Publish Live'}
        confirmVariant={selectedBanner?.isActive ? 'secondary' : 'primary'}
        loading={actionLoading}
      />

      {/* Confirmation Dialog: Delete Banner */}
      <ConfirmDialog
        isOpen={isDeleteOpen}
        onClose={() => setIsDeleteOpen(false)}
        onConfirm={handleConfirmDelete}
        title="Delete Showcase Banner?"
        message={`Are you sure you want to delete "${selectedBanner?.title}"? If it is currently published, it will be removed from customer devices immediately. This action cannot be undone.`}
        confirmText="Delete Permanently"
        confirmVariant="danger"
        loading={actionLoading}
      />
    </div>
  );
}
