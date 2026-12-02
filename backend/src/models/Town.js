const mongoose = require('mongoose');

const townSchema = new mongoose.Schema({
  name: { 
    type: String, 
    required: [true, 'Town name is required'], 
    trim: true, 
    unique: true 
  },
  district: { 
    type: String, 
    required: [true, 'District is required'], 
    default: 'Darrang', 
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
      required: [true, 'Town coordinates [longitude, latitude] are required'],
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
  serviceRadiusKm: { 
    type: Number, 
    required: true, 
    default: 20, 
    min: [1, 'Service radius must be at least 1 km'],
    max: [20, 'Maximum service radius is 20 km']
  },
  manager: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'User', 
    default: null,
    unique: true,
    sparse: true 
  },
  isActive: { 
    type: Boolean, 
    default: true, 
    index: true 
  }
}, { timestamps: true });

townSchema.index({ location: '2dsphere' });

module.exports = mongoose.models.Town || mongoose.model('Town', townSchema);

