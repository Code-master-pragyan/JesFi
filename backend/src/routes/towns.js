const router = require('express').Router();
const mongoose = require('mongoose');
const Town = require('../models/Town');

/**
 * Format a sanitized Town payload for public consumption.
 */
function sanitizeTown(town) {
  return {
    id: town._id || town.id,
    name: town.name,
    district: town.district,
    serviceRadiusKm: town.serviceRadiusKm,
    location: town.location
  };
}

/**
 * GET /api/towns
 * Discovers all currently active towns.
 */
router.get('/', async (req, res) => {
  try {
    const towns = await Town.find({ isActive: true })
      .select('name district serviceRadiusKm location')
      .sort({ name: 1 })
      .lean();

    res.json({
      success: true,
      data: towns.map(sanitizeTown)
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve active towns.'
    });
  }
});

/**
 * GET /api/towns/:townId
 * Retrieves detailed metadata for a specific active town.
 */
router.get('/:townId', async (req, res) => {
  try {
    const { townId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(townId)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid town ID format.'
      });
    }

    const town = await Town.findOne({ _id: townId, isActive: true })
      .select('name district serviceRadiusKm location')
      .lean();

    if (!town) {
      return res.status(404).json({
        success: false,
        message: 'Town not found or is currently inactive.'
      });
    }

    res.json({
      success: true,
      data: sanitizeTown(town)
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve town details.'
    });
  }
});

module.exports = router;

