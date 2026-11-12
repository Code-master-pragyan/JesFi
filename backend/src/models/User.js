const mongoose = require('mongoose');
const addressSchema = new mongoose.Schema({
  label: { type: String, required: true, trim: true, maxlength: 40 },
  address: { type: String, required: true, trim: true, maxlength: 500 },
  lat: { type: Number, required: true, min: -90, max: 90 },
  lng: { type: Number, required: true, min: -180, max: 180 },
  isDefault: { type: Boolean, default: false }
}, { timestamps: true });

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  phone: { type: String, default: '' },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, enum: ['customer', 'admin', 'rider'], default: 'customer' },
  isActive: { type: Boolean, default: true },
  addresses: { type: [addressSchema], default: [] }
}, { timestamps: true });
module.exports = mongoose.model('User', userSchema);
