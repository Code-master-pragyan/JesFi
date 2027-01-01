const router = require('express').Router();
const mongoose = require('mongoose');
const Town = require('../models/Town');
const { calculateDistanceKm, isValidCoordinate } = require('../utils/geo');
const { getRoadDistanceAndDuration } = require('../services/googleRoutesService');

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
 * GET /api/towns/nearest?lat=...&lng=...
 * Resolves the nearest active town to coordinates, estimating real road distance and delivery time.
 */
router.get('/nearest', async (req, res) => {
  try {
    const lat = parseFloat(req.query.lat);
    const lng = parseFloat(req.query.lng);

    if (!isValidCoordinate(lat, lng)) {
      return res.status(400).json({
        success: false,
        message: 'Valid latitude (-90 to 90) and longitude (-180 to 180) are required.'
      });
    }

    const activeTowns = await Town.find({ isActive: true })
      .select('name district serviceRadiusKm location')
      .lean();

    if (!activeTowns || activeTowns.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'No active towns found.'
      });
    }

    let nearestTown = null;
    let minDistanceKm = Infinity;

    for (const town of activeTowns) {
      if (town.location && Array.isArray(town.location.coordinates) && town.location.coordinates.length === 2) {
        const [tLng, tLat] = town.location.coordinates;
        if (isValidCoordinate(tLat, tLng)) {
          const dist = calculateDistanceKm(lat, lng, tLat, tLng);
          if (dist < minDistanceKm) {
            minDistanceKm = dist;
            nearestTown = town;
          }
        }
      }
    }

    if (!nearestTown) {
      return res.status(404).json({
        success: false,
        message: 'No active town with valid GPS coordinates found.'
      });
    }

    let distanceKm = Math.round(minDistanceKm * 10) / 10;
    let transitMinutes = Math.max(5, Math.round(distanceKm * 3.0));
    let provider = 'geometric_direct';

    // Query Google Routes Essentials (with 24h ~110m grid cache & Haversine fallback) for road distance and driving duration
    if (nearestTown.location) {
      try {
        const roadRoute = await getRoadDistanceAndDuration(nearestTown.location, { lat, lng });
        if (roadRoute && typeof roadRoute.distanceKm === 'number') {
          distanceKm = roadRoute.distanceKm;
          transitMinutes = roadRoute.durationMinutes;
          provider = roadRoute.source || 'google_routes';
        }
      } catch (routingErr) {
        console.warn('[Towns] Road routing fallback to geometric calculation:', routingErr.message);
      }
    }

    const maxRadius = nearestTown.serviceRadiusKm || 20;
    const isWithinServiceRadius = distanceKm <= maxRadius;

    let deliveryTimeEstimate = '';
    if (!isWithinServiceRadius) {
      deliveryTimeEstimate = 'Out of Zone';
    } else {
      // Hyperlocal two-wheeler / bike delivery model:
      // 1. Order packing & merchant prep: 10 mins
      // 2. Authoritative road transit minutes from Google Routes Essentials (or Haversine fallback)
      // 3. Minimum delivery window: 10 mins
      const totalMinutes = Math.max(10, 10 + transitMinutes);
      deliveryTimeEstimate = `${totalMinutes} mins`;
    }

    res.json({
      success: true,
      data: {
        town: sanitizeTown(nearestTown),
        distanceKm,
        deliveryTimeEstimate,
        deliveryDistanceLabel: `${nearestTown.name} · ${distanceKm} km`,
        isWithinServiceRadius,
        provider
      }
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Failed to resolve nearest town: ' + err.message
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

