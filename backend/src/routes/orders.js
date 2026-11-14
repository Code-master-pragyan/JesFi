const router = require('express').Router();
const mongoose = require('mongoose');
const Order = require('../models/Order');
const Product = require('../models/Product');
const Shop = require('../models/Shop');
const Town = require('../models/Town');
const User = require('../models/User');
const { auth, allow } = require('../middleware');

/**
 * Helper to emit Socket.IO events safely if Socket is initialized.
 */
function safeEmit(fn) {
  try {
    const { getIO } = require('../socket');
    const io = getIO();
    if (io) fn(io);
  } catch (err) {
    // Socket not initialized in standalone test runners, ignore gracefully
  }
}

/**
 * Sanitizes order for Customer consumption.
 * Strictly strips internal merchant costPrice and platform financial splits.
 */
function sanitizeOrderForCustomer(order) {
  const o = order.toObject ? order.toObject() : order;
  return {
    id: o._id || o.id,
    customer: o.customer,
    customerName: o.customerName,
    phone: o.phone,
    address: o.address,
    deliveryLocation: o.deliveryLocation,
    instructions: o.instructions || '',
    shop: o.shop && typeof o.shop === 'object'
      ? {
          id: o.shop._id || o.shop.id,
          name: o.shop.name,
          category: o.shop.category,
          address: o.shop.address,
          phone: o.shop.phone
        }
      : { id: o.shop },
    town: o.town && typeof o.town === 'object'
      ? {
          id: o.town._id || o.town.id,
          name: o.town.name,
          district: o.town.district
        }
      : { id: o.town },
    items: (o.items || []).map(item => ({
      product: item.product,
      name: item.name,
      price: item.price,
      quantity: item.quantity,
      image: item.image || ''
    })),
    subtotal: o.subtotal,
    deliveryFee: o.deliveryFee,
    totalAmount: o.totalAmount,
    status: o.status,
    statusHistory: o.statusHistory,
    cancellationReason: o.cancellationReason || '',
    estimatedDeliveryMinutes: o.estimatedDeliveryMinutes || null,
    estimatedDeliveryAt: o.estimatedDeliveryAt || null,
    rider: o.rider && typeof o.rider === 'object'
      ? {
          id: o.rider._id || o.rider.id,
          name: o.rider.name,
          phone: o.rider.phone || ''
        }
      : (o.rider ? { id: o.rider } : null),
    payment: {
      method: o.payment?.method || 'COD',
      status: o.payment?.status || 'pending'
    },
    createdAt: o.createdAt,
    updatedAt: o.updatedAt
  };
}

/**
 * Sanitizes order for Rider task board.
 */
function sanitizeOrderForRider(order) {
  const o = order.toObject ? order.toObject() : order;
  return {
    id: o._id || o.id,
    customerName: o.customerName,
    phone: o.phone,
    address: o.address,
    deliveryLocation: o.deliveryLocation,
    instructions: o.instructions || '',
    shop: o.shop && typeof o.shop === 'object'
      ? {
          id: o.shop._id || o.shop.id,
          name: o.shop.name,
          category: o.shop.category,
          address: o.shop.address,
          phone: o.shop.phone,
          location: o.shop.location
        }
      : { id: o.shop },
    town: o.town,
    items: (o.items || []).map(item => ({
      product: item.product,
      name: item.name,
      quantity: item.quantity,
      price: item.price
    })),
    subtotal: o.subtotal,
    deliveryFee: o.deliveryFee,
    totalAmount: o.totalAmount,
    status: o.status,
    statusHistory: o.statusHistory,
    estimatedDeliveryAt: o.estimatedDeliveryAt || null,
    payment: {
      method: o.payment?.method || 'COD',
      status: o.payment?.status || 'pending',
      depositStatus: o.payment?.depositStatus || 'not_collected'
    },
    createdAt: o.createdAt,
    updatedAt: o.updatedAt
  };
}

