# Database Schema Specification — JesFi Multi-Store Platform

**Document Version:** 2.0.0  
**Effective Date:** November 12, 2026  
**Status:** AUTHORITATIVE (Supersedes Version 1.0 Single Dark Store Database Schema)  

---

## 1. Schema Design Principles

1. **District-Town-Shop Multi-Vendor Hierarchy**:
   - Platform entities follow a relational hierarchy: $\text{Towns} \longrightarrow \text{Shops} \longrightarrow \text{Products} \ \& \ \text{Orders}$.
   - Shops and Towns are indexed spatially using MongoDB GeoJSON `Point` coordinates with a `2dsphere` index to enable ultra-fast proximity calculations (`$geoNear`).
2. **Actor Role Hierarchy**:
   - `User.role` enum strictly supports: `['customer', 'rider', 'shop_manager', 'super_admin']`.
   - Shop Managers are associated with their `shop` ID.
   - Delivery Partners (Riders) are assigned to their `town` ID.
3. **Product Ownership & Proximity**:
   - Products are owned by individual shops (`shop: ObjectId ref 'Shop'`).
   - The same catalog item stocked in multiple shops appears as distinct, distance-tagged product listings tied to respective shops.
4. **Order Commitment & P&L Tracking**:
   - Orders are single-shop transactions containing explicit shop and town foreign keys.
   - Financial metadata stores the platform commission rate, platform commission amount, and shop payout amount for Super Admin P&L reporting.
   - Stores shop-committed `estimatedDeliveryMinutes` and `estimatedDeliveryAt`.
5. **Inventory & COD Invariants**:
   - Stock is reserved atomically when order transitions `pending` $\to$ `confirmed`.
   - In-store cancellation restores stock to the shop's catalog atomically.
   - Transit cancellation triggers physical return and audited shop reconciliation (`inventory.requiresReconciliation = true`).

---

## 2. MongoDB Mongoose Collections

### 2.1 `towns` Collection
Defines the commercial hubs/clusters within the district.

```javascript
const mongoose = require('mongoose');

const townSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, unique: true }, // e.g. 'Town Center', 'North Hub'
  district: { type: String, required: true, default: 'Kozhikode', trim: true },
  location: {
    type: { type: String, enum: ['Point'], default: 'Point' },
    coordinates: { type: [Number], required: true } // [longitude, latitude]
  },
  serviceRadiusKm: { type: Number, required: true, default: 10, min: 1 },
  isActive: { type: Boolean, default: true, index: true }
}, { timestamps: true });

townSchema.index({ location: '2dsphere' });
module.exports = mongoose.model('Town', townSchema);
```

---

### 2.2 `shops` Collection
Defines merchant shops in each town.

```javascript
const mongoose = require('mongoose');

const shopSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  town: { type: mongoose.Schema.Types.ObjectId, ref: 'Town', required: true, index: true },
  category: { 
    type: String, 
    required: true, 
    enum: ['Grocery', 'Fruits & Vegetables', 'Bakery', 'Meat & Poultry', 'Dairy', 'Daily Essentials', 'General'],
    default: 'Grocery',
    index: true 
  },
  address: { type: String, required: true, trim: true },
  location: {
    type: { type: String, enum: ['Point'], default: 'Point' },
    coordinates: { type: [Number], required: true } // [longitude, latitude]
  },
  phone: { type: String, required: true, trim: true },
  manager: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  commissionRate: { type: Number, required: true, default: 10, min: 0, max: 100 }, // Platform commission %
  isActive: { type: Boolean, default: true, index: true },
  operatingHours: {
    opensAt: { type: String, default: '08:00' },
    closesAt: { type: String, default: '21:00' }
  }
}, { timestamps: true });

shopSchema.index({ location: '2dsphere' });
shopSchema.index({ town: 1, category: 1, isActive: 1 });
module.exports = mongoose.model('Shop', shopSchema);
```

---

### 2.3 `users` Collection
Stores Customers, Delivery Partners, Shop Managers, and Super Administrators.

```javascript
const mongoose = require('mongoose');

const addressSchema = new mongoose.Schema({
  label: { type: String, required: true, trim: true, maxlength: 40 }, // 'Home', 'Work', etc.
  address: { type: String, required: true, trim: true, maxlength: 500 },
  lat: { type: Number, required: true, min: -90, max: 90 },
  lng: { type: Number, required: true, min: -180, max: 180 },
  isDefault: { type: Boolean, default: false }
}, { timestamps: true });

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
  phone: { type: String, default: '', trim: true },
  passwordHash: { type: String, required: true, select: false },
  role: { 
    type: String, 
    enum: ['customer', 'rider', 'shop_manager', 'super_admin'], 
    default: 'customer', 
    index: true 
  },
  isActive: { type: Boolean, default: true },
  addresses: { type: [addressSchema], default: [] },
  
  // Role-Specific Entity Links
  shop: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', default: null }, // Required if role is shop_manager
  town: { type: mongoose.Schema.Types.ObjectId, ref: 'Town', default: null }  // Required if role is rider
}, { timestamps: true });

module.exports = mongoose.model('User', userSchema);
```

