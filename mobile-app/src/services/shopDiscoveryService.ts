import { request } from './api';

export interface ShopOperatingHours {
  opensAt: string;
  closesAt: string;
}

export interface ShopTownInfo {
  id: string;
  name?: string;
  district?: string;
}

export interface ShopItemData {
  id: string;
  _id?: string;
  name: string;
  category: string;
  address: string;
  phone?: string;
  operatingHours?: ShopOperatingHours;
  location?: {
    type: string;
    coordinates: [number, number]; // [lng, lat]
  };
  town?: ShopTownInfo;
  distanceKm?: number | null;
  isActive?: boolean;
  isAcceptingOrders?: boolean;
  image?: string;
  imageUrl?: string;
}

export interface ShopStatusUpdatePayload {
  shopId: string;
  townId?: string;
  isAcceptingOrders?: boolean;
  isActive?: boolean;
}

export interface TownItemData {
  id: string;
  _id?: string;
  name: string;
  district: string;
  serviceRadiusKm: number;
  location?: {
    type: string;
    coordinates: [number, number]; // [lng, lat]
  };
}

export interface NearestTownResult {
  town: TownItemData;
  distanceKm: number;
  deliveryTimeEstimate: string;
  deliveryDistanceLabel: string;
  isWithinServiceRadius: boolean;
}

export interface FetchShopsParams {
  townId: string;
  lat?: number | null;
  lng?: number | null;
  category?: string;
  search?: string;
}

// In-memory request deduplication and short-lived cache (30s TTL)
interface CacheEntry<T> {
  data: T;
  timestamp: number;
}
const cache = new Map<string, CacheEntry<any>>();
const CACHE_TTL_MS = 30000;

/**
 * Validates geographic coordinates.
 */
export function isValidCoordinate(lat?: number | null, lng?: number | null): boolean {
  if (lat === undefined || lat === null || lng === undefined || lng === null) return false;
  return Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

/**
 * Calculates great-circle distance between two coordinate pairs in kilometers.
 */
export function calculateHaversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371; // Earth's radius in km
  const dLat = (lat2 - lat1) * (Math.PI / 180);
  const dLon = (lon2 - lon1) * (Math.PI / 180);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * (Math.PI / 180)) * Math.cos(lat2 * (Math.PI / 180)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 100) / 100;
}

export const calculateHaversineDistanceKm = calculateHaversineKm;

/**
 * Determines whether a shop is currently open based on operating hours.
 * Supports backend { opensAt, closesAt }, daily schedules, and explicit isOpen/isClosed flags.
 */
export function isShopOpenNow(hours?: any): boolean {
  if (!hours) return true;
  if (hours.isClosed === true || hours.isOpen === false) return false;

  try {
    // If hours is day-keyed (e.g. { monday: ..., tuesday: ... })
    const days = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
    const now = new Date();
    const dayName = days[now.getDay()];
    const todayHours = hours[dayName];
    if (todayHours) {
      if (todayHours.isClosed === true || todayHours.isOpen === false) return false;
      const openTime = todayHours.opensAt || todayHours.open;
      const closeTime = todayHours.closesAt || todayHours.close;
      if (openTime && closeTime) {
        const currentMins = now.getHours() * 60 + now.getMinutes();
        const [oH, oM] = openTime.split(':').map(Number);
        const [cH, cM] = closeTime.split(':').map(Number);
        return currentMins >= (oH * 60 + (oM || 0)) && currentMins < (cH * 60 + (cM || 0));
      }
    }

    // Direct { opensAt, closesAt } or { open, close } format
    const openTime = hours.opensAt || hours.open;
    const closeTime = hours.closesAt || hours.close;
    if (openTime && closeTime) {
      const currentMins = now.getHours() * 60 + now.getMinutes();
      const [openH, openM] = openTime.split(':').map(Number);
      const [closeH, closeM] = closeTime.split(':').map(Number);
      const openMins = openH * 60 + (openM || 0);
      const closeMins = closeH * 60 + (closeM || 0);
      return currentMins >= openMins && currentMins < closeMins;
    }

    return true;
  } catch {
    return true;
  }
}

/**
 * Resolves the active town covering the customer's coordinates.
 */
export function resolveTownForCoordinates(lat: number, lng: number, towns: TownItemData[]): TownItemData | null {
  if (!towns || towns.length === 0) return null;

  let matchedTown: TownItemData | null = null;
  let minDistance = Infinity;

  for (const town of towns) {
    const tLng = town.location?.coordinates?.[0];
    const tLat = town.location?.coordinates?.[1];

    if (isValidCoordinate(tLat, tLng)) {
      const dist = calculateHaversineKm(lat, lng, tLat!, tLng!);
      const radius = town.serviceRadiusKm || 10;
      if (dist <= radius && dist < minDistance) {
        minDistance = dist;
        matchedTown = town;
      }
    }
  }

  return matchedTown;
}

