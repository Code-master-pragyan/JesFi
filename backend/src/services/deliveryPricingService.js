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
const DEFAULT_DELIVERY_RATE_PER_KM = 8;
const DELIVERY_RATE_PER_KM = DEFAULT_DELIVERY_RATE_PER_KM;
const DELIVERY_RATE_CONFIG_KEY = 'delivery_rate_per_km';
const RATE_CACHE_TTL_MS = 30 * 1000;

let cachedRatePerKm = null;
let cachedRateFetchedAt = 0;
let inFlightRatePromise = null;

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
        Number.isFinite(parsed) && parsed >= 0 && parsed <= 100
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
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
    const err = new Error('Delivery rate per km must be a valid number between ₹0 and ₹100.');
    err.statusCode = 400;
    throw err;
  }

  const normalized = Math.round(parsed * 100) / 100;
  await AppConfig.setSetting(
    DELIVERY_RATE_CONFIG_KEY,
    normalized,
    userId,
    `Platform delivery fee per km (₹${normalized}/km)`
  );
  cachedRatePerKm = normalized;
  cachedRateFetchedAt = Date.now();
  return normalized;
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
 *   deliveryFee = oneWayRoadDistanceInKm * ₹ratePerKm
 */
async function calculateDeliveryFee(origin, destination) {
  const [route, ratePerKm] = await Promise.all([
    getRoadDistanceKm(origin, destination),
    getDeliveryRatePerKm()
  ]);
  const distanceKm = route.distanceKm;

  const rawFee = distanceKm * ratePerKm;
  const deliveryFee = Math.round(rawFee);

  return {
    distanceKm,
    durationMinutes: route.durationMinutes,
    ratePerKm,
    deliveryFee,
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
  getDeliveryRatePerKm,
  setDeliveryRatePerKm,
  extractCoordinates,
  getRoadDistanceKm,
  calculateDeliveryFee,
  getShortestRoute
};
