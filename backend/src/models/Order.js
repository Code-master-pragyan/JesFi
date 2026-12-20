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
  unit: {
    type: String,
    default: '',
    trim: true
  },
  variantLabel: {
    type: String,
    default: '',
    trim: true
  },
  colorName: {
    type: String,
    default: '',
    trim: true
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

const razorpayPaymentMetaSchema = new mongoose.Schema({
  razorpayOrderId: {
    type: String,
    trim: true,
    default: undefined
  },
  receipt: {
    type: String,
    trim: true,
    default: ''
  },
  signatureVerified: {
    type: Boolean,
    default: false
  },
  qrCodeId: {
    type: String,
    trim: true,
    default: undefined
  },
  qrImageUrl: {
    type: String,
    trim: true,
    default: ''
  },
  qrShortUrl: {
    type: String,
    trim: true,
    default: ''
  },
  qrStatus: {
    type: String,
    trim: true,
    default: ''
  },
  expiresAt: {
    type: Date,
    default: null
  },
  paymentId: {
    type: String,
    trim: true,
    default: undefined
  },
  amountPaise: {
    type: Number,
    min: [0, 'Amount in paise cannot be negative'],
    default: null
  },
  paidAt: {
    type: Date,
    default: null
  },
  qrLockToken: {
    type: String,
    trim: true,
    default: undefined
  },
  qrLockExpiresAt: {
    type: Date,
    default: null
  }
}, { _id: false });

const orderPaymentSchema = new mongoose.Schema({
  method: {
    type: String,
    enum: {
      values: ['COD', 'UPI'],
      message: '{VALUE} is not a valid payment method'
    },
    default: 'COD',
    index: true
  },
  status: {
    type: String,
    enum: {
      values: ['pending', 'qr_created', 'paid', 'collected', 'failed', 'expired'],
      message: '{VALUE} is not a valid payment status'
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
      values: ['not_collected', 'held_by_rider', 'deposited_at_shop', 'settled', 'not_applicable'],
      message: '{VALUE} is not a valid deposit status'
    },
    default: function () {
      return this.method === 'UPI' ? 'not_applicable' : 'not_collected';
    },
    validate: {
      validator: function (value) {
        const paymentObj = this.payment || this;
        const paymentMethod = paymentObj.method || 'COD';
        const paymentStatus = paymentObj.status || 'pending';
        if (paymentMethod === 'UPI') {
          return value === 'not_applicable';
        }
        if (paymentMethod === 'COD' && paymentStatus === 'paid') {
          return ['not_applicable', 'not_collected'].includes(value);
        }
        return ['not_collected', 'held_by_rider', 'deposited_at_shop', 'settled'].includes(value);
      },
      message: 'Invalid depositStatus for payment method'
    }
  },
  depositedAt: {
    type: Date,
    default: null
  },
  verifiedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },
  refundStatus: {
    type: String,
    enum: {
      values: ['none', 'pending_manual', 'refunded'],
      message: '{VALUE} is not a valid refund status'
    },
    default: 'none',
    index: true
  },
  refundReason: {
    type: String,
    trim: true,
    default: ''
  },
  refundFlaggedAt: {
    type: Date,
    default: null
  },
  razorpay: {
    type: razorpayPaymentMetaSchema,
    default: () => ({})
  }
}, { _id: false });

