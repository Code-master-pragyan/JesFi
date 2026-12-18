const router = require('express').Router();
const mongoose = require('mongoose');
const Product = require('../models/Product');
const Shop = require('../models/Shop');
const Town = require('../models/Town');
const Review = require('../models/Review');
const { auth, allow } = require('../middleware');
const { isValidCoordinate, calculateDistanceKm } = require('../utils/geo');
const { getRoadDistanceAndDuration } = require('../services/googleRoutesService');

function sanitizeVariantList(rawVariants, fallbackWholesale = 0) {
  if (!Array.isArray(rawVariants)) return [];
  return rawVariants
    .filter((v) => v && String(v.label || '').trim() && Number.isFinite(Number(v.price)) && Number(v.price) >= 0)
    .map((v) => ({
      label: String(v.label).trim(),
      price: Number(v.price),
      originalPrice:
        v.originalPrice !== undefined && v.originalPrice !== null && v.originalPrice !== '' && Number(v.originalPrice) >= 0
          ? Number(v.originalPrice)
          : undefined,
      wholesalePrice:
        v.wholesalePrice !== undefined && v.wholesalePrice !== null && v.wholesalePrice !== '' && Number(v.wholesalePrice) >= 0
          ? Number(v.wholesalePrice)
          : fallbackWholesale,
      stock:
        v.stock !== undefined && v.stock !== null && v.stock !== '' && Number(v.stock) >= 0
          ? Number(v.stock)
          : undefined
    }));
}

