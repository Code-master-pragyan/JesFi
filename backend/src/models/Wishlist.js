const mongoose = require('mongoose');

/**
 * JesFi Stage 3.3.8 — Customer Wishlist Model
 * Associating authenticated Customer with saved Products.
 * 
 * Rules:
 * - One customer cannot have duplicate entries for the same product (compound unique index).
 * - References Shop and Town to support multi-store availability checks.
 * - Sensitive merchant fields (costPrice) must never be returned in wishlist queries.
 */
const wishlistSchema = new mongoose.Schema({
  customer: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: [true, 'Customer reference is required'],
    index: true
  },
  product: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Product',
    required: [true, 'Product reference is required'],
    index: true
  },
  shop: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Shop',
    index: true
  },
  town: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Town',
    index: true
  }
}, { timestamps: true });

// Compound unique index prevents duplicate wishlist entries per customer
wishlistSchema.index({ customer: 1, product: 1 }, { unique: true });

// Compound index for chronological retrieval per customer
wishlistSchema.index({ customer: 1, createdAt: -1 });

module.exports = mongoose.model('Wishlist', wishlistSchema);
