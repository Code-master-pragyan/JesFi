const router = require('express').Router();
const mongoose = require('mongoose');
const rateLimit = require('express-rate-limit');
const Order = require('../models/Order');
const Product = require('../models/Product');
const Shop = require('../models/Shop');
const Town = require('../models/Town');
const User = require('../models/User');
const Coupon = require('../models/Coupon');
const Review = require('../models/Review');
const PaymentAttempt = require('../models/PaymentAttempt');
const { auth, allow } = require('../middleware');
const orderEvents = require('../services/orderEvents');
const { updateRiderLocation } = require('../services/location');
const deliveryPricingService = require('../services/deliveryPricingService');
const { getGoogleTrackingRoute } = require('../services/googleRoutesService');
const orderPaymentService = require('../services/orderPaymentService');
const { CHECKOUT_EXPIRY_MS, reverseOrderCoinsOnCancel } = require('../services/checkoutExpiryService');
const { isTransactionUnsupportedError } = require('../services/razorpayWebhookProcessor');
const { runWithTransactionRetry } = require('../utils/transactionRetry');
const { isValidCoordinate, calculateDistanceKm } = require('../utils/geo');
const { computePickupToDeliveryKm, extractPoint } = require('../services/riderMetricsService');

/**
 * Calculates JesFi Coins earned for an order:
 * 1 JesFi Coin per ₹100 (e.g., ₹100 -> 1 coin, ₹200 -> 2 coins, ₹300 -> 3 coins).
 */
function calculateEarnedCoins(orderSubtotal) {
  const amount = Number(orderSubtotal) || 0;
  if (amount < 100) return 0;
  return Math.floor(amount / 100);
}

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
  const rawShops = Array.isArray(o.shops) && o.shops.length > 0 ? o.shops : (o.shop ? [o.shop] : []);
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
        phone: o.shop.phone,
        location: o.shop.location
      }
      : { id: o.shop },
    shops: rawShops.map(s => (s && typeof s === 'object') ? {
      id: s._id || s.id,
      name: s.name,
      category: s.category,
      address: s.address,
      phone: s.phone,
      location: s.location
    } : { id: s }),
    town: o.town && typeof o.town === 'object'
      ? {
        id: o.town._id || o.town.id,
        name: o.town.name,
        district: o.town.district
      }
      : { id: o.town },
    items: (o.items || []).map(item => ({
      product: item.product,
      shop: item.shop,
      shopName: item.shopName || '',
      name: item.name,
      unit: item.unit || '',
      variantLabel: item.variantLabel || '',
      colorName: item.colorName || '',
      price: item.retailPrice !== undefined ? item.retailPrice : item.price,
      quantity: item.quantity,
      image: item.image || ''
    })),
    subtotal: o.subtotal,
    deliveryDistanceKm: o.deliveryDistanceKm !== undefined ? o.deliveryDistanceKm : 0,
    deliveryFee: o.deliveryFee,
    totalBeforeCoins: o.totalBeforeCoins !== undefined ? o.totalBeforeCoins : o.totalAmount,
    coinsApplied: o.coinsApplied || 0,
    coinDiscount: o.coinDiscount || 0,
    couponCode: o.couponCode || '',
    couponDiscount: o.couponDiscount || 0,
    coinsEarned: o.coinsEarned || 0,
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
    riderLocation: o.riderLocation || null,
    customerRating: o.customerRating ?? null,
    customerReview: o.customerReview || '',
    ratedAt: o.ratedAt || null,
    payment: {
      method: o.payment?.method || 'COD',
      status: o.payment?.status || 'pending',
      ...(o.payment?.razorpay && (o.payment.razorpay.razorpayOrderId || o.payment.razorpay.qrCodeId || o.payment.razorpay.paymentId)
        ? {
          razorpay: {
            razorpayOrderId: o.payment.razorpay.razorpayOrderId || null,
            qrCodeId: o.payment.razorpay.qrCodeId || null,
            qrImageUrl: o.payment.razorpay.qrImageUrl || '',
            qrStatus: o.payment.razorpay.qrStatus || '',
            expiresAt: o.payment.razorpay.expiresAt || null,
            paidAt: o.payment.razorpay.paidAt || null,
            paymentId: o.payment.razorpay.paymentId || null
          }
        }
        : {})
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
    shops: Array.isArray(o.shops) && o.shops.length > 0
      ? o.shops.map(s => (s && typeof s === 'object') ? {
        id: s._id || s.id,
        name: s.name,
        category: s.category,
        address: s.address,
        phone: s.phone,
        location: s.location
      } : { id: s })
      : (o.shop ? [typeof o.shop === 'object' && o.shop ? {
        id: o.shop._id || o.shop.id,
        name: o.shop.name,
        category: o.shop.category,
        address: o.shop.address,
        phone: o.shop.phone,
        location: o.shop.location
      } : { id: o.shop }] : []),
    town: o.town,
    items: (o.items || []).map(item => ({
      product: item.product,
      shop: item.shop,
      shopName: item.shopName || '',
      name: item.name,
      unit: item.unit || '',
      variantLabel: item.variantLabel || '',
      colorName: item.colorName || '',
      quantity: item.quantity,
      price: item.price
    })),
    subtotal: o.subtotal,
    deliveryFee: o.deliveryFee,
    totalBeforeCoins: o.totalBeforeCoins !== undefined ? o.totalBeforeCoins : o.totalAmount,
    coinsApplied: o.coinsApplied || 0,
    coinDiscount: o.coinDiscount || 0,
    couponCode: o.couponCode || '',
    couponDiscount: o.couponDiscount || 0,
    coinsEarned: o.coinsEarned || 0,
    totalAmount: o.totalAmount,
    status: o.status,
    statusHistory: o.statusHistory,
    createdAt: o.createdAt || null,
    updatedAt: o.updatedAt || null,
    deliveredAt: (() => {
      if (o.status !== 'delivered') return null;
      const entry = Array.isArray(o.statusHistory)
        ? [...o.statusHistory].reverse().find(h => h && h.status === 'delivered')
        : null;
      return entry?.at || o.updatedAt || null;
    })(),
    pointsEarned: o.status === 'delivered' ? 5 : 0,
    estimatedDeliveryAt: o.estimatedDeliveryAt || null,
    deliveryDistanceKm: o.deliveryDistanceKm !== undefined ? o.deliveryDistanceKm : 0,
    riderLocation: o.riderLocation || null,
    customerRating: o.customerRating ?? null,
    customerReview: o.customerReview || '',
    ratedAt: o.ratedAt || null,
    payment: {
      method: o.payment?.method || 'COD',
      status: o.payment?.status || 'pending',
      depositStatus: o.payment?.depositStatus || (o.payment?.method === 'UPI' ? 'not_applicable' : 'not_collected'),
      ...(o.payment?.razorpay && (o.payment.razorpay.qrCodeId || o.payment.razorpay.paymentId)
        ? {
          razorpay: {
            qrCodeId: o.payment.razorpay.qrCodeId || null,
            qrImageUrl: o.payment.razorpay.qrImageUrl || '',
            qrStatus: o.payment.razorpay.qrStatus || '',
            expiresAt: o.payment.razorpay.expiresAt || null,
            paidAt: o.payment.razorpay.paidAt || null,
            paymentId: o.payment.razorpay.paymentId || null
          }
        }
        : {})
    },
    createdAt: o.createdAt,
    updatedAt: o.updatedAt
  };
}

// =============================================================================
// CUSTOMER ORDER APIS
// =============================================================================

// Checkout rate limiter: 20 order creation requests per minute per authenticated user or IP
const checkoutLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  keyGenerator: (req) => (req.user?._id ? String(req.user._id) : req.ip),
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many order requests. Please wait a moment and try again.' }
});

// Payment action rate limiter: 60 payment/QR/status requests per minute per user or IP
const paymentActionLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  keyGenerator: (req) => (req.user?._id ? String(req.user._id) : req.ip),
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many payment requests. Please wait a moment and try again.' }
});

/**
 * POST /api/orders
 * Creates a new order in pending status without deducting stock.
 * Enforces single-shop ordering, active shop & town, positive integer quantities.
 */
