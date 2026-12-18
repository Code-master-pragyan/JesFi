import React, { useState, useEffect, useRef } from 'react';
import Modal from '../common/Modal';
import Button from '../common/Button';
import { uploadProductImage } from '../../api/products';
import { JESFI_CATEGORIES } from '../../constants/categories';
import CustomSelect from '../common/CustomSelect';
import {
  Upload,
  Image as ImageIcon,
  AlertCircle,
  CheckCircle2,
  Trash2,
  DollarSign,
  Package,
  Layers,
  FileText,
  Loader2,
  Sparkles,
  ArrowRight,
  Plus,
  X,
  Palette,
  Copy
} from 'lucide-react';

const COMMON_CATEGORIES = JESFI_CATEGORIES;

const sanitizeDecimalInput = (val) =>
  String(val ?? '')
    .replace(/[^0-9.]/g, '')
    .replace(/(\..*)\./g, '$1');

const sanitizeIntegerInput = (val) => String(val ?? '').replace(/[^0-9]/g, '');

const mapVariantsForForm = (rawList, fallbackWholesale = '0') =>
  Array.isArray(rawList)
    ? rawList.map((v) => {
        const vPrice = v.price !== undefined && v.price !== null ? Number(v.price) : NaN;
        const vMrp = v.originalPrice !== undefined && v.originalPrice !== null ? Number(v.originalPrice) : NaN;
        const vDisc = !isNaN(vMrp) && vMrp > 0 && !isNaN(vPrice) && vMrp > vPrice
          ? String(Math.round(((vMrp - vPrice) / vMrp) * 100))
          : '';
        return {
          label: v.label || '',
          price: !isNaN(vPrice) ? String(vPrice) : '',
          originalPrice: !isNaN(vMrp) ? String(vMrp) : '',
          discountPercent: vDisc,
          wholesalePrice:
            v.wholesalePrice !== undefined && v.wholesalePrice !== null
              ? String(v.wholesalePrice)
              : fallbackWholesale,
          stock: v.stock !== undefined && v.stock !== null ? String(v.stock) : ''
        };
      })
    : [];

const COMMON_UNITS = [
  '1 unit',
  '1 kg',
  '500 g',
  '250 g',
  '1 L',
  '500 ml',
  '1 pack',
  '1 bundle',
  '1 dozen'
];

