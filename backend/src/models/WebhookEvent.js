const mongoose = require('mongoose');

const webhookEventSchema = new mongoose.Schema({
  razorpayEventId: {
    type: String,
    required: [true, 'Razorpay event ID is required'],
    trim: true
  },
  eventType: {
    type: String,
    required: [true, 'Webhook event type is required'],
    trim: true,
    index: true
  },
  relatedPaymentId: {
    type: String,
    trim: true,
    default: undefined
  },
  relatedQrCodeId: {
    type: String,
    trim: true,
    default: undefined
  },
  processingStatus: {
    type: String,
    enum: {
      values: ['received', 'processed', 'ignored', 'failed'],
      message: '{VALUE} is not a valid webhook processing status'
    },
    default: 'received',
    index: true
  },
  receivedAt: {
    type: Date,
    default: Date.now
  },
  processedAt: {
    type: Date,
    default: null
  },
  errorMessage: {
    type: String,
    trim: true,
    default: ''
  }
}, { timestamps: true });

webhookEventSchema.index({ razorpayEventId: 1 }, { unique: true });
webhookEventSchema.index({ relatedPaymentId: 1 }, { sparse: true });
webhookEventSchema.index({ relatedQrCodeId: 1 }, { sparse: true });
webhookEventSchema.index({ createdAt: 1 }, { expireAfterSeconds: 60 * 24 * 60 * 60 });

module.exports = mongoose.models.WebhookEvent || mongoose.model('WebhookEvent', webhookEventSchema);