router.post('/', auth, allow('customer'), checkoutLimiter, async (req, res) => {
  try {
    const {
      shopId,
      items,
      customerName,
      phone,
      address,
      deliveryLocation,
      instructions,
      applyCoins,
      coinsToRedeem,
      couponCode,
      paymentMethod
    } = req.body;

    const normalizedCouponCode = couponCode ? String(couponCode).trim().toUpperCase() : '';
    if (normalizedCouponCode && !/^[A-Z0-9]{6}$/.test(normalizedCouponCode)) {
      return res.status(400).json({
        success: false,
        message: 'Coupon code must be exactly 6 uppercase letters or digits.'
      });
    }

    // Validate paymentMethod (default to COD for backward compatibility)
    const normalizedPaymentMethod =
      paymentMethod === undefined || paymentMethod === null || String(paymentMethod).trim() === ''
        ? 'COD'
        : String(paymentMethod).trim().toUpperCase();
    if (!['COD', 'UPI'].includes(normalizedPaymentMethod)) {
      return res.status(400).json({
        success: false,
        message: "Invalid paymentMethod. Allowed values are 'COD' or 'UPI'."
      });
    }

    // 0. Idempotency-Key deduplication guard (prevents double-tap / retry duplicate orders)
    const rawIdempotencyKey = req.get('Idempotency-Key') || req.body?.idempotencyKey;
    const idempotencyKey =
      typeof rawIdempotencyKey === 'string' && rawIdempotencyKey.trim()
        ? rawIdempotencyKey.trim().slice(0, 128)
        : undefined;

    if (idempotencyKey) {
      const existingOrder = await Order.findOne({ customer: req.user._id, idempotencyKey })
        .populate('shop', 'name category address phone location')
        .populate('shops', 'name category address phone location')
        .populate('town', 'name district');
      if (existingOrder) {
        if (existingOrder.payment?.method && existingOrder.payment.method !== normalizedPaymentMethod) {
          return res.status(409).json({
            success: false,
            code: 'IDEMPOTENCY_METHOD_MISMATCH',
            message: 'This checkout attempt was already started with a different payment method. Please retry.'
          });
        }
        return res.status(200).json({
          success: true,
          idempotentReplay: true,
          message: 'Order already created.',
          data: sanitizeOrderForCustomer(existingOrder)
        });
      }
    }

    // 1. Validate items array
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ success: false, message: 'Order must contain at least one item.' });
    }

    // 2. Validate product IDs and quantities (preserving optional variantLabel per line)
    const productIdSet = new Set();
    const quantityMap = {};
    const requestedLines = [];

    for (const item of items) {
      if (!item.productId || !mongoose.Types.ObjectId.isValid(item.productId)) {
        return res.status(400).json({ success: false, message: 'Invalid product ID in order items.' });
      }
      const qty = Number(item.quantity);
      if (!Number.isInteger(qty) || qty < 1) {
        return res.status(400).json({ success: false, message: 'Quantity must be a positive integer.' });
      }
      const pidStr = String(item.productId);
      const variantLabel = item.variantLabel ? String(item.variantLabel).trim() : '';
      const colorName = item.colorName ? String(item.colorName).trim() : '';
      productIdSet.add(pidStr);
      quantityMap[pidStr] = (quantityMap[pidStr] || 0) + qty;
      requestedLines.push({ productId: pidStr, quantity: qty, variantLabel, colorName });
    }
    const productIds = Array.from(productIdSet);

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

    // 4. Validate delivery coordinates (strictly require customer's live/selected home GPS pin)
    if (!deliveryLocation || typeof deliveryLocation !== 'object') {
      return res.status(400).json({
        success: false,
        code: 'DELIVERY_LOCATION_REQUIRED',
        message: 'Customer GPS delivery coordinates (deliveryLocation: { lat, lng }) are required to place an order.'
      });
    }

    const lat = Number(deliveryLocation.lat);
    const lng = Number(deliveryLocation.lng);
    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      lat < -90 ||
      lat > 90 ||
      lng < -180 ||
      lng > 180 ||
      (lat === 0 && lng === 0)
    ) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_DELIVERY_LOCATION',
        message: 'Valid delivery location coordinates [lat: -90..90, lng: -180..180] are required.'
      });
    }
    const finalLocation = { lat, lng };

    // 5. Fetch requested products and populate their shop and town
    const products = await Product.find({ _id: { $in: productIds } }).populate({
      path: 'shop',
      populate: { path: 'town' }
    });

    if (products.length !== Object.keys(quantityMap).length) {
      return res.status(400).json({ success: false, message: 'One or more requested products do not exist.' });
    }

    // 6. Verify shops, check availability, and enforce Same-Town Multi-Shop Rule
    const shopMap = new Map();
    const townIds = new Set();
    let commonTown = null;

    for (const p of products) {
      if (!p.shop || !p.shop._id) {
        return res.status(400).json({
          success: false,
          message: `Product '${p.name}' is not assigned to a valid shop.`
        });
      }

      if (!p.shop.isActive) {
        return res.status(400).json({
          success: false,
          message: `Shop '${p.shop.name}' is currently inactive.`
        });
      }

      if (p.shop.isAcceptingOrders === false) {
        return res.status(400).json({
          success: false,
          message: `Shop '${p.shop.name}' is temporarily closed and not accepting new orders at the moment. Please try again later.`
        });
      }

      if (!p.shop.town || !p.shop.town._id) {
        return res.status(400).json({
          success: false,
          message: `Shop '${p.shop.name}' has no assigned town.`
        });
      }

      if (!p.shop.town.isActive) {
        return res.status(400).json({
          success: false,
          message: `Town '${p.shop.town.name}' is currently inactive.`
        });
      }

      const tId = p.shop.town._id.toString();
      townIds.add(tId);
      commonTown = p.shop.town;
      shopMap.set(p.shop._id.toString(), p.shop);
    }

    // STRICT SAME-TOWN ENFORCEMENT: All shops MUST be located in the exact same town
    if (townIds.size > 1) {
      return res.status(400).json({
        success: false,
        code: 'MULTI_TOWN_CONFLICT',
        message: 'All shops in an order must be located in the same town. You cannot combine products from shops in different towns.'
      });
    }

    const uniqueShops = Array.from(shopMap.values());
    const uniqueShopIds = Array.from(shopMap.keys());

    // Resolve primary shop for backwards compatibility
    let primaryShop = uniqueShops[0];
    if (shopId && mongoose.Types.ObjectId.isValid(shopId)) {
      if (shopMap.has(shopId.toString())) {
        primaryShop = shopMap.get(shopId.toString());
      } else {
        const extraShop = await Shop.findById(shopId).populate('town');
        if (extraShop && extraShop.town && extraShop.town._id.toString() === commonTown._id.toString()) {
          primaryShop = extraShop;
        } else {
          return res.status(400).json({
            success: false,
            code: 'MULTI_TOWN_CONFLICT',
            message: 'Specified shop belongs to a different town than the ordered items.'
          });
        }
      }
    }

    // 7. Validate stock and snapshot items with shop metadata & authoritative variant pricing
    const orderLines = [];
    const productById = new Map(products.map((p) => [p._id.toString(), p]));

    for (const p of products) {
      const requestedQty = quantityMap[p._id.toString()];

      if (!p.isAvailable) {
        return res.status(400).json({
          success: false,
          message: `Product '${p.name}' is currently unavailable.`
        });
      }

      if (p.stock < requestedQty) {
        return res.status(400).json({
          success: false,
          message: `Insufficient stock for product '${p.name}'. Available: ${p.stock}, Requested: ${requestedQty}.`
        });
      }
    }

    for (const reqLine of requestedLines) {
      const p = productById.get(reqLine.productId);
      const requestedQty = reqLine.quantity;
      const defaultColorLower = String(p.defaultColorName || '').trim().toLowerCase();
      const reqColorLower = String(reqLine.colorName || '').trim().toLowerCase();
      const matchedColor =
        reqColorLower &&
        reqColorLower !== defaultColorLower &&
        Array.isArray(p.colorVariants)
          ? p.colorVariants.find((cv) => String(cv.colorName || '').trim().toLowerCase() === reqColorLower)
          : null;

      const variantPool = matchedColor
        ? (Array.isArray(matchedColor.variants) ? matchedColor.variants : [])
        : (Array.isArray(p.variants) ? p.variants : []);

      const matchedVariant = reqLine.variantLabel
        ? variantPool.find((v) => String(v.label).trim().toLowerCase() === reqLine.variantLabel.toLowerCase())
        : null;

      const retailUnitPrice = matchedVariant
        ? Number(matchedVariant.price)
        : matchedColor
          ? Number(matchedColor.price)
          : (p.retailPrice !== undefined ? p.retailPrice : p.price);

      const rawWholesaleUnitPrice = matchedVariant && matchedVariant.wholesalePrice !== undefined
        ? Number(matchedVariant.wholesalePrice)
        : matchedColor && matchedColor.wholesalePrice !== undefined
          ? Number(matchedColor.wholesalePrice)
          : Number(p.wholesalePrice !== undefined ? p.wholesalePrice : (p.costPrice || 0));

      const wholesaleUnitPrice = Math.max(
        0,
        (matchedVariant && matchedVariant.wholesalePrice === undefined) || (matchedColor && matchedColor.wholesalePrice === undefined)
          ? Math.min(rawWholesaleUnitPrice, retailUnitPrice)
          : rawWholesaleUnitPrice
      );

      const resolvedColorName = matchedColor
        ? matchedColor.colorName
        : (reqLine.colorName || (p.defaultColorName || ''));
      const resolvedVariantLabel = matchedVariant ? matchedVariant.label : (reqLine.variantLabel || '');
      const suffixParts = [resolvedColorName, resolvedVariantLabel].filter(Boolean);
      const lineName = suffixParts.length > 0 ? `${p.name} (${suffixParts.join(', ')})` : p.name;
      const lineImage =
        (matchedColor && Array.isArray(matchedColor.images) && matchedColor.images[0])
          ? matchedColor.images[0]
          : (p.image || (Array.isArray(p.images) && p.images[0]) || '');

      const wholesaleTotal = Math.round(wholesaleUnitPrice * requestedQty * 100) / 100;
      const retailTotal = Math.round(retailUnitPrice * requestedQty * 100) / 100;
      const lineMargin = Math.round((retailTotal - wholesaleTotal) * 100) / 100;

      orderLines.push({
        product: p._id,
        shop: p.shop._id,
        shopName: p.shop.name || '',
        name: lineName,
        unit: matchedVariant ? matchedVariant.label : (p.unit || ''),
        variantLabel: resolvedVariantLabel,
        colorName: resolvedColorName,
        wholesalePrice: wholesaleUnitPrice,
        retailPrice: retailUnitPrice,
        wholesaleTotal,
        retailTotal,
        lineMargin,
        price: retailUnitPrice,
        costPrice: wholesaleUnitPrice,
        quantity: requestedQty,
        image: lineImage
      });
    }

    const subtotal = Math.round(orderLines.reduce((acc, it) => acc + it.retailTotal, 0) * 100) / 100;
    const totalWholesaleValue = Math.round(orderLines.reduce((acc, it) => acc + it.wholesaleTotal, 0) * 100) / 100;
    const totalProductMargin = Math.round((subtotal - totalWholesaleValue) * 100) / 100;

    const maxDeliveryRadiusKm = Number(commonTown?.serviceRadiusKm) > 0 ? Number(commonTown.serviceRadiusKm) : 20;

    // Fast geofence check across all fulfilling shops in the town
    for (const s of uniqueShops) {
      let sCoords;
      if (s.location && Array.isArray(s.location.coordinates) && s.location.coordinates.length === 2) {
        sCoords = { lat: s.location.coordinates[1], lng: s.location.coordinates[0] };
      } else if (s.town && s.town.location && Array.isArray(s.town.location.coordinates)) {
        sCoords = { lat: s.town.location.coordinates[1], lng: s.town.location.coordinates[0] };
      }

      if (sCoords && isValidCoordinate(sCoords.lat, sCoords.lng)) {
        const straightDistKm = calculateDistanceKm(finalLocation.lat, finalLocation.lng, sCoords.lat, sCoords.lng);
        if (straightDistKm > maxDeliveryRadiusKm) {
          return res.status(400).json({
            success: false,
            code: 'OUT_OF_DELIVERY_RANGE',
            isAvailable: false,
            distanceKm: Math.round(straightDistKm * 10) / 10,
            maxRadiusKm: maxDeliveryRadiusKm,
            message: `Delivery address is outside our ${maxDeliveryRadiusKm} km delivery zone for shop '${s.name}' (${straightDistKm.toFixed(1)} km away).`
          });
        }
      }
    }

    // Calculate authoritative road delivery fee (honoring category fixed delivery fee if enabled)
    let feeResult;
    try {
      feeResult = await deliveryPricingService.calculateDeliveryFee(primaryShop.location, finalLocation, {
        category: primaryShop.category
      });
    } catch (feeErr) {
      if (feeErr.code === 'OUT_OF_DELIVERY_RANGE' || feeErr.status === 400) {
        return res.status(400).json({
          success: false,
          code: 'OUT_OF_DELIVERY_RANGE',
          isAvailable: false,
          message: feeErr.message || 'Delivery address is outside our delivery zone.'
        });
      }
      return res.status(feeErr.status || 503).json({
        success: false,
        code: feeErr.code || 'ROUTING_SERVICE_UNAVAILABLE',
        message: feeErr.message || 'Delivery route calculation unavailable. Please try again later.'
      });
    }
    const deliveryFee = Math.round(feeResult.deliveryFee);
    const deliveryDistanceKm = feeResult.distanceKm;

    if (deliveryDistanceKm > maxDeliveryRadiusKm) {
      return res.status(400).json({
        success: false,
        code: 'OUT_OF_DELIVERY_RANGE',
        isAvailable: false,
        distanceKm: deliveryDistanceKm,
        maxRadiusKm: maxDeliveryRadiusKm,
        message: 'JesFi is not available in your location now.'
      });
    }

    const totalBeforeCoins = Math.round(subtotal + deliveryFee);

    // Server-authoritative JesFi Coin Redemption (1 Coin = ₹1)
    let candidateCoins = 0;
    const wantsRedeem = Boolean(applyCoins) || (Number(coinsToRedeem) > 0);
    if (wantsRedeem && totalBeforeCoins > 0) {
      const freshCustomer = await User.findById(req.user._id).select('coins').lean();
      const availableCoins = Math.max(0, Math.floor(Number(freshCustomer?.coins) || 0));
      const requestedCoins = Number(coinsToRedeem) > 0 ? Math.floor(Number(coinsToRedeem)) : availableCoins;
      candidateCoins = Math.max(0, Math.min(requestedCoins, availableCoins, totalBeforeCoins));
    }

    const coinsEarned = calculateEarnedCoins(subtotal);
    const initialOrderStatus = normalizedPaymentMethod === 'UPI' ? 'awaiting_payment' : 'pending';
    const shouldCreditCoinsNow = normalizedPaymentMethod === 'COD' && coinsEarned > 0;
    const paymentExpiresAt = normalizedPaymentMethod === 'UPI' ? new Date(Date.now() + CHECKOUT_EXPIRY_MS) : null;

    let newOrder;
    let coinsApplied = 0;

    if (normalizedPaymentMethod === 'UPI') {
      try {
        const txResult = await runWithTransactionRetry(async () => {
          if (idempotencyKey) {
            const existingOrder = await Order.findOne({ customer: req.user._id, idempotencyKey })
              .populate('shop', 'name category address phone location')
              .populate('shops', 'name category address phone location')
              .populate('town', 'name district');
            if (existingOrder) {
              return { existingOrder };
            }
          }

          const session = await mongoose.startSession();
          let localCoinsApplied = 0;
          try {
            session.startTransaction();

            if (candidateCoins > 0) {
              const deductedUser = await User.findOneAndUpdate(
                { _id: req.user._id, coins: { $gte: candidateCoins } },
                { $inc: { coins: -candidateCoins } },
                { session, new: true }
              );
              if (!deductedUser) {
                const coinErr = new Error('Insufficient JesFi Coins balance. Please refresh and try again.');
                coinErr.statusCode = 400;
                throw coinErr;
              }
              localCoinsApplied = candidateCoins;
            }

            for (const line of orderLines) {
              const reservedProduct = await Product.findOneAndUpdate(
                { _id: line.product, isAvailable: true, stock: { $gte: line.quantity } },
                { $inc: { stock: -line.quantity } },
                { session, new: true }
              );
              if (!reservedProduct) {
                const stockErr = new Error(`Insufficient stock for product '${line.name}'.`);
                stockErr.statusCode = 400;
                stockErr.code = 'INSUFFICIENT_STOCK';
                throw stockErr;
              }
            }

            const coinDiscount = localCoinsApplied;
            const afterCoins = Math.max(0, totalBeforeCoins - coinDiscount);
            let localCouponCode = '';
            let localCouponDiscount = 0;

            if (normalizedCouponCode) {
              const claimedCoupon = await Coupon.findOneAndUpdate(
                { code: normalizedCouponCode, isActive: true, usedBy: { $ne: req.user._id } },
                { $addToSet: { usedBy: req.user._id }, $inc: { usageCount: 1 } },
                { new: true, session }
              );
              if (!claimedCoupon) {
                const exists = await Coupon.findOne({ code: normalizedCouponCode }).session(session).lean();
                const couponErr = new Error(
                  exists && exists.isActive !== false
                    ? 'You have already used this coupon code on your account.'
                    : 'Invalid or unavailable coupon code.'
                );
                couponErr.statusCode = 400;
                couponErr.code = 'COUPON_UNAVAILABLE';
                throw couponErr;
              }
              localCouponCode = claimedCoupon.code;
              localCouponDiscount = Math.min(afterCoins, Math.round((Number(claimedCoupon.discountAmount) || 0) * 100) / 100);
            }

            const totalAmount = Math.max(0, Math.round((afterCoins - localCouponDiscount) * 100) / 100);
            if (totalAmount < 1) {
              const zeroUpiErr = new Error(
                'Final payable amount after discounts is less than ₹1. Please place this order using Cash on Delivery (COD).'
              );
              zeroUpiErr.statusCode = 400;
              zeroUpiErr.code = 'UPI_MIN_AMOUNT';
              throw zeroUpiErr;
            }

            const orderData = {
              customer: req.user._id,
              customerName: finalCustomerName,
              phone: finalPhone,
              address: finalAddress,
              deliveryLocation: finalLocation,
              instructions: (instructions || '').trim(),
              shop: primaryShop._id,
              shops: uniqueShopIds,
              town: commonTown._id,
              items: orderLines,
              subtotal,
              deliveryDistanceKm,
              deliveryRatePerKm: feeResult.ratePerKm,
              deliveryDistanceSource: feeResult.provider,
              deliveryFee,
              totalBeforeCoins,
              coinsApplied: localCoinsApplied,
              coinDiscount,
              couponCode: localCouponCode,
              couponDiscount: localCouponDiscount,
              coinsEarned,
              coinsCredited: false,
              coinsReversed: false,
              totalAmount,
              status: initialOrderStatus,
              paymentExpiresAt,
              statusHistory: [{
                status: initialOrderStatus,
                at: new Date(),
                actor: req.user._id
              }],
              financials: {
                totalRetailValue: subtotal,
                totalWholesaleValue,
                totalProductMargin,
                platformCommissionRate: 0,
                platformCommissionAmount: Math.max(0, totalProductMargin),
                shopPayoutAmount: Math.max(0, totalWholesaleValue),
                riderPayoutAmount: 0,
                riderPayoutStatus: 'pending_policy',
                platformNetProfit: totalProductMargin
              },
              inventory: {
                reserved: true,
                reservedAt: new Date(),
                restored: false,
                requiresReconciliation: false
              },
              payment: {
                method: 'UPI',
                status: 'pending',
                depositStatus: 'not_applicable'
              },
              ...(idempotencyKey ? { idempotencyKey } : {})
            };

            const createdArr = await Order.create([orderData], { session });
            const createdOrder = Array.isArray(createdArr) ? createdArr[0] : createdArr;
            await session.commitTransaction();
            return { createdOrder, coinsApplied: localCoinsApplied };
          } catch (txErr) {
            if (session.inTransaction()) {
              await session.abortTransaction().catch(() => {});
            }
            throw txErr;
          } finally {
            await session.endSession().catch(() => {});
          }
        }, 8);

        if (txResult.existingOrder) {
          return res.status(200).json({
            success: true,
            idempotentReplay: true,
            message: 'Order already created.',
            data: sanitizeOrderForCustomer(txResult.existingOrder)
          });
        }

        newOrder = txResult.createdOrder;
        coinsApplied = txResult.coinsApplied;
      } catch (upiTxErr) {
        if (isTransactionUnsupportedError(upiTxErr)) {
          return res.status(503).json({
            success: false,
            code: 'MONGODB_TRANSACTIONS_REQUIRED',
            message: 'MongoDB replica set transactions are required for UPI checkout inventory reservation.'
          });
        }
        if (upiTxErr.statusCode === 400) {
          return res.status(400).json({
            success: false,
            code: upiTxErr.code || 'UPI_ORDER_CREATION_FAILED',
            message: upiTxErr.message
          });
        }
        throw upiTxErr;
      }
    } else {
      if (candidateCoins > 0) {
        const deductedUser = await User.findOneAndUpdate(
          { _id: req.user._id, coins: { $gte: candidateCoins } },
          { $inc: { coins: -candidateCoins } },
          { new: true }
        );
        if (!deductedUser) {
          return res.status(400).json({
            success: false,
            message: 'Insufficient JesFi Coins balance. Please refresh and try again.'
          });
        }
        coinsApplied = candidateCoins;
      }

      const coinDiscount = coinsApplied;
      const afterCoins = Math.max(0, totalBeforeCoins - coinDiscount);
      let appliedCouponId = null;
      let appliedCouponCode = '';
      let appliedCouponDiscount = 0;

      if (normalizedCouponCode) {
        const claimedCoupon = await Coupon.findOneAndUpdate(
          { code: normalizedCouponCode, isActive: true, usedBy: { $ne: req.user._id } },
          { $addToSet: { usedBy: req.user._id }, $inc: { usageCount: 1 } },
          { new: true }
        );
        if (!claimedCoupon) {
          if (coinsApplied > 0) {
            await User.findByIdAndUpdate(req.user._id, { $inc: { coins: coinsApplied } }).catch(() => { });
          }
          if (idempotencyKey) {
            const dupOrder = await Order.findOne({ customer: req.user._id, idempotencyKey })
              .populate('shop', 'name category address phone location')
              .populate('shops', 'name category address phone location')
              .populate('town', 'name district')
              .lean();
            if (dupOrder) {
              return res.status(200).json({
                success: true,
                idempotentReplay: true,
                message: 'Order already placed successfully.',
                data: sanitizeOrderForCustomer(dupOrder)
              });
            }
          }
          const exists = await Coupon.findOne({ code: normalizedCouponCode }).lean();
          return res.status(400).json({
            success: false,
            code: 'COUPON_UNAVAILABLE',
            message:
              exists && exists.isActive !== false
                ? 'You have already used this coupon code on your account.'
                : 'Invalid or unavailable coupon code.'
          });
        }
        appliedCouponId = claimedCoupon._id;
        appliedCouponCode = claimedCoupon.code;
        appliedCouponDiscount = Math.min(afterCoins, Math.round((Number(claimedCoupon.discountAmount) || 0) * 100) / 100);
      }

      const totalAmount = Math.max(0, Math.round((afterCoins - appliedCouponDiscount) * 100) / 100);

      const orderData = {
        customer: req.user._id,
        customerName: finalCustomerName,
        phone: finalPhone,
        address: finalAddress,
        deliveryLocation: finalLocation,
        instructions: (instructions || '').trim(),
        shop: primaryShop._id,
        shops: uniqueShopIds,
        town: commonTown._id,
        items: orderLines,
        subtotal,
        deliveryDistanceKm,
        deliveryRatePerKm: feeResult.ratePerKm,
        deliveryDistanceSource: feeResult.provider,
        deliveryFee,
        totalBeforeCoins,
        coinsApplied,
        coinDiscount,
        couponCode: appliedCouponCode,
        couponDiscount: appliedCouponDiscount,
        coinsEarned,
        coinsCredited: shouldCreditCoinsNow,
        coinsReversed: false,
        totalAmount,
        status: initialOrderStatus,
        paymentExpiresAt: null,
        statusHistory: [{
          status: initialOrderStatus,
          at: new Date(),
          actor: req.user._id
        }],
        financials: {
          totalRetailValue: subtotal,
          totalWholesaleValue,
          totalProductMargin,
          platformCommissionRate: 0,
          platformCommissionAmount: Math.max(0, totalProductMargin),
          shopPayoutAmount: Math.max(0, totalWholesaleValue),
          riderPayoutAmount: 0,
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
        },
        ...(idempotencyKey ? { idempotencyKey } : {})
      };

      try {
        newOrder = await Order.create(orderData);
      } catch (createErr) {
        if (coinsApplied > 0) {
          await User.findByIdAndUpdate(req.user._id, { $inc: { coins: coinsApplied } }).catch(() => { });
        }
        if (appliedCouponId) {
          await Coupon.findByIdAndUpdate(appliedCouponId, {
            $pull: { usedBy: req.user._id },
            $inc: { usageCount: -1 }
          }).catch(() => { });
        }
        throw createErr;
      }
    }

    // Credit earned JesFi Coins to customer wallet (deferred for UPI until payment verification)
    let updatedCoinBalance = null;
    if (shouldCreditCoinsNow) {
      const creditedUser = await User.findByIdAndUpdate(
        req.user._id,
        { $inc: { coins: coinsEarned } },
        { new: true }
      ).select('coins').lean();
      updatedCoinBalance = creditedUser?.coins ?? null;
    } else {
      const latestUser = await User.findById(req.user._id).select('coins').lean();
      updatedCoinBalance = latestUser?.coins ?? null;
    }

    await newOrder.populate('shop', 'name category address phone location');
    await newOrder.populate('shops', 'name category address phone location');
    await newOrder.populate('town', 'name district');

    // Only broadcast to shop/town fulfillment once paid (or immediately for COD)
    if (normalizedPaymentMethod === 'COD') {
      orderEvents.emitOrderCreated(newOrder);
    }

    const payload = sanitizeOrderForCustomer(newOrder);
    if (updatedCoinBalance !== null) {
      payload.updatedCoinBalance = updatedCoinBalance;
    }

    res.status(201).json({
      success: true,
      message: 'Order created successfully and is pending store confirmation.',
      data: payload
    });
  } catch (err) {
    if (err?.code === 11000) {
      const rawIdempotencyKey = req.get('Idempotency-Key') || req.body?.idempotencyKey;
      const idempotencyKey =
        typeof rawIdempotencyKey === 'string' && rawIdempotencyKey.trim()
          ? rawIdempotencyKey.trim().slice(0, 128)
          : undefined;
      if (idempotencyKey) {
        const winningOrder = await Order.findOne({ customer: req.user._id, idempotencyKey })
          .populate('shop', 'name category address phone location')
          .populate('shops', 'name category address phone location')
          .populate('town', 'name district')
          .catch(() => null);
        if (winningOrder) {
          return res.status(200).json({
            success: true,
            idempotentReplay: true,
            message: 'Order already created.',
            data: sanitizeOrderForCustomer(winningOrder)
          });
        }
      }
    }
    res.status(500).json({
      success: false,
      message: err.message || 'Failed to create order.'
    });
  }
});

