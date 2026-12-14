const router = require('express').Router();
const mongoose = require('mongoose');
const Shop = require('../models/Shop');
const Town = require('../models/Town');
const Order = require('../models/Order');
const Product = require('../models/Product');
const ShoppingSlip = require('../models/ShoppingSlip');
const { auth, allow } = require('../middleware');
const { isValidCoordinate, calculateDistanceKm } = require('../utils/geo');
const { geocodeAddress } = require('../services/geocodingService');
const { isMapplsConfigured, getRoadDistanceKm } = require('../services/deliveryPricingService');
const { syncShopkeeperForShop } = require('../services/shopkeeperAccountService');

/**
 * Format a sanitized Shop payload for customer discovery.
 * Never exposes sensitive merchant fields (commissionRate, manager, credentials).
 */
function sanitizeShop(shop, distanceKm = null) {
  const resolvedImage = shop.image || shop.logo || '';
  const result = {
    id: shop._id || shop.id,
    name: shop.name,
    category: shop.category,
    address: shop.address,
    phone: shop.phone,
    description: shop.description || '',
    logo: resolvedImage,
    image: resolvedImage,
    imageUrl: resolvedImage,
    isActive: shop.isActive !== undefined ? shop.isActive : true,
    isAcceptingOrders: shop.isAcceptingOrders !== undefined ? shop.isAcceptingOrders : true,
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

// =============================================================================
// SHOP MANAGER OPERATIONS & SETTINGS ENDPOINTS
// =============================================================================

/**
 * GET /api/shops/manage/my-shop
 * Retrieves the authenticated shop manager's primary or assigned shop profile.
 * Backwards-compatible: falls back to the first active shop in manager's assigned town.
 */
router.get('/manage/my-shop', auth, allow('shop_manager'), async (req, res) => {
  try {
    let managerShopId = req.user.shop?._id || req.user.shop;
    let shop = null;

    if (managerShopId) {
      shop = await Shop.findById(managerShopId)
        .populate('town', 'name district isActive location serviceRadiusKm')
        .populate('manager', 'name email phone');
    }

    if (!shop) {
      let townId = req.user.town?._id || req.user.town;
      if (!townId) {
        const t = await Town.findOne({ manager: req.user._id });
        townId = t ? t._id : null;
      }
      if (townId) {
        shop = await Shop.findOne({ town: townId, isActive: true })
          .populate('town', 'name district isActive location serviceRadiusKm')
          .populate('manager', 'name email phone');
      }
    }

    if (!shop) {
      return res.status(404).json({ success: false, message: 'No shop found for this location manager.' });
    }

    res.json({
      success: true,
      data: shop
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to retrieve shop profile.', error: err.message });
  }
});

/**
 * GET /api/shops/manage/my-town
 * Retrieves the Location Manager's assigned location profile, coordinates, and aggregated counts.
 */
router.get('/manage/my-town', auth, allow('shop_manager'), async (req, res) => {
  try {
    let townId = req.user.town?._id || req.user.town;
    if (!townId && req.user.shop) {
      const dbShop = await Shop.findById(req.user.shop._id || req.user.shop).select('town');
      townId = dbShop ? dbShop.town : null;
    }
    if (!townId) {
      const t = await Town.findOne({ manager: req.user._id });
      townId = t ? t._id : null;
    }
    if (!townId) {
      return res.status(403).json({ success: false, message: 'Location Manager has no assigned town/location.' });
    }

    const town = await Town.findById(townId).populate('manager', 'name email phone');
    if (!town) {
      return res.status(404).json({ success: false, message: 'Assigned location not found.' });
    }

    const [activeShopsCount, totalShopsCount, productCount, orderCount] = await Promise.all([
      Shop.countDocuments({ town: townId, isActive: true }),
      Shop.countDocuments({ town: townId }),
      Product.countDocuments({ town: townId, isAvailable: true }),
      Order.countDocuments({ town: townId })
    ]);

    res.json({
      success: true,
      data: {
        town,
        activeShopsCount,
        totalShopsCount,
        productCount,
        orderCount
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to retrieve location details.', error: err.message });
  }
});

/**
 * GET /api/shops/manage/shops
 * Lists all shops situated within the Location Manager's assigned town.
 */
router.get('/manage/shops', auth, allow('shop_manager'), async (req, res) => {
  try {
    let townId = req.user.town?._id || req.user.town;
    if (!townId && req.user.shop) {
      const dbShop = await Shop.findById(req.user.shop._id || req.user.shop).select('town');
      townId = dbShop ? dbShop.town : null;
    }
    if (!townId) {
      const t = await Town.findOne({ manager: req.user._id });
      townId = t ? t._id : null;
    }
    if (!townId) {
      return res.status(403).json({ success: false, message: 'Location Manager has no assigned town/location.' });
    }

    const filter = { town: townId };
    if (req.query.isActive !== undefined && req.query.isActive !== '') {
      filter.isActive = req.query.isActive === 'true';
    }

    const shops = await Shop.find(filter)
      .populate('town', 'name district location serviceRadiusKm')
      .sort({ name: 1 })
      .lean();

    const shopsWithMetrics = await Promise.all(
      shops.map(async (s) => {
        const [productCount, orderCount] = await Promise.all([
          Product.countDocuments({ shop: s._id, isAvailable: true }),
          Order.countDocuments({ shop: s._id })
        ]);
        return {
          ...s,
          productCount,
          orderCount
        };
      })
    );

    res.json({
      success: true,
      count: shopsWithMetrics.length,
      data: shopsWithMetrics
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to retrieve location shops.', error: err.message });
  }
});

/**
 * POST /api/shops/manage/shops
 * Location Manager creates a new shop inside their assigned town/location.
 */
router.post('/manage/shops', auth, allow('shop_manager'), async (req, res) => {
  try {
    let townId = req.user.town?._id || req.user.town;
    if (!townId && req.user.shop) {
      const dbShop = await Shop.findById(req.user.shop._id || req.user.shop).select('town');
      townId = dbShop ? dbShop.town : null;
    }
    if (!townId) {
      const t = await Town.findOne({ manager: req.user._id });
      townId = t ? t._id : null;
    }
    if (!townId) {
      return res.status(403).json({ success: false, message: 'Location Manager has no assigned town/location.' });
    }

    const townDoc = await Town.findById(townId);
    if (!townDoc) {
      return res.status(404).json({ success: false, message: 'Assigned location not found.' });
    }

    const {
      name,
      category,
      address,
      phone,
      shopkeeperName,
      shopkeeperEmail,
      shopkeeperPhone,
      location,
      coordinates,
      operatingHours,
      description,
      logo,
      commissionRate
    } = req.body;

    if (!name || !name.trim()) return res.status(400).json({ success: false, message: 'Shop name is required.' });
    if (!address || !address.trim()) return res.status(400).json({ success: false, message: 'Shop physical address is required.' });
    if (!phone || !phone.trim()) return res.status(400).json({ success: false, message: 'Shop contact phone is required.' });

    let coords = null;
    if (location && Array.isArray(location.coordinates) && location.coordinates.length === 2) {
      coords = [Number(location.coordinates[0]), Number(location.coordinates[1])];
    } else if (Array.isArray(coordinates) && coordinates.length === 2) {
      coords = [Number(coordinates[0]), Number(coordinates[1])];
    } else if (req.body.lat !== undefined && req.body.lng !== undefined) {
      coords = [Number(req.body.lng), Number(req.body.lat)];
    }

    // Auto-geocode from address if coordinates weren't explicitly provided
    if (!coords && address && address.trim()) {
      try {
        const geoResult = await geocodeAddress(address.trim(), townDoc.name || townDoc.district || process.env.DISTRICT_NAME || 'Darrang');
        if (geoResult && Number.isFinite(geoResult.lng) && Number.isFinite(geoResult.lat)) {
          coords = [geoResult.lng, geoResult.lat];
        }
      } catch (geoErr) {
        console.warn(`[Shop-Create] Auto-geocoding failed for '${address}': ${geoErr.message}`);
      }
    }

    if (!coords) {
      coords = townDoc.location?.coordinates || [92.0354, 26.4385];
    }

    const shop = await Shop.create({
      name: name.trim(),
      town: townDoc._id,
      manager: req.user._id,
      category: category || 'Grocery',
      address: address.trim(),
      location: {
        type: 'Point',
        coordinates: coords
      },
      phone: phone.trim(),
      shopkeeperName: String(shopkeeperName || '').trim(),
      shopkeeperEmail: String(shopkeeperEmail || '').trim().toLowerCase(),
      shopkeeperPhone: String(shopkeeperPhone || phone || '').trim(),
      commissionRate: commissionRate !== undefined ? Number(commissionRate) : 10,
      isActive: true,
      isAcceptingOrders: true,
      operatingHours: operatingHours || { opensAt: '08:00', closesAt: '21:00' },
      description: description ? String(description).trim() : '',
      logo: String(req.body.image || logo || '').trim(),
      image: String(req.body.image || logo || '').trim()
    });

    await syncShopkeeperForShop(shop);

    const populated = await Shop.findById(shop._id).populate('town', 'name district location');

    res.status(201).json({
      success: true,
      message: `Shop '${shop.name}' created successfully in ${townDoc.name}.`,
      data: populated
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to create shop in location.', error: err.message });
  }
});

/**
 * PATCH /api/shops/manage/shops/:shopId
 * Location Manager updates an existing shop in their assigned town/location.
 */
router.patch('/manage/shops/:shopId', auth, allow('shop_manager'), async (req, res) => {
  try {
    const townId = req.user.town?._id || req.user.town;
    const { shopId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(shopId)) {
      return res.status(400).json({ success: false, message: 'Invalid shop ID format.' });
    }

    const shop = await Shop.findOne({ _id: shopId, town: townId });
    if (!shop) {
      return res.status(404).json({ success: false, message: 'Shop not found in your assigned location.' });
    }

    const {
      name,
      category,
      address,
      phone,
      shopkeeperName,
      shopkeeperEmail,
      shopkeeperPhone,
      location,
      coordinates,
      operatingHours,
      description,
      logo,
      image,
      isAcceptingOrders,
      isActive
    } = req.body;

    if (name && name.trim()) shop.name = name.trim();
    if (category) shop.category = category;
    if (address && address.trim()) shop.address = address.trim();
    if (phone && phone.trim()) shop.phone = phone.trim();
    if (shopkeeperName !== undefined) shop.shopkeeperName = String(shopkeeperName || '').trim();
    if (shopkeeperEmail !== undefined) shop.shopkeeperEmail = String(shopkeeperEmail || '').trim().toLowerCase();
    if (shopkeeperPhone !== undefined) shop.shopkeeperPhone = String(shopkeeperPhone || '').trim();
    if (description !== undefined) shop.description = String(description).trim();
    if (image !== undefined || logo !== undefined) {
      const resolvedImage = String(image !== undefined ? image : logo).trim();
      shop.image = resolvedImage;
      shop.logo = resolvedImage;
    }
    if (isAcceptingOrders !== undefined) shop.isAcceptingOrders = Boolean(isAcceptingOrders);
    if (isActive !== undefined) shop.isActive = Boolean(isActive);

    if (location && Array.isArray(location.coordinates) && location.coordinates.length === 2) {
      shop.location.coordinates = [Number(location.coordinates[0]), Number(location.coordinates[1])];
    } else if (Array.isArray(coordinates) && coordinates.length === 2) {
      shop.location.coordinates = [Number(coordinates[0]), Number(coordinates[1])];
    } else if (req.body.lat !== undefined && req.body.lng !== undefined) {
      shop.location.coordinates = [Number(req.body.lng), Number(req.body.lat)];
    } else if (address && address.trim() && address.trim() !== (shop.address || '')) {
      try {
        const townName = (shop.town && shop.town.name) ? shop.town.name : (process.env.DISTRICT_NAME || 'Darrang');
        const geoResult = await geocodeAddress(address.trim(), townName);
        if (geoResult && Number.isFinite(geoResult.lng) && Number.isFinite(geoResult.lat)) {
          shop.location.coordinates = [geoResult.lng, geoResult.lat];
        }
      } catch (geoErr) {
        console.warn(`[Shop-Update] Auto-geocoding failed for updated address: ${geoErr.message}`);
      }
    }

    if (operatingHours && typeof operatingHours === 'object') {
      if (operatingHours.opensAt) shop.operatingHours.opensAt = String(operatingHours.opensAt).trim();
      if (operatingHours.closesAt) shop.operatingHours.closesAt = String(operatingHours.closesAt).trim();
    }

    await shop.save();
    await syncShopkeeperForShop(shop);
    const populated = await Shop.findById(shop._id).populate('town', 'name district location');

    res.json({
      success: true,
      message: 'Shop updated successfully.',
      data: populated
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to update shop.', error: err.message });
  }
});

/**
 * DELETE /api/shops/manage/shops/:shopId
 * Location Manager deactivates a shop in their assigned town/location.
 */
router.delete('/manage/shops/:shopId', auth, allow('shop_manager'), async (req, res) => {
  try {
    const townId = req.user.town?._id || req.user.town;
    const { shopId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(shopId)) {
      return res.status(400).json({ success: false, message: 'Invalid shop ID format.' });
    }

    const shop = await Shop.findOne({ _id: shopId, town: townId });
    if (!shop) {
      return res.status(404).json({ success: false, message: 'Shop not found in your assigned location.' });
    }

    shop.isActive = false;
    shop.isAcceptingOrders = false;
    await shop.save();

    res.json({
      success: true,
      message: `Shop '${shop.name}' deactivated successfully.`
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to deactivate shop.', error: err.message });
  }
});

/**
 * PATCH /api/shops/manage/settings
 * Allows shop manager to update permitted store operational settings.
 * Security Invariant: Protects Super Admin fields (town, manager, commissionRate, isActive).
 */
router.patch('/manage/settings', auth, allow('shop_manager'), async (req, res) => {
  try {
    const managerShopId = req.user.shop?._id || req.user.shop;
    if (!managerShopId) {
      return res.status(403).json({ success: false, message: 'Shop manager has no assigned shop.' });
    }

    const shop = await Shop.findById(managerShopId);
    if (!shop) {
      return res.status(404).json({ success: false, message: 'Shop record not found.' });
    }

    const { name, phone, address, description, logo, operatingHours } = req.body;

    if (name && typeof name === 'string' && name.trim()) {
      shop.name = name.trim();
    }

    if (phone && typeof phone === 'string' && phone.trim()) {
      shop.phone = phone.trim();
    }

    if (address && typeof address === 'string' && address.trim()) {
      shop.address = address.trim();
    }

    if (description !== undefined) {
      shop.description = String(description).trim();
    }

    if (logo !== undefined) {
      shop.logo = String(logo).trim();
    }

    if (operatingHours && typeof operatingHours === 'object') {
      if (operatingHours.opensAt) shop.operatingHours.opensAt = String(operatingHours.opensAt).trim();
      if (operatingHours.closesAt) shop.operatingHours.closesAt = String(operatingHours.closesAt).trim();
    }

    await shop.save();
    await shop.populate('town', 'name district');

    res.json({
      success: true,
      message: 'Shop settings updated successfully.',
      data: shop
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to update shop settings.', error: err.message });
  }
});

/**
 * PATCH /api/shops/manage/status
 * Toggles whether the shop is currently accepting customer orders (open / temporarily closed).
 */
router.patch('/manage/status', auth, allow('shop_manager'), async (req, res) => {
  try {
    let managerShopId = req.user.shop?._id || req.user.shop;
    let townId = req.user.town?._id || req.user.town;
    if (!townId && managerShopId) {
      const dbShop = await Shop.findById(managerShopId).select('town');
      townId = dbShop ? dbShop.town : null;
    }
    if (!townId) {
      const t = await Town.findOne({ manager: req.user._id });
      townId = t ? t._id : null;
    }

    if (!managerShopId && !townId) {
      return res.status(403).json({ success: false, message: 'Location Manager has no assigned town or shop.' });
    }

    const { isAcceptingOrders } = req.body;
    if (typeof isAcceptingOrders !== 'boolean') {
      return res.status(400).json({ success: false, message: 'isAcceptingOrders boolean is required.' });
    }

    let targetShop = null;
    if (managerShopId) {
      targetShop = await Shop.findById(managerShopId);
      if (targetShop) {
        targetShop.isAcceptingOrders = isAcceptingOrders;
        await targetShop.save();
      }
    } else if (townId) {
      await Shop.updateMany({ town: townId }, { isAcceptingOrders });
    }

    // Broadcast status change via Socket.IO scoped to town and shop rooms
    try {
      const io = require('../socket').getIO();
      if (io) {
        const townIdStr = (townId || targetShop?.town?._id || targetShop?.town)?.toString();
        const shopIdStr = targetShop ? targetShop._id.toString() : null;
        const payload = {
          shopId: shopIdStr,
          townId: townIdStr,
          isAcceptingOrders,
          isActive: targetShop ? targetShop.isActive : true
        };
        if (townIdStr) io.to(`town:${townIdStr}`).emit('shop:status_changed', payload);
        if (shopIdStr) io.to(`shop:${shopIdStr}`).emit('shop:status_changed', payload);
      }
    } catch { }

    res.json({
      success: true,
      message: `Location hub is now ${isAcceptingOrders ? 'open and accepting orders' : 'temporarily closed'}.`,
      data: {
        isAcceptingOrders,
        isActive: targetShop ? targetShop.isActive : true
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to update shop operating status.', error: err.message });
  }
});

/**
 * GET /api/shops/manage/overview
 * Real backend aggregation providing comprehensive operational telemetry, slip pipeline,
 * and business financial summary strictly scoped to the manager's shop.
 *
 * Query params: ?range=today | 7d | 30d | all (default: 7d)
 */
router.get('/manage/overview', auth, allow('shop_manager'), async (req, res) => {
  try {
    let managerShopId = req.user.shop?._id || req.user.shop;
    let townId = req.user.town?._id || req.user.town;
    if (!townId && managerShopId) {
      const dbShop = await Shop.findById(managerShopId).select('town');
      townId = dbShop ? dbShop.town : null;
    }
    if (!townId) {
      const t = await Town.findOne({ manager: req.user._id });
      townId = t ? t._id : null;
    }

    if (!managerShopId && !townId) {
      return res.status(403).json({ success: false, message: 'Location Manager has no assigned town or shop.' });
    }

    // Optional query filter for a specific shop inside manager's town
    if (req.query.shopId && mongoose.Types.ObjectId.isValid(req.query.shopId)) {
      managerShopId = req.query.shopId;
    }

    const { range = '7d' } = req.query;

    // Date range filter
    const now = new Date();
    let startDate = null;
    if (range === 'today') {
      startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    } else if (range === '7d') {
      startDate = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    } else if (range === '30d') {
      startDate = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    }

    let orderDateMatch = {};
    let orderTodayMatch = { createdAt: { $gte: new Date(now.getFullYear(), now.getMonth(), now.getDate()) } };
    let productMatch = {};
    let slipMatch = {};
    let trendMatch = {
      createdAt: { $gte: new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000) },
      status: { $ne: 'cancelled' }
    };

    if (managerShopId) {
      const shopObjectId = new mongoose.Types.ObjectId(managerShopId);
      orderDateMatch.shop = shopObjectId;
      orderTodayMatch.shop = shopObjectId;
      productMatch.shop = shopObjectId;
      slipMatch.shop = shopObjectId;
      trendMatch.shop = shopObjectId;
    } else if (townId) {
      const townObjectId = new mongoose.Types.ObjectId(townId);
      const townShops = await Shop.find({ town: townId }).select('_id');
      const townShopIds = townShops.map(s => s._id);

      orderDateMatch.$or = [
        { town: townObjectId },
        { shop: { $in: townShopIds } },
        { shops: { $in: townShopIds } }
      ];
      orderTodayMatch.$or = [
        { town: townObjectId },
        { shop: { $in: townShopIds } },
        { shops: { $in: townShopIds } }
      ];
      productMatch.$or = [
        { town: townObjectId },
        { shop: { $in: townShopIds } }
      ];
      slipMatch.$or = [
        { town: townObjectId },
        { shop: { $in: townShopIds } }
      ];
      trendMatch.$or = [
        { town: townObjectId },
        { shop: { $in: townShopIds } },
        { shops: { $in: townShopIds } }
      ];
    }

    if (startDate) {
      orderDateMatch.createdAt = { $gte: startDate };
    }

    // Parallel aggregations for speed and atomicity
    const [
      ordersTodayCount,
      orderStatusCounts,
      financialTotals,
      codStatusCounts,
      productInventoryStats,
      slipPipelineStats,
      dailyTrend
    ] = await Promise.all([
      // 1. Orders received today
      Order.countDocuments(orderTodayMatch),

      // 2. Orders broken down by canonical status (within selected date range)
      Order.aggregate([
        { $match: orderDateMatch },
        { $group: { _id: '$status', count: { $sum: 1 } } }
      ]),

      // 3. Financial Breakdown (Gross order value, delivered order value, total delivery fees)
      // Note: Cancelled orders are excluded from gross and delivered values
      Order.aggregate([
        { $match: { ...orderDateMatch, status: { $ne: 'cancelled' } } },
        {
          $group: {
            _id: null,
            grossOrderValue: { $sum: '$totalAmount' },
            grossSubtotal: { $sum: '$subtotal' },
            totalDeliveryFees: { $sum: '$deliveryFee' },
            deliveredOrderValue: {
              $sum: { $cond: [{ $eq: ['$status', 'delivered'] }, '$totalAmount', 0] }
            },
            deliveredSubtotal: {
              $sum: { $cond: [{ $eq: ['$status', 'delivered'] }, '$subtotal', 0] }
            },
            wholesalePayable: {
              $sum: { $cond: [{ $eq: ['$status', 'delivered'] }, '$financials.shopPayoutAmount', 0] }
            }
          }
        }
      ]),

      // 4. COD Payment & Collection Monitoring
      // Groups by payment.status and payment.depositStatus for delivered/active orders
      Order.aggregate([
        { $match: { ...orderDateMatch, status: { $ne: 'cancelled' } } },
        {
          $group: {
            _id: {
              paymentStatus: '$payment.status',
              depositStatus: '$payment.depositStatus'
            },
            amount: { $sum: '$totalAmount' },
            count: { $sum: 1 }
          }
        }
      ]),

      // 5. Product Inventory Statistics
      Product.aggregate([
        { $match: productMatch },
        {
          $group: {
            _id: null,
            totalProducts: { $sum: 1 },
            availableProducts: {
              $sum: { $cond: [{ $and: [{ $eq: ['$isAvailable', true] }, { $gt: ['$stock', 0] }] }, 1, 0] }
            },
            lowStockProducts: {
              $sum: { $cond: [{ $and: [{ $gt: ['$stock', 0] }, { $lte: ['$stock', 5] }] }, 1, 0] }
            },
            outOfStockProducts: {
              $sum: { $cond: [{ $eq: ['$stock', 0] }, 1, 0] }
            }
          }
        }
      ]),

      // 6. Shopping Slip Pipeline Statistics
      ShoppingSlip.aggregate([
        { $match: slipMatch },
        { $group: { _id: '$status', count: { $sum: 1 } } }
      ]),

      // 7. Daily Order Volume & Sales Trend (Last 7 days)
      Order.aggregate([
        {
          $match: trendMatch
        },
        {
          $group: {
            _id: {
              $dateToString: { format: '%Y-%m-%d', date: '$createdAt' }
            },
            orderCount: { $sum: 1 },
            dailySales: { $sum: '$totalAmount' }
          }
        },
        { $sort: { _id: 1 } }
      ])
    ]);

    // Format Order Status breakdown
    const orderStatuses = {
      pending: 0,
      confirmed: 0,
      preparing: 0,
      ready_for_pickup: 0,
      out_for_delivery: 0,
      delivered: 0,
      cancelled: 0,
      total: 0
    };
    orderStatusCounts.forEach(s => {
      if (orderStatuses[s._id] !== undefined) {
        orderStatuses[s._id] = s.count;
      }
      orderStatuses.total += s.count;
    });

    // Format Financials
    const fin = financialTotals[0] || {
      grossOrderValue: 0,
      grossSubtotal: 0,
      totalDeliveryFees: 0,
      deliveredOrderValue: 0,
      deliveredSubtotal: 0
    };

    // Format COD Collections
    let codPendingCollection = 0;
    let codCollectedByRider = 0;
    let codDepositedAtShop = 0;
    let codSettled = 0;

    codStatusCounts.forEach(item => {
      const pStatus = item._id.paymentStatus;
      const dStatus = item._id.depositStatus;

      if (pStatus === 'collected') {
        codCollectedByRider += item.amount;
        if (dStatus === 'deposited_at_shop') {
          codDepositedAtShop += item.amount;
        } else if (dStatus === 'settled') {
          codSettled += item.amount;
        }
      } else {
        codPendingCollection += item.amount;
      }
    });

    // Format Products
    const prodStats = productInventoryStats[0] || {
      totalProducts: 0,
      availableProducts: 0,
      lowStockProducts: 0,
      outOfStockProducts: 0
    };

    // Format Slips
    const slipStats = {
      submitted: 0,
      reviewing: 0,
      quoted: 0,
      accepted: 0,
      rejected: 0,
      converted: 0,
      total: 0
    };
    slipPipelineStats.forEach(s => {
      if (slipStats[s._id] !== undefined) {
        slipStats[s._id] = s.count;
      }
      slipStats.total += s.count;
    });

    res.json({
      success: true,
      data: {
        range,
        operational: {
          ordersTodayCount,
          pendingActionCount: orderStatuses.pending,
          preparingCount: orderStatuses.preparing,
          readyForPickupCount: orderStatuses.ready_for_pickup,
          outForDeliveryCount: orderStatuses.out_for_delivery,
          completedCount: orderStatuses.delivered,
          cancelledCount: orderStatuses.cancelled,
          totalOrdersInRange: orderStatuses.total,
          products: prodStats
        },
        financials: {
          grossOrderValue: Math.round(fin.grossOrderValue * 100) / 100,
          grossSubtotal: Math.round(fin.grossSubtotal * 100) / 100,
          totalDeliveryFees: Math.round(fin.totalDeliveryFees * 100) / 100,
          deliveredOrderValue: Math.round(fin.deliveredOrderValue * 100) / 100,
          deliveredSubtotal: Math.round(fin.deliveredSubtotal * 100) / 100,
          wholesalePayable: Math.round((fin.wholesalePayable || 0) * 100) / 100
        },
        cod: {
          pendingCollectionAmount: Math.round(codPendingCollection * 100) / 100,
          collectedByRiderAmount: Math.round(codCollectedByRider * 100) / 100,
          depositedAtShopAmount: Math.round(codDepositedAtShop * 100) / 100,
          settledAmount: Math.round(codSettled * 100) / 100
        },
        slips: slipStats,
        dailyTrend
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to aggregate shop overview metrics.', error: err.message });
  }
});

/**
 * GET /api/shops?townId=:townId&lat=:lat&lng=:lng
 * Discovers active shops across all active towns (or a specific town if townId is provided),
 * strictly excluding deactivated shops and inactive towns, sorted by distance when lat/lng are provided.
 */
router.get('/', async (req, res) => {
  try {
    const { townId, category, search, lat, lng } = req.query;

    const matchFilter = {
      isActive: true
    };

    if (townId) {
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
      matchFilter.town = new mongoose.Types.ObjectId(townId);
    } else {
      // Cross-town discovery: include all active towns
      const activeTowns = await Town.find({ isActive: true }).select('_id').lean();
      const activeTownIds = activeTowns.map((t) => t._id);
      if (activeTownIds.length === 0) {
        return res.json({ success: true, data: [] });
      }
      matchFilter.town = { $in: activeTownIds };
    }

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
              description: 1,
              logo: 1,
              image: 1,
              isActive: 1,
              isAcceptingOrders: 1,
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
          .select('name category address phone description logo image operatingHours location town isActive isAcceptingOrders')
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
        .select('name category address phone description logo image operatingHours location town isActive isAcceptingOrders')
        .sort({ name: 1 })
        .lean();
    }

    // Unify distance calculation with Mappls road route distance for the nearest shops
    if (hasCoords && isMapplsConfigured() && Array.isArray(shops) && shops.length > 0) {
      await Promise.all(shops.slice(0, 8).map(async (s) => {
        try {
          if (s.location) {
            const road = await getRoadDistanceKm(s.location, { lat: customerLat, lng: customerLng });
            if (road && typeof road.distanceKm === 'number') {
              s.distanceKm = road.distanceKm;
            }
          }
        } catch (_) {}
      }));
      shops.sort((a, b) => (a.distanceKm ?? 0) - (b.distanceKm ?? 0));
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
      .select('name category address phone description logo operatingHours location town isActive isAcceptingOrders')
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
      if (isMapplsConfigured() && shop.location) {
        try {
          const road = await getRoadDistanceKm(shop.location, { lat: Number(lat), lng: Number(lng) });
          if (road && typeof road.distanceKm === 'number') {
            distanceKm = road.distanceKm;
          }
        } catch (_) {}
      }
      if (distanceKm === null) {
        const sLng = shop.location && shop.location.coordinates ? shop.location.coordinates[0] : 0;
        const sLat = shop.location && shop.location.coordinates ? shop.location.coordinates[1] : 0;
        distanceKm = Math.round(calculateDistanceKm(Number(lat), Number(lng), sLat, sLng) * 100) / 100;
      }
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

