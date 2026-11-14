const mongoose = require('mongoose');
const Order = require('../models/Order');
const { isValidCoordinate } = require('../utils/geo');
const { emitRiderLocationUpdated } = require('./orderEvents');

/**
 * Authoritative Rider Location Update Service
 * Shared between REST API (PATCH /api/orders/:orderId/location) and Socket.IO (rider:location_update).
 *
 * @param {string} orderId MongoDB ObjectId of target order
 * @param {string|mongoose.Types.ObjectId} riderUserId Authenticated delivery partner user ID
 * @param {object} coords { lat, lng } coordinates
 * @returns {Promise<{success: boolean, location: object, orderId: string}>}
 */
async function updateRiderLocation(orderId, riderUserId, { lat, lng }) {
  if (!orderId || !mongoose.Types.ObjectId.isValid(orderId)) {
    const err = new Error('Invalid order ID format.');
    err.status = 400;
    throw err;
  }

  if (!isValidCoordinate(lat, lng)) {
    const err = new Error('Invalid GPS coordinates. Latitude must be between -90 and 90; longitude between -180 and 180.');
    err.status = 400;
    throw err;
  }

  const order = await Order.findById(orderId);
  if (!order) {
    const err = new Error('Order not found.');
    err.status = 404;
    throw err;
  }

  // 1. Verify that the order is assigned to this specific rider
  if (!order.rider || !order.rider.equals(riderUserId)) {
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

  const numLat = Number(lat);
  const numLng = Number(lng);
  const now = new Date();

  order.riderLocation = {
    lat: numLat,
    lng: numLng,
    updatedAt: now
  };

  await order.save();

  // Broadcast real-time event to authorized participants in order:{orderId}
  emitRiderLocationUpdated(order._id, order.riderLocation);

  return {
    success: true,
    orderId: order._id.toString(),
    location: order.riderLocation
  };
}

module.exports = {
  updateRiderLocation
};