/**
 * Calculates delivery distance and realistic time from the nearest active town pin.
 * Town pins are configured by Super Admin in the backend.
 */
export function calculateNearestTownLocation(
  lat: number,
  lng: number,
  towns: TownItemData[]
): NearestTownResult | null {
  if (!isValidCoordinate(lat, lng) || !towns || towns.length === 0) return null;

  let nearestTown: TownItemData | null = null;
  let minDistance = Infinity;

  for (const town of towns) {
    const tLng = town.location?.coordinates?.[0];
    const tLat = town.location?.coordinates?.[1];

    if (isValidCoordinate(tLat, tLng)) {
      const dist = calculateHaversineKm(lat, lng, tLat!, tLng!);
      if (dist < minDistance) {
        minDistance = dist;
        nearestTown = town;
      }
    }
  }

  if (!nearestTown) return null;

  const distanceKm = Math.round(minDistance * 10) / 10;
  const maxRadius = nearestTown.serviceRadiusKm || 20;
  const isWithinServiceRadius = distanceKm <= maxRadius;

  let deliveryTimeEstimate = '';
  if (!isWithinServiceRadius) {
    deliveryTimeEstimate = 'Out of Zone';
  } else {
    // Hyperlocal two-wheeler / bike delivery model for Darrang District:
    // 1. Order packing & merchant prep: 10 mins
    // 2. Bike transit speed: ~25 km/h avg on district/town roads with 1.25x road tortuosity factor (~3.0 mins/km)
    // 3. Minimum delivery window: 10 mins
    const transitMinutes = Math.round(distanceKm * 3.0);
    const totalMinutes = Math.max(10, 10 + transitMinutes);
    deliveryTimeEstimate = `${totalMinutes} mins`;
  }

  return {
    town: nearestTown,
    distanceKm,
    deliveryTimeEstimate,
    deliveryDistanceLabel: `${nearestTown.name} · ${distanceKm} km`,
    isWithinServiceRadius
  };
}

/**
 * Curated offline fallback shops for Dharamjaigarh launch hub
 * Used only when the local development backend server is unreachable.
 */
export const JESFI_FALLBACK_SHOPS: ShopItemData[] = [
  {
    id: 'shop-central-kirana',
    name: 'Mangaldai Supermarket & Kirana',
    category: 'Grocery',
    address: 'Near Old Bus Stand, Mangaldai, Darrang',
    phone: '+919876540001',
    operatingHours: { opensAt: '07:30', closesAt: '21:30' },
    location: { type: 'Point', coordinates: [92.0360, 26.4390] },
    town: { id: 'town-mangaldai', name: 'Mangaldai', district: 'Darrang' },
    distanceKm: null // Intentionally null: distances are only displayed when computed by real backend
  },
  {
    id: 'shop-fresh-farm',
    name: 'Kharupetia Fresh Sabzi & Fruits',
    category: 'Fruits & Vegetables',
    address: 'Main Market Yard, Kharupetia, Darrang',
    phone: '+919876540002',
    operatingHours: { opensAt: '07:00', closesAt: '21:00' },
    location: { type: 'Point', coordinates: [92.1390, 26.5190] },
    town: { id: 'town-kharupetia', name: 'Kharupetia', district: 'Darrang' },
    distanceKm: null
  },
  {
    id: 'shop-dairy-hub',
    name: 'Sipajhar Dairy & Sweets',
    category: 'Dairy',
    address: 'NH-15 Commercial Road, Sipajhar, Darrang',
    phone: '+919876540003',
    operatingHours: { opensAt: '06:30', closesAt: '22:00' },
    location: { type: 'Point', coordinates: [91.8910, 26.4350] },
    town: { id: 'town-sipajhar', name: 'Sipajhar', district: 'Darrang' },
    distanceKm: null
  },
  {
    id: 'shop-bakery-delight',
    name: 'Assam Royal Bakery & Confectionery',
    category: 'Bakery',
    address: 'Cinema Road, Mangaldai, Darrang',
    phone: '+919876540004',
    operatingHours: { opensAt: '08:30', closesAt: '21:30' },
    location: { type: 'Point', coordinates: [92.0345, 26.4380] },
    town: { id: 'town-mangaldai', name: 'Mangaldai', district: 'Darrang' },
    distanceKm: null
  },
  {
    id: 'shop-daily-mart',
    name: 'Dalgaon Daily Provisions',
    category: 'Daily Essentials',
    address: 'Main Bazaar Road, Dalgaon, Darrang',
    phone: '+919876540005',
    operatingHours: { opensAt: '08:00', closesAt: '22:00' },
    location: { type: 'Point', coordinates: [92.2160, 26.5370] },
    town: { id: 'town-dalgaon', name: 'Dalgaon', district: 'Darrang' },
    distanceKm: null
  }
];

