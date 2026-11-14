const router = require('express').Router();
const mongoose = require('mongoose');
const Shop = require('../models/Shop');
const Town = require('../models/Town');
const { isValidCoordinate, calculateDistanceKm } = require('../utils/geo');

/**
 * Format a sanitized Shop payload for customer discovery.
 * Never exposes sensitive merchant fields (commissionRate, manager, credentials).
 */
function sanitizeShop(shop, distanceKm = null) {
  const result = {
    id: shop._id || shop.id,
    name: shop.name,
    category: shop.category,
    address: shop.address,
    phone: shop.phone,
    operatingHours: shop.operatingHours || { opensAt: '08:00', closesAt: '21:00' },
    location: shop.location,
    town: shop.town && shop.town.name
      ? {
          id: shop.town._id || shop.town.id,
          name: shop.town.name,
          district: shop.town.district
        }
      : {
          id: shop.town
        }
  };

  if (distanceKm !== null && Number.isFinite(distanceKm)) {
    result.distanceKm = distanceKm;
  }

  return result;
}

/**
 * GET /api/shops?townId=:townId
 * Discovers active shops within a designated town with optional category, search, and distance calculations.
 */
router.get('/', async (req, res) => {
  try {
    const { townId, category, search, lat, lng } = req.query;

    if (!townId) {
      return res.status(400).json({
        success: false,
        message: 'townId query parameter is required to browse shops.'
      });
    }

    if (!mongoose.Types.ObjectId.isValid(townId)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid town ID format.'
      });
    }

    // Enforce town existence and active status
    const town = await Town.findOne({ _id: townId, isActive: true }).lean();
    if (!town) {
      return res.status(404).json({
        success: false,
        message: 'Town not found or is currently inactive.'
      });
    }

    // Build matching criteria
    const matchFilter = {
      town: new mongoose.Types.ObjectId(townId),
      isActive: true
    };

    if (category && category !== 'All') {
      matchFilter.category = String(category).trim();
    }

    if (search && String(search).trim()) {
      const safe = String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      matchFilter.name = { $regex: safe, $options: 'i' };
    }

    // Check coordinate inputs
    const hasLat = lat !== undefined && lat !== null && lat !== '';
    const hasLng = lng !== undefined && lng !== null && lng !== '';

    if ((hasLat && !hasLng) || (!hasLat && hasLng)) {
      return res.status(400).json({
        success: false,
        message: 'Both lat and lng coordinates must be provided for distance calculations.'
      });
    }

    let hasCoords = false;
    let customerLat = null;
    let customerLng = null;

    if (hasLat && hasLng) {
      if (!isValidCoordinate(lat, lng)) {
        return res.status(400).json({
          success: false,
          message: 'Invalid coordinate values. Latitude must be between -90 and 90; longitude between -180 and 180.'
        });
      }
      hasCoords = true;
      customerLat = Number(lat);
      customerLng = Number(lng);
    }

    // Geospatial query execution
    let shops = [];
    if (hasCoords) {
      try {
        // Use native MongoDB 2dsphere $geoNear aggregation
        shops = await Shop.aggregate([
          {
            $geoNear: {
              near: {
                type: 'Point',
                coordinates: [customerLng, customerLat]
              },
              distanceField: 'distanceMeters',
              spherical: true,
              query: matchFilter
            }
          },
          {
            $lookup: {
              from: 'towns',
              localField: 'town',
              foreignField: '_id',
              as: 'town'
            }
          },
          { $unwind: '$town' },
          {
            $project: {
              name: 1,
              category: 1,
              address: 1,
              phone: 1,
              operatingHours: 1,
              location: 1,
              town: { _id: '$town._id', name: '$town.name', district: '$town.district' },
              distanceKm: { $round: [{ $divide: ['$distanceMeters', 1000] }, 2] }
            }
          }
        ]);
      } catch (geoErr) {
        // Fallback to in-memory Haversine distance calculation if 2dsphere index is rebuilding
        const standardShops = await Shop.find(matchFilter)
          .populate('town', 'name district')
          .select('name category address phone operatingHours location town')
          .lean();

        shops = standardShops.map(s => {
          const sLng = s.location && s.location.coordinates ? s.location.coordinates[0] : 0;
          const sLat = s.location && s.location.coordinates ? s.location.coordinates[1] : 0;
          const dist = calculateDistanceKm(customerLat, customerLng, sLat, sLng);
          return { ...s, distanceKm: dist };
        }).sort((a, b) => a.distanceKm - b.distanceKm);
      }
    } else {
      shops = await Shop.find(matchFilter)
        .populate('town', 'name district')
        .select('name category address phone operatingHours location town')
        .sort({ name: 1 })
        .lean();
    }

    res.json({
      success: true,
      data: shops.map(s => sanitizeShop(s, s.distanceKm !== undefined ? s.distanceKm : null))
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve shops for the requested town.'
    });
  }
});

/**
 * GET /api/shops/:shopId
 * Retrieves detailed shop information for customers.
 */
router.get('/:shopId', async (req, res) => {
  try {
    const { shopId } = req.params;
    const { lat, lng } = req.query;

    if (!mongoose.Types.ObjectId.isValid(shopId)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid shop ID format.'
      });
    }

    const shop = await Shop.findOne({ _id: shopId, isActive: true })
      .populate('town', 'name district isActive location')
      .select('name category address phone operatingHours location town isActive')
      .lean();

    // Verify shop and its town are both active
    if (!shop || !shop.town || !shop.town.isActive) {
      return res.status(404).json({
        success: false,
        message: 'Shop not found or is currently inactive.'
      });
    }

    let distanceKm = null;
    if (lat !== undefined && lng !== undefined && isValidCoordinate(lat, lng)) {
      const sLng = shop.location && shop.location.coordinates ? shop.location.coordinates[0] : 0;
      const sLat = shop.location && shop.location.coordinates ? shop.location.coordinates[1] : 0;
      distanceKm = calculateDistanceKm(Number(lat), Number(lng), sLat, sLng);
    }

    res.json({
      success: true,
      data: sanitizeShop(shop, distanceKm)
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve shop details.'
    });
  }
});

module.exports = router;

