const mongoose = require('mongoose');

/**
 * AppConfig Model
 * Stores global application settings, media assets, and configurable system parameters.
 * Provides key-value store with audit tracking for administrative changes.
 */
const appConfigSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      required: [true, 'Config key is required'],
      unique: true,
      trim: true,
      index: true
    },
    value: {
      type: mongoose.Schema.Types.Mixed,
      required: [true, 'Config value is required']
    },
    description: {
      type: String,
      trim: true,
      default: ''
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    }
  },
  {
    timestamps: true
  }
);

/**
 * Static helper to retrieve a setting by key with optional fallback.
 */
appConfigSchema.statics.getSetting = async function (key, defaultValue = null) {
  const doc = await this.findOne({ key });
  return doc ? doc.value : defaultValue;
};

/**
 * Static helper to upsert a setting by key.
 */
appConfigSchema.statics.setSetting = async function (key, value, userId = null, description = '') {
  return this.findOneAndUpdate(
    { key },
    {
      $set: {
        value,
        updatedBy: userId,
        ...(description ? { description } : {})
      }
    },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
};

module.exports = mongoose.models.AppConfig || mongoose.model('AppConfig', appConfigSchema);
