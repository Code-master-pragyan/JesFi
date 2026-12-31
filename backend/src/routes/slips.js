const router = require('express').Router();
const mongoose = require('mongoose');
const ShoppingSlip = require('../models/ShoppingSlip');
const Order = require('../models/Order');
const Product = require('../models/Product');
const Shop = require('../models/Shop');
const { auth, allow } = require('../middleware');
const notificationService = require('../services/notificationService');
const deliveryPricingService = require('../services/deliveryPricingService');
const orderEvents = require('../services/orderEvents');
const io = () => {
  try {
    return require('../socket').getIO();
  } catch (e) {
    return { emit: () => {}, to: () => ({ emit: () => {} }) };
  }
};

/**
 * Emits scoped slips:changed event strictly to authorized rooms:
 * - shop:${shopId} (authenticated Shop Manager for that shop)
 * - user:${customerId} (authenticated Customer who owns the slip)
 * - town:${townId} (Super Admin monitoring town operational room)
 *
 * Strictly prevents global broadcasts to root io instance (ISS-03).
 */
function emitScopedSlipChanged(slip, eventPayload) {
  try {
    const ioInstance = io();
    if (!ioInstance) return;

    // 1. Authoritative Shop Room
    if (slip.shop) {
      const shopIdStr = (slip.shop._id || slip.shop).toString();
      ioInstance.to(`shop:${shopIdStr}`).emit('slips:changed', eventPayload);
    }

    // 2. Authoritative Customer Room
    if (slip.customer) {
      const customerIdStr = (slip.customer._id || slip.customer).toString();
      ioInstance.to(`user:${customerIdStr}`).emit('slips:changed', eventPayload);
    }

    // 3. Authorized Town Operational Room (for Town Managers & Super Admin)
    if (slip.town) {
      const townIdStr = (slip.town._id || slip.town).toString();
      ioInstance.to(`town:${townIdStr}`).emit('slips:changed', eventPayload);
    }

    // 4. Super Admin Global Room
    ioInstance.to('admin:global').emit('slips:changed', eventPayload);
  } catch (err) {
    console.warn('[slips] Scoped event emission failed:', err.message);
  }
}

async function resolveManagerScope(user) {
  const Town = require('../models/Town');
  const managerShopId = user.shop?._id || user.shop || null;
  let managerTownId = user.town ? (user.town._id || user.town) : null;
  if (!managerTownId && managerShopId) {
    const dbShop = await Shop.findById(managerShopId).select('town');
    managerTownId = dbShop ? dbShop.town : null;
  }
  if (!managerTownId) {
    const townDoc = await Town.findOne({ manager: user._id });
    managerTownId = townDoc ? townDoc._id : null;
  }
  const townShops = managerTownId ? await Shop.find({ town: managerTownId }).select('_id') : [];
  const allowedShopIds = townShops.map((s) => s._id.toString());
  if (managerShopId) {
    const directId = managerShopId.toString();
    if (!allowedShopIds.includes(directId)) allowedShopIds.push(directId);
  }
  return { managerShopId, managerTownId, allowedShopIds };
}

function isSlipInManagerScope(slip, scope) {
  const isTownMatch =
    scope.managerTownId && slip.town && slip.town.toString() === scope.managerTownId.toString();
  const isShopMatch =
    slip.shop && scope.allowedShopIds.includes(slip.shop.toString());
  return Boolean(isTownMatch || isShopMatch);
}

/**
 * Sanitizes a shopping slip payload for Customer consumption.
 * Strictly strips internal wholesale prices, wholesale totals, and margins.
 */
function sanitizeSlipForCustomer(slip) {
  const s = slip.toObject ? slip.toObject() : slip;
  if (Array.isArray(s.quotedItems)) {
    s.quotedItems = s.quotedItems.map(item => ({
      product: item.product,
      name: item.name,
      price: item.retailPrice !== undefined ? item.retailPrice : item.price,
      quantity: item.quantity,
      unit: item.unit
    }));
  }
  return s;
}

