const mongoose = require('mongoose');
const { TAXONOMY_VERSION, isValidTaxonomyIdFormat, getTaxonomyNode } = require('../search/taxonomy/taxonomyService');

const SEARCH_META_SOURCES = Object.freeze([
  'deterministic_enrichment',
  'merchant_provided',
  'manual_review',
  'ai_assisted'
]);

const searchAttributeSchema = new mongoose.Schema({
  key: { type: String, required: true, trim: true, maxlength: 40 },
  value: { type: String, required: true, trim: true, maxlength: 80 }
}, { _id: false, id: false });

const searchMetaSchema = new mongoose.Schema({
  taxonomyIds: {
    type: [{ type: String, trim: true, maxlength: 80 }],
    default: undefined,
    validate: {
      validator: function(arr) {
        if (arr === undefined || arr === null) return true;
        if (!Array.isArray(arr) || arr.length > 8) return false;
        const shouldCheckKnown = !this.taxonomyVersion || this.taxonomyVersion === TAXONOMY_VERSION;
        const seen = new Set();
        for (const id of arr) {
          if (!isValidTaxonomyIdFormat(id) || seen.has(id)) return false;
          seen.add(id);
          if (shouldCheckKnown && !getTaxonomyNode(id)) return false;
        }
        if (arr.includes('unclassified.unknown') && arr.length > 1) return false;
        return true;
      },
      message: 'searchMeta.taxonomyIds must contain at most 8 unique valid taxonomy identifiers.'
    }
  },
  primaryTaxonomyId: {
    type: String,
    trim: true,
    maxlength: 80,
    validate: {
      validator: function(v) {
        if (v === undefined || v === null) return true;
        if (!isValidTaxonomyIdFormat(v)) return false;
        const shouldCheckKnown = !this.taxonomyVersion || this.taxonomyVersion === TAXONOMY_VERSION;
        if (shouldCheckKnown && !getTaxonomyNode(v)) return false;
        if (Array.isArray(this.taxonomyIds) && this.taxonomyIds.length > 0 && !this.taxonomyIds.includes(v)) {
          return false;
        }
        return true;
      },
      message: 'searchMeta.primaryTaxonomyId must be a valid taxonomy identifier present in taxonomyIds.'
    }
  },
  brand: {
    type: String,
    trim: true,
    maxlength: 80
  },
  productType: {
    type: String,
    trim: true,
    maxlength: 80
  },
  aliases: {
    type: [{ type: String, trim: true, maxlength: 80 }],
    default: undefined,
    validate: {
      validator: function(arr) {
        return arr === undefined || arr === null || (Array.isArray(arr) && arr.length <= 20);
      },
      message: 'searchMeta.aliases cannot exceed 20 entries.'
    }
  },
  tags: {
    type: [{ type: String, trim: true, maxlength: 60 }],
    default: undefined,
    validate: {
      validator: function(arr) {
        return arr === undefined || arr === null || (Array.isArray(arr) && arr.length <= 20);
      },
      message: 'searchMeta.tags cannot exceed 20 entries.'
    }
  },
  attributes: {
    type: [searchAttributeSchema],
    default: undefined,
    validate: {
      validator: function(arr) {
        return arr === undefined || arr === null || (Array.isArray(arr) && arr.length <= 12);
      },
      message: 'searchMeta.attributes cannot exceed 12 entries.'
    }
  },
  taxonomyVersion: {
    type: String,
    trim: true,
    maxlength: 24
  },
  enrichmentVersion: {
    type: String,
    trim: true,
    maxlength: 24
  },
  inputFingerprint: {
    type: String,
    trim: true,
    maxlength: 80
  },
  source: {
    type: String,
    enum: SEARCH_META_SOURCES,
    default: undefined
  },
  confidence: {
    type: Number,
    min: [0, 'searchMeta.confidence must be >= 0'],
    max: [1, 'searchMeta.confidence must be <= 1']
  },
  isManuallyVerified: {
    type: Boolean,
    default: undefined
  },
  isStale: {
    type: Boolean,
    default: undefined
  },
  staleReason: {
    type: String,
    trim: true,
    maxlength: 160
  },
  updatedAt: {
    type: Date
  }
}, { _id: false, id: false });