/**
 * GET /api/orders/delivery-rate
 * Public endpoint returning the current platform delivery fee rate per km (₹/km).
 */
router.get('/delivery-rate', async (_req, res) => {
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
      message: err.message || 'Failed to load delivery rate.'
    });
  }
});

/**
 * GET /api/orders/delivery-fee
 * Calculates the authoritative road-route delivery fee between a shop and customer coordinates.
 */
router.get('/delivery-fee', async (req, res) => {
  try {
    const { shopId, lat, lng } = req.query;
    if (!shopId || !mongoose.Types.ObjectId.isValid(shopId)) {
      return res.status(400).json({ success: false, message: 'Valid shopId is required.' });
    }
    const customerLat = Number(lat);
    const customerLng = Number(lng);
    if (!Number.isFinite(customerLat) || !Number.isFinite(customerLng) || customerLat < -90 || customerLat > 90 || customerLng < -180 || customerLng > 180) {
      return res.status(400).json({ success: false, message: 'Valid customer coordinates (lat, lng) are required.' });
    }

    const shop = await Shop.findById(shopId).populate('town', 'serviceRadiusKm name').select('location name town category');
    if (!shop) {
      return res.status(404).json({ success: false, message: 'Shop not found.' });
    }

    const maxDeliveryRadiusKm = Number(shop.town?.serviceRadiusKm) > 0 ? Number(shop.town.serviceRadiusKm) : 20;

    // Fast geofence check for delivery fee preview
    let shopCoords;
    if (shop.location && Array.isArray(shop.location.coordinates) && shop.location.coordinates.length === 2) {
      shopCoords = { lat: shop.location.coordinates[1], lng: shop.location.coordinates[0] };
    }
    if (shopCoords && isValidCoordinate(shopCoords.lat, shopCoords.lng)) {
      const straightDistKm = calculateDistanceKm(customerLat, customerLng, shopCoords.lat, shopCoords.lng);
      if (straightDistKm > maxDeliveryRadiusKm) {
        return res.status(400).json({
          success: false,
          code: 'OUT_OF_DELIVERY_RANGE',
          isAvailable: false,
          distanceKm: Math.round(straightDistKm * 10) / 10,
          maxRadiusKm: maxDeliveryRadiusKm,
          message: `JesFi delivery is not available in your location (${straightDistKm.toFixed(1)} km away). Operational delivery range is ${maxDeliveryRadiusKm} km.`
        });
      }
    }

    const feeResult = await deliveryPricingService.calculateDeliveryFee(
      shop.location,
      { lat: customerLat, lng: customerLng },
      { category: shop.category }
    );

    // Dynamic Town Geofence Cap: uses town.serviceRadiusKm (defaults to 20km if unset)
    if (feeResult.distanceKm > maxDeliveryRadiusKm) {
      return res.status(400).json({
        success: false,
        code: 'OUT_OF_DELIVERY_RANGE',
        isAvailable: false,
        distanceKm: feeResult.distanceKm,
        maxRadiusKm: maxDeliveryRadiusKm,
        message: 'JesFi is not available in your location now.'
      });
    }

    res.json({
      success: true,
      data: {
        isAvailable: true,
        distanceKm: feeResult.distanceKm,
        maxRadiusKm: maxDeliveryRadiusKm,
        durationMinutes: feeResult.durationMinutes,
        ratePerKm: feeResult.ratePerKm,
        defaultFixedFee: feeResult.defaultFixedFee,
        deliveryFee: Math.round(feeResult.deliveryFee),
        isFixedDeliveryFee: Boolean(feeResult.isFixedDeliveryFee),
        pricingMode: feeResult.pricingMode || (feeResult.isFixedDeliveryFee ? 'fixed' : 'per_km'),
        fixedFeeCategory: feeResult.fixedFeeCategory || null,
        isConfigured: feeResult.isConfigured,
        provider: feeResult.provider
      }
    });
  } catch (err) {
    res.status(err.status || 503).json({
      success: false,
      code: err.code || 'ROUTING_SERVICE_UNAVAILABLE',
      message: err.message || 'Failed to calculate delivery fee.'
    });
  }
});

