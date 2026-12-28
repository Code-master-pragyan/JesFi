/**
 * ==============================================================================
 * JesFi Version 2.0 — Google Routes & Delivery Pricing Service
 * ==============================================================================
 * Official Delivery Fee Policy:
 *   deliveryFee = oneWayRoadDistanceInKm * ₹ratePerKm (default ₹8/km)
 *
 * Uses Google Routes API (Compute Routes Essentials) with 24h grid cache,
 * 15m pricing route cache, in-flight request coalescing, and automatic
 * Haversine fallback.
 * ==============================================================================
 */

const { isValidCoordinate } = require('../utils/geo');
const AppConfig = require('../models/AppConfig');
const {
  getRoadDistanceAndDuration,
  getGoogleTrackingRoute
} = require('./googleRoutesService');

// Default Official Delivery Pricing Policy Rate: ₹8 per kilometer (overridable via AppConfig)
const DEFAULT_DELIVERY_RATE_PER_KM = 10;
const DELIVERY_RATE_PER_KM = DEFAULT_DELIVERY_RATE_PER_KM;
const DELIVERY_RATE_CONFIG_KEY = 'delivery_rate_per_km';
const CATEGORY_FIXED_DELIVERY_KEY = 'category_fixed_delivery_fees';
const RATE_CACHE_TTL_MS = 30 * 1000;
const MAX_FIXED_DELIVERY_FEE = 1000;

const DELIVERY_CATEGORIES = Object.freeze([
  'Food',
  'Grocery',
  'Vegetables',
  'Fish And Meat',
  'Fruits',
  'Pharmacy',
  'Beauty & Fashion',
  'Electronics',
  'Furniture',
  'Gift & Cake',
  'Others'
]);

let cachedRatePerKm = null;
let cachedRateFetchedAt = 0;
let inFlightRatePromise = null;

let cachedCategoryFees = null;
let cachedCategoryFeesFetchedAt = 0;
let inFlightCategoryFeesPromise = null;

function buildDefaultCategoryFixedFees() {
  const out = {};
  for (const cat of DELIVERY_CATEGORIES) {
    out[cat] = { enabled: false, fixedFee: 0 };
  }
  return out;
}

function normalizeCategoryFixedFees(raw) {
  const base = buildDefaultCategoryFixedFees();
  if (!raw || typeof raw !== 'object') return base;
  for (const cat of DELIVERY_CATEGORIES) {
    const entry = raw[cat];
    if (entry && typeof entry === 'object') {
      const enabled = Boolean(entry.enabled);
      const parsedFee = Number(entry.fixedFee);
      const safeFee = Number.isFinite(parsedFee) && parsedFee >= 0 && parsedFee <= MAX_FIXED_DELIVERY_FEE
        ? Math.round(parsedFee * 100) / 100
        : 0;
      base[cat] = { enabled, fixedFee: safeFee };
    }
  }
  return base;
}

function clearDeliveryPricingCache() {
  cachedRatePerKm = null;
  cachedRateFetchedAt = 0;
  cachedCategoryFees = null;
  cachedCategoryFeesFetchedAt = 0;
}

/**
 * Retrieves the active delivery fee rate (₹/km) from AppConfig with a 30s
 * in-memory cache and in-flight coalescing for high-concurrency safety.
 */
async function getDeliveryRatePerKm() {
  const now = Date.now();
  if (cachedRatePerKm !== null && now - cachedRateFetchedAt < RATE_CACHE_TTL_MS) {
    return cachedRatePerKm;
  }

  if (inFlightRatePromise) {
    return inFlightRatePromise;
  }

  inFlightRatePromise = (async () => {
    try {
      const raw = await AppConfig.getSetting(DELIVERY_RATE_CONFIG_KEY, DEFAULT_DELIVERY_RATE_PER_KM);
      const parsed = Number(raw);
      const validRate =
        Number.isFinite(parsed) && parsed >= 0 && parsed <= MAX_FIXED_DELIVERY_FEE
          ? Math.round(parsed * 100) / 100
          : DEFAULT_DELIVERY_RATE_PER_KM;
      cachedRatePerKm = validRate;
      cachedRateFetchedAt = Date.now();
      return validRate;
    } catch (err) {
      console.warn('[DeliveryPricing] Failed to load rate from AppConfig, using fallback:', err.message);
      return cachedRatePerKm !== null ? cachedRatePerKm : DEFAULT_DELIVERY_RATE_PER_KM;
    }
  })();

  try {
    return await inFlightRatePromise;
  } finally {
    inFlightRatePromise = null;
  }
}

/**
 * Updates the platform-wide delivery fee rate (₹/km) in AppConfig and
 * refreshes the in-memory cache immediately.
 */
async function setDeliveryRatePerKm(ratePerKm, userId = null) {
  const parsed = Number(ratePerKm);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > MAX_FIXED_DELIVERY_FEE) {
    const err = new Error(`Default fixed delivery charge must be a valid number between ₹0 and ₹${MAX_FIXED_DELIVERY_FEE}.`);
    err.statusCode = 400;
    throw err;
  }

  const normalized = Math.round(parsed * 100) / 100;
  await AppConfig.setSetting(
    DELIVERY_RATE_CONFIG_KEY,
    normalized,
    userId,
    `Platform default fixed delivery charge (₹${normalized})`
  );
  cachedRatePerKm = normalized;
  cachedRateFetchedAt = Date.now();
  return normalized;
}

