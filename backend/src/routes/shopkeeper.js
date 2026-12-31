const router = require('express').Router();
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const rateLimit = require('express-rate-limit');
const Shop = require('../models/Shop');
const Order = require('../models/Order');
const Product = require('../models/Product');
const { auth, allow } = require('../middleware');
const orderEvents = require('../services/orderEvents');
const { reverseOrderCoinsOnCancel } = require('../services/checkoutExpiryService');
const { normalizePhone10, syncShopkeeperForShop } = require('../services/shopkeeperAccountService');

const shopkeeperLoginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many login attempts. Please wait a few minutes.' }
});

function getIstDayBounds(dateStr) {
  // Compute start/end of day in IST (+05:30)
  const istOffsetMs = 5.5 * 60 * 60 * 1000;
  let targetYear;
  let targetMonth;
  let targetDay;

  if (dateStr && /^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    const [y, m, d] = dateStr.split('-').map(Number);
    targetYear = y;
    targetMonth = m - 1;
    targetDay = d;
  } else {
    const nowIst = new Date(Date.now() + istOffsetMs);
    targetYear = nowIst.getUTCFullYear();
    targetMonth = nowIst.getUTCMonth();
    targetDay = nowIst.getUTCDate();
  }

  const startUtcMs = Date.UTC(targetYear, targetMonth, targetDay, 0, 0, 0, 0) - istOffsetMs;
  const endUtcMs = startUtcMs + 24 * 60 * 60 * 1000 - 1;
  return {
    start: new Date(startUtcMs),
    end: new Date(endUtcMs)
  };
}

function formatOrderForShopkeeper(order, shopIdStr) {
  const o = order.toObject ? order.toObject() : order;
  const allItems = Array.isArray(o.items) ? o.items : [];
  const shopItems = shopIdStr
    ? allItems.filter((it) => !it.shop || String(it.shop?._id || it.shop) === shopIdStr)
    : allItems;
  const effectiveItems = shopItems.length > 0 ? shopItems : allItems;

  const formattedItems = effectiveItems.map((it) => {
    const qty = Math.max(1, Number(it.quantity) || 1);
    const retailUnit = Number(it.retailPrice !== undefined ? it.retailPrice : it.price) || 0;
    const wholesaleUnit = Number(it.wholesalePrice !== undefined ? it.wholesalePrice : (it.costPrice || retailUnit)) || 0;
    return {
      product: (it.product?._id || it.product || '').toString(),
      name: it.name,
      unit: it.unit || '',
      variantLabel: it.variantLabel || '',
      quantity: qty,
      price: retailUnit,
      retailPrice: retailUnit,
      wholesalePrice: wholesaleUnit,
      lineTotal: Math.round(retailUnit * qty * 100) / 100,
      wholesaleTotal: Math.round(wholesaleUnit * qty * 100) / 100,
      image: it.image || ''
    };
  });

  const shopRetailTotal = Math.round(formattedItems.reduce((s, it) => s + it.lineTotal, 0) * 100) / 100;
  const shopWholesaleTotal = Math.round(formattedItems.reduce((s, it) => s + it.wholesaleTotal, 0) * 100) / 100;
  const idStr = (o._id || o.id).toString();

  return {
    id: idStr,
    orderNumber: o.orderNumber || `#${idStr.slice(-6).toUpperCase()}`,
    status: o.status,
    customerName: o.customerName || 'Customer',
    phone: o.phone || '',
    address: o.address || '',
    instructions: o.instructions || '',
    items: formattedItems,
    shopSubtotal: shopRetailTotal,
    shopWholesaleTotal,
    totalAmount: o.totalAmount,
    payment: {
      method: o.payment?.method || 'COD',
      status: o.payment?.status || 'pending'
    },
    cancellationReason: o.cancellationReason || '',
    createdAt: o.createdAt,
    updatedAt: o.updatedAt
  };
}

/**
 * POST /api/shopkeeper/auth/login
 * Authenticates a shopkeeper using their registered phone number (and optional email).
 */
