const mongoose = require('mongoose');
const { getIO } = require('../socket');
const notificationService = require('./notificationService');
const webPushService = require('./webPushService');
const User = require('../models/User');
const Shop = require('../models/Shop');
const Town = require('../models/Town');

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
  const rawShops = Array.isArray(o.shops) && o.shops.length > 0 ? o.shops : (o.shop ? [o.shop] : []);
  const shopIds = rawShops.map(s => (s?._id ? s._id.toString() : s?.toString())).filter(Boolean);
  return {
    orderId: (o._id || o.id).toString(),
    status: o.status,
    customerName: o.customerName,
    subtotal: o.subtotal,
    deliveryFee: o.deliveryFee,
    couponCode: o.couponCode || '',
    couponDiscount: o.couponDiscount || 0,
    totalAmount: o.totalAmount,
    shopId: o.shop?._id ? o.shop._id.toString() : o.shop?.toString(),
    shopIds,
    townId: o.town?._id ? o.town._id.toString() : o.town?.toString(),
    items: Array.isArray(o.items) ? o.items.map(it => ({
      product: (it.product?._id || it.product || '').toString(),
      name: it.name,
      unit: it.unit || '',
      variantLabel: it.variantLabel || '',
      price: it.price,
      quantity: it.quantity,
      shop: (it.shop?._id || it.shop || '').toString(),
      shopName: it.shopName || ''
    })) : [],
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
 * Sends a Web Push notification to all active Shop/Town Managers responsible for an order's
 * town or fulfilling shop(s).
 */
async function notifyManagersWebPush(order, pushPayload) {
  try {
    const rawShops = Array.isArray(order.shops) && order.shops.length > 0
      ? order.shops
      : (order.shop ? [order.shop] : []);
    const targetShopIds = Array.from(
      new Set(rawShops.map((s) => (s?._id || s || '').toString()).filter((id) => mongoose.Types.ObjectId.isValid(id)))
    );
    const townObjectId = order.town?._id || order.town;
    const managerOrConditions = [];
    if (townObjectId && mongoose.Types.ObjectId.isValid(townObjectId)) {
      managerOrConditions.push({ town: townObjectId });
      const townDoc = await Town.findById(townObjectId).select('manager').lean();
      if (townDoc?.manager && mongoose.Types.ObjectId.isValid(townDoc.manager)) {
        managerOrConditions.push({ _id: townDoc.manager });
      }
    }
    if (targetShopIds.length > 0) {
      managerOrConditions.push({ shop: { $in: targetShopIds } });
    }
    if (managerOrConditions.length === 0) return;

    const managers = await User.find({
      role: 'shop_manager',
      isActive: true,
      'webPushSubscriptions.0': { $exists: true },
      $or: managerOrConditions
    }).select('_id').lean();

    if (managers.length > 0) {
      await webPushService.sendWebPushToUsers(
        managers.map((m) => m._id),
        pushPayload
      );
    }
  } catch (err) {
    console.warn('[orderEvents] Failed to send manager Web Push:', err.message);
  }
}

/**
 * Emitted when a customer creates a new order in pending status.
 * Targets: shop:{shopId} and town:{townId}
 */
function emitOrderCreated(order) {
  const customerId = order.customer?._id || order.customer;
  const orderId = (order._id || order.id).toString();

  // Create persistent customer notification (idempotent)
  if (customerId) {
    notificationService.createNotification({
      recipient: customerId,
      type: 'order',
      event: 'order_placed',
      title: 'Order Placed Successfully',
      message: `Your order #${orderId.slice(-6)} has been placed and is pending store confirmation.`,
      data: { orderId, type: 'order', meta: { screen: 'OrderDetails', orderId } },
      eventId: `order_${orderId}_placed`,
      pushOptions: {
        priority: 'high',
        data: { orderId, screen: 'OrderDetails' }
      }
    }).catch(err => console.warn('[orderEvents] Failed to create order_placed notification:', err.message));
  }

  withIO(io => {
    const payload = sanitizeOrderEventPayload(order);
    const townRoom = `town:${payload.townId}`;

    // Broadcast to each fulfilling shop room
    const targetShopIds = Array.isArray(payload.shopIds) && payload.shopIds.length > 0 ? payload.shopIds : (payload.shopId ? [payload.shopId] : []);
    targetShopIds.forEach(sId => {
      const sRoom = `shop:${sId}`;
      io.to(sRoom).emit('order:created', payload);
      io.to(sRoom).emit('shop:new_order', payload);
    });

    // Broadcast to the town manager room
    io.to(townRoom).emit('order:created', payload);
    io.to(townRoom).emit('shop:new_order', payload);

    // Broadcast to Super Admin live order board
    io.to('admin:global').emit('orders:changed', payload);
  });

  // Heavy push notification to each fulfilling shop's Shopkeeper with Accept/Decline action buttons
  const rawShops = Array.isArray(order.shops) && order.shops.length > 0
    ? order.shops
    : (order.shop ? [order.shop] : []);
  const targetShopIds = Array.from(
    new Set(rawShops.map((s) => (s?._id || s || '').toString()).filter((id) => mongoose.Types.ObjectId.isValid(id)))
  );

  if (targetShopIds.length > 0) {
    (async () => {
      try {
        const [shopsDocs, shopkeeperUsers] = await Promise.all([
          Shop.find({ _id: { $in: targetShopIds } }).select('name shopkeeperUser').lean(),
          User.find({ role: 'shopkeeper', shop: { $in: targetShopIds }, isActive: true }).select('_id shop').lean()
        ]);

        const recipientIds = new Set();
        shopsDocs.forEach((s) => {
          if (s.shopkeeperUser) recipientIds.add(s.shopkeeperUser.toString());
        });
        shopkeeperUsers.forEach((u) => {
          if (u._id) recipientIds.add(u._id.toString());
        });

        const itemCount = Array.isArray(order.items)
          ? order.items.reduce((acc, it) => acc + Math.max(1, Number(it.quantity) || 1), 0)
          : 0;
        const firstItemName = order.items?.[0]?.name || 'New Order';
        const priceLabel = Math.round(Number(order.totalAmount || order.subtotal || 0));

        for (const recipientId of recipientIds) {
          await notificationService.createNotification({
            recipient: recipientId,
            type: 'order',
            event: 'shopkeeper_new_order',
            title: `🔔 New Order #${orderId.slice(-6).toUpperCase()} (₹${priceLabel})`,
            message: `${itemCount} ${itemCount === 1 ? 'unit' : 'units'} · ${firstItemName}${order.items?.length > 1 ? ` +${order.items.length - 1} more` : ''}`,
            data: {
              orderId,
              type: 'order',
              meta: {
                screen: 'OrderDetails',
                orderId,
                categoryId: 'ORDER_ACTION'
              }
            },
            eventId: `shopkeeper_order_${orderId}_${recipientId}`,
            pushOptions: {
              sound: 'order_ring.wav',
              channelId: 'new-orders-bell',
              priority: 'high',
              categoryId: 'ORDER_ACTION',
              data: {
                orderId,
                screen: 'OrderDetails',
                type: 'shopkeeper_new_order',
                categoryId: 'ORDER_ACTION'
              }
            }
          });
        }
      } catch (err) {
        console.warn('[orderEvents] Failed to notify shopkeeper on order_created:', err.message);
      }
    })();
  }

  // Manager-wise Browser & Mobile PWA Web Push Notifications (for background / closed tabs)
  {
    const itemCount = Array.isArray(order.items)
      ? order.items.reduce((acc, it) => acc + Math.max(1, Number(it.quantity) || 1), 0)
      : 0;
    const firstItemName = order.items?.[0]?.name || 'New Order';
    const priceLabel = Math.round(Number(order.totalAmount || order.subtotal || 0));
    const shopNames = Array.from(
      new Set((order.items || []).map((it) => it.shopName).filter(Boolean))
    ).join(', ');

    notifyManagersWebPush(order, {
      title: `🔔 New Order #${orderId.slice(-6).toUpperCase()} • ₹${priceLabel}`,
      body: `${order.customerName || 'Customer'}${shopNames ? ` (${shopNames})` : ''} · ${itemCount} ${itemCount === 1 ? 'item' : 'items'} — ${firstItemName}`,
      orderId,
      url: `/shop/orders?highlight=${orderId}`,
      tag: `jesfi-order-${orderId}`
    });
  }
}

/**
 * Emitted when a store manager confirms an order and reserves inventory.
 * Targets: order:{orderId}, user:{customerId}, and town:{townId}
 */
function emitOrderConfirmed(order) {
  const customerId = order.customer?._id || order.customer;
  const orderId = (order._id || order.id).toString();

  // Create persistent customer notification (idempotent)
  if (customerId) {
    notificationService.createNotification({
      recipient: customerId,
      type: 'order',
      event: 'order_confirmed',
      title: 'Order Confirmed by Store',
      message: `Great news! Store has confirmed your order #${orderId.slice(-6)}.`,
      data: { orderId, type: 'order', meta: { screen: 'OrderDetails', orderId } },
      eventId: `order_${orderId}_confirmed`,
      pushOptions: {
        priority: 'high',
        data: { orderId, screen: 'OrderDetails' }
      }
    }).catch(err => console.warn('[orderEvents] Failed to create order_confirmed notification:', err.message));
  }

  withIO(io => {
    const payload = sanitizeOrderEventPayload(order);
    const orderRoom = `order:${payload.orderId}`;
    const userRoom = `user:${customerId}`;
    const townRoom = `town:${payload.townId}`;

    io.to(orderRoom).emit('order:confirmed', payload);
    io.to(userRoom).emit('order:confirmed', payload);
    io.to(townRoom).emit('order:confirmed', payload);
    io.to('admin:global').emit('orders:changed', payload);
  });
}

/**
 * Emitted when a store manager transitions order from confirmed to preparing.
 * Targets: order:{orderId} and town:{townId}
 */
function emitOrderPreparing(order) {
  const customerId = order.customer?._id || order.customer;
  const orderId = (order._id || order.id).toString();

  // Create persistent customer notification (idempotent)
  if (customerId) {
    notificationService.createNotification({
      recipient: customerId,
      type: 'order',
      event: 'order_preparing',
      title: 'Order Being Prepared',
      message: `The store is carefully packing your items for order #${orderId.slice(-6)}.`,
      data: { orderId, type: 'order' },
      eventId: `order_${orderId}_preparing`
    }).catch(err => console.warn('[orderEvents] Failed to create order_preparing notification:', err.message));
  }

  withIO(io => {
    const payload = sanitizeOrderEventPayload(order);
    const orderRoom = `order:${payload.orderId}`;
    const townRoom = `town:${payload.townId}`;

    io.to(orderRoom).emit('order:preparing', payload);
    io.to(townRoom).emit('order:preparing', payload);
    io.to('admin:global').emit('orders:changed', payload);
  });
}

/**
 * Emitted when a store manager commits estimated delivery time and marks order ready for pickup.
 * Targets: order:{orderId}, town:{townId}, and user:{riderId} if a delivery partner is assigned.
 */
function emitOrderReady(order) {
  const customerId = order.customer?._id || order.customer;
  const orderId = (order._id || order.id).toString();

  // Create persistent customer notification (idempotent)
  if (customerId) {
    notificationService.createNotification({
      recipient: customerId,
      type: 'order',
      event: 'order_ready',
      title: 'Order Ready for Pickup',
      message: `Order #${orderId.slice(-6)} is packed and waiting for delivery partner pickup.`,
      data: { orderId, type: 'order' },
      eventId: `order_${orderId}_ready`
    }).catch(err => console.warn('[orderEvents] Failed to create order_ready notification:', err.message));
  }

  // ISS-04: If rider is assigned, create persistent rider notification
  const riderId = order.rider?._id || order.rider;
  if (riderId && mongoose.Types.ObjectId.isValid(riderId)) {
    notificationService.createNotification({
      recipient: riderId,
      type: 'delivery',
      event: 'order_ready',
      title: 'Order Ready for Pickup',
      message: `Order #${orderId.slice(-6)} is packed and ready for pickup at the store.`,
      data: { orderId, type: 'delivery' },
      eventId: `order_${orderId}_rider_ready`
    }).catch(err => console.warn('[orderEvents] Failed to create rider ready notification:', err.message));
  }

  withIO(io => {
    const payload = sanitizeOrderEventPayload(order);
    const orderRoom = `order:${payload.orderId}`;
    const townRoom = `town:${payload.townId}`;

    io.to(orderRoom).emit('order:ready_for_pickup', payload);
    io.to(townRoom).emit('order:ready_for_pickup', payload);

    // ISS-04: If rider is assigned, emit directly to rider's personal room
    if (riderId && mongoose.Types.ObjectId.isValid(riderId)) {
      const riderRoom = `user:${riderId.toString()}`;
      io.to(riderRoom).emit('order:ready_for_pickup', payload);
    }
    io.to('admin:global').emit('orders:changed', payload);
  });
}

/**
 * Emitted when a store manager assigns a delivery partner (rider) to the order.
 * Targets: order:{orderId}, user:{riderId}, and town:{townId}
 */
function emitOrderRiderAssigned(order, rider) {
  const customerId = order.customer?._id || order.customer;
  const orderId = (order._id || order.id).toString();
  const riderName = rider?.name || 'A delivery partner';

  // Create persistent customer delivery notification (idempotent)
  if (customerId) {
    notificationService.createNotification({
      recipient: customerId,
      type: 'delivery',
      event: 'rider_assigned',
      title: 'Delivery Partner Assigned',
      message: `${riderName} has been assigned to deliver your order #${orderId.slice(-6)}.`,
      data: { orderId, type: 'delivery', meta: { screen: 'OrderTracking', orderId } },
      eventId: `order_${orderId}_rider_assigned`,
      pushOptions: {
        priority: 'high',
        data: { orderId, screen: 'OrderTracking' }
      }
    }).catch(err => console.warn('[orderEvents] Failed to create rider_assigned notification:', err.message));
  }

  // Send high-priority push + persistent notification to the assigned rider
  const assignedRiderId = rider?._id || rider?.id || order.rider?._id || order.rider;
  if (assignedRiderId && mongoose.Types.ObjectId.isValid(assignedRiderId)) {
    notificationService.createNotification({
      recipient: assignedRiderId,
      type: 'delivery',
      event: 'rider_order_assigned',
      title: 'New Delivery Assigned!',
      message: `Order #${orderId.slice(-6)} is assigned to you. Tap to view pickup details.`,
      data: { orderId, type: 'delivery', meta: { screen: 'DeliveryDetails', orderId } },
      eventId: `order_${orderId}_rider_${assignedRiderId.toString()}_assigned`,
      pushOptions: {
        sound: 'order_ring.wav',
        channelId: 'new-orders',
        priority: 'high',
        data: { orderId, screen: 'DeliveryDetails' }
      }
    }).catch(err => console.warn('[orderEvents] Failed to create rider assignment notification:', err.message));
  }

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
    io.to('admin:global').emit('orders:changed', payload);
  });
}

