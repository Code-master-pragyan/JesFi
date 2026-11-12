const mongoose = require('mongoose');

const itemQuotationSchema = new mongoose.Schema({
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product' },
  name: { type: String, required: true },
  price: { type: Number, required: true },
  quantity: { type: Number, required: true, default: 1 },
  unit: { type: String, default: '1 unit' }
}, { _id: false });

const shoppingSlipSchema = new mongoose.Schema({
  customer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  customerName: { type: String, required: true },
  phone: { type: String, required: true },
  imageUrl: { type: String, required: true },
  notes: { type: String },
  deliveryAddress: {
    label: { type: String, default: 'Home' },
    address: { type: String, required: true },
    lat: { type: Number, required: true },
    lng: { type: Number, required: true }
  },
  status: {
    type: String,
    enum: ['submitted', 'reviewing', 'quoted', 'accepted', 'rejected', 'converted'],
    default: 'submitted',
    index: true
  },
  quotedItems: [itemQuotationSchema],
  subtotal: { type: Number, default: 0 },
  deliveryFee: { type: Number, default: 0 },
  totalQuotedAmount: { type: Number, default: 0 },
  operatorNotes: { type: String },
  orderId: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', default: null }
}, { timestamps: true });

module.exports = mongoose.model('ShoppingSlip', shoppingSlipSchema);

