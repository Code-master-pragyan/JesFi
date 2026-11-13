const router = require('express').Router();
const mongoose = require('mongoose');
const Product = require('../models/Product');
const Shop = require('../models/Shop');
const Town = require('../models/Town');
const { auth, allow } = require('../middleware');
const { isValidCoordinate, calculateDistanceKm } = require('../utils/geo');

/**
 * Format a sanitized Product payload for public/customer discovery.
 * Strips sensitive internal costPrice and financial metadata.
 */
function sanitizeProduct(product, distanceKm = null) {
  const shopObj = product.shop && typeof product.shop === 'object'
    ? {
        id: product.shop._id || product.shop.id,
        name: product.shop.name,
        category: product.shop.category,
        address: product.shop.address,
        location: product.shop.location
      }
    : {
        id: product.shop
      };

  const townObj = product.town && typeof product.town === 'object'
    ? {
        id: product.town._id || product.town.id,
        name: product.town.name,
        district: product.town.district
      }
    : {
        id: product.town
      };

  const formatted = {
    id: product._id || product.id,
    name: product.name,
    category: product.category,
    description: product.description || '',
    unit: product.unit || '1 unit',
    price: product.price,
    originalPrice: product.originalPrice !== undefined ? product.originalPrice : null,
    stock: product.stock,
    image: product.image || '',
    isAvailable: product.isAvailable,
    shop: shopObj,
    town: townObj
  };

  if (distanceKm !== null && Number.isFinite(distanceKm)) {
    formatted.distanceKm = distanceKm;
  }

  return formatted;
}

/**
 * GET /api/products/categories
 * Returns distinct available product categories, optionally filtered by town or shop.
 */
router.get('/categories', async (req, res) => {
  try {
    const { townId, shopId } = req.query;
    const filter = { isAvailable: true, stock: { $gt: 0 } };

    if (townId) {
      if (!mongoose.Types.ObjectId.isValid(townId)) {
        return res.status(400).json({ success: false, message: 'Invalid town ID format.' });
      }
      filter.town = new mongoose.Types.ObjectId(townId);
    }

    if (shopId) {
      if (!mongoose.Types.ObjectId.isValid(shopId)) {
        return res.status(400).json({ success: false, message: 'Invalid shop ID format.' });
      }
      filter.shop = new mongoose.Types.ObjectId(shopId);
    }

    const categories = await Product.distinct('category', filter);
    const sorted = ['All', ...categories.filter(Boolean).sort((a, b) => a.localeCompare(b))];

    res.json({
      success: true,
      data: sorted
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve product categories.'
    });
  }
});

/**
 * GET /api/products
 * Discovers products with multi-store isolation, town/shop scoping,
 * search, pagination, and customer distance enrichment.
 */