router.post('/auth/login', shopkeeperLoginLimiter, async (req, res) => {
  try {
    const phone10 = normalizePhone10(req.body?.phone || '');
    const emailInput = String(req.body?.email || '').trim().toLowerCase();

    if (!phone10 || phone10.length < 10) {
      return res.status(400).json({
        success: false,
        message: 'Please enter a valid 10-digit registered shopkeeper phone number.'
      });
    }

    const shop = await Shop.findOne({
      isActive: true,
      $or: [
        { shopkeeperPhone: phone10 },
        { phone: phone10 }
      ]
    }).populate('town', 'name district');

    if (!shop) {
      return res.status(404).json({
        success: false,
        message: 'No active shop found for this phone number. Please ask your JesFi Admin/Manager to register your shopkeeper phone.'
      });
    }

    if (emailInput && shop.shopkeeperEmail && shop.shopkeeperEmail.toLowerCase() !== emailInput) {
      return res.status(401).json({
        success: false,
        message: 'Entered email does not match the registered shopkeeper email for this shop.'
      });
    }

    const user = await syncShopkeeperForShop(shop);
    if (!user || !user.isActive) {
      return res.status(403).json({
        success: false,
        message: 'Your shopkeeper account is currently inactive.'
      });
    }

    const token = jwt.sign(
      {
        sub: user._id.toString(),
        role: user.role,
        tokenVersion: user.tokenVersion || 0
      },
      process.env.JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRES_IN || '30d' }
    );

    res.json({
      success: true,
      token,
      user: {
        id: user._id.toString(),
        name: user.name,
        email: user.email,
        phone: user.phone,
        role: user.role,
        shop: shop._id.toString(),
        town: shop.town?._id ? shop.town._id.toString() : (shop.town ? shop.town.toString() : null)
      },
      shop: {
        id: shop._id.toString(),
        name: shop.name,
        category: shop.category,
        address: shop.address,
        phone: shop.phone,
        shopkeeperName: shop.shopkeeperName || user.name,
        shopkeeperEmail: shop.shopkeeperEmail || '',
        shopkeeperPhone: shop.shopkeeperPhone || user.phone,
        isAcceptingOrders: shop.isAcceptingOrders !== false,
        town: shop.town
      }
    });
  } catch (err) {
    console.error('[Shopkeeper Auth] Login error:', err);
    res.status(500).json({ success: false, message: 'Failed to sign in to shopkeeper account.' });
  }
});

/**
 * GET /api/shopkeeper/me
 */
