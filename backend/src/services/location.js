const mongoose = require('mongoose');
const Order = require('../models/Order');
const { isValidCoordinate } = require('../utils/geo');
const { emitRiderLocationUpdated } = require('./orderEvents');

/**
 * ==============================================================================
 * JesFi Version 2.0 — Stage 6.2.7A: Authoritative Rider Location Update Service
 * ==============================================================================
 * Shared between REST API (PATCH /api/orders/:orderId/location) and Socket.IO (rider:location_update).
 *
 * Rules:
 *  - Only the authenticated assigned rider can update their order's location.
 *  - Location updates are permitted strictly while out_for_delivery.
 *  - Validates latitude, longitude, timestamp, and order assignment.
 *  - Discards out-of-order or duplicate updates (newTimestamp <= existingTimestamp).
 *  - Broadcasts exclusively to authorized order rooms (order:{orderId}) and assigned customer.
 *  - Does NOT leak coordinates across unrelated orders or customers.
 * ==============================================================================
 *
 * @param {string} orderId MongoDB ObjectId of target order
 * @param {string|mongoose.Types.ObjectId} riderUserId Authenticated delivery partner user ID
 * @param {object} updateData { lat, lng, timestamp, heading, speed }
 * @returns {Promise<{success: boolean, location: object, orderId: string, discarded?: boolean}>}
 */
async function updateRiderLocation(orderId, riderUserId, { lat, lng, timestamp, heading, speed } = {}) {
  if (!orderId || !mongoose.Types.ObjectId.isValid(orderId)) {
    const err = new Error('Invalid order ID format.');
    err.status = 400;
    throw err;
  }

  const numLat = Number(lat);
  const numLng = Number(lng);

  if (!isValidCoordinate(numLat, numLng)) {
    const err = new Error('Invalid GPS coordinates. Latitude must be between -90 and 90; longitude between -180 and 180.');
    err.status = 400;
    throw err;
  }

  // Reject impossible null-island coordinates
  if (numLat === 0 && numLng === 0) {
    const err = new Error('Invalid GPS coordinates: Null island (0, 0) is rejected.');
    err.status = 400;
    throw err;
  }

  const order = await Order.findById(orderId)
    .select('rider status riderLocation customer')
    .lean();
  if (!order) {
    const err = new Error('Order not found.');
    err.status = 404;
    throw err;
  }

  // 1. Verify that the order is assigned to this specific rider
  if (!order.rider || String(order.rider) !== String(riderUserId)) {
    const err = new Error('Access denied. You are not the assigned delivery partner for this order.');
    err.status = 403;
    throw err;
  }

  // 2. Location updates are permitted strictly while out_for_delivery
  if (order.status !== 'out_for_delivery') {
    const err = new Error(`Cannot update rider coordinates while order status is '${order.status}'. Updates are permitted only when out_for_delivery.`);
    err.status = 400;
    throw err;
  }

  // 3. Timestamp Sequence Protection against out-of-order or duplicate events
  let updateTime = new Date();
  if (timestamp) {
    const parsedTime = new Date(timestamp);
    if (isNaN(parsedTime.getTime())) {
      const err = new Error('Invalid timestamp format.');
      err.status = 400;
      throw err;
    }
    updateTime = parsedTime;

    // If order already has a newer location update recorded, discard this out-of-order update
    if (order.riderLocation?.updatedAt && updateTime.getTime() <= new Date(order.riderLocation.updatedAt).getTime()) {
      return {
        success: false,
        discarded: true,
        message: 'Out-of-order location update discarded.',
        orderId: order._id.toString(),
        location: order.riderLocation
      };
    }
  }

  const numHeading = Number.isFinite(Number(heading)) ? Number(heading) : null;
  const numSpeed = Number.isFinite(Number(speed)) ? Number(speed) : null;

  const riderLocation = {
    lat: numLat,
    lng: numLng,
    heading: numHeading,
    speed: numSpeed,
    updatedAt: updateTime
  };

  await Order.updateOne({ _id: orderId }, { $set: { riderLocation } });

  // Broadcast real-time event to authorized participants in order:{orderId}
  emitRiderLocationUpdated(order._id, riderLocation, order.customer);

  return {
    success: true,
    orderId: order._id.toString(),
    location: riderLocation
  };
}

module.exports = {
  updateRiderLocation
};
