const express = require('express');
const rateLimit = require('express-rate-limit');
const router = express.Router();
const { geocodeAddress, reverseGeocode } = require('../services/geocodingService');

const geocodeLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many location lookup requests. Please slow down.' }
});
router.use(geocodeLimiter);

/**
 * GET /api/geocoding/forward
 * Calculates geographical coordinates [lat, lng] from a free-form address or landmark.
 * Query params:
 *   - address (string, required)
 *   - district (string, optional, defaults to 'Kozhikode')
 */
router.get('/forward', async (req, res) => {
  try {
    const address = req.query.address || req.query.q;
    const district = req.query.district !== undefined ? req.query.district.trim() : '';

    if (!address || !address.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Address parameter is required for geocoding.'
      });
    }

    const result = await geocodeAddress(address, district);
    return res.json({
      success: true,
      data: result
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      message: err.message || 'Geocoding failed.'
    });
  }
});

/**
 * POST /api/geocoding/forward
 * Body: { address: string, district?: string }
 */
router.post('/forward', async (req, res) => {
  try {
    const { address, district } = req.body;

    if (!address || !address.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Address is required in request body.'
      });
    }

    const result = await geocodeAddress(address, (district || '').trim());
    return res.json({
      success: true,
      data: result
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      message: err.message || 'Geocoding failed.'
    });
  }
});

/**
 * GET /api/geocoding/reverse
 * Resolves address from latitude and longitude.
 * Query params:
 *   - lat (number, required)
 *   - lng (number, required)
 */
router.get('/reverse', async (req, res) => {
  try {
    const { lat, lng } = req.query;

    if (lat === undefined || lng === undefined) {
      return res.status(400).json({
        success: false,
        message: 'Latitude (lat) and longitude (lng) are required.'
      });
    }

    const result = await reverseGeocode(lat, lng);
    return res.json({
      success: true,
      data: result
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      message: err.message || 'Reverse geocoding failed.'
    });
  }
});

module.exports = router;