router.get('/me', auth, allow('shopkeeper', 'shop_manager', 'super_admin'), async (req, res) => {
  try {
    const shopId = req.user.shop?._id || req.user.shop;
    const shop = shopId ? await Shop.findById(shopId).populate('town', 'name district') : null;
    res.json({
      success: true,
      user: {
        id: req.user._id.toString(),
        name: req.user.name,
        email: req.user.email,
        phone: req.user.phone,
        role: req.user.role,
        shop: shopId ? shopId.toString() : null
      },
      shop: shop
        ? {
            id: shop._id.toString(),
            name: shop.name,
            category: shop.category,
            address: shop.address,
            phone: shop.phone,
            shopkeeperName: shop.shopkeeperName || req.user.name,
            shopkeeperEmail: shop.shopkeeperEmail || '',
            shopkeeperPhone: shop.shopkeeperPhone || req.user.phone,
            isAcceptingOrders: shop.isAcceptingOrders !== false,
            town: shop.town
          }
        : null
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to load shopkeeper profile.' });
  }
});

/**
 * PATCH /api/shopkeeper/shop/status
 * Allows the shopkeeper (or manager/admin) to open or close the store for orders,
 * broadcasting the live status change to Shopkeeper App, Manager Dashboard, and Customer App.
 */
router.patch('/shop/status', auth, allow('shopkeeper', 'shop_manager', 'super_admin'), async (req, res) => {
  try {
    const shopId = req.user.shop?._id || req.user.shop;
    if (!shopId || !mongoose.Types.ObjectId.isValid(shopId)) {
      return res.status(400).json({ success: false, message: 'No shop is linked to this account.' });
    }

    const { isAcceptingOrders } = req.body || {};
    if (typeof isAcceptingOrders !== 'boolean') {
      return res.status(400).json({ success: false, message: 'isAcceptingOrders boolean is required.' });
    }

    const shop = await Shop.findById(shopId);
    if (!shop) {
      return res.status(404).json({ success: false, message: 'Linked shop not found.' });
    }

    shop.isAcceptingOrders = isAcceptingOrders;
    await shop.save();

    try {
      const io = require('../socket').getIO();
      if (io) {
        const townIdStr = (shop.town?._id || shop.town)?.toString();
        const shopIdStr = shop._id.toString();
        const payload = {
          shopId: shopIdStr,
          townId: townIdStr || null,
          isAcceptingOrders: shop.isAcceptingOrders !== false,
          isActive: shop.isActive !== false
        };
        if (townIdStr) {
          io.to(`town:${townIdStr}`).emit('shop:status_changed', payload);
          io.to(`town:${townIdStr}:public`).emit('shop:status_changed', payload);
        }
        io.to(`shop:${shopIdStr}`).emit('shop:status_changed', payload);
        io.to('admin:global').emit('shop:status_changed', payload);
      }
    } catch {}

    res.json({
      success: true,
      message: `Store is now ${isAcceptingOrders ? 'Open and accepting orders' : 'Closed for orders'}.`,
      data: {
        shopId: shop._id.toString(),
        isAcceptingOrders: shop.isAcceptingOrders !== false,
        isActive: shop.isActive !== false
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to update store status.' });
  }
});

/**
 * GET /api/shopkeeper/orders
 * Lists orders for the shopkeeper's shop with Today / Previous Days / Specific Date filtering.
 */
router.get('/orders', auth, allow('shopkeeper', 'shop_manager', 'super_admin'), async (req, res) => {
  try {
    const shopId = req.query.shopId && req.user.role !== 'shopkeeper'
      ? req.query.shopId
      : (req.user.shop?._id || req.user.shop);

    if (!shopId || !mongoose.Types.ObjectId.isValid(shopId)) {
      return res.status(400).json({ success: false, message: 'No shop is linked to this account.' });
    }

    const shopObjId = new mongoose.Types.ObjectId(shopId);
    const shopIdStr = shopObjId.toString();
    const baseFilter = {
      $or: [
        { shop: shopObjId },
        { shops: shopObjId },
        { 'items.shop': shopObjId }
      ]
    };

    const { range = 'today', date, status = 'all' } = req.query;
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 25));
    const skip = (page - 1) * limit;

    const todayBounds = getIstDayBounds();
    const listFilter = { ...baseFilter };

    if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
      const customBounds = getIstDayBounds(date);
      listFilter.createdAt = { $gte: customBounds.start, $lte: customBounds.end };
    } else if (range === 'today') {
      listFilter.createdAt = { $gte: todayBounds.start, $lte: todayBounds.end };
    } else if (range === 'previous') {
      listFilter.createdAt = { $lt: todayBounds.start };
    }

    if (status && status !== 'all') {
      listFilter.status = status;
    }

    const [orders, total, matchingForSummary, todayOrders, pendingCount, previousCount] = await Promise.all([
      Order.find(listFilter).sort({ createdAt: -1 }).skip(skip).limit(limit),
      Order.countDocuments(listFilter),
      Order.find(listFilter).select('status items shop shops totalAmount'),
      Order.find({ ...baseFilter, createdAt: { $gte: todayBounds.start, $lte: todayBounds.end } }),
      Order.countDocuments({ ...baseFilter, status: 'pending' }),
      Order.countDocuments({ ...baseFilter, createdAt: { $lt: todayBounds.start } })
    ]);

    const todayRevenue = Math.round(
      todayOrders
        .filter((o) => o.status !== 'cancelled')
        .reduce((acc, o) => acc + formatOrderForShopkeeper(o, shopIdStr).shopSubtotal, 0) * 100
    ) / 100;

    const selectedRevenue = Math.round(
      matchingForSummary
        .filter((o) => o.status !== 'cancelled')
        .reduce((acc, o) => acc + formatOrderForShopkeeper(o, shopIdStr).shopSubtotal, 0) * 100
    ) / 100;

    res.json({
      success: true,
      data: orders.map((o) => formatOrderForShopkeeper(o, shopIdStr)),
      summary: {
        todayCount: todayOrders.length,
        todayRevenue,
        selectedCount: total,
        selectedRevenue,
        pendingCount,
        previousCount
      },
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit))
      }
    });
  } catch (err) {
    console.error('[Shopkeeper Orders] Fetch error:', err);
    res.status(500).json({ success: false, message: 'Failed to load shopkeeper orders.' });
  }
});

