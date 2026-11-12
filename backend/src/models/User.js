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
    trim: true 
  },
  passwordHash: { 
    type: String, 
    required: [true, 'Password hash is required'], 
    select: false 
  },
  role: { 
    type: String, 
    enum: {
      values: ['customer', 'rider', 'shop_manager', 'super_admin'],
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
  }
}, { timestamps: true });

module.exports = mongoose.models.User || mongoose.model('User', userSchema);
