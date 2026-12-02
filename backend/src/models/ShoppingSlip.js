const mongoose = require('mongoose');

const quotationItemSchema = new mongoose.Schema({
  product: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'Product', 
    default: null 
  },
  name: { 
    type: String, 
    required: [true, 'Item name is required'], 
    trim: true 
  },
  retailPrice: { 
    type: Number, 
    min: [0, 'Retail price cannot be negative'] 
  },
  wholesalePrice: { 
    type: Number, 
    min: [0, 'Wholesale price cannot be negative'] 
  },
  wholesaleTotal: { 
    type: Number, 
    default: 0, 
    min: [0, 'Wholesale line total cannot be negative'] 
  },
  retailTotal: { 
    type: Number, 
    default: 0, 
    min: [0, 'Retail line total cannot be negative'] 
  },
  lineMargin: { 
    type: Number, 
    default: 0 
  },
  price: { 
    type: Number, 
    required: [true, 'Quoted price is required'], 
    min: [0, 'Price cannot be negative'] 
  },
  quantity: { 
    type: Number, 
    required: true, 
    default: 1, 
    min: [1, 'Quantity must be at least 1'] 
  },
  unit: { 
    type: String, 
    default: '1 unit', 
    trim: true 
  }
}, { _id: false });

const shoppingSlipSchema = new mongoose.Schema({
  customer: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'User', 
    required: [true, 'Customer reference is required'], 
    index: true 
  },
  customerName: { 
    type: String, 
    required: [true, 'Customer name is required'], 
    trim: true 
  },
  phone: { 
    type: String, 
    required: [true, 'Customer phone is required'], 
    trim: true 
  },
  
  // Multi-Store Shop & Town Association
  shop: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'Shop', 
    default: null,
    index: true 
  },
  town: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'Town', 
    default: null,
    index: true 
  },

  imageUrl: { 
    type: String, 
    required: [true, 'Shopping slip image URL is required'], 
    trim: true 
  },
  notes: { 
    type: String, 
    default: '', 
    trim: true 
  },
  deliveryAddress: {
    label: { type: String, default: 'Home', trim: true },
    address: { type: String, required: [true, 'Delivery address is required'], trim: true },
    lat: { type: Number, required: [true, 'Latitude is required'], min: -90, max: 90 },
    lng: { type: Number, required: [true, 'Longitude is required'], min: -180, max: 180 }
  },
  status: {
    type: String,
    enum: {
      values: ['submitted', 'reviewing', 'quoted', 'accepted', 'rejected', 'converted'],
      message: '{VALUE} is not a valid shopping slip status'
    },
    default: 'submitted',
    index: true
  },
  quotedItems: { 
    type: [quotationItemSchema], 
    default: [] 
  },
  subtotal: { 
    type: Number, 
    default: 0, 
    min: [0, 'Subtotal cannot be negative'] 
  },
  deliveryDistanceKm: {
    type: Number,
    default: 0,
    min: [0, 'Delivery distance cannot be negative']
  },
  deliveryRatePerKm: {
    type: Number,
    default: 8,
    min: [0, 'Delivery rate cannot be negative']
  },
  deliveryFee: { 
    type: Number, 
    default: 0, 
    min: [0, 'Delivery fee cannot be negative'] 
  },
  totalQuotedAmount: { 
    type: Number, 
    default: 0, 
    min: [0, 'Total quoted amount cannot be negative'] 
  },
  operatorNotes: { 
    type: String, 
    default: '', 
    trim: true 
  },
  orderId: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'Order', 
    default: null 
  }
}, { timestamps: true });

shoppingSlipSchema.index({ customer: 1, status: 1 });
shoppingSlipSchema.index({ shop: 1, status: 1 });
shoppingSlipSchema.index({ town: 1, status: 1 });

module.exports = mongoose.models.ShoppingSlip || mongoose.model('ShoppingSlip', shoppingSlipSchema);