const shopStatusListeners = new Set<(payload: ShopStatusUpdatePayload) => void>();

export const shopDiscoveryService = {
  /**
   * Fetches active towns from backend GET /api/towns.
   */
  async getActiveTowns(): Promise<TownItemData[]> {
    const cacheKey = 'active_towns';
    const cached = cache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
      return cached.data;
    }

    try {
      const res = await request('/towns');
      const items = Array.isArray(res) ? res : (Array.isArray(res?.data) ? res.data : []);
      cache.set(cacheKey, { data: items, timestamp: Date.now() });
      return items;
    } catch (err) {
      // Return single default launch town if backend offline
      return [
        {
          id: 'town-mangaldai',
          name: 'Mangaldai',
          district: 'Darrang',
          serviceRadiusKm: 15,
          location: { type: 'Point', coordinates: [92.0354, 26.4385] }
        }
      ];
    }
  },

  /**
   * Resolves the active town covering the customer's coordinates.
   */
  resolveTownForCoordinates,

  /**
   * Calculates delivery distance and realistic delivery time from nearest town pin.
   */
  calculateNearestTownLocation,

  /**
   * Discovers nearest town via backend GET /api/towns/nearest or local fallback calculation.
   */
  async getNearestTown(lat: number, lng: number): Promise<NearestTownResult | null> {
    if (!isValidCoordinate(lat, lng)) return null;
    try {
      const res = await request(`/towns/nearest?lat=${lat}&lng=${lng}`);
      if (res?.data) return res.data;
      if (res?.town) return res;
    } catch {
      // Fallback to active towns calculation locally
    }
    const towns = await this.getActiveTowns();
    return calculateNearestTownLocation(lat, lng, towns);
  },

  /**
   * Discovers active shops for a town with real backend geospatial calculation.
   * Calls GET /api/shops?townId=:townId&lat=:lat&lng=:lng
   */
  async getNearbyShops(params: FetchShopsParams): Promise<ShopItemData[]> {
    const { townId, lat, lng, category, search } = params;
    if (!townId) {
      throw new Error('townId is required to discover nearby shops.');
    }

    const hasCoords = isValidCoordinate(lat, lng);
    const cacheKey = `shops_${townId}_${hasCoords ? `${lat}_${lng}` : 'no_coords'}_${category || 'all'}_${search || ''}`;
    const cached = cache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
      return cached.data;
    }

    const q = new URLSearchParams();
    q.set('townId', townId);
    if (hasCoords) {
      q.set('lat', String(lat));
      q.set('lng', String(lng));
    }
    if (category && category !== 'All') {
      q.set('category', category);
    }
    if (search && search.trim()) {
      q.set('search', search.trim());
    }

    try {
      const res = await request(`/shops?${q.toString()}`);
      const rawShops: ShopItemData[] = Array.isArray(res) ? res : (Array.isArray(res?.data) ? res.data : []);

      // If backend returned distanceKm, verify they are in nearest-first order
      const sortedShops = [...rawShops].sort((a, b) => {
        if (a.distanceKm !== undefined && a.distanceKm !== null && b.distanceKm !== undefined && b.distanceKm !== null) {
          return a.distanceKm - b.distanceKm;
        }
        return a.name.localeCompare(b.name);
      });

      cache.set(cacheKey, { data: sortedShops, timestamp: Date.now() });
      return sortedShops;
    } catch (err: any) {
      // Phase E: Propagate real error so UI displays genuine offline/error state rather than disguising failures
      throw err;
    }
  },

  /**
   * Retrieves authoritative shop details directly from backend GET /api/shops/:shopId.
   */
  async getShopById(shopId: string, lat?: number | null, lng?: number | null): Promise<ShopItemData> {
    const q = new URLSearchParams();
    if (isValidCoordinate(lat, lng)) {
      q.set('lat', String(lat));
      q.set('lng', String(lng));
    }
    const res = await request(`/shops/${shopId}${q.toString() ? '?' + q.toString() : ''}`);
    return res?.data || res;
  },

  /**
   * Registers a callback for real-time shop status updates.
   * Returns an unregister function to prevent memory leaks and duplicate updates.
   */
  subscribeToShopStatus(listener: (payload: ShopStatusUpdatePayload) => void): () => void {
    shopStatusListeners.add(listener);
    return () => {
      shopStatusListeners.delete(listener);
    };
  },

  /**
   * Dispatches a status change to all subscribed UI components and purges stale cache.
   */
  notifyShopStatusChange(payload: ShopStatusUpdatePayload): void {
    cache.clear();
    shopStatusListeners.forEach(listener => {
      try {
        listener(payload);
      } catch (err) {
        console.warn('[shopDiscoveryService] status listener error:', err);
      }
    });
  },

  /**
   * Clears in-memory discovery cache (useful when location changes or user pulls to refresh).
   */
  clearCache(): void {
    cache.clear();
  }
};
