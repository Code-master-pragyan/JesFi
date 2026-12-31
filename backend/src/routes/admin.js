const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const Town = require('../models/Town');
const Shop = require('../models/Shop');
const User = require('../models/User');
const Product = require('../models/Product');
const Order = require('../models/Order');
const Coupon = require('../models/Coupon');

const { auth, allow } = require('../middleware');
const { geocodeAddress } = require('../services/geocodingService');
const notificationService = require('../services/notificationService');
const deliveryPricingService = require('../services/deliveryPricingService');
const { syncShopkeeperForShop } = require('../services/shopkeeperAccountService');
const { getRiderDailyTravelStats } = require('../services/riderMetricsService');
const { singleImage } = require('../middleware/upload');
const { uploadImageBuffer, isConfigured: isCloudinaryConfigured } = require('../services/cloudinary');
const { cloudinary } = require('../config/cloudinary');

// Strict Super Admin Access Guard across all routes in this router
router.use(auth);
router.use(allow('super_admin'));

/**
 * Helper to build pagination parameters safely
 */
function getPagination(req) {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
  const skip = (page - 1) * limit;
  return { page, limit, skip };
}

/**
 * Validate GeoJSON Point [lng, lat]
 */
function isValidPoint(location) {
  if (!location || typeof location !== 'object') return false;
  const coords = location.coordinates;
  if (!Array.isArray(coords) || coords.length !== 2) return false;
  const [lng, lat] = coords;
  return Number.isFinite(lng) && Number.isFinite(lat) &&
    lng >= -180 && lng <= 180 &&
    lat >= -90 && lat <= 90;
}

// ============================================================================
// 1. TOWN MANAGEMENT APIS
// ============================================================================

/**
 * POST /api/admin/towns
 * Creates a new town with GeoJSON point and service radius.
 * Supports auto-geocoding from physical address / landmark and direct Town Manager provisioning.
 */
router.post('/towns', async (req, res) => {
  try {
    const { name, district, location, address, serviceRadiusKm, isActive, manager, managerId } = req.body;

    if (!name || typeof name !== 'string' || !name.trim()) {
      return res.status(400).json({ success: false, message: 'Town name is required.' });
    }

    const cleanDistrict = (district || process.env.DISTRICT_NAME || 'Darrang').trim();

    // Resolve location via coordinates or geocoding
    let targetLocation = location;
    let geocodedInfo = null;

    if (!isValidPoint(targetLocation)) {
      const queryAddress = address && address.trim() ? address.trim() : name.trim();
      try {
        const geoResult = await geocodeAddress(queryAddress, cleanDistrict);
        targetLocation = {
          type: 'Point',
          coordinates: [geoResult.lng, geoResult.lat]
        };
        geocodedInfo = geoResult;
      } catch (geoErr) {
        return res.status(400).json({
          success: false,
          message: `Failed to geocode address '${queryAddress}': ${geoErr.message}. Please provide a valid address or coordinates.`
        });
      }
    }

    if (!isValidPoint(targetLocation)) {
      return res.status(400).json({
        success: false,
        message: 'Valid GeoJSON location [longitude (-180..180), latitude (-90..90)] or geocodable address is required.'
      });
    }

    const radius = Number(serviceRadiusKm) || 20;
    if (!Number.isFinite(radius) || radius < 1) {
      return res.status(400).json({ success: false, message: 'Service radius must be at least 1 km.' });
    }

    // Check duplicate town name (case-insensitive)
    const existing = await Town.findOne({ name: { $regex: new RegExp(`^${name.trim()}$`, 'i') } });
    if (existing) {
      return res.status(409).json({ success: false, message: `Town with name '${name.trim()}' already exists.` });
    }

    // Check manager email duplication upfront if manager creation requested
    if (manager && typeof manager === 'object' && manager.email) {
      const existingEmail = await User.findOne({ email: manager.email.toLowerCase().trim() });
      if (existingEmail) {
        return res.status(409).json({ success: false, message: `Manager email '${manager.email.trim()}' is already registered.` });
      }
      if (!manager.name || !manager.name.trim()) {
        return res.status(400).json({ success: false, message: 'Manager name is required.' });
      }
      if (!manager.password || manager.password.length < 6) {
        return res.status(400).json({ success: false, message: 'Manager password must be at least 6 characters.' });
      }
    }

    const town = await Town.create({
      name: name.trim(),
      district: cleanDistrict,
      location: {
        type: 'Point',
        coordinates: [Number(targetLocation.coordinates[0]), Number(targetLocation.coordinates[1])]
      },
      serviceRadiusKm: radius,
      isActive: isActive !== undefined ? Boolean(isActive) : true
    });

    // Handle direct Town Manager registration / provisioning
    let assignedManagerDoc = null;
    if (manager && typeof manager === 'object' && manager.email && manager.password) {
      const passwordHash = await bcrypt.hash(manager.password, 12);
      assignedManagerDoc = await User.create({
        name: manager.name.trim(),
        email: manager.email.toLowerCase().trim(),
        phone: (manager.phone || '').trim(),
        passwordHash,
        role: 'shop_manager', // Town Location Manager
        town: town._id,
        shop: null,
        isActive: true
      });
      town.manager = assignedManagerDoc._id;
      await town.save();
    } else if (managerId && mongoose.Types.ObjectId.isValid(managerId)) {
      const existingManager = await User.findOne({ _id: managerId, role: 'shop_manager' });
      if (existingManager) {
        existingManager.town = town._id;
        await existingManager.save();
        town.manager = existingManager._id;
        await town.save();
        assignedManagerDoc = existingManager;
      }
    }

    const populatedTown = await Town.findById(town._id)
      .populate('manager', 'name email phone isActive');

    res.status(201).json({
      success: true,
      message: assignedManagerDoc
        ? `Town Hub '${town.name}' and Town Manager '${assignedManagerDoc.name}' created successfully.`
        : `Town Hub '${town.name}' created successfully.`,
      data: populatedTown,
      geocoding: geocodedInfo
    });
  } catch (err) {
    const status = err.name === 'ValidationError' ? 400 : 500;
    res.status(status).json({ success: false, message: err.message || 'Failed to create town.', error: err.message });
  }
});

/**
 * GET /api/admin/towns
 * Lists all towns (active and inactive) with filtering and pagination.
 */
