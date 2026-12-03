const mongoose = require('mongoose');

/**
 * JesFi Homepage Showcase Banner Model
 * Represents a dynamic promotional/festive banner displayed on the Customer App Home Screen.
 * Strictly enforces that only one showcase banner can be active at a time.
 */
const showcaseBannerSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      trim: true,
      default: 'Promotional Banner',
      maxlength: [120, 'Banner title cannot exceed 120 characters']
    },
    imageUrl: {
      type: String,
      required: [true, 'Banner media URL is required'],
      trim: true
    },
    mediaType: {
      type: String,
      enum: ['image', 'video'],
      default: 'image'
    },
    publicId: {
      type: String,
      default: null,
      trim: true
    },
    altText: {
      type: String,
      trim: true,
      default: 'JesFi Promotional Showcase Banner',
      maxlength: [200, 'Alt text cannot exceed 200 characters']
    },
    aspectRatio: {
      type: Number,
      default: 1.65,
      min: [0.5, 'Aspect ratio must be at least 0.5'],
      max: [5, 'Aspect ratio cannot exceed 5']
    },
    mediaFraming: {
      focusX: { type: Number, default: 50, min: 0, max: 100 },
      focusY: { type: Number, default: 50, min: 0, max: 100 },
      zoom: { type: Number, default: 1, min: 1, max: 3 }
    },
    displayOrder: {
      type: Number,
      default: 0,
      index: true
    },
    targetUrl: {
      type: String,
      trim: true,
      default: ''
    },
    isActive: {
      type: Boolean,
      default: false,
      index: true
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    }
  },
  {
    timestamps: true
  }
);

/**
 * Index for quickly fetching the single active banner
 */
showcaseBannerSchema.index({ isActive: 1, displayOrder: 1, createdAt: -1 });

module.exports = mongoose.model('ShowcaseBanner', showcaseBannerSchema);