// =============================================================================
// CUSTOMER ORDER APIS
// =============================================================================

/**
 * POST /api/orders
 * Creates a new order in pending status without deducting stock.
 * Enforces single-shop ordering, active shop & town, positive integer quantities.
 */
router.post('/', auth, allow('customer'), async (req, res) => {
  try {
    const {
      shopId,
      items,
      customerName,
      phone,
      address,
      deliveryLocation,
      instructions
    } = req.body;

    // 1. Validate shop ID format
    if (!shopId || !mongoose.Types.ObjectId.isValid(shopId)) {
      return res.status(400).json({ success: false, message: 'Valid shopId is required.' });
    }

    // 2. Validate items array
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ success: false, message: 'Order must contain at least one item.' });
    }

    // 3. Validate delivery address and contact
    const finalCustomerName = (customerName || req.user.name || '').trim();
    const finalPhone = (phone || req.user.phone || '').trim();
    const finalAddress = (address || '').trim();

    if (!finalCustomerName || !finalPhone || !finalAddress) {
      return res.status(400).json({
        success: false,
        message: 'Customer name, contact phone, and delivery address are required.'
      });
    }

    // 4. Validate delivery coordinates
    let finalLocation = { lat: 11.2588, lng: 75.7804 }; // Fallback district center
    if (deliveryLocation) {
      const lat = Number(deliveryLocation.lat);
      const lng = Number(deliveryLocation.lng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
        return res.status(400).json({
          success: false,
          message: 'Valid delivery location coordinates [lat: -90..90, lng: -180..180] are required.'
        });
      }
      finalLocation = { lat, lng };
    }

    // 5. Verify target shop exists and is active
    const shop = await Shop.findById(shopId).populate('town');
    if (!shop || !shop.isActive) {
      return res.status(400).json({ success: false, message: 'Selected shop is currently inactive or does not exist.' });
    }

    // 6. Verify shop's town exists and is active
    if (!shop.town || !shop.town.isActive) {
      return res.status(400).json({ success: false, message: 'Selected shop town is currently inactive.' });
    }

    // 7. Validate items and verify multi-store isolation
    const productIds = [];
    const quantityMap = {};

    for (const item of items) {
      if (!item.productId || !mongoose.Types.ObjectId.isValid(item.productId)) {
        return res.status(400).json({ success: false, message: 'Invalid product ID in order items.' });
      }
      const qty = Number(item.quantity);
      if (!Number.isInteger(qty) || qty < 1) {
        return res.status(400).json({ success: false, message: 'Quantity must be a positive integer.' });
      }
      productIds.push(item.productId);
      quantityMap[item.productId] = (quantityMap[item.productId] || 0) + qty;
    }

    // Fetch products from database
    const products = await Product.find({ _id: { $in: productIds } });
    if (products.length !== Object.keys(quantityMap).length) {
      return res.status(400).json({ success: false, message: 'One or more requested products do not exist.' });
    }

    let subtotal = 0;
    const orderLines = [];

    for (const p of products) {
      const requestedQty = quantityMap[p._id.toString()];

      // Strict Multi-Store Tenancy: all products must belong to the specified shop
      if (p.shop.toString() !== shop._id.toString()) {
        return res.status(400).json({
          success: false,
          message: `Multi-store conflict: Product '${p.name}' belongs to a different shop. Orders cannot mix products across shops.`
        });
      }

      // Check product availability
      if (!p.isAvailable) {
        return res.status(400).json({
          success: false,
          message: `Product '${p.name}' is currently unavailable.`
        });
      }

      // Check current stock level
      if (p.stock < requestedQty) {
        return res.status(400).json({
          success: false,
          message: `Insufficient stock for product '${p.name}'. Available: ${p.stock}, Requested: ${requestedQty}.`
        });
      }

      // Snapshot product details with official database price (never trust client)
      const linePrice = p.price;
      const lineCostPrice = p.costPrice || 0;
      subtotal += linePrice * requestedQty;

      orderLines.push({
        product: p._id,
        name: p.name,
        price: linePrice,
        costPrice: lineCostPrice,
        quantity: requestedQty,
        image: p.image || ''
      });
    }

    // Apply delivery fee & compute totals
    const deliveryFee = 35;
    const totalAmount = subtotal + deliveryFee;

    // Platform financial calculations
    const commissionRate = Number(shop.commissionRate) || 10;
    const commissionAmount = Math.round(subtotal * (commissionRate / 100));
    const shopPayout = subtotal - commissionAmount;
    const riderPayout = deliveryFee;
    const netProfit = commissionAmount;

    // Create order document in 'pending' status
    const orderData = {
      customer: req.user._id,
      customerName: finalCustomerName,
      phone: finalPhone,
      address: finalAddress,
      deliveryLocation: finalLocation,
      instructions: (instructions || '').trim(),
      shop: shop._id,
      town: shop.town._id,
      items: orderLines,
      subtotal,
      deliveryFee,
      totalAmount,
      status: 'pending',
      statusHistory: [{
        status: 'pending',
        at: new Date(),
        actor: req.user._id
      }],
      financials: {
        platformCommissionRate: commissionRate,
        platformCommissionAmount: commissionAmount,
        shopPayoutAmount: shopPayout,
        riderPayoutAmount: riderPayout,
        platformNetProfit: netProfit
      },
      inventory: {
        reserved: false,
        reservedAt: null,
        restored: false,
        requiresReconciliation: false
      },
      payment: {
        method: 'COD',
        status: 'pending',
        depositStatus: 'not_collected'
      }
    };

    const newOrder = await Order.create(orderData);

    safeEmit(io => {
      io.to(`shop:${shop._id}`).emit('orders:new', { orderId: newOrder._id });
    });

    res.status(201).json({
      success: true,
      message: 'Order created successfully and is pending store confirmation.',
      data: sanitizeOrderForCustomer(newOrder)
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: err.message || 'Failed to create order.'
    });
  }
});