// Customer uploads or submits a shopping slip
router.post('/', auth, allow('customer'), async (req, res) => {
  try {
    const { imageUrl, notes, deliveryAddress, shop, town } = req.body;
    if (!imageUrl) return res.status(400).json({ message: 'Slip image URL is required' });
    if (!deliveryAddress || !deliveryAddress.address || !Number.isFinite(deliveryAddress.lat) || !Number.isFinite(deliveryAddress.lng)) {
      return res.status(400).json({ message: 'Valid delivery address and GPS coordinates are required' });
    }

    const slipData = {
      customer: req.user._id,
      customerName: req.user.name,
      phone: req.user.phone,
      imageUrl,
      notes: notes || '',
      deliveryAddress,
      status: 'submitted'
    };

    let resolvedShopDoc = null;
    if (shop && mongoose.Types.ObjectId.isValid(shop)) {
      const targetShop = await Shop.findById(shop);
      if (!targetShop || targetShop.isActive === false) {
        return res.status(400).json({ message: 'Selected shop is currently inactive.' });
      }
      if (targetShop.isAcceptingOrders === false) {
        return res.status(400).json({ message: 'Selected shop is temporarily closed and not accepting new slips or orders.' });
      }
      resolvedShopDoc = targetShop;
      slipData.shop = targetShop._id;
      // Authoritatively resolve town from the selected fulfilling store
      if (targetShop.town) {
        slipData.town = targetShop.town;
      }
    }
    if (!slipData.town && town && mongoose.Types.ObjectId.isValid(town)) {
      slipData.town = town;
    }

    const slip = await ShoppingSlip.create(slipData);
    await slip.populate('shop', 'name category address phone location');
    await slip.populate('town', 'name district');

    notificationService.createNotification({
      recipient: req.user._id,
      type: 'slip',
      event: 'slip_submitted',
      title: 'Shopping Slip Submitted',
      message: `Your shopping slip #${slip._id.toString().slice(-6)} was received. The store manager will review it shortly.`,
      data: { slipId: slip._id, type: 'slip' },
      eventId: `slip_${slip._id.toString()}_submitted`
    }).catch(e => console.warn('[slips] notification failed:', e.message));

    // Notify town/shop managers via Web Push
    orderEvents.notifyManagersWebPush(
      {
        shop: slip.shop?._id || slip.shop,
        shops: slip.shop ? [slip.shop?._id || slip.shop] : [],
        town: slip.town?._id || slip.town
      },
      {
        title: `📝 New Shopping Slip #${slip._id.toString().slice(-6).toUpperCase()}`,
        body: `${req.user.name} · ${resolvedShopDoc?.name || slip.shop?.name || 'Store'} · ${deliveryAddress.address}`,
        orderId: slip._id.toString(),
        url: `/shop/slips?highlight=${slip._id.toString()}`,
        tag: `jesfi-slip-${slip._id.toString()}`
      }
    );

    // Persist in-app notifications for the town's manager(s) (non-blocking)
    (async () => {
      const User = require('../models/User');
      const Town = require('../models/Town');
      const slipTownId = slip.town?._id || slip.town;
      const slipShopId = slip.shop?._id || slip.shop;
      const orConditions = [];
      if (slipTownId && mongoose.Types.ObjectId.isValid(slipTownId)) {
        orConditions.push({ town: slipTownId });
        const townDoc = await Town.findById(slipTownId).select('manager').lean();
        if (townDoc?.manager && mongoose.Types.ObjectId.isValid(townDoc.manager)) {
          orConditions.push({ _id: townDoc.manager });
        }
      }
      if (slipShopId && mongoose.Types.ObjectId.isValid(slipShopId)) {
        orConditions.push({ shop: slipShopId });
      }
      if (orConditions.length === 0) return;

      const managers = await User.find({
        role: 'shop_manager',
        isActive: true,
        $or: orConditions
      }).select('_id').lean();

      await Promise.all(
        managers.map((m) =>
          notificationService.createNotification({
            recipient: m._id,
            type: 'slip',
            event: 'slip_submitted_manager',
            title: `New Shopping Slip #${slip._id.toString().slice(-6).toUpperCase()}`,
            message: `${req.user.name} submitted a shopping slip for ${resolvedShopDoc?.name || slip.shop?.name || 'a store'} (${deliveryAddress.address}).`,
            data: { slipId: slip._id, shopId: slipShopId, townId: slipTownId, type: 'slip' },
            eventId: `slip_${slip._id.toString()}_manager_${m._id.toString()}`
          })
        )
      );
    })().catch((e) => console.warn('[slips] manager notification failed:', e.message));

    emitScopedSlipChanged(slip, {
      slipId: slip._id,
      event: 'submitted',
      status: 'submitted',
      shopId: slip.shop?._id || slip.shop,
      townId: slip.town?._id || slip.town,
      customerName: slip.customerName,
      shopName: resolvedShopDoc?.name || slip.shop?.name || '',
      address: slip.deliveryAddress?.address || ''
    });
    res.status(201).json(slip);
  } catch (err) {
    res.status(500).json({ message: err.message || 'Failed to submit shopping slip' });
  }
});

