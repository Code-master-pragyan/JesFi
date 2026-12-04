const mongoose = require('mongoose');

const paymentAttemptSchema = new mongoose.Schema({
  order: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Order',
    required: [true, 'Order reference is required'],
    index: true
  },
  customer: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: [true, 'Customer reference is required'],
    index: true
  },
  rider: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null,
    index: true
  },
  flowType: {
    type: String,
    enum: {
      values: ['CHECKOUT_ORDER', 'COD_QR_FALLBACK'],
      message: '{VALUE} is not a valid payment attempt flow type'
    },
    default: 'COD_QR_FALLBACK',
    index: true
  },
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
  razorpayQrCodeId: {
    type: String,
    trim: true,
    default: undefined
  },
  razorpayPaymentId: {
    type: String,
    trim: true,
    default: undefined
  },
  amountPaise: {
    type: Number,
    required: [true, 'Amount in paise is required'],
    min: [0, 'Amount in paise cannot be negative']
  },
  currency: {
    type: String,
    default: 'INR',
    uppercase: true,
    trim: true
  },
  status: {
    type: String,
    enum: {
      values: ['created', 'active', 'paid', 'failed', 'expired', 'closed'],
      message: '{VALUE} is not a valid payment attempt status'
    },
    default: 'created',
    index: true
  },
  expiresAt: {
    type: Date,
    default: null
  },
  paidAt: {
    type: Date,
    default: null
  },
  failureReason: {
    type: String,
    trim: true,
    default: ''
  },
  reconciliationNotes: {
    type: String,
    trim: true,
    default: ''
  },
  requiresRefund: {
    type: Boolean,
    default: false,
    index: true
  }
}, { timestamps: true });

paymentAttemptSchema.index({ order: 1, createdAt: -1 });
paymentAttemptSchema.index(
  { razorpayOrderId: 1 },
  { unique: true, partialFilterExpression: { razorpayOrderId: { $type: 'string' } } }
);
paymentAttemptSchema.index(
  { razorpayQrCodeId: 1 },
  { unique: true, partialFilterExpression: { razorpayQrCodeId: { $type: 'string' } } }
);
paymentAttemptSchema.index(
  { razorpayPaymentId: 1 },
  { unique: true, partialFilterExpression: { razorpayPaymentId: { $type: 'string' } } }
);

module.exports = mongoose.models.PaymentAttempt || mongoose.model('PaymentAttempt', paymentAttemptSchema);