---

### 2.4 `products` Collection
Stores products belonging to specific merchant shops.

```javascript
const mongoose = require('mongoose');

const productSchema = new mongoose.Schema({
  shop: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', required: true, index: true },
  town: { type: mongoose.Schema.Types.ObjectId, ref: 'Town', required: true, index: true },
  name: { type: String, required: true, trim: true },
  category: { type: String, required: true, trim: true, index: true },
  description: { type: String, default: '', trim: true },
  unit: { type: String, default: '1 unit', trim: true }, // e.g. '1 kg', '500 g', '1 pc'
  price: { type: Number, required: true, min: 0 }, // Selling price to customer
  costPrice: { type: Number, default: 0, min: 0 }, // Wholesale cost price for P&L tracking
  originalPrice: { type: Number, min: 0 },
  stock: { type: Number, default: 0, min: 0 },
  image: { type: String, default: '' }, // Cloudinary secure URL
  isAvailable: { type: Boolean, default: true, index: true }
}, { timestamps: true });

// Text and multi-key indexes for rapid search
productSchema.index({ name: 'text', description: 'text', category: 'text' });
productSchema.index({ shop: 1, isAvailable: 1, stock: 1 });
productSchema.index({ town: 1, isAvailable: 1, stock: 1 });

module.exports = mongoose.model('Product', productSchema);
```

---

### 2.5 `orders` Collection
Encapsulates single-shop transactions, shop delivery commitments, town fleet dispatch, and financial P&L.