router.get('/towns', async (req, res) => {
  try {
    const { page, limit, skip } = getPagination(req);
    const filter = {};

    if (req.query.search) {
      const safe = req.query.search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.name = { $regex: safe, $options: 'i' };
    }
    if (req.query.district) {
      filter.district = req.query.district.trim();
    }
    if (req.query.isActive !== undefined && req.query.isActive !== '') {
      filter.isActive = req.query.isActive === 'true';
    }

    const [total, towns] = await Promise.all([
      Town.countDocuments(filter),
      Town.find(filter)
        .populate('manager', 'name email phone isActive')
        .sort({ name: 1 })
        .skip(skip)
        .limit(limit)
        .lean()
    ]);

    res.json({
      success: true,
      count: towns.length,
      total,
      page,
      limit,
      pages: Math.ceil(total / limit) || 1,
      data: towns
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to retrieve towns.', error: err.message });
  }
});

/**
 * GET /api/admin/towns/:townId
 * Retrieves detailed town metadata along with operational statistics.
 */
router.get('/towns/:townId', async (req, res) => {
  try {
    const { townId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(townId)) {
      return res.status(400).json({ success: false, message: 'Invalid town ID format.' });
    }

    const town = await Town.findById(townId)
      .populate('manager', 'name email phone isActive')
      .lean();
    if (!town) {
      return res.status(404).json({ success: false, message: 'Town not found.' });
    }

    const [activeShopsCount, totalShopsCount, activeRidersCount, totalOrdersCount, deliveredOrdersCount] = await Promise.all([
      Shop.countDocuments({ town: townId, isActive: true }),
      Shop.countDocuments({ town: townId }),
      User.countDocuments({ town: townId, role: 'rider', isActive: true }),
      Order.countDocuments({ town: townId }),
      Order.countDocuments({ town: townId, status: 'delivered' })
    ]);

    res.json({
      success: true,
      data: {
        ...town,
        stats: {
          activeShopsCount,
          totalShopsCount,
          activeRidersCount,
          totalOrdersCount,
          deliveredOrdersCount
        }
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to retrieve town details.', error: err.message });
  }
});

/**
 * PATCH /api/admin/towns/:townId
 * Updates permitted town metadata.
 */
router.patch('/towns/:townId', async (req, res) => {
  try {
    const { townId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(townId)) {
      return res.status(400).json({ success: false, message: 'Invalid town ID format.' });
    }

    const town = await Town.findById(townId);
    if (!town) {
      return res.status(404).json({ success: false, message: 'Town not found.' });
    }

    const { name, district, location, serviceRadiusKm } = req.body;

    if (name && name.trim() && name.trim().toLowerCase() !== town.name.toLowerCase()) {
      const existing = await Town.findOne({
        _id: { $ne: townId },
        name: { $regex: new RegExp(`^${name.trim()}$`, 'i') }
      });
      if (existing) {
        return res.status(409).json({ success: false, message: `Town with name '${name.trim()}' already exists.` });
      }
      town.name = name.trim();
    }

    if (district && district.trim()) {
      town.district = district.trim();
    }

    if (location) {
      if (!isValidPoint(location)) {
        return res.status(400).json({
          success: false,
          message: 'Valid GeoJSON location [longitude (-180..180), latitude (-90..90)] is required.'
        });
      }
      town.location = {
        type: 'Point',
        coordinates: [Number(location.coordinates[0]), Number(location.coordinates[1])]
      };
    }

    if (serviceRadiusKm !== undefined) {
      const radius = Number(serviceRadiusKm);
      if (!Number.isFinite(radius) || radius < 1) {
        return res.status(400).json({ success: false, message: 'Service radius must be at least 1 km.' });
      }
      town.serviceRadiusKm = radius;
    }

    await town.save();

    res.json({
      success: true,
      message: 'Town updated successfully.',
      data: town
    });
  } catch (err) {
    const status = err.name === 'ValidationError' ? 400 : 500;
    res.status(status).json({ success: false, message: err.message || 'Failed to update town.', error: err.message });
  }
});

/**
 * PATCH /api/admin/towns/:townId/status
 * Activates or deactivates a town with active order safeguards.
 */
router.patch('/towns/:townId/status', async (req, res) => {
  try {
    const { townId } = req.params;
    const { isActive } = req.body;

    if (!mongoose.Types.ObjectId.isValid(townId)) {
      return res.status(400).json({ success: false, message: 'Invalid town ID format.' });
    }

    if (isActive === undefined) {
      return res.status(400).json({ success: false, message: 'isActive boolean flag is required.' });
    }

    const town = await Town.findById(townId);
    if (!town) {
      return res.status(404).json({ success: false, message: 'Town not found.' });
    }

    const targetStatus = Boolean(isActive);

    // Safeguard: Check active orders before deactivation
    if (!targetStatus) {
      const activeOrdersCount = await Order.countDocuments({
        town: townId,
        status: { $in: ['pending', 'confirmed', 'preparing', 'ready_for_pickup', 'out_for_delivery'] }
      });

      if (activeOrdersCount > 0) {
        return res.status(400).json({
          success: false,
          message: `Cannot deactivate town with ${activeOrdersCount} ongoing order(s). Fulfill or cancel orders first.`
        });
      }
    }

    town.isActive = targetStatus;
    await town.save();

    res.json({
      success: true,
      message: `Town ${targetStatus ? 'activated' : 'deactivated'} successfully.`,
      data: town
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to update town status.', error: err.message });
  }
});


// ============================================================================
// 2. SHOP MANAGEMENT APIS
// ============================================================================

/**
 * POST /api/admin/shops
 * Onboards a new merchant shop and binds it to a town and shop manager.
 */
router.post('/shops', async (req, res) => {
  try {
    const {
      name,
      town,
      category,
      address,
      location,
      phone,
      shopkeeperName,
      shopkeeperEmail,
      shopkeeperPhone,
      manager,
      commissionRate,
      isActive,
      operatingHours,
      notes
    } = req.body;

    // Validate required fields
    if (!name || !name.trim()) return res.status(400).json({ success: false, message: 'Shop name is required.' });
    if (!address || !address.trim()) return res.status(400).json({ success: false, message: 'Physical address is required.' });
    if (!phone || !phone.trim()) return res.status(400).json({ success: false, message: 'Contact phone is required.' });

    // Validate town
    if (!town || !mongoose.Types.ObjectId.isValid(town)) {
      return res.status(400).json({ success: false, message: 'Valid town reference is required.' });
    }
    const townDoc = await Town.findById(town);
    if (!townDoc) {
      return res.status(400).json({ success: false, message: 'Referenced town does not exist.' });
    }

    // Validate category against Shop schema enum
    const validCategories = Shop.schema.path('category').enumValues || ['Grocery'];
    if (!category || !validCategories.includes(category)) {
      return res.status(400).json({
        success: false,
        message: `Category must be one of: ${validCategories.join(', ')}`
      });
    }

    // Validate location
    if (!isValidPoint(location)) {
      return res.status(400).json({
        success: false,
        message: 'Valid GeoJSON location [longitude (-180..180), latitude (-90..90)] is required.'
      });
    }

    // Auto-resolve Town Manager (1 Town = 1 Manager handling multiple shops in that town)
    let managerDoc = null;
    if (manager && mongoose.Types.ObjectId.isValid(manager)) {
      managerDoc = await User.findOne({ _id: manager, role: 'shop_manager', isActive: true });
    }
    if (!managerDoc && townDoc.manager) {
      managerDoc = await User.findOne({ _id: townDoc.manager, role: 'shop_manager', isActive: true });
    }
    if (!managerDoc) {
      managerDoc = await User.findOne({ town: townDoc._id, role: 'shop_manager', isActive: true });
    }

    // Validate optional commission rate (defaults to 10%)
    const commRate = commissionRate !== undefined && commissionRate !== '' ? Number(commissionRate) : 10;
    if (!Number.isFinite(commRate) || commRate < 0 || commRate > 100) {
      return res.status(400).json({ success: false, message: 'Commission rate must be between 0% and 100%.' });
    }

    const resolvedImage = String(req.body.image || req.body.logo || '').trim();

    // Create Shop (a town manager can manage multiple shops in the town)
    const shop = await Shop.create({
      name: name.trim(),
      town: townDoc._id,
      category,
      address: address.trim(),
      location: {
        type: 'Point',
        coordinates: [Number(location.coordinates[0]), Number(location.coordinates[1])]
      },
      phone: phone.trim(),
      shopkeeperName: String(shopkeeperName || '').trim(),
      shopkeeperEmail: String(shopkeeperEmail || '').trim().toLowerCase(),
      shopkeeperPhone: String(shopkeeperPhone || phone || '').trim(),
      manager: managerDoc ? managerDoc._id : null,
      commissionRate: commRate,
      isActive: isActive !== undefined ? Boolean(isActive) : true,
      operatingHours: operatingHours || { opensAt: '08:00', closesAt: '21:00' },
      notes: String(notes || '').trim(),
      image: resolvedImage,
      logo: resolvedImage
    });

    await syncShopkeeperForShop(shop);

    // Link shop to town manager if one exists and does not already have a primary shop set
    if (managerDoc) {
      if (!managerDoc.shop) managerDoc.shop = shop._id;
      if (!managerDoc.town) managerDoc.town = townDoc._id;
      await managerDoc.save();
    }

    const populatedShop = await Shop.findById(shop._id)
      .populate('town', 'name district')
      .populate('manager', 'name email phone');

    res.status(201).json({
      success: true,
      message: 'Shop created successfully.',
      data: populatedShop
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to create shop.', error: err.message });
  }
});

/**
 * GET /api/admin/shops
 * Lists all shops across towns with filtering and pagination.
 */
router.get('/shops', async (req, res) => {
  try {
    const { page, limit, skip } = getPagination(req);
    const filter = {};

    if (req.query.town) {
      if (mongoose.Types.ObjectId.isValid(req.query.town)) {
        filter.town = req.query.town;
      }
    }
    if (req.query.category && req.query.category !== 'All') {
      filter.category = req.query.category.trim();
    }
    if (req.query.isActive !== undefined && req.query.isActive !== '') {
      filter.isActive = req.query.isActive === 'true';
    }
    if (req.query.search) {
      const safe = req.query.search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.name = { $regex: safe, $options: 'i' };
    }

    const [total, shops] = await Promise.all([
      Shop.countDocuments(filter),
      Shop.find(filter)
        .populate('town', 'name district')
        .populate('manager', 'name email phone')
        .sort({ name: 1 })
        .skip(skip)
        .limit(limit)
        .lean()
    ]);

    res.json({
      success: true,
      count: shops.length,
      total,
      page,
      limit,
      pages: Math.ceil(total / limit) || 1,
      data: shops
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to retrieve shops.', error: err.message });
  }
});

/**
 * GET /api/admin/shops/:shopId
 * Retrieves comprehensive administrative shop details including operational and financial performance.
 */
router.get('/shops/:shopId', async (req, res) => {
  try {
    const { shopId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(shopId)) {
      return res.status(400).json({ success: false, message: 'Invalid shop ID format.' });
    }

    const shop = await Shop.findById(shopId)
      .populate('town', 'name district location serviceRadiusKm')
      .populate('manager', 'name email phone isActive')
      .lean();

    if (!shop) {
      return res.status(404).json({ success: false, message: 'Shop not found.' });
    }

    // Operational statistics
    const [productsCount, availableProductsCount, totalOrdersCount, deliveredOrdersCount] = await Promise.all([
      Product.countDocuments({ shop: shopId }),
      Product.countDocuments({ shop: shopId, isAvailable: true }),
      Order.countDocuments({ shop: shopId }),
      Order.countDocuments({ shop: shopId, status: 'delivered' })
    ]);

    // Financial revenue aggregation from delivered orders
    const revenueStats = await Order.aggregate([
      { $match: { shop: new mongoose.Types.ObjectId(shopId), status: 'delivered' } },
      {
        $group: {
          _id: null,
          grossRevenue: { $sum: '$subtotal' },
          commissionGenerated: { $sum: '$financials.platformCommissionAmount' },
          shopPayoutTotal: { $sum: '$financials.shopPayoutAmount' }
        }
      }
    ]);

    const rev = revenueStats[0] || { grossRevenue: 0, commissionGenerated: 0, shopPayoutTotal: 0 };

    res.json({
      success: true,
      data: {
        ...shop,
        stats: {
          productsCount,
          availableProductsCount,
          totalOrdersCount,
          deliveredOrdersCount,
          grossRevenue: rev.grossRevenue,
          commissionGenerated: rev.commissionGenerated,
          shopPayoutTotal: rev.shopPayoutTotal
        }
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to retrieve shop details.', error: err.message });
  }
});

/**
 * PATCH /api/admin/shops/:shopId
 * Updates permitted shop information, handles manager reassignment, and preserves town associations.
 */
router.patch('/shops/:shopId', async (req, res) => {
  try {
    const { shopId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(shopId)) {
      return res.status(400).json({ success: false, message: 'Invalid shop ID format.' });
    }

    const shop = await Shop.findById(shopId);
    if (!shop) {
      return res.status(404).json({ success: false, message: 'Shop not found.' });
    }

    const {
      name,
      category,
      address,
      location,
      phone,
      shopkeeperName,
      shopkeeperEmail,
      shopkeeperPhone,
      commissionRate,
      operatingHours,
      manager,
      town,
      notes,
      image,
      logo
    } = req.body;

    if (name && name.trim()) shop.name = name.trim();
    if (address && address.trim()) shop.address = address.trim();
    if (phone && phone.trim()) shop.phone = phone.trim();
    if (shopkeeperName !== undefined) shop.shopkeeperName = String(shopkeeperName || '').trim();
    if (shopkeeperEmail !== undefined) shop.shopkeeperEmail = String(shopkeeperEmail || '').trim().toLowerCase();
    if (shopkeeperPhone !== undefined) shop.shopkeeperPhone = String(shopkeeperPhone || '').trim();
    if (notes !== undefined) shop.notes = String(notes || '').trim();
    if (image !== undefined || logo !== undefined) {
      const resolvedImage = String(image !== undefined ? image : logo).trim();
      shop.image = resolvedImage;
      shop.logo = resolvedImage;
    }

    if (category) {
      const validCategories = Shop.schema.path('category').enumValues || ['Grocery'];
      if (!validCategories.includes(category)) {
        return res.status(400).json({ success: false, message: 'Invalid shop category.' });
      }
      shop.category = category;
    }

    if (location) {
      if (!isValidPoint(location)) {
        return res.status(400).json({
          success: false,
          message: 'Valid GeoJSON location [longitude (-180..180), latitude (-90..90)] is required.'
        });
      }
      shop.location = {
        type: 'Point',
        coordinates: [Number(location.coordinates[0]), Number(location.coordinates[1])]
      };
    }

    if (commissionRate !== undefined) {
      const commRate = Number(commissionRate);
      if (!Number.isFinite(commRate) || commRate < 0 || commRate > 100) {
        return res.status(400).json({ success: false, message: 'Commission rate must be between 0% and 100%.' });
      }
      shop.commissionRate = commRate;
    }

    if (operatingHours && typeof operatingHours === 'object') {
      shop.operatingHours = {
        opensAt: operatingHours.opensAt || shop.operatingHours.opensAt,
        closesAt: operatingHours.closesAt || shop.operatingHours.closesAt
      };
    }

    if (town) {
      if (!mongoose.Types.ObjectId.isValid(town)) {
        return res.status(400).json({ success: false, message: 'Invalid town ID format.' });
      }
      const townDoc = await Town.findById(town);
      if (!townDoc) {
        return res.status(400).json({ success: false, message: 'Referenced town does not exist.' });
      }
      shop.town = townDoc._id;
    }

    // Manager Reassignment
    if (manager && manager.toString() !== shop.manager.toString()) {
      if (!mongoose.Types.ObjectId.isValid(manager)) {
        return res.status(400).json({ success: false, message: 'Invalid manager ID format.' });
      }
      const newManager = await User.findById(manager);
      if (!newManager || newManager.role !== 'shop_manager' || !newManager.isActive) {
        return res.status(400).json({ success: false, message: 'Assigned user must be an active shop_manager.' });
      }

      // Check if new manager is already assigned elsewhere
      const existingAssignment = await Shop.findOne({ _id: { $ne: shopId }, manager: newManager._id, isActive: true });
      if (existingAssignment) {
        return res.status(400).json({
          success: false,
          message: `Manager is already assigned to active shop '${existingAssignment.name}'.`
        });
      }

      // Unlink previous manager
      await User.findByIdAndUpdate(shop.manager, { shop: null });

      // Link new manager
      newManager.shop = shop._id;
      newManager.town = shop.town;
      await newManager.save();

      shop.manager = newManager._id;
    }

    await shop.save();
    await syncShopkeeperForShop(shop);

    const updatedShop = await Shop.findById(shop._id)
      .populate('town', 'name district')
      .populate('manager', 'name email phone');

    res.json({
      success: true,
      message: 'Shop updated successfully.',
      data: updatedShop
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to update shop.', error: err.message });
  }
});

/**
 * PATCH /api/admin/shops/:shopId/status
 * Activates or deactivates a shop with active order safeguards.
 */
router.patch('/shops/:shopId/status', async (req, res) => {
  try {
    const { shopId } = req.params;
    const { isActive } = req.body;

    if (!mongoose.Types.ObjectId.isValid(shopId)) {
      return res.status(400).json({ success: false, message: 'Invalid shop ID format.' });
    }

    if (isActive === undefined) {
      return res.status(400).json({ success: false, message: 'isActive boolean flag is required.' });
    }

    const shop = await Shop.findById(shopId);
    if (!shop) {
      return res.status(404).json({ success: false, message: 'Shop not found.' });
    }

    const targetStatus = Boolean(isActive);

    // Safeguard: Check active orders before deactivation
    if (!targetStatus) {
      const activeOrdersCount = await Order.countDocuments({
        shop: shopId,
        status: { $in: ['pending', 'confirmed', 'preparing', 'ready_for_pickup', 'out_for_delivery'] }
      });

      if (activeOrdersCount > 0) {
        return res.status(400).json({
          success: false,
          message: `Cannot deactivate shop with ${activeOrdersCount} ongoing order(s). Fulfill or cancel orders first.`
        });
      }
    }

    shop.isActive = targetStatus;
    await shop.save();

    // Broadcast status change via Socket.IO scoped to town and shop rooms
    try {
      const io = require('../socket').getIO();
      if (io) {
        const townIdStr = (shop.town?._id || shop.town).toString();
        const shopIdStr = shop._id.toString();
        const payload = {
          shopId: shopIdStr,
          townId: townIdStr,
          isAcceptingOrders: shop.isAcceptingOrders,
          isActive: shop.isActive
        };
        io.to(`town:${townIdStr}`).emit('shop:status_changed', payload);
        io.to(`town:${townIdStr}:public`).emit('shop:status_changed', payload);
        io.to(`shop:${shopIdStr}`).emit('shop:status_changed', payload);
      }
    } catch {}

    res.json({
      success: true,
      message: `Shop ${targetStatus ? 'activated' : 'deactivated'} successfully.`,
      data: shop
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to update shop status.', error: err.message });
  }
});


// ============================================================================
// 3. USER, MANAGER & RIDER ADMINISTRATION
// ============================================================================

/**
 * GET /api/admin/users
 * Lists platform users across roles with filtering and pagination.
 * Password hashes are strictly excluded.
 */
router.get('/users', async (req, res) => {
  try {
    const { page, limit, skip } = getPagination(req);
    const filter = {};
    const andClauses = [];

    if (req.query.role) {
      const validRoles = ['customer', 'rider', 'shop_manager', 'super_admin'];
      if (validRoles.includes(req.query.role)) {
        filter.role = req.query.role;
      }
    }

    if (req.query.town && mongoose.Types.ObjectId.isValid(req.query.town)) {
      filter.town = req.query.town;
    }

    if (req.query.shop && mongoose.Types.ObjectId.isValid(req.query.shop)) {
      andClauses.push({ $or: [{ shop: req.query.shop }, { shops: req.query.shop }] });
    }

    if (req.query.isActive !== undefined && req.query.isActive !== '') {
      filter.isActive = req.query.isActive === 'true';
    }

    if (req.query.search && String(req.query.search).trim()) {
      const safe = String(req.query.search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      andClauses.push({
        $or: [
          { name: { $regex: safe, $options: 'i' } },
          { email: { $regex: safe, $options: 'i' } },
          { phone: { $regex: safe, $options: 'i' } }
        ]
      });
    }

    if (andClauses.length > 0) {
      filter.$and = andClauses;
    }

    const [total, users, roleAgg] = await Promise.all([
      User.countDocuments(filter),
      User.find(filter)
        .select('-passwordHash')
        .populate('town', 'name district')
        .populate('shop', 'name category')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      User.aggregate([{ $group: { _id: '$role', count: { $sum: 1 } } }])
    ]);

    const roleCounts = { all: 0, customer: 0, rider: 0, shop_manager: 0, super_admin: 0 };
    roleAgg.forEach((r) => {
      if (r._id && Object.prototype.hasOwnProperty.call(roleCounts, r._id)) {
        roleCounts[r._id] = r.count;
      }
      roleCounts.all += r.count;
    });

    res.json({
      success: true,
      count: users.length,
      total,
      page,
      limit,
      pages: Math.ceil(total / limit) || 1,
      roleCounts,
      data: users
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to retrieve users.', error: err.message });
  }
});

/**
 * PATCH /api/admin/shops/:shopId/manager
 * Dedicated endpoint to assign or reassign a Shop Manager.
 */
router.patch('/shops/:shopId/manager', async (req, res) => {
  try {
    const { shopId } = req.params;
    const { managerId } = req.body;

    if (!mongoose.Types.ObjectId.isValid(shopId)) {
      return res.status(400).json({ success: false, message: 'Invalid shop ID format.' });
    }
    if (!managerId || !mongoose.Types.ObjectId.isValid(managerId)) {
      return res.status(400).json({ success: false, message: 'Valid managerId is required.' });
    }

    const [shop, manager] = await Promise.all([
      Shop.findById(shopId),
      User.findById(managerId)
    ]);

    if (!shop) return res.status(404).json({ success: false, message: 'Shop not found.' });
    if (!manager) return res.status(404).json({ success: false, message: 'Manager user not found.' });
    if (manager.role !== 'shop_manager') {
      return res.status(400).json({ success: false, message: 'User does not possess the shop_manager role.' });
    }
    if (!manager.isActive) {
      return res.status(400).json({ success: false, message: 'Manager account is deactivated.' });
    }

    // Unlink old manager if different
    if (shop.manager && shop.manager.toString() !== manager._id.toString()) {
      await User.findByIdAndUpdate(shop.manager, { shop: null });
    }

    // Link new manager
    manager.shop = shop._id;
    manager.town = shop.town;
    await manager.save();

    shop.manager = manager._id;
    await shop.save();

    const populated = await Shop.findById(shopId)
      .populate('manager', 'name email phone')
      .populate('town', 'name district');

    res.json({
      success: true,
      message: 'Shop manager assigned successfully.',
      data: populated
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to assign shop manager.', error: err.message });
  }
});

// =============================================================================
// LOCATION / TOWN MANAGERS (SUPER ADMIN GOVERNANCE)
// Exactly one Location Manager per Town/Place
// =============================================================================

/**
 * GET /api/admin/managers
 * Lists all Location Managers across towns, their assigned town, and shop count.
 */
router.get('/managers', async (req, res) => {
  try {
    const { page, limit, skip } = getPagination(req);
    const filter = { role: 'shop_manager' };

    if (req.query.town && mongoose.Types.ObjectId.isValid(req.query.town)) {
      filter.town = req.query.town;
    }
    if (req.query.isActive !== undefined && req.query.isActive !== '') {
      filter.isActive = req.query.isActive === 'true';
    }
    if (req.query.search) {
      const safe = req.query.search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.$or = [
        { name: { $regex: safe, $options: 'i' } },
        { email: { $regex: safe, $options: 'i' } },
        { phone: { $regex: safe, $options: 'i' } }
      ];
    }

    const [total, managers] = await Promise.all([
      User.countDocuments(filter),
      User.find(filter)
        .select('-passwordHash')
        .populate('town', 'name district location serviceRadiusKm isActive')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean()
    ]);

    const managersWithShopCount = await Promise.all(
      managers.map(async (m) => {
        const shopCount = m.town ? await Shop.countDocuments({ town: m.town._id, isActive: true }) : 0;
        return {
          ...m,
          shopCount
        };
      })
    );

    res.json({
      success: true,
      count: managersWithShopCount.length,
      total,
      page,
      limit,
      pages: Math.ceil(total / limit) || 1,
      data: managersWithShopCount
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to retrieve location managers.', error: err.message });
  }
});

/**
 * POST /api/admin/managers
 * Provisions a new Location Manager and binds them strictly 1-to-1 to a Town.
 */
router.post('/managers', async (req, res) => {
  try {
    const { name, email, phone, password, town, townId } = req.body;
    const targetTownId = town || townId;

    if (!name || !name.trim()) return res.status(400).json({ success: false, message: 'Manager name is required.' });
    if (!email || !email.trim()) return res.status(400).json({ success: false, message: 'Manager email is required.' });
    if (!password || password.length < 6) return res.status(400).json({ success: false, message: 'Password must be at least 6 characters.' });

    if (!targetTownId || !mongoose.Types.ObjectId.isValid(targetTownId)) {
      return res.status(400).json({ success: false, message: 'Valid town reference is required.' });
    }

    const townDoc = await Town.findById(targetTownId);
    if (!townDoc) {
      return res.status(404).json({ success: false, message: 'Referenced town does not exist.' });
    }

    // Enforce 1 Location = 1 Location Manager
    const existingManager = await User.findOne({ town: townDoc._id, role: 'shop_manager', isActive: true });
    if (existingManager) {
      return res.status(409).json({
        success: false,
        message: `Location '${townDoc.name}' already has an assigned manager ('${existingManager.name}'). Exactly one manager is permitted per location.`
      });
    }

    const existingEmail = await User.findOne({ email: email.toLowerCase().trim() });
    if (existingEmail) {
      return res.status(409).json({ success: false, message: 'User with this email already exists.' });
    }

    const passwordHash = await bcrypt.hash(password, 12);

    const manager = await User.create({
      name: name.trim(),
      email: email.toLowerCase().trim(),
      phone: (phone || '').trim(),
      passwordHash,
      role: 'shop_manager', // Location Manager
      town: townDoc._id,
      shop: null,
      isActive: true
    });

    // Update town's manager reference
    townDoc.manager = manager._id;
    await townDoc.save();

    const populated = await User.findById(manager._id)
      .select('-passwordHash')
      .populate('town', 'name district location serviceRadiusKm');

    res.status(201).json({
      success: true,
      message: `Location Manager created successfully for ${townDoc.name}.`,
      data: populated
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to create location manager.', error: err.message });
  }
});

/**
 * PATCH /api/admin/managers/:managerId
 * Updates Location Manager profile or reassigns their town.
 */
router.patch('/managers/:managerId', async (req, res) => {
  try {
    const { managerId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(managerId)) {
      return res.status(400).json({ success: false, message: 'Invalid manager ID format.' });
    }

    const manager = await User.findOne({ _id: managerId, role: 'shop_manager' });
    if (!manager) {
      return res.status(404).json({ success: false, message: 'Location Manager not found.' });
    }

    const { name, phone, password, town, townId, isActive } = req.body;
    const targetTownId = town !== undefined ? town : townId;

    if (name && name.trim()) manager.name = name.trim();
    if (phone !== undefined) manager.phone = String(phone).trim();
    if (password && password.length >= 6) {
      manager.passwordHash = await bcrypt.hash(password, 12);
    }
    if (isActive !== undefined) {
      manager.isActive = Boolean(isActive);
    }

    if (targetTownId && mongoose.Types.ObjectId.isValid(targetTownId) && (!manager.town || manager.town.toString() !== targetTownId.toString())) {
      const newTown = await Town.findById(targetTownId);
      if (!newTown) {
        return res.status(404).json({ success: false, message: 'Destination town does not exist.' });
      }

      // Check if destination town already has an assigned manager
      const existingInNewTown = await User.findOne({ _id: { $ne: manager._id }, town: newTown._id, role: 'shop_manager', isActive: true });
      if (existingInNewTown) {
        return res.status(409).json({
          success: false,
          message: `Destination town '${newTown.name}' already has an active manager ('${existingInNewTown.name}').`
        });
      }

      // Unbind old town if any
      if (manager.town) {
        await Town.findByIdAndUpdate(manager.town, { manager: null });
      }

      manager.town = newTown._id;
      newTown.manager = manager._id;
      await newTown.save();
    }

    await manager.save();

    const populated = await User.findById(manager._id)
      .select('-passwordHash')
      .populate('town', 'name district location serviceRadiusKm');

    res.json({
      success: true,
      message: 'Location Manager updated successfully.',
      data: populated
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to update location manager.', error: err.message });
  }
});

/**
 * PATCH /api/admin/managers/:managerId/status
 * Activates or deactivates a Location Manager (clears town assignment on deactivation).
 */
router.patch('/managers/:managerId/status', async (req, res) => {
  try {
    const { managerId } = req.params;
    const { isActive } = req.body;

    if (!mongoose.Types.ObjectId.isValid(managerId)) {
      return res.status(400).json({ success: false, message: 'Invalid manager ID format.' });
    }
    if (isActive === undefined) {
      return res.status(400).json({ success: false, message: 'isActive boolean flag is required.' });
    }

    const manager = await User.findOne({ _id: managerId, role: 'shop_manager' });
    if (!manager) {
      return res.status(404).json({ success: false, message: 'Location Manager not found.' });
    }

    const targetStatus = Boolean(isActive);

    if (!targetStatus) {
      manager.isActive = false;
      if (manager.town) {
        await Town.findByIdAndUpdate(manager.town, { manager: null });
      }
    } else {
      if (manager.town) {
        const existingActive = await User.findOne({
          _id: { $ne: manager._id },
          town: manager.town,
          role: 'shop_manager',
          isActive: true
        });
        if (existingActive) {
          return res.status(409).json({
            success: false,
            message: `Cannot reactivate: town already has active manager '${existingActive.name}'.`
          });
        }
        await Town.findByIdAndUpdate(manager.town, { manager: manager._id });
      }
      manager.isActive = true;
    }

    await manager.save();

    const populated = await User.findById(manager._id)
      .select('-passwordHash')
      .populate('town', 'name district location serviceRadiusKm');

    res.json({
      success: true,
      message: `Location Manager ${targetStatus ? 'activated' : 'deactivated'} successfully.`,
      data: populated
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to update manager status.', error: err.message });
  }
});

/**
 * DELETE /api/admin/managers/:managerId
 * Permanently deletes Location Manager account and clears town assignment.
 */
router.delete('/managers/:managerId', async (req, res) => {
  try {
    const { managerId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(managerId)) {
      return res.status(400).json({ success: false, message: 'Invalid manager ID format.' });
    }

    const manager = await User.findOne({ _id: managerId, role: 'shop_manager' });
    if (!manager) {
      return res.status(404).json({ success: false, message: 'Location Manager not found.' });
    }

    if (manager.town) {
      await Town.findByIdAndUpdate(manager.town, { manager: null });
    }
    await User.deleteOne({ _id: manager._id });

    res.json({
      success: true,
      message: 'Location Manager deleted permanently.'
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to delete location manager.', error: err.message });
  }
});

/**
 * GET /api/admin/riders
 * Lists delivery partners across towns with operational dispatch metrics.
 */
router.get('/riders', async (req, res) => {
  try {
    const { page, limit, skip } = getPagination(req);
    const filter = { role: 'rider' };

    if (req.query.town && mongoose.Types.ObjectId.isValid(req.query.town)) {
      filter.town = req.query.town;
    }
    if (req.query.isActive !== undefined && req.query.isActive !== '') {
      filter.isActive = req.query.isActive === 'true';
    }
    if (req.query.search) {
      const safe = req.query.search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.$or = [
        { name: { $regex: safe, $options: 'i' } },
        { email: { $regex: safe, $options: 'i' } },
        { phone: { $regex: safe, $options: 'i' } }
      ];
    }

    const [total, riders] = await Promise.all([
      User.countDocuments(filter),
      User.find(filter)
        .select('-passwordHash')
        .populate('town', 'name district')
        .sort({ name: 1 })
        .skip(skip)
        .limit(limit)
        .lean()
    ]);

    // Attach active/completed stats, pending COD, and per-day pickup-to-delivery KM
    const riderIds = riders.map((r) => r._id);
    const [orderAgg, dailyReport] = await Promise.all([
      riderIds.length > 0
        ? Order.aggregate([
            { $match: { rider: { $in: riderIds } } },
            {
              $group: {
                _id: '$rider',
                activeDeliveriesCount: {
                  $sum: {
                    $cond: [
                      { $in: ['$status', ['confirmed', 'preparing', 'ready_for_pickup', 'out_for_delivery']] },
                      1,
                      0
                    ]
                  }
                },
                completedDeliveriesCount: {
                  $sum: { $cond: [{ $eq: ['$status', 'delivered'] }, 1, 0] }
                },
                pendingCodAmount: {
                  $sum: {
                    $cond: [
                      {
                        $and: [
                          { $eq: ['$status', 'delivered'] },
                          { $eq: ['$payment.method', 'COD'] },
                          { $eq: ['$payment.depositStatus', 'held_by_rider'] }
                        ]
                      },
                      '$totalAmount',
                      0
                    ]
                  }
                }
              }
            }
          ])
        : Promise.resolve([]),
      getRiderDailyTravelStats(riderIds, req.query.date)
    ]);

    const aggMap = {};
    orderAgg.forEach((row) => {
      aggMap[String(row._id)] = row;
    });

    const ridersWithStats = riders.map((r) => {
      const rKey = String(r._id);
      const oStats = aggMap[rKey] || {
        activeDeliveriesCount: 0,
        completedDeliveriesCount: 0,
        pendingCodAmount: 0
      };
      const dailyStats = dailyReport.byRiderId[rKey] || {
        dailyDistanceKm: 0,
        dailyDeliveredCount: 0,
        dailyTrips: []
      };

      return {
        ...r,
        activeDeliveries: oStats.activeDeliveriesCount,
        dailyDate: dailyReport.dateStr,
        dailyDistanceKm: dailyStats.dailyDistanceKm,
        dailyDeliveredCount: dailyStats.dailyDeliveredCount,
        dailyTrips: dailyStats.dailyTrips,
        stats: {
          activeDeliveriesCount: oStats.activeDeliveriesCount,
          completedDeliveriesCount: oStats.completedDeliveriesCount,
          pendingCodAmount: oStats.pendingCodAmount,
          dailyDistanceKm: dailyStats.dailyDistanceKm,
          dailyDeliveredCount: dailyStats.dailyDeliveredCount
        }
      };
    });

    res.json({
      success: true,
      selectedDate: dailyReport.dateStr,
      count: ridersWithStats.length,
      total,
      page,
      limit,
      pages: Math.ceil(total / limit) || 1,
      data: ridersWithStats
    });
  } catch (err) {
    res.status(err.status || 500).json({ success: false, message: err.message || 'Failed to retrieve riders.', error: err.message });
  }
});

/**
 * POST /api/admin/riders
 * Provisions a new delivery rider account (cross-town capable; base town is optional).
 */
router.post('/riders', async (req, res) => {
  try {
    const { name, email, phone, password, town } = req.body;

    if (!name || !name.trim()) return res.status(400).json({ success: false, message: 'Rider name is required.' });
    if (!email || !email.trim()) return res.status(400).json({ success: false, message: 'Rider email is required.' });
    if (!password || password.length < 6) return res.status(400).json({ success: false, message: 'Password must be at least 6 characters.' });

    let townId = null;
    if (town && String(town).trim()) {
      if (!mongoose.Types.ObjectId.isValid(town)) {
        return res.status(400).json({ success: false, message: 'Invalid town reference.' });
      }
      const townDoc = await Town.findById(town);
      if (!townDoc) {
        return res.status(400).json({ success: false, message: 'Referenced town does not exist.' });
      }
      townId = townDoc._id;
    }

    const existingUser = await User.findOne({ email: email.toLowerCase().trim() });
    if (existingUser) {
      return res.status(409).json({ success: false, message: 'User with this email already exists.' });
    }

    const passwordHash = await bcrypt.hash(password, 12);

    const rider = await User.create({
      name: name.trim(),
      email: email.toLowerCase().trim(),
      phone: (phone || '').trim(),
      passwordHash,
      role: 'rider',
      town: townId,
      isActive: true
    });

    const populated = await User.findById(rider._id)
      .select('-passwordHash')
      .populate('town', 'name district');

    res.status(201).json({
      success: true,
      message: 'Rider created successfully.',
      data: populated
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to create rider.', error: err.message });
  }
});

/**
 * PATCH /api/admin/riders/:riderId
 * Updates rider profile and station town with active delivery transfer safeguards.
 */
router.patch('/riders/:riderId', async (req, res) => {
  try {
    const { riderId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(riderId)) {
      return res.status(400).json({ success: false, message: 'Invalid rider ID format.' });
    }

    const rider = await User.findOne({ _id: riderId, role: 'rider' });
    if (!rider) {
      return res.status(404).json({ success: false, message: 'Rider not found.' });
    }

    const { name, phone, town } = req.body;

    if (name && name.trim()) rider.name = name.trim();
    if (phone !== undefined) rider.phone = phone.trim();

    if (town !== undefined && String(town || '') !== (rider.town ? rider.town.toString() : '')) {
      if (!town || !String(town).trim()) {
        rider.town = null;
      } else {
        if (!mongoose.Types.ObjectId.isValid(town)) {
          return res.status(400).json({ success: false, message: 'Invalid town ID format.' });
        }
        const townDoc = await Town.findById(town);
        if (!townDoc) {
          return res.status(400).json({ success: false, message: 'Referenced town does not exist.' });
        }
        rider.town = townDoc._id;
      }
    }

    await rider.save();

    const populated = await User.findById(rider._id)
      .select('-passwordHash')
      .populate('town', 'name district');

    res.json({
      success: true,
      message: 'Rider updated successfully.',
      data: populated
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to update rider.', error: err.message });
  }
});

/**
 * PATCH /api/admin/riders/:riderId/status
 * Activates or deactivates a delivery rider with active delivery safeguards.
 */
router.patch('/riders/:riderId/status', async (req, res) => {
  try {
    const { riderId } = req.params;
    const { isActive } = req.body;

    if (!mongoose.Types.ObjectId.isValid(riderId)) {
      return res.status(400).json({ success: false, message: 'Invalid rider ID format.' });
    }
    if (isActive === undefined) {
      return res.status(400).json({ success: false, message: 'isActive boolean flag is required.' });
    }

    const rider = await User.findOne({ _id: riderId, role: 'rider' });
    if (!rider) {
      return res.status(404).json({ success: false, message: 'Rider not found.' });
    }

    const targetStatus = Boolean(isActive);

    // Safeguard: Cannot deactivate rider with active assigned deliveries
    if (!targetStatus) {
      const activeDeliveries = await Order.countDocuments({
        rider: riderId,
        status: { $in: ['ready_for_pickup', 'out_for_delivery'] }
      });
      if (activeDeliveries > 0) {
        return res.status(400).json({
          success: false,
          message: `Cannot deactivate rider with ${activeDeliveries} active assigned delivery task(s). Reassign or complete deliveries first.`
        });
      }
    }

    rider.isActive = targetStatus;
    await rider.save();

    const populated = await User.findById(rider._id)
      .select('-passwordHash')
      .populate('town', 'name district');

    res.json({
      success: true,
      message: `Rider ${targetStatus ? 'activated' : 'deactivated'} successfully.`,
      data: populated
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to update rider status.', error: err.message });
  }
});

/**
 * DELETE /api/admin/riders/:riderId
 * Permanently deletes a delivery rider account if they have no active assigned deliveries.
 */
router.delete('/riders/:riderId', async (req, res) => {
  try {
    const { riderId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(riderId)) {
      return res.status(400).json({ success: false, message: 'Invalid rider ID format.' });
    }

    const rider = await User.findOne({ _id: riderId, role: 'rider' });
    if (!rider) {
      return res.status(404).json({ success: false, message: 'Rider not found.' });
    }

    const activeDeliveries = await Order.countDocuments({
      rider: riderId,
      status: { $in: ['ready_for_pickup', 'out_for_delivery'] }
    });
    if (activeDeliveries > 0) {
      return res.status(400).json({
        success: false,
        message: `Cannot delete rider with ${activeDeliveries} active assigned delivery task(s). Reassign or complete deliveries first.`
      });
    }

    await User.deleteOne({ _id: rider._id });

    res.json({
      success: true,
      message: 'Rider account deleted permanently.'
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to delete rider.', error: err.message });
  }
});


// ============================================================================
// 4. PLATFORM-WIDE ORDER ADMINISTRATION
// ============================================================================

/**
 * GET /api/admin/orders
 * Super Admin inspection of orders across all towns and shops.
 */
router.get('/orders', async (req, res) => {
  try {
    const { page, limit, skip } = getPagination(req);
    const filter = {};
    const andClauses = [];

    if (req.query.town && mongoose.Types.ObjectId.isValid(req.query.town)) {
      filter.town = req.query.town;
    }
    if (req.query.shop && mongoose.Types.ObjectId.isValid(req.query.shop)) {
      andClauses.push({ $or: [{ shop: req.query.shop }, { shops: req.query.shop }] });
    }
    if (req.query.rider && mongoose.Types.ObjectId.isValid(req.query.rider)) {
      filter.rider = req.query.rider;
    }
    if (req.query.status) {
      filter.status = req.query.status;
    } else if (req.query.includeAwaitingPayment !== 'true') {
      // Separate abandoned/unpaid UPI checkouts from fulfillable operational orders by default
      filter.status = { $ne: 'awaiting_payment' };
    }
    if (req.query.paymentStatus) {
      filter['payment.status'] = req.query.paymentStatus;
    }
    if (req.query.refundStatus) {
      filter['payment.refundStatus'] = req.query.refundStatus;
    }
    if (req.query.depositStatus) {
      filter['payment.depositStatus'] = req.query.depositStatus;
    }

    if (req.query.search && String(req.query.search).trim()) {
      const rawQ = String(req.query.search).trim();
      const safeRegex = rawQ.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const normalizedOrderQuery = rawQ.replace(/^#/, '').trim();
      const searchConditions = [
        { customerName: { $regex: safeRegex, $options: 'i' } },
        { phone: { $regex: safeRegex, $options: 'i' } }
      ];
      if (/^[a-f0-9]{4,24}$/i.test(normalizedOrderQuery)) {
        if (mongoose.Types.ObjectId.isValid(normalizedOrderQuery)) {
          searchConditions.push({ _id: new mongoose.Types.ObjectId(normalizedOrderQuery) });
        } else {
          searchConditions.push({
            $expr: {
              $regexMatch: {
                input: { $toString: '$_id' },
                regex: `${normalizedOrderQuery}$`,
                options: 'i'
              }
            }
          });
        }
      }
      andClauses.push({ $or: searchConditions });
    }

    if (andClauses.length > 0) {
      filter.$and = andClauses;
    }

    if (req.query.startDate || req.query.endDate) {
      filter.createdAt = {};
      if (req.query.startDate) {
        filter.createdAt.$gte = new Date(req.query.startDate);
      }
      if (req.query.endDate) {
        filter.createdAt.$lte = new Date(req.query.endDate);
      }
    }

    const [total, awaitingPaymentCount, pendingRefundCount, orders] = await Promise.all([
      Order.countDocuments(filter),
      Order.countDocuments({ status: 'awaiting_payment' }),
      Order.countDocuments({ 'payment.refundStatus': 'pending_manual' }),
      Order.find(filter)
        .populate('customer', 'name email phone')
        .populate('shop', 'name category address phone')
        .populate('shops', 'name category address phone')
        .populate('town', 'name district')
        .populate('rider', 'name phone')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean()
    ]);

    res.json({
      success: true,
      count: orders.length,
      total,
      awaitingPaymentCount,
      pendingRefundCount,
      page,
      limit,
      pages: Math.ceil(total / limit) || 1,
      data: orders
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to retrieve orders.', error: err.message });
  }
});

/**
 * GET /api/admin/orders/:orderId
 * Full administrative order details including items, pricing snapshots, financials, and inventory tracking.
 */
router.get('/orders/:orderId', async (req, res) => {
  try {
    const { orderId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(400).json({ success: false, message: 'Invalid order ID format.' });
    }

    const order = await Order.findById(orderId)
      .populate('customer', 'name email phone')
      .populate('shop', 'name category address phone location')
      .populate('shops', 'name category address phone location')
      .populate('town', 'name district')
      .populate('rider', 'name phone')
      .populate('statusHistory.actor', 'name role')
      .lean();

    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found.' });
    }

    res.json({
      success: true,
      data: order
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to retrieve order details.', error: err.message });
  }
});


// ============================================================================
// 5. COD DEPOSIT MONITORING
// ============================================================================

/**
 * GET /api/admin/cod-reconciliation
 * Comprehensive COD deposit monitoring and reconciliation visibility.
 * Implements administrative monitoring only; state mutations are governed by documented policy.
 */
router.get('/cod-reconciliation', async (req, res) => {
  try {
    const { page, limit, skip } = getPagination(req);
    const filter = { 'payment.method': 'COD' };

    if (req.query.town && mongoose.Types.ObjectId.isValid(req.query.town)) {
      filter.town = new mongoose.Types.ObjectId(req.query.town);
    }
    if (req.query.shop && mongoose.Types.ObjectId.isValid(req.query.shop)) {
      filter.shop = new mongoose.Types.ObjectId(req.query.shop);
    }
    if (req.query.rider && mongoose.Types.ObjectId.isValid(req.query.rider)) {
      filter.rider = new mongoose.Types.ObjectId(req.query.rider);
    }
    if (req.query.depositStatus) {
      filter['payment.depositStatus'] = req.query.depositStatus;
    }
    if (req.query.paymentStatus) {
      filter['payment.status'] = req.query.paymentStatus;
    }

    if (req.query.startDate || req.query.endDate) {
      filter.createdAt = {};
      if (req.query.startDate) filter.createdAt.$gte = new Date(req.query.startDate);
      if (req.query.endDate) filter.createdAt.$lte = new Date(req.query.endDate);
    }

    // Aggregate summary totals across all matching records
    const summaryAgg = await Order.aggregate([
      { $match: filter },
      {
        $group: {
          _id: null,
          totalCodOrders: { $sum: 1 },
          totalCodAmount: { $sum: '$totalAmount' },
          collectedAmount: {
            $sum: {
              $cond: [{ $eq: ['$payment.status', 'collected'] }, '$totalAmount', 0]
            }
          },
          pendingCollectionAmount: {
            $sum: {
              $cond: [{ $eq: ['$payment.status', 'pending'] }, '$totalAmount', 0]
            }
          },
          heldByRiderAmount: {
            $sum: {
              $cond: [{ $eq: ['$payment.depositStatus', 'held_by_rider'] }, '$totalAmount', 0]
            }
          },
          depositedAtShopAmount: {
            $sum: {
              $cond: [{ $eq: ['$payment.depositStatus', 'deposited_at_shop'] }, '$totalAmount', 0]
            }
          },
          settledAmount: {
            $sum: {
              $cond: [{ $eq: ['$payment.depositStatus', 'settled'] }, '$totalAmount', 0]
            }
          }
        }
      }
    ]);

    const summary = summaryAgg[0] || {
      totalCodOrders: 0,
      totalCodAmount: 0,
      collectedAmount: 0,
      pendingCollectionAmount: 0,
      heldByRiderAmount: 0,
      depositedAtShopAmount: 0,
      settledAmount: 0
    };
    delete summary._id;

    // Fetch paginated order records
    const [total, orders] = await Promise.all([
      Order.countDocuments(filter),
      Order.find(filter)
        .select('totalAmount subtotal deliveryFee status payment shop town rider createdAt')
        .populate('shop', 'name category')
        .populate('town', 'name district')
        .populate('rider', 'name phone')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean()
    ]);

    res.json({
      success: true,
      summary,
      count: orders.length,
      total,
      page,
      limit,
      pages: Math.ceil(total / limit) || 1,
      data: orders
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to retrieve COD reconciliation data.', error: err.message });
  }
});


// ============================================================================
// 6. FINANCIAL ANALYTICS & P&L APIS
// ============================================================================

/**
 * GET /api/admin/analytics/overview
 * Platform-wide KPIs, delivered order financial breakdown, and COD holdings.
 */
router.get('/analytics/overview', async (req, res) => {
  try {
    // 1. Order status counts
    const statusCounts = await Order.aggregate([
      { $group: { _id: '$status', count: { $sum: 1 } } }
    ]);

    const ordersByStatus = {
      pending: 0,
      confirmed: 0,
      preparing: 0,
      ready_for_pickup: 0,
      out_for_delivery: 0,
      delivered: 0,
      cancelled: 0
    };
    let totalOrders = 0;
    statusCounts.forEach(s => {
      ordersByStatus[s._id] = s.count;
      totalOrders += s.count;
    });

    // 2. Financial metrics on DELIVERED orders only (realized earnings)
    const financialAgg = await Order.aggregate([
      { $match: { status: 'delivered' } },
      {
        $group: {
          _id: null,
          grossOrderValue: { $sum: '$totalAmount' },
          grossSales: { $sum: '$subtotal' },
          totalWholesaleValue: { $sum: '$financials.totalWholesaleValue' },
          realizedProductMargin: { $sum: '$financials.totalProductMargin' },
          deliveryFeeRevenue: { $sum: '$deliveryFee' },
          realizedCommissionRevenue: { $sum: '$financials.platformCommissionAmount' },
          shopPayoutTotal: { $sum: '$financials.shopPayoutAmount' },
          riderPayoutTotal: { $sum: '$financials.riderPayoutAmount' },
          platformNetProfit: { $sum: '$financials.platformNetProfit' }
        }
      }
    ]);

    const fin = financialAgg[0] || {
      grossOrderValue: 0,
      grossSales: 0,
      totalWholesaleValue: 0,
      realizedProductMargin: 0,
      deliveryFeeRevenue: 0,
      realizedCommissionRevenue: 0,
      shopPayoutTotal: 0,
      riderPayoutTotal: 0,
      platformNetProfit: 0
    };

    // Platform Net Contribution = Commission Revenue + (Delivery Fee Revenue - Rider Payout Total)
    const platformDeliveryMargin = fin.deliveryFeeRevenue - fin.riderPayoutTotal;
    const netPlatformRevenue = fin.realizedCommissionRevenue + platformDeliveryMargin;

    // 3. COD Deposit metrics across platform
    const codAgg = await Order.aggregate([
      { $match: { 'payment.method': 'COD' } },
      {
        $group: {
          _id: null,
          totalCollectedCod: {
            $sum: { $cond: [{ $eq: ['$payment.status', 'collected'] }, '$totalAmount', 0] }
          },
          pendingCodCollection: {
            $sum: { $cond: [{ $eq: ['$payment.status', 'pending'] }, '$totalAmount', 0] }
          },
          codHeldByRiders: {
            $sum: { $cond: [{ $eq: ['$payment.depositStatus', 'held_by_rider'] }, '$totalAmount', 0] }
          },
          codDepositedAtShops: {
            $sum: { $cond: [{ $eq: ['$payment.depositStatus', 'deposited_at_shop'] }, '$totalAmount', 0] }
          },
          codSettled: {
            $sum: { $cond: [{ $eq: ['$payment.depositStatus', 'settled'] }, '$totalAmount', 0] }
          }
        }
      }
    ]);

    const cod = codAgg[0] || {
      totalCollectedCod: 0,
      pendingCodCollection: 0,
      codHeldByRiders: 0,
      codDepositedAtShops: 0,
      codSettled: 0
    };

    // 4. Entity counts
    const [activeTowns, activeShops, activeRiders] = await Promise.all([
      Town.countDocuments({ isActive: true }),
      Shop.countDocuments({ isActive: true }),
      User.countDocuments({ role: 'rider', isActive: true })
    ]);

    res.json({
      success: true,
      data: {
        platform: {
          totalOrders,
          ordersByStatus,
          deliveredOrders: ordersByStatus.delivered,
          cancelledOrders: ordersByStatus.cancelled,
          activeTowns,
          activeShops,
          activeRiders
        },
        financials: {
          grossOrderValue: fin.grossOrderValue,
          grossSales: fin.grossSales,
          totalWholesaleValue: fin.totalWholesaleValue || fin.shopPayoutTotal,
          realizedProductMargin: fin.realizedProductMargin || fin.realizedCommissionRevenue,
          deliveryFeeRevenue: fin.deliveryFeeRevenue,
          realizedCommissionRevenue: fin.realizedCommissionRevenue,
          shopPayoutTotal: fin.shopPayoutTotal,
          riderPayoutTotal: fin.riderPayoutTotal,
          platformDeliveryMargin,
          netPlatformRevenue,
          accountingNote: 'Calculated from delivered order snapshots. Pending and cancelled orders excluded.'
        },
        cod: {
          totalCollectedCod: cod.totalCollectedCod,
          pendingCodCollection: cod.pendingCodCollection,
          codHeldByRiders: cod.codHeldByRiders,
          codDepositedAtShops: cod.codDepositedAtShops,
          codSettled: cod.codSettled
        }
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to retrieve analytics overview.', error: err.message });
  }
});

/**
 * GET /api/admin/analytics/revenue
 * Time-series revenue, commission, and merchant payouts.
 */
router.get('/analytics/revenue', async (req, res) => {
  try {
    const matchFilter = { status: 'delivered' };

    if (req.query.town && mongoose.Types.ObjectId.isValid(req.query.town)) {
      matchFilter.town = new mongoose.Types.ObjectId(req.query.town);
    }
    if (req.query.shop && mongoose.Types.ObjectId.isValid(req.query.shop)) {
      matchFilter.shop = new mongoose.Types.ObjectId(req.query.shop);
    }

    if (req.query.startDate || req.query.endDate) {
      matchFilter.createdAt = {};
      if (req.query.startDate) matchFilter.createdAt.$gte = new Date(req.query.startDate);
      if (req.query.endDate) matchFilter.createdAt.$lte = new Date(req.query.endDate);
    }

    const groupByFormat = req.query.groupBy === 'monthly' ? '%Y-%m' : '%Y-%m-%d';

    const timeSeries = await Order.aggregate([
      { $match: matchFilter },
      {
        $group: {
          _id: { $dateToString: { format: groupByFormat, date: '$createdAt' } },
          orderCount: { $sum: 1 },
          grossSales: { $sum: '$subtotal' },
          deliveryFees: { $sum: '$deliveryFee' },
          totalRevenue: { $sum: '$totalAmount' },
          commissionRevenue: { $sum: '$financials.platformCommissionAmount' },
          riderPayouts: { $sum: '$financials.riderPayoutAmount' },
          shopPayouts: { $sum: '$financials.shopPayoutAmount' }
        }
      },
      {
        $project: {
          _id: 0,
          date: '$_id',
          orderCount: 1,
          grossSales: 1,
          deliveryFees: 1,
          totalRevenue: 1,
          commissionRevenue: 1,
          riderPayouts: 1,
          shopPayouts: 1,
          platformContribution: {
            $add: [
              '$commissionRevenue',
              { $subtract: ['$deliveryFees', '$riderPayouts'] }
            ]
          }
        }
      },
      { $sort: { date: 1 } }
    ]);

    res.json({
      success: true,
      data: timeSeries
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to retrieve revenue analytics.', error: err.message });
  }
});

/**
 * GET /api/admin/analytics/towns
 * Town-level operational and financial performance breakdown.
 */
router.get('/analytics/towns', async (req, res) => {
  try {
    const towns = await Town.find().sort({ name: 1 }).lean();

    const townStats = await Promise.all(towns.map(async (t) => {
      const townId = t._id;

      const [activeShops, activeRiders, orderAgg] = await Promise.all([
        Shop.countDocuments({ town: townId, isActive: true }),
        User.countDocuments({ town: townId, role: 'rider', isActive: true }),
        Order.aggregate([
          { $match: { town: townId } },
          {
            $group: {
              _id: null,
              totalOrders: { $sum: 1 },
              deliveredOrders: {
                $sum: { $cond: [{ $eq: ['$status', 'delivered'] }, 1, 0] }
              },
              cancelledOrders: {
                $sum: { $cond: [{ $eq: ['$status', 'cancelled'] }, 1, 0] }
              },
              grossOrderValue: {
                $sum: { $cond: [{ $eq: ['$status', 'delivered'] }, '$totalAmount', 0] }
              },
              commissionRevenue: {
                $sum: { $cond: [{ $eq: ['$status', 'delivered'] }, '$financials.platformCommissionAmount', 0] }
              }
            }
          }
        ])
      ]);

      const o = orderAgg[0] || {
        totalOrders: 0,
        deliveredOrders: 0,
        cancelledOrders: 0,
        grossOrderValue: 0,
        commissionRevenue: 0
      };

      return {
        townId: t._id,
        townName: t.name,
        district: t.district,
        isActive: t.isActive,
        activeShops,
        activeRiders,
        totalOrders: o.totalOrders,
        deliveredOrders: o.deliveredOrders,
        cancelledOrders: o.cancelledOrders,
        grossOrderValue: o.grossOrderValue,
        commissionRevenue: o.commissionRevenue
      };
    }));

    res.json({
      success: true,
      data: townStats
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to retrieve town analytics.', error: err.message });
  }
});

/**
 * GET /api/admin/analytics/shops
 * Shop-level performance, sales quantities, and commission reporting.
 */
router.get('/analytics/shops', async (req, res) => {
  try {
    const { page, limit, skip } = getPagination(req);
    const filter = {};
    if (req.query.town && mongoose.Types.ObjectId.isValid(req.query.town)) {
      filter.town = req.query.town;
    }

    const [total, shops] = await Promise.all([
      Shop.countDocuments(filter),
      Shop.find(filter)
        .populate('town', 'name district')
        .sort({ name: 1 })
        .skip(skip)
        .limit(limit)
        .lean()
    ]);

    const shopAnalytics = await Promise.all(shops.map(async (s) => {
      const orderAgg = await Order.aggregate([
        { $match: { shop: s._id } },
        {
          $group: {
            _id: null,
            totalOrders: { $sum: 1 },
            deliveredOrders: {
              $sum: { $cond: [{ $eq: ['$status', 'delivered'] }, 1, 0] }
            },
            cancelledOrders: {
              $sum: { $cond: [{ $eq: ['$status', 'cancelled'] }, 1, 0] }
            },
            grossSales: {
              $sum: { $cond: [{ $eq: ['$status', 'delivered'] }, '$subtotal', 0] }
            },
            commissionPaid: {
              $sum: { $cond: [{ $eq: ['$status', 'delivered'] }, '$financials.platformCommissionAmount', 0] }
            },
            netShopPayout: {
              $sum: { $cond: [{ $eq: ['$status', 'delivered'] }, '$financials.shopPayoutAmount', 0] }
            },
            unitsSold: {
              $sum: {
                $cond: [
                  { $eq: ['$status', 'delivered'] },
                  { $sum: '$items.quantity' },
                  0
                ]
              }
            }
          }
        }
      ]);

      const o = orderAgg[0] || {
        totalOrders: 0,
        deliveredOrders: 0,
        cancelledOrders: 0,
        grossSales: 0,
        commissionPaid: 0,
        netShopPayout: 0,
        unitsSold: 0
      };

      return {
        shopId: s._id,
        shopName: s.name,
        townName: s.town ? s.town.name : '',
        category: s.category,
        commissionRate: s.commissionRate,
        isActive: s.isActive,
        totalOrders: o.totalOrders,
        deliveredOrders: o.deliveredOrders,
        cancelledOrders: o.cancelledOrders,
        grossSales: o.grossSales,
        commissionPaid: o.commissionPaid,
        netShopPayout: o.netShopPayout,
        unitsSold: o.unitsSold
      };
    }));

    res.json({
      success: true,
      count: shopAnalytics.length,
      total,
      page,
      limit,
      pages: Math.ceil(total / limit) || 1,
      data: shopAnalytics
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to retrieve shop analytics.', error: err.message });
  }
});

/**
 * GET /api/admin/analytics/riders
 * Rider performance, COD collection, and assigned delivery stats.
 */
router.get('/analytics/riders', async (req, res) => {
  try {
    const { page, limit, skip } = getPagination(req);
    const filter = { role: 'rider' };
    if (req.query.town && mongoose.Types.ObjectId.isValid(req.query.town)) {
      filter.town = req.query.town;
    }

    const [total, riders] = await Promise.all([
      User.countDocuments(filter),
      User.find(filter)
        .select('-passwordHash')
        .populate('town', 'name district')
        .sort({ name: 1 })
        .skip(skip)
        .limit(limit)
        .lean()
    ]);

    const riderAnalytics = await Promise.all(riders.map(async (r) => {
      const orderAgg = await Order.aggregate([
        { $match: { rider: r._id } },
        {
          $group: {
            _id: null,
            assignedOrders: { $sum: 1 },
            deliveredOrders: {
              $sum: { $cond: [{ $eq: ['$status', 'delivered'] }, 1, 0] }
            },
            pendingDeliveries: {
              $sum: {
                $cond: [
                  { $in: ['$status', ['ready_for_pickup', 'out_for_delivery']] },
                  1,
                  0
                ]
              }
            },
            codCollected: {
              $sum: {
                $cond: [
                  { $eq: ['$payment.status', 'collected'] },
                  '$totalAmount',
                  0
                ]
              }
            },
            codHeld: {
              $sum: {
                $cond: [
                  { $eq: ['$payment.depositStatus', 'held_by_rider'] },
                  '$totalAmount',
                  0
                ]
              }
            },
            riderPayoutEarned: {
              $sum: {
                $cond: [
                  { $eq: ['$status', 'delivered'] },
                  '$financials.riderPayoutAmount',
                  0
                ]
              }
            }
          }
        }
      ]);

      const o = orderAgg[0] || {
        assignedOrders: 0,
        deliveredOrders: 0,
        pendingDeliveries: 0,
        codCollected: 0,
        codHeld: 0,
        riderPayoutEarned: 0
      };

      return {
        riderId: r._id,
        riderName: r.name,
        riderPhone: r.phone,
        townName: r.town ? r.town.name : '',
        isActive: r.isActive,
        assignedOrders: o.assignedOrders,
        deliveredOrders: o.deliveredOrders,
        pendingDeliveries: o.pendingDeliveries,
        codCollected: o.codCollected,
        codHeld: o.codHeld,
        riderPayoutEarned: o.riderPayoutEarned
      };
    }));

    res.json({
      success: true,
      count: riderAnalytics.length,
      total,
      page,
      limit,
      pages: Math.ceil(total / limit) || 1,
      data: riderAnalytics
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to retrieve rider analytics.', error: err.message });
  }
});


// ============================================================================
// 7. SUPER ADMIN CONSOLIDATED DASHBOARD API
// ============================================================================

/**
 * GET /api/admin/dashboard
 * Consolidated dashboard payload powering the Super Admin portal.
 */
router.get('/dashboard', async (req, res) => {
  try {
    // 1. Entity and KPI counts
    const [totalOrders, deliveredOrders, cancelledOrders, activeTowns, activeShops, activeRiders] = await Promise.all([
      Order.countDocuments(),
      Order.countDocuments({ status: 'delivered' }),
      Order.countDocuments({ status: 'cancelled' }),
      Town.countDocuments({ isActive: true }),
      Shop.countDocuments({ isActive: true }),
      User.countDocuments({ role: 'rider', isActive: true })
    ]);

    // 2. Orders by status
    const statusCounts = await Order.aggregate([
      { $group: { _id: '$status', count: { $sum: 1 } } }
    ]);
    const ordersByStatus = {
      pending: 0,
      confirmed: 0,
      preparing: 0,
      ready_for_pickup: 0,
      out_for_delivery: 0,
      delivered: 0,
      cancelled: 0
    };
    statusCounts.forEach(s => {
      ordersByStatus[s._id] = s.count;
    });

    // 3. Realized revenue on delivered orders
    const revAgg = await Order.aggregate([
      { $match: { status: 'delivered' } },
      {
        $group: {
          _id: null,
          grossRevenue: { $sum: '$totalAmount' },
          commissionRevenue: { $sum: '$financials.platformCommissionAmount' },
          deliveryFees: { $sum: '$deliveryFee' },
          riderPayouts: { $sum: '$financials.riderPayoutAmount' }
        }
      }
    ]);
    const rev = revAgg[0] || { grossRevenue: 0, commissionRevenue: 0, deliveryFees: 0, riderPayouts: 0 };
    const netPlatformRevenue = rev.commissionRevenue + (rev.deliveryFees - rev.riderPayouts);

    // 4. COD Summary
    const codAgg = await Order.aggregate([
      { $match: { 'payment.method': 'COD' } },
      {
        $group: {
          _id: null,
          totalCollected: {
            $sum: { $cond: [{ $eq: ['$payment.status', 'collected'] }, '$totalAmount', 0] }
          },
          heldByRiders: {
            $sum: { $cond: [{ $eq: ['$payment.depositStatus', 'held_by_rider'] }, '$totalAmount', 0] }
          },
          depositedAtShops: {
            $sum: { $cond: [{ $eq: ['$payment.depositStatus', 'deposited_at_shop'] }, '$totalAmount', 0] }
          },
          settled: {
            $sum: { $cond: [{ $eq: ['$payment.depositStatus', 'settled'] }, '$totalAmount', 0] }
          }
        }
      }
    ]);
    const codSummary = codAgg[0] || { totalCollected: 0, heldByRiders: 0, depositedAtShops: 0, settled: 0 };
    delete codSummary._id;

    // 5. Recent 10 Orders
    const recentOrders = await Order.find()
      .select('customerName totalAmount status payment.status payment.depositStatus shop town createdAt')
      .populate('shop', 'name category')
      .populate('town', 'name district')
      .sort({ createdAt: -1 })
      .limit(10)
      .lean();

    res.json({
      success: true,
      data: {
        kpis: {
          totalOrders,
          deliveredOrders,
          cancelledOrders,
          activeTowns,
          activeShops,
          activeRiders,
          grossRevenue: rev.grossRevenue,
          netPlatformRevenue
        },
        ordersByStatus,
        codSummary,
        recentOrders
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to retrieve dashboard data.', error: err.message });
  }
});

// ============================================================================
// 10. HOMEPAGE SHOWCASE BANNER MANAGEMENT APIS
// ============================================================================
router.use('/homepage-showcase', require('./showcase'));

// ============================================================================
// 11. SUPER ADMIN PROFILE & SECURITY APIS
// ============================================================================

/**
 * PUT /api/admin/profile/password
 * Direct endpoint for Super Admin to rotate password.
 */
router.put('/profile/password', async (req, res) => {
  try {
    const { currentPassword, newPassword, confirmPassword } = req.body;

    if (!currentPassword || !newPassword) {
      return res.status(400).json({ success: false, message: 'Current password and new password are required.' });
    }

    if (confirmPassword !== undefined && newPassword !== confirmPassword) {
      return res.status(400).json({ success: false, message: 'New password and confirmation password do not match.' });
    }

    if (typeof newPassword !== 'string' || newPassword.length < 8) {
      return res.status(400).json({ success: false, message: 'New password must be at least 8 characters long.' });
    }

    const hasLetter = /[a-zA-Z]/.test(newPassword);
    const hasNumber = /[0-9]/.test(newPassword);
    if (!hasLetter || !hasNumber) {
      return res.status(400).json({ success: false, message: 'New password must contain both letters and at least one number.' });
    }

    const user = await User.findById(req.user._id).select('+passwordHash');
    if (!user) {
      return res.status(404).json({ success: false, message: 'Super admin account not found.' });
    }

    const isCurrentMatch = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!isCurrentMatch) {
      return res.status(400).json({ success: false, message: 'Current password is incorrect. Please verify and try again.' });
    }

    const isSameAsOld = await bcrypt.compare(newPassword, user.passwordHash);
    if (isSameAsOld) {
      return res.status(400).json({ success: false, message: 'New password cannot be identical to your current password.' });
    }

    user.passwordHash = await bcrypt.hash(newPassword, 12);
    user.passwordChangedAt = new Date();
    await user.save();

    res.json({
      success: true,
      message: 'Super admin password updated successfully.',
      passwordChangedAt: user.passwordChangedAt
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to update super admin password.', error: err.message });
  }
});

// ============================================================================
// 11. SUPER ADMIN CUSTOMER PUSH BROADCASTS
// ============================================================================

/**
 * POST /api/admin/notifications/broadcast
 * Sends a promotional/general push notification to all active customers.
 * Supports optional transient banner image upload (not saved in Notification DB).
 */
router.post('/notifications/broadcast', singleImage('image'), async (req, res) => {
  try {
    const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    const rawMessage = req.body?.message !== undefined ? req.body.message : req.body?.body;
    const message = typeof rawMessage === 'string' ? rawMessage.trim() : '';

    if (!title) {
      return res.status(400).json({ success: false, message: 'Notification title is required.' });
    }
    if (!message) {
      return res.status(400).json({ success: false, message: 'Notification message is required.' });
    }

    let imageUrl = typeof req.body?.imageUrl === 'string' ? req.body.imageUrl.trim() : '';
    let tempPublicId = null;

    if (req.file && req.file.buffer && isCloudinaryConfigured()) {
      const uploaded = await uploadImageBuffer(req.file.buffer, {
        folder: 'jesfi/tmp-broadcasts'
      });
      imageUrl = uploaded.secure_url;
      tempPublicId = uploaded.public_id;
    }

    const result = await notificationService.broadcastToAllCustomers({
      title,
      message,
      screen: req.body?.screen || 'Home',
      productId: req.body?.productId,
      category: req.body?.category,
      route: req.body?.route,
      sentBy: req.user._id,
      imageUrl: imageUrl || undefined
    });

    // Clean up temporary uploaded image after 60s so it is not stored permanently
    if (tempPublicId) {
      const cleanupTimer = setTimeout(() => {
        cloudinary.uploader.destroy(tempPublicId).catch(() => {});
      }, 60 * 1000);
      if (cleanupTimer.unref) cleanupTimer.unref();
    }

    res.status(201).json({
      success: true,
      message: 'Broadcast notification sent to customers.',
      data: result
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: err.message || 'Failed to send broadcast notification.'
    });
  }
});

/**
 * GET /api/admin/notifications/broadcasts
 * Returns recent customer broadcast history for the Super Admin panel.
 */
router.get('/notifications/broadcasts', async (req, res) => {
  try {
    const history = await notificationService.getBroadcastHistory(req.query);
    res.json({ success: true, ...history });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: err.message || 'Failed to load broadcast history.'
    });
  }
});

// ============================================================================
// 12. DELIVERY PRICING RATE CONFIGURATION (₹/km)
// ============================================================================

/**
 * GET /api/admin/settings/delivery-rate
 * Returns the active platform delivery rate per km.
 */
router.get('/settings/delivery-rate', async (_req, res) => {
  try {
    const defaultFixedFee = await deliveryPricingService.getDeliveryRatePerKm();
    res.json({
      success: true,
      data: {
        ratePerKm: defaultFixedFee,
        defaultFixedFee,
        isFixedDefault: true
      }
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: err.message || 'Failed to fetch default fixed delivery charge.'
    });
  }
});

/**
 * PUT /api/admin/settings/delivery-rate
 * Updates the platform-wide default fixed delivery charge (₹0 to ₹1000).
 */
router.put('/settings/delivery-rate', async (req, res) => {
  try {
    const rawVal = req.body?.defaultFixedFee !== undefined ? req.body.defaultFixedFee : req.body?.ratePerKm;
    const defaultFixedFee = await deliveryPricingService.setDeliveryRatePerKm(
      rawVal,
      req.user._id
    );
    res.json({
      success: true,
      message: `Default fixed delivery charge updated to ₹${defaultFixedFee} across the platform.`,
      data: {
        ratePerKm: defaultFixedFee,
        defaultFixedFee,
        isFixedDefault: true
      }
    });
  } catch (err) {
    const statusCode = err?.statusCode || 500;
    res.status(statusCode).json({
      success: false,
      message: err.message || 'Failed to update default fixed delivery charge.'
    });
  }
});

/**
 * GET /api/admin/settings/category-delivery-fees
 * Returns per-category fixed delivery fee overrides (OFF/ON + fixed ₹ amount).
 */
router.get('/settings/category-delivery-fees', async (_req, res) => {
  try {
    const fees = await deliveryPricingService.getCategoryFixedDeliveryFees();
    res.json({
      success: true,
      data: {
        categories: deliveryPricingService.DELIVERY_CATEGORIES,
        fees
      }
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: err.message || 'Failed to fetch category fixed delivery fees.'
    });
  }
});

/**
 * PUT /api/admin/settings/category-delivery-fees
 * Updates per-category fixed delivery fee overrides (OFF/ON + fixed ₹ amount).
 */
router.put('/settings/category-delivery-fees', async (req, res) => {
  try {
    const payload = req.body?.fees || req.body;
    const fees = await deliveryPricingService.setCategoryFixedDeliveryFees(
      payload,
      req.user._id
    );
    res.json({
      success: true,
      message: 'Category fixed delivery fee settings updated across the platform.',
      data: {
        categories: deliveryPricingService.DELIVERY_CATEGORIES,
        fees
      }
    });
  } catch (err) {
    const statusCode = err?.statusCode || 500;
    res.status(statusCode).json({
      success: false,
      message: err.message || 'Failed to update category fixed delivery fees.'
    });
  }
});

// ============================================================================
// 13. COUPON CODE MANAGEMENT (SUPER ADMIN)
// ============================================================================

router.get('/coupons', async (_req, res) => {
  try {
    const coupons = await Coupon.find({}).sort({ createdAt: -1 }).lean();
    res.json({
      success: true,
      data: coupons.map((c) => ({
        id: c._id.toString(),
        code: c.code,
        discountAmount: c.discountAmount,
        isActive: c.isActive !== false,
        usageCount: Number(c.usageCount) || (Array.isArray(c.usedBy) ? c.usedBy.length : 0),
        createdAt: c.createdAt
      }))
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: err.message || 'Failed to load coupon codes.'
    });
  }
});

router.post('/coupons', async (req, res) => {
  try {
    const code = String(req.body?.code || '').trim().toUpperCase();
    const discountAmount = Number(req.body?.discountAmount);

    if (!/^[A-Z0-9]{6}$/.test(code)) {
      return res.status(400).json({
        success: false,
        message: 'Coupon code must be exactly 6 uppercase letters or digits.'
      });
    }
    if (!Number.isFinite(discountAmount) || discountAmount < 1) {
      return res.status(400).json({
        success: false,
        message: 'Discount amount must be at least ₹1.'
      });
    }

    const coupon = await Coupon.create({
      code,
      discountAmount: Math.round(discountAmount * 100) / 100,
      isActive: true,
      createdBy: req.user._id
    });

    res.status(201).json({
      success: true,
      message: `Coupon ${coupon.code} (₹${coupon.discountAmount} off) created.`,
      data: {
        id: coupon._id.toString(),
        code: coupon.code,
        discountAmount: coupon.discountAmount,
        isActive: coupon.isActive,
        usageCount: 0,
        createdAt: coupon.createdAt
      }
    });
  } catch (err) {
    if (err?.code === 11000) {
      return res.status(409).json({
        success: false,
        message: 'This 6-character coupon code already exists.'
      });
    }
    res.status(500).json({
      success: false,
      message: err.message || 'Failed to create coupon code.'
    });
  }
});

router.delete('/coupons/:id', async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid coupon ID.' });
    }
    const deleted = await Coupon.findByIdAndDelete(id);
    if (!deleted) {
      return res.status(404).json({ success: false, message: 'Coupon not found.' });
    }
    res.json({
      success: true,
      message: `Coupon ${deleted.code} has been removed and is no longer available.`
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: err.message || 'Failed to delete coupon code.'
    });
  }
});

module.exports = router;
