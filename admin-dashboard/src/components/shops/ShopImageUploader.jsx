import React, { useRef, useState } from 'react';
import {
  Camera,
  Upload,
  Image as ImageIcon,
  Loader2,
  Trash2,
  CheckCircle2
} from 'lucide-react';
import { uploadShopImage } from '../../api/shops';

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const TARGET_MAX_DIMENSION = 1600;
const SUPPORTED_BACKEND_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

/**
 * Normalizes and compresses large phone camera captures (e.g., 8-15MB JPEGs or Safari HEICs)
 * into a crisp <=1600px JPEG (<1MB) so backend upload validation succeeds reliably on mobile.
 */
async function prepareShopImageFile(rawFile) {
  if (!rawFile) throw new Error('No image selected.');

  const rawType = String(rawFile.type || '').toLowerCase();
  const rawName = String(rawFile.name || 'shop-photo.jpg');
  const isImageLike =
    rawType.startsWith('image/') || /\.(png|jpe?g|webp|heic|heif)$/i.test(rawName);

  if (!isImageLike) {
    throw new Error('Please capture or select a valid image file (PNG, JPG, JPEG, WEBP).');
  }

  // Fast path if already a compact backend-supported format (< 2MB)
  if (SUPPORTED_BACKEND_TYPES.has(rawType) && rawFile.size > 0 && rawFile.size <= 2 * 1024 * 1024) {
    return rawFile;
  }

  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    if (rawFile.size > MAX_UPLOAD_BYTES) {
      throw new Error('Image file size must be less than 5MB.');
    }
    return rawFile;
  }

  const objectUrl = URL.createObjectURL(rawFile);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read the selected camera/gallery image.'));
      el.src = objectUrl;
    });

    const srcW = img.naturalWidth || img.width || 0;
    const srcH = img.naturalHeight || img.height || 0;
    if (!srcW || !srcH) {
      throw new Error('Selected image has invalid dimensions.');
    }

    const scale = Math.min(1, TARGET_MAX_DIMENSION / Math.max(srcW, srcH));
    const targetW = Math.max(1, Math.round(srcW * scale));
    const targetH = Math.max(1, Math.round(srcH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas image processing is unavailable in this browser.');
    }
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const blob = await new Promise((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.85)
    );
    if (!blob) {
      throw new Error('Failed to optimize camera image for upload.');
    }
    if (blob.size > MAX_UPLOAD_BYTES) {
      throw new Error('Compressed image still exceeds 5MB. Please try another photo.');
    }

    const baseName = rawName.replace(/\.[^/.]+$/, '') || 'shop-photo';
    return new File([blob], `${baseName}.jpg`, {
      type: 'image/jpeg',
      lastModified: Date.now()
    });
  } catch (prepErr) {
    // If browser couldn't canvas-decode (e.g. unsupported format) but raw file is valid & <5MB, let backend verify
    if (SUPPORTED_BACKEND_TYPES.has(rawType) && rawFile.size <= MAX_UPLOAD_BYTES) {
      return rawFile;
    }
    if (rawFile.size > MAX_UPLOAD_BYTES) {
      throw new Error('Image file size must be less than 5MB and could not be compressed automatically.');
    }
    throw prepErr;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export default function ShopImageUploader({ value = '', onChange }) {
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const cameraInputRef = useRef(null);
  const fileInputRef = useRef(null);

  const handleFileChange = async (e) => {
    const rawFile = e.target.files?.[0];
    if (e.target) e.target.value = '';
    if (!rawFile) return;

    setUploading(true);
    setError('');
    try {
      const preparedFile = await prepareShopImageFile(rawFile);
      const res = await uploadShopImage(preparedFile);
      if (res && res.secure_url) {
        onChange?.(res.secure_url);
      } else {
        throw new Error('Upload succeeded but no URL was returned.');
      }
    } catch (err) {
      setError(err.message || 'Failed to upload shop photo.');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <label className="block text-xs font-bold text-gray-700">
          Shop Photo (Displayed in Customer App)
        </label>
        {value && !uploading && (
          <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full flex items-center gap-1">
            <CheckCircle2 size={11} /> Photo Ready
          </span>
        )}
      </div>

      {/* Direct Phone Camera Capture Input */}
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleFileChange}
        disabled={uploading}
        className="hidden"
      />

      {/* Gallery / File Picker Input */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*,.png,.jpg,.jpeg,.webp"
        onChange={handleFileChange}
        disabled={uploading}
        className="hidden"
      />

      {uploading ? (
        <div className="p-4 rounded-xl border-2 border-dashed border-[#FFE500] bg-amber-50/40 flex items-center justify-center gap-2.5 text-xs font-bold text-[#171717]">
          <Loader2 size={16} className="animate-spin" />
          <span>Optimizing &amp; uploading shop photo...</span>
        </div>
      ) : value ? (
        <div className="p-3 rounded-xl border border-gray-200 bg-gray-50 flex items-center gap-3">
          <img
            src={value}
            alt="Shop"
            className="w-16 h-16 rounded-xl object-cover border border-gray-200 bg-white shrink-0"
          />
          <div className="flex-1 min-w-0">
            <p className="text-xs font-bold text-[#171717]">Real Shop Photo Uploaded</p>
            <p className="text-[10px] text-gray-400 truncate font-mono mt-0.5">{value}</p>
            <div className="flex flex-wrap items-center gap-2 mt-2">
              <button
                type="button"
                onClick={() => cameraInputRef.current?.click()}
                className="px-2.5 py-1 bg-[#FFE500] hover:bg-amber-300 border border-amber-400 rounded-lg text-[11px] font-bold text-[#171717] flex items-center gap-1 cursor-pointer"
              >
                <Camera size={12} />
                <span>Camera</span>
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-2.5 py-1 bg-white hover:bg-gray-100 border border-gray-200 rounded-lg text-[11px] font-bold text-gray-800 flex items-center gap-1 cursor-pointer"
              >
                <Upload size={12} />
                <span>Gallery</span>
              </button>
              <button
                type="button"
                onClick={() => onChange?.('')}
                className="px-2.5 py-1 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg text-[11px] font-bold text-red-700 flex items-center gap-1 cursor-pointer"
              >
                <Trash2 size={12} />
                <span>Remove</span>
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="w-full p-4 rounded-xl border-2 border-dashed border-gray-300 bg-gray-50/70 space-y-3">
          <div className="flex flex-col items-center justify-center gap-1 text-center">
            <div className="w-9 h-9 rounded-xl bg-amber-100/80 text-amber-900 flex items-center justify-center">
              <ImageIcon size={18} />
            </div>
            <span className="text-xs font-bold text-[#171717]">Add Real Shop Photo</span>
            <span className="text-[10px] text-gray-500">
              Take a photo directly with your phone camera or upload from gallery
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => cameraInputRef.current?.click()}
              className="w-full py-2.5 px-3 rounded-xl bg-[#FFE500] hover:bg-amber-300 border border-amber-400 text-xs font-extrabold text-[#171717] flex items-center justify-center gap-2 shadow-2xs transition cursor-pointer"
            >
              <Camera size={15} />
              <span>Take Photo (Camera)</span>
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="w-full py-2.5 px-3 rounded-xl bg-white hover:bg-gray-100 border border-gray-300 text-xs font-bold text-gray-800 flex items-center justify-center gap-2 shadow-2xs transition cursor-pointer"
            >
              <Upload size={15} />
              <span>Upload from Gallery</span>
            </button>
          </div>
        </div>
      )}

      {error && <p className="text-[11px] font-semibold text-red-600">{error}</p>}
    </div>
  );
}