const productSchema = new mongoose.Schema({
  shop: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'Shop', 
    required: [true, 'Shop reference is required'], 
    index: true 
  },
  town: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'Town', 
    required: [true, 'Town reference is required'], 
    index: true 
  },
  name: { 
    type: String, 
    required: [true, 'Product name is required'], 
    trim: true 
  },
  category: { 
    type: String, 
    required: [true, 'Category is required'], 
    trim: true, 
    index: true 
  },
  description: { 
    type: String, 
    default: '', 
    trim: true 
  },
  unit: { 
    type: String, 
    default: '1 unit', 
    trim: true 
  },
  retailPrice: { 
    type: Number, 
    default: function() { return this.price; },
    required: [function() { return this.price === undefined && this.retailPrice === undefined; }, 'Retail selling price is required'], 
    min: [0, 'Retail price cannot be negative'],
    validate: {
      validator: function(v) {
        const wholesale = this.wholesalePrice !== undefined ? this.wholesalePrice : this.costPrice;
        if (wholesale !== undefined && v !== undefined) {
          return Number(v) >= Number(wholesale);
        }
        return true;
      },
      message: 'Retail price cannot be less than wholesale price.'
    }
  },
  wholesalePrice: { 
    type: Number, 
    default: function() { return this.costPrice !== undefined ? this.costPrice : 0; },
    required: [function() { return this.costPrice === undefined && this.wholesalePrice === undefined; }, 'Wholesale price is required'], 
    min: [0, 'Wholesale price cannot be negative'] 
  },
  price: { 
    type: Number, 
    default: function() { return this.retailPrice; },
    required: [function() { return this.price === undefined && this.retailPrice === undefined; }, 'Retail selling price is required'], 
    min: [0, 'Price cannot be negative'] 
  },
  costPrice: { 
    type: Number, 
    default: function() { return this.wholesalePrice !== undefined ? this.wholesalePrice : 0; }, 
    min: [0, 'Cost price cannot be negative'] 
  },
  originalPrice: { 
    type: Number, 
    min: [0, 'Original price cannot be negative'] 
  },
  stock: { 
    type: Number, 
    default: 0, 
    min: [0, 'Stock count cannot be negative'] 
  },
  image: { 
    type: String, 
    default: '', 
    trim: true 
  },
  images: [{
    type: String,
    trim: true
  }],
  variants: [{
    label: { type: String, required: true, trim: true },
    price: { type: Number, required: true, min: 0 },
    originalPrice: { type: Number, min: 0 },
    wholesalePrice: { type: Number, default: 0, min: 0 },
    stock: { type: Number, min: 0 }
  }],
  defaultColorName: {
    type: String,
    default: '',
    trim: true
  },
  colorVariants: [{
    colorName: { type: String, required: true, trim: true },
    images: [{ type: String, trim: true }],
    price: { type: Number, required: true, min: 0 },
    originalPrice: { type: Number, min: 0 },
    wholesalePrice: { type: Number, default: 0, min: 0 },
    stock: { type: Number, min: 0 },
    variants: [{
      label: { type: String, required: true, trim: true },
      price: { type: Number, required: true, min: 0 },
      originalPrice: { type: Number, min: 0 },
      wholesalePrice: { type: Number, default: 0, min: 0 },
      stock: { type: Number, min: 0 }
    }]
  }],
  isAvailable: { 
    type: Boolean, 
    default: true, 
    index: true 
  },
  catalogSource: {
    type: String,
    enum: ['merchant_catalog', 'shopping_slip_internal'],
    default: 'merchant_catalog'
  },
  searchMeta: {
    type: searchMetaSchema,
    default: undefined
  },
  openBoxDelivery: {
    type: Boolean,
    default: false
  },
  isReturnable: {
    type: Boolean,
    default: false
  },
  rating: {
    type: Number,
    default: 5.0,
    min: 1,
    max: 5
  },
  ratingCount: {
    type: Number,
    default: 0,
    min: 0
  },
  soldCount: {
    type: Number,
    default: 0,
    min: 0
  }
}, { timestamps: true });

productSchema.pre('validate', function() {
  // Synchronize retailPrice and price
  if (this.retailPrice === undefined && this.price !== undefined) {
    this.retailPrice = this.price;
  }
  if (this.price === undefined && this.retailPrice !== undefined) {
    this.price = this.retailPrice;
  }

  // Synchronize wholesalePrice and costPrice
  if (this.wholesalePrice === undefined && this.costPrice !== undefined) {
    this.wholesalePrice = this.costPrice;
  }
  if (this.costPrice === undefined && this.wholesalePrice !== undefined) {
    this.costPrice = this.wholesalePrice;
  }

  // Official Business Rule: Retail price must be greater than or equal to wholesale price
  if (this.retailPrice !== undefined && this.wholesalePrice !== undefined) {
    if (Number(this.retailPrice) < Number(this.wholesalePrice)) {
      this.invalidate('retailPrice', 'Retail price cannot be less than wholesale price.');
    }
  }

  // Synchronize primary image with images array
  if (Array.isArray(this.images)) {
    this.images = this.images.map((img) => String(img || '').trim()).filter(Boolean);
    if (this.images.length > 0 && !this.image) {
      this.image = this.images[0];
    } else if (this.image && this.images.length === 0) {
      this.images = [this.image];
    }
  } else if (this.image) {
    this.images = [this.image];
  }
});

productSchema.virtual('productMargin').get(function() {
  const retail = this.retailPrice !== undefined ? this.retailPrice : this.price;
  const wholesale = this.wholesalePrice !== undefined ? this.wholesalePrice : this.costPrice;
  if (typeof retail === 'number' && typeof wholesale === 'number') {
    return Math.round((retail - wholesale) * 100) / 100;
  }
  return 0;
});

productSchema.index({ name: 'text', description: 'text' });
productSchema.index({ shop: 1, isAvailable: 1, stock: 1 });
productSchema.index({ town: 1, isAvailable: 1, stock: 1 });
productSchema.index({ town: 1, isAvailable: 1, stock: 1, catalogSource: 1, name: 1 });
productSchema.index({ town: 1, isAvailable: 1, stock: 1, catalogSource: 1, price: 1 });
productSchema.index({ 'searchMeta.primaryTaxonomyId': 1 });
productSchema.index({ 'searchMeta.taxonomyIds': 1 });
productSchema.index({ 'searchMeta.brand': 1 });

module.exports = mongoose.models.Product || mongoose.model('Product', productSchema);