function sanitizeColorVariantList(rawColorVariants, fallbackWholesale = 0) {
  if (!Array.isArray(rawColorVariants)) return [];
  return rawColorVariants
    .filter((cv) => cv && String(cv.colorName || '').trim() && Number.isFinite(Number(cv.price)) && Number(cv.price) >= 0)
    .map((cv) => {
      const cvWholesale =
        cv.wholesalePrice !== undefined && cv.wholesalePrice !== null && cv.wholesalePrice !== '' && Number(cv.wholesalePrice) >= 0
          ? Number(cv.wholesalePrice)
          : fallbackWholesale;
      const cvImages = Array.isArray(cv.images)
        ? cv.images.map((u) => String(u || '').trim()).filter(Boolean)
        : [];
      return {
        colorName: String(cv.colorName).trim(),
        images: cvImages,
        price: Number(cv.price),
        originalPrice:
          cv.originalPrice !== undefined && cv.originalPrice !== null && cv.originalPrice !== '' && Number(cv.originalPrice) >= 0
            ? Number(cv.originalPrice)
            : undefined,
        wholesalePrice: cvWholesale,
        stock:
          cv.stock !== undefined && cv.stock !== null && cv.stock !== '' && Number(cv.stock) >= 0
            ? Number(cv.stock)
            : undefined,
        variants: sanitizeVariantList(cv.variants, cvWholesale)
      };
    });
}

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

  // Universal 5.0-star default rating (real delivered soldCount & ratingCount only; no mock counts)
  const idStr = String(product._id || product.id || product.name || '');
  let hash = 0;
  for (let i = 0; i < idStr.length; i++) {
    hash = (hash << 5) - hash + idStr.charCodeAt(i);
    hash |= 0;
  }
  const abs = Math.abs(hash);
  const defaultRating = 5.0;

  let defaultDelivery = '10 mins';
  if (distanceKm !== null && Number.isFinite(distanceKm)) {
    if (distanceKm < 1.5) defaultDelivery = '10 mins';
    else if (distanceKm < 3.0) defaultDelivery = '12 mins';
    else if (distanceKm < 5.0) defaultDelivery = '15 mins';
    else defaultDelivery = `${Math.round(distanceKm * 4 + 6)} mins`;
  } else {
    const times = ['8 mins', '10 mins', '12 mins', '15 mins'];
    defaultDelivery = times[abs % times.length];
  }

  const resolvedPrice = product.retailPrice !== undefined ? product.retailPrice : product.price;
  const resolvedOriginal = product.originalPrice !== undefined ? product.originalPrice : null;
  const resolvedDiscountPercent =
    resolvedOriginal && resolvedOriginal > resolvedPrice
      ? Math.round(((resolvedOriginal - resolvedPrice) / resolvedOriginal) * 100)
      : 0;
  const resolvedImages = Array.isArray(product.images) && product.images.length > 0
    ? product.images
    : (product.image ? [product.image] : []);
  const resolvedVariants = Array.isArray(product.variants)
    ? product.variants.map((v) => ({
        label: v.label,
        price: Number(v.price),
        originalPrice: v.originalPrice !== undefined && v.originalPrice !== null ? Number(v.originalPrice) : null,
        stock: v.stock !== undefined && v.stock !== null ? Number(v.stock) : null
      }))
    : [];
  const resolvedColorVariants = Array.isArray(product.colorVariants)
    ? product.colorVariants.map((cv) => ({
        colorName: cv.colorName,
        images: Array.isArray(cv.images) ? cv.images.filter(Boolean) : [],
        price: Number(cv.price),
        originalPrice: cv.originalPrice !== undefined && cv.originalPrice !== null ? Number(cv.originalPrice) : null,
        stock: cv.stock !== undefined && cv.stock !== null ? Number(cv.stock) : null,
        variants: Array.isArray(cv.variants)
          ? cv.variants.map((v) => ({
              label: v.label,
              price: Number(v.price),
              originalPrice: v.originalPrice !== undefined && v.originalPrice !== null ? Number(v.originalPrice) : null,
              stock: v.stock !== undefined && v.stock !== null ? Number(v.stock) : null
            }))
          : []
      }))
    : [];

  const formatted = {
    id: product._id || product.id,
    name: product.name,
    category: product.category,
    description: product.description || '',
    unit: product.unit || '1 unit',
    price: resolvedPrice,
    retailPrice: resolvedPrice,
    originalPrice: resolvedOriginal,
    discountPercent: resolvedDiscountPercent,
    stock: product.stock,
    image: product.image || resolvedImages[0] || '',
    images: resolvedImages,
    variants: resolvedVariants,
    defaultColorName: product.defaultColorName || '',
    colorVariants: resolvedColorVariants,
    isAvailable: product.isAvailable,
    openBoxDelivery: Boolean(product.openBoxDelivery),
    isReturnable: Boolean(product.isReturnable),
    rating: product.rating !== undefined && product.rating !== null ? Number(product.rating) : defaultRating,
    ratingCount: Number(product.ratingCount || 0),
    reviewCount: Number(product.reviewCount || product.ratingCount || 0),
    soldCount: Number(product.soldCount || 0),
    deliveryEstimate: product.deliveryEstimate || product.deliveryTime || defaultDelivery,
    deliveryTime: product.deliveryTime || product.deliveryEstimate || defaultDelivery,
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
 * GET /api/products/suggestions
 * Returns live product and category search suggestions matching user query prefix.
 * Strips sensitive data and includes image thumbnail and nearest distance when coords are available.
 */
router.get('/suggestions', async (req, res) => {
  try {
    const { q, townId, lat, lng, limit = 8 } = req.query;
    if (!q || String(q).trim().length < 2) {
      return res.json({ success: true, data: [] });
    }

    const safe = String(q).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(safe, 'i');
    const parsedLimit = Math.min(20, Math.max(1, parseInt(limit) || 8));

    // Validate coordinates if provided
    let customerLat = null;
    let customerLng = null;
    let hasCoords = false;
    if (lat !== undefined && lng !== undefined && isValidCoordinate(lat, lng)) {
      hasCoords = true;
      customerLat = Number(lat);
      customerLng = Number(lng);
    }

    // Resolve active towns
    const activeTownQuery = { isActive: true };
    if (townId && mongoose.Types.ObjectId.isValid(townId)) {
      activeTownQuery._id = new mongoose.Types.ObjectId(townId);
    }
    const activeTowns = await Town.find(activeTownQuery).select('_id').lean();
    const activeTownIds = activeTowns.map(t => t._id);

    if (activeTownIds.length === 0) {
      return res.json({ success: true, data: [] });
    }

    // Resolve active shops
    const activeShops = await Shop.find({
      town: { $in: activeTownIds },
      isActive: true
    }).select('_id name location').lean();

    const activeShopIds = activeShops.map(s => s._id);
    if (activeShopIds.length === 0) {
      return res.json({ success: true, data: [] });
    }

    // Distance map
    const shopDistanceMap = {};
    if (hasCoords) {
      for (const s of activeShops) {
        if (s.location && Array.isArray(s.location.coordinates)) {
          const sLng = s.location.coordinates[0];
          const sLat = s.location.coordinates[1];
          shopDistanceMap[s._id.toString()] = calculateDistanceKm(customerLat, customerLng, sLat, sLng);
        }
      }
    }

    // Find products matching query prefix/substring
    const filter = {
      shop: { $in: activeShopIds },
      town: { $in: activeTownIds },
      isAvailable: true,
      stock: { $gt: 0 },
      $or: [
        { name: { $regex: regex } },
        { category: { $regex: regex } }
      ]
    };

    const products = await Product.find(filter)
      .populate('shop', 'name location')
      .select('name category image imageUrl price unit shop')
      .limit(parsedLimit * 3)
      .lean();

    // Group / deduplicate suggestions by product title
    const seenNames = new Set();
    const suggestions = [];

    for (const p of products) {
      const cleanName = p.name ? p.name.trim() : '';
      if (!cleanName) continue;
      const key = cleanName.toLowerCase();
      if (seenNames.has(key)) continue;
      seenNames.add(key);

      const sId = p.shop?._id ? p.shop._id.toString() : (p.shop ? p.shop.toString() : '');
      const dist = shopDistanceMap[sId] !== undefined ? shopDistanceMap[sId] : null;

      suggestions.push({
        id: p._id.toString(),
        name: cleanName,
        category: p.category,
        image: p.imageUrl || p.image || '',
        price: p.price,
        unit: p.unit || '',
        shopName: p.shop?.name || '',
        distanceKm: dist
      });

      if (suggestions.length >= parsedLimit) break;
    }

    res.json({
      success: true,
      data: suggestions
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve search suggestions.'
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
      const catTrim = String(category).trim();
      if (/fish.*meat|meat.*fish/i.test(catTrim)) {
        productFilter.category = { $regex: 'fish|meat', $options: 'i' };
      } else if (/beauty.*fashion|fashion.*beauty/i.test(catTrim)) {
        productFilter.category = { $regex: 'beauty|fashion|personal', $options: 'i' };
      } else if (/vegetable/i.test(catTrim)) {
        productFilter.category = { $regex: 'vegetable', $options: 'i' };
      } else if (/fruit/i.test(catTrim)) {
        productFilter.category = { $regex: 'fruit', $options: 'i' };
      } else if (/food/i.test(catTrim)) {
        productFilter.category = { $regex: 'food|bakery|snacks|instant|meals|dairy', $options: 'i' };
      } else if (/pharmacy|medicine/i.test(catTrim)) {
        productFilter.category = { $regex: 'med|health|pharma', $options: 'i' };
      } else if (/electronic/i.test(catTrim)) {
        productFilter.category = { $regex: 'electronic', $options: 'i' };
      } else if (/furniture/i.test(catTrim)) {
        productFilter.category = { $regex: 'furniture', $options: 'i' };
      } else if (/gift.*cake|cake.*gift/i.test(catTrim)) {
        productFilter.category = { $regex: 'gift|cake|bakery', $options: 'i' };
      } else if (/grocery/i.test(catTrim)) {
        productFilter.category = { $regex: 'grocery|daily essentials', $options: 'i' };
      } else {
        productFilter.category = { $regex: catTrim.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
      }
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
        const nameCmp = (a.product.name || '').localeCompare(b.product.name || '');
        if (nameCmp !== 0) return nameCmp;
        return String(a.product._id).localeCompare(String(b.product._id));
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
 * Format a full Product payload for merchant / administrative management.
 * Includes wholesalePrice, retailPrice, productMargin, timestamps, and full inventory metadata.
 */
function formatMerchantProduct(product) {
  const p = product.toObject ? product.toObject() : product;
  const retail = p.retailPrice !== undefined ? p.retailPrice : p.price;
  const wholesale = p.wholesalePrice !== undefined ? p.wholesalePrice : (p.costPrice !== undefined ? p.costPrice : 0);
  const margin = Math.round((retail - wholesale) * 100) / 100;
  return {
    id: p._id ? p._id.toString() : p.id,
    _id: p._id ? p._id.toString() : p.id,
    name: p.name,
    category: p.category,
    description: p.description || '',
    unit: p.unit || '1 unit',
    retailPrice: retail,
    wholesalePrice: wholesale,
    productMargin: margin,
    price: retail,
    costPrice: wholesale,
    originalPrice: p.originalPrice !== undefined ? p.originalPrice : null,
    stock: p.stock !== undefined ? p.stock : 0,
    image: p.image || (Array.isArray(p.images) && p.images[0]) || '',
    images: Array.isArray(p.images) && p.images.length > 0 ? p.images : (p.image ? [p.image] : []),
    variants: Array.isArray(p.variants) ? p.variants : [],
    defaultColorName: p.defaultColorName || '',
    colorVariants: Array.isArray(p.colorVariants) ? p.colorVariants : [],
    isAvailable: p.isAvailable !== undefined ? p.isAvailable : true,
    openBoxDelivery: Boolean(p.openBoxDelivery),
    isReturnable: Boolean(p.isReturnable),
    shop: p.shop,
    town: p.town,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt
  };
}

/**
 * GET /api/products/merchant
 * Merchant Product Listing: returns products belonging to authenticated manager's assigned town and shops.
 * Supports optional ?shopId= query parameter to filter by a specific shop in their location.
 * Includes out-of-stock and unavailable products, accurate summary metrics, and costPrice.
 * Access: Authenticated shop_manager (scoped to assigned location/shops) or super_admin.
 */
router.get('/merchant', auth, allow('super_admin', 'shop_manager'), async (req, res) => {
  try {
    let targetShopIds = [];
    const managerTownId = (req.user.town?._id || req.user.town)?.toString();
    const managerShopId = (req.user.shop?._id || req.user.shop)?.toString();

    if (req.user.role === 'shop_manager') {
      let allowedShopIds = [];
      if (managerTownId) {
        const townShops = await Shop.find({ town: managerTownId }).select('_id').lean();
        allowedShopIds = townShops.map(s => s._id.toString());
      }
      if (managerShopId && !allowedShopIds.includes(managerShopId)) {
        allowedShopIds.push(managerShopId);
      }
      if (allowedShopIds.length === 0) {
        return res.status(403).json({ success: false, message: 'Location Manager has no assigned town or shops.' });
      }

      if (req.query.shopId && req.query.shopId !== 'all') {
        if (!allowedShopIds.includes(req.query.shopId.toString())) {
          return res.status(403).json({ success: false, message: 'Access denied: Shop does not belong to your assigned location.' });
        }
        targetShopIds = [new mongoose.Types.ObjectId(req.query.shopId)];
      } else {
        targetShopIds = allowedShopIds.map(id => new mongoose.Types.ObjectId(id));
      }
    } else {
      if (req.query.shopId && req.query.shopId !== 'all') {
        if (!mongoose.Types.ObjectId.isValid(req.query.shopId)) {
          return res.status(400).json({ success: false, message: 'Valid shopId query parameter is required for super_admin.' });
        }
        targetShopIds = [new mongoose.Types.ObjectId(req.query.shopId)];
      } else if (req.query.townId) {
        const townShops = await Shop.find({ town: req.query.townId }).select('_id').lean();
        targetShopIds = townShops.map(s => s._id);
      }
    }

    const {
      search,
      category,
      status, // 'in_stock' | 'low_stock' | 'out_of_stock' | 'available' | 'unavailable'
      sort = 'updated_desc',
      page = 1,
      limit = 50
    } = req.query;

    const baseShopFilter = targetShopIds.length === 1
      ? { shop: targetShopIds[0] }
      : (targetShopIds.length > 0 ? { shop: { $in: targetShopIds } } : {});
    const filter = { ...baseShopFilter };

    if (category && category !== 'All') {
      const catTrim = String(category).trim();
      if (/fish.*meat|meat.*fish/i.test(catTrim)) {
        filter.category = { $regex: 'fish|meat', $options: 'i' };
      } else if (/beauty.*fashion|fashion.*beauty/i.test(catTrim)) {
        filter.category = { $regex: 'beauty|fashion|personal', $options: 'i' };
      } else if (/vegetable/i.test(catTrim)) {
        filter.category = { $regex: 'vegetable', $options: 'i' };
      } else if (/fruit/i.test(catTrim)) {
        filter.category = { $regex: 'fruit', $options: 'i' };
      } else if (/food/i.test(catTrim)) {
        filter.category = { $regex: 'food|bakery|snacks|instant|meals|dairy', $options: 'i' };
      } else if (/medicine/i.test(catTrim)) {
        filter.category = { $regex: 'med|health|pharma', $options: 'i' };
      } else if (/electronic/i.test(catTrim)) {
        filter.category = { $regex: 'electronic', $options: 'i' };
      } else if (/grocery/i.test(catTrim)) {
        filter.category = { $regex: 'grocery|daily essentials', $options: 'i' };
      } else {
        filter.category = { $regex: catTrim.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
      }
    }

    if (search && String(search).trim()) {
      const safe = String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.$or = [
        { name: { $regex: safe, $options: 'i' } },
        { description: { $regex: safe, $options: 'i' } }
      ];
    }

    if (status) {
      if (status === 'in_stock') {
        filter.stock = { $gt: 5 };
        filter.isAvailable = true;
      } else if (status === 'low_stock') {
        filter.stock = { $gt: 0, $lte: 5 };
        filter.isAvailable = true;
      } else if (status === 'out_of_stock') {
        filter.stock = { $lte: 0 };
        filter.isAvailable = true;
      } else if (status === 'unavailable') {
        filter.isAvailable = false;
      } else if (status === 'available') {
        filter.isAvailable = true;
      }
    }

    // Sort order
    let sortObj = { updatedAt: -1 };
    if (sort === 'name_asc') sortObj = { name: 1 };
    else if (sort === 'name_desc') sortObj = { name: -1 };
    else if (sort === 'price_asc') sortObj = { price: 1 };
    else if (sort === 'price_desc') sortObj = { price: -1 };
    else if (sort === 'stock_asc') sortObj = { stock: 1 };
    else if (sort === 'stock_desc') sortObj = { stock: -1 };
    else if (sort === 'updated_desc') sortObj = { updatedAt: -1 };

    const parsedPage = Math.max(1, parseInt(page, 10) || 1);
    const parsedLimit = Math.min(100, Math.max(1, parseInt(limit, 10) || 50));
    const skip = (parsedPage - 1) * parsedLimit;

    // Run queries: matching products, total matching, and overall shop inventory summary
    const [matchingProducts, totalMatching, shopSummaryAgg] = await Promise.all([
      Product.find(filter)
        .populate('shop', 'name category address phone')
        .sort(sortObj)
        .skip(skip)
        .limit(parsedLimit)
        .lean(),
      Product.countDocuments(filter),
      Product.aggregate([
        { $match: baseShopFilter },
        {
          $group: {
            _id: null,
            total: { $sum: 1 },
            available: { $sum: { $cond: ['$isAvailable', 1, 0] } },
            unavailable: { $sum: { $cond: ['$isAvailable', 0, 1] } },
            outOfStock: { $sum: { $cond: [{ $and: ['$isAvailable', { $lte: ['$stock', 0] }] }, 1, 0] } },
            lowStock: { $sum: { $cond: [{ $and: ['$isAvailable', { $gt: ['$stock', 0] }, { $lte: ['$stock', 5] }] }, 1, 0] } }
          }
        }
      ])
    ]);

    const summary = shopSummaryAgg[0] || {
      total: 0,
      available: 0,
      unavailable: 0,
      outOfStock: 0,
      lowStock: 0
    };

    res.json({
      success: true,
      data: matchingProducts.map(formatMerchantProduct),
      summary: {
        total: summary.total,
        available: summary.available,
        unavailable: summary.unavailable,
        outOfStock: summary.outOfStock,
        lowStock: summary.lowStock
      },
      pagination: {
        page: parsedPage,
        limit: parsedLimit,
        total: totalMatching,
        totalPages: Math.ceil(totalMatching / parsedLimit)
      }
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve merchant products.',
      error: err.message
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
      if (product.shop?.location) {
        try {
          const road = await getRoadDistanceAndDuration(product.shop.location, { lat: Number(lat), lng: Number(lng) });
          if (road && typeof road.distanceKm === 'number') {
            distanceKm = road.distanceKm;
          }
        } catch (_) {}
      }
      if (distanceKm === null) {
        const sLng = product.shop.location && product.shop.location.coordinates ? product.shop.location.coordinates[0] : 0;
        const sLat = product.shop.location && product.shop.location.coordinates ? product.shop.location.coordinates[1] : 0;
        distanceKm = Math.round(calculateDistanceKm(Number(lat), Number(lng), sLat, sLng) * 100) / 100;
      }
    }

    const recentReviews = await Review.find({ product: product._id, comment: { $ne: '' } })
      .sort({ createdAt: -1 })
      .limit(10)
      .select('customerName rating comment createdAt')
      .lean();

    const formatted = sanitizeProduct(product, distanceKm);
    formatted.reviews = recentReviews.map((r) => ({
      id: r._id,
      customerName: r.customerName || 'Customer',
      rating: r.rating,
      comment: r.comment,
      createdAt: r.createdAt
    }));

    res.json({
      success: true,
      data: formatted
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
    let targetShopId = req.body.shop || req.body.shopId;
    if (req.user.role === 'shop_manager') {
      if (!targetShopId) {
        targetShopId = req.user.shop?._id || req.user.shop;
      }
      if (!targetShopId && req.user.town) {
        const defaultShop = await Shop.findOne({ town: req.user.town, isActive: true });
        if (defaultShop) targetShopId = defaultShop._id;
      }
      if (!targetShopId) {
        return res.status(400).json({ success: false, message: 'Valid shop reference is required for product creation.' });
      }

      const shop = await Shop.findById(targetShopId);
      if (!shop) {
        return res.status(404).json({ success: false, message: 'Target shop does not exist.' });
      }

      const managerTownId = (req.user.town?._id || req.user.town)?.toString();
      const managerShopId = (req.user.shop?._id || req.user.shop)?.toString();
      const shopTownId = (shop.town?._id || shop.town)?.toString();
      const isAuthorized = (managerShopId && shop._id.toString() === managerShopId) ||
        (managerTownId && shopTownId === managerTownId);

      if (!isAuthorized) {
        return res.status(403).json({ success: false, message: 'You can only add products to shops located in your assigned town.' });
      }
    } else {
      if (!targetShopId || !mongoose.Types.ObjectId.isValid(targetShopId)) {
        return res.status(400).json({ success: false, message: 'Valid shop ID is required for product creation.' });
      }
      const shop = await Shop.findById(targetShopId);
      if (!shop) {
        return res.status(404).json({ success: false, message: 'Target shop does not exist.' });
      }
    }

    const shop = await Shop.findById(targetShopId);

    // Official Pricing Validation
    const retailPriceInput = req.body.retailPrice !== undefined ? req.body.retailPrice : req.body.price;
    const wholesalePriceInput = req.body.wholesalePrice !== undefined ? req.body.wholesalePrice : req.body.costPrice;

    if (retailPriceInput === undefined || retailPriceInput === null || retailPriceInput === '') {
      return res.status(400).json({ success: false, message: 'Retail price is required.' });
    }
    if (wholesalePriceInput === undefined || wholesalePriceInput === null || wholesalePriceInput === '') {
      return res.status(400).json({ success: false, message: 'Wholesale price is required.' });
    }

    const numRetail = Number(retailPriceInput);
    const numWholesale = Number(wholesalePriceInput);

    if (!Number.isFinite(numRetail) || numRetail < 0) {
      return res.status(400).json({ success: false, message: 'Retail price must be a valid non-negative number.' });
    }
    if (!Number.isFinite(numWholesale) || numWholesale < 0) {
      return res.status(400).json({ success: false, message: 'Wholesale price must be a valid non-negative number.' });
    }

    if (numRetail < numWholesale) {
      return res.status(400).json({
        success: false,
        message: 'Retail price cannot be less than wholesale price.'
      });
    }

    const sanitizedImages = Array.isArray(req.body.images)
      ? req.body.images.map((u) => String(u || '').trim()).filter(Boolean)
      : (req.body.image ? [String(req.body.image).trim()] : []);
    const primaryImage = sanitizedImages[0] || (req.body.image ? String(req.body.image).trim() : '');

    const sanitizedVariants = sanitizeVariantList(req.body.variants, numWholesale);
    const sanitizedColorVariants = sanitizeColorVariantList(req.body.colorVariants, numWholesale);

    const productData = {
      ...req.body,
      image: primaryImage,
      images: sanitizedImages,
      variants: sanitizedVariants,
      defaultColorName: req.body.defaultColorName ? String(req.body.defaultColorName).trim() : '',
      colorVariants: sanitizedColorVariants,
      retailPrice: numRetail,
      wholesalePrice: numWholesale,
      price: numRetail,
      costPrice: numWholesale,
      shop: shop._id,
      town: shop.town
    };

    const product = await Product.create(productData);
    res.status(201).json({
      success: true,
      data: formatMerchantProduct(product)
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

    // Enforce shop manager or location manager ownership
    if (req.user.role === 'shop_manager') {
      const managerShopId = (req.user.shop?._id || req.user.shop)?.toString();
      const managerTownId = (req.user.town?._id || req.user.town)?.toString();
      const productShop = await Shop.findById(product.shop);
      const productTownId = (product.town || productShop?.town)?.toString();

      const isAuthorized = (managerShopId && product.shop.toString() === managerShopId) ||
        (managerTownId && productTownId === managerTownId);

      if (!isAuthorized) {
        return res.status(403).json({ success: false, message: 'Access denied. You can only modify products belonging to shops in your assigned location.' });
      }
    }

    // Validate pricing modifications if prices are submitted
    const hasRetail = req.body.retailPrice !== undefined || req.body.price !== undefined;
    const hasWholesale = req.body.wholesalePrice !== undefined || req.body.costPrice !== undefined;

    if (hasRetail || hasWholesale) {
      const existingRetail = product.retailPrice !== undefined ? product.retailPrice : product.price;
      const existingWholesale = product.wholesalePrice !== undefined ? product.wholesalePrice : (product.costPrice || 0);

      const newRetail = hasRetail
        ? Number(req.body.retailPrice !== undefined ? req.body.retailPrice : req.body.price)
        : existingRetail;
      const newWholesale = hasWholesale
        ? Number(req.body.wholesalePrice !== undefined ? req.body.wholesalePrice : req.body.costPrice)
        : existingWholesale;

      if (!Number.isFinite(newRetail) || newRetail < 0) {
        return res.status(400).json({ success: false, message: 'Retail price must be a valid non-negative number.' });
      }
      if (!Number.isFinite(newWholesale) || newWholesale < 0) {
        return res.status(400).json({ success: false, message: 'Wholesale price must be a valid non-negative number.' });
      }

      if (newRetail < newWholesale) {
        return res.status(400).json({
          success: false,
          message: 'Retail price cannot be less than wholesale price.'
        });
      }

      req.body.retailPrice = newRetail;
      req.body.wholesalePrice = newWholesale;
      req.body.price = newRetail;
      req.body.costPrice = newWholesale;
    }

    // Sanitize images and variants on PATCH if provided
    if (Array.isArray(req.body.images)) {
      const cleanImages = req.body.images.map((u) => String(u || '').trim()).filter(Boolean);
      req.body.images = cleanImages;
      req.body.image = cleanImages[0] || req.body.image || '';
    } else if (req.body.image !== undefined) {
      const single = String(req.body.image || '').trim();
      req.body.image = single;
      req.body.images = single ? [single] : [];
    }

    if (Array.isArray(req.body.variants)) {
      const baseWholesale = req.body.wholesalePrice !== undefined
        ? req.body.wholesalePrice
        : (product.wholesalePrice !== undefined ? product.wholesalePrice : (product.costPrice || 0));
      req.body.variants = sanitizeVariantList(req.body.variants, baseWholesale);
    }

    if (req.body.defaultColorName !== undefined) {
      req.body.defaultColorName = String(req.body.defaultColorName || '').trim();
    }

    if (Array.isArray(req.body.colorVariants)) {
      const baseWholesale = req.body.wholesalePrice !== undefined
        ? req.body.wholesalePrice
        : (product.wholesalePrice !== undefined ? product.wholesalePrice : (product.costPrice || 0));
      req.body.colorVariants = sanitizeColorVariantList(req.body.colorVariants, baseWholesale);
    }

    if (req.body.openBoxDelivery !== undefined) {
      req.body.openBoxDelivery = Boolean(req.body.openBoxDelivery);
    }
    if (req.body.isReturnable !== undefined) {
      req.body.isReturnable = Boolean(req.body.isReturnable);
    }

    // Do not allow reassigning shop or town via PATCH
    delete req.body.shop;
    delete req.body.town;

    const updated = await Product.findByIdAndUpdate(id, req.body, { new: true, runValidators: true });
    res.json({
      success: true,
      data: formatMerchantProduct(updated)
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

    // Enforce shop manager or location manager ownership
    if (req.user.role === 'shop_manager') {
      const managerShopId = (req.user.shop?._id || req.user.shop)?.toString();
      const managerTownId = (req.user.town?._id || req.user.town)?.toString();
      const productShop = await Shop.findById(product.shop);
      const productTownId = (product.town || productShop?.town)?.toString();

      const isAuthorized = (managerShopId && product.shop.toString() === managerShopId) ||
        (managerTownId && productTownId === managerTownId);

      if (!isAuthorized) {
        return res.status(403).json({ success: false, message: 'Access denied. You can only delete products belonging to shops in your assigned location.' });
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
