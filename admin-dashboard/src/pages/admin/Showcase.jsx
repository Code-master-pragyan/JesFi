import React, { useState, useEffect, useRef } from 'react';
import {
  Image as ImageIcon,
  Film,
  Plus,
  RefreshCw,
  Edit,
  Trash2,
  Power,
  Upload,
  CheckCircle2,
  AlertCircle,
  Sparkles,
  Move,
  RotateCcw,
  ArrowUp,
  ArrowDown,
  ZoomIn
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

const SHOWCASE_ASPECT_RATIO = 1.65;
const IMAGE_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const VIDEO_MIME_TYPES = ['video/mp4', 'video/webm', 'video/quicktime'];

function getFramingStyle(framing) {
  const focusX = framing?.focusX ?? 50;
  const focusY = framing?.focusY ?? 50;
  const zoom = framing?.zoom ?? 1;
  return {
    objectPosition: `${focusX}% ${focusY}%`,
    transformOrigin: `${focusX}% ${focusY}%`,
    transform: `scale(${zoom})`,
  };
}

function inferMediaTypeFromUrl(url, fallback = 'image') {
  if (!url) return fallback;
  if (/\.(mp4|webm|mov)(\?|$)/i.test(url) || url.startsWith('data:video/')) return 'video';
  return fallback;
}

export default function AdminShowcase() {
  const [banners, setBanners] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [previewSlideIdx, setPreviewSlideIdx] = useState(0);
  const [skipPreviewTransition, setSkipPreviewTransition] = useState(false);

  // Modals state
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [selectedBanner, setSelectedBanner] = useState(null);
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);

  // Form State
  const [formData, setFormData] = useState({
    title: '',
    altText: '',
    targetUrl: '',
    isActive: true,
    imageUrl: '',
    mediaType: 'image',
    displayOrder: 0,
    focusX: 50,
    focusY: 50,
    zoom: 1
  });
  const [selectedFile, setSelectedFile] = useState(null);
  const [mediaPreview, setMediaPreview] = useState('');
  const [isDraggingFrame, setIsDraggingFrame] = useState(false);
  const dragStartRef = useRef({ x: 0, y: 0, focusX: 50, focusY: 50 });
  const previewFrameRef = useRef(null);
  const fileInputRef = useRef(null);

  const fetchBanners = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await getAdminShowcaseBanners();
      if (res && res.banners) {
        setBanners(res.banners);
      }
    } catch (err) {
      setError(err.message || 'Failed to load showcase slides.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchBanners();
  }, []);

  const activeSlides = banners
    .filter((b) => b.isActive)
    .sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0));

  // Seamless infinite auto-advance strictly right-to-left every 4 seconds
  useEffect(() => {
    if (activeSlides.length <= 1) {
      setPreviewSlideIdx(0);
      return;
    }
    let snapTimer;
    const timer = setInterval(() => {
      setPreviewSlideIdx((prev) => {
        const next = prev + 1;
        if (next >= activeSlides.length) {
          snapTimer = setTimeout(() => {
            setSkipPreviewTransition(true);
            setPreviewSlideIdx(0);
            requestAnimationFrame(() => {
              requestAnimationFrame(() => setSkipPreviewTransition(false));
            });
          }, 520);
        }
        return next;
      });
    }, 4000);
    return () => {
      clearInterval(timer);
      if (snapTimer) clearTimeout(snapTimer);
    };
  }, [activeSlides.length]);

  const handleOpenCreate = () => {
    setIsEditing(false);
    setSelectedBanner(null);
    setFormData({
      title: '',
      altText: '',
      targetUrl: '',
      isActive: true,
      imageUrl: '',
      mediaType: 'image',
      displayOrder: banners.length,
      focusX: 50,
      focusY: 50,
      zoom: 1
    });
    setSelectedFile(null);
    setMediaPreview('');
    setIsFormOpen(true);
  };

  const handleOpenEdit = (banner) => {
    setIsEditing(true);
    setSelectedBanner(banner);
    setFormData({
      title: banner.title || '',
      altText: banner.altText || '',
      targetUrl: banner.targetUrl || '',
      isActive: Boolean(banner.isActive),
      imageUrl: banner.imageUrl || '',
      mediaType: banner.mediaType || inferMediaTypeFromUrl(banner.imageUrl),
      displayOrder: banner.displayOrder ?? 0,
      focusX: banner.mediaFraming?.focusX ?? 50,
      focusY: banner.mediaFraming?.focusY ?? 50,
      zoom: banner.mediaFraming?.zoom ?? 1
    });
    setSelectedFile(null);
    setMediaPreview(banner.imageUrl || '');
    setIsFormOpen(true);
  };

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const isImg = IMAGE_MIME_TYPES.includes(file.type);
    const isVid = VIDEO_MIME_TYPES.includes(file.type);

    if (!isImg && !isVid) {
      setError('Invalid format. Upload PNG, JPG, WebP images or MP4, WebM, MOV videos.');
      return;
    }

    if (file.size > 25 * 1024 * 1024) {
      setError('File is too large. Maximum permitted size is 25 MB.');
      return;
    }

    setError('');
    setSelectedFile(file);
    setFormData((prev) => ({
      ...prev,
      mediaType: isVid ? 'video' : 'image',
      focusX: 50,
      focusY: 50,
      zoom: 1
    }));

    const objectUrl = URL.createObjectURL(file);
    setMediaPreview(objectUrl);
  };

  // Drag-to-adjust focal point inside the exact customer ratio box
  const handleFramePointerDown = (e) => {
    if (!mediaPreview) return;
    e.preventDefault();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    dragStartRef.current = {
      x: clientX,
      y: clientY,
      focusX: formData.focusX,
      focusY: formData.focusY
    };
    setIsDraggingFrame(true);
  };

  useEffect(() => {
    if (!isDraggingFrame) return;

    const handleMove = (e) => {
      const clientX = e.touches ? e.touches[0].clientX : e.clientX;
      const clientY = e.touches ? e.touches[0].clientY : e.clientY;
      const rect = previewFrameRef.current?.getBoundingClientRect();
      const width = rect?.width || 400;
      const height = rect?.height || 210;

      const deltaX = ((clientX - dragStartRef.current.x) / width) * 100;
      const deltaY = ((clientY - dragStartRef.current.y) / height) * 100;

      setFormData((prev) => ({
        ...prev,
        focusX: Math.round(Math.min(100, Math.max(0, dragStartRef.current.focusX - deltaX))),
        focusY: Math.round(Math.min(100, Math.max(0, dragStartRef.current.focusY - deltaY)))
      }));
    };

    const handleUp = () => setIsDraggingFrame(false);

    window.addEventListener('mousemove', handleMove);
    window.addEventListener('mouseup', handleUp);
    window.addEventListener('touchmove', handleMove);
    window.addEventListener('touchend', handleUp);
    return () => {
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('mouseup', handleUp);
      window.removeEventListener('touchmove', handleMove);
      window.removeEventListener('touchend', handleUp);
    };
  }, [isDraggingFrame]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccessMessage('');

    if (!isEditing && !selectedFile && !formData.imageUrl.trim()) {
      setError('Please upload a poster image or video, or enter a media URL.');
      return;
    }

    setActionLoading(true);
    try {
      const payload = new FormData();
      payload.append('title', formData.title.trim() || 'Promotional Slide');
      payload.append('altText', formData.altText.trim() || 'JesFi Showcase Slide');
      payload.append('targetUrl', formData.targetUrl.trim());
      payload.append('aspectRatio', String(SHOWCASE_ASPECT_RATIO));
      payload.append('isActive', String(formData.isActive));
      payload.append('displayOrder', String(formData.displayOrder));
      payload.append('mediaType', formData.mediaType);
      payload.append(
        'mediaFraming',
        JSON.stringify({
          focusX: formData.focusX,
          focusY: formData.focusY,
          zoom: formData.zoom
        })
      );

      if (selectedFile) {
        payload.append('media', selectedFile);
      } else if (formData.imageUrl.trim()) {
        payload.append('imageUrl', formData.imageUrl.trim());
      }

      if (isEditing && selectedBanner) {
        await updateAdminShowcaseBanner(selectedBanner._id, payload);
        setSuccessMessage('Carousel slide updated successfully.');
      } else {
        await createAdminShowcaseBanner(payload);
        setSuccessMessage('Carousel slide added successfully.');
      }

      setIsFormOpen(false);
      await fetchBanners();
    } catch (err) {
      setError(err.message || 'Failed to save carousel slide.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleToggleStatus = async (banner) => {
    setActionLoading(true);
    setError('');
    try {
      await toggleAdminShowcaseBannerStatus(banner._id, !banner.isActive);
      setSuccessMessage(!banner.isActive ? 'Slide activated in live carousel.' : 'Slide moved to draft.');
      await fetchBanners();
    } catch (err) {
      setError(err.message || 'Failed to toggle slide status.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleMoveOrder = async (index, direction) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= banners.length) return;

    const current = banners[index];
    const swap = banners[targetIdx];
    setActionLoading(true);
    try {
      await Promise.all([
        updateAdminShowcaseBanner(current._id, { displayOrder: targetIdx }),
        updateAdminShowcaseBanner(swap._id, { displayOrder: index })
      ]);
      await fetchBanners();
    } catch (err) {
      setError(err.message || 'Failed to reorder slides.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleDelete = async () => {
    if (!selectedBanner) return;
    setActionLoading(true);
    try {
      await deleteAdminShowcaseBanner(selectedBanner._id);
      setSuccessMessage('Slide deleted.');
      setIsDeleteOpen(false);
      setSelectedBanner(null);
      await fetchBanners();
    } catch (err) {
      setError(err.message || 'Failed to delete slide.');
    } finally {
      setActionLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Homepage Showcase Carousel"
        subtitle="Manage multi-slide posters & videos with exact customer viewport framing"
        action={
          <div className="flex items-center gap-2.5">
            <Button variant="outline" size="sm" icon={RefreshCw} onClick={fetchBanners} disabled={loading}>
              Refresh
            </Button>
            <Button
              variant="primary"
              size="sm"
              icon={Plus}
              onClick={handleOpenCreate}
              className="bg-[#FFE500] hover:bg-[#F2DA00] text-[#171717] font-bold"
            >
              Add Carousel Slide
            </Button>
          </div>
        }
      />

      {error && (
        <div className="p-4 bg-rose-50 border border-rose-200 rounded-2xl flex items-center gap-3 text-rose-700 text-xs font-bold">
          <AlertCircle size={18} className="shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {successMessage && (
        <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-2xl flex items-center gap-3 text-emerald-800 text-xs font-bold">
          <CheckCircle2 size={18} className="shrink-0" />
          <span>{successMessage}</span>
        </div>
      )}

      {/* Live Carousel Preview (Exact Customer App Viewport) */}
      <Card className="p-5 border-2 border-[#FFE500]/70 bg-gradient-to-br from-amber-50/40 to-white">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div className="flex items-center gap-2">
            <Sparkles size={16} className="text-amber-600" />
            <h3 className="text-sm font-extrabold text-[#171717]">
              Live Customer Carousel Preview ({activeSlides.length} Active {activeSlides.length === 1 ? 'Slide' : 'Slides'})
            </h3>
          </div>
          <span className="text-[11px] font-semibold text-gray-500">
            Exact ratio: 1.65 : 1 · Auto-scrolls right-to-left
          </span>
        </div>

        {activeSlides.length === 0 ? (
          <div
            className="w-full max-w-lg mx-auto rounded-2xl border-2 border-dashed border-gray-200 bg-gray-50 flex flex-col items-center justify-center text-gray-400"
            style={{ aspectRatio: SHOWCASE_ASPECT_RATIO }}
          >
            <ImageIcon size={28} className="mb-1.5 opacity-60" />
            <p className="text-xs font-bold">No active slides — section collapses on customer home screen</p>
          </div>
        ) : (
          <div className="w-full max-w-lg mx-auto">
            <div
              className="relative w-full overflow-hidden rounded-2xl border border-gray-200 bg-slate-900 shadow-sm"
              style={{ aspectRatio: SHOWCASE_ASPECT_RATIO }}
            >
              {(() => {
                const stripSlides = activeSlides.length > 1 ? [...activeSlides, activeSlides[0]] : activeSlides;
                return (
                  <div
                    className={`flex h-full ${skipPreviewTransition ? 'transition-none' : 'transition-transform duration-500 ease-out'}`}
                    style={{
                      width: `${stripSlides.length * 100}%`,
                      transform: `translateX(-${(previewSlideIdx * 100) / stripSlides.length}%)`
                    }}
                  >
                    {stripSlides.map((slide, idx) => (
                      <div
                        key={`${slide._id}-${idx}`}
                        className="h-full shrink-0 overflow-hidden"
                        style={{ width: `${100 / stripSlides.length}%` }}
                      >
                        {slide.mediaType === 'video' ? (
                          <video
                            src={slide.imageUrl}
                            autoPlay
                            muted
                            loop
                            playsInline
                            className="w-full h-full object-cover"
                            style={getFramingStyle(slide.mediaFraming)}
                          />
                        ) : (
                          <img
                            src={slide.imageUrl}
                            alt={slide.altText || slide.title}
                            className="w-full h-full object-cover"
                            style={getFramingStyle(slide.mediaFraming)}
                          />
                        )}
                      </div>
                    ))}
                  </div>
                );
              })()}
            </div>
          </div>
        )}
      </Card>

      {/* Carousel Slides Management Grid */}
      <div>
        <h3 className="text-xs font-extrabold uppercase tracking-wider text-gray-500 mb-3">
          All Carousel Slides ({banners.length})
        </h3>

        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {[1, 2, 3].map((i) => (
              <div key={i} className="bg-white rounded-2xl border border-gray-200 p-4 animate-pulse space-y-3">
                <div className="w-full bg-gray-200 rounded-xl" style={{ aspectRatio: SHOWCASE_ASPECT_RATIO }} />
                <div className="h-4 w-2/3 bg-gray-200 rounded" />
                <div className="h-3 w-1/2 bg-gray-100 rounded" />
              </div>
            ))}
          </div>
        ) : banners.length === 0 ? (
          <Card className="p-10 text-center">
            <ImageIcon className="w-10 h-10 text-gray-300 mx-auto mb-2" />
            <p className="text-sm font-bold text-gray-800">No showcase slides yet</p>
            <p className="text-xs text-gray-500 mt-1 mb-4">Add posters or promo videos to build the homepage carousel.</p>
            <Button variant="primary" size="sm" icon={Plus} onClick={handleOpenCreate}>
              Add First Slide
            </Button>
          </Card>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {banners.map((b, idx) => {
              const isVideo = b.mediaType === 'video' || inferMediaTypeFromUrl(b.imageUrl) === 'video';
              return (
                <Card key={b._id} className="overflow-hidden flex flex-col justify-between">
                  <div>
                    <div
                      className="relative w-full overflow-hidden bg-slate-900 border-b border-gray-100"
                      style={{ aspectRatio: SHOWCASE_ASPECT_RATIO }}
                    >
                      {isVideo ? (
                        <video
                          src={b.imageUrl}
                          muted
                          loop
                          autoPlay
                          playsInline
                          className="w-full h-full object-cover"
                          style={getFramingStyle(b.mediaFraming)}
                        />
                      ) : (
                        <img
                          src={b.imageUrl}
                          alt={b.altText || b.title}
                          className="w-full h-full object-cover"
                          style={getFramingStyle(b.mediaFraming)}
                        />
                      )}

                      <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5">
                        <span className="px-2 py-0.5 rounded-md bg-black/70 text-white text-[10px] font-extrabold">
                          #{idx + 1}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-white/90 text-[#171717] text-[10px] font-bold flex items-center gap-1">
                          {isVideo ? <Film size={11} /> : <ImageIcon size={11} />}
                          {isVideo ? 'Video' : 'Poster'}
                        </span>
                      </div>

                      <div className="absolute top-2.5 right-2.5">
                        <Badge variant={b.isActive ? 'success' : 'neutral'}>
                          {b.isActive ? 'Live' : 'Draft'}
                        </Badge>
                      </div>
                    </div>

                    <div className="p-4 space-y-1">
                      <h4 className="text-sm font-extrabold text-[#171717] truncate">{b.title}</h4>
                      <p className="text-[11px] text-gray-500">
                        Framing: {b.mediaFraming?.focusX ?? 50}% X · {b.mediaFraming?.focusY ?? 50}% Y · {b.mediaFraming?.zoom ?? 1}x zoom
                      </p>
                    </div>
                  </div>

                  <div className="px-4 py-3 bg-gray-50 border-t border-gray-100 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={idx === 0 || actionLoading}
                        onClick={() => handleMoveOrder(idx, -1)}
                        className="p-1.5 rounded-lg bg-white border border-gray-200 text-gray-600 hover:text-[#171717] disabled:opacity-40"
                        title="Move earlier"
                      >
                        <ArrowUp size={13} />
                      </button>
                      <button
                        type="button"
                        disabled={idx === banners.length - 1 || actionLoading}
                        onClick={() => handleMoveOrder(idx, 1)}
                        className="p-1.5 rounded-lg bg-white border border-gray-200 text-gray-600 hover:text-[#171717] disabled:opacity-40"
                        title="Move later"
                      >
                        <ArrowDown size={13} />
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleToggleStatus(b)}
                        className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border flex items-center gap-1 ${
                          b.isActive
                            ? 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
                            : 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                        }`}
                      >
                        <Power size={12} />
                        {b.isActive ? 'Hide' : 'Publish'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleOpenEdit(b)}
                        className="p-1.5 rounded-lg bg-white border border-gray-200 text-gray-600 hover:text-[#171717]"
                        title="Edit & adjust framing"
                      >
                        <Edit size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedBanner(b);
                          setIsDeleteOpen(true);
                        }}
                        className="p-1.5 rounded-lg bg-white border border-gray-200 text-rose-500 hover:bg-rose-50"
                        title="Delete slide"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </div>

      {/* Add / Edit Slide Modal with Exact-Ratio Interactive Framing */}
      <Modal
        isOpen={isFormOpen}
        onClose={() => setIsFormOpen(false)}
        title={isEditing ? 'Edit Carousel Slide' : 'Add Carousel Slide'}
        subtitle="Upload a poster or promo video and drag to frame the exact customer banner area"
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleSubmit} className="space-y-5">
          {/* Interactive Exact-Ratio Viewport */}
          <div className="bg-slate-50 border border-gray-200 rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#171717]">
                <Move size={14} />
                <span>Exact Customer Banner Frame (1.65 : 1)</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-3 py-1.5 rounded-xl bg-[#FFE500] hover:bg-[#F2DA00] text-[#171717] text-xs font-bold flex items-center gap-1.5"
                >
                  <Upload size={13} />
                  {mediaPreview ? 'Replace Media' : 'Upload Image / Video'}
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime"
                  onChange={handleFileChange}
                  className="hidden"
                />
              </div>
            </div>

            {mediaPreview ? (
              <>
                <div
                  ref={previewFrameRef}
                  onMouseDown={handleFramePointerDown}
                  onTouchStart={handleFramePointerDown}
                  className={`relative w-full overflow-hidden rounded-xl border-2 border-[#171717] bg-slate-900 select-none ${
                    isDraggingFrame ? 'cursor-grabbing' : 'cursor-grab'
                  }`}
                  style={{ aspectRatio: SHOWCASE_ASPECT_RATIO }}
                >
                  {formData.mediaType === 'video' ? (
                    <video
                      src={mediaPreview}
                      autoPlay
                      muted
                      loop
                      playsInline
                      className="w-full h-full object-cover pointer-events-none"
                      style={getFramingStyle(formData)}
                    />
                  ) : (
                    <img
                      src={mediaPreview}
                      alt="Framing preview"
                      draggable={false}
                      className="w-full h-full object-cover pointer-events-none"
                      style={getFramingStyle(formData)}
                    />
                  )}
                  <div className="absolute bottom-2 left-2 px-2 py-0.5 rounded bg-black/65 text-white text-[10px] font-semibold pointer-events-none">
                    Drag to reposition · What fits inside this box shows in the app
                  </div>
                </div>

                {/* Precision Framing Sliders */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                  <div>
                    <div className="flex justify-between text-[11px] font-bold text-gray-600 mb-1">
                      <span>Horizontal (X)</span>
                      <span>{formData.focusX}%</span>
                    </div>
                    <input
                      type="range"
                      min="0"
                      max="100"
                      value={formData.focusX}
                      onChange={(e) => setFormData((p) => ({ ...p, focusX: Number(e.target.value) }))}
                      className="w-full accent-[#171717]"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between text-[11px] font-bold text-gray-600 mb-1">
                      <span>Vertical (Y)</span>
                      <span>{formData.focusY}%</span>
                    </div>
                    <input
                      type="range"
                      min="0"
                      max="100"
                      value={formData.focusY}
                      onChange={(e) => setFormData((p) => ({ ...p, focusY: Number(e.target.value) }))}
                      className="w-full accent-[#171717]"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between text-[11px] font-bold text-gray-600 mb-1">
                      <span className="flex items-center gap-1"><ZoomIn size={11} /> Zoom</span>
                      <span>{formData.zoom.toFixed(2)}x</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="range"
                        min="1"
                        max="2.5"
                        step="0.05"
                        value={formData.zoom}
                        onChange={(e) => setFormData((p) => ({ ...p, zoom: Number(e.target.value) }))}
                        className="w-full accent-[#171717]"
                      />
                      <button
                        type="button"
                        onClick={() => setFormData((p) => ({ ...p, focusX: 50, focusY: 50, zoom: 1 }))}
                        className="p-1 text-gray-500 hover:text-[#171717]"
                        title="Reset framing"
                      >
                        <RotateCcw size={13} />
                      </button>
                    </div>
                  </div>
                </div>
              </>
            ) : (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full border-2 border-dashed border-gray-300 hover:border-[#171717] rounded-xl flex flex-col items-center justify-center text-gray-500 bg-white transition"
                style={{ aspectRatio: SHOWCASE_ASPECT_RATIO }}
              >
                <Upload size={26} className="mb-2 text-gray-400" />
                <span className="text-xs font-bold text-[#171717]">Click to upload Poster (PNG/JPG/WebP) or Video (MP4/WebM/MOV)</span>
                <span className="text-[11px] text-gray-400 mt-0.5">Exact customer frame: 1.65 : 1 · Max 25 MB</span>
              </button>
            )}
          </div>

          {/* Media URL fallback */}
          <div>
            <label className="block text-xs font-bold text-gray-700 mb-1">Or Media URL (Image / Video)</label>
            <input
              type="url"
              value={formData.imageUrl}
              onChange={(e) => {
                const url = e.target.value;
                const detected = inferMediaTypeFromUrl(url, formData.mediaType);
                setSelectedFile(null);
                setMediaPreview(url);
                setFormData((p) => ({ ...p, imageUrl: url, mediaType: detected }));
              }}
              placeholder="https://..."
              className="w-full text-xs px-3.5 py-2.5 border border-gray-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">Slide Title</label>
              <input
                type="text"
                value={formData.title}
                onChange={(e) => setFormData((p) => ({ ...p, title: e.target.value }))}
                placeholder="e.g. Weekend Fresh Offers"
                className="w-full text-xs px-3.5 py-2.5 border border-gray-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">Slide Order</label>
              <input
                type="number"
                min="0"
                value={formData.displayOrder}
                onChange={(e) => setFormData((p) => ({ ...p, displayOrder: Number(e.target.value) || 0 }))}
                className="w-full text-xs px-3.5 py-2.5 border border-gray-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
              />
            </div>
          </div>

          <label className="flex items-center gap-2.5 text-xs font-bold text-gray-700 cursor-pointer">
            <input
              type="checkbox"
              checked={formData.isActive}
              onChange={(e) => setFormData((p) => ({ ...p, isActive: e.target.checked }))}
              className="w-4 h-4 rounded accent-[#171717]"
            />
            Publish immediately in customer carousel
          </label>

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-gray-100">
            <Button type="button" variant="outline" size="sm" onClick={() => setIsFormOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              loading={actionLoading}
              className="bg-[#FFE500] hover:bg-[#F2DA00] text-[#171717] font-bold"
            >
              {isEditing ? 'Save Slide Changes' : 'Add Slide to Carousel'}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        isOpen={isDeleteOpen}
        onClose={() => setIsDeleteOpen(false)}
        onConfirm={handleDelete}
        title="Delete Carousel Slide"
        message={`Are you sure you want to permanently remove "${selectedBanner?.title || 'this slide'}" from the showcase carousel?`}
        confirmText="Delete Slide"
        variant="danger"
        loading={actionLoading}
      />
    </div>
  );
}
