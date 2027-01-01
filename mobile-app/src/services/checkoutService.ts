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
  items: { productId: string; quantity: number; shopId?: string; variantLabel?: string; colorName?: string }[];
  customerName: string;
  phone: string;
  address: string;
  deliveryLocation: { lat: number; lng: number };
  instructions?: string;
  applyCoins?: boolean;
  coinsToRedeem?: number;
  couponCode?: string;
  paymentMethod?: 'UPI' | 'COD';
}

export interface RazorpayOrderInitData {
  orderId: string;
  orderNumber: string;
  razorpayOrderId: string;
  amountPaise: number;
  currency: string;
  keyId: string;
}

export interface RazorpayVerificationPayload {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

export interface OrderPaymentStatusData {
  orderId: string;
  orderNumber?: string;
  orderStatus?: string;
  method?: string;
  status: string;
  amount?: number;
  isEligibleForFulfillment?: boolean;
  paidAt?: string | null;
  paymentReference?: string | null;
  payment?: {
    method?: string;
    status?: string;
    amountPaise?: number;
    razorpayOrderId?: string;
    razorpayPaymentId?: string;
    paidAt?: string;
  };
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
  couponCode?: string;
  couponDiscount?: number;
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

export interface RazorpayFormattedError {
  isCancelled: boolean;
  message: string;
}

/**
 * Formats Razorpay SDK or checkout errors into clean, human-readable messages,
 * stripping raw JSON payloads and "undefined" strings.
 */
export function formatRazorpayCheckoutError(err: any): RazorpayFormattedError {
  const defaultCancelMsg = 'Payment was cancelled. You can retry UPI payment or switch to Cash on Delivery.';
  const defaultErrorMsg = 'Unable to complete UPI payment right now. Please try again or use Cash on Delivery.';

  if (!err) {
    return { isCancelled: false, message: defaultErrorMsg };
  }

  let parsedPayload: any = err;
  if (typeof err === 'string') {
    const trimmed = err.trim();
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        parsedPayload = JSON.parse(trimmed);
      } catch {
        parsedPayload = { message: trimmed };
      }
    } else {
      parsedPayload = { message: trimmed };
    }
  } else if (typeof err?.description === 'string' && err.description.trim().startsWith('{')) {
    try {
      const inner = JSON.parse(err.description);
      parsedPayload = { ...err, ...inner };
    } catch {
      // keep original err
    }
  }

  const code = parsedPayload?.code ?? parsedPayload?.error?.code;
  const source = parsedPayload?.source ?? parsedPayload?.error?.source;
  const reason = parsedPayload?.reason ?? parsedPayload?.error?.reason;
  const rawDesc =
    parsedPayload?.error?.description ??
    parsedPayload?.description ??
    parsedPayload?.message ??
    '';
  const descStr = typeof rawDesc === 'string' ? rawDesc.trim() : '';
  const descLower = descStr.toLowerCase();

  const isCancelled =
    code === 0 ||
    code === '0' ||
    code === 'PAYMENT_CANCELLED' ||
    source === 'customer' ||
    reason === 'payment_cancelled' ||
    descLower === 'undefined' ||
    descLower.includes('cancel');

  if (isCancelled) {
    return { isCancelled: true, message: defaultCancelMsg };
  }

  if (
    !descStr ||
    descLower === 'undefined' ||
    descLower === 'null' ||
    descStr.startsWith('{') ||
    descStr.startsWith('[')
  ) {
    return { isCancelled: false, message: defaultErrorMsg };
  }

  return { isCancelled: false, message: descStr };
}

/**
 * Generates a unique idempotency key per checkout submission attempt.
 */
export function generateIdempotencyKey(): string {
  const randA = Math.random().toString(36).slice(2, 10);
  const randB = Math.random().toString(36).slice(2, 8);
  return `jesfi_${Date.now().toString(36)}_${randA}_${randB}`;
}

export interface DeliveryFeePreviewResult {
  deliveryFee: number;
  distanceKm: number;
  ratePerKm: number;
  defaultFixedFee?: number;
  isFixedDeliveryFee?: boolean;
  pricingMode?: 'fixed' | 'per_km';
  fixedFeeCategory?: string | null;
  isAvailable?: boolean;
  isOutOfZone?: boolean;
  message?: string;
}

/**
 * Mirrors server coin-earning rule: 1 JesFi Coin per ₹100 (₹100 -> 1, ₹200 -> 2, ₹300 -> 3).
 */
