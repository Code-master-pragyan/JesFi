import React, { useRef, useState } from 'react';
import { Upload, Image as ImageIcon, Loader2, Trash2, CheckCircle2 } from 'lucide-react';
import { uploadShopImage } from '../../api/shops';

export default function ShopImageUploader({ value = '', onChange }) {
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const fileInputRef = useRef(null);

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (e.target) e.target.value = '';
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      setError('Please select a valid image file (PNG, JPG, JPEG, WEBP).');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError('Image file size must be less than 5MB.');
      return;
    }

    setUploading(true);
    setError('');
    try {
      const res = await uploadShopImage(file);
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
          <span>Uploading shop photo...</span>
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
            <div className="flex items-center gap-2 mt-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-2.5 py-1 bg-white hover:bg-gray-100 border border-gray-200 rounded-lg text-[11px] font-bold text-gray-800 flex items-center gap-1 cursor-pointer"
              >
                <Upload size={12} />
                <span>Change</span>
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
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="w-full p-4 rounded-xl border-2 border-dashed border-gray-300 hover:border-[#FFE500] bg-gray-50/70 hover:bg-amber-50/30 flex flex-col items-center justify-center gap-1.5 transition cursor-pointer"
        >
          <div className="w-9 h-9 rounded-xl bg-amber-100/80 text-amber-900 flex items-center justify-center">
            <ImageIcon size={18} />
          </div>
          <span className="text-xs font-bold text-[#171717]">Upload Real Shop Photo</span>
          <span className="text-[10px] text-gray-500">PNG, JPG, WEBP up to 5MB</span>
        </button>
      )}

      {error && <p className="text-[11px] font-semibold text-red-600">{error}</p>}
    </div>
  );
}