/**
 * PATCH /api/shopkeeper/orders/:orderId/accept
 */
router.patch('/orders/:orderId/accept', auth, allow('shopkeeper', 'shop_manager', 'super_admin'), async (req, res) => {
  try {
    const { orderId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(400).json({ success: false, message: 'Invalid order ID format.' });
    }

    const shopId = req.user.shop?._id || req.user.shop;
    const shopIdStr = shopId ? shopId.toString() : null;
    const order = await Order.findById(orderId);
    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found.' });
    }

    if (req.user.role === 'shopkeeper') {
      const belongs =
        String(order.shop) === shopIdStr ||
        (Array.isArray(order.shops) && order.shops.some((s) => String(s) === shopIdStr)) ||
        (Array.isArray(order.items) && order.items.some((it) => String(it.shop) === shopIdStr));
      if (!belongs) {
        return res.status(403).json({ success: false, message: 'This order does not belong to your shop.' });
      }
    }

    if (order.payment?.method === 'UPI' && order.payment?.status !== 'paid') {
      return res.status(400).json({
        success: false,
        message: 'Cannot accept an unpaid UPI order. Payment verification is required first.'
      });
    }

    if (order.status !== 'pending') {
      return res.json({
        success: true,
        message: `Order is already in '${order.status}' status.`,
        data: formatOrderForShopkeeper(order, shopIdStr)
      });
    }

    const isPreReservedUpi = order.payment?.method === 'UPI' && Boolean(order.inventory?.reserved);
    if (!isPreReservedUpi && !order.inventory?.reserved) {
      const session = await mongoose.startSession();
      try {
        await session.withTransaction(async () => {
          const txOrder = await Order.findById(orderId).session(session);
          if (!txOrder || txOrder.status !== 'pending') {
            const err = new Error('Order is no longer pending.');
            err.code = 'INVALID_STATUS';
            throw err;
          }
          if (!txOrder.inventory?.reserved) {
            for (const item of txOrder.items || []) {
              const updated = await Product.findOneAndUpdate(
                { _id: item.product, isAvailable: true, stock: { $gte: item.quantity } },
                { $inc: { stock: -item.quantity } },
                { session, new: true }
              );
              if (!updated) {
                const err = new Error(`Insufficient stock for product '${item.name}'.`);
                err.code = 'INSUFFICIENT_STOCK';
                throw err;
              }
            }
            txOrder.inventory = txOrder.inventory || {};
            txOrder.inventory.reserved = true;
            txOrder.inventory.reservedAt = new Date();
          }
          txOrder.status = 'confirmed';
          txOrder.statusHistory.push({
            status: 'confirmed',
            at: new Date(),
            actor: req.user._id
          });
          await txOrder.save({ session });
        });
      } catch (txErr) {
        if (txErr.code === 'INSUFFICIENT_STOCK') {
          return res.status(409).json({ success: false, message: txErr.message });
        }
        if (txErr.message?.includes('Transaction numbers are only allowed') || txErr.message?.includes('replica set') || txErr.code === 20) {
          const decremented = [];
          try {
            for (const item of order.items || []) {
              const updated = await Product.findOneAndUpdate(
                { _id: item.product, isAvailable: true, stock: { $gte: item.quantity } },
                { $inc: { stock: -item.quantity } },
                { new: true }
              );
              if (!updated) {
                const err = new Error(`Insufficient stock for product '${item.name}'.`);
                err.code = 'INSUFFICIENT_STOCK';
                throw err;
              }
              decremented.push({ product: item.product, quantity: item.quantity });
            }
            order.inventory = order.inventory || {};
            order.inventory.reserved = true;
            order.inventory.reservedAt = new Date();
            order.status = 'confirmed';
            order.statusHistory.push({
              status: 'confirmed',
              at: new Date(),
              actor: req.user._id
            });
            await order.save();
          } catch (fallbackErr) {
            for (const d of decremented) {
              await Product.findByIdAndUpdate(d.product, { $inc: { stock: d.quantity } }).catch(() => {});
            }
            if (fallbackErr.code === 'INSUFFICIENT_STOCK') {
              return res.status(409).json({ success: false, message: fallbackErr.message });
            }
            throw fallbackErr;
          }
        } else {
          throw txErr;
        }
      } finally {
        await session.endSession().catch(() => {});
      }
      const freshOrder = await Order.findById(orderId);
      orderEvents.emitOrderConfirmed(freshOrder || order);
      return res.json({
        success: true,
        message: 'Order accepted successfully.',
        data: formatOrderForShopkeeper(freshOrder || order, shopIdStr)
      });
    }

    order.status = 'confirmed';
    order.statusHistory.push({
      status: 'confirmed',
      at: new Date(),
      actor: req.user._id
    });
    await order.save();

    orderEvents.emitOrderConfirmed(order);

    res.json({
      success: true,
      message: 'Order accepted successfully.',
      data: formatOrderForShopkeeper(order, shopIdStr)
    });
  } catch (err) {
    console.error('[Shopkeeper Orders] Accept error:', err);
    res.status(500).json({ success: false, message: 'Failed to accept order.' });
  }
});

