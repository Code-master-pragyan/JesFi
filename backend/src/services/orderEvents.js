const { getIO } = require('../socket');

/**
 * Safely executes a callback with the active Socket.IO server instance.
 * Does not throw if socket server is not yet initialized (e.g. during standalone unit tests).
 */
function withIO(fn) {
  try {
    const io = getIO();
    if (io) fn(io);
  } catch (err) {
    // Socket.IO not initialized or running in non-socket context
  }
}

/**
 * Sanitizes an order for broadcast to prevent leaking internal financial margins,
 * cost prices, or sensitive account hashes.
 */
function sanitizeOrderEventPayload(order) {
  const o = order.toObject ? order.toObject() : order;
  return {
    orderId: (o._id || o.id).toString(),
    status: o.status,
    customerName: o.customerName,
    subtotal: o.subtotal,
    deliveryFee: o.deliveryFee,
    totalAmount: o.totalAmount,
    shopId: o.shop?._id ? o.shop._id.toString() : o.shop?.toString(),
    townId: o.town?._id ? o.town._id.toString() : o.town?.toString(),
    estimatedDeliveryMinutes: o.estimatedDeliveryMinutes || null,
    estimatedDeliveryAt: o.estimatedDeliveryAt || null,
    rider: o.rider && typeof o.rider === 'object'
      ? {
          id: (o.rider._id || o.rider.id).toString(),
          name: o.rider.name,
          phone: o.rider.phone || ''
        }
      : (o.rider ? { id: o.rider.toString() } : null),
    payment: {
      method: o.payment?.method || 'COD',
      status: o.payment?.status || 'pending'
    },
    updatedAt: o.updatedAt || new Date(),
    createdAt: o.createdAt || new Date()
  };
}

/**
 * Emitted when a customer creates a new order in pending status.
 * Targets: shop:{shopId} and town:{townId}
 */
function emitOrderCreated(order) {
  withIO(io => {
    const payload = sanitizeOrderEventPayload(order);
    const shopRoom = `shop:${payload.shopId}`;
    const townRoom = `town:${payload.townId}`;

    io.to(shopRoom).emit('order:created', payload);
    io.to(shopRoom).emit('shop:new_order', payload);
    io.to(townRoom).emit('order:created', payload);
  });
}

/**
 * Emitted when a store manager confirms an order and reserves inventory.
 * Targets: order:{orderId}, user:{customerId}, and town:{townId}
 */
function emitOrderConfirmed(order) {
  withIO(io => {
    const payload = sanitizeOrderEventPayload(order);
    const orderRoom = `order:${payload.orderId}`;
    const userRoom = `user:${order.customer?._id || order.customer}`;
    const townRoom = `town:${payload.townId}`;

    io.to(orderRoom).emit('order:confirmed', payload);
    io.to(userRoom).emit('order:confirmed', payload);
    io.to(townRoom).emit('order:confirmed', payload);
  });
}

/**
 * Emitted when a store manager transitions order from confirmed to preparing.
 * Targets: order:{orderId} and town:{townId}
 */
function emitOrderPreparing(order) {
  withIO(io => {
    const payload = sanitizeOrderEventPayload(order);
    const orderRoom = `order:${payload.orderId}`;
    const townRoom = `town:${payload.townId}`;

    io.to(orderRoom).emit('order:preparing', payload);
    io.to(townRoom).emit('order:preparing', payload);
  });
}

/**
 * Emitted when a store manager commits estimated delivery time and marks order ready for pickup.
 * Targets: order:{orderId} and town:{townId}
 */
function emitOrderReady(order) {
  withIO(io => {
    const payload = sanitizeOrderEventPayload(order);
    const orderRoom = `order:${payload.orderId}`;
    const townRoom = `town:${payload.townId}`;

    io.to(orderRoom).emit('order:ready_for_pickup', payload);
    io.to(townRoom).emit('order:ready_for_pickup', payload);
  });
}

/**
 * Emitted when a store manager assigns a delivery partner (rider) to the order.
 * Targets: order:{orderId}, user:{riderId}, and town:{townId}
 */
function emitOrderRiderAssigned(order, rider) {
  withIO(io => {
    const payload = sanitizeOrderEventPayload(order);
    if (rider) {
      payload.rider = {
        id: (rider._id || rider.id).toString(),
        name: rider.name,
        phone: rider.phone || ''
      };
    }
    const orderRoom = `order:${payload.orderId}`;
    const riderRoom = `user:${rider._id || rider.id || order.rider}`;
    const townRoom = `town:${payload.townId}`;

    io.to(orderRoom).emit('order:rider_assigned', payload);
    io.to(riderRoom).emit('order:rider_assigned', payload);
    io.to(riderRoom).emit('orders:assigned', payload);
    io.to(townRoom).emit('order:rider_assigned', payload);
  });
}

/**
 * Emitted when a rider confirms pickup at the store (ready_for_pickup -> out_for_delivery).
 * Targets: order:{orderId}, shop:{shopId}, and town:{townId}
 */
function emitOrderPickedUp(order) {
  withIO(io => {
    const payload = sanitizeOrderEventPayload(order);
    const orderRoom = `order:${payload.orderId}`;
    const shopRoom = `shop:${payload.shopId}`;
    const townRoom = `town:${payload.townId}`;

    io.to(orderRoom).emit('order:out_for_delivery', payload);
    io.to(shopRoom).emit('order:out_for_delivery', payload);
    io.to(townRoom).emit('order:out_for_delivery', payload);
  });
}

/**
 * Emitted when a rider completes delivery.
 * Targets: order:{orderId}, shop:{shopId}, and town:{townId}
 */
function emitOrderDelivered(order) {
  withIO(io => {
    const payload = sanitizeOrderEventPayload(order);
    const orderRoom = `order:${payload.orderId}`;
    const shopRoom = `shop:${payload.shopId}`;
    const townRoom = `town:${payload.townId}`;

    io.to(orderRoom).emit('order:delivered', payload);
    io.to(shopRoom).emit('order:delivered', payload);
    io.to(townRoom).emit('order:delivered', payload);
  });
}

/**
 * Emitted when an order is cancelled.
 * Targets: order:{orderId}, shop:{shopId}, and town:{townId}
 */
function emitOrderCancelled(order) {
  withIO(io => {
    const payload = sanitizeOrderEventPayload(order);
    payload.cancellationReason = order.cancellationReason || 'Cancelled';
    const orderRoom = `order:${payload.orderId}`;
    const shopRoom = `shop:${payload.shopId}`;
    const townRoom = `town:${payload.townId}`;

    io.to(orderRoom).emit('order:cancelled', payload);
    io.to(shopRoom).emit('order:cancelled', payload);
    io.to(townRoom).emit('order:cancelled', payload);
  });
}

/**
 * Emitted when live rider coordinates are updated.
 * Targets: order:{orderId}
 */
function emitRiderLocationUpdated(orderId, location) {
  withIO(io => {
    io.to(`order:${orderId}`).emit('rider:location_updated', {
      orderId: orderId.toString(),
      location: {
        lat: location.lat,
        lng: location.lng
      },
      updatedAt: location.updatedAt || new Date()
    });
  });
}

module.exports = {
  sanitizeOrderEventPayload,
  emitOrderCreated,
  emitOrderConfirmed,
  emitOrderPreparing,
  emitOrderReady,
  emitOrderRiderAssigned,
  emitOrderPickedUp,
  emitOrderDelivered,
  emitOrderCancelled,
  emitRiderLocationUpdated
};