export default function ProductModal({
  isOpen,
  onClose,
  onSave,
  product = null,
  categories = COMMON_CATEGORIES,
  shops = [],
  defaultShopId = ''
}) {
  const isEditing = Boolean(product && (product._id || product.id));

  // Form State
  const [name, setName] = useState('');
  const [category, setCategory] = useState('Grocery');
  const [shopId, setShopId] = useState('');
  const [description, setDescription] = useState('');
  const [unit, setUnit] = useState('1 unit');
  const [price, setPrice] = useState('');
  const [costPrice, setCostPrice] = useState('0');
  const [originalPrice, setOriginalPrice] = useState('');
  const [discountPercent, setDiscountPercent] = useState('');
  const [stock, setStock] = useState('10');
  const [isAvailable, setIsAvailable] = useState(true);
  const [openBoxDelivery, setOpenBoxDelivery] = useState(false);
  const [isReturnable, setIsReturnable] = useState(false);
  const [image, setImage] = useState('');
  const [images, setImages] = useState([]);
  const [variants, setVariants] = useState([]);
  const [defaultColorName, setDefaultColorName] = useState('');
  const [colorVariants, setColorVariants] = useState([]);
  const [uploadingColorIdx, setUploadingColorIdx] = useState(null);

  // Upload State
  const [uploadingImage, setUploadingImage] = useState(false);
  const [uploadProgress, setUploadProgress] = useState('');
  const [uploadError, setUploadError] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [showUrlInput, setShowUrlInput] = useState(false);

  const fileInputRef = useRef(null);

  // Form Errors & Submitting State
  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');

  // Initialize form when opening or changing product
  useEffect(() => {
    if (product) {
      setName(product.name || '');
      setCategory(product.category || 'Grocery');
      setShopId(product.shop?._id || product.shop || (shops[0]?._id || ''));
      setDescription(product.description || '');
      setUnit(product.unit || '1 unit');
      const initPrice = product.retailPrice !== undefined ? Number(product.retailPrice) : (product.price !== undefined ? Number(product.price) : NaN);
      const initOriginal = product.originalPrice !== undefined && product.originalPrice !== null ? Number(product.originalPrice) : NaN;
      setPrice(!isNaN(initPrice) ? String(initPrice) : '');
      setCostPrice(product.wholesalePrice !== undefined ? String(product.wholesalePrice) : (product.costPrice !== undefined ? String(product.costPrice) : '0'));
      setOriginalPrice(!isNaN(initOriginal) ? String(initOriginal) : '');
      if (!isNaN(initOriginal) && initOriginal > 0 && !isNaN(initPrice) && initOriginal > initPrice) {
        setDiscountPercent(String(Math.round(((initOriginal - initPrice) / initOriginal) * 100)));
      } else {
        setDiscountPercent('');
      }
      setStock(product.stock !== undefined ? String(product.stock) : '10');
      setIsAvailable(product.isAvailable !== undefined ? Boolean(product.isAvailable) : true);
      setOpenBoxDelivery(Boolean(product.openBoxDelivery));
      setIsReturnable(Boolean(product.isReturnable));
      const initImages = Array.isArray(product.images) && product.images.length > 0
        ? product.images.filter(Boolean)
        : (product.image ? [product.image] : []);
      setImages(initImages);
      setImage(initImages[0] || '');
      const fallbackWholesale =
        product.wholesalePrice !== undefined
          ? String(product.wholesalePrice)
          : (product.costPrice !== undefined ? String(product.costPrice) : '0');
      setVariants(mapVariantsForForm(product.variants, fallbackWholesale));
      setDefaultColorName(product.defaultColorName || '');
      setColorVariants(
        Array.isArray(product.colorVariants)
          ? product.colorVariants.map((cv) => {
              const cvPrice = cv.price !== undefined && cv.price !== null ? Number(cv.price) : NaN;
              const cvMrp = cv.originalPrice !== undefined && cv.originalPrice !== null ? Number(cv.originalPrice) : NaN;
              const cvDisc = !isNaN(cvMrp) && cvMrp > 0 && !isNaN(cvPrice) && cvMrp > cvPrice
                ? String(Math.round(((cvMrp - cvPrice) / cvMrp) * 100))
                : '';
              const cvWholesale =
                cv.wholesalePrice !== undefined && cv.wholesalePrice !== null
                  ? String(cv.wholesalePrice)
                  : fallbackWholesale;
              return {
                colorName: cv.colorName || '',
                images: Array.isArray(cv.images) ? cv.images.filter(Boolean) : [],
                price: !isNaN(cvPrice) ? String(cvPrice) : '',
                originalPrice: !isNaN(cvMrp) ? String(cvMrp) : '',
                discountPercent: cvDisc,
                wholesalePrice: cvWholesale,
                stock: cv.stock !== undefined && cv.stock !== null ? String(cv.stock) : '10',
                variants: mapVariantsForForm(cv.variants, cvWholesale)
              };
            })
          : []
      );
    } else {
      const initialShopId = defaultShopId || shops[0]?._id || '';
      const initialShop = (shops || []).find((s) => (s._id || s.id) === initialShopId);
      setName('');
      setShopId(initialShopId);
      setCategory(initialShop?.category || 'Grocery');
      setDescription('');
      setUnit('1 unit');
      setPrice('');
      setCostPrice('0');
      setOriginalPrice('');
      setDiscountPercent('');
      setStock('10');
      setIsAvailable(true);
      setOpenBoxDelivery(false);
      setIsReturnable(false);
      setImage('');
      setImages([]);
      setVariants([]);
      setDefaultColorName('');
      setColorVariants([]);
    }
    setUploadingColorIdx(null);
    setErrors({});
    setSubmitError('');
    setUploadError('');
    setUploadProgress('');
    setIsDragging(false);
    setShowUrlInput(false);
  }, [product, isOpen, shops, defaultShopId]);

  // Process and upload one or multiple selected images directly to Cloudinary
  const processImageFiles = async (fileList) => {
    const files = Array.from(fileList || []).filter(Boolean);
    if (files.length === 0) return;

    for (const file of files) {
      if (!file.type.startsWith('image/')) {
        setUploadError('Please select valid image files (PNG, JPG, JPEG, WEBP).');
        return;
      }
      if (file.size > 5 * 1024 * 1024) {
        setUploadError('Each image file size must be less than 5MB.');
        return;
      }
    }

    setUploadingImage(true);
    setUploadError('');
    setUploadProgress(`Uploading ${files.length} image${files.length > 1 ? 's' : ''}...`);

    try {
      const uploadedUrls = [];
      for (const file of files) {
        const res = await uploadProductImage(file, shopId);
        if (res && res.secure_url) {
          uploadedUrls.push(res.secure_url);
        }
      }
      if (uploadedUrls.length > 0) {
        setImages((prev) => {
          const next = [...prev, ...uploadedUrls];
          setImage(next[0] || '');
          return next;
        });
        setUploadProgress(`${uploadedUrls.length} image${uploadedUrls.length > 1 ? 's' : ''} uploaded!`);
        setTimeout(() => setUploadProgress(''), 3000);
      } else {
        throw new Error('Upload succeeded but no secure URL was returned.');
      }
    } catch (err) {
      setUploadError(err.message || 'Image upload failed. Please try again.');
      setUploadProgress('');
    } finally {
      setUploadingImage(false);
    }
  };

  const handleFileChange = (e) => {
    if (e.target.files && e.target.files.length > 0) {
      processImageFiles(e.target.files);
    }
    if (e.target) e.target.value = '';
  };

  const handleRemoveImageAt = (idx) => {
    setImages((prev) => {
      const next = prev.filter((_, i) => i !== idx);
      setImage(next[0] || '');
      return next;
    });
  };

  const handleDragOver = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  };

  const handleDragLeave = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
      processImageFiles(e.dataTransfer.files);
    }
  };

  // Upload images specifically for a Color Variant card
  const processColorImageFiles = async (colorIdx, fileList) => {
    const files = Array.from(fileList || []).filter(Boolean);
    if (files.length === 0) return;

    for (const file of files) {
      if (!file.type.startsWith('image/')) {
        setUploadError('Please select valid image files (PNG, JPG, JPEG, WEBP).');
        return;
      }
      if (file.size > 5 * 1024 * 1024) {
        setUploadError('Each image file size must be less than 5MB.');
        return;
      }
    }

    setUploadingColorIdx(colorIdx);
    setUploadError('');
    try {
      const uploadedUrls = [];
      for (const file of files) {
        const res = await uploadProductImage(file, shopId);
        if (res && res.secure_url) {
          uploadedUrls.push(res.secure_url);
        }
      }
      if (uploadedUrls.length > 0) {
        setColorVariants((prev) =>
          prev.map((cv, i) =>
            i === colorIdx ? { ...cv, images: [...(cv.images || []), ...uploadedUrls] } : cv
          )
        );
      } else {
        throw new Error('Upload succeeded but no secure URL was returned.');
      }
    } catch (err) {
      setUploadError(err.message || 'Color image upload failed. Please try again.');
    } finally {
      setUploadingColorIdx(null);
    }
  };

  // Form Validation
  const validateForm = () => {
    const newErrors = {};

    if (!name.trim()) {
      newErrors.name = 'Product name is required.';
    }

    if (!category.trim()) {
      newErrors.category = 'Category is required.';
    }

    const numPrice = Number(price);
    if (price === '' || isNaN(numPrice) || numPrice < 0) {
      newErrors.price = 'Retail selling price must be a valid non-negative number.';
    }

    const numCostPrice = Number(costPrice);
    if (costPrice === '' || isNaN(numCostPrice) || numCostPrice < 0) {
      newErrors.costPrice = 'Wholesale price must be a valid non-negative number.';
    }

    if (!isNaN(numPrice) && !isNaN(numCostPrice) && numPrice < numCostPrice) {
      newErrors.price = 'Retail selling price cannot be less than wholesale price.';
    }

    const numOriginalPrice = Number(originalPrice);
    if (originalPrice !== '' && (isNaN(numOriginalPrice) || numOriginalPrice < 0)) {
      newErrors.originalPrice = 'Original price cannot be negative.';
    }

    const numStock = Number(stock);
    if (stock === '' || isNaN(numStock) || numStock < 0 || !Number.isInteger(numStock)) {
      newErrors.stock = 'Stock must be a valid whole number (0 or greater).';
    }

    if (colorVariants.length > 0) {
      colorVariants.forEach((cv, idx) => {
        if (!String(cv.colorName || '').trim()) {
          newErrors[`color_${idx}_name`] = 'Color name is required.';
        }
        const cvP = Number(cv.price);
        const cvW = Number(cv.wholesalePrice || 0);
        if (cv.price === '' || isNaN(cvP) || cvP < 0) {
          newErrors[`color_${idx}_price`] = 'Valid price is required for this color.';
        } else if (!isNaN(cvW) && cvP < cvW) {
          newErrors[`color_${idx}_price`] = 'Selling price cannot be less than wholesale price.';
        }
      });
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!validateForm()) return;

    setSubmitting(true);
    setSubmitError('');

    const finalImages = images.length > 0 ? images : (image.trim() ? [image.trim()] : []);
    const mapVariantsForSubmit = (rawVars, fallbackCost) =>
      (rawVars || [])
        .filter((v) => String(v.label || '').trim() && v.price !== '' && !isNaN(Number(v.price)) && Number(v.price) >= 0)
        .map((v) => ({
          label: String(v.label).trim(),
          price: Number(v.price),
          originalPrice: v.originalPrice !== '' && Number(v.originalPrice) > 0 ? Number(v.originalPrice) : undefined,
          wholesalePrice:
            v.wholesalePrice !== '' && !isNaN(Number(v.wholesalePrice)) && Number(v.wholesalePrice) >= 0
              ? Number(v.wholesalePrice)
              : Number(fallbackCost || 0),
          stock: v.stock !== '' && Number(v.stock) >= 0 ? Number(v.stock) : undefined
        }));

    const cleanVariants = mapVariantsForSubmit(variants, costPrice);
    const cleanColorVariants = colorVariants
      .filter((cv) => String(cv.colorName || '').trim() && cv.price !== '' && !isNaN(Number(cv.price)) && Number(cv.price) >= 0)
      .map((cv) => ({
        colorName: String(cv.colorName).trim(),
        images: Array.isArray(cv.images) ? cv.images.map((u) => String(u || '').trim()).filter(Boolean) : [],
        price: Number(cv.price),
        originalPrice: cv.originalPrice !== '' && Number(cv.originalPrice) > 0 ? Number(cv.originalPrice) : undefined,
        wholesalePrice:
          cv.wholesalePrice !== '' && !isNaN(Number(cv.wholesalePrice)) && Number(cv.wholesalePrice) >= 0
            ? Number(cv.wholesalePrice)
            : Number(costPrice || 0),
        stock: cv.stock !== '' && Number(cv.stock) >= 0 ? Number(cv.stock) : undefined,
        variants: mapVariantsForSubmit(cv.variants, cv.wholesalePrice || costPrice)
      }));

    const payload = {
      name: name.trim(),
      category: category.trim(),
      description: description.trim(),
      unit: unit.trim() || (cleanVariants[0]?.label || '1 unit'),
      retailPrice: Number(price),
      wholesalePrice: Number(costPrice || 0),
      price: Number(price),
      costPrice: Number(costPrice || 0),
      stock: Number(stock),
      isAvailable: Boolean(isAvailable),
      openBoxDelivery: Boolean(openBoxDelivery),
      isReturnable: Boolean(isReturnable),
      image: finalImages[0] || '',
      images: finalImages,
      variants: cleanVariants,
      defaultColorName: defaultColorName.trim(),
      colorVariants: cleanColorVariants
    };

    if (originalPrice !== '' && Number(originalPrice) > 0) {
      payload.originalPrice = Number(originalPrice);
    } else {
      payload.originalPrice = null;
    }

    if (shopId) {
      payload.shop = shopId;
    }

    try {
      await onSave(payload, product?._id || product?.id);
      onClose();
    } catch (err) {
      setSubmitError(err.message || 'Failed to save product. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const selectedShopObj = (shops || []).find((s) => (s._id || s.id) === shopId);
  const categoryOptions = Array.from(
    new Set([
      ...COMMON_CATEGORIES,
      ...(Array.isArray(categories) ? categories.filter(Boolean) : []),
      ...(product?.category ? [product.category] : []),
      ...(selectedShopObj?.category ? [selectedShopObj.category] : [])
    ])
  );

  const handleShopChange = (nextShopId) => {
    setShopId(nextShopId);
    if (!isEditing) {
      const matchedShop = (shops || []).find((s) => (s._id || s.id) === nextShopId);
      if (matchedShop?.category) {
        const matchedCat =
          categoryOptions.find(
            (c) => c.toLowerCase() === String(matchedShop.category).trim().toLowerCase()
          ) || matchedShop.category;
        setCategory(matchedCat);
      }
    }
  };

  const handlePriceChange = (rawVal) => {
    const val = sanitizeDecimalInput(rawVal);
    setPrice(val);
    const numPrice = Number(val);
    const numOriginal = Number(originalPrice);
    if (val !== '' && !isNaN(numPrice) && originalPrice !== '' && !isNaN(numOriginal) && numOriginal > numPrice && numOriginal > 0) {
      setDiscountPercent(String(Math.round(((numOriginal - numPrice) / numOriginal) * 100)));
    } else {
      setDiscountPercent('');
    }
  };

  const handleOriginalPriceChange = (rawVal) => {
    const val = sanitizeDecimalInput(rawVal);
    setOriginalPrice(val);
    const numOriginal = Number(val);
    const numPrice = Number(price);
    const numDiscount = Number(discountPercent);

    if (val !== '' && !isNaN(numOriginal) && numOriginal > 0 && discountPercent !== '' && !isNaN(numDiscount) && numDiscount > 0 && numDiscount < 100) {
      // Apply active discount % directly onto the new MRP
      const discounted = Math.round(numOriginal * (1 - numDiscount / 100) * 100) / 100;
      setPrice(String(discounted));
    } else if (val !== '' && !isNaN(numOriginal) && numOriginal > 0 && price !== '' && !isNaN(numPrice) && numOriginal > numPrice) {
      setDiscountPercent(String(Math.round(((numOriginal - numPrice) / numOriginal) * 100)));
    } else if (val === '' || isNaN(numOriginal) || numOriginal <= numPrice) {
      setDiscountPercent('');
    }
  };

  const handleDiscountChange = (rawVal) => {
    const val = sanitizeDecimalInput(rawVal);
    setDiscountPercent(val);
    if (val === '') return;
    const pct = Number(val);
    if (isNaN(pct) || pct < 0 || pct >= 100) return;

    const numOriginal = Number(originalPrice);
    // Discount is applied strictly on MRP (originalPrice) to compute the real selling price
    if (originalPrice !== '' && !isNaN(numOriginal) && numOriginal > 0) {
      const discounted = Math.round(numOriginal * (1 - pct / 100) * 100) / 100;
      setPrice(String(discounted));
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={isEditing ? 'Edit Product' : 'Add New Product'}
      subtitle={isEditing ? `Update catalog details for ${product?.name}` : 'Create a new catalog item for your shop'}
      maxWidth="max-w-2xl"
    >
      {submitError && (
        <div className="mb-4 p-3.5 bg-red-50 border border-red-200 rounded-xl flex items-center gap-2.5 text-xs text-[#E52222]">
          <AlertCircle size={16} className="shrink-0" />
          <span>{submitError}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Section 1: Basic Information */}
        <div>
          <div className="flex items-center gap-2 pb-2 mb-3 border-b border-gray-100">
            <Layers size={16} className="text-[#171717]" />
            <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#171717]">Basic Information</h4>
          </div>

          <div className="space-y-3">
            {shops && shops.length > 0 && (
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1.5">
                  Assign to Shop in Location <span className="text-[#E52222]">*</span>
                </label>
                <CustomSelect
                  value={shopId}
                  onChange={handleShopChange}
                  placeholder="Select shop"
                  options={shops.map((s) => ({
                    value: s._id,
                    label: s.name,
                    subtitle: s.category,
                  }))}
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">
                Product Name <span className="text-[#E52222]">*</span>
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Fresh Cow Milk, Basmati Rice 5kg"
                className={`w-full text-xs p-2.5 border rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-[#FFE500] ${
                  errors.name ? 'border-[#E52222]' : 'border-gray-200'
                }`}
                required
              />
              {errors.name && <p className="text-[10px] text-[#E52222] mt-1 font-medium">{errors.name}</p>}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1.5">
                  Category <span className="text-[#E52222]">*</span>
                </label>
                <CustomSelect
                  value={category}
                  onChange={setCategory}
                  placeholder="Select category"
                  options={categoryOptions}
                  error={Boolean(errors.category)}
                />
                {errors.category && <p className="text-[10px] text-[#E52222] mt-1 font-medium">{errors.category}</p>}
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Unit / Weight Measurement
                </label>
                <input
                  type="text"
                  list="unit-suggestions"
                  value={unit}
                  onChange={(e) => setUnit(e.target.value)}
                  placeholder="e.g. 1 kg, 500 g, 1 unit"
                  className="w-full text-xs p-2.5 border border-gray-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
                />
                <datalist id="unit-suggestions">
                  {COMMON_UNITS.map((u) => (
                    <option key={u} value={u} />
                  ))}
                </datalist>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">
                Description (Optional)
              </label>
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Product description, freshness guarantee, or dietary specifications..."
                rows={2}
                className="w-full text-xs p-2.5 border border-gray-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
              />
            </div>
          </div>
        </div>

        {/* Section 2: Pricing & Discount */}
        <div className="bg-slate-50/70 border border-gray-100 rounded-2xl p-4">
          <div className="flex items-center justify-between pb-2.5 mb-3.5 border-b border-gray-200/70">
            <div className="flex items-center gap-2">
              <DollarSign size={16} className="text-[#171717]" />
              <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#171717]">Pricing &amp; Discount</h4>
            </div>
            {originalPrice !== '' && Number(originalPrice) > Number(price) && Number(price) > 0 && (
              <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-extrabold">
                {Math.round(((Number(originalPrice) - Number(price)) / Number(originalPrice)) * 100)}% OFF IN APP
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-0.5">
                Original Price / MRP (₹)
              </label>
              <p className="text-[10px] text-gray-400 mb-1.5">Optional strike-through price shown in app</p>
              <div className="relative">
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400 text-xs font-bold select-none">₹</span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={originalPrice}
                  onChange={(e) => handleOriginalPriceChange(e.target.value)}
                  placeholder="Optional MRP"
                  className="w-full text-xs pl-7 pr-3 py-2.5 border border-gray-200 rounded-xl bg-white font-semibold focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-0.5">
                <label className="block text-xs font-bold text-gray-700">
                  Discount (%)
                </label>
                <div className="flex items-center gap-1">
                  {[5, 10, 15, 20].map((pct) => (
                    <button
                      key={pct}
                      type="button"
                      onClick={() => handleDiscountChange(String(pct))}
                      className={`px-1.5 py-0.5 rounded text-[10px] font-bold transition ${
                        Number(discountPercent) === pct
                          ? 'bg-[#171717] text-[#FFE500]'
                          : 'bg-white border border-gray-200 text-gray-600 hover:border-gray-300'
                      }`}
                    >
                      {pct}%
                    </button>
                  ))}
                  {discountPercent !== '' && (
                    <button
                      type="button"
                      onClick={() => {
                        setDiscountPercent('');
                        if (originalPrice !== '' && !isNaN(Number(originalPrice)) && Number(originalPrice) > 0) {
                          setPrice(originalPrice);
                          setOriginalPrice('');
                        }
                      }}
                      className="px-1.5 py-0.5 rounded text-[10px] font-bold text-rose-600 hover:bg-rose-50"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>
              <p className="text-[10px] text-gray-400 mb-1.5">Auto-calculates discounted selling price</p>
              <div className="relative">
                <input
                  type="text"
                  inputMode="decimal"
                  value={discountPercent}
                  onChange={(e) => handleDiscountChange(e.target.value)}
                  placeholder="0"
                  className="w-full text-xs pl-3.5 pr-7 py-2.5 border border-gray-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-[#FFE500] font-bold"
                />
                <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-gray-400 text-xs font-bold select-none">%</span>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-700 mb-0.5">
                Final Selling Price (₹) <span className="text-[#E52222]">*</span>
              </label>
              <p className="text-[10px] text-gray-400 mb-1.5">Discounted price customer pays at checkout</p>
              <div className="relative">
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400 text-xs font-bold select-none">₹</span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={price}
                  onChange={(e) => handlePriceChange(e.target.value)}
                  placeholder="0.00"
                  className={`w-full text-xs pl-7 pr-3 py-2.5 border rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-[#FFE500] font-bold ${
                    errors.price ? 'border-[#E52222]' : 'border-gray-200'
                  }`}
                  required
                />
              </div>
              {errors.price && <p className="text-[10px] text-[#E52222] mt-1 font-medium">{errors.price}</p>}
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-700 mb-0.5">
                Wholesale / Cost Price (₹) <span className="text-[#E52222]">*</span>
              </label>
              <p className="text-[10px] text-gray-400 mb-1.5">Net amount JesFi pays the shop</p>
              <div className="relative">
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400 text-xs font-bold select-none">₹</span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={costPrice}
                  onChange={(e) => setCostPrice(sanitizeDecimalInput(e.target.value))}
                  placeholder="0.00"
                  className={`w-full text-xs pl-7 pr-3 py-2.5 border rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-[#FFE500] font-bold ${
                    errors.costPrice ? 'border-[#E52222]' : 'border-gray-200'
                  }`}
                  required
                />
              </div>
              {errors.costPrice && <p className="text-[10px] text-[#E52222] mt-1 font-medium">{errors.costPrice}</p>}
            </div>
          </div>

          {/* Product Margin Calculation Preview */}
          {price !== '' && costPrice !== '' && !isNaN(Number(price)) && !isNaN(Number(costPrice)) && (
            <div className={`mt-2.5 p-2.5 rounded-xl text-xs flex items-center justify-between border ${
              Number(price) >= Number(costPrice) ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-red-50 text-red-800 border-red-200'
            }`}>
              <div className="flex items-center gap-1.5 font-semibold">
                <Sparkles size={14} className={Number(price) >= Number(costPrice) ? 'text-emerald-600' : 'text-red-500'} />
                <span>Product Margin: ₹{(Number(price) - Number(costPrice)).toFixed(2)}</span>
              </div>
              <span className="font-extrabold px-2 py-0.5 rounded-md bg-white/80 border border-current text-[11px]">
                {Number(price) > 0 ? Math.round(((Number(price) - Number(costPrice)) / Number(price)) * 100) : 0}% margin
              </span>
            </div>
          )}

          {/* Multiple Units / Sizes & Per-Unit Pricing */}
          <div className="mt-4 p-3 sm:p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="min-w-0">
                <h5 className="text-xs font-extrabold text-[#171717]">
                  Multiple Units / Sizes (Optional)
                </h5>
                <p className="text-[11px] text-gray-500 leading-relaxed mt-0.5">
                  Add pack sizes (e.g. 250g, 500g, 1kg, Pack of 2) or clothing sizes (S, M, L, XL) with their own prices.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  setVariants((prev) => [
                    ...prev,
                    {
                      label: '',
                      price: price || '',
                      originalPrice: originalPrice || '',
                      discountPercent: discountPercent || '',
                      wholesalePrice: costPrice || '0',
                      stock: ''
                    }
                  ])
                }
                className="self-start sm:self-auto shrink-0 px-3 py-1.5 bg-[#171717] text-[#FFE500] rounded-lg text-[11px] font-bold flex items-center gap-1 hover:bg-black transition cursor-pointer"
              >
                <Plus size={13} />
                <span>Add Unit / Size</span>
              </button>
            </div>

            {/* Quick Unit / Size Presets */}
            <div className="flex flex-wrap gap-1.5">
              {['250g', '500g', '1kg', 'Pack of 2', 'Pack of 5', 'S', 'M', 'L', 'XL'].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => {
                    if (variants.some((v) => v.label.toLowerCase() === preset.toLowerCase())) return;
                    setVariants((prev) => [
                      ...prev,
                      {
                        label: preset,
                        price: price || '',
                        originalPrice: originalPrice || '',
                        discountPercent: discountPercent || '',
                        wholesalePrice: costPrice || '0',
                        stock: ''
                      }
                    ]);
                  }}
                  className="px-2 py-0.5 text-[10px] font-bold bg-white border border-gray-200 hover:border-[#FFE500] rounded-md text-gray-700 cursor-pointer"
                >
                  + {preset}
                </button>
              ))}
            </div>

            {variants.length > 0 && (
              <div className="space-y-3 pt-1">
                {variants.map((v, idx) => (
                  <div key={idx} className="bg-white p-3 rounded-xl border border-gray-200 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-extrabold text-gray-500 uppercase tracking-wider">
                        Unit / Size #{idx + 1}
                      </span>
                      <button
                        type="button"
                        onClick={() => setVariants((prev) => prev.filter((_, i) => i !== idx))}
                        className="px-2 py-1 text-red-600 bg-red-50 hover:bg-red-100 rounded-lg text-[11px] font-bold flex items-center gap-1 transition cursor-pointer"
                        title="Delete unit"
                      >
                        <Trash2 size={12} />
                        <span>Remove</span>
                      </button>
                    </div>

                    <div className="grid grid-cols-2 lg:grid-cols-5 gap-2.5">
                      <div className="col-span-2 lg:col-span-1">
                        <label className="block text-[11px] font-bold text-gray-700 mb-1">Unit / Size / Weight *</label>
                        <input
                          type="text"
                          placeholder="e.g. 500g, M"
                          value={v.label}
                          onChange={(e) => {
                            const next = [...variants];
                            next[idx] = { ...next[idx], label: e.target.value };
                            setVariants(next);
                          }}
                          className="w-full text-xs px-2.5 py-2 border border-gray-200 rounded-lg font-semibold bg-gray-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-gray-700 mb-1">Original MRP (₹)</label>
                        <input
                          type="text"
                          inputMode="decimal"
                          placeholder="MRP ₹"
                          value={v.originalPrice}
                          onChange={(e) => {
                            const val = sanitizeDecimalInput(e.target.value);
                            const next = [...variants];
                            const cur = { ...next[idx], originalPrice: val };
                            const mrp = Number(val);
                            const disc = Number(cur.discountPercent);
                            const p = Number(cur.price);
                            if (val !== '' && !isNaN(mrp) && mrp > 0 && cur.discountPercent !== '' && !isNaN(disc) && disc > 0 && disc < 100) {
                              cur.price = String(Math.round(mrp * (1 - disc / 100) * 100) / 100);
                            } else if (val !== '' && !isNaN(mrp) && mrp > 0 && cur.price !== '' && !isNaN(p) && mrp > p) {
                              cur.discountPercent = String(Math.round(((mrp - p) / mrp) * 100));
                            } else if (val === '' || isNaN(mrp) || mrp <= p) {
                              cur.discountPercent = '';
                            }
                            next[idx] = cur;
                            setVariants(next);
                          }}
                          className="w-full text-xs px-2.5 py-2 border border-gray-200 rounded-lg bg-gray-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-gray-700 mb-1">Discount (%)</label>
                        <input
                          type="text"
                          inputMode="decimal"
                          placeholder="0%"
                          value={v.discountPercent || ''}
                          onChange={(e) => {
                            const val = sanitizeDecimalInput(e.target.value);
                            const next = [...variants];
                            const cur = { ...next[idx], discountPercent: val };
                            const pct = Number(val);
                            const mrp = Number(cur.originalPrice);
                            if (val !== '' && !isNaN(pct) && pct >= 0 && pct < 100 && cur.originalPrice !== '' && !isNaN(mrp) && mrp > 0) {
                              cur.price = String(Math.round(mrp * (1 - pct / 100) * 100) / 100);
                            }
                            next[idx] = cur;
                            setVariants(next);
                          }}
                          className="w-full text-xs px-2.5 py-2 border border-gray-200 rounded-lg font-bold bg-gray-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-gray-700 mb-1">Final Selling Price (₹) *</label>
                        <input
                          type="text"
                          inputMode="decimal"
                          placeholder="Price ₹"
                          value={v.price}
                          onChange={(e) => {
                            const val = sanitizeDecimalInput(e.target.value);
                            const next = [...variants];
                            const cur = { ...next[idx], price: val };
                            const p = Number(val);
                            const mrp = Number(cur.originalPrice);
                            if (val !== '' && !isNaN(p) && cur.originalPrice !== '' && !isNaN(mrp) && mrp > p && mrp > 0) {
                              cur.discountPercent = String(Math.round(((mrp - p) / mrp) * 100));
                            } else {
                              cur.discountPercent = '';
                            }
                            next[idx] = cur;
                            setVariants(next);
                          }}
                          className="w-full text-xs px-2.5 py-2 border border-gray-200 rounded-lg font-bold bg-gray-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-gray-700 mb-1">Wholesale / Cost (₹)</label>
                        <input
                          type="text"
                          inputMode="decimal"
                          placeholder="Cost ₹"
                          value={v.wholesalePrice ?? ''}
                          onChange={(e) => {
                            const next = [...variants];
                            next[idx] = { ...next[idx], wholesalePrice: sanitizeDecimalInput(e.target.value) };
                            setVariants(next);
                          }}
                          className="w-full text-xs px-2.5 py-2 border border-gray-200 rounded-lg font-semibold bg-gray-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Flipkart-style Color Variants & Per-Color Sizes / Storage */}
          <div className="mt-4 p-3 sm:p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex items-start gap-2 min-w-0">
                <Palette size={15} className="text-[#171717] mt-0.5 shrink-0" />
                <div className="min-w-0">
                  <h5 className="text-xs font-extrabold text-[#171717]">
                    Color Variants (Optional · Flipkart Style)
                  </h5>
                  <p className="text-[11px] text-gray-500 leading-relaxed mt-0.5">
                    The main form above is your default color. Add other colors below with their own photos, prices &amp; sizes/storage (e.g. 8GB, 16GB).
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  setColorVariants((prev) => [
                    ...prev,
                    {
                      colorName: '',
                      images: [],
                      price: price || '',
                      originalPrice: originalPrice || '',
                      discountPercent: discountPercent || '',
                      wholesalePrice: costPrice || '0',
                      stock: stock || '10',
                      variants: variants.map((v) => ({ ...v }))
                    }
                  ])
                }
                className="self-start sm:self-auto shrink-0 px-3 py-1.5 bg-[#171717] text-[#FFE500] rounded-lg text-[11px] font-bold flex items-center gap-1 hover:bg-black transition cursor-pointer"
              >
                <Plus size={13} />
                <span>Add Another Color</span>
              </button>
            </div>

            {colorVariants.length > 0 && (
              <div className="bg-white p-3 rounded-xl border border-amber-200/80">
                <label className="block text-[11px] font-bold text-gray-700 mb-1">
                  Default / Main Product Color Name
                </label>
                <input
                  type="text"
                  value={defaultColorName}
                  onChange={(e) => setDefaultColorName(e.target.value)}
                  placeholder="e.g. Silver/Black, Midnight Blue (shown as 1st color thumbnail)"
                  className="w-full text-xs px-3 py-2 border border-gray-200 rounded-lg font-semibold bg-gray-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
                />
              </div>
            )}

            {colorVariants.length > 0 && (
              <div className="space-y-3 pt-1">
                {colorVariants.map((cv, cIdx) => (
                  <div key={cIdx} className="bg-white p-3.5 rounded-xl border border-gray-200 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-extrabold text-[#171717] uppercase tracking-wider">
                        Color Variant #{cIdx + 2}
                      </span>
                      <button
                        type="button"
                        onClick={() => setColorVariants((prev) => prev.filter((_, i) => i !== cIdx))}
                        className="px-2 py-1 text-red-600 bg-red-50 hover:bg-red-100 rounded-lg text-[11px] font-bold flex items-center gap-1 transition cursor-pointer"
                      >
                        <Trash2 size={12} />
                        <span>Remove Color</span>
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[10px] font-bold text-gray-600 mb-1">
                          Color Name <span className="text-[#E52222]">*</span>
                        </label>
                        <input
                          type="text"
                          value={cv.colorName}
                          onChange={(e) => {
                            const next = [...colorVariants];
                            next[cIdx] = { ...next[cIdx], colorName: e.target.value };
                            setColorVariants(next);
                          }}
                          placeholder="e.g. Neon Green, Crimson Red"
                          className={`w-full text-xs px-2.5 py-2 border rounded-lg font-semibold bg-gray-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#FFE500] ${
                            errors[`color_${cIdx}_name`] ? 'border-[#E52222]' : 'border-gray-200'
                          }`}
                        />
                        {errors[`color_${cIdx}_name`] && (
                          <p className="text-[10px] text-[#E52222] mt-1">{errors[`color_${cIdx}_name`]}</p>
                        )}
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold text-gray-600 mb-1">
                          Stock (This Color)
                        </label>
                        <input
                          type="text"
                          inputMode="numeric"
                          value={cv.stock ?? ''}
                          onChange={(e) => {
                            const next = [...colorVariants];
                            next[cIdx] = { ...next[cIdx], stock: sanitizeIntegerInput(e.target.value) };
                            setColorVariants(next);
                          }}
                          placeholder="10"
                          className="w-full text-xs px-2.5 py-2 border border-gray-200 rounded-lg font-semibold bg-gray-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
                        />
                      </div>
                    </div>

                    {/* Color-Specific Photos */}
                    <div className="p-2.5 rounded-lg bg-slate-50 border border-dashed border-gray-300 space-y-2">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="text-[10px] font-bold text-gray-700">
                          Photos for {cv.colorName || `Color #${cIdx + 2}`} ({(cv.images || []).length})
                        </span>
                        <label className="px-2.5 py-1 bg-white border border-gray-300 hover:border-[#171717] rounded-lg text-[10px] font-bold text-[#171717] flex items-center gap-1 cursor-pointer">
                          {uploadingColorIdx === cIdx ? (
                            <Loader2 size={12} className="animate-spin" />
                          ) : (
                            <Upload size={12} />
                          )}
                          <span>{uploadingColorIdx === cIdx ? 'Uploading...' : 'Upload Color Photo(s)'}</span>
                          <input
                            type="file"
                            accept="image/*"
                            multiple
                            className="hidden"
                            onChange={(e) => {
                              if (e.target.files && e.target.files.length > 0) {
                                processColorImageFiles(cIdx, e.target.files);
                              }
                              e.target.value = '';
                            }}
                          />
                        </label>
                      </div>

                      {Array.isArray(cv.images) && cv.images.length > 0 && (
                        <div className="flex flex-wrap gap-2">
                          {cv.images.map((imgUrl, imgIdx) => (
                            <div key={imgIdx} className="relative w-14 h-14 rounded-lg overflow-hidden border border-gray-200 bg-white">
                              <img src={imgUrl} alt={`Color ${cIdx + 2} #${imgIdx + 1}`} className="w-full h-full object-cover" />
                              <button
                                type="button"
                                onClick={() => {
                                  const next = [...colorVariants];
                                  next[cIdx] = {
                                    ...next[cIdx],
                                    images: next[cIdx].images.filter((_, i) => i !== imgIdx)
                                  };
                                  setColorVariants(next);
                                }}
                                className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-black/70 text-white flex items-center justify-center"
                                title="Remove photo"
                              >
                                <X size={10} />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Color Pricing */}
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-bold text-gray-700 mb-1">Original MRP (₹)</label>
                        <input
                          type="text"
                          inputMode="decimal"
                          placeholder="MRP ₹"
                          value={cv.originalPrice}
                          onChange={(e) => {
                            const val = sanitizeDecimalInput(e.target.value);
                            const next = [...colorVariants];
                            const cur = { ...next[cIdx], originalPrice: val };
                            const mrp = Number(val);
                            const disc = Number(cur.discountPercent);
                            const p = Number(cur.price);
                            if (val !== '' && !isNaN(mrp) && mrp > 0 && cur.discountPercent !== '' && !isNaN(disc) && disc > 0 && disc < 100) {
                              cur.price = String(Math.round(mrp * (1 - disc / 100) * 100) / 100);
                            } else if (val !== '' && !isNaN(mrp) && mrp > 0 && cur.price !== '' && !isNaN(p) && mrp > p) {
                              cur.discountPercent = String(Math.round(((mrp - p) / mrp) * 100));
                            } else if (val === '' || isNaN(mrp) || mrp <= p) {
                              cur.discountPercent = '';
                            }
                            next[cIdx] = cur;
                            setColorVariants(next);
                          }}
                          className="w-full text-xs px-2.5 py-2 border border-gray-200 rounded-lg bg-gray-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-gray-700 mb-1">Discount (%)</label>
                        <input
                          type="text"
                          inputMode="decimal"
                          placeholder="0%"
                          value={cv.discountPercent || ''}
                          onChange={(e) => {
                            const val = sanitizeDecimalInput(e.target.value);
                            const next = [...colorVariants];
                            const cur = { ...next[cIdx], discountPercent: val };
                            const pct = Number(val);
                            const mrp = Number(cur.originalPrice);
                            if (val !== '' && !isNaN(pct) && pct >= 0 && pct < 100 && cur.originalPrice !== '' && !isNaN(mrp) && mrp > 0) {
                              cur.price = String(Math.round(mrp * (1 - pct / 100) * 100) / 100);
                            }
                            next[cIdx] = cur;
                            setColorVariants(next);
                          }}
                          className="w-full text-xs px-2.5 py-2 border border-gray-200 rounded-lg font-bold bg-gray-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-gray-700 mb-1">
                          Final Selling Price (₹) <span className="text-[#E52222]">*</span>
                        </label>
                        <input
                          type="text"
                          inputMode="decimal"
                          placeholder="Price ₹"
                          value={cv.price}
                          onChange={(e) => {
                            const val = sanitizeDecimalInput(e.target.value);
                            const next = [...colorVariants];
                            const cur = { ...next[cIdx], price: val };
                            const p = Number(val);
                            const mrp = Number(cur.originalPrice);
                            if (val !== '' && !isNaN(p) && cur.originalPrice !== '' && !isNaN(mrp) && mrp > p && mrp > 0) {
                              cur.discountPercent = String(Math.round(((mrp - p) / mrp) * 100));
                            } else {
                              cur.discountPercent = '';
                            }
                            next[cIdx] = cur;
                            setColorVariants(next);
                          }}
                          className={`w-full text-xs px-2.5 py-2 border rounded-lg font-bold bg-gray-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#FFE500] ${
                            errors[`color_${cIdx}_price`] ? 'border-[#E52222]' : 'border-gray-200'
                          }`}
                        />
                        {errors[`color_${cIdx}_price`] && (
                          <p className="text-[10px] text-[#E52222] mt-1">{errors[`color_${cIdx}_price`]}</p>
                        )}
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-gray-700 mb-1">Wholesale / Cost (₹)</label>
                        <input
                          type="text"
                          inputMode="decimal"
                          placeholder="Cost ₹"
                          value={cv.wholesalePrice ?? ''}
                          onChange={(e) => {
                            const next = [...colorVariants];
                            next[cIdx] = { ...next[cIdx], wholesalePrice: sanitizeDecimalInput(e.target.value) };
                            setColorVariants(next);
                          }}
                          className="w-full text-xs px-2.5 py-2 border border-gray-200 rounded-lg font-semibold bg-gray-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
                        />
                      </div>
                    </div>

                    {/* Sizes / Storage / Weights specific to this color */}
                    <div className="p-2.5 sm:p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2.5">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <span className="text-[11px] font-extrabold text-gray-800">
                          Sizes / Storage / Weights for {cv.colorName || `Color #${cIdx + 2}`} ({(cv.variants || []).length})
                        </span>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {variants.length > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                const next = [...colorVariants];
                                next[cIdx] = {
                                  ...next[cIdx],
                                  variants: variants.map((v) => ({ ...v }))
                                };
                                setColorVariants(next);
                              }}
                              className="px-2.5 py-1 bg-white border border-gray-300 rounded-md text-[10px] font-bold text-gray-700 flex items-center gap-1 hover:border-[#171717] cursor-pointer"
                            >
                              <Copy size={11} />
                              <span>Copy Default Sizes</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              const next = [...colorVariants];
                              const curVars = Array.isArray(next[cIdx].variants) ? next[cIdx].variants : [];
                              next[cIdx] = {
                                ...next[cIdx],
                                variants: [
                                  ...curVars,
                                  {
                                    label: '',
                                    price: cv.price || price || '',
                                    originalPrice: cv.originalPrice || '',
                                    discountPercent: cv.discountPercent || '',
                                    wholesalePrice: cv.wholesalePrice || costPrice || '0',
                                    stock: ''
                                  }
                                ]
                              };
                              setColorVariants(next);
                            }}
                            className="px-2.5 py-1 bg-[#171717] text-[#FFE500] rounded-md text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                          >
                            <Plus size={11} />
                            <span>Add Size / Storage</span>
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {['8GB / 128GB', '16GB / 256GB', '250g', '500g', '1kg', 'S', 'M', 'L', 'XL'].map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => {
                              const next = [...colorVariants];
                              const curVars = Array.isArray(next[cIdx].variants) ? next[cIdx].variants : [];
                              if (curVars.some((x) => x.label.toLowerCase() === preset.toLowerCase())) return;
                              next[cIdx] = {
                                ...next[cIdx],
                                variants: [
                                  ...curVars,
                                  {
                                    label: preset,
                                    price: cv.price || price || '',
                                    originalPrice: cv.originalPrice || '',
                                    discountPercent: cv.discountPercent || '',
                                    wholesalePrice: cv.wholesalePrice || costPrice || '0',
                                    stock: ''
                                  }
                                ]
                              };
                              setColorVariants(next);
                            }}
                            className="px-2 py-0.5 text-[10px] font-bold bg-white border border-gray-200 hover:border-[#FFE500] rounded text-gray-700 cursor-pointer"
                          >
                            + {preset}
                          </button>
                        ))}
                      </div>

                      {Array.isArray(cv.variants) && cv.variants.length > 0 && (
                        <div className="space-y-2.5 pt-1">
                          {cv.variants.map((sv, sIdx) => (
                            <div key={sIdx} className="bg-white p-3 rounded-xl border border-gray-200 space-y-2.5">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[11px] font-extrabold text-gray-600 uppercase tracking-wider">
                                  Option #{sIdx + 1}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const next = [...colorVariants];
                                    next[cIdx] = {
                                      ...next[cIdx],
                                      variants: next[cIdx].variants.filter((_, i) => i !== sIdx)
                                    };
                                    setColorVariants(next);
                                  }}
                                  className="px-2 py-0.5 text-[11px] font-bold text-red-600 bg-red-50 hover:bg-red-100 rounded-md cursor-pointer transition"
                                >
                                  Remove
                                </button>
                              </div>
                              <div className="grid grid-cols-2 lg:grid-cols-5 gap-2.5">
                                <div className="col-span-2 lg:col-span-1">
                                  <label className="block text-[11px] font-bold text-gray-700 mb-1">
                                    Size / Weight / Storage <span className="text-[#E52222]">*</span>
                                  </label>
                                  <input
                                    type="text"
                                    placeholder="e.g. 8GB / 128GB, 100g, M"
                                    value={sv.label}
                                    onChange={(e) => {
                                      const next = [...colorVariants];
                                      const curVars = [...next[cIdx].variants];
                                      curVars[sIdx] = { ...curVars[sIdx], label: e.target.value };
                                      next[cIdx] = { ...next[cIdx], variants: curVars };
                                      setColorVariants(next);
                                    }}
                                    className="w-full text-xs px-2.5 py-2 border border-gray-200 rounded-lg bg-gray-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#FFE500] font-semibold"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[11px] font-bold text-gray-700 mb-1">
                                    Original MRP (₹)
                                  </label>
                                  <input
                                    type="text"
                                    inputMode="decimal"
                                    placeholder="e.g. 170"
                                    value={sv.originalPrice}
                                    onChange={(e) => {
                                      const val = sanitizeDecimalInput(e.target.value);
                                      const next = [...colorVariants];
                                      const curVars = [...next[cIdx].variants];
                                      const cur = { ...curVars[sIdx], originalPrice: val };
                                      const mrp = Number(val);
                                      const disc = Number(cur.discountPercent);
                                      const p = Number(cur.price);
                                      if (val !== '' && !isNaN(mrp) && mrp > 0 && cur.discountPercent !== '' && !isNaN(disc) && disc > 0 && disc < 100) {
                                        cur.price = String(Math.round(mrp * (1 - disc / 100) * 100) / 100);
                                      } else if (val !== '' && !isNaN(mrp) && mrp > 0 && cur.price !== '' && !isNaN(p) && mrp > p) {
                                        cur.discountPercent = String(Math.round(((mrp - p) / mrp) * 100));
                                      } else if (val === '' || isNaN(mrp) || mrp <= p) {
                                        cur.discountPercent = '';
                                      }
                                      curVars[sIdx] = cur;
                                      next[cIdx] = { ...next[cIdx], variants: curVars };
                                      setColorVariants(next);
                                    }}
                                    className="w-full text-xs px-2.5 py-2 border border-gray-200 rounded-lg bg-gray-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[11px] font-bold text-gray-700 mb-1">
                                    Discount (%)
                                  </label>
                                  <input
                                    type="text"
                                    inputMode="decimal"
                                    placeholder="e.g. 10"
                                    value={sv.discountPercent || ''}
                                    onChange={(e) => {
                                      const val = sanitizeDecimalInput(e.target.value);
                                      const next = [...colorVariants];
                                      const curVars = [...next[cIdx].variants];
                                      const cur = { ...curVars[sIdx], discountPercent: val };
                                      const pct = Number(val);
                                      const mrp = Number(cur.originalPrice);
                                      if (val !== '' && !isNaN(pct) && pct >= 0 && pct < 100 && cur.originalPrice !== '' && !isNaN(mrp) && mrp > 0) {
                                        cur.price = String(Math.round(mrp * (1 - pct / 100) * 100) / 100);
                                      }
                                      curVars[sIdx] = cur;
                                      next[cIdx] = { ...next[cIdx], variants: curVars };
                                      setColorVariants(next);
                                    }}
                                    className="w-full text-xs px-2.5 py-2 border border-gray-200 rounded-lg bg-gray-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#FFE500] font-bold"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[11px] font-bold text-gray-700 mb-1">
                                    Final Selling Price (₹) <span className="text-[#E52222]">*</span>
                                  </label>
                                  <input
                                    type="text"
                                    inputMode="decimal"
                                    placeholder="e.g. 102"
                                    value={sv.price}
                                    onChange={(e) => {
                                      const val = sanitizeDecimalInput(e.target.value);
                                      const next = [...colorVariants];
                                      const curVars = [...next[cIdx].variants];
                                      const cur = { ...curVars[sIdx], price: val };
                                      const p = Number(val);
                                      const mrp = Number(cur.originalPrice);
                                      if (val !== '' && !isNaN(p) && cur.originalPrice !== '' && !isNaN(mrp) && mrp > p && mrp > 0) {
                                        cur.discountPercent = String(Math.round(((mrp - p) / mrp) * 100));
                                      } else {
                                        cur.discountPercent = '';
                                      }
                                      curVars[sIdx] = cur;
                                      next[cIdx] = { ...next[cIdx], variants: curVars };
                                      setColorVariants(next);
                                    }}
                                    className="w-full text-xs px-2.5 py-2 border border-gray-200 rounded-lg bg-gray-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#FFE500] font-bold"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[11px] font-bold text-gray-700 mb-1">
                                    Wholesale / Cost (₹)
                                  </label>
                                  <input
                                    type="text"
                                    inputMode="decimal"
                                    placeholder="e.g. 85"
                                    value={sv.wholesalePrice ?? ''}
                                    onChange={(e) => {
                                      const next = [...colorVariants];
                                      const curVars = [...next[cIdx].variants];
                                      curVars[sIdx] = { ...curVars[sIdx], wholesalePrice: sanitizeDecimalInput(e.target.value) };
                                      next[cIdx] = { ...next[cIdx], variants: curVars };
                                      setColorVariants(next);
                                    }}
                                    className="w-full text-xs px-2.5 py-2 border border-gray-200 rounded-lg bg-gray-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#FFE500] font-semibold"
                                  />
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Section 3: Inventory & Availability */}
        <div>
          <div className="flex items-center gap-2 pb-2 mb-3 border-b border-gray-100">
            <Package size={16} className="text-[#171717]" />
            <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#171717]">Inventory & Stock Control</h4>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">
                Stock Quantity (Units) <span className="text-[#E52222]">*</span>
              </label>
              <input
                type="text"
                inputMode="numeric"
                value={stock}
                onChange={(e) => setStock(sanitizeIntegerInput(e.target.value))}
                placeholder="0"
                className={`w-full text-xs p-2.5 border rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-[#FFE500] font-bold ${
                  errors.stock ? 'border-[#E52222]' : 'border-gray-200'
                }`}
                required
              />
              {errors.stock && <p className="text-[10px] text-[#E52222] mt-1 font-medium">{errors.stock}</p>}
              <p className="text-[10px] text-gray-400 mt-1">Products with 0 stock are automatically hidden from customer search.</p>
            </div>

            <div className="bg-[#F8FAFC] p-3.5 rounded-xl border border-gray-200 flex items-center justify-between">
              <div>
                <span className="block text-xs font-bold text-[#171717]">Store Availability</span>
                <span className="block text-[10px] text-gray-500">Allow customers to buy this item</span>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  checked={isAvailable}
                  onChange={(e) => setIsAvailable(e.target.checked)}
                  className="sr-only peer"
                />
                <div className="w-10 h-5 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-green-500"></div>
              </label>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-4">
            <div className="bg-[#F8FAFC] p-3.5 rounded-xl border border-gray-200 flex items-center justify-between gap-3">
              <div>
                <span className="block text-xs font-bold text-[#171717]">Open Box Delivery</span>
                <span className="block text-[10px] text-gray-500">
                  {openBoxDelivery ? 'Enabled — Customer can inspect at doorstep' : 'Disabled — Standard sealed delivery'}
                </span>
              </div>
              <label className="relative inline-flex items-center cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={openBoxDelivery}
                  onChange={(e) => setOpenBoxDelivery(e.target.checked)}
                  className="sr-only peer"
                />
                <div className="w-10 h-5 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-green-500"></div>
              </label>
            </div>

            <div className="bg-[#F8FAFC] p-3.5 rounded-xl border border-gray-200 flex items-center justify-between gap-3">
              <div>
                <span className="block text-xs font-bold text-[#171717]">Return Policy (Easy Return)</span>
                <span className="block text-[10px] text-gray-500">
                  {isReturnable ? 'Enabled — Easy Return (₹7 fee applies)' : 'Disabled — No Return (e.g., food / perishables)'}
                </span>
              </div>
              <label className="relative inline-flex items-center cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={isReturnable}
                  onChange={(e) => setIsReturnable(e.target.checked)}
                  className="sr-only peer"
                />
                <div className="w-10 h-5 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-green-500"></div>
              </label>
            </div>
          </div>
        </div>

        {/* Section 4: Product Images (Multiple Upload Support) */}
        <div>
          <div className="flex items-center justify-between pb-2 mb-3 border-b border-gray-100">
            <div className="flex items-center gap-2">
              <ImageIcon size={16} className="text-[#171717]" />
              <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#171717]">
                Product Images ({images.length})
              </h4>
            </div>
            {images.length > 0 && !uploadingImage && (
              <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full flex items-center gap-1">
                <CheckCircle2 size={12} className="text-emerald-600" /> {images.length} Image{images.length > 1 ? 's' : ''} Ready
              </span>
            )}
          </div>

          {/* Hidden File Input (supports selecting multiple images) */}
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/*,.png,.jpg,.jpeg,.webp"
            onChange={handleFileChange}
            disabled={uploadingImage}
            className="hidden"
          />

          {/* Direct Dotted Boundary Upload Box */}
          <div
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            onClick={() => {
              if (!uploadingImage) fileInputRef.current?.click();
            }}
            className={`relative rounded-2xl border-2 border-dashed transition-all duration-200 cursor-pointer overflow-hidden ${
              isDragging
                ? 'border-[#FFE500] bg-amber-50/70 scale-[1.01] shadow-md ring-2 ring-[#FFE500]/30'
                : images.length > 0
                ? 'border-gray-200 bg-gray-50/50 hover:border-amber-400 hover:bg-amber-50/20'
                : 'border-gray-300 bg-gray-50/60 hover:border-[#FFE500] hover:bg-amber-50/30'
            }`}
          >
            {/* Uploading Loading Effect */}
            {uploadingImage && (
              <div className="py-10 px-4 flex flex-col items-center justify-center text-center bg-white/95 backdrop-blur-xs">
                <div className="w-12 h-12 rounded-2xl bg-[#FFE500]/20 border border-[#FFE500]/50 flex items-center justify-center mb-3">
                  <Loader2 size={24} className="text-[#171717] animate-spin" />
                </div>
                <h5 className="text-xs font-extrabold text-[#171717]">Uploading & Optimizing Images...</h5>
                <p className="text-[11px] text-gray-500 mt-0.5">Directly uploading to cloud storage</p>
                <div className="w-44 h-1.5 bg-gray-100 rounded-full mt-3 overflow-hidden">
                  <div className="h-full bg-[#FFE500] rounded-full animate-pulse w-3/4" />
                </div>
              </div>
            )}

            {/* Uploaded Multiple Images Preview Grid */}
            {!uploadingImage && images.length > 0 && (
              <div className="p-4 space-y-3" onClick={(e) => e.stopPropagation()}>
                <div className="flex flex-wrap gap-3">
                  {images.map((imgUrl, idx) => (
                    <div
                      key={`${imgUrl}-${idx}`}
                      className="relative w-24 h-24 rounded-xl bg-white border border-gray-200 overflow-hidden shadow-2xs flex items-center justify-center p-1"
                    >
                      <img
                        src={imgUrl}
                        alt={`${name || 'Product'} ${idx + 1}`}
                        className="w-full h-full object-contain rounded-lg"
                      />
                      {idx === 0 && (
                        <span className="absolute bottom-1 left-1 px-1.5 py-0.5 bg-[#171717] text-[#FFE500] text-[9px] font-extrabold rounded">
                          Main
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => handleRemoveImageAt(idx)}
                        className="absolute top-1 right-1 w-5 h-5 rounded-full bg-red-600 text-white flex items-center justify-center hover:bg-red-700 transition cursor-pointer"
                        title="Remove image"
                      >
                        <X size={11} />
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="w-24 h-24 rounded-xl border-2 border-dashed border-gray-300 hover:border-[#FFE500] bg-white flex flex-col items-center justify-center gap-1 text-gray-600 hover:text-[#171717] transition cursor-pointer"
                  >
                    <Plus size={18} />
                    <span className="text-[10px] font-bold">Add More</span>
                  </button>
                </div>
              </div>
            )}

            {/* Empty State: Dotted Upload Box */}
            {!uploadingImage && images.length === 0 && (
              <div className="py-8 px-4 flex flex-col items-center justify-center text-center select-none">
                <div className="w-12 h-12 rounded-2xl bg-amber-100/70 border border-amber-200/60 text-amber-900 flex items-center justify-center mb-2.5 transition-transform group-hover:scale-105">
                  <Upload size={22} className="text-amber-800" />
                </div>
                <p className="text-xs font-extrabold text-[#171717]">
                  <span className="text-amber-900 underline decoration-[#FFE500] decoration-2 underline-offset-2">Click to upload from device</span> or drag & drop
                </p>
                <p className="text-[11px] text-gray-400 mt-1">
                  PNG, JPG, WEBP up to 5MB · Directly uploaded & optimized
                </p>
              </div>
            )}
          </div>

          {/* Success / Error Feedback */}
          {uploadProgress && (
            <div className="mt-2.5 p-2.5 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl text-xs flex items-center gap-2">
              <CheckCircle2 size={14} className="shrink-0 text-emerald-600" />
              <span>{uploadProgress}</span>
            </div>
          )}
          {uploadError && (
            <div className="mt-2.5 p-2.5 bg-red-50 border border-red-200 text-[#E52222] rounded-xl text-xs flex items-center gap-2">
              <AlertCircle size={14} className="shrink-0" />
              <span>{uploadError}</span>
            </div>
          )}

          {/* Alternative URL Input Toggle */}
          <div className="mt-2.5 flex items-center justify-between text-[11px]">
            <span className="text-gray-400">Direct instant upload enabled</span>
            {!showUrlInput && !image && (
              <button
                type="button"
                onClick={() => setShowUrlInput(true)}
                className="font-semibold text-gray-500 hover:text-black underline cursor-pointer"
              >
                Or paste image URL directly
              </button>
            )}
          </div>

          {showUrlInput && (
            <div className="mt-2 flex items-center gap-2">
              <input
                type="url"
                value={image}
                onChange={(e) => setImage(e.target.value)}
                placeholder="Paste public image URL (https://...)"
                className="flex-1 text-xs p-2.5 border border-gray-200 rounded-xl bg-white text-gray-700 focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
              />
              <button
                type="button"
                onClick={() => setShowUrlInput(false)}
                className="px-2.5 py-2 text-xs font-semibold text-gray-500 hover:text-black cursor-pointer"
              >
                Close
              </button>
            </div>
          )}
        </div>

        {/* Modal Actions */}
        <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2.5 sm:gap-3 pt-4 border-t border-gray-100">
          <Button variant="secondary" size="md" onClick={onClose} disabled={submitting} className="w-full sm:w-auto justify-center">
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            size="md"
            loading={submitting}
            className="w-full sm:w-auto justify-center bg-[#FFE500] hover:bg-[#F2DA00] text-[#171717] font-extrabold"
          >
            {isEditing ? 'Save Product Changes' : 'Create Product'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
