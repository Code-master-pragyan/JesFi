const mongoose = require('mongoose');

/**
 * Stage 3.3.9 — Customer Notification Model
 * Persists customer-scoped notifications with idempotency protection (eventId)
 * and efficient indexed retrieval.
 */
const notificationSchema = new mongoose.Schema(
  {
    recipient: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: false,
      default: null,
      index: true
    },
    audience: {
      type: String,
      enum: ['user', 'customer', 'rider', 'all'],
      default: 'user',
      index: true
    },
    type: {
      type: String,
      enum: ['order', 'slip', 'delivery', 'general'],
      required: true,
      default: 'general'
    },
    event: {
      type: String,
      required: true
    },
    title: {
      type: String,
      required: true,
      trim: true
    },
    message: {
      type: String,
      required: true,
      trim: true
    },
    data: {
      orderId: { type: mongoose.Schema.Types.ObjectId, ref: 'Order' },
      slipId: { type: mongoose.Schema.Types.ObjectId, ref: 'ShoppingSlip' },
      type: { type: String },
      meta: { type: mongoose.Schema.Types.Mixed }
    },
    isRead: {
      type: Boolean,
      default: false,
      index: true
    },
    readBy: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
      default: []
    },
    readAt: {
      type: Date,
      default: null
    },
    eventId: {
      type: String,
      unique: true,
      sparse: true,
      index: true
    }
  },
  {
    timestamps: true
  }
);

// Compound indexes for optimal performance
notificationSchema.index({ recipient: 1, createdAt: -1 });
notificationSchema.index({ recipient: 1, isRead: 1 });
notificationSchema.index({ audience: 1, createdAt: -1 });
// Automatic 90-day TTL pruning to stay within Atlas M0 512MB storage quota
notificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: 90 * 24 * 60 * 60 });

module.exports = mongoose.model('Notification', notificationSchema);