// Customer gets their own shopping slips
router.get('/mine', auth, allow('customer'), async (req, res) => {
  try {
    const slips = await ShoppingSlip.find({ customer: req.user._id })
      .populate('shop', 'name category address phone location')
      .populate('town', 'name district')
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();
    res.json(slips.map(sanitizeSlipForCustomer));
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Customer, Shop Manager, or Admin gets a single shopping slip by ID
router.get('/:id', auth, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: 'Invalid shopping slip ID' });
    }

    let filter = { _id: req.params.id };

    if (req.user.role === 'customer') {
      filter.customer = req.user._id;
    } else if (req.user.role === 'shop_manager') {
      const Town = require('../models/Town');
      let managerTownId = req.user.town ? (req.user.town._id || req.user.town) : null;
      if (!managerTownId && req.user.shop) {
        const dbShop = await Shop.findById(req.user.shop._id || req.user.shop).select('town');
        managerTownId = dbShop ? dbShop.town : null;
      }
      if (!managerTownId) {
        const townDoc = await Town.findOne({ manager: req.user._id });
        managerTownId = townDoc ? townDoc._id : null;
      }

      const townShops = managerTownId ? await Shop.find({ town: managerTownId }).select('_id') : [];
      const allowedShopIds = townShops.map(s => s._id.toString());
      if (req.user.shop) {
        const directId = (req.user.shop._id || req.user.shop).toString();
        if (!allowedShopIds.includes(directId)) allowedShopIds.push(directId);
      }

      const targetSlip = await ShoppingSlip.findById(req.params.id);
      if (!targetSlip) return res.status(404).json({ message: 'Shopping slip not found' });

      const isTownMatch = managerTownId && targetSlip.town && targetSlip.town.toString() === managerTownId.toString();
      const isShopMatch = targetSlip.shop && allowedShopIds.includes(targetSlip.shop.toString());

      if (!isTownMatch && !isShopMatch) {
        return res.status(403).json({ message: 'Access denied: Shopping slip does not belong to your assigned town or shops.' });
      }
      filter = { _id: targetSlip._id };
    } else if (req.user.role !== 'super_admin') {
      return res.status(403).json({ message: 'Unauthorized role access.' });
    }

    const slip = await ShoppingSlip.findOne(filter)
      .populate('shop', 'name category address phone location')
      .populate('town', 'name district')
      .populate('customer', 'name phone email')
      .populate('orderId', 'status totalAmount deliveryFee subtotal items');

    if (!slip) return res.status(404).json({ message: 'Shopping slip not found' });
    res.json(req.user.role === 'customer' ? sanitizeSlipForCustomer(slip) : slip);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// List slips with role-based scoping and status aggregation:
// - shop_manager: scoped to manager's assigned town and its shops
// - super_admin: platform-wide (with optional ?shopId or ?townId filter)
router.get('/', auth, allow('super_admin', 'shop_manager'), async (req, res) => {
  try {
    const filter = {};
    let shopManagerMatch = null;

    if (req.user.role === 'shop_manager') {
      const managerShopId = req.user.shop?._id || req.user.shop;
      const Town = require('../models/Town');
      let managerTownId = req.user.town ? (req.user.town._id || req.user.town) : null;
      if (!managerTownId && req.user.shop) {
        const dbShop = await Shop.findById(req.user.shop._id || req.user.shop).select('town');
        managerTownId = dbShop ? dbShop.town : null;
      }
      if (!managerTownId) {
        const townDoc = await Town.findOne({ manager: req.user._id });
        managerTownId = townDoc ? townDoc._id : null;
      }

      const townShops = managerTownId ? await Shop.find({ town: managerTownId }).select('_id') : [];
      const allowedShopIds = townShops.map(s => s._id.toString());
      if (managerShopId) {
        const directId = managerShopId.toString();
        if (!allowedShopIds.includes(directId)) allowedShopIds.push(directId);
      }

      if (!managerTownId && allowedShopIds.length === 0) {
        return res.status(403).json({ message: 'Access denied: Location manager has no assigned town or shops.' });
      }

      if (req.query.shopId) {
        if (!allowedShopIds.includes(req.query.shopId.toString())) {
          return res.status(403).json({ message: 'Access denied: Target shop does not belong to your assigned town.' });
        }
        filter.shop = req.query.shopId;
        shopManagerMatch = { shop: new mongoose.Types.ObjectId(req.query.shopId) };
      } else if (managerTownId || allowedShopIds.length > 1) {
        const orConditions = [];
        if (managerTownId) orConditions.push({ town: managerTownId });
        if (allowedShopIds.length > 0) orConditions.push({ shop: { $in: allowedShopIds.map(id => new mongoose.Types.ObjectId(id)) } });
        filter.$or = orConditions;
        shopManagerMatch = { $or: orConditions };
      } else {
        filter.shop = managerShopId;
        shopManagerMatch = { shop: new mongoose.Types.ObjectId(managerShopId) };
      }
    } else if (req.user.role === 'super_admin' && req.query.shopId) {
      if (mongoose.Types.ObjectId.isValid(req.query.shopId)) {
        filter.shop = req.query.shopId;
      }
    }

    if (req.query.status && req.query.status !== 'all') {
      filter.status = req.query.status;
    }

    if (req.query.search && String(req.query.search).trim()) {
      const q = String(req.query.search).trim();
      const conditions = [
        { customerName: { $regex: q, $options: 'i' } },
        { phone: { $regex: q, $options: 'i' } }
      ];
      if (mongoose.Types.ObjectId.isValid(q)) {
        conditions.push({ _id: new mongoose.Types.ObjectId(q) });
      }
      if (filter.$or) {
        filter.$and = [{ $or: filter.$or }, { $or: conditions }];
        delete filter.$or;
      } else {
        filter.$or = conditions;
      }
    }

    const [slips, statusCounts] = await Promise.all([
      ShoppingSlip.find(filter)
        .sort({ createdAt: -1 })
        .populate('customer', 'name phone email')
        .populate('shop', 'name category address phone location')
        .populate('town', 'name district')
        .populate('orderId', 'status totalAmount deliveryFee'),
      ShoppingSlip.aggregate([
        { $match: shopManagerMatch || (req.user.role === 'shop_manager' ? { shop: new mongoose.Types.ObjectId(req.user.shop?._id || req.user.shop) } : {}) },
        { $group: { _id: '$status', count: { $sum: 1 } } }
      ])
    ]);

    const summary = {
      total: 0,
      submitted: 0,
      reviewing: 0,
      quoted: 0,
      accepted: 0,
      rejected: 0,
      converted: 0
    };

    statusCounts.forEach(sc => {
      if (summary[sc._id] !== undefined) {
        summary[sc._id] = sc.count;
      }
      summary.total += sc.count;
    });

    res.json({
      success: true,
      data: slips,
      summary
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Shop Manager or Super Admin sends/edits an itemized quotation for the slip
router.patch('/:id/quote', auth, allow('super_admin', 'shop_manager'), async (req, res) => {
  try {
    const { quotedItems, operatorNotes } = req.body;
    if (!Array.isArray(quotedItems) || !quotedItems.length) {
      return res.status(400).json({ message: 'At least one quoted product item is required.' });
    }

    const slip = await ShoppingSlip.findById(req.params.id);
    if (!slip) return res.status(404).json({ message: 'Shopping slip not found.' });

    // Tenancy Check: Shop Manager must own the slip's assigned shop or town
    if (req.user.role === 'shop_manager') {
      const managerShopId = req.user.shop?._id || req.user.shop;
      const Town = require('../models/Town');
      let managerTownId = req.user.town ? (req.user.town._id || req.user.town) : null;
      if (!managerTownId && req.user.shop) {
        const dbShop = await Shop.findById(req.user.shop._id || req.user.shop).select('town');
        managerTownId = dbShop ? dbShop.town : null;
      }
      if (!managerTownId) {
        const townDoc = await Town.findOne({ manager: req.user._id });
        managerTownId = townDoc ? townDoc._id : null;
      }

      const townShops = managerTownId ? await Shop.find({ town: managerTownId }).select('_id') : [];
      const allowedShopIds = townShops.map(s => s._id.toString());
      if (managerShopId) {
        const directId = (managerShopId._id || managerShopId).toString();
        if (!allowedShopIds.includes(directId)) allowedShopIds.push(directId);
      }

      const isTownMatch = managerTownId && slip.town && slip.town.toString() === managerTownId.toString();
      const isShopMatch = slip.shop && allowedShopIds.includes(slip.shop.toString());

      if (slip.shop.toString() !== managerShopId.toString() && !isTownMatch && !isShopMatch) {
        return res.status(403).json({ message: 'Access denied: You can only quote shopping slips assigned to your shop.' });
      }
    }

    // Status transition check: Can only quote if status is 'submitted', 'reviewing', or already 'quoted'
    if (!['submitted', 'reviewing', 'quoted'].includes(slip.status)) {
      return res.status(400).json({
        message: `Cannot edit quotation for slip in '${slip.status}' status.`
      });
    }

    let subtotal = 0;
    const items = [];
    for (const item of quotedItems) {
      const retail = Number(item.retailPrice !== undefined ? item.retailPrice : item.price);
      const wholesale = item.wholesalePrice !== undefined
        ? Number(item.wholesalePrice)
        : (item.costPrice !== undefined ? Number(item.costPrice) : retail);
      const qty = Math.max(1, parseInt(item.quantity) || 1);

      if (!item.name || typeof item.name !== 'string' || !item.name.trim()) {
        return res.status(400).json({ message: 'Each item must have a valid non-empty name.' });
      }
      if (isNaN(retail) || retail < 0) {
        return res.status(400).json({ message: 'Each item must have a valid non-negative retail price.' });
      }
      if (isNaN(wholesale) || wholesale < 0) {
        return res.status(400).json({ message: 'Each item must have a valid non-negative wholesale price.' });
      }
      if (retail < wholesale) {
        return res.status(400).json({ message: `Retail price for '${item.name}' cannot be less than wholesale price.` });
      }

      // Backend recalculates exact line totals with proper rounding
      const roundedRetail = Math.round(retail * 100) / 100;
      const roundedWholesale = Math.round(wholesale * 100) / 100;
      const retailTotal = Math.round(roundedRetail * qty * 100) / 100;
      const wholesaleTotal = Math.round(roundedWholesale * qty * 100) / 100;
      const lineMargin = Math.round((retailTotal - wholesaleTotal) * 100) / 100;

      subtotal += retailTotal;

      items.push({
        product: (item.product && mongoose.Types.ObjectId.isValid(item.product)) ? item.product : null,
        name: item.name.trim(),
        retailPrice: roundedRetail,
        wholesalePrice: roundedWholesale,
        retailTotal,
        wholesaleTotal,
        lineMargin,
        price: roundedRetail,
        quantity: qty,
        unit: (item.unit && String(item.unit).trim()) ? String(item.unit).trim() : '1 unit'
      });
    }

    subtotal = Math.round(subtotal * 100) / 100;

    // Authoritative road-distance delivery fee calculation (Google Routes Essentials / Haversine fallback)
    let feeResult;
    try {
      const populatedShop = await Shop.findById(slip.shop).select('location category');
      const shopLoc = populatedShop ? populatedShop.location : null;
      feeResult = await deliveryPricingService.calculateDeliveryFee(shopLoc, slip.deliveryAddress, {
        category: populatedShop?.category
      });
    } catch (feeErr) {
      return res.status(feeErr.status || 503).json({
        code: feeErr.code || 'ROUTING_SERVICE_UNAVAILABLE',
        message: feeErr.message || 'Road routing service unavailable. Cannot calculate quotation delivery fee.'
      });
    }
    const deliveryFee = Math.round(feeResult.deliveryFee);
    const totalQuotedAmount = Math.round(subtotal + deliveryFee);

    slip.quotedItems = items;
    slip.subtotal = subtotal;
    slip.deliveryDistanceKm = feeResult.distanceKm;
    slip.deliveryRatePerKm = feeResult.ratePerKm;
    slip.deliveryFee = deliveryFee;
    slip.totalQuotedAmount = totalQuotedAmount;
    slip.operatorNotes = (operatorNotes || '').trim();
    slip.status = 'quoted';

    await slip.save();
    await slip.populate('shop', 'name category address phone location');
    await slip.populate('town', 'name district');

    notificationService.createNotification({
      recipient: slip.customer,
      type: 'slip',
      event: 'slip_quoted',
      title: 'Quotation Ready for Review',
      message: `Quotation of ₹${slip.totalQuotedAmount} is ready for your shopping slip #${slip._id.toString().slice(-6)}. Tap to review and accept.`,
      data: { slipId: slip._id, type: 'slip' },
      eventId: `slip_${slip._id.toString()}_quoted`
    }).catch(e => console.warn('[slips] notification failed:', e.message));

    // ISS-03: Emit strictly to scoped rooms (shop, customer, town) without global broadcast
    const eventPayload = {
      slipId: slip._id,
      event: 'quoted',
      status: 'quoted',
      totalQuotedAmount: slip.totalQuotedAmount,
      subtotal: slip.subtotal,
      deliveryFee: slip.deliveryFee,
      itemsCount: slip.quotedItems.length,
      shopId: slip.shop?._id || slip.shop
    };

    emitScopedSlipChanged(slip, eventPayload);

    res.json({
      success: true,
      message: 'Quotation submitted successfully.',
      data: slip
    });
  } catch (err) {
    res.status(500).json({ message: err.message || 'Failed to submit quotation' });
  }
});

// Customer accepts the quotation -> Converts to live Order
router.post('/:id/accept', auth, allow('customer'), async (req, res) => {
  const session = await mongoose.startSession();
  try {
    let orderCreated;
    let slip;
    let targetShopId;
    let targetTownId;
    await session.withTransaction(async () => {
      slip = await ShoppingSlip.findOne({ _id: req.params.id, customer: req.user._id }).session(session);
      if (!slip) throw new Error('Shopping slip not found');
      if (slip.status !== 'quoted') throw new Error('Slip is not in a ready quotation status');

      // Resolve target shop and town
      targetShopId = slip.shop;
      targetTownId = slip.town;

      if (!targetShopId) {
        const defaultShop = await Shop.findOne({ isActive: true, isAcceptingOrders: { $ne: false } }).session(session);
        if (!defaultShop) throw new Error('No active merchant shop available for slip conversion');
        targetShopId = defaultShop._id;
        targetTownId = defaultShop.town;
      }

      // Authoritative Availability Check: Shop must be active and accepting orders
      const targetShop = await Shop.findById(targetShopId).session(session);
      if (!targetShop || targetShop.isActive === false) {
        throw new Error('This shop is currently inactive and cannot accept orders.');
      }
      if (targetShop.isAcceptingOrders === false) {
        throw new Error('This shop is temporarily closed and not accepting new orders at the moment. Please try again later.');
      }
      targetTownId = targetShop.town || targetTownId;

      // Map quoted items to canonical Order lines preserving immutable agreed prices
      const orderItems = [];
      let totalWholesale = 0;

      for (const item of slip.quotedItems) {
        let pId = item.product;
        const retailUnitPrice = item.retailPrice !== undefined ? item.retailPrice : item.price;
        const wholesaleUnitPrice = item.wholesalePrice !== undefined
          ? item.wholesalePrice
          : (item.costPrice !== undefined ? item.costPrice : retailUnitPrice);
        const qty = item.quantity || 1;
        const retailTotal = Math.round(retailUnitPrice * qty * 100) / 100;
        const wholesaleTotal = Math.round(wholesaleUnitPrice * qty * 100) / 100;
        const lineMargin = Math.round((retailTotal - wholesaleTotal) * 100) / 100;

        totalWholesale += wholesaleTotal;

        if (!pId) {
          let existingProduct = await Product.findOne({ shop: targetShopId, name: item.name }).session(session);
          if (!existingProduct) {
            const [createdP] = await Product.create([{
              shop: targetShopId,
              town: targetTownId,
              name: item.name,
              category: 'Grocery',
              retailPrice: retailUnitPrice,
              wholesalePrice: wholesaleUnitPrice,
              price: retailUnitPrice,
              costPrice: wholesaleUnitPrice,
              stock: 999,
              isAvailable: true,
              catalogSource: 'shopping_slip_internal',
              unit: item.unit || '1 unit'
            }], { session });
            existingProduct = createdP;
          }
          pId = existingProduct._id;
        }

        orderItems.push({
          product: pId,
          name: item.name,
          wholesalePrice: wholesaleUnitPrice,
          retailPrice: retailUnitPrice,
          wholesaleTotal,
          retailTotal,
          lineMargin,
          price: retailUnitPrice,
          costPrice: wholesaleUnitPrice,
          quantity: qty,
          image: ''
        });
      }

      totalWholesale = Math.round(totalWholesale * 100) / 100;
      const totalProductMargin = Math.round((slip.subtotal - totalWholesale) * 100) / 100;

      const [newOrder] = await Order.create([{
        customer: req.user._id,
        customerName: req.user.name,
        phone: req.user.phone,
        address: slip.deliveryAddress.address,
        deliveryLocation: {
          lat: slip.deliveryAddress.lat,
          lng: slip.deliveryAddress.lng
        },
        instructions: slip.notes ? `Shopping slip order. Note: ${slip.notes}` : 'Shopping slip order',
        shop: targetShopId,
        town: targetTownId,
        items: orderItems,
        subtotal: slip.subtotal,
        deliveryDistanceKm: slip.deliveryDistanceKm || 0,
        deliveryRatePerKm: slip.deliveryRatePerKm || 8,
        deliveryFee: slip.deliveryFee,
        totalAmount: slip.totalQuotedAmount,
        status: 'pending',
        statusHistory: [{
          status: 'pending',
          at: new Date(),
          actor: req.user._id
        }],
        financials: {
          totalRetailValue: slip.subtotal,
          totalWholesaleValue: totalWholesale,
          totalProductMargin,
          platformCommissionRate: 0,
          platformCommissionAmount: totalProductMargin,
          shopPayoutAmount: totalWholesale,
          riderPayoutAmount: 0, // Stage 6.2.7A: Kept strictly separate; customer delivery fee != rider payout
          riderPayoutStatus: 'pending_policy',
          platformNetProfit: totalProductMargin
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
      }], { session });

      slip.status = 'converted';
      slip.orderId = newOrder._id;
      await slip.save({ session });
      orderCreated = newOrder;
    });

    notificationService.createNotification({
      recipient: req.user._id,
      type: 'slip',
      event: 'slip_converted',
      title: 'Shopping Slip Converted to Order',
      message: `Your shopping slip #${req.params.id.slice(-6)} has been converted into order #${orderCreated._id.toString().slice(-6)}!`,
      data: { slipId: req.params.id, orderId: orderCreated._id, type: 'slip' },
      eventId: `slip_${req.params.id}_converted`
    }).catch(e => console.warn('[slips] notification failed:', e.message));

    // ISS-03: Emit converted event strictly to authorized rooms
    emitScopedSlipChanged(slip, {
      slipId: req.params.id,
      event: 'converted',
      status: 'converted',
      orderId: orderCreated._id,
      shopId: targetShopId
    });

    const orderPayload = { orderId: orderCreated._id, shopId: targetShopId };
    const ioInstance = io();
    if (targetShopId) ioInstance.to(`shop:${targetShopId.toString()}`).emit('orders:changed', orderPayload);
    if (targetTownId) ioInstance.to(`town:${targetTownId.toString()}`).emit('orders:changed', orderPayload);
    res.json({ message: 'Quotation accepted and order placed successfully', order: orderCreated });
  } catch (err) {
    res.status(400).json({ message: err.message || 'Failed to accept quotation' });
  } finally {
    await session.endSession();
  }
});

// Manager / Super Admin directly confirms a Shopping Slip into a live confirmed Order
// (No OCR required — converts slip directly to confirmed Order so Rider & Map flow work identically)
router.post('/:id/confirm', auth, allow('super_admin', 'shop_manager'), async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid shopping slip ID.' });
    }

    const slip = await ShoppingSlip.findById(req.params.id);
    if (!slip) {
      return res.status(404).json({ success: false, message: 'Shopping slip not found.' });
    }

    if (req.user.role === 'shop_manager') {
      const scope = await resolveManagerScope(req.user);
      if (!isSlipInManagerScope(slip, scope)) {
        return res.status(403).json({
          success: false,
          message: 'Access denied: Shopping slip does not belong to your assigned town or shops.'
        });
      }
    }

    if (!['submitted', 'reviewing', 'quoted'].includes(slip.status)) {
      return res.status(400).json({
        success: false,
        message: `Cannot confirm slip in '${slip.status}' status.`
      });
    }

    const targetShop = slip.shop
      ? await Shop.findById(slip.shop)
      : await Shop.findOne({ isActive: true, isAcceptingOrders: { $ne: false } });
    if (!targetShop || targetShop.isActive === false) {
      return res.status(400).json({ success: false, message: 'Fulfilling store is currently inactive.' });
    }

    const targetTownId = targetShop.town || slip.town;
    const rawItemsAmount = Number(req.body?.itemsTotal);
    const itemsSubtotal = Number.isFinite(rawItemsAmount) && rawItemsAmount >= 0
      ? Math.round(rawItemsAmount * 100) / 100
      : (Number(slip.subtotal) || 0);

    let feeResult = { distanceKm: 0, ratePerKm: 8, deliveryFee: 0 };
    try {
      feeResult = await deliveryPricingService.calculateDeliveryFee(targetShop.location, slip.deliveryAddress);
    } catch (feeErr) {
      console.warn('[slips/:id/confirm] Delivery fee fallback:', feeErr.message);
    }
    const deliveryFee = Math.round(Number(feeResult.deliveryFee) || 0);
    const totalAmount = Math.round(itemsSubtotal + deliveryFee);

    let placeholderProduct = await Product.findOne({
      shop: targetShop._id,
      name: 'Shopping Slip Order',
      catalogSource: 'shopping_slip_internal'
    });
    if (!placeholderProduct) {
      placeholderProduct = await Product.create({
        shop: targetShop._id,
        town: targetTownId,
        name: 'Shopping Slip Order',
        category: targetShop.category || 'Grocery',
        retailPrice: itemsSubtotal,
        wholesalePrice: itemsSubtotal,
        price: itemsSubtotal,
        costPrice: itemsSubtotal,
        stock: 999,
        isAvailable: true,
        catalogSource: 'shopping_slip_internal',
        unit: '1 slip',
        images: slip.imageUrl ? [slip.imageUrl] : []
      });
    }

    const itemTitle = (req.body?.itemsSummary && String(req.body.itemsSummary).trim())
      ? String(req.body.itemsSummary).trim()
      : 'Shopping Slip Items';
    const noteText = (req.body?.operatorNotes && String(req.body.operatorNotes).trim())
      ? String(req.body.operatorNotes).trim()
      : (slip.notes ? `Shopping slip order. Note: ${slip.notes}` : 'Shopping slip order');

    const newOrder = await Order.create({
      customer: slip.customer,
      customerName: slip.customerName,
      phone: slip.phone,
      address: slip.deliveryAddress.address,
      deliveryLocation: {
        lat: slip.deliveryAddress.lat,
        lng: slip.deliveryAddress.lng
      },
      instructions: noteText,
      shop: targetShop._id,
      shops: [targetShop._id],
      town: targetTownId,
      items: [{
        product: placeholderProduct._id,
        shop: targetShop._id,
        shopName: targetShop.name || '',
        name: itemTitle,
        unit: '1 slip',
        wholesalePrice: itemsSubtotal,
        retailPrice: itemsSubtotal,
        wholesaleTotal: itemsSubtotal,
        retailTotal: itemsSubtotal,
        lineMargin: 0,
        price: itemsSubtotal,
        costPrice: itemsSubtotal,
        quantity: 1,
        image: slip.imageUrl || '',
        imageUrl: slip.imageUrl || ''
      }],
      subtotal: itemsSubtotal,
      deliveryDistanceKm: feeResult.distanceKm || 0,
      deliveryRatePerKm: feeResult.ratePerKm || 8,
      deliveryFee,
      totalAmount,
      status: 'confirmed',
      statusHistory: [
        { status: 'pending', at: slip.createdAt || new Date(), actor: slip.customer },
        { status: 'confirmed', at: new Date(), actor: req.user._id }
      ],
      financials: {
        totalRetailValue: itemsSubtotal,
        totalWholesaleValue: itemsSubtotal,
        totalProductMargin: 0,
        platformCommissionRate: 0,
        platformCommissionAmount: 0,
        shopPayoutAmount: itemsSubtotal,
        riderPayoutAmount: 0,
        riderPayoutStatus: 'pending_policy',
        platformNetProfit: 0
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
    });

    slip.status = 'converted';
    slip.orderId = newOrder._id;
    slip.subtotal = itemsSubtotal;
    slip.deliveryDistanceKm = feeResult.distanceKm || 0;
    slip.deliveryRatePerKm = feeResult.ratePerKm || 8;
    slip.deliveryFee = deliveryFee;
    slip.totalQuotedAmount = totalAmount;
    if (req.body?.operatorNotes) slip.operatorNotes = String(req.body.operatorNotes).trim();
    await slip.save();

    await newOrder.populate('shop', 'name category address phone location');
    await newOrder.populate('shops', 'name category address phone location');
    await newOrder.populate('town', 'name district');

    orderEvents.emitOrderConfirmed(newOrder);
    emitScopedSlipChanged(slip, {
      slipId: slip._id,
      event: 'converted',
      status: 'converted',
      orderId: newOrder._id,
      shopId: targetShop._id,
      townId: targetTownId
    });

    const ioInstance = io();
    const orderPayload = { orderId: newOrder._id, shopId: targetShop._id, townId: targetTownId };
    ioInstance.to(`shop:${targetShop._id.toString()}`).emit('orders:changed', orderPayload);
    if (targetTownId) ioInstance.to(`town:${targetTownId.toString()}`).emit('orders:changed', orderPayload);
    ioInstance.to('admin:global').emit('orders:changed', orderPayload);

    await slip.populate('shop', 'name category address phone location');
    await slip.populate('town', 'name district');
    await slip.populate('orderId', 'status totalAmount deliveryFee subtotal items');

    res.json({
      success: true,
      message: 'Shopping slip confirmed and converted to a live order.',
      data: slip,
      order: newOrder
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message || 'Failed to confirm shopping slip.' });
  }
});

// Manager, Admin, or Customer cancels a shopping slip
router.patch('/:id/cancel', auth, allow('customer', 'shop_manager', 'super_admin'), async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid shopping slip ID.' });
    }

    const slip = await ShoppingSlip.findById(req.params.id);
    if (!slip) {
      return res.status(404).json({ success: false, message: 'Shopping slip not found.' });
    }

    if (req.user.role === 'customer') {
      if (!slip.customer || slip.customer.toString() !== req.user._id.toString()) {
        return res.status(403).json({ success: false, message: 'Access denied.' });
      }
    } else if (req.user.role === 'shop_manager') {
      const scope = await resolveManagerScope(req.user);
      if (!isSlipInManagerScope(slip, scope)) {
        return res.status(403).json({
          success: false,
          message: 'Access denied: Shopping slip does not belong to your assigned town or shops.'
        });
      }
    }

    if (slip.status === 'converted') {
      return res.status(400).json({
        success: false,
        message: 'Slip is already converted into an order. Please cancel the order from Orders.'
      });
    }

    const reason = (req.body?.reason && String(req.body.reason).trim()) ||
      (req.user.role === 'customer' ? 'Cancelled by customer' : 'Cancelled by store manager');
    slip.status = 'rejected';
    slip.operatorNotes = reason;
    await slip.save();

    if (req.user.role === 'customer') {
      orderEvents.notifyManagersWebPush(
        {
          shop: slip.shop,
          shops: slip.shop ? [slip.shop] : [],
          town: slip.town
        },
        {
          title: `❌ Slip #${slip._id.toString().slice(-6).toUpperCase()} Cancelled`,
          body: `${slip.customerName || 'Customer'} cancelled their shopping slip · ${reason}`,
          orderId: slip._id.toString(),
          url: `/shop/slips?highlight=${slip._id.toString()}`,
          tag: `jesfi-slip-cancel-${slip._id.toString()}`
        }
      );
    } else if (slip.customer) {
      notificationService.createNotification({
        recipient: slip.customer,
        type: 'slip',
        event: 'slip_rejected',
        title: 'Shopping Slip Cancelled',
        message: `Your shopping slip #${slip._id.toString().slice(-6)} was cancelled. ${reason}`,
        data: { slipId: slip._id, type: 'slip' },
        eventId: `slip_${slip._id.toString()}_cancelled`,
        pushOptions: { priority: 'high', data: { slipId: slip._id.toString(), screen: 'SlipDetails' } }
      }).catch((e) => console.warn('[slips] cancel notification failed:', e.message));
    }

    emitScopedSlipChanged(slip, {
      slipId: slip._id,
      event: 'cancelled',
      status: 'rejected',
      reason,
      shopId: slip.shop?._id || slip.shop,
      townId: slip.town?._id || slip.town
    });

    res.json({
      success: true,
      message: 'Shopping slip cancelled successfully.',
      data: slip
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message || 'Failed to cancel shopping slip.' });
  }
});

// Customer rejects the quotation
router.patch('/:id/reject', auth, allow('customer'), async (req, res) => {
  try {
    const slip = await ShoppingSlip.findOne({ _id: req.params.id, customer: req.user._id });
    if (!slip) return res.status(404).json({ message: 'Shopping slip not found' });
    slip.status = 'rejected';
    await slip.save();

    notificationService.createNotification({
      recipient: req.user._id,
      type: 'slip',
      event: 'slip_rejected',
      title: 'Shopping Slip Quotation Declined',
      message: `You declined the quotation for shopping slip #${slip._id.toString().slice(-6)}.`,
      data: { slipId: slip._id, type: 'slip' },
      eventId: `slip_${slip._id.toString()}_rejected`
    }).catch(e => console.warn('[slips] notification failed:', e.message));

    // ISS-03: Emit rejected event strictly to authorized rooms
    emitScopedSlipChanged(slip, {
      slipId: slip._id,
      event: 'rejected',
      status: 'rejected',
      shopId: slip.shop?._id || slip.shop
    });
    res.json({ message: 'Quotation rejected', slip });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;