const shopSettlementSchema = new mongoose.Schema({
  shop: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Shop',
    required: [true, 'Shop reference is required for settlement']
  },
  shopName: {
    type: String,
    trim: true,
    default: ''
  },
  payableAmount: {
    type: Number,
    required: [true, 'Payable amount is required'],
    min: [0, 'Payable amount cannot be negative']
  },
  status: {
    type: String,
    enum: {
      values: ['pending', 'settled'],
      message: '{VALUE} is not a valid shop settlement status'
    },
    default: 'pending'
  },
  payoutMethod: {
    type: String,
    enum: {
      values: ['UPI', 'BANK_TRANSFER'],
      message: '{VALUE} is not a valid shop payout method'
    },
    default: undefined
  },
  utrReference: {
    type: String,
    trim: true,
    default: ''
  },
  settledAt: {
    type: Date,
    default: null
  },
  settledBy: {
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
    default: function () {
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
      validator: function (items) {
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
  totalBeforeCoins: {
    type: Number,
    default: 0,
    min: [0, 'Pre-coin total cannot be negative']
  },
  coinsApplied: {
    type: Number,
    default: 0,
    min: [0, 'Applied coins cannot be negative']
  },
  coinDiscount: {
    type: Number,
    default: 0,
    min: [0, 'Coin discount cannot be negative']
  },
  couponCode: {
    type: String,
    trim: true,
    uppercase: true,
    default: ''
  },
  couponDiscount: {
    type: Number,
    default: 0,
    min: [0, 'Coupon discount cannot be negative']
  },
  coinsEarned: {
    type: Number,
    default: 0,
    min: [0, 'Earned coins cannot be negative']
  },
  coinsCredited: {
    type: Boolean,
    default: false
  },
  coinsReversed: {
    type: Boolean,
    default: false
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

  // Canonical 7-Stage Order Lifecycle (+ awaiting_payment pre-fulfillment state for UPI checkout)
  status: {
    type: String,
    enum: {
      values: ['awaiting_payment', 'pending', 'confirmed', 'preparing', 'ready_for_pickup', 'out_for_delivery', 'delivered', 'cancelled'],
      message: '{VALUE} is not a valid order status'
    },
    default: 'pending',
    index: true
  },
  paymentExpiresAt: {
    type: Date,
    default: null,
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
  pickedUpAt: {
    type: Date,
    default: null,
    index: true
  },
  deliveredAt: {
    type: Date,
    default: null,
    index: true
  },
  pickupLocationSnapshot: {
    lat: { type: Number, min: -90, max: 90 },
    lng: { type: Number, min: -180, max: 180 }
  },
  deliveryTravelDistanceKm: {
    type: Number,
    default: 0,
    min: [0, 'Delivery travel distance cannot be negative']
  },

  // Customer Payment Subdocument (COD or Razorpay UPI QR)
  payment: {
    type: orderPaymentSchema,
    required: true,
    default: () => ({})
  },

  // Separate Super Admin -> Shop Manual Settlement Records (Independent of COD depositStatus)
  shopSettlements: {
    type: [shopSettlementSchema],
    default: () => []
  },

  // Optional client-supplied Idempotency-Key for safe double-tap / retry deduplication
  idempotencyKey: {
    type: String,
    trim: true,
    default: undefined
  },

  // Customer Post-Delivery Rating & Written Review
  customerRating: {
    type: Number,
    min: 1,
    max: 5,
    default: null
  },
  customerReview: {
    type: String,
    trim: true,
    default: '',
    maxlength: 1000
  },
  ratedAt: {
    type: Date,
    default: null
  }
}, { timestamps: true });

// Compound Query Indexes for Performance
orderSchema.index({ customer: 1, createdAt: -1 });
orderSchema.index({ shop: 1, status: 1 });
orderSchema.index({ shops: 1, status: 1 });
orderSchema.index({ town: 1, status: 1 });
orderSchema.index({ rider: 1, status: 1 });
orderSchema.index({ rider: 1, status: 1, deliveredAt: -1 });
orderSchema.index({ 'payment.method': 1, 'payment.status': 1 });
orderSchema.index(
  { 'payment.razorpay.razorpayOrderId': 1 },
  { unique: true, partialFilterExpression: { 'payment.razorpay.razorpayOrderId': { $type: 'string' } } }
);
orderSchema.index(
  { 'payment.razorpay.qrCodeId': 1 },
  { unique: true, partialFilterExpression: { 'payment.razorpay.qrCodeId': { $type: 'string' } } }
);
orderSchema.index(
  { 'payment.razorpay.paymentId': 1 },
  { unique: true, partialFilterExpression: { 'payment.razorpay.paymentId': { $type: 'string' } } }
);
orderSchema.index({ 'shopSettlements.shop': 1, 'shopSettlements.status': 1 });
orderSchema.index(
  { customer: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKey: { $type: 'string', $gt: '' } }
  }
);

module.exports = mongoose.models.Order || mongoose.model('Order', orderSchema);
