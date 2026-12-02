const mongoose = require('mongoose');

const orderItemSchema = new mongoose.Schema({
  product: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'Product', 
    required: [true, 'Product reference is required'] 
  },
  shop: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Shop'
  },
  shopName: {
    type: String,
    trim: true,
    default: ''
  },
  name: { 
    type: String, 
    required: [true, 'Product name is required'], 
    trim: true 
  },
  wholesalePrice: { 
    type: Number, 
    default: 0, 
    min: [0, 'Wholesale unit price cannot be negative'] 
  },
  retailPrice: { 
    type: Number, 
    default: 0, 
    min: [0, 'Retail unit price cannot be negative'] 
  },
  wholesaleTotal: { 
    type: Number, 
    default: 0, 
    min: [0, 'Wholesale line total cannot be negative'] 
  },
  retailTotal: { 
    type: Number, 
    default: 0, 
    min: [0, 'Retail line total cannot be negative'] 
  },
  lineMargin: { 
    type: Number, 
    default: 0 
  },
  price: { 
    type: Number, 
    required: [true, 'Unit price is required'], 
    min: [0, 'Unit price cannot be negative'] 
  },
  costPrice: { 
    type: Number, 
    default: 0, 
    min: [0, 'Cost price cannot be negative'] 
  },
  quantity: { 
    type: Number, 
    required: [true, 'Quantity is required'], 
    min: [1, 'Quantity must be at least 1'] 
  },
  image: { 
    type: String, 
    default: '' 
  }
}, { _id: false });

const orderStatusHistorySchema = new mongoose.Schema({
  status: { 
    type: String, 
    required: true 
  },
  at: { 
    type: Date, 
    default: Date.now 
  },
  actor: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'User', 
    default: null 
  }
}, { _id: false });

const orderFinancialsSchema = new mongoose.Schema({
  // Official Margin-Based Revenue Model
  totalRetailValue: { 
    type: Number, 
    default: 0, 
    min: [0, 'Retail total cannot be negative'] 
  },
  totalWholesaleValue: { 
    type: Number, 
    default: 0, 
    min: [0, 'Wholesale total cannot be negative'] 
  },
  totalProductMargin: { 
    type: Number, 
    default: 0 
  },
  platformCommissionRate: { 
    type: Number, 
    default: 0,
    min: [0, 'Commission rate cannot be negative'],
    max: [100, 'Commission rate cannot exceed 100%']
  },
  platformCommissionAmount: { 
    type: Number, 
    default: 0,
    min: [0, 'Commission amount cannot be negative']
  },
  shopPayoutAmount: { 
    type: Number, 
    required: true, 
    default: 0,
    min: [0, 'Shop payout amount cannot be negative']
  },
  riderPayoutAmount: { 
    type: Number, 
    required: true, 
    default: 0,
    min: [0, 'Rider payout amount cannot be negative']
  },
  riderPayoutStatus: {
    type: String,
    default: 'pending_policy',
    trim: true
  },
  platformNetProfit: { 
    type: Number, 
    required: true, 
    default: 0 
  }
}, { _id: false });

const returnedItemSchema = new mongoose.Schema({
  productId: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'Product', 
    required: true 
  },
  name: { 
    type: String, 
    required: true 
  },
  dispatchedQuantity: { 
    type: Number, 
    required: true, 
    min: 1 
  },
  returnedQuantity: { 
    type: Number, 
    required: true, 
    min: 0 
  },
  acceptedRestockQuantity: { 
    type: Number, 
    required: true, 
    min: 0 
  },
  rejectedDamagedQuantity: { 
    type: Number, 
    required: true, 
    min: 0 
  },
  missingQuantity: { 
    type: Number, 
    required: true, 
    min: 0 
  },
  restockedQuantity: { 
    type: Number, 
    required: true, 
    min: 0 
  },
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
  items: { 
    type: [returnedItemSchema], 
    default: [] 
  },
  inspectedAt: { 
    type: Date, 
    default: null 
  },
  inspectedBy: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'User', 
    default: null 
  },
  approvedAt: { 
    type: Date, 
    default: null 
  },
  approvedBy: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'User', 
    default: null 
  },
  totalDispatchedUnits: { type: Number, default: 0 },
  totalReturnedUnits: { type: Number, default: 0 },
  totalRestockedUnits: { type: Number, default: 0 },
  totalLossUnits: { type: Number, default: 0 },
  closureReason: { type: String, default: '', trim: true },
  auditNotes: { type: String, default: '', trim: true }
}, { _id: false });

const inventoryTrackingSchema = new mongoose.Schema({
  reserved: { 
    type: Boolean, 
    default: false 
  },
  reservedAt: { 
    type: Date, 
    default: null 
  },
  restored: { 
    type: Boolean, 
    default: false 
  },
  restoredAt: { 
    type: Date, 
    default: null 
  },
  restoredBy: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'User', 
    default: null 
  },
  requiresReconciliation: { 
    type: Boolean, 
    default: false, 
    index: true 
  },
  reconciliation: { 
    type: inventoryReconciliationSchema, 
    default: null 
  }
}, { _id: false });

