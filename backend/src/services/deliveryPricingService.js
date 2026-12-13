/**
 * ==============================================================================
 * JesFi Version 2.0 — Stage 6.2.7A: Mappls Routing & Delivery Pricing Service
 * ==============================================================================
 * Official Delivery Fee Policy:
 *   deliveryFee = oneWayRoadDistanceInKm * ₹8
 *
 * Requirements:
 *   - Use Mappls (MapmyIndia) road-routing API for authoritative route distance.
 *   - Request shortest road route (rtype=1).
 *   - Strictly NO Haversine or straight-line distance fallback.
 *   - Strictly NO 1.25 road-tortuosity multiplier.
 *   - Strictly NO fixed ₹35 fee.
 *   - Strictly NO free-delivery threshold.
 *   - If Mappls routing is unavailable, reject calculation with HTTP 503 service error.
 *   - Do NOT create orders or accept quotations with fabricated delivery fees.
 *   - Client submissions are NEVER trusted.
 * ==============================================================================
 */

const { isValidCoordinate } = require('../utils/geo');
const AppConfig = require('../models/AppConfig');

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

// In-memory token cache for Mappls OAuth2 if client credentials are used
let cachedOAuthToken = null;
let tokenExpiresAt = 0;

// In-memory route distance cache (15-minute TTL to unify shop browsing, cart, and checkout distances)
const routeCache = new Map();
const inFlightRoutes = new Map();
const ROUTE_CACHE_TTL_MS = 15 * 60 * 1000;
const MAX_ROUTE_CACHE_ENTRIES = 2000;

function getRouteCacheKey(originCoords, destCoords) {
  return `${originCoords.lat.toFixed(4)},${originCoords.lng.toFixed(4)}->${destCoords.lat.toFixed(4)},${destCoords.lng.toFixed(4)}`;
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
 * Validates whether Mappls routing provider credentials are configured.
 */
function isMapplsConfigured() {
  return Boolean(
    process.env.MAPPLS_REST_API_KEY ||
    (process.env.MAPPLS_CLIENT_ID && process.env.MAPPLS_CLIENT_SECRET) ||
    process.env.MAPPLS_ROUTING_SERVICE_URL
  );
}

/**
 * Obtains an OAuth2 Bearer token from Mappls Outpost if Client ID/Secret are used.
 */
async function getMapplsOAuthToken() {
  const clientId = process.env.MAPPLS_CLIENT_ID;
  const clientSecret = process.env.MAPPLS_CLIENT_SECRET;

  if (!clientId || !clientSecret) return null;

  const now = Date.now();
  if (cachedOAuthToken && tokenExpiresAt > now + 60000) {
    return cachedOAuthToken;
  }

  const tokenUrl = 'https://outpost.mappls.com/api/security/oauth/token';
  const params = new URLSearchParams();
  params.append('grant_type', 'client_credentials');
  params.append('client_id', clientId);
  params.append('client_secret', clientSecret);

  const res = await fetch(tokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params.toString()
  });

  if (!res.ok) {
    throw new Error(`Failed to obtain Mappls OAuth token: HTTP ${res.status}`);
  }

  const data = await res.json();
  if (!data.access_token) {
    throw new Error('Mappls OAuth response missing access_token.');
  }

  cachedOAuthToken = data.access_token;
  tokenExpiresAt = now + (Number(data.expires_in) || 3600) * 1000;
  return cachedOAuthToken;
}

/**
 * Formats a concise human-readable turn-by-turn navigation instruction from a Mappls step.
 */
function formatStepInstruction(maneuver = {}, streetName = '') {
  if (maneuver.instruction && typeof maneuver.instruction === 'string' && maneuver.instruction.trim()) {
    return maneuver.instruction.trim();
  }

  const type = String(maneuver.type || 'continue').toLowerCase();
  const modifier = String(maneuver.modifier || '').toLowerCase();
  const road = streetName && streetName.trim() ? ` onto ${streetName.trim()}` : '';

  if (type === 'depart') {
    return streetName && streetName.trim() ? `Head along ${streetName.trim()}` : 'Start on route';
  }
  if (type === 'arrive') {
    return 'Arrive at customer destination';
  }
  if (type === 'roundabout' || type === 'rotary') {
    const exit = maneuver.exit ? ` (take exit ${maneuver.exit})` : '';
    return `Enter roundabout${exit}${road}`;
  }
  if (type === 'uturn' || modifier === 'uturn') {
    return `Make a U-turn${road}`;
  }
  if (modifier.includes('sharp right')) return `Turn sharp right${road}`;
  if (modifier.includes('slight right')) return `Bear slight right${road}`;
  if (modifier.includes('right')) return `Turn right${road}`;
  if (modifier.includes('sharp left')) return `Turn sharp left${road}`;
  if (modifier.includes('slight left')) return `Bear slight left${road}`;
  if (modifier.includes('left')) return `Turn left${road}`;

  return streetName && streetName.trim() ? `Continue onto ${streetName.trim()}` : 'Continue straight';
}

/**
 * Normalizes raw Mappls/OSRM steps into lightweight turn-by-turn route instructions.
 */