/**
 * PATCH /api/shopkeeper/orders/:orderId/decline
 */
router.patch('/orders/:orderId/decline', auth, allow('shopkeeper', 'shop_manager', 'super_admin'), async (req, res) => {
  try {
    const { orderId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(400).json({ success: false, message: 'Invalid order ID format.' });
    }

    const shopId = req.user.shop?._id || req.user.shop;
    const shopIdStr = shopId ? shopId.toString() : null;
    const order = await Order.findById(orderId);
    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found.' });
    }

    if (req.user.role === 'shopkeeper') {
      const belongs =
        String(order.shop) === shopIdStr ||
        (Array.isArray(order.shops) && order.shops.some((s) => String(s) === shopIdStr)) ||
        (Array.isArray(order.items) && order.items.some((it) => String(it.shop) === shopIdStr));
      if (!belongs) {
        return res.status(403).json({ success: false, message: 'This order does not belong to your shop.' });
      }
    }

    if (order.status === 'cancelled') {
      return res.json({
        success: true,
        message: 'Order is already cancelled.',
        data: formatOrderForShopkeeper(order, shopIdStr)
      });
    }

    if (order.status !== 'pending') {
      return res.status(400).json({
        success: false,
        message: `Cannot decline order in '${order.status}' status.`
      });
    }

    const reason = typeof req.body?.reason === 'string' && req.body.reason.trim()
      ? req.body.reason.trim()
      : 'Declined by shopkeeper';

    const wasReserved = Boolean(order.inventory?.reserved) && !Boolean(order.inventory?.restored);
    order.status = 'cancelled';
    order.cancellationReason = reason;
    if (wasReserved) {
      order.inventory.restored = true;
    }
    order.statusHistory.push({
      status: 'cancelled',
      at: new Date(),
      actor: req.user._id
    });

    // Reverse coins if any were redeemed on this order
    if (typeof reverseOrderCoinsOnCancel === 'function') {
      await reverseOrderCoinsOnCancel(order, null).catch((err) => {
        console.warn('[Shopkeeper Decline] Coin reversal failed:', err.message);
      });
    }
    await order.save();

    // Restore reserved product stock ONLY when inventory was actually deducted
    if (wasReserved) {
      const restoreOps = (order.items || [])
        .filter((it) => it.product && mongoose.Types.ObjectId.isValid(it.product))
        .map((it) => ({
          updateOne: {
            filter: { _id: it.product },
            update: { $inc: { stock: Math.max(1, Number(it.quantity) || 1) } }
          }
        }));
      if (restoreOps.length > 0) {
        Product.bulkWrite(restoreOps).catch((err) => {
          console.warn('[Shopkeeper Decline] Stock restore failed:', err.message);
        });
      }
    }

    orderEvents.emitOrderCancelled(order);

    res.json({
      success: true,
      message: 'Order declined.',
      data: formatOrderForShopkeeper(order, shopIdStr)
    });
  } catch (err) {
    console.error('[Shopkeeper Orders] Decline error:', err);
    res.status(500).json({ success: false, message: 'Failed to decline order.' });
  }
});

module.exports = router;