/**
 * GET /api/orders/my-orders
 * Customer Order History with pagination and status filtering.
 */
router.get('/my-orders', auth, allow('customer'), async (req, res) => {
  try {
    const { status, page = 1, limit = 20 } = req.query;
    const filter = { customer: req.user._id };

    if (status && String(status).trim()) {
      filter.status = String(status).trim();
    }

    const parsedPage = Math.max(1, parseInt(page) || 1);
    const parsedLimit = Math.min(50, Math.max(1, parseInt(limit) || 20));

    const [total, orders] = await Promise.all([
      Order.countDocuments(filter),
      Order.find(filter)
        .populate('shop', 'name category address phone')
        .populate('town', 'name district')
        .populate('rider', 'name phone')
        .sort({ createdAt: -1 })
        .skip((parsedPage - 1) * parsedLimit)
        .limit(parsedLimit)
    ]);

    res.json({
      success: true,
      data: orders.map(sanitizeOrderForCustomer),
      pagination: {
        page: parsedPage,
        limit: parsedLimit,
        total,
        totalPages: Math.ceil(total / parsedLimit)
      }
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve order history.'
    });
  }
});

/**
 * PATCH /api/orders/:orderId/cancel
 * Customers can cancel only their own orders while status is strictly pending.
 * Does not restore stock because pending orders have not deducted inventory.
 */