```javascript
const mongoose = require('mongoose');

const orderItemSchema = new mongoose.Schema({
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
  name: { type: String, required: true },
  price: { type: Number, required: true, min: 0 },
  costPrice: { type: Number, default: 0, min: 0 },
  quantity: { type: Number, required: true, min: 1 },
  image: { type: String, default: '' }
}, { _id: false });

const orderStatusHistorySchema = new mongoose.Schema({
  status: { type: String, required: true },
  at: { type: Date, default: Date.now },
  actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }
}, { _id: false });

const returnedItemSchema = new mongoose.Schema({
  productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
  name: { type: String, required: true },
  dispatchedQuantity: { type: Number, required: true, min: 1 },
  returnedQuantity: { type: Number, required: true, min: 0 },
  acceptedRestockQuantity: { type: Number, required: true, min: 0 },
  rejectedDamagedQuantity: { type: Number, required: true, min: 0 },
  missingQuantity: { type: Number, required: true, min: 0 },
  restockedQuantity: { type: Number, required: true, min: 0 },
  rejectionReason: { 
    type: String, 
    enum: ['none', 'damaged', 'expired', 'spoiled', 'packaging_crushed', 'tampered', 'other'], 
    default: 'none' 
  }
}, { _id: false });

const inventoryReconciliationSchema = new mongoose.Schema({
  status: { 
    type: String, 
    enum: ['pending_inspection', 'fully_reconciled', 'closed_without_restock'], 
    default: 'pending_inspection' 
  },
  items: { type: [returnedItemSchema], default: [] },
  inspectedAt: { type: Date, default: null },
  inspectedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }, // Shop Manager ID
  approvedAt: { type: Date, default: null },
  approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  totalDispatchedUnits: { type: Number, default: 0 },
  totalReturnedUnits: { type: Number, default: 0 },
  totalRestockedUnits: { type: Number, default: 0 },
  totalLossUnits: { type: Number, default: 0 },
  closureReason: { type: String, default: '' },
  auditNotes: { type: String, default: '' }
}, { _id: false });

const inventoryTrackingSchema = new mongoose.Schema({
  reserved: { type: Boolean, default: false },
  reservedAt: { type: Date, default: null },
  restored: { type: Boolean, default: false },
  restoredAt: { type: Date, default: null },
  restoredBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  requiresReconciliation: { type: Boolean, default: false, index: true },
  reconciliation: { type: inventoryReconciliationSchema, default: null }
}, { _id: false });

const codPaymentSchema = new mongoose.Schema({
  method: { type: String, default: 'COD', immutable: true },
  status: { type: String, enum: ['pending', 'collected'], default: 'pending', index: true },
  collectedAt: { type: Date, default: null },
  collectedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  depositStatus: { 
    type: String, 
    enum: ['not_collected', 'held_by_rider', 'deposited_at_shop', 'settled'], 
    default: 'not_collected' 
  },
  depositedAt: { type: Date, default: null },
  verifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }
}, { _id: false });

const orderFinancialsSchema = new mongoose.Schema({
  platformCommissionRate: { type: Number, required: true, default: 10 },
  platformCommissionAmount: { type: Number, required: true, default: 0 },
  shopPayoutAmount: { type: Number, required: true, default: 0 },
  riderPayoutAmount: { type: Number, required: true, default: 0 },
  platformNetProfit: { type: Number, required: true, default: 0 }
}, { _id: false });

const orderSchema = new mongoose.Schema({
  customer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  customerName: { type: String, required: true, trim: true },
  phone: { type: String, required: true, trim: true },
  address: { type: String, required: true, trim: true },
  deliveryLocation: {
    lat: { type: Number, required: true, min: -90, max: 90 },
    lng: { type: Number, required: true, min: -180, max: 180 }
  },
  
  // Mandatory Shop & Town Association
  shop: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', required: true, index: true },
  town: { type: mongoose.Schema.Types.ObjectId, ref: 'Town', required: true, index: true },
  
  items: { type: [orderItemSchema], required: true },
  subtotal: { type: Number, required: true, min: 0 },
  deliveryFee: { type: Number, required: true, default: 0, min: 0 },
  totalAmount: { type: Number, required: true, min: 0 },
  
  // Shop Delivery Commitment
  estimatedDeliveryMinutes: { type: Number, default: null },
  estimatedDeliveryAt: { type: Date, default: null },
  
  // Canonical Order Lifecycle
  status: {
    type: String,
    enum: ['pending', 'confirmed', 'preparing', 'ready_for_pickup', 'out_for_delivery', 'delivered', 'cancelled'],
    default: 'pending',
    index: true
  },
  statusHistory: { type: [orderStatusHistorySchema], default: () => [{ status: 'pending' }] },
  cancellationReason: { type: String, default: '' },
  cancelledBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  
  // Financial P&L Metadata
  financials: { type: orderFinancialsSchema, required: true },
  
  // Inventory Reservation Tracking
  inventory: { type: inventoryTrackingSchema, default: () => ({}) },
  
  // Assigned Town Delivery Partner & GPS
  rider: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
  riderLocation: {
    lat: { type: Number, min: -90, max: 90 },
    lng: { type: Number, min: -180, max: 180 },
    updatedAt: { type: Date }
  },
  
  // Cash on Delivery Settlement
  payment: { type: codPaymentSchema, required: true }
}, { timestamps: true });

module.exports = mongoose.model('Order', orderSchema);
```

---

### 2.6 `shoppingslips` Collection
Customer-uploaded physical grocery lists associated with a target shop or town.

```javascript
const mongoose = require('mongoose');

const quotationItemSchema = new mongoose.Schema({
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', default: null },
  name: { type: String, required: true, trim: true },
  price: { type: Number, required: true, min: 0 },
  quantity: { type: Number, required: true, min: 1, default: 1 },
  unit: { type: String, default: '1 unit', trim: true }
}, { _id: false });

const shoppingSlipSchema = new mongoose.Schema({
  customer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  customerName: { type: String, required: true, trim: true },
  phone: { type: String, required: true, trim: true },
  shop: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', required: true, index: true },
  town: { type: mongoose.Schema.Types.ObjectId, ref: 'Town', required: true, index: true },
  imageUrl: { type: String, required: true },
  notes: { type: String, default: '', trim: true },
  deliveryAddress: {
    label: { type: String, default: 'Home' },
    address: { type: String, required: true },
    lat: { type: Number, required: true, min: -90, max: 90 },
    lng: { type: Number, required: true, min: -180, max: 180 }
  },
  status: {
    type: String,
    enum: ['submitted', 'reviewing', 'quoted', 'accepted', 'rejected', 'converted'],
    default: 'submitted',
    index: true
  },
  quotedItems: { type: [quotationItemSchema], default: [] },
  subtotal: { type: Number, default: 0, min: 0 },
  deliveryFee: { type: Number, default: 0, min: 0 },
  totalQuotedAmount: { type: Number, default: 0, min: 0 },
  operatorNotes: { type: String, default: '' },
  orderId: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', default: null }
}, { timestamps: true });

module.exports = mongoose.model('ShoppingSlip', shoppingSlipSchema);
```
