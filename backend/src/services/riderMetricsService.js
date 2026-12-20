const mongoose = require('mongoose');
const Order = require('../models/Order');
const googleRoutesService = require('./googleRoutesService');
const { isValidCoordinate } = require('../utils/geo');
const { resolveBusinessDayRange } = require('../utils/dateRange');

function roundKm(value) {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.round(num * 100) / 100;
}

function extractPoint(candidate) {
  if (!candidate) return null;
  if (Array.isArray(candidate.coordinates) && candidate.coordinates.length === 2) {
    const lng = Number(candidate.coordinates[0]);
    const lat = Number(candidate.coordinates[1]);
    if (isValidCoordinate(lat, lng) && !(lat === 0 && lng === 0)) {
      return { lat, lng };
    }
  }
  const lat = Number(candidate.lat ?? candidate.latitude);
  const lng = Number(candidate.lng ?? candidate.longitude);
  if (isValidCoordinate(lat, lng) && !(lat === 0 && lng === 0)) {
    return { lat, lng };
  }
  return null;
}

/**
 * Computes authoritative pickup-to-delivery road distance in KM.
 * Uses physical route distance (routes.distanceMeters via Google Routes or Haversine road fallback)
 * so traffic delays or GPS jitter never inflate or distort rider KM.
 */
async function computePickupToDeliveryKm(order, shopLocation = null) {
  const existingKm = Number(order?.deliveryTravelDistanceKm || order?.deliveryDistanceKm || 0);
  if (Number.isFinite(existingKm) && existingKm > 0) {
    return {
      distanceKm: roundKm(existingKm),
      source: order?.deliveryDistanceSource || 'route_service'
    };
  }

  const origin =
    extractPoint(shopLocation) ||
    extractPoint(order?.pickupLocationSnapshot) ||
    extractPoint(order?.riderLocation);
  const dest = extractPoint(order?.deliveryLocation);

  if (!origin || !dest) {
    return { distanceKm: 0, source: 'unavailable' };
  }

  try {
    const route = await googleRoutesService.getRoadDistanceAndDuration(origin, dest);
    return {
      distanceKm: roundKm(route?.distanceKm || 0),
      source: route?.source || 'google_routes'
    };
  } catch (err) {
    console.warn('[RiderMetrics] Road distance computation failed:', err.message);
    return { distanceKm: 0, source: 'unavailable' };
  }
}

/**
 * Aggregates per-day completed delivery KM and trip breakdowns for a list of rider IDs
 * within the specified IST (+05:30) business day.
 * Only orders in status 'delivered' are counted.
 */
async function getRiderDailyTravelStats(riderIds, dateInput) {
  const { dateStr, startUtc, endUtc } = resolveBusinessDayRange(dateInput);

  const objectIds = (riderIds || [])
    .filter((id) => id && mongoose.Types.ObjectId.isValid(String(id)))
    .map((id) => new mongoose.Types.ObjectId(String(id)));

  if (objectIds.length === 0) {
    return { dateStr, startUtc, endUtc, byRiderId: {} };
  }

  const deliveredTrips = await Order.aggregate([
    {
      $match: {
        rider: { $in: objectIds },
        status: 'delivered'
      }
    },
    {
      $addFields: {
        deliveredHistoryEntry: {
          $arrayElemAt: [
            {
              $filter: {
                input: { $ifNull: ['$statusHistory', []] },
                as: 'h',
                cond: { $eq: ['$$h.status', 'delivered'] }
              }
            },
            -1
          ]
        },
        pickupHistoryEntry: {
          $arrayElemAt: [
            {
              $filter: {
                input: { $ifNull: ['$statusHistory', []] },
                as: 'h',
                cond: { $eq: ['$$h.status', 'out_for_delivery'] }
              }
            },
            -1
          ]
        }
      }
    },
    {
      $addFields: {
        effectiveDeliveredAt: {
          $ifNull: ['$deliveredAt', { $ifNull: ['$deliveredHistoryEntry.at', '$updatedAt'] }]
        },
        effectivePickedUpAt: {
          $ifNull: ['$pickedUpAt', '$pickupHistoryEntry.at']
        },
        effectiveDistanceKm: {
          $cond: [
            { $gt: [{ $ifNull: ['$deliveryTravelDistanceKm', 0] }, 0] },
            '$deliveryTravelDistanceKm',
            { $ifNull: ['$deliveryDistanceKm', 0] }
          ]
        }
      }
    },
    {
      $match: {
        effectiveDeliveredAt: { $gte: startUtc, $lte: endUtc }
      }
    },
    { $sort: { effectiveDeliveredAt: -1 } },
    {
      $lookup: {
        from: 'shops',
        localField: 'shop',
        foreignField: '_id',
        as: 'shopDoc'
      }
    },
    {
      $project: {
        rider: 1,
        orderNumber: 1,
        customerName: 1,
        address: 1,
        shopName: {
          $ifNull: [
            { $arrayElemAt: ['$shopDoc.name', 0] },
            { $ifNull: [{ $arrayElemAt: ['$items.shopName', 0] }, 'Store'] }
          ]
        },
        distanceKm: '$effectiveDistanceKm',
        pickedUpAt: '$effectivePickedUpAt',
        deliveredAt: '$effectiveDeliveredAt',
        distanceSource: { $ifNull: ['$deliveryDistanceSource', 'route_service'] }
      }
    }
  ]);

  const byRiderId = {};
  for (const trip of deliveredTrips) {
    const rKey = String(trip.rider);
    if (!byRiderId[rKey]) {
      byRiderId[rKey] = {
        dailyDistanceKm: 0,
        dailyDeliveredCount: 0,
        dailyTrips: []
      };
    }

    const tripKm = roundKm(trip.distanceKm);
    byRiderId[rKey].dailyDeliveredCount += 1;
    byRiderId[rKey].dailyDistanceKm = roundKm(byRiderId[rKey].dailyDistanceKm + tripKm);
    byRiderId[rKey].dailyTrips.push({
      orderId: String(trip._id),
      orderNumber: trip.orderNumber || `#${String(trip._id).slice(-6).toUpperCase()}`,
      shopName: trip.shopName || 'Store',
      customerName: trip.customerName || 'Customer',
      address: trip.address || '',
      distanceKm: tripKm,
      pickedUpAt: trip.pickedUpAt || null,
      deliveredAt: trip.deliveredAt || null,
      distanceSource: trip.distanceSource || 'route_service'
    });
  }

  return { dateStr, startUtc, endUtc, byRiderId };
}

module.exports = {
  roundKm,
  extractPoint,
  computePickupToDeliveryKm,
  getRiderDailyTravelStats
};