/**
 * GET /api/orders/reconcile-idempotency?key=<idempotencyKey>
 * Safely checks whether an order with the given client Idempotency-Key was already
 * committed on the server after a weak-network timeout or dropped response.
 */
router.get('/reconcile-idempotency', auth, allow('customer'), async (req, res) => {
  try {
    const rawKey = typeof req.query.key === 'string' ? req.query.key.trim().slice(0, 128) : '';
    if (!rawKey) {
      return res.status(400).json({
        success: false,
        message: 'Idempotency key is required.'
      });
    }

    const existingOrder = await Order.findOne({
      customer: req.user._id,
      idempotencyKey: rawKey
    })
      .populate('shop', 'name category address phone location')
      .populate('town', 'name district')
      .populate('rider', 'name phone')
      .lean();

    if (!existingOrder) {
      return res.json({
        success: true,
        found: false,
        data: null
      });
    }

    return res.json({
      success: true,
      found: true,
      data: sanitizeOrderForCustomer(existingOrder)
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      message: 'Failed to check order idempotency status.'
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
    } else {
      // Never show unplaced/cancelled unpaid UPI checkout drafts in Customer Order History
      filter.$nor = [
        { status: 'awaiting_payment' },
        {
          status: 'cancelled',
          'payment.method': 'UPI',
          'payment.status': { $in: ['pending', 'failed', 'expired'] }
        }
      ];
    }

    const parsedPage = Math.max(1, parseInt(page) || 1);
    const parsedLimit = Math.min(50, Math.max(1, parseInt(limit) || 20));

    const [total, orders] = await Promise.all([
      Order.countDocuments(filter),
      Order.find(filter)
        .populate('shop', 'name category address phone')
        .populate('shops', 'name category address phone')
        .populate('town', 'name district')
        .populate('rider', 'name phone')
        .sort({ createdAt: -1 })
        .skip((parsedPage - 1) * parsedLimit)
        .limit(parsedLimit)
        .lean()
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
 * Authoritative Order Cancellation with Role Verification & Atomic Stock Restoration.
 *
 * Cancellation Rules:
 * 1. Delivered orders can NEVER be cancelled (HTTP 400).
 * 2. Already cancelled orders reject duplicate cancellation (HTTP 400).
 * 3. Customers may only cancel their own orders while in 'pending' status (before store confirmation).
 * 4. Shop Managers can cancel orders for their assigned store in 'pending', 'confirmed', 'preparing',
 *    or 'ready_for_pickup' status with a mandatory cancellation reason.
 * 5. Out-for-delivery orders cannot be cancelled by shop managers (requires platform support).
 * 6. Super Admins may cancel orders across all stores up to 'out_for_delivery' (emergency transit override).
 * 7. Reserved inventory is restored exactly once for confirmed/preparing/ready orders.
 * 8. Out-for-delivery cancellations do not auto-restock to shelf; they flag requiresReconciliation: true.
 */
router.patch('/:orderId/cancel', auth, allow('customer', 'shop_manager', 'super_admin'), async (req, res) => {
  try {
    const { orderId } = req.params;
    const { reason } = req.body;

    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(400).json({ success: false, message: 'Invalid order ID format.' });
    }

    const initialOrder = await Order.findById(orderId);
    if (!initialOrder) {
      return res.status(404).json({ success: false, message: 'Order not found.' });
    }

    // Terminal State Check 1: Delivered orders cannot be cancelled
    if (initialOrder.status === 'delivered') {
      return res.status(400).json({
        success: false,
        message: 'Delivered orders cannot be cancelled.'
      });
    }

    // Terminal State Check 2: Prevent duplicate cancellation
    if (initialOrder.status === 'cancelled') {
      return res.status(400).json({
        success: false,
        message: 'Order has already been cancelled.'
      });
    }

    // Role-Based Authorization & Stage Enforcement
    const role = req.user.role;
    let finalReason = '';

    if (role === 'customer') {
      // Customer can ONLY cancel their own orders
      if (!initialOrder.customer.equals(req.user._id)) {
        return res.status(403).json({ success: false, message: 'Access denied. You can only cancel your own orders.' });
      }
      // Customer can ONLY cancel if order is in awaiting_payment or pending status
      if (!['awaiting_payment', 'pending'].includes(initialOrder.status)) {
        return res.status(400).json({
          success: false,
          message: `Order cannot be cancelled in status '${initialOrder.status}'. Customers may only cancel pending orders before store confirmation. Please contact the store or support.`
        });
      }
      finalReason = (reason || 'Cancelled by customer').trim();
    } else if (role === 'shop_manager') {
      const managerShopId = req.user.shop?._id || req.user.shop;
      const managerTownId = req.user.town?._id || req.user.town;
      const isTownMatch = managerTownId && initialOrder.town && initialOrder.town.toString() === managerTownId.toString();
      if (initialOrder.shop.toString() !== managerShopId.toString() && !isTownMatch) {
        return res.status(403).json({ success: false, message: 'Access denied. You can only cancel orders for your assigned town or shop.' });
      }
      // Out for delivery is locked for shop manager
      if (initialOrder.status === 'out_for_delivery') {
        return res.status(400).json({
          success: false,
          message: 'Orders currently out for delivery cannot be cancelled by shop managers. Please contact platform support.'
        });
      }
      if (!['pending', 'confirmed', 'preparing', 'ready_for_pickup'].includes(initialOrder.status)) {
        return res.status(400).json({
          success: false,
          message: `Cannot cancel order in status '${initialOrder.status}'.`
        });
      }
      if (!reason || !String(reason).trim() || String(reason).trim().length < 3) {
        return res.status(400).json({
          success: false,
          message: 'A valid cancellation reason (minimum 3 characters) is required.'
        });
      }
      finalReason = String(reason).trim();
    } else if (role === 'super_admin') {
      if (!['pending', 'confirmed', 'preparing', 'ready_for_pickup', 'out_for_delivery'].includes(initialOrder.status)) {
        return res.status(400).json({
          success: false,
          message: `Cannot cancel order in status '${initialOrder.status}'.`
        });
      }
      if (!reason || !String(reason).trim() || String(reason).trim().length < 3) {
        return res.status(400).json({
          success: false,
          message: 'A valid cancellation reason (minimum 3 characters) is required.'
        });
      }
      finalReason = String(reason).trim();
    } else {
      return res.status(403).json({ success: false, message: 'Unauthorized role for order cancellation.' });
    }

    // Execute Cancellation, Atomic Stock Restoration & Paid-Order Refund Flagging
    let cancelledOrder = null;
    const shouldRestoreStock = initialOrder.inventory?.reserved &&
      !initialOrder.inventory?.restored &&
      ['awaiting_payment', 'pending', 'confirmed', 'preparing', 'ready_for_pickup'].includes(initialOrder.status);

    const isTransitCancellation = initialOrder.status === 'out_for_delivery';

    const flagPaidOrderForRefund = async (txOrder, sessionArg) => {
      if (txOrder.payment?.status === 'paid') {
        if (!txOrder.payment.refundStatus || txOrder.payment.refundStatus === 'none') {
          txOrder.payment.refundStatus = 'pending_manual';
          txOrder.payment.refundReason = finalReason;
          txOrder.payment.refundFlaggedAt = new Date();
        }
        const paidNote = `Paid order cancelled by ${role}: ${finalReason}`;
        const paidFilter = txOrder.payment?.razorpay?.paymentId
          ? { order: txOrder._id, razorpayPaymentId: txOrder.payment.razorpay.paymentId }
          : { order: txOrder._id, status: 'paid' };
        await PaymentAttempt.updateMany(
          paidFilter,
          { $set: { requiresRefund: true, reconciliationNotes: paidNote } },
          sessionArg ? { session: sessionArg } : {}
        );
      } else if (txOrder.status === 'awaiting_payment') {
        await PaymentAttempt.updateMany(
          { order: txOrder._id, status: { $in: ['created', 'active'] } },
          { $set: { status: 'closed', reconciliationNotes: `Cancelled before payment by ${role}: ${finalReason}` } },
          sessionArg ? { session: sessionArg } : {}
        );
      }
    };

    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        const txOrder = await Order.findById(orderId).session(session);
        if (!txOrder || txOrder.status === 'cancelled' || txOrder.status === 'delivered') {
          const err = new Error('Order state changed during cancellation transaction.');
          err.code = 'INVALID_STATE';
          throw err;
        }

        // Restore reserved inventory exactly once
        if (shouldRestoreStock && txOrder.inventory?.reserved && !txOrder.inventory?.restored) {
          for (const item of txOrder.items) {
            await Product.findByIdAndUpdate(
              item.product,
              { $inc: { stock: item.quantity } },
              { session }
            );
          }
          txOrder.inventory.restored = true;
          txOrder.inventory.restoredAt = new Date();
          txOrder.inventory.restoredBy = req.user._id;
        } else if (isTransitCancellation) {
          // Out for delivery: units are with rider, flag reconciliation required
          txOrder.inventory.requiresReconciliation = true;
          txOrder.inventory.reconciliation = {
            status: 'pending_inspection',
            closureReason: finalReason,
            auditNotes: 'Transit order cancelled by administrator override. Goods held by delivery partner pending return inspection.'
          };
        }

        await flagPaidOrderForRefund(txOrder, session);

        txOrder.status = 'cancelled';
        txOrder.cancellationReason = finalReason;
        txOrder.cancelledBy = req.user._id;
        txOrder.statusHistory.push({
          status: 'cancelled',
          at: new Date(),
          actor: req.user._id,
          reason: finalReason
        });

        await reverseOrderCoinsOnCancel(txOrder, session);

        cancelledOrder = await txOrder.save({ session });
      });
    } catch (txErr) {
      // Standalone MongoDB fallback only for unpaid COD orders; paid/UPI cancellations require transactions
      const isPaidOrUpi = initialOrder.payment?.status === 'paid' || initialOrder.payment?.method === 'UPI';
      if (!isPaidOrUpi && (txErr.message?.includes('Transaction numbers are only allowed') || txErr.message?.includes('replica set') || txErr.code === 20)) {
        const fallbackOrder = await Order.findById(orderId);
        if (!fallbackOrder || fallbackOrder.status === 'cancelled' || fallbackOrder.status === 'delivered') {
          return res.status(400).json({ success: false, message: 'Cannot cancel order; state has already changed.' });
        }

        if (shouldRestoreStock && fallbackOrder.inventory?.reserved && !fallbackOrder.inventory?.restored) {
          for (const item of fallbackOrder.items) {
            await Product.findByIdAndUpdate(item.product, { $inc: { stock: item.quantity } });
          }
          fallbackOrder.inventory.restored = true;
          fallbackOrder.inventory.restoredAt = new Date();
          fallbackOrder.inventory.restoredBy = req.user._id;
        } else if (isTransitCancellation) {
          fallbackOrder.inventory.requiresReconciliation = true;
          fallbackOrder.inventory.reconciliation = {
            status: 'pending_inspection',
            closureReason: finalReason,
            auditNotes: 'Transit order cancelled by administrator override.'
          };
        }

        fallbackOrder.status = 'cancelled';
        fallbackOrder.cancellationReason = finalReason;
        fallbackOrder.cancelledBy = req.user._id;
        fallbackOrder.statusHistory.push({
          status: 'cancelled',
          at: new Date(),
          actor: req.user._id,
          reason: finalReason
        });

        await reverseOrderCoinsOnCancel(fallbackOrder, null);

        cancelledOrder = await fallbackOrder.save();
      } else if (isPaidOrUpi && isTransactionUnsupportedError(txErr)) {
        return res.status(503).json({
          success: false,
          code: 'MONGODB_TRANSACTIONS_REQUIRED',
          message: 'MongoDB replica set transactions are required to cancel paid or UPI orders safely.'
        });
      } else {
        throw txErr;
      }
    } finally {
      await session.endSession();
    }

    orderEvents.emitOrderCancelled(cancelledOrder, role);

    // Also notify manager shop room
    safeEmit(io => {
      const payload = orderEvents.sanitizeOrderEventPayload(cancelledOrder);
      payload.cancellationReason = finalReason;
      io.to(`shop:${cancelledOrder.shop}`).emit('order:cancelled', payload);
    });

    res.json({
      success: true,
      message: 'Order cancelled successfully.' + (shouldRestoreStock ? ' Reserved inventory has been restored.' : ''),
      data: role === 'customer' ? sanitizeOrderForCustomer(cancelledOrder) : cancelledOrder
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: err.message || 'Failed to cancel order.'
    });
  }
});

// =============================================================================
// SHOP MANAGER ORDER APIS
// =============================================================================

/**
 * GET /api/orders/shop
 * Town / Location Manager Order Queue: returns all orders belonging to manager's assigned town and its shops.
 */
router.get('/shop', auth, allow('shop_manager'), async (req, res) => {
  try {
    const managerTownId = req.user.town?._id || req.user.town;
    const managerShopId = req.user.shop?._id || req.user.shop;

    if (!managerTownId && !managerShopId) {
      return res.status(403).json({ success: false, message: 'Location Manager has no assigned town or shop.' });
    }

    // Resolve all shops situated within the manager's assigned town
    let allowedShopIds = [];
    if (managerTownId) {
      const townShops = await Shop.find({ town: managerTownId }).select('_id').lean();
      allowedShopIds = townShops.map(s => s._id.toString());
    }
    if (managerShopId && !allowedShopIds.includes(managerShopId.toString())) {
      allowedShopIds.push(managerShopId.toString());
    }

    const { status, search, shopId, page = 1, limit = 20 } = req.query;

    // Construct town-scoped order filter
    let filter = {};
    if (shopId && shopId !== 'all') {
      if (!allowedShopIds.includes(shopId.toString())) {
        return res.status(403).json({ success: false, message: 'Access denied: Shop does not belong to your assigned town.' });
      }
      const sOid = new mongoose.Types.ObjectId(shopId);
      filter.$or = [{ shop: sOid }, { shops: sOid }];
    } else if (allowedShopIds.length > 0) {
      const allowedOids = allowedShopIds.map(id => new mongoose.Types.ObjectId(id));
      if (managerTownId) {
        filter.$or = [
          { town: new mongoose.Types.ObjectId(managerTownId) },
          { shop: { $in: allowedOids } },
          { shops: { $in: allowedOids } }
        ];
      } else {
        filter.$or = [
          { shop: { $in: allowedOids } },
          { shops: { $in: allowedOids } }
        ];
      }
    } else {
      filter.$or = [{ shop: managerShopId }, { shops: managerShopId }];
    }

    if (status && String(status).trim() && String(status).trim() !== 'all') {
      const requestedStatus = String(status).trim();
      if (requestedStatus === 'awaiting_payment') {
        // Unpaid UPI orders must never enter shop/town fulfillment queues
        return res.json({
          success: true,
          count: 0,
          total: 0,
          page: 1,
          limit: Math.min(100, Math.max(1, parseInt(limit) || 20)),
          totalPages: 0,
          counts: {},
          data: []
        });
      }
      filter.status = requestedStatus;
    } else {
      // Unpaid UPI orders must never enter shop/town fulfillment queues
      filter.status = { $ne: 'awaiting_payment' };
    }

    if (search && String(search).trim()) {
      const rawQ = String(search).trim();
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
      if (filter.$or) {
        const preservedStatus = filter.status;
        filter = { $and: [{ $or: filter.$or }, { $or: searchConditions }] };
        if (preservedStatus) filter.$and.push({ status: preservedStatus });
      } else {
        filter.$or = searchConditions;
      }
    }

    const parsedPage = Math.max(1, parseInt(page) || 1);
    const parsedLimit = Math.min(100, Math.max(1, parseInt(limit) || 20));

    // Base match condition for summary aggregation across all town shops (excluding awaiting_payment)
    const allowedOids = allowedShopIds.map(id => new mongoose.Types.ObjectId(id));
    const aggBaseMatch = managerTownId
      ? { $or: [{ town: new mongoose.Types.ObjectId(managerTownId) }, { shop: { $in: allowedOids } }, { shops: { $in: allowedOids } }] }
      : { $or: [{ shop: new mongoose.Types.ObjectId(managerShopId) }, { shops: new mongoose.Types.ObjectId(managerShopId) }] };
    const aggMatch = { $and: [aggBaseMatch, { status: { $ne: 'awaiting_payment' } }] };

    // Compute status counts for manager dashboard tab badges
    const [countsByStatus, total, orders] = await Promise.all([
      Order.aggregate([
        { $match: aggMatch },
        { $group: { _id: '$status', count: { $sum: 1 } } }
      ]),
      Order.countDocuments(filter),
      Order.find(filter)
        .populate('customer', 'name phone email')
        .populate('shop', 'name category address phone')
        .populate('shops', 'name category address phone')
        .populate('rider', 'name phone')
        .populate('town', 'name district')
        .sort({ createdAt: -1 })
        .skip((parsedPage - 1) * parsedLimit)
        .limit(parsedLimit)
        .lean()
    ]);

    const summary = {
      total: 0,
      pending: 0,
      confirmed: 0,
      preparing: 0,
      ready_for_pickup: 0,
      out_for_delivery: 0,
      delivered: 0,
      cancelled: 0
    };
    countsByStatus.forEach(item => {
      if (summary[item._id] !== undefined) {
        summary[item._id] = item.count;
      }
      summary.total += item.count;
    });

    res.json({
      success: true,
      data: orders,
      summary,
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
 * Authorized for assigned shop_manager or super_admin.
 */
router.patch('/:orderId/confirm', auth, allow('shop_manager', 'super_admin'), async (req, res) => {
  const { orderId } = req.params;

  if (!mongoose.Types.ObjectId.isValid(orderId)) {
    return res.status(400).json({ success: false, message: 'Invalid order ID format.' });
  }

  // Check shop ownership before transaction for shop_manager
  const initialOrder = await Order.findById(orderId);
  if (!initialOrder) {
    return res.status(404).json({ success: false, message: 'Order not found.' });
  }

  if (req.user.role === 'shop_manager') {
    const managerShopId = req.user.shop?._id || req.user.shop;
    const managerTownId = req.user.town?._id || req.user.town;
    const isShopMatch = managerShopId && initialOrder.shop.toString() === managerShopId.toString();
    const isTownMatch = managerTownId && initialOrder.town && initialOrder.town.toString() === managerTownId.toString();
    if (!isShopMatch && !isTownMatch) {
      return res.status(403).json({ success: false, message: 'Access denied. You can only confirm orders for your assigned town or shop.' });
    }
  }

  if (initialOrder.payment?.method === 'UPI' && initialOrder.payment?.status !== 'paid') {
    return res.status(400).json({
      success: false,
      message: 'Cannot confirm an unpaid UPI order. Payment verification is required first.'
    });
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

    try {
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

        const isPreReservedUpi = order.payment?.method === 'UPI' && Boolean(order.inventory?.reserved);
        if (order.inventory?.reserved && !isPreReservedUpi) {
          const err = new Error('Inventory has already been reserved for this order.');
          err.code = 'ALREADY_RESERVED';
          throw err;
        }

        // Atomically decrement stock only if not already pre-reserved (COD orders)
        if (!isPreReservedUpi) {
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
          order.inventory.reserved = true;
          order.inventory.reservedAt = new Date();
        }

        // Update Order Status
        order.status = 'confirmed';
        order.statusHistory.push({
          status: 'confirmed',
          at: new Date(),
          actor: req.user._id
        });

        confirmedOrder = await order.save({ session });
      });
    } catch (txErr) {
      // Standalone MongoDB fallback if replica-set transactions are unsupported
      if (txErr.message?.includes('Transaction numbers are only allowed') || txErr.message?.includes('replica set') || txErr.code === 20) {
        const order = await Order.findById(orderId);
        if (!order || order.status !== 'pending' || order.inventory?.reserved) {
          return res.status(400).json({ success: false, message: 'Cannot confirm order; invalid status or already reserved.' });
        }
        const decremented = [];
        try {
          for (const item of order.items) {
            const updated = await Product.findOneAndUpdate(
              { _id: item.product, isAvailable: true, stock: { $gte: item.quantity } },
              { $inc: { stock: -item.quantity } },
              { new: true }
            );
            if (!updated) {
              const err = new Error(`Insufficient stock for product '${item.name}'. Order confirmation aborted.`);
              err.code = 'INSUFFICIENT_STOCK';
              throw err;
            }
            decremented.push({ product: item.product, quantity: item.quantity });
          }
          order.status = 'confirmed';
          order.inventory.reserved = true;
          order.inventory.reservedAt = new Date();
          order.statusHistory.push({
            status: 'confirmed',
            at: new Date(),
            actor: req.user._id
          });
          confirmedOrder = await order.save();
        } catch (err) {
          for (const d of decremented) {
            await Product.findByIdAndUpdate(d.product, { $inc: { stock: d.quantity } });
          }
          throw err;
        }
      } else {
        throw txErr;
      }
    }

    orderEvents.emitOrderConfirmed(confirmedOrder);

    // Also notify manager's own shop room
    const managerShopId = confirmedOrder.shop?._id || confirmedOrder.shop;
    safeEmit(io => {
      const payload = orderEvents.sanitizeOrderEventPayload(confirmedOrder);
      io.to(`shop:${managerShopId}`).emit('order:confirmed', payload);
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
 * Shop Manager / Super Admin marks order as preparing (confirmed -> preparing).
 */
router.patch('/:orderId/preparing', auth, allow('shop_manager', 'super_admin'), async (req, res) => {
  try {
    const { orderId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(400).json({ success: false, message: 'Invalid order ID format.' });
    }

    const order = await Order.findById(orderId);
    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found.' });
    }

    if (req.user.role === 'shop_manager') {
      const managerShopId = req.user.shop?._id || req.user.shop;
      const managerTownId = req.user.town?._id || req.user.town;
      const isShopMatch = managerShopId && order.shop.toString() === managerShopId.toString();
      const isTownMatch = managerTownId && order.town && order.town.toString() === managerTownId.toString();
      if (!isShopMatch && !isTownMatch) {
        return res.status(403).json({ success: false, message: 'Access denied. You can only manage orders for your assigned town or shop.' });
      }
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

    orderEvents.emitOrderPreparing(order);

    // Also notify manager's own shop room
    safeEmit(io => {
      const payload = orderEvents.sanitizeOrderEventPayload(order);
      io.to(`shop:${order.shop}`).emit('order:preparing', payload);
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
 * Shop Manager / Super Admin marks order as ready for pickup and commits estimated delivery time.
 */
router.patch('/:orderId/ready', auth, allow('shop_manager', 'super_admin'), async (req, res) => {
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

    const order = await Order.findById(orderId);
    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found.' });
    }

    if (req.user.role === 'shop_manager') {
      const managerShopId = req.user.shop?._id || req.user.shop;
      const managerTownId = req.user.town?._id || req.user.town;
      const isShopMatch = managerShopId && order.shop.toString() === managerShopId.toString();
      const isTownMatch = managerTownId && order.town && order.town.toString() === managerTownId.toString();
      if (!isShopMatch && !isTownMatch) {
        return res.status(403).json({ success: false, message: 'Access denied. You can only manage orders for your assigned town or shop.' });
      }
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

    orderEvents.emitOrderReady(order);

    // Also notify manager's own shop room
    const managerShopId = order.shop?._id || order.shop;
    safeEmit(io => {
      const payload = orderEvents.sanitizeOrderEventPayload(order);
      io.to(`shop:${managerShopId}`).emit('order:ready_for_pickup', payload);
      io.to(`shop:${managerShopId}`).emit('order:ready', payload);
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
 * Shop Manager or Super Admin assigns a delivery partner from the same town to the order.
 */
router.patch('/:orderId/assign-rider', auth, allow('shop_manager', 'super_admin'), async (req, res) => {
  try {
    const { orderId } = req.params;
    const { riderId } = req.body;

    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(400).json({ success: false, message: 'Invalid order ID format.' });
    }

    if (!riderId || !mongoose.Types.ObjectId.isValid(riderId)) {
      return res.status(400).json({ success: false, message: 'Valid riderId is required.' });
    }

    const order = await Order.findById(orderId);
    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found.' });
    }

    if (req.user.role === 'shop_manager') {
      const managerShopId = req.user.shop?._id || req.user.shop || '';
      const managerTownId = req.user.town?._id || req.user.town;
      if (order.shop.toString() !== managerShopId.toString()) {
        const isTownMatch = managerTownId && order.town.toString() === managerTownId.toString();
        if (!isTownMatch) {
          return res.status(403).json({ success: false, message: 'Access denied. You can only assign riders for your assigned location or shop.' });
        }
      }
    }

    if (!['ready_for_pickup', 'preparing', 'confirmed'].includes(order.status)) {
      return res.status(400).json({
        success: false,
        message: `Cannot assign rider to order in status '${order.status}'.`
      });
    }

    // Verify Rider account and active status (cross-town delivery allowed across all towns)
    const rider = await User.findById(riderId);
    if (!rider || !rider.isActive || rider.role !== 'rider') {
      return res.status(400).json({ success: false, message: 'Selected user is not an active delivery partner (rider).' });
    }

    order.rider = rider._id;
    order.statusHistory.push({
      status: 'rider_assigned',
      at: new Date(),
      actor: req.user._id
    });
    await order.save();

    // Populate rider and shops before emitting & returning
    await order.populate('rider', 'name phone email town');
    await order.populate('shop', 'name category address phone location');
    await order.populate('shops', 'name category address phone location');

    orderEvents.emitOrderRiderAssigned(order, rider);

    // Also notify shop and town rooms
    safeEmit(io => {
      const payload = orderEvents.sanitizeOrderEventPayload(order);
      payload.rider = {
        id: rider._id.toString(),
        name: rider.name,
        phone: rider.phone || ''
      };
      const shopIds = (payload.shopIds || []).length > 0
        ? payload.shopIds
        : [order.shop?._id || order.shop].filter(Boolean).map(id => id.toString());
      for (const sId of shopIds) {
        io.to(`shop:${sId}`).emit('order:rider_assigned', payload);
      }
      if (order.town) {
        const tId = order.town._id ? order.town._id.toString() : order.town.toString();
        io.to(`town:${tId}`).emit('order:rider_assigned', payload);
      }
      if (rider.town) {
        const riderTownId = rider.town._id ? rider.town._id.toString() : rider.town.toString();
        const orderTownId = order.town ? (order.town._id ? order.town._id.toString() : order.town.toString()) : '';
        if (riderTownId && riderTownId !== orderTownId) {
          io.to(`town:${riderTownId}`).emit('order:rider_assigned', payload);
        }
      }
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
    const sortOrder = filter.status === 'delivered' ? { updatedAt: -1 } : { createdAt: -1 };

    const [total, orders, riderDoc] = await Promise.all([
      Order.countDocuments(filter),
      Order.find(filter)
        .populate('shop', 'name address phone category location')
        .populate('shops', 'name address phone category location')
        .populate('town', 'name district')
        .sort(sortOrder)
        .skip((parsedPage - 1) * parsedLimit)
        .limit(parsedLimit),
      User.findById(req.user._id).select('riderPoints totalDeliveries').lean()
    ]);

    res.json({
      success: true,
      data: orders.map(sanitizeOrderForRider),
      riderStats: {
        points: riderDoc?.riderPoints || 0,
        totalDeliveries: riderDoc?.totalDeliveries || 0
      },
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
    order.pickedUpAt = new Date();
    order.statusHistory.push({
      status: 'out_for_delivery',
      at: order.pickedUpAt,
      actor: req.user._id
    });

    // Optional initial rider GPS coordinates sent at pickup confirmation
    const { lat, lng, heading, speed, timestamp } = req.body || {};
    let hasInitialGps = false;
    let tapCoords = null;
    if (lat !== undefined && lng !== undefined) {
      const numLat = Number(lat);
      const numLng = Number(lng);
      if (isValidCoordinate(numLat, numLng) && !(numLat === 0 && numLng === 0)) {
        const parsedTime = timestamp ? new Date(timestamp) : new Date();
        tapCoords = { lat: numLat, lng: numLng };
        order.riderLocation = {
          lat: numLat,
          lng: numLng,
          heading: Number.isFinite(Number(heading)) ? Number(heading) : null,
          speed: Number.isFinite(Number(speed)) ? Number(speed) : null,
          updatedAt: isNaN(parsedTime.getTime()) ? new Date() : parsedTime
        };
        hasInitialGps = true;
      }
    }

    // Snapshot pickup location (prefer calibrated shop storefront coords, fall back to tap GPS)
    try {
      const pickupShop = order.shop ? await Shop.findById(order.shop).select('location').lean() : null;
      const shopPt = extractPoint(pickupShop?.location) || tapCoords;
      if (shopPt) {
        order.pickupLocationSnapshot = { lat: shopPt.lat, lng: shopPt.lng };
      }
    } catch {
      if (tapCoords) {
        order.pickupLocationSnapshot = { lat: tapCoords.lat, lng: tapCoords.lng };
      }
    }

    await order.save();
    await order.populate('shop', 'name address phone category location');
    await order.populate('shops', 'name address phone category location');
    await order.populate('town', 'name district');

    orderEvents.emitOrderPickedUp(order);
    if (hasInitialGps && order.riderLocation) {
      orderEvents.emitRiderLocationUpdated(order._id, order.riderLocation, order.customer);
    }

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

    if (order.payment?.method !== 'COD') {
      return res.status(400).json({
        success: false,
        message: `Cannot collect COD for payment method '${order.payment?.method || 'unknown'}'. Only COD orders support cash collection.`
      });
    }

    // P6: Atomic conditional COD collection update so cash collection and QR payment cannot both succeed
    const collectedOrder = await Order.findOneAndUpdate(
      {
        _id: orderId,
        rider: req.user._id,
        status: 'out_for_delivery',
        'payment.method': 'COD',
        'payment.status': { $in: ['pending', 'qr_created', 'expired'] }
      },
      {
        $set: {
          'payment.status': 'collected',
          'payment.collectedAt': new Date(),
          'payment.collectedBy': req.user._id,
          'payment.depositStatus': 'held_by_rider'
        }
      },
      { new: true }
    );

    if (!collectedOrder) {
      const latest = await Order.findById(orderId);
      if (!latest) {
        return res.status(404).json({ success: false, message: 'Order not found.' });
      }
      if (!latest.rider || !latest.rider.equals(req.user._id)) {
        return res.status(403).json({ success: false, message: 'Access denied. Order is not assigned to you.' });
      }
      if (latest.status !== 'out_for_delivery') {
        return res.status(400).json({
          success: false,
          message: `Cannot collect COD in status '${latest.status}'. Order must be 'out_for_delivery'.`
        });
      }
      if (latest.payment?.method !== 'COD') {
        return res.status(400).json({
          success: false,
          message: `Cannot collect COD for payment method '${latest.payment?.method || 'unknown'}'. Only COD orders support cash collection.`
        });
      }
      return res.status(400).json({
        success: false,
        message: 'Payment has already been completed for this order.'
      });
    }

    await PaymentAttempt.updateMany(
      { order: orderId, flowType: 'COD_QR_FALLBACK', status: { $in: ['created', 'active'] } },
      { $set: { status: 'closed', reconciliationNotes: 'Closed because rider collected cash via COD.' } }
    );

    orderEvents.emitOrderPayment(collectedOrder);

    res.json({
      success: true,
      message: `COD payment of ₹${collectedOrder.totalAmount} collected successfully.`,
      data: sanitizeOrderForRider(collectedOrder)
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to record COD collection.' });
  }
});

/**
 * POST /api/orders/:orderId/razorpay-order
 * Customer creates (or idempotently fetches) a Razorpay Order for Standard Checkout.
 */
router.post('/:orderId/razorpay-order', auth, allow('customer'), paymentActionLimiter, async (req, res) => {
  try {
    const result = await orderPaymentService.createCheckoutRazorpayOrder({
      orderId: req.params.orderId,
      customerId: req.user._id
    });
    return res.status(200).json({
      success: true,
      isExisting: result.isExisting,
      data: result.data
    });
  } catch (err) {
    const statusCode = err?.statusCode || 500;
    const detail = err?.detail || err?.error?.description || err?.message || String(err);
    console.error('[POST /api/orders/:orderId/razorpay-order] Error:', {
      orderId: req.params.orderId,
      statusCode,
      code: err?.code,
      detail
    });
    return res.status(statusCode).json({
      success: false,
      code: err?.code || 'RAZORPAY_ORDER_ERROR',
      message: err?.message || 'Failed to initiate Razorpay checkout order.',
      ...(process.env.NODE_ENV !== 'production' ? { detail } : {})
    });
  }
});

/**
 * POST /api/orders/:orderId/verify-payment
 * Customer submits Razorpay Standard Checkout callback for independent backend verification.
 */
router.post('/:orderId/verify-payment', auth, allow('customer'), paymentActionLimiter, async (req, res) => {
  try {
    const razorpayOrderId = req.body?.razorpay_order_id || req.body?.razorpayOrderId;
    const razorpayPaymentId = req.body?.razorpay_payment_id || req.body?.razorpayPaymentId;
    const razorpaySignature = req.body?.razorpay_signature || req.body?.razorpaySignature;

    const result = await orderPaymentService.verifyCheckoutPayment({
      orderId: req.params.orderId,
      customerId: req.user._id,
      razorpayOrderId,
      razorpayPaymentId,
      razorpaySignature
    });
    return res.status(200).json({
      success: true,
      alreadyVerified: result.alreadyVerified,
      data: result.data
    });
  } catch (err) {
    const statusCode = err?.statusCode || 500;
    return res.status(statusCode).json({
      success: false,
      code: err?.code || 'PAYMENT_VERIFICATION_ERROR',
      message: err?.message || 'Failed to verify Razorpay payment.'
    });
  }
});

/**
 * POST /api/orders/:orderId/upi-qr
 * Assigned rider generates (or idempotently fetches) a single-use fixed-amount Razorpay UPI QR fallback for a COD order.
 */
router.post('/:orderId/upi-qr', auth, allow('rider'), paymentActionLimiter, async (req, res) => {
  try {
    const result = await orderPaymentService.generateCodQrFallback({
      orderId: req.params.orderId,
      riderId: req.user._id
    });
    return res.status(200).json({
      success: true,
      isExisting: result.isExisting,
      data: result.data
    });
  } catch (err) {
    const statusCode = err?.statusCode || 500;
    return res.status(statusCode).json({
      success: false,
      code: err?.code || 'UPI_QR_ERROR',
      message: err?.message || 'Failed to generate UPI QR fallback.'
    });
  }
});

/**
 * GET /api/orders/:orderId/payment-status
 * Fetches & reconciles order payment status for owning customer, assigned rider, or super_admin.
 */
router.get('/:orderId/payment-status', auth, paymentActionLimiter, async (req, res) => {
  try {
    const data = await orderPaymentService.getOrderPaymentStatus({
      orderId: req.params.orderId,
      requester: req.user
    });
    return res.json({
      success: true,
      data
    });
  } catch (err) {
    const statusCode = err?.statusCode || 500;
    return res.status(statusCode).json({
      success: false,
      code: err?.code || 'PAYMENT_STATUS_ERROR',
      message: err?.message || 'Failed to retrieve order payment status.'
    });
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

    // Financial Integrity: Payment must be verified before marking delivered
    const payMethod = order.payment?.method || 'COD';
    const payStatus = order.payment?.status || 'pending';

    if (payMethod === 'COD' && !['collected', 'paid'].includes(payStatus)) {
      return res.status(400).json({
        success: false,
        message: 'Cannot mark COD order as delivered before collecting cash or verifying UPI QR payment.'
      });
    }

    if (payMethod === 'UPI' && payStatus !== 'paid') {
      return res.status(400).json({
        success: false,
        message: 'Cannot mark UPI order as delivered before verified Razorpay payment.'
      });
    }

    if (!['COD', 'UPI'].includes(payMethod)) {
      return res.status(400).json({
        success: false,
        message: `Unsupported payment method '${payMethod}'.`
      });
    }

    const nowDelivered = new Date();
    order.status = 'delivered';
    order.deliveredAt = nowDelivered;
    order.statusHistory.push({
      status: 'delivered',
      at: nowDelivered,
      actor: req.user._id
    });

    // Compute and lock authoritative pickup-to-delivery road KM (unaffected by traffic)
    let pickupShopLoc = null;
    if (!(Number(order.deliveryDistanceKm) > 0) && order.shop) {
      try {
        const pickupShop = await Shop.findById(order.shop).select('location').lean();
        pickupShopLoc = pickupShop ? pickupShop.location : null;
      } catch { }
    }
    const travelMetrics = await computePickupToDeliveryKm(order, pickupShopLoc);
    order.deliveryTravelDistanceKm = travelMetrics.distanceKm;
    if (!(Number(order.deliveryDistanceKm) > 0) && travelMetrics.distanceKm > 0) {
      order.deliveryDistanceKm = travelMetrics.distanceKm;
      order.deliveryDistanceSource = travelMetrics.source;
    }

    await order.save();

    // Award +5 JesFi Rider Points & increment totalDeliveries for completed delivery
    let updatedRiderStats = null;
    try {
      const updatedRider = await User.findByIdAndUpdate(
        req.user._id,
        { $inc: { riderPoints: 5, totalDeliveries: 1 } },
        { new: true, select: 'riderPoints totalDeliveries' }
      ).lean();
      if (updatedRider) {
        updatedRiderStats = {
          points: updatedRider.riderPoints || 0,
          totalDeliveries: updatedRider.totalDeliveries || 0
        };
      }
    } catch (ptsErr) {
      console.warn('[Orders] Failed to award rider points on delivery:', ptsErr.message);
    }

    // Increment real delivered soldCount per product based on ordered quantity
    const soldOps = (order.items || [])
      .filter((item) => item.product && mongoose.Types.ObjectId.isValid(item.product))
      .map((item) => ({
        updateOne: {
          filter: { _id: item.product },
          update: { $inc: { soldCount: Math.max(1, Number(item.quantity) || 1) } }
        }
      }));
    if (soldOps.length > 0) {
      Product.bulkWrite(soldOps).catch((incErr) => {
        console.warn('[Orders] Failed to increment product soldCount on delivery:', incErr.message);
      });
    }

    orderEvents.emitOrderDelivered(order);

    res.json({
      success: true,
      message: 'Order marked as delivered successfully.',
      riderPointsEarned: 5,
      riderStats: updatedRiderStats,
      data: sanitizeOrderForRider(order)
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to mark order delivered.' });
  }
});

/**
 * POST /api/orders/:orderId/rate
 * Customer rates and optionally writes a review for a delivered order.
 * Recomputes true average Product.rating and Product.ratingCount across all Reviews.
 */
router.post('/:orderId/rate', auth, allow('customer'), async (req, res) => {
  try {
    const { orderId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(400).json({ success: false, message: 'Invalid order ID format.' });
    }

    const rawRating = Number(req.body?.rating);
    if (!Number.isFinite(rawRating) || rawRating < 1 || rawRating > 5) {
      return res.status(400).json({ success: false, message: 'Rating must be between 1 and 5 stars.' });
    }
    const rating = Math.round(rawRating);
    const comment = typeof req.body?.comment === 'string' ? req.body.comment.trim().slice(0, 1000) : '';

    const order = await Order.findById(orderId);
    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found.' });
    }

    if (!order.customer || !order.customer.equals(req.user._id)) {
      return res.status(403).json({ success: false, message: 'Access denied.' });
    }

    if (order.status !== 'delivered') {
      return res.status(400).json({
        success: false,
        message: 'You can rate an order only after it has been delivered.'
      });
    }

    const customerName = req.user.name || order.customerName || 'Customer';
    const targetProductId = req.body?.productId;

    const productIds = Array.from(
      new Set(
        (order.items || [])
          .map((it) => (it.product ? String(it.product) : ''))
          .filter((id) => mongoose.Types.ObjectId.isValid(id))
          .filter((id) => !targetProductId || id === String(targetProductId))
      )
    );

    const updatedProducts = [];
    for (const prodIdStr of productIds) {
      const prodObjectId = new mongoose.Types.ObjectId(prodIdStr);
      await Review.findOneAndUpdate(
        { order: order._id, product: prodObjectId, customer: req.user._id },
        {
          $set: {
            rating,
            comment,
            customerName
          }
        },
        { upsert: true, new: true, setDefaultsOnInsert: true }
      );

      const agg = await Review.aggregate([
        { $match: { product: prodObjectId } },
        {
          $group: {
            _id: '$product',
            avgRating: { $avg: '$rating' },
            count: { $sum: 1 }
          }
        }
      ]);

      const stats = agg[0];
      const nextAvg = stats ? Math.round(stats.avgRating * 10) / 10 : 5.0;
      const nextCount = stats ? stats.count : 0;

      await Product.findByIdAndUpdate(prodObjectId, {
        $set: {
          rating: nextAvg,
          ratingCount: nextCount
        }
      });

      updatedProducts.push({ productId: prodIdStr, rating: nextAvg, ratingCount: nextCount });
    }

    order.customerRating = rating;
    if (req.body?.comment !== undefined) {
      order.customerReview = comment;
    }
    order.ratedAt = new Date();
    await order.save();

    res.json({
      success: true,
      message: 'Thank you for rating your order!',
      data: {
        order: sanitizeOrderForCustomer(order),
        rating,
        comment: order.customerReview,
        updatedProducts
      }
    });
  } catch (err) {
    console.error('[Orders] Failed to submit order rating:', err);
    res.status(500).json({ success: false, message: 'Failed to submit rating.' });
  }
});

/**
 * PATCH /api/orders/:orderId/location
 * Live GPS coordinate update from assigned delivery partner.
 */
router.patch('/:orderId/location', auth, allow('rider'), async (req, res) => {
  try {
    const { orderId } = req.params;
    const { lat, lng, timestamp, heading, speed } = req.body;

    const result = await updateRiderLocation(orderId, req.user._id, { lat, lng, timestamp, heading, speed });
    res.json({ success: true, message: 'Location updated successfully.', data: result.location });
  } catch (err) {
    res.status(err.status || 500).json({ success: false, message: err.message || 'Failed to update delivery partner location.' });
  }
});

/**
 * GET /api/orders/:orderId/route
 * Returns shortest road route between the assigned rider's position (or shop)
 * and the customer delivery destination for in-app navigation and live tracking polylines.
 */
router.get('/:orderId/route', auth, async (req, res) => {
  try {
    const { orderId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(400).json({ success: false, message: 'Invalid order ID format.' });
    }

    const order = await Order.findById(orderId)
      .populate('shop', 'name address location')
      .populate('shops', 'name address location');
    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found.' });
    }

    // Role-based authorization: Rider assigned to order, Customer who owns order, Super Admin, or Shop/Town Manager
    const isAssignedRider = req.user.role === 'rider' && order.rider && order.rider.equals(req.user._id);
    const isCustomerOwner = req.user.role === 'customer' && order.customer.equals(req.user._id);
    const isSuperAdmin = req.user.role === 'super_admin';
    const mgrShopId = req.user.shop?._id || req.user.shop;
    const mgrTownId = req.user.town?._id || req.user.town;
    const isShopManager = req.user.role === 'shop_manager' && (
      (mgrShopId && order.shop && order.shop._id.equals(mgrShopId)) ||
      (mgrTownId && order.town && order.town.equals(mgrTownId))
    );

    if (!isAssignedRider && !isCustomerOwner && !isSuperAdmin && !isShopManager) {
      return res.status(403).json({ success: false, message: 'Access denied to order route data.' });
    }

    // Determine origin: live query coords, stored riderLocation, or shop location
    let originCoords = null;
    if (req.query.lat !== undefined && req.query.lng !== undefined) {
      const qLat = Number(req.query.lat);
      const qLng = Number(req.query.lng);
      if (isValidCoordinate(qLat, qLng) && !(qLat === 0 && qLng === 0)) {
        originCoords = { lat: qLat, lng: qLng };
      }
    }

    if (!originCoords && order.riderLocation?.lat && order.riderLocation?.lng) {
      originCoords = { lat: order.riderLocation.lat, lng: order.riderLocation.lng };
    }

    if (!originCoords && order.shop?.location) {
      originCoords = deliveryPricingService.extractCoordinates(order.shop.location);
    }

    const destCoords = deliveryPricingService.extractCoordinates(order.deliveryLocation);

    if (!originCoords || !destCoords) {
      return res.status(400).json({ success: false, message: 'Could not determine route coordinates.' });
    }

    const rawShops = Array.isArray(order.shops) && order.shops.length > 0 ? order.shops : (order.shop ? [order.shop] : []);
    const shopWaypoints = rawShops
      .map((s) => {
        const coords = deliveryPricingService.extractCoordinates(s?.location);
        if (!coords) return null;
        return {
          id: (s._id || s.id || '').toString(),
          name: s.name || 'Shop',
          address: s.address || '',
          lat: coords.lat,
          lng: coords.lng
        };
      })
      .filter(Boolean);

    let routeData = null;
    if (process.env.GOOGLE_ROUTES_API_KEY) {
      try {
        routeData = await getGoogleTrackingRoute(originCoords, destCoords);
      } catch (googleErr) {
        console.warn(`[orders/:orderId/route] Google Routes polyline failed, falling back to distance estimate: ${googleErr.message}`);
      }
    }
    if (!routeData) {
      routeData = await deliveryPricingService.getRoadDistanceKm(originCoords, destCoords);
    }
    res.json({
      success: true,
      data: {
        route: {
          distanceKm: routeData.distanceKm,
          durationMinutes: routeData.durationMinutes,
          geometry: routeData.geometry,
          steps: Array.isArray(routeData.steps) ? routeData.steps : [],
          provider: routeData.provider,
          source: routeData.provider || 'google_routes',
          mode: 'driving'
        },
        origin: originCoords,
        destination: destCoords,
        waypoints: {
          shops: shopWaypoints,
          rider: order.riderLocation?.lat && order.riderLocation?.lng ? {
            lat: order.riderLocation.lat,
            lng: order.riderLocation.lng,
            heading: order.riderLocation.heading ?? null,
            updatedAt: order.riderLocation.updatedAt || null
          } : null,
          home: destCoords
        },
        distanceKm: routeData.distanceKm,
        durationMinutes: routeData.durationMinutes,
        geometry: routeData.geometry,
        steps: Array.isArray(routeData.steps) ? routeData.steps : [],
        provider: routeData.provider
      }
    });
  } catch (err) {
    res.status(err.status || 503).json({
      success: false,
      code: err.code || 'ROUTING_SERVICE_UNAVAILABLE',
      message: err.message || 'Route calculation failed.'
    });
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
      .populate('shops', 'name category address phone location')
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
      const managerTownId = req.user.town?._id || req.user.town;
      const isShopMatch = managerShopId && (
        (order.shop && (order.shop._id || order.shop).toString() === managerShopId.toString()) ||
        (Array.isArray(order.shops) && order.shops.some(s => (s._id || s).toString() === managerShopId.toString()))
      );
      const isTownMatch = managerTownId && order.town && (order.town._id || order.town).toString() === managerTownId.toString();

      if (!isShopMatch && !isTownMatch) {
        return res.status(403).json({ success: false, message: 'Access denied. Order belongs to another shop/town.' });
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