/**
 * Emitted when a rider confirms pickup at the store (ready_for_pickup -> out_for_delivery).
 * Targets: order:{orderId}, shop:{shopId}, user:{customerId}, and town:{townId}
 */
function emitOrderPickedUp(order) {
  const customerId = order.customer?._id || order.customer;
  const orderId = (order._id || order.id).toString();

  // Create persistent customer delivery notification (idempotent)
  if (customerId) {
    notificationService.createNotification({
      recipient: customerId,
      type: 'delivery',
      event: 'order_out_for_delivery',
      title: 'Out for Delivery!',
      message: `Your order #${orderId.slice(-6)} is on its way with our delivery partner!`,
      data: { orderId, type: 'delivery', meta: { screen: 'OrderTracking', orderId } },
      eventId: `order_${orderId}_out_for_delivery`,
      pushOptions: {
        priority: 'high',
        data: { orderId, screen: 'OrderTracking' }
      }
    }).catch(err => console.warn('[orderEvents] Failed to create out_for_delivery notification:', err.message));
  }

  withIO(io => {
    const payload = sanitizeOrderEventPayload(order);
    const orderRoom = `order:${payload.orderId}`;
    const shopRoom = `shop:${payload.shopId}`;
    const townRoom = `town:${payload.townId}`;

    io.to(orderRoom).emit('order:out_for_delivery', payload);
    io.to(shopRoom).emit('order:out_for_delivery', payload);
    io.to(townRoom).emit('order:out_for_delivery', payload);

    if (customerId) {
      io.to(`user:${customerId.toString()}`).emit('order:out_for_delivery', payload);
    }
    io.to('admin:global').emit('orders:changed', payload);
  });
}