router.get('/', async (req, res) => {
  try {
    const {
      townId,
      shopId,
      category,
      search,
      lat,
      lng,
      page = 1,
      limit = 20,
      sort = 'name_asc'
    } = req.query;

    // Validate coordinates if supplied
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

    // Multi-store tenancy validation
    let targetTownId = null;
    if (townId) {
      if (!mongoose.Types.ObjectId.isValid(townId)) {
        return res.status(400).json({
          success: false,
          message: 'Invalid town ID format.'
        });
      }
      const townDoc = await Town.findOne({ _id: townId, isActive: true }).lean();
      if (!townDoc) {
        return res.status(404).json({
          success: false,
          message: 'Town not found or is currently inactive.'
        });
      }
      targetTownId = townDoc._id;
    }

    let targetShopId = null;
    if (shopId) {
      if (!mongoose.Types.ObjectId.isValid(shopId)) {
        return res.status(400).json({
          success: false,
          message: 'Invalid shop ID format.'
        });
      }
      const shopDoc = await Shop.findOne({ _id: shopId, isActive: true }).lean();
      if (!shopDoc) {
        return res.status(404).json({
          success: false,
          message: 'Shop not found or is currently inactive.'
        });
      }

      // Enforce cross-town isolation
      if (targetTownId && shopDoc.town.toString() !== targetTownId.toString()) {
        return res.status(400).json({
          success: false,
          message: 'Requested shop does not belong to the designated town.'
        });
      }
      targetShopId = shopDoc._id;
      if (!targetTownId) {
        targetTownId = shopDoc.town;
      }
    }

    // Resolve active shops and towns to prevent displaying products from inactive entities
    const activeTownQuery = { isActive: true };
    if (targetTownId) {
      activeTownQuery._id = targetTownId;
    }
    const activeTowns = await Town.find(activeTownQuery).select('_id name district').lean();
    const activeTownIds = activeTowns.map(t => t._id);

    if (activeTownIds.length === 0) {
      return res.json({
        success: true,
        data: [],
        pagination: {
          page: 1,
          limit: Math.max(1, parseInt(limit) || 20),
          total: 0,
          totalPages: 0
        }
      });
    }

    const activeShopQuery = {
      town: { $in: activeTownIds },
      isActive: true
    };
    if (targetShopId) {
      activeShopQuery._id = targetShopId;
    }
    const activeShops = await Shop.find(activeShopQuery)
      .select('_id name category address location town')
      .lean();
    const activeShopIds = activeShops.map(s => s._id);

    if (activeShopIds.length === 0) {
      return res.json({
        success: true,
        data: [],
        pagination: {
          page: 1,
          limit: Math.max(1, parseInt(limit) || 20),
          total: 0,
          totalPages: 0
        }
      });
    }

    // Build distance lookup map for active shops
    const shopDistanceMap = {};
    const shopMap = {};
    for (const s of activeShops) {
      shopMap[s._id.toString()] = s;
      if (hasCoords && s.location && Array.isArray(s.location.coordinates)) {
        const sLng = s.location.coordinates[0];
        const sLat = s.location.coordinates[1];
        shopDistanceMap[s._id.toString()] = calculateDistanceKm(customerLat, customerLng, sLat, sLng);
      }
    }

    // Construct Product Query Filter
    const productFilter = {
      shop: { $in: activeShopIds },
      town: { $in: activeTownIds },
      isAvailable: true,
      stock: { $gt: 0 }
    };

    if (category && category !== 'All') {
      productFilter.category = String(category).trim();
    }

    if (search && String(search).trim()) {
      const safe = String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      productFilter.$or = [
        { name: { $regex: safe, $options: 'i' } },
        { description: { $regex: safe, $options: 'i' } }
      ];
    }

    // Pagination numbers
    const parsedPage = Math.max(1, parseInt(page) || 1);
    const parsedLimit = Math.min(100, Math.max(1, parseInt(limit) || 20));

    // Handle distance-based sorting
    const isDistanceSort = sort === 'distance_asc' || sort === 'distance';

    if (isDistanceSort && hasCoords) {
      // For distance sort across shops: retrieve matching products, enrich with distance, and paginate in memory
      const matchingProducts = await Product.find(productFilter)
        .populate('shop', 'name category address location')
        .populate('town', 'name district')
        .select('-costPrice -__v')
        .lean();

      const enriched = matchingProducts.map(p => {
        const sId = p.shop?._id ? p.shop._id.toString() : (p.shop ? p.shop.toString() : '');
        const dist = shopDistanceMap[sId] !== undefined ? shopDistanceMap[sId] : null;
        return {
          product: p,
          distanceKm: dist
        };
      });

      enriched.sort((a, b) => {
        const distA = a.distanceKm !== null ? a.distanceKm : 999999;
        const distB = b.distanceKm !== null ? b.distanceKm : 999999;
        if (distA !== distB) return distA - distB;
        return a.product.name.localeCompare(b.product.name);
      });

      const total = enriched.length;
      const totalPages = Math.ceil(total / parsedLimit);
      const startIdx = (parsedPage - 1) * parsedLimit;
      const paginatedItems = enriched.slice(startIdx, startIdx + parsedLimit);

      return res.json({
        success: true,
        data: paginatedItems.map(item => sanitizeProduct(item.product, item.distanceKm)),
        pagination: {
          page: parsedPage,
          limit: parsedLimit,
          total,
          totalPages
        }
      });
    }

    // Standard database-level sorting
    let sortObj = { name: 1 };
    if (sort === 'price_asc') {
      sortObj = { price: 1, name: 1 };
    } else if (sort === 'price_desc') {
      sortObj = { price: -1, name: 1 };
    }

    const [total, products] = await Promise.all([
      Product.countDocuments(productFilter),
      Product.find(productFilter)
        .populate('shop', 'name category address location')
        .populate('town', 'name district')
        .select('-costPrice -__v')
        .sort(sortObj)
        .skip((parsedPage - 1) * parsedLimit)
        .limit(parsedLimit)
        .lean()
    ]);

    const totalPages = Math.ceil(total / parsedLimit);

    const data = products.map(p => {
      const sId = p.shop?._id ? p.shop._id.toString() : (p.shop ? p.shop.toString() : '');
      const dist = shopDistanceMap[sId] !== undefined ? shopDistanceMap[sId] : null;
      return sanitizeProduct(p, dist);
    });

    res.json({
      success: true,
      data,
      pagination: {
        page: parsedPage,
        limit: parsedLimit,
        total,
        totalPages
      }
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve products.'
    });
  }
});