/**
 * Retrieves per-category fixed delivery fee overrides from AppConfig (30s cache + coalescing).
 */
async function getCategoryFixedDeliveryFees() {
  const now = Date.now();
  if (cachedCategoryFees !== null && now - cachedCategoryFeesFetchedAt < RATE_CACHE_TTL_MS) {
    return cachedCategoryFees;
  }
  if (inFlightCategoryFeesPromise) {
    return inFlightCategoryFeesPromise;
  }
  inFlightCategoryFeesPromise = (async () => {
    try {
      const raw = await AppConfig.getSetting(CATEGORY_FIXED_DELIVERY_KEY, {});
      const normalized = normalizeCategoryFixedFees(raw);
      cachedCategoryFees = normalized;
      cachedCategoryFeesFetchedAt = Date.now();
      return normalized;
    } catch (err) {
      console.warn('[DeliveryPricing] Failed to load category fixed fees, using defaults:', err.message);
      return cachedCategoryFees !== null ? cachedCategoryFees : buildDefaultCategoryFixedFees();
    }
  })();

  try {
    return await inFlightCategoryFeesPromise;
  } finally {
    inFlightCategoryFeesPromise = null;
  }
}

/**
 * Updates per-category fixed delivery fee overrides in AppConfig and refreshes cache immediately.
 */
async function setCategoryFixedDeliveryFees(feesInput, userId = null) {
  if (!feesInput || typeof feesInput !== 'object' || Array.isArray(feesInput)) {
    const err = new Error('Category fixed delivery fees must be an object keyed by category.');
    err.statusCode = 400;
    throw err;
  }

  const next = buildDefaultCategoryFixedFees();
  for (const cat of DELIVERY_CATEGORIES) {
    const entry = feesInput[cat];
    if (!entry || typeof entry !== 'object') continue;
    const enabled = Boolean(entry.enabled);
    const parsedFee = Number(entry.fixedFee ?? 0);
    if (!Number.isFinite(parsedFee) || parsedFee < 0 || parsedFee > MAX_FIXED_DELIVERY_FEE) {
      const err = new Error(`Fixed delivery fee for "${cat}" must be between ₹0 and ₹${MAX_FIXED_DELIVERY_FEE}.`);
      err.statusCode = 400;
      throw err;
    }
    next[cat] = {
      enabled,
      fixedFee: Math.round(parsedFee * 100) / 100
    };
  }

  await AppConfig.setSetting(
    CATEGORY_FIXED_DELIVERY_KEY,
    next,
    userId,
    'Per-category fixed delivery fee overrides (OFF/ON + fixed ₹ amount)'
  );
  cachedCategoryFees = next;
  cachedCategoryFeesFetchedAt = Date.now();
  return next;
}

// In-memory route distance cache (15-minute TTL to unify shop browsing, cart, and checkout distances)
const routeCache = new Map();
const inFlightRoutes = new Map();
const ROUTE_CACHE_TTL_MS = 15 * 60 * 1000;
const MAX_ROUTE_CACHE_ENTRIES = 2000;

function getRouteCacheKey(originCoords, destCoords) {
  return `${originCoords.lat.toFixed(3)},${originCoords.lng.toFixed(3)}->${destCoords.lat.toFixed(3)},${destCoords.lng.toFixed(3)}`;
}

/**
 * Normalizes coordinate input from GeoJSON Point or lat/lng object.
 */
function extractCoordinates(point) {
  if (!point) return null;

  // Handle GeoJSON [longitude, latitude]
  if (Array.isArray(point.coordinates) && point.coordinates.length >= 2) {
    const lng = Number(point.coordinates[0]);
    const lat = Number(point.coordinates[1]);
    if (isValidCoordinate(lat, lng) && !(lat === 0 && lng === 0)) {
      return { lat, lng };
    }
  }

  // Handle { lat, lng } or { latitude, longitude }
  const lat = Number(point.lat !== undefined ? point.lat : point.latitude);
  const lng = Number(point.lng !== undefined ? point.lng : point.longitude);
  if (isValidCoordinate(lat, lng) && !(lat === 0 && lng === 0)) {
    return { lat, lng };
  }

  return null;
}

/**
 * Calculates one-way road distance using Google Routes Essentials (with 24h grid cache
 * and automatic Haversine fallback).
 *
 * @param {Object} origin - Shop location
 * @param {Object} destination - Customer delivery location
 * @returns {Promise<Object>} Road distance, duration, and provider metadata
 */