/**
 * Emitted when a rider completes delivery.
 * Targets: order:{orderId}, shop:{shopId}, user:{customerId}, and town:{townId}
 */
function emitOrderDelivered(order) {
  const customerId = order.customer?._id || order.customer;
  const orderId = (order._id || order.id).toString();

  // Create persistent customer notification (idempotent)
  if (customerId) {
    notificationService.createNotification({
      recipient: customerId,
      type: 'order',
      event: 'order_delivered',
      title: 'Order Delivered',
      message: `Your order #${orderId.slice(-6)} has been delivered. Thank you for shopping with JesFi!`,
      data: { orderId, type: 'order', meta: { screen: 'OrderDetails', orderId } },
      eventId: `order_${orderId}_delivered`,
      pushOptions: {
        priority: 'high',
        data: { orderId, screen: 'OrderDetails' }
      }
    }).catch(err => console.warn('[orderEvents] Failed to create order_delivered notification:', err.message));
  }

  withIO(io => {
    const payload = sanitizeOrderEventPayload(order);
    const orderRoom = `order:${payload.orderId}`;
    const shopRoom = `shop:${payload.shopId}`;
    const townRoom = `town:${payload.townId}`;

    io.to(orderRoom).emit('order:delivered', payload);
    io.to(shopRoom).emit('order:delivered', payload);
    io.to(townRoom).emit('order:delivered', payload);

    if (customerId) {
      io.to(`user:${customerId.toString()}`).emit('order:delivered', payload);
    }
    io.to('admin:global').emit('orders:changed', payload);
  });
}

