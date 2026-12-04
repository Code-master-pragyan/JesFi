import * as Location from 'expo-location';
import { request } from './api';
import { calculateHaversineKm, isValidCoordinate } from './shopDiscoveryService';

export interface AddressItem {
  id?: string;
  _id?: string;
  label: string;
  address: string;
  lat: number;
  lng: number;
  isDefault?: boolean;
}

export interface OrderItemLine {
  productId: string;
  quantity: number;
  name?: string;
  price?: number;
}

export interface CreateOrderPayload {
  shopId?: string;
  shopIds?: string[];
  items: { productId: string; quantity: number; shopId?: string }[];
  customerName: string;
  phone: string;
  address: string;
  deliveryLocation: { lat: number; lng: number };
  instructions?: string;
  applyCoins?: boolean;
  coinsToRedeem?: number;
}

export interface CreatedOrderData {
  id: string;
  customer: string;
  customerName: string;
  phone: string;
  address: string;
  deliveryLocation: { lat: number; lng: number };
  instructions?: string;
  shop: {
    id: string;
    name: string;
    category?: string;
    address?: string;
    phone?: string;
  };
  shops?: {
    id: string;
    name: string;
    category?: string;
    address?: string;
    phone?: string;
  }[];
  town: {
    id: string;
    name: string;
    district?: string;
  };
  items: {
    product: string;
    name: string;
    price: number;
    quantity: number;
    image?: string;
  }[];
  subtotal: number;
  deliveryFee: number;
  totalBeforeCoins?: number;
  coinsApplied?: number;
  coinDiscount?: number;
  coinsEarned?: number;
  updatedCoinBalance?: number;
  totalAmount: number;
  status: string;
  statusHistory?: { status: string; at: string }[];
  payment: {
    method: string;
    status: string;
  };
  estimatedDeliveryMinutes?: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface ServiceabilityCheckResult {
  isServiceable: boolean;
  distanceKm?: number;
  reason?: string;
}

export interface DeliveryFeePreviewResult {
  deliveryFee: number;
  distanceKm: number;
  ratePerKm: number;
  isAvailable?: boolean;
  isOutOfZone?: boolean;
  message?: string;
}

/**
 * Mirrors server coin-earning tiers based on order item subtotal:
 * - Below ₹50 -> 2 coins
 * - ₹50 to ₹99.99 -> 3 coins
 * - ₹100 to ₹199.99 -> 4 coins
 * - ₹200+ -> 5 coins
 */
export function calculateEarnedCoinsPreview(subtotal: number): number {
  const amount = Number(subtotal) || 0;
  if (amount <= 0) return 0;
  if (amount < 50) return 2;
  if (amount < 100) return 3;
  if (amount < 200) return 4;
  return 5;
}

/**
 * Stage 3.3.3 — Checkout & Delivery Service
 * Encapsulates order creation, address retrieval, GPS acquisition, and serviceability checks.
 */
export const checkoutService = {
  /**
   * Submits a new Cash on Delivery order to backend (/api/orders).
   */
  async createOrder(payload: CreateOrderPayload, token: string): Promise<{ success: boolean; message: string; data: CreatedOrderData }> {
    if (!token) {
      throw new Error('Please sign in to place your order.');
    }
    if (!payload.shopId) {
      throw new Error('Valid shop selection is required.');
    }
    if (!Array.isArray(payload.items) || payload.items.length === 0) {
      throw new Error('Your cart is empty.');
    }
    if (!payload.address || !payload.address.trim()) {
      throw new Error('Delivery address is required.');
    }
    if (!isValidCoordinate(payload.deliveryLocation?.lat, payload.deliveryLocation?.lng)) {
      throw new Error('Valid delivery GPS coordinates are required.');
    }

    const response = await request('/orders', {
      method: 'POST',
      body: JSON.stringify(payload)
    }, token);

    return response;
  },

  /**
   * Fetches the customer's saved addresses from the backend (/api/addresses).
   */
  async fetchSavedAddresses(token: string): Promise<AddressItem[]> {
    if (!token) return [];
    try {
      const response = await request('/addresses', { method: 'GET' }, token);
      const list = Array.isArray(response) ? response : (Array.isArray(response?.data) ? response.data : []);
      return list;
    } catch (err: any) {
      console.warn('[CheckoutService] Failed to load addresses:', err.message);
      return [];
    }
  },

  /**
   * Saves or updates a delivery address via backend API.
   */
  async saveAddress(payload: Omit<AddressItem, 'id' | '_id'>, token: string, editingId?: string): Promise<AddressItem> {
    if (!token) throw new Error('Authentication required to save delivery address.');
    const path = editingId ? `/addresses/${editingId}` : '/addresses';
    const method = editingId ? 'PATCH' : 'POST';

    const response = await request(path, {
      method,
      body: JSON.stringify(payload)
    }, token);

    return response;
  },

  /**
   * Requests foreground GPS location from device hardware and attempts reverse geocoding.
   */
  async requestCurrentGpsLocation(): Promise<{ coords: { lat: number; lng: number }; formattedAddress?: string }> {
    const perm = await Location.requestForegroundPermissionsAsync();
    if (perm.status !== 'granted') {
      throw new Error('Location permission was denied. Please allow location access to use your current location.');
    }

    const pos = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.High
    });