/**
 * GET /api/products/:id
 * Retrieves individual product details for customers without costPrice.
 */
router.get('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { lat, lng } = req.query;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid product ID format.'
      });
    }

    const product = await Product.findOne({ _id: id, isAvailable: true })
      .populate('shop', 'name category address location isActive')
      .populate('town', 'name district isActive')
      .select('-costPrice -__v')
      .lean();

    if (!product || !product.shop || !product.shop.isActive || !product.town || !product.town.isActive) {
      return res.status(404).json({
        success: false,
        message: 'Product not found or is currently unavailable.'
      });
    }

    let distanceKm = null;
    if (lat !== undefined && lng !== undefined && isValidCoordinate(lat, lng)) {
      const sLng = product.shop.location && product.shop.location.coordinates ? product.shop.location.coordinates[0] : 0;
      const sLat = product.shop.location && product.shop.location.coordinates ? product.shop.location.coordinates[1] : 0;
      distanceKm = calculateDistanceKm(Number(lat), Number(lng), sLat, sLng);
    }

    res.json({
      success: true,
      data: sanitizeProduct(product, distanceKm)
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve product details.'
    });
  }
});

/**
 * POST /api/products
 * Merchant Product Creation.
 * Access: super_admin or shop_manager.
 */
router.post('/', auth, allow('super_admin', 'shop_manager'), async (req, res) => {
  try {
    let targetShopId;
    if (req.user.role === 'shop_manager') {
      targetShopId = req.user.shop?._id || req.user.shop;
      if (!targetShopId) {
        return res.status(403).json({ success: false, message: 'Shop manager account has no assigned shop.' });
      }
    } else {
      targetShopId = req.body.shop;
      if (!targetShopId || !mongoose.Types.ObjectId.isValid(targetShopId)) {
        return res.status(400).json({ success: false, message: 'Valid shop ID is required for product creation.' });
      }
    }

    const shop = await Shop.findById(targetShopId);
    if (!shop) {
      return res.status(404).json({ success: false, message: 'Target shop does not exist.' });
    }

    const productData = {
      ...req.body,
      shop: shop._id,
      town: shop.town
    };

    const product = await Product.create(productData);
    res.status(201).json({
      success: true,
      data: sanitizeProduct(product)
    });
  } catch (err) {
    res.status(400).json({
      success: false,
      message: err.message
    });
  }
});

/**
 * PATCH /api/products/:id
 * Merchant Product Update.
 * Access: super_admin or shop_manager.
 */
router.patch('/:id', auth, allow('super_admin', 'shop_manager'), async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid product ID format.' });
    }

    const product = await Product.findById(id);
    if (!product) {
      return res.status(404).json({ success: false, message: 'Product not found.' });
    }

    // Enforce shop manager ownership
    if (req.user.role === 'shop_manager') {
      const managerShopId = req.user.shop?._id || req.user.shop;
      if (product.shop.toString() !== managerShopId.toString()) {
        return res.status(403).json({ success: false, message: 'Access denied. You can only modify products belonging to your shop.' });
      }
    }

    // Do not allow reassigning shop or town via PATCH
    delete req.body.shop;
    delete req.body.town;

    const updated = await Product.findByIdAndUpdate(id, req.body, { new: true, runValidators: true });
    res.json({
      success: true,
      data: sanitizeProduct(updated)
    });
  } catch (err) {
    res.status(400).json({
      success: false,
      message: err.message
    });
  }
});

/**
 * DELETE /api/products/:id
 * Merchant Product Deletion.
 * Access: super_admin or shop_manager.
 */
router.delete('/:id', auth, allow('super_admin', 'shop_manager'), async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid product ID format.' });
    }

    const product = await Product.findById(id);
    if (!product) {
      return res.status(404).json({ success: false, message: 'Product not found.' });
    }

    // Enforce shop manager ownership
    if (req.user.role === 'shop_manager') {
      const managerShopId = req.user.shop?._id || req.user.shop;
      if (product.shop.toString() !== managerShopId.toString()) {
        return res.status(403).json({ success: false, message: 'Access denied. You can only delete products belonging to your shop.' });
      }
    }

    await Product.findByIdAndDelete(id);
    res.json({
      success: true,
      message: 'Product deleted successfully.'
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Failed to delete product.'
    });
  }
});

module.exports = router;
