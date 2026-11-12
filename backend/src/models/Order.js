const mongoose = require('mongoose');
const itemSchema = new mongoose.Schema({
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product' },
  name: String, price: Number, quantity: Number, image: String
}, { _id: false });
const schema = new mongoose.Schema({
  customer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  customerName: { type: String, required: true },
  phone: { type: String, required: true },
  address: { type: String, required: true },
  deliveryLocation: { lat: { type: Number, required: true, min: -90, max: 90 }, lng: { type: Number, required: true, min: -180, max: 180 } },
  instructions: String,
  items: [itemSchema],
  subtotal: Number, deliveryFee: Number, totalAmount: Number,
  paymentMethod: { type: String, default: 'Cash on Delivery' },
  status: { type: String, enum: ['placed','confirmed','assigned','accepted','out_for_delivery','delivered','cancelled'], default: 'placed' },
  rider: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  riderLocation: { lat: Number, lng: Number, updatedAt: Date },
  statusHistory: [{ status: String, at: { type: Date, default: Date.now } }]
}, { timestamps: true });
module.exports = mongoose.model('Order', schema);