router.patch('/:orderId/cancel', auth, allow('customer'), async (req, res) => {
  try {
    const { orderId } = req.params;
    const { reason } = req.body;

    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(400).json({ success: false, message: 'Invalid order ID format.' });
    }

    const order = await Order.findById(orderId);
    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found.' });
    }

    // Verify ownership
    if (!order.customer.equals(req.user._id)) {
      return res.status(403).json({ success: false, message: 'Access denied. You can only cancel your own orders.' });
    }

    // Customer can ONLY cancel if order is in pending status
    if (order.status !== 'pending') {
      return res.status(400).json({
        success: false,
        message: `Order cannot be cancelled in status '${order.status}'. Customers may only cancel pending orders before store confirmation.`
      });
    }

    order.status = 'cancelled';
    order.cancellationReason = (reason || 'Cancelled by customer').trim();
    order.cancelledBy = req.user._id;
    order.statusHistory.push({
      status: 'cancelled',
      at: new Date(),
      actor: req.user._id
    });

    await order.save();

    safeEmit(io => {
      io.to(`order:${order._id}`).emit('order:cancelled', { orderId: order._id });
      io.to(`shop:${order.shop}`).emit('orders:cancelled', { orderId: order._id });
    });

    res.json({
      success: true,
      message: 'Order cancelled successfully.',
      data: sanitizeOrderForCustomer(order)
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Failed to cancel order.'
    });
  }
});

// =============================================================================
// SHOP MANAGER ORDER APIS
// =============================================================================

/**
 * GET /api/orders/shop
 * Shop Manager Order Queue: returns orders strictly belonging to manager's assigned shop.
 */
router.get('/shop', auth, allow('shop_manager'), async (req, res) => {
  try {
    const managerShopId = req.user.shop?._id || req.user.shop;
    if (!managerShopId) {
      return res.status(403).json({ success: false, message: 'Shop manager has no assigned shop.' });
    }

    const { status, page = 1, limit = 20 } = req.query;
    const filter = { shop: managerShopId };

    if (status && String(status).trim()) {
      filter.status = String(status).trim();
    }

    const parsedPage = Math.max(1, parseInt(page) || 1);
    const parsedLimit = Math.min(50, Math.max(1, parseInt(limit) || 20));

    const [total, orders] = await Promise.all([
      Order.countDocuments(filter),
      Order.find(filter)
        .populate('customer', 'name phone email')
        .populate('rider', 'name phone')
        .populate('town', 'name district')
        .sort({ createdAt: -1 })
        .skip((parsedPage - 1) * parsedLimit)
        .limit(parsedLimit)
    ]);

    res.json({
      success: true,
      data: orders,
      pagination: {
        page: parsedPage,
        limit: parsedLimit,
        total,
        totalPages: Math.ceil(total / parsedLimit)
      }
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve shop orders.'
    });
  }
});

/**
 * PATCH /api/orders/:orderId/confirm
 * Atomically validates stock, decrements inventory, and confirms pending order inside a MongoDB transaction.
 */
