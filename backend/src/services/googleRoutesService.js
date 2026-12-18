/**
 * Google Routes API Service (Compute Routes Essentials)
 *
 * Used for:
 *  1. Road distance & duration (getRoadDistanceAndDuration) — 24h grid-cached
 *  2. Live order tracking polylines (getGoogleTrackingRoute) — 10m cached
 */

const { isValidCoordinate, calculateDistanceKm } = require('../utils/geo');

const GOOGLE_ROUTES_ENDPOINT = 'https://routes.googleapis.com/directions/v2:computeRoutes';
const ROUTE_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes (tracking polylines)
const DISTANCE_CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours (distance & ETA grid cache)
const MAX_ROUTE_CACHE_ENTRIES = 2000;
const REQUEST_TIMEOUT_MS = 8000;
const DEFAULT_DAILY_CAP = 2000;

const routeCache = new Map();
const inFlightRoutes = new Map();
const distanceCache = new Map();
const inFlightDistance = new Map();
let dailyQuotaState = {
  date: new Date().toISOString().slice(0, 10),
  count: 0,
};

function getDailyCap() {
  const parsed = parseInt(process.env.GOOGLE_ROUTES_DAILY_CAP, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_DAILY_CAP;
}

function checkAndIncrementDailyQuota() {
  const today = new Date().toISOString().slice(0, 10);
  if (dailyQuotaState.date !== today) {
    dailyQuotaState = { date: today, count: 0 };
  }
  const cap = getDailyCap();
  if (dailyQuotaState.count >= cap) {
    throw new Error(`Google Routes API daily cap (${cap}) reached`);
  }
  dailyQuotaState.count += 1;
}

function normalizeCoords(point) {
  if (!point) return null;
  if (Array.isArray(point.coordinates) && point.coordinates.length >= 2) {
    const lng = Number(point.coordinates[0]);
    const lat = Number(point.coordinates[1]);
    if (isValidCoordinate(lat, lng) && !(lat === 0 && lng === 0)) {
      return { lat, lng };
    }
  }
  const lat = Number(point.lat !== undefined ? point.lat : point.latitude);
  const lng = Number(point.lng !== undefined ? point.lng : point.longitude);
  if (isValidCoordinate(lat, lng) && !(lat === 0 && lng === 0)) {
    return { lat, lng };
  }
  return null;
}

function getCacheKey(originCoords, destCoords) {
  return `${originCoords.lat.toFixed(3)},${originCoords.lng.toFixed(3)}->${destCoords.lat.toFixed(3)},${destCoords.lng.toFixed(3)}`;
}

function parseDurationSeconds(durationStr) {
  if (typeof durationStr === 'number' && Number.isFinite(durationStr)) {
    return durationStr;
  }
  if (typeof durationStr === 'string') {
    const parsed = parseFloat(durationStr.replace(/s$/i, ''));
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

/**
 * Fetches a driving route polyline, distance, and duration from Google Routes API v2
 * using TRAFFIC_UNAWARE routing (Essentials SKU).
 *
 * @param {{ lat: number, lng: number }} origin
 * @param {{ lat: number, lng: number }} destination
 */
async function getGoogleTrackingRoute(origin, destination) {
  const apiKey = process.env.GOOGLE_ROUTES_API_KEY;
  if (!apiKey) {
    throw new Error('GOOGLE_ROUTES_API_KEY is not configured');
  }

  const originCoords = normalizeCoords(origin);
  const destCoords = normalizeCoords(destination);
  if (!originCoords || !destCoords) {
    throw new Error('Invalid origin or destination coordinates');
  }

  const cacheKey = getCacheKey(originCoords, destCoords);
  const cached = routeCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  const existingPromise = inFlightRoutes.get(cacheKey);
  if (existingPromise) {
    return existingPromise;
  }

  checkAndIncrementDailyQuota();

  const requestPromise = (async () => {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const response = await fetch(GOOGLE_ROUTES_ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': apiKey,
          'X-Goog-FieldMask': 'routes.polyline.encodedPolyline,routes.distanceMeters,routes.duration',
        },
        body: JSON.stringify({
          origin: {
            location: {
              latLng: {
                latitude: originCoords.lat,
                longitude: originCoords.lng,
              },
            },
          },
          destination: {
            location: {
              latLng: {
                latitude: destCoords.lat,
                longitude: destCoords.lng,
              },
            },
          },
          travelMode: 'DRIVE',
          routingPreference: 'TRAFFIC_UNAWARE',
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        const errorText = await response.text().catch(() => '');
        throw new Error(`Google Routes API HTTP ${response.status}: ${errorText || response.statusText}`);
      }

      const payload = await response.json();
      const route = Array.isArray(payload?.routes) ? payload.routes[0] : null;
      const encodedPolyline = route?.polyline?.encodedPolyline || '';
      const distanceMeters = Number(route?.distanceMeters || 0);

      if (!route || (!encodedPolyline && distanceMeters > 50)) {
        throw new Error('Google Routes API returned no route polyline');
      }

      const durationSeconds = parseDurationSeconds(route.duration);
      const distanceKm = Math.max(0.1, Math.round((distanceMeters / 1000) * 100) / 100);
      const durationMinutes = durationSeconds > 0 ? Math.max(1, Math.round(durationSeconds / 60)) : 1;

      const result = {
        encodedPolyline,
        geometry: encodedPolyline,
        distanceMeters,
        durationSeconds,
        distanceKm,
        durationMinutes,
        steps: [],
        provider: 'google_routes',
      };

      if (routeCache.size >= MAX_ROUTE_CACHE_ENTRIES) {
        const oldestKey = routeCache.keys().next().value;
        if (oldestKey !== undefined) {
          routeCache.delete(oldestKey);
        }
      }
      routeCache.set(cacheKey, {
        value: result,
        expiresAt: Date.now() + ROUTE_CACHE_TTL_MS,
      });

      return result;
    } finally {
      clearTimeout(timeoutId);
      inFlightRoutes.delete(cacheKey);
    }
  })();

  inFlightRoutes.set(cacheKey, requestPromise);
  return requestPromise;
}

function buildHaversineFallback(originCoords, destCoords) {
  const rawKm = calculateDistanceKm(originCoords.lat, originCoords.lng, destCoords.lat, destCoords.lng);
  const distanceKm = Math.max(0.1, Math.round(rawKm * 10) / 10);
  const durationMinutes = Math.max(10, Math.round(distanceKm * 3.0));
  return {
    distanceKm,
    durationMinutes,
    source: 'haversine_fallback',
  };
}

/**
 * Fetches road distance (km, rounded to 1 decimal) and duration (minutes)
 * using Google Routes API v2 Compute Routes Essentials SKU (no traffic-aware fields).
 * Uses a 24-hour 3-decimal grid cache (~110m), in-flight coalescing, configurable daily cap,
 * and automatic Haversine fallback so callers never receive 500 errors.
 *
 * @param {{ lat: number, lng: number } | { coordinates: [number, number] }} origin
 * @param {{ lat: number, lng: number } | { coordinates: [number, number] }} destination
 * @returns {Promise<{ distanceKm: number, durationMinutes: number, source: string }>}
 */
async function getRoadDistanceAndDuration(origin, destination) {
  const originCoords = normalizeCoords(origin);
  const destCoords = normalizeCoords(destination);
  if (!originCoords || !destCoords) {
    const err = new Error('Invalid origin or destination coordinates');
    err.status = 400;
    err.code = 'INVALID_COORDINATES';
    throw err;
  }

  if (originCoords.lat === destCoords.lat && originCoords.lng === destCoords.lng) {
    return {
      distanceKm: 0.1,
      durationMinutes: 1,
      source: 'google_routes_zero_distance',
    };
  }

  const cacheKey = getCacheKey(originCoords, destCoords);
  const cached = distanceCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  const existingPromise = inFlightDistance.get(cacheKey);
  if (existingPromise) {
    return existingPromise;
  }

  const apiKey = (process.env.GOOGLE_ROUTES_API_KEY || '').trim();
  if (!apiKey) {
    return buildHaversineFallback(originCoords, destCoords);
  }

  const requestPromise = (async () => {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      checkAndIncrementDailyQuota();

      const response = await fetch(GOOGLE_ROUTES_ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': apiKey,
          'X-Goog-FieldMask': 'routes.distanceMeters,routes.duration',
        },
        body: JSON.stringify({
          origin: {
            location: {
              latLng: {
                latitude: originCoords.lat,
                longitude: originCoords.lng,
              },
            },
          },
          destination: {
            location: {
              latLng: {
                latitude: destCoords.lat,
                longitude: destCoords.lng,
              },
            },
          },
          travelMode: 'DRIVE',
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        const errorText = await response.text().catch(() => '');
        throw new Error(`Google Routes API HTTP ${response.status}: ${errorText || response.statusText}`);
      }

      const payload = await response.json();
      const route = Array.isArray(payload?.routes) ? payload.routes[0] : null;
      if (!route || route.distanceMeters === undefined) {
        throw new Error('Google Routes API returned no route distance');
      }

      const distanceMeters = Number(route.distanceMeters || 0);
      const durationSeconds = parseDurationSeconds(route.duration);
      const distanceKm = Math.max(0.1, Math.round((distanceMeters / 1000) * 10) / 10);
      const durationMinutes = durationSeconds > 0
        ? Math.max(1, Math.round(durationSeconds / 60))
        : Math.max(10, Math.round(distanceKm * 3.0));

      const result = {
        distanceKm,
        durationMinutes,
        source: 'google_routes',
      };

      if (distanceCache.size >= MAX_ROUTE_CACHE_ENTRIES) {
        const oldestKey = distanceCache.keys().next().value;
        if (oldestKey !== undefined) {
          distanceCache.delete(oldestKey);
        }
      }
      distanceCache.set(cacheKey, {
        value: result,
        expiresAt: Date.now() + DISTANCE_CACHE_TTL_MS,
      });

      return result;
    } catch (err) {
      console.warn('[GoogleRoutes] Falling back to Haversine distance:', err.message);
      return buildHaversineFallback(originCoords, destCoords);
    } finally {
      clearTimeout(timeoutId);
      inFlightDistance.delete(cacheKey);
    }
  })();

  inFlightDistance.set(cacheKey, requestPromise);
  return requestPromise;
}

module.exports = {
  getGoogleTrackingRoute,
  getRoadDistanceAndDuration,
};
