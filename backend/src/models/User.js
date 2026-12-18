const mongoose = require('mongoose');

const addressSchema = new mongoose.Schema({
  label: { 
    type: String, 
    required: [true, 'Address label is required'], 
    trim: true, 
    maxlength: [40, 'Label cannot exceed 40 characters'] 
  },
  address: { 
    type: String, 
    required: [true, 'Address string is required'], 
    trim: true, 
    maxlength: [500, 'Address cannot exceed 500 characters'] 
  },
  lat: { 
    type: Number, 
    required: [true, 'Latitude is required'], 
    min: [-90, 'Latitude cannot be less than -90'], 
    max: [90, 'Latitude cannot exceed 90'] 
  },
  lng: { 
    type: Number, 
    required: [true, 'Longitude is required'], 
    min: [-180, 'Longitude cannot be less than -180'], 
    max: [180, 'Longitude cannot exceed 180'] 
  },
  isDefault: { 
    type: Boolean, 
    default: false 
  }
}, { timestamps: true });

const userSchema = new mongoose.Schema({
  name: { 
    type: String, 
    required: [true, 'User name is required'], 
    trim: true 
  },
  email: { 
    type: String, 
    required: [true, 'User email is required'], 
    unique: true, 
    lowercase: true, 
    trim: true, 
    index: true 
  },
  phone: { 
    type: String, 
    default: '', 
    trim: true,
    set: (val) => {
      if (typeof val !== 'string') return '';
      const digits = val.replace(/\D/g, '');
      if (!digits) return '';
      if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
      return digits.length >= 10 ? digits.slice(-10) : digits;
    }
  },
  isVerified: {
    type: Boolean,
    default: false
  },
  authProvider: {
    type: String,
    enum: ['whatsapp', 'email', 'password'],
    default: 'whatsapp'
  },
  passwordHash: { 
    type: String, 
    required: [true, 'Password hash is required'], 
    select: false 
  },
  passwordChangedAt: {
    type: Date,
    default: null
  },
  role: { 
    type: String, 
    enum: {
      values: ['customer', 'rider', 'shopkeeper', 'shop_manager', 'super_admin'],
      message: '{VALUE} is not a valid user role'
    }, 
    default: 'customer', 
    index: true 
  },
  isActive: { 
    type: Boolean, 
    default: true,
    index: true 
  },
  deletedAt: {
    type: Date,
    default: null
  },
  coins: {
    type: Number,
    default: 0,
    min: 0
  },
  riderPoints: {
    type: Number,
    default: 0,
    min: 0
  },
  totalDeliveries: {
    type: Number,
    default: 0,
    min: 0
  },
  addresses: { 
    type: [addressSchema], 
    default: [] 
  },
  
  // Role-Specific Entity Links
  shop: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'Shop', 
    default: null 
  },
  town: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'Town', 
    default: null 
  },

  // Notification Preferences & Device Tokens (Stage 3.3.9)
  pushTokens: [{
    token: { type: String, required: true },
    platform: { type: String, enum: ['android', 'ios', 'web'], default: 'android' },
    createdAt: { type: Date, default: Date.now }
  }],
  // Browser Web Push (VAPID) subscriptions for Manager Dashboard (Desktop & Mobile PWA)
  webPushSubscriptions: [{
    endpoint: { type: String, required: true },
    expirationTime: { type: Number, default: null },
    keys: {
      p256dh: { type: String, required: true },
      auth: { type: String, required: true }
    },
    userAgent: { type: String, default: '' },
    createdAt: { type: Date, default: Date.now },
    updatedAt: { type: Date, default: Date.now }
  }],
  notificationPreferences: {
    orderUpdates: { type: Boolean, default: true },
    slipUpdates: { type: Boolean, default: true },
    deliveryUpdates: { type: Boolean, default: true }
  }
}, { timestamps: true });

userSchema.index(
  { phone: 1 },
  {
    unique: true,
    partialFilterExpression: { phone: { $type: 'string', $gt: '' } }
  }
);
userSchema.index({ 'pushTokens.token': 1 });

module.exports = mongoose.models.User || mongoose.model('User', userSchema);
