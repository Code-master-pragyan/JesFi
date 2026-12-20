const mongoose = require('mongoose');

const shopSchema = new mongoose.Schema({
  name: { 
    type: String, 
    required: [true, 'Shop name is required'], 
    trim: true 
  },
  town: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'Town', 
    required: [true, 'Town reference is required'], 
    index: true 
  },
  category: { 
    type: String, 
    required: [true, 'Shop category is required'], 
    enum: {
      values: [
        'Food',
        'Grocery',
        'Vegetables',
        'Fish And Meat',
        'Fruits',
        'Pharmacy',
        'Beauty & Fashion',
        'Electronics',
        'Furniture',
        'Gift & Cake',
        'Others',
        'Fruits & Vegetables',
        'Bakery',
        'Meat & Poultry',
        'Dairy',
        'Daily Essentials',
        'General',
        'Fish & Meat',
        'Medicine'
      ],
      message: '{VALUE} is not an authorized shop category'
    },
    default: 'Grocery',
    index: true 
  },
  address: { 
    type: String, 
    required: [true, 'Shop physical address is required'], 
    trim: true 
  },
  location: {
    type: { 
      type: String, 
      enum: ['Point'], 
      default: 'Point' 
    },
    coordinates: { 
      type: [Number], 
      required: [true, 'Shop coordinates [longitude, latitude] are required'],
      validate: {
        validator: function(coords) {
          return Array.isArray(coords) && coords.length === 2 &&
            Number.isFinite(coords[0]) && Number.isFinite(coords[1]) &&
            coords[0] >= -180 && coords[0] <= 180 &&
            coords[1] >= -90 && coords[1] <= 90;
        },
        message: 'Coordinates must be valid [longitude, latitude] numbers'
      }
    }
  },
  phone: { 
    type: String, 
    required: [true, 'Shop contact phone is required'], 
    trim: true 
  },
  shopkeeperName: {
    type: String,
    default: '',
    trim: true
  },
  shopkeeperEmail: {
    type: String,
    default: '',
    lowercase: true,
    trim: true
  },
  shopkeeperPhone: {
    type: String,
    default: '',
    trim: true,
    index: true
  },
  shopkeeperUser: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null,
    index: true
  },
  manager: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'User', 
    required: false,
    default: null,
    index: true 
  },
  commissionRate: { 
    type: Number, 
    required: true, 
    default: 10, 
    min: [0, 'Commission rate cannot be negative'], 
    max: [100, 'Commission rate cannot exceed 100%'] 
  },
  isActive: { 
    type: Boolean, 
    default: true, 
    index: true 
  },
  isAcceptingOrders: {
    type: Boolean,
    default: true,
    index: true
  },
  operatingHours: {
    opensAt: { type: String, default: '08:00', trim: true },
    closesAt: { type: String, default: '21:00', trim: true }
  },
  description: {
    type: String,
    default: '',
    trim: true
  },
  notes: {
    type: String,
    default: '',
    trim: true
  },
  logo: {
    type: String,
    default: '',
    trim: true
  },
  image: {
    type: String,
    default: '',
    trim: true
  }
}, { timestamps: true });

shopSchema.index({ location: '2dsphere' });
shopSchema.index({ town: 1, category: 1, isActive: 1 });

module.exports = mongoose.models.Shop || mongoose.model('Shop', shopSchema);

