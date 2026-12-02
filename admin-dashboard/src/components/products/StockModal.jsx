import React, { useState, useEffect } from 'react';
import Modal from '../common/Modal';
import Button from '../common/Button';
import { Package, AlertCircle } from 'lucide-react';

export default function StockModal({
  isOpen,
  onClose,
  onSave,
  product = null
}) {
  const [stock, setStock] = useState('0');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (product) {
      setStock(String(product.stock !== undefined ? product.stock : 0));
    }
    setError('');
  }, [product, isOpen]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const num = Number(stock);
    if (stock === '' || isNaN(num) || num < 0 || !Number.isInteger(num)) {
      setError('Please provide a valid whole number (0 or greater).');
      return;
    }

    setSaving(true);
    setError('');
    try {
      await onSave(num, product._id || product.id);
      onClose();
    } catch (err) {
      setError(err.message || 'Failed to update stock quantity.');
    } finally {
      setSaving(false);
    }
  };

  const adjustStock = (delta) => {
    const current = Number(stock) || 0;
    const next = Math.max(0, current + delta);
    setStock(String(next));
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Quick Stock Adjustment"
      subtitle={`Update on-shelf stock count for ${product?.name}`}
      maxWidth="max-w-md"
    >
      {error && (
        <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-xl flex items-center gap-2 text-xs text-[#E52222]">
          <AlertCircle size={16} className="shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="block text-xs font-bold text-gray-700 mb-1">
            Current Available Stock (Units)
          </label>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => adjustStock(-10)}
              className="px-2.5 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg text-xs font-bold transition"
            >
              -10
            </button>
            <button
              type="button"
              onClick={() => adjustStock(-1)}
              className="px-2.5 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg text-xs font-bold transition"
            >
              -1
            </button>
            <input
              type="number"
              min="0"
              step="1"
              value={stock}
              onChange={(e) => setStock(e.target.value)}
              className="w-full text-center text-lg font-black text-[#171717] p-2 border border-gray-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
              required
            />
            <button
              type="button"
              onClick={() => adjustStock(1)}
              className="px-2.5 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg text-xs font-bold transition"
            >
              +1
            </button>
            <button
              type="button"
              onClick={() => adjustStock(10)}
              className="px-2.5 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg text-xs font-bold transition"
            >
              +10
            </button>
          </div>
          <p className="text-[10px] text-gray-400 mt-2">
            Setting stock to 0 immediately hides this product from the customer mobile catalog.
          </p>
        </div>

        <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2.5 sm:gap-3 pt-3 border-t border-gray-100">
          <Button variant="secondary" size="md" onClick={onClose} disabled={saving} className="w-full sm:w-auto justify-center">
            Cancel
          </Button>
          <Button type="submit" variant="primary" size="md" loading={saving} className="w-full sm:w-auto justify-center">
            Update Stock
          </Button>
        </div>
      </form>
    </Modal>
  );
}