/**
 * Emitted when an order is cancelled.
 * Targets: order:{orderId}, shop:{shopId}, town:{townId}, user:{customerId}, and user:{riderId} (if assigned)
 */
function emitOrderCancelled(order, cancelledByRole = 'customer') {
  const customerId = order.customer?._id || order.customer;
  const riderId = order.rider?._id || order.rider;
  const orderId = (order._id || order.id).toString();
  const reason = order.cancellationReason ? `Reason: ${order.cancellationReason}` : '';
  const priceLabel = Math.round(Number(order.totalAmount || order.subtotal || 0));

  // Notify managers via Web Push when a customer cancels an order
  if (!cancelledByRole || cancelledByRole === 'customer') {
    notifyManagersWebPush(order, {
      title: `❌ Order #${orderId.slice(-6).toUpperCase()} Cancelled`,
      body: `${order.customerName || 'Customer'} cancelled order (₹${priceLabel})${reason ? ` · ${reason}` : ''}`,
      orderId,
      url: `/shop/orders?highlight=${orderId}`,
      tag: `jesfi-order-cancel-${orderId}`
    });
  }

  // Create persistent customer notification (idempotent)
  if (customerId) {
    notificationService.createNotification({
      recipient: customerId,
      type: 'order',
      event: 'order_cancelled',
      title: 'Order Cancelled',
      message: `Your order #${orderId.slice(-6)} has been cancelled. ${reason}`.trim(),
      data: { orderId, type: 'order' },
      eventId: `order_${orderId}_cancelled`
    }).catch(err => console.warn('[orderEvents] Failed to create order_cancelled notification:', err.message));
  }

  // Create persistent rider delivery notification if delivery partner was assigned
  if (riderId) {
    notificationService.createNotification({
      recipient: riderId,
      type: 'delivery',
      event: 'order_cancelled',
      title: 'Delivery Cancelled',
      message: `Order #${orderId.slice(-6)} was cancelled by the store/customer. ${reason}`.trim(),
      data: { orderId, type: 'delivery' },
      eventId: `order_${orderId}_rider_cancelled`
    }).catch(err => console.warn('[orderEvents] Failed to create rider order_cancelled notification:', err.message));
  }

  withIO(io => {
    const payload = sanitizeOrderEventPayload(order);
    payload.cancellationReason = order.cancellationReason || 'Cancelled';
    const orderRoom = `order:${payload.orderId}`;
    const shopRoom = `shop:${payload.shopId}`;
    const townRoom = `town:${payload.townId}`;

    io.to(orderRoom).emit('order:cancelled', payload);
    io.to(shopRoom).emit('order:cancelled', payload);
    io.to(townRoom).emit('order:cancelled', payload);

    if (customerId) {
      io.to(`user:${customerId.toString()}`).emit('order:cancelled', payload);
    }
    if (riderId) {
      io.to(`user:${riderId.toString()}`).emit('order:cancelled', payload);
    }
    io.to('admin:global').emit('orders:changed', payload);
  });
}