export function calculateEarnedCoinsPreview(subtotal: number): number {
  const amount = Number(subtotal) || 0;
  if (amount < 100) return 0;
  return Math.floor(amount / 100);
}

/**
 * Stage 3.3.3 — Checkout & Delivery Service
 * Encapsulates order creation, address retrieval, GPS acquisition, and serviceability checks.
 */
let cachedClientRatePerKm: number | null = null;
let cachedClientRateAt = 0;
const CLIENT_RATE_TTL_MS = 15 * 1000;

export const checkoutService = {
  /**
   * Fetches the active platform delivery fee rate per km (₹/km) with 15s cache.
   */
  async getDeliveryRate(forceRefresh = false): Promise<number> {
    const now = Date.now();
    if (!forceRefresh && cachedClientRatePerKm !== null && now - cachedClientRateAt < CLIENT_RATE_TTL_MS) {
      return cachedClientRatePerKm;
    }
    try {
      const response = await request('/orders/delivery-rate', { method: 'GET' });
      const parsed = Number(response?.data?.ratePerKm);
      if (Number.isFinite(parsed) && parsed >= 0) {
        cachedClientRatePerKm = parsed;
        cachedClientRateAt = Date.now();
        return parsed;
      }
    } catch (err: any) {
      console.warn('[CheckoutService] Failed to fetch delivery rate:', err?.message);
    }
    return cachedClientRatePerKm !== null ? cachedClientRatePerKm : 8;
  },
  /**
   * Reconciles whether an order with `idempotencyKey` was already committed on the backend
   * after a network drop or request timeout.
   */
  async reconcileOrderByIdempotencyKey(
    idempotencyKey: string,
    token: string
  ): Promise<CreatedOrderData | null> {
    if (!idempotencyKey || !token) return null;
    try {
      const res = await request(
        `/orders/reconcile-idempotency?key=${encodeURIComponent(idempotencyKey)}`,
        { method: 'GET', timeoutMs: 12000 },
        token
      );
      if (res?.success && res?.found && res?.data) {
        return res.data as CreatedOrderData;
      }
    } catch {
      // Best-effort reconciliation; caller handles original error if unconfirmed
    }
    return null;
  },

  /**
   * Submits a new Cash on Delivery or UPI order to backend (/api/orders).
   * Uses a 30s timeout and automatic idempotency reconciliation on weak-network drops
   * so an order committed on the server is never reported as failed to the customer.
   */
  async createOrder(
    payload: CreateOrderPayload,
    token: string,
    idempotencyKey?: string
  ): Promise<{ success: boolean; message: string; data: CreatedOrderData; recovered?: boolean }> {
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

    try {
      const response = await request('/orders', {
        method: 'POST',
        timeoutMs: 30000,
        headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
        body: JSON.stringify(payload)
      }, token);

      return response;
    } catch (err: any) {
      const isTransientGateway = err?.status === 502 || err?.status === 503 || err?.status === 504;
      const isTransientNetworkOrTimeout = Boolean(err?.isNetworkError || err?.isTimeout || isTransientGateway);
      if (isTransientNetworkOrTimeout && idempotencyKey) {
        for (const delayMs of [1200, 2000]) {
          await new Promise((r) => setTimeout(r, delayMs));
          const recovered = await this.reconcileOrderByIdempotencyKey(idempotencyKey, token);
          if (recovered) {
            return {
              success: true,
              recovered: true,
              message: 'Order confirmed successfully.',
              data: recovered
            };
          }
        }
      }
      throw err;
    }
  },

  /**
   * Creates or idempotently fetches a Razorpay Order for Standard Checkout.
   */
  async createRazorpayOrder(
    orderId: string,
    token: string
  ): Promise<{ success: boolean; isExisting?: boolean; data: RazorpayOrderInitData }> {
    if (!token) throw new Error('Authentication required to initiate UPI payment.');
    if (!orderId) throw new Error('Order ID is required to initiate UPI payment.');

    return request(`/orders/${encodeURIComponent(orderId)}/razorpay-order`, {
      method: 'POST',
      timeoutMs: 25000
    }, token);
  },

  /**
   * Verifies a Razorpay Standard Checkout payment signature with the backend.
   * Retries on transient network/timeout errors so captured UPI payments are confirmed reliably.
   */
  async verifyRazorpayPayment(
    orderId: string,
    verificationPayload: RazorpayVerificationPayload,
    token: string
  ): Promise<{ success: boolean; alreadyVerified?: boolean; data: CreatedOrderData }> {
    if (!token) throw new Error('Authentication required to verify payment.');
    if (!orderId) throw new Error('Order ID is required to verify payment.');

    const retryDelays = [1200, 2000];
    let lastErr: any;
    for (let attempt = 0; attempt <= retryDelays.length; attempt += 1) {
      try {
        return await request(`/orders/${encodeURIComponent(orderId)}/verify-payment`, {
          method: 'POST',
          timeoutMs: 25000,
          body: JSON.stringify(verificationPayload)
        }, token);
      } catch (err: any) {
        lastErr = err;
        const isTransientGateway = err?.status === 502 || err?.status === 503 || err?.status === 504;
        const isTransient = Boolean(err?.isNetworkError || err?.isTimeout || isTransientGateway);
        if (!isTransient || attempt >= retryDelays.length) {
          throw err;
        }
        await new Promise((r) => setTimeout(r, retryDelays[attempt]));
      }
    }
    throw lastErr;
  },

  /**
   * Fetches and reconciles order payment status from the backend.
   */
  async getPaymentStatus(
    orderId: string,
    token: string
  ): Promise<{ success: boolean; data: OrderPaymentStatusData }> {
    if (!token) throw new Error('Authentication required to check payment status.');
    if (!orderId) throw new Error('Order ID is required to check payment status.');

    return request(`/orders/${encodeURIComponent(orderId)}/payment-status`, {
      method: 'GET'
    }, token);
  },

  /**
   * Cancels an unpaid awaiting_payment UPI checkout draft when the customer explicitly
   * cancels the UPI payment sheet, immediately releasing reserved stock/coins.
   */
  async cancelUnpaidUpiOrder(
    orderId: string,
    token: string,
    reason = 'Customer cancelled UPI payment'
  ): Promise<boolean> {
    if (!token || !orderId) return false;
    try {
      await request(`/orders/${encodeURIComponent(orderId)}/cancel`, {
        method: 'POST',
        timeoutMs: 12000,
        body: JSON.stringify({ reason })
      }, token);
      return true;
    } catch {
      return false;
    }
  },

  /**
   * Validates a 6-character uppercase coupon code for the authenticated customer.
   */
  async validateCoupon(
    code: string,
    token: string
  ): Promise<{ code: string; discountAmount: number; message?: string }> {
    if (!token) throw new Error('Please sign in to apply a coupon code.');
    const normalized = String(code || '').trim().toUpperCase();
    const res = await request('/coupons/validate', {
      method: 'POST',
      body: JSON.stringify({ code: normalized })
    }, token);
    if (!res?.success || !res?.data) {
      throw new Error(res?.message || 'Invalid or unavailable coupon code.');
    }
    return {
      code: res.data.code,
      discountAmount: Number(res.data.discountAmount) || 0,
      message: res.message
    };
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
        const isOutOfZone = response.data.isAvailable === false;
        const activeRate = typeof response.data.ratePerKm === 'number' ? response.data.ratePerKm : 8;
        cachedClientRatePerKm = activeRate;
        cachedClientRateAt = Date.now();
        return {
          deliveryFee: isOutOfZone ? 0 : Math.round(response.data.deliveryFee),
          distanceKm: response.data.distanceKm,
          ratePerKm: activeRate,
          defaultFixedFee: typeof response.data.defaultFixedFee === 'number' ? response.data.defaultFixedFee : undefined,
          isFixedDeliveryFee: Boolean(response.data.isFixedDeliveryFee),
          pricingMode: response.data.pricingMode === 'per_km' ? 'per_km' : 'fixed',
          fixedFeeCategory: response.data.fixedFeeCategory || null,
          isAvailable: !isOutOfZone,
          isOutOfZone
        };
      }
    } catch (err: any) {
      if (err?.data?.code === 'OUT_OF_DELIVERY_RANGE' || err?.data?.isAvailable === false || err?.status === 400) {
        return {
          deliveryFee: 0,
          distanceKm: err?.data?.distanceKm || 0,
          ratePerKm: cachedClientRatePerKm !== null ? cachedClientRatePerKm : 8,
          isAvailable: false,
          isOutOfZone: true,
          message: err?.data?.message || 'Selected delivery address is outside our delivery zone.'
        };
      }
      console.warn('[CheckoutService] Failed to preview delivery fee from backend:', err?.message);
      throw err;
    }
    throw new Error('Delivery fee preview unavailable');
  }
};