router.patch('/:orderId/confirm', auth, allow('shop_manager'), async (req, res) => {
  const { orderId } = req.params;

  if (!mongoose.Types.ObjectId.isValid(orderId)) {
    return res.status(400).json({ success: false, message: 'Invalid order ID format.' });
  }

  const managerShopId = req.user.shop?._id || req.user.shop;
  if (!managerShopId) {
    return res.status(403).json({ success: false, message: 'Shop manager has no assigned shop.' });
  }

  // Check shop ownership before transaction
  const initialOrder = await Order.findById(orderId);
  if (!initialOrder) {
    return res.status(404).json({ success: false, message: 'Order not found.' });
  }

  if (initialOrder.shop.toString() !== managerShopId.toString()) {
    return res.status(403).json({ success: false, message: 'Access denied. You can only confirm orders for your assigned shop.' });
  }

  if (initialOrder.status !== 'pending') {
    return res.status(400).json({
      success: false,
      message: `Cannot confirm order in '${initialOrder.status}' status. Only pending orders can be confirmed.`
    });
  }

  const session = await mongoose.startSession();
  try {
    let confirmedOrder = null;

    await session.withTransaction(async () => {
      // Re-fetch order inside transaction to lock document state
      const order = await Order.findById(orderId).session(session);
      if (!order) {
        const err = new Error('Order not found during confirmation transaction.');
        err.code = 'NOT_FOUND';
        throw err;
      }

      if (order.status !== 'pending') {
        const err = new Error(`Order has already transitioned to '${order.status}'.`);
        err.code = 'INVALID_STATUS';
        throw err;
      }

      if (order.inventory?.reserved) {
        const err = new Error('Inventory has already been reserved for this order.');
        err.code = 'ALREADY_RESERVED';
        throw err;
      }

      // Atomically decrement stock for every item with conditional stock check
      for (const item of order.items) {
        const updatedProduct = await Product.findOneAndUpdate(
          {
            _id: item.product,
            isAvailable: true,
            stock: { $gte: item.quantity }
          },
          { $inc: { stock: -item.quantity } },
          { session, new: true }
        );

        if (!updatedProduct) {
          const err = new Error(`Insufficient stock for product '${item.name}'. Order confirmation aborted.`);
          err.code = 'INSUFFICIENT_STOCK';
          throw err;
        }
      }

      // Update Order Status & Inventory tracking
      order.status = 'confirmed';
      order.inventory.reserved = true;
      order.inventory.reservedAt = new Date();
      order.statusHistory.push({
        status: 'confirmed',
        at: new Date(),
        actor: req.user._id
      });

      confirmedOrder = await order.save({ session });
    });

    safeEmit(io => {
      io.to(`order:${confirmedOrder._id}`).emit('order:status', { status: 'confirmed' });
    });

    res.json({
      success: true,
      message: 'Order confirmed successfully. Inventory has been deducted.',
      data: confirmedOrder
    });
  } catch (err) {
    if (err.code === 'INSUFFICIENT_STOCK') {
      return res.status(409).json({ success: false, message: err.message });
    }
    if (err.code === 'INVALID_STATUS' || err.code === 'ALREADY_RESERVED') {
      return res.status(400).json({ success: false, message: err.message });
    }
    res.status(500).json({ success: false, message: err.message || 'Order confirmation transaction failed.' });
  } finally {
    await session.endSession();
  }
});

/**
 * PATCH /api/orders/:orderId/preparing
 * Shop Manager marks order as preparing (confirmed -> preparing).
 */