    const coords = {
      lat: pos.coords.latitude,
      lng: pos.coords.longitude
    };

    let formattedAddress = '';
    try {
      const places = await Location.reverseGeocodeAsync({
        latitude: coords.lat,
        longitude: coords.lng
      });

      if (places && places.length > 0) {
        const p = places[0];
        formattedAddress = [p.name, p.street, p.subregion, p.city || p.district, p.region, p.postalCode]
          .filter(Boolean)
          .join(', ');
      }
    } catch {
      // Reverse geocoding failed or unavailable, retain GPS coordinates cleanly
    }

    return { coords, formattedAddress };
  },

  /**
   * Validates whether delivery destination is within serviceable radius of the target shop.
   */
  validateDeliveryServiceability(
    customerCoords: { lat: number; lng: number } | null | undefined,
    shopCoords?: { lat: number; lng: number } | null,
    maxRadiusKm = 15
  ): ServiceabilityCheckResult {
    if (!customerCoords || !isValidCoordinate(customerCoords.lat, customerCoords.lng)) {
      return {
        isServiceable: false,
        reason: 'Valid delivery coordinates are required to verify store serviceability.'
      };
    }

    if (!shopCoords || !isValidCoordinate(shopCoords.lat, shopCoords.lng)) {
      // If shop coordinates are not available, defer to server validation
      return { isServiceable: true };
    }

    const dist = calculateHaversineKm(customerCoords.lat, customerCoords.lng, shopCoords.lat, shopCoords.lng);
    const roundedDist = Math.round(dist * 10) / 10;

    if (dist > maxRadiusKm) {
      return {
        isServiceable: false,
        distanceKm: roundedDist,
        reason: `Delivery location is ${roundedDist} km away, which exceeds the store delivery limit of ${maxRadiusKm} km.`
      };
    }

    return {
      isServiceable: true,
      distanceKm: roundedDist
    };
  },

  /**
   * Fetches official delivery fee preview from backend based on road distance (₹8/km).
   */
  async getDeliveryFeePreview(
    shopId: string,
    lat: number,
    lng: number,
    token?: string
  ): Promise<DeliveryFeePreviewResult> {
    try {
      const response = await request(`/orders/delivery-fee?shopId=${encodeURIComponent(shopId)}&lat=${lat}&lng=${lng}`, {
        method: 'GET'
      }, token);
      if (response && response.success && response.data) {
        const isOutOfZone = response.data.distanceKm > 20 || response.data.isAvailable === false;
        return {
          deliveryFee: isOutOfZone ? 0 : Math.round(response.data.deliveryFee),
          distanceKm: response.data.distanceKm,
          ratePerKm: response.data.ratePerKm || 8,
          isAvailable: !isOutOfZone,
          isOutOfZone
        };
      }
    } catch (err: any) {
      if (err?.data?.code === 'OUT_OF_DELIVERY_RANGE' || err?.data?.isAvailable === false || err?.status === 400) {
        return {
          deliveryFee: 0,
          distanceKm: err?.data?.distanceKm || 0,
          ratePerKm: 8,
          isAvailable: false,
          isOutOfZone: true,
          message: err?.data?.message || 'Selected delivery address is outside our 20 km bike delivery zone.'
        };
      }
      console.warn('[CheckoutService] Failed to preview delivery fee from backend:', err?.message);
    }
    return { deliveryFee: 0, distanceKm: 0, ratePerKm: 8, isAvailable: true, isOutOfZone: false };
  }
};