/**
 * Emitted when live rider coordinates are updated.
 * Targets: order:{orderId} and user:{customerId}
 */
function emitRiderLocationUpdated(orderId, location, customerId) {
  withIO(io => {
    const payload = {
      orderId: orderId.toString(),
      location: {
        lat: location.lat,
        lng: location.lng,
        heading: location.heading !== undefined ? location.heading : null,
        speed: location.speed !== undefined ? location.speed : null
      },
      updatedAt: location.updatedAt || new Date()
    };
    io.to(`order:${orderId}`).emit('rider:location_updated', payload);
    if (customerId) {
      const cId = customerId._id ? customerId._id.toString() : customerId.toString();
      io.to(`user:${cId}`).emit('rider:location_updated', payload);
    }
  });
}

/**
 * Emitted when order payment status changes (COD collected or Razorpay UPI paid).
 * Targets: order:{orderId} and user:{customerId}
 */
function emitOrderPayment(order) {
  const orderId = (order._id || order.id).toString();
  const customerId = order.customer?._id || order.customer;
  withIO(io => {
    const payload = {
      orderId,
      method: order.payment?.method || 'COD',
      status: order.payment?.status || 'pending',
      paymentId: order.payment?.razorpay?.paymentId || null,
      paidAt: order.payment?.razorpay?.paidAt || null
    };
    io.to(`order:${orderId}`).emit('order:payment', payload);
    if (customerId) {
      const cId = customerId._id ? customerId._id.toString() : customerId.toString();
      io.to(`user:${cId}`).emit('order:payment', payload);
    }
  });
}

module.exports = {
  sanitizeOrderEventPayload,
  notifyManagersWebPush,
  emitOrderCreated,
  emitOrderConfirmed,
  emitOrderPreparing,
  emitOrderReady,
  emitOrderReadyForPickup: emitOrderReady,
  emitOrderRiderAssigned,
  emitOrderPickedUp,
  emitOrderDelivered,
  emitOrderCancelled,
  emitRiderLocationUpdated,
  emitOrderPayment
};