router.patch('/:orderId/preparing', auth, allow('shop_manager'), async (req, res) => {
  try {
    const { orderId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(400).json({ success: false, message: 'Invalid order ID format.' });
    }

    const managerShopId = req.user.shop?._id || req.user.shop;
    const order = await Order.findById(orderId);
    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found.' });
    }

    if (order.shop.toString() !== managerShopId.toString()) {
      return res.status(403).json({ success: false, message: 'Access denied. You can only manage orders for your assigned shop.' });
    }

    if (order.status !== 'confirmed') {
      return res.status(400).json({
        success: false,
        message: `Invalid transition. Orders must be 'confirmed' before moving to 'preparing'. Current status: '${order.status}'.`
      });
    }

    order.status = 'preparing';
    order.statusHistory.push({
      status: 'preparing',
      at: new Date(),
      actor: req.user._id
    });

    await order.save();

    safeEmit(io => {
      io.to(`order:${order._id}`).emit('order:status', { status: 'preparing' });
    });

    res.json({
      success: true,
      message: 'Order is now being prepared.',
      data: order
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to update order status to preparing.' });
  }
});

/**
 * PATCH /api/orders/:orderId/ready
 * Shop Manager marks order as ready for pickup and commits estimated delivery time.
 */
router.patch('/:orderId/ready', auth, allow('shop_manager'), async (req, res) => {
  try {
    const { orderId } = req.params;
    const { estimatedDeliveryMinutes } = req.body;

    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(400).json({ success: false, message: 'Invalid order ID format.' });
    }

    const mins = Number(estimatedDeliveryMinutes);
    if (!Number.isInteger(mins) || mins < 1) {
      return res.status(400).json({
        success: false,
        message: 'estimatedDeliveryMinutes must be a positive integer representing committed delivery time.'
      });
    }

    const managerShopId = req.user.shop?._id || req.user.shop;
    const order = await Order.findById(orderId);
    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found.' });
    }

    if (order.shop.toString() !== managerShopId.toString()) {
      return res.status(403).json({ success: false, message: 'Access denied. You can only manage orders for your assigned shop.' });
    }

    if (!['confirmed', 'preparing'].includes(order.status)) {
      return res.status(400).json({
        success: false,
        message: `Invalid transition. Order must be 'confirmed' or 'preparing' before marking ready for pickup. Current: '${order.status}'.`
      });
    }

    const estimatedDeliveryAt = new Date(Date.now() + mins * 60000);

    order.status = 'ready_for_pickup';
    order.estimatedDeliveryMinutes = mins;
    order.estimatedDeliveryAt = estimatedDeliveryAt;
    order.statusHistory.push({
      status: 'ready_for_pickup',
      at: new Date(),
      actor: req.user._id
    });

    await order.save();

    safeEmit(io => {
      io.to(`order:${order._id}`).emit('order:status', { status: 'ready_for_pickup' });
    });

    res.json({
      success: true,
      message: 'Order marked as ready for pickup.',
      data: order
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to update order status to ready.' });
  }
});

/**
 * PATCH /api/orders/:orderId/assign-rider
 * Shop Manager assigns a delivery partner from the same town to the order.
 */
router.patch('/:orderId/assign-rider', auth, allow('shop_manager'), async (req, res) => {
  try {
    const { orderId } = req.params;
    const { riderId } = req.body;

    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(400).json({ success: false, message: 'Invalid order ID format.' });
    }

    if (!riderId || !mongoose.Types.ObjectId.isValid(riderId)) {
      return res.status(400).json({ success: false, message: 'Valid riderId is required.' });
    }

    const managerShopId = req.user.shop?._id || req.user.shop;
    const order = await Order.findById(orderId);
    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found.' });
    }

    if (order.shop.toString() !== managerShopId.toString()) {
      return res.status(403).json({ success: false, message: 'Access denied. You can only assign riders for your assigned shop.' });
    }

    if (!['ready_for_pickup', 'preparing', 'confirmed'].includes(order.status)) {
      return res.status(400).json({
        success: false,
        message: `Cannot assign rider to order in status '${order.status}'.`
      });
    }

    // Verify Rider account and status
    const rider = await User.findById(riderId);
    if (!rider || !rider.isActive || rider.role !== 'rider') {
      return res.status(400).json({ success: false, message: 'Selected user is not an active delivery partner (rider).' });
    }

    // Enforce Town Isolation: Rider must belong to the order's town
    if (!rider.town || rider.town.toString() !== order.town.toString()) {
      return res.status(400).json({
        success: false,
        message: 'Town mismatch: Delivery partners can only be assigned to orders in their designated town.'
      });
    }

    order.rider = rider._id;
    await order.save();

    safeEmit(io => {
      io.to(`rider:${rider._id}`).emit('orders:assigned', { orderId: order._id });
    });

    res.json({
      success: true,
      message: 'Delivery partner assigned successfully.',
      data: order
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to assign rider to order.' });
  }
});

// =============================================================================
// RIDER ORDER APIS
// =============================================================================

/**
 * GET /api/orders/rider/tasks
 * Rider Task Board: returns assigned deliveries for the authenticated delivery partner.
 */
router.get('/rider/tasks', auth, allow('rider'), async (req, res) => {
  try {
    const { status, page = 1, limit = 20 } = req.query;
    const filter = { rider: req.user._id };

    if (status && String(status).trim()) {
      filter.status = String(status).trim();
    } else {
      filter.status = { $in: ['ready_for_pickup', 'out_for_delivery'] };
    }

    const parsedPage = Math.max(1, parseInt(page) || 1);
    const parsedLimit = Math.min(50, Math.max(1, parseInt(limit) || 20));

    const [total, orders] = await Promise.all([
      Order.countDocuments(filter),
      Order.find(filter)
        .populate('shop', 'name address phone category location')
        .populate('town', 'name district')
        .sort({ createdAt: -1 })
        .skip((parsedPage - 1) * parsedLimit)
        .limit(parsedLimit)
    ]);

    res.json({
      success: true,
      data: orders.map(sanitizeOrderForRider),
      pagination: {
        page: parsedPage,
        limit: parsedLimit,
        total,
        totalPages: Math.ceil(total / parsedLimit)
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to retrieve rider tasks.' });
  }
});

/**
 * PATCH /api/orders/:orderId/pickup
 * Rider confirms pickup at shop storefront (ready_for_pickup -> out_for_delivery).
 */
router.patch('/:orderId/pickup', auth, allow('rider'), async (req, res) => {
  try {
    const { orderId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(400).json({ success: false, message: 'Invalid order ID format.' });
    }

    const order = await Order.findById(orderId);
    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found.' });
    }

    if (!order.rider || !order.rider.equals(req.user._id)) {
      return res.status(403).json({ success: false, message: 'Access denied. Order is not assigned to you.' });
    }

    if (order.status !== 'ready_for_pickup') {
      return res.status(400).json({
        success: false,
        message: `Cannot pick up order in status '${order.status}'. Order must be 'ready_for_pickup'.`
      });
    }

    order.status = 'out_for_delivery';
    order.statusHistory.push({
      status: 'out_for_delivery',
      at: new Date(),
      actor: req.user._id
    });

    await order.save();

    safeEmit(io => {
      io.to(`order:${order._id}`).emit('order:status', { status: 'out_for_delivery' });
    });

    res.json({
      success: true,
      message: 'Order picked up and is now out for delivery.',
      data: sanitizeOrderForRider(order)
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to confirm order pickup.' });
  }
});

/**
 * PATCH /api/orders/:orderId/collect-cod
 * Rider collects Cash on Delivery payment at customer doorstep.
 * Total amount is derived from server-calculated order total.
 */
router.patch('/:orderId/collect-cod', auth, allow('rider'), async (req, res) => {
  try {
    const { orderId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(400).json({ success: false, message: 'Invalid order ID format.' });
    }

    const order = await Order.findById(orderId);
    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found.' });
    }

    if (!order.rider || !order.rider.equals(req.user._id)) {
      return res.status(403).json({ success: false, message: 'Access denied. Order is not assigned to you.' });
    }

    if (order.status !== 'out_for_delivery') {
      return res.status(400).json({
        success: false,
        message: `Cannot collect COD in status '${order.status}'. Order must be 'out_for_delivery'.`
      });
    }

    if (order.payment?.status === 'collected') {
      return res.status(400).json({
        success: false,
        message: 'COD payment has already been collected for this order.'
      });
    }

    order.payment.status = 'collected';
    order.payment.collectedAt = new Date();
    order.payment.collectedBy = req.user._id;
    order.payment.depositStatus = 'held_by_rider';

    await order.save();

    safeEmit(io => {
      io.to(`order:${order._id}`).emit('order:payment', { status: 'collected' });
    });

    res.json({
      success: true,
      message: `COD payment of ₹${order.totalAmount} collected successfully.`,
      data: sanitizeOrderForRider(order)
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to record COD collection.' });
  }
});

/**
 * PATCH /api/orders/:orderId/delivered
 * Rider marks order as delivered after COD collection is confirmed.
 */
router.patch('/:orderId/delivered', auth, allow('rider'), async (req, res) => {
  try {
    const { orderId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(400).json({ success: false, message: 'Invalid order ID format.' });
    }

    const order = await Order.findById(orderId);
    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found.' });
    }

    if (!order.rider || !order.rider.equals(req.user._id)) {
      return res.status(403).json({ success: false, message: 'Access denied. Order is not assigned to you.' });
    }

    if (order.status !== 'out_for_delivery') {
      return res.status(400).json({
        success: false,
        message: `Cannot complete delivery in status '${order.status}'. Order must be 'out_for_delivery'.`
      });
    }

    // Financial Integrity: COD payment must be collected before marking delivered
    if (order.payment?.status !== 'collected') {
      return res.status(400).json({
        success: false,
        message: 'Cannot mark order as delivered before collecting Cash on Delivery payment.'
      });
    }

    order.status = 'delivered';
    order.statusHistory.push({
      status: 'delivered',
      at: new Date(),
      actor: req.user._id
    });

    await order.save();

    safeEmit(io => {
      io.to(`order:${order._id}`).emit('order:status', { status: 'delivered' });
    });

    res.json({
      success: true,
      message: 'Order marked as delivered successfully.',
      data: sanitizeOrderForRider(order)
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to mark order delivered.' });
  }
});

/**
 * PATCH /api/orders/:orderId/location
 * Live GPS coordinate update from assigned delivery partner.
 */
router.patch('/:orderId/location', auth, allow('rider'), async (req, res) => {
  try {
    const { orderId } = req.params;
    const { lat, lng } = req.body;

    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(400).json({ success: false, message: 'Invalid order ID format.' });
    }

    const numLat = Number(lat);
    const numLng = Number(lng);
    if (!Number.isFinite(numLat) || !Number.isFinite(numLng) || numLat < -90 || numLat > 90 || numLng < -180 || numLng > 180) {
      return res.status(400).json({ success: false, message: 'Valid GPS coordinates are required.' });
    }

    const order = await Order.findById(orderId);
    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found.' });
    }

    if (!order.rider || !order.rider.equals(req.user._id)) {
      return res.status(403).json({ success: false, message: 'Access denied. Order is not assigned to you.' });
    }

    order.riderLocation = {
      lat: numLat,
      lng: numLng,
      updatedAt: new Date()
    };

    await order.save();

    safeEmit(io => {
      io.to(`order:${order._id}`).emit('rider:location', order.riderLocation);
    });

    res.json({ success: true, message: 'Location updated successfully.' });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to update delivery partner location.' });
  }
});

/**
 * GET /api/orders/:orderId
 * Order Details: Role-based scoped order inspection.
 */
router.get('/:orderId', auth, async (req, res) => {
  try {
    const { orderId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(400).json({ success: false, message: 'Invalid order ID format.' });
    }

    const order = await Order.findById(orderId)
      .populate('shop', 'name category address phone location')
      .populate('town', 'name district')
      .populate('rider', 'name phone')
      .populate('customer', 'name phone email');

    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found.' });
    }

    // Role-based authorization
    const role = req.user.role;
    if (role === 'customer') {
      if (!order.customer.equals(req.user._id)) {
        return res.status(403).json({ success: false, message: 'Access denied. Not your order.' });
      }
      return res.json({ success: true, data: sanitizeOrderForCustomer(order) });
    }

    if (role === 'rider') {
      if (!order.rider || !order.rider.equals(req.user._id)) {
        return res.status(403).json({ success: false, message: 'Access denied. Order not assigned to you.' });
      }
      return res.json({ success: true, data: sanitizeOrderForRider(order) });
    }

    if (role === 'shop_manager') {
      const managerShopId = req.user.shop?._id || req.user.shop;
      if (!managerShopId || order.shop._id.toString() !== managerShopId.toString()) {
        return res.status(403).json({ success: false, message: 'Access denied. Order belongs to another shop.' });
      }
      return res.json({ success: true, data: order });
    }

    if (role === 'super_admin') {
      return res.json({ success: true, data: order });
    }

    res.status(403).json({ success: false, message: 'Unauthorized role access.' });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to retrieve order details.' });
  }
});

module.exports = router;
