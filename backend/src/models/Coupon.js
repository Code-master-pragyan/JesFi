const mongoose = require('mongoose');

const couponSchema = new mongoose.Schema({
  code: {
    type: String,
    required: [true, 'Coupon code is required'],
    unique: true,
    trim: true,
    uppercase: true,
    match: [/^[A-Z0-9]{6}$/, 'Coupon code must be exactly 6 uppercase letters or digits']
  },
  discountAmount: {
    type: Number,
    required: [true, 'Discount amount is required'],
    min: [1, 'Discount amount must be at least ₹1']
  },
  isActive: {
    type: Boolean,
    default: true,
    index: true
  },
  usedBy: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    index: true
  }],
  usageCount: {
    type: Number,
    default: 0,
    min: 0
  },
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  }
}, {
  timestamps: true
});

module.exports = mongoose.model('Coupon', couponSchema);