function normalizeRouteSteps(rawSteps = []) {
  if (!Array.isArray(rawSteps)) return [];

  return rawSteps.map((step) => {
    const maneuver = step?.maneuver || {};
    const streetName = typeof step?.name === 'string' ? step.name.trim() : '';
    const loc = Array.isArray(maneuver.location) && maneuver.location.length >= 2
      ? { lat: Number(maneuver.location[1]), lng: Number(maneuver.location[0]) }
      : null;

    return {
      instruction: formatStepInstruction(maneuver, streetName),
      streetName,
      maneuverType: maneuver.type || 'continue',
      maneuverModifier: maneuver.modifier || '',
      distanceMeters: Math.round(Number(step?.distance) || 0),
      durationSeconds: Math.round(Number(step?.duration) || 0),
      location: loc && isValidCoordinate(loc.lat, loc.lng) ? loc : null
    };
  });
}

/**
 * Queries Mappls Routing API with rtype=1 (Shortest Road Route).
 *
 * @param {Object} originCoords - { lat, lng }
 * @param {Object} destCoords - { lat, lng }
 * @returns {Promise<Object>} Route information { distanceMeters, durationSeconds, geometry }
 */
async function queryMapplsRoute(originCoords, destCoords) {
  // Allow test mock injection in test environments
  if (process.env.NODE_ENV === 'test' && global.__MAPPLS_ROUTE_MOCK__) {
    return global.__MAPPLS_ROUTE_MOCK__(originCoords, destCoords);
  }

  if (!isMapplsConfigured()) {
    const err = new Error('Mappls road-routing service is not configured (missing MAPPLS_REST_API_KEY or MAPPLS_CLIENT_ID). Delivery route cannot be verified.');
    err.code = 'ROUTING_SERVICE_UNCONFIGURED';
    err.status = 503;
    throw err;
  }

  const restKey = process.env.MAPPLS_REST_API_KEY;
  const customServiceUrl = process.env.MAPPLS_ROUTING_SERVICE_URL;

  let requestUrl = '';
  const headers = {};
  let authMethod = '';

  if (customServiceUrl) {
    // Custom proxy or mock service
    requestUrl = `${customServiceUrl.replace(/\/$/, '')}/route_adv/driving/${originCoords.lng},${originCoords.lat};${destCoords.lng},${destCoords.lat}?geometries=polyline&overview=full&rtype=1&steps=true`;
    authMethod = 'CUSTOM_SERVICE_URL';
  } else if (restKey) {
    // Mappls Cloud App REST API Key passed as access_token query parameter
    requestUrl = `https://route.mappls.com/route/direction/route_adv/driving/${originCoords.lng},${originCoords.lat};${destCoords.lng},${destCoords.lat}?access_token=${encodeURIComponent(restKey)}&geometries=polyline&overview=full&rtype=1&steps=true`;
    authMethod = 'STATIC_KEY_QUERY_PARAM';
  } else {
    // OAuth2 Bearer token request
    const token = await getMapplsOAuthToken();
    requestUrl = `https://apis.mappls.com/advancedmaps/v1/route_adv/driving/${originCoords.lng},${originCoords.lat};${destCoords.lng},${destCoords.lat}?geometries=polyline&overview=full&rtype=1&steps=true`;
    headers['Authorization'] = `Bearer ${token}`;
    authMethod = 'OAUTH2_BEARER';
  }

  // Temporary development-only diagnostic logging (Task 7)
  // NEVER logs the secret key or full credential-bearing URL
  if (process.env.NODE_ENV !== 'production') {
    try {
      const parsedUrl = new URL(requestUrl);
      const sanitizedParams = new URLSearchParams(parsedUrl.search);
      if (sanitizedParams.has('access_token')) {
        const tokenLen = sanitizedParams.get('access_token')?.length || 0;
        sanitizedParams.set('access_token', `<REDACTED_LEN_${tokenLen}>`);
      }
      console.log('[Mappls-Diagnostic] Request:', {
        keyExists: Boolean(restKey),
        keyLength: restKey ? restKey.length : 0,
        authMethod,
        hostname: parsedUrl.hostname,
        endpoint: `${parsedUrl.pathname}?${sanitizedParams.toString()}`
      });
    } catch (_) {}
  }

  let response;
  for (let attempt = 1; attempt <= 2; attempt++) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeout = setTimeout(() => controller?.abort(), 8000);
    try {
      response = await fetch(requestUrl, {
        method: 'GET',
        headers,
        signal: controller?.signal
      });
      clearTimeout(timeout);
      if (response.ok || (response.status < 500 && response.status !== 429) || attempt === 2) {
        break;
      }
    } catch (netErr) {
      clearTimeout(timeout);
      if (attempt === 2) {
        const err = new Error(`Mappls road-routing network request failed: ${netErr.message}`);
        err.code = 'ROUTING_SERVICE_UNAVAILABLE';
        err.status = 503;
        throw err;
      }
    }
    await new Promise((r) => setTimeout(r, 250));
  }

  if (!response.ok) {
    let sanitizedErrorBody = '';
    try {
      const rawBody = await response.text();
      sanitizedErrorBody = rawBody.slice(0, 300);
    } catch (_) {}

    if (process.env.NODE_ENV !== 'production') {
      console.warn('[Mappls-Diagnostic] Error Response:', {
        httpStatus: response.status,
        statusText: response.statusText,
        errorBody: sanitizedErrorBody
      });
    }

    const err = new Error(`Mappls routing API returned HTTP ${response.status}: ${response.statusText}${sanitizedErrorBody ? ` - ${sanitizedErrorBody}` : ''}`);
    err.code = 'ROUTING_SERVICE_ERROR';
    err.status = 503;
    err.mapplsStatus = response.status;
    throw err;
  }

  const data = await response.json();

  if (process.env.NODE_ENV !== 'production') {
    console.log('[Mappls-Diagnostic] Response Success:', {
      httpStatus: response.status,
      statusText: response.statusText,
      distanceMeters: data?.routes?.[0]?.distance,
      durationSeconds: data?.routes?.[0]?.duration
    });
  }

  // Validate Mappls response structure
  const route = data?.routes?.[0];
  if (!route || typeof route.distance !== 'number') {
    const err = new Error('Mappls routing API response did not contain a valid road route.');
    err.code = 'ROUTING_NO_ROUTE';
    err.status = 422;
    throw err;
  }

  return {
    distanceMeters: route.distance,
    durationSeconds: route.duration || 0,
    geometry: route.geometry || '',
    steps: normalizeRouteSteps(route.legs?.[0]?.steps || [])
  };
}