const codPaymentSchema = new mongoose.Schema({
  method: { 
    type: String, 
    default: 'COD', 
    immutable: true 
  },
  status: { 
    type: String, 
    enum: {
      values: ['pending', 'collected'],
      message: '{VALUE} is not a valid COD payment status'
    }, 
    default: 'pending', 
    index: true 
  },
  collectedAt: { 
    type: Date, 
    default: null 
  },
  collectedBy: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'User', 
    default: null 
  },
  depositStatus: { 
    type: String, 
    enum: {
      values: ['not_collected', 'held_by_rider', 'deposited_at_shop', 'settled'],
      message: '{VALUE} is not a valid COD deposit status'
    }, 
    default: 'not_collected' 
  },
  depositedAt: { 
    type: Date, 
    default: null 
  },
  verifiedBy: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'User', 
    default: null 
  }
}, { _id: false });

const orderSchema = new mongoose.Schema({
  customer: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'User', 
    required: [true, 'Customer reference is required'], 
    index: true 
  },
  customerName: { 
    type: String, 
    required: [true, 'Customer name is required'], 
    trim: true 
  },
  phone: { 
    type: String, 
    required: [true, 'Customer phone is required'], 
    trim: true 
  },
  address: { 
    type: String, 
    required: [true, 'Delivery address is required'], 
    trim: true 
  },
  deliveryLocation: {
    lat: { 
      type: Number, 
      required: [true, 'Delivery latitude is required'], 
      min: [-90, 'Latitude cannot be less than -90'], 
      max: [90, 'Latitude cannot exceed 90'] 
    },
    lng: { 
      type: Number, 
      required: [true, 'Delivery longitude is required'], 
      min: [-180, 'Longitude cannot be less than -180'], 
      max: [180, 'Longitude cannot exceed 180'] 
    }
  },
  instructions: { 
    type: String, 
    default: '', 
    trim: true 
  },

  // Mandatory Multi-Store Shop & Town Association
  // Primary shop for backwards compatibility
  shop: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'Shop', 
    required: [true, 'Shop reference is required'], 
    index: true 
  },
  // All fulfilling shops in this same-town order
  shops: {
    type: [{ 
      type: mongoose.Schema.Types.ObjectId, 
      ref: 'Shop' 
    }],
    default: function() {
      return this.shop ? [this.shop] : [];
    },
    index: true
  },
  town: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'Town', 
    required: [true, 'Town reference is required'], 
    index: true 
  },

  items: { 
    type: [orderItemSchema], 
    required: [true, 'Order items are required'],
    validate: {
      validator: function(items) {
        return Array.isArray(items) && items.length > 0;
      },
      message: 'Order must contain at least one item'
    }
  },

  subtotal: { 
    type: Number, 
    required: [true, 'Subtotal is required'], 
    min: [0, 'Subtotal cannot be negative'] 
  },
  deliveryDistanceKm: {
    type: Number,
    default: 0,
    min: [0, 'Delivery distance cannot be negative']
  },
  deliveryRatePerKm: {
    type: Number,
    default: 8,
    min: [0, 'Delivery rate cannot be negative']
  },
  deliveryDistanceSource: {
    type: String,
    default: 'route_service'
  },
  deliveryFee: { 
    type: Number, 
    required: [true, 'Delivery fee is required'], 
    min: [0, 'Delivery fee cannot be negative'] 
  },
  totalAmount: { 
    type: Number, 
    required: [true, 'Total amount is required'], 
    min: [0, 'Total amount cannot be negative'] 
  },

  // Shop-Committed Delivery Time
  estimatedDeliveryMinutes: { 
    type: Number, 
    default: null,
    min: [1, 'Estimated delivery minutes must be at least 1']
  },
  estimatedDeliveryAt: { 
    type: Date, 
    default: null 
  },

  // Canonical 7-Stage Order Lifecycle
  status: {
    type: String,
    enum: {
      values: ['pending', 'confirmed', 'preparing', 'ready_for_pickup', 'out_for_delivery', 'delivered', 'cancelled'],
      message: '{VALUE} is not a valid order status'
    },
    default: 'pending',
    index: true
  },
  statusHistory: { 
    type: [orderStatusHistorySchema], 
    default: () => [{ status: 'pending', at: new Date() }] 
  },
  cancellationReason: { 
    type: String, 
    default: '', 
    trim: true 
  },
  cancelledBy: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'User', 
    default: null 
  },

  // Financial Metadata for Super Admin P&L Reporting
  financials: { 
    type: orderFinancialsSchema, 
    required: true,
    default: () => ({})
  },

  // Inventory Reservation & Reconciliation Audit
  inventory: { 
    type: inventoryTrackingSchema, 
    default: () => ({}) 
  },

  // Assigned Town Delivery Partner & Live GPS
  rider: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'User', 
    default: null, 
    index: true 
  },
  riderLocation: {
    lat: { type: Number, min: -90, max: 90 },
    lng: { type: Number, min: -180, max: 180 },
    heading: { type: Number, default: null },
    speed: { type: Number, default: null },
    updatedAt: { type: Date }
  },

  // Exclusive Cash on Delivery Settlement Subdocument
  payment: { 
    type: codPaymentSchema, 
    required: true,
    default: () => ({})
  }
}, { timestamps: true });

// Compound Query Indexes for Performance
orderSchema.index({ customer: 1, createdAt: -1 });
orderSchema.index({ shop: 1, status: 1 });
orderSchema.index({ shops: 1, status: 1 });
orderSchema.index({ town: 1, status: 1 });
orderSchema.index({ rider: 1, status: 1 });

module.exports = mongoose.models.Order || mongoose.model('Order', orderSchema);
