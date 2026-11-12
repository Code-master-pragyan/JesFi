const mongoose = require('mongoose');

const productSchema = new mongoose.Schema({
  shop: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'Shop', 
    required: [true, 'Shop reference is required'], 
    index: true 
  },
  town: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'Town', 
    required: [true, 'Town reference is required'], 
    index: true 
  },
  name: { 
    type: String, 
    required: [true, 'Product name is required'], 
    trim: true 
  },
  category: { 
    type: String, 
    required: [true, 'Category is required'], 
    trim: true, 
    index: true 
  },
  description: { 
    type: String, 
    default: '', 
    trim: true 
  },
  unit: { 
    type: String, 
    default: '1 unit', 
    trim: true 
  },
  price: { 
    type: Number, 
    required: [true, 'Retail selling price is required'], 
    min: [0, 'Price cannot be negative'] 
  },
  costPrice: { 
    type: Number, 
    default: 0, 
    min: [0, 'Cost price cannot be negative'] 
  },
  originalPrice: { 
    type: Number, 
    min: [0, 'Original price cannot be negative'] 
  },
  stock: { 
    type: Number, 
    default: 0, 
    min: [0, 'Stock count cannot be negative'] 
  },
  image: { 
    type: String, 
    default: '', 
    trim: true 
  },
  isAvailable: { 
    type: Boolean, 
    default: true, 
    index: true 
  }
}, { timestamps: true });

productSchema.index({ name: 'text', description: 'text' });
productSchema.index({ shop: 1, isAvailable: 1, stock: 1 });
productSchema.index({ town: 1, isAvailable: 1, stock: 1 });

module.exports = mongoose.models.Product || mongoose.model('Product', productSchema);