async function getRoadDistanceKm(origin, destination) {
  const originCoords = extractCoordinates(origin);
  const destCoords = extractCoordinates(destination);

  if (!originCoords || !destCoords) {
    const err = new Error('Valid origin and destination coordinates are required for route distance calculation.');
    err.code = 'INVALID_COORDINATES';
    err.status = 400;
    throw err;
  }

  if (originCoords.lat === destCoords.lat && originCoords.lng === destCoords.lng) {
    return {
      distanceKm: 0.1,
      durationMinutes: 1,
      provider: 'google_routes_zero_distance',
      isConfigured: true,
      geometry: '',
      steps: []
    };
  }

  const cacheKey = getRouteCacheKey(originCoords, destCoords);
  const now = Date.now();
  if (routeCache.has(cacheKey)) {
    const cached = routeCache.get(cacheKey);
    if (now - cached.timestamp < ROUTE_CACHE_TTL_MS) {
      return cached.data;
    }
    routeCache.delete(cacheKey);
  }

  if (inFlightRoutes.has(cacheKey)) {
    return inFlightRoutes.get(cacheKey);
  }

  const routePromise = (async () => {
    const googleRes = await getRoadDistanceAndDuration(originCoords, destCoords);
    const result = {
      distanceKm: Math.max(0.1, googleRes.distanceKm),
      durationMinutes: googleRes.durationMinutes,
      provider: googleRes.source || 'google_routes',
      isConfigured: true,
      geometry: '',
      steps: []
    };

    if (routeCache.size >= MAX_ROUTE_CACHE_ENTRIES) {
      const firstKey = routeCache.keys().next().value;
      if (firstKey) routeCache.delete(firstKey);
    }
    routeCache.set(cacheKey, { data: result, timestamp: Date.now() });

    return result;
  })();

  inFlightRoutes.set(cacheKey, routePromise);
  try {
    return await routePromise;
  } finally {
    inFlightRoutes.delete(cacheKey);
  }
}

/**
 * Calculates authoritative delivery fee for an order.
 * Policy:
 *   - If `options.category` has its override enabled (ON):
 *       - For `'Others'` (Godown): uses fixed ₹ amount (`entry.fixedFee`)
 *       - For all other categories: calculates per-KM (`distanceKm * entry.fixedFee`)
 *   - Otherwise (OFF / default): uses the global Default Fixed Delivery Charge (`defaultFixedFee`).
 */
async function calculateDeliveryFee(origin, destination, options = {}) {
  const [route, defaultFixedFee, categoryFees] = await Promise.all([
    getRoadDistanceKm(origin, destination),
    getDeliveryRatePerKm(),
    getCategoryFixedDeliveryFees()
  ]);
  const distanceKm = route.distanceKm;

  const shopCategory = typeof options?.category === 'string' ? options.category.trim() : '';
  const overrideEntry = shopCategory && categoryFees[shopCategory] ? categoryFees[shopCategory] : null;
  const isOverrideEnabled = Boolean(overrideEntry && overrideEntry.enabled);

  let isFixedDeliveryFee = true;
  let effectiveRatePerKm = 0;
  let rawFee = Number(defaultFixedFee) || 0;
  let fixedFeeCategory = shopCategory || null;

  if (isOverrideEnabled) {
    const overrideValue = Number(overrideEntry.fixedFee) || 0;
    if (shopCategory === 'Others') {
      isFixedDeliveryFee = true;
      effectiveRatePerKm = 0;
      rawFee = overrideValue;
      fixedFeeCategory = 'Others';
    } else {
      isFixedDeliveryFee = false;
      effectiveRatePerKm = overrideValue;
      rawFee = distanceKm * overrideValue;
      fixedFeeCategory = null;
    }
  }

  const deliveryFee = Math.round(rawFee);

  return {
    distanceKm,
    durationMinutes: route.durationMinutes,
    ratePerKm: effectiveRatePerKm,
    defaultFixedFee: Math.round(Number(defaultFixedFee) || 0),
    deliveryFee,
    isFixedDeliveryFee,
    pricingMode: isFixedDeliveryFee ? 'fixed' : 'per_km',
    fixedFeeCategory,
    perKmCategory: !isFixedDeliveryFee ? shopCategory : null,
    provider: route.provider,
    isConfigured: true,
    geometry: route.geometry
  };
}

/**
 * Calculates the live road route (polyline + distance + duration) between rider and destination.
 * Falls back cleanly to distance-only Haversine/Essentials if polyline route fails.
 */
async function getShortestRoute(riderCoords, destinationCoords) {
  try {
    if (process.env.GOOGLE_ROUTES_API_KEY) {
      return await getGoogleTrackingRoute(riderCoords, destinationCoords);
    }
  } catch (err) {
    console.warn('[DeliveryPricing] Tracking polyline failed, falling back to distance estimate:', err.message);
  }
  return await getRoadDistanceKm(riderCoords, destinationCoords);
}

module.exports = {
  DELIVERY_RATE_PER_KM,
  DEFAULT_DELIVERY_RATE_PER_KM,
  DELIVERY_CATEGORIES,
  getDeliveryRatePerKm,
  setDeliveryRatePerKm,
  getCategoryFixedDeliveryFees,
  setCategoryFixedDeliveryFees,
  clearDeliveryPricingCache,
  extractCoordinates,
  getRoadDistanceKm,
  calculateDeliveryFee,
  getShortestRoute
};
