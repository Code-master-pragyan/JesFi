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
    default: 'Kozhikode', 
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
    default: 10, 
    min: [1, 'Service radius must be at least 1 km'] 
  },
  isActive: { 
    type: Boolean, 
    default: true, 
    index: true 
  }
}, { timestamps: true });

townSchema.index({ location: '2dsphere' });

module.exports = mongoose.models.Town || mongoose.model('Town', townSchema);