/**
 * Calculates authoritative one-way road distance using Mappls shortest route.
 * Rejects with service error if Mappls is unavailable (strictly NO Haversine fallback).
 *
 * @param {Object} origin - Shop location
 * @param {Object} destination - Customer delivery location
 * @returns {Promise<Object>} Authoritative road distance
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

  // Identical coordinates edge case
  if (originCoords.lat === destCoords.lat && originCoords.lng === destCoords.lng) {
    return {
      distanceKm: 0.1,
      durationMinutes: 1,
      provider: 'mappls_zero_distance',
      isConfigured: true,
      geometry: '',
      steps: []
    };
  }

  // Check in-memory route cache for universal distance consistency
  const cacheKey = getRouteCacheKey(originCoords, destCoords);
  const now = Date.now();
  if (routeCache.has(cacheKey)) {
    const cached = routeCache.get(cacheKey);
    if (now - cached.timestamp < ROUTE_CACHE_TTL_MS) {
      return cached.data;
    }
    routeCache.delete(cacheKey);
  }

  // Coalesce concurrent in-flight requests for the same uncached route key
  if (inFlightRoutes.has(cacheKey)) {
    return inFlightRoutes.get(cacheKey);
  }

  const routePromise = (async () => {
    // Query Mappls for the shortest road route
    const mapplsResult = await queryMapplsRoute(originCoords, destCoords);
    const distanceKm = Math.round((mapplsResult.distanceMeters / 1000) * 100) / 100;
    const durationMinutes = Math.max(1, Math.round(mapplsResult.durationSeconds / 60));

    const result = {
      distanceKm: Math.max(0.1, distanceKm),
      durationMinutes,
      provider: 'mappls_shortest_route',
      isConfigured: true,
      geometry: mapplsResult.geometry,
      steps: mapplsResult.steps
    };

    // Manage cache capacity & store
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
 *   deliveryFee = oneWayRoadDistanceInKm * ₹8
 *
 * Requirements:
 *   - Strictly Mappls road route distance.
 *   - No free delivery threshold.
 *   - No fixed ₹35 fee.
 *   - Rejects if Mappls routing fails.
 *
 * @param {Object} origin - Shop location
 * @param {Object} destination - Customer delivery location
 * @returns {Promise<Object>} Authoritative delivery fee calculation
 */
async function calculateDeliveryFee(origin, destination) {
  const [route, ratePerKm] = await Promise.all([
    getRoadDistanceKm(origin, destination),
    getDeliveryRatePerKm()
  ]);
  const distanceKm = route.distanceKm;

  // Exact rate multiplication: distanceInKm * active ratePerKm, rounded to clean integer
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
 * Calculates the live road route between rider location and delivery destination.
 * Used for in-app navigation and live tracking polylines.
 *
 * @param {Object} riderCoords - Current rider location { lat, lng }
 * @param {Object} destinationCoords - Customer delivery location { lat, lng }
 * @returns {Promise<Object>} Route geometry, distance, and duration
 */
async function getShortestRoute(riderCoords, destinationCoords) {
  return await getRoadDistanceKm(riderCoords, destinationCoords);
}

module.exports = {
  DELIVERY_RATE_PER_KM,
  DEFAULT_DELIVERY_RATE_PER_KM,
  getDeliveryRatePerKm,
  setDeliveryRatePerKm,
  extractCoordinates,
  isMapplsConfigured,
  getMapplsOAuthToken,
  formatStepInstruction,
  normalizeRouteSteps,
  queryMapplsRoute,
  getRoadDistanceKm,
  calculateDeliveryFee,
  getShortestRoute
};
