import { request } from './api';

export type OrderStatus =
  | 'pending'
  | 'confirmed'
  | 'preparing'
  | 'ready_for_pickup'
  | 'out_for_delivery'
  | 'delivered'
  | 'cancelled'
  | string;

export interface OrderItemSnapshot {
  product: string;
  name: string;
  price: number;
  quantity: number;
  image?: string;
  unit?: string;
  shop?: string;
  shopName?: string;
}

export interface CustomerOrderData {
  id: string;
  customer?: string;
  customerName: string;
  phone: string;
  address: string;
  deliveryLocation?: { lat: number; lng: number };
  instructions?: string;
  shop: {
    id: string;
    name: string;
    category?: string;
    address?: string;
    phone?: string;
    location?: { type?: string; coordinates?: [number, number]; lat?: number; lng?: number };
  };
  shops?: Array<{
    id: string;
    name: string;
    category?: string;
    address?: string;
    phone?: string;
    location?: { type?: string; coordinates?: [number, number]; lat?: number; lng?: number };
  }>;
  town?: {
    id: string;
    name: string;
    district?: string;
  };
  items: OrderItemSnapshot[];
  subtotal: number;
  deliveryFee: number;
  totalBeforeCoins?: number;
  coinsApplied?: number;
  coinDiscount?: number;
  coinsEarned?: number;
  totalAmount: number;
  status: OrderStatus;
  statusHistory?: { status: string; at: string; actor?: string }[];
  cancellationReason?: string;
  estimatedDeliveryMinutes?: number | null;
  estimatedDeliveryAt?: string | null;
  rider?: {
    id: string;
    name: string;
    phone?: string;
  } | null;
  riderLocation?: {
    lat: number;
    lng: number;
    updatedAt?: string;
  } | null;
  customerRating?: number | null;
  customerReview?: string;
  ratedAt?: string | null;
  payment: {
    method: string;
    status: string;
  };
  createdAt: string;
  updatedAt: string;
}

export interface OrderStatusMeta {
  label: string;
  textColor: string;
  bgColor: string;
  borderColor: string;
  icon: string;
}

export const ACTIVE_ORDER_STATUSES: OrderStatus[] = [
  'pending',
  'confirmed',
  'preparing',
  'ready_for_pickup',
  'out_for_delivery'
];

export const PAST_ORDER_STATUSES: OrderStatus[] = [
  'delivered',
  'cancelled'
];

/**
 * Returns customer-facing label and styling metadata for any order status.
 */
export function getOrderStatusMeta(status: OrderStatus): OrderStatusMeta {
  const norm = String(status || '').toLowerCase().trim();

  switch (norm) {
    case 'pending':
      return {
        label: 'Order Placed',
        textColor: '#B45309',
        bgColor: '#FEF3C7',
        borderColor: '#FDE68A',
        icon: 'time-outline'
      };
    case 'confirmed':
      return {
        label: 'Order Confirmed',
        textColor: '#1D4ED8',
        bgColor: '#DBEAFE',
        borderColor: '#BFDBFE',
        icon: 'checkmark-circle-outline'
      };
    case 'preparing':
      return {
        label: 'Preparing Your Order',
        textColor: '#6D28D9',
        bgColor: '#EDE9FE',
        borderColor: '#DDD6FE',
        icon: 'bag-handle-outline'
      };
    case 'ready_for_pickup':
      return {
        label: 'Ready for Pickup',
        textColor: '#4338CA',
        bgColor: '#EEF2FF',
        borderColor: '#E0E7FF',
        icon: 'cube-outline'
      };
    case 'out_for_delivery':
      return {
        label: 'Out for Delivery',
        textColor: '#C2410C',
        bgColor: '#FFEDD5',
        borderColor: '#FED7AA',
        icon: 'bicycle-outline'
      };
    case 'delivered':
      return {
        label: 'Delivered',
        textColor: '#15803D',
        bgColor: '#DCFCE7',
        borderColor: '#BBF7D0',
        icon: 'checkmark-done-circle-outline'
      };
    case 'cancelled':
      return {
        label: 'Cancelled',
        textColor: '#B91C1C',
        bgColor: '#FEE2E2',
        borderColor: '#FECACA',
        icon: 'close-circle-outline'
      };
    default:
      return {
        label: norm.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase()) || 'Unknown',
        textColor: '#374151',
        bgColor: '#F3F4F6',
        borderColor: '#E5E7EB',
        icon: 'help-circle-outline'
      };
  }
}

/**
 * Checks whether an order is active (in-progress).
 */
export function isOrderActive(status: OrderStatus): boolean {
  return ACTIVE_ORDER_STATUSES.includes(String(status).toLowerCase().trim());
}

/**
 * Checks whether an order is past (completed or cancelled).
 */
export function isOrderPast(status: OrderStatus): boolean {
  return PAST_ORDER_STATUSES.includes(String(status).toLowerCase().trim());
}

/**
 * Stage 3.3.4 — Customer Order Service
 * Manages fetching customer order history, single order details, and pending order cancellation.
 */
export const orderService = {
  /**
   * Fetches order list for the authenticated customer (/api/orders/my-orders).
   */
  async fetchCustomerOrders(token: string, statusFilter?: string): Promise<{ orders: CustomerOrderData[]; total: number }> {
    if (!token) {
      throw new Error('Authentication required to view your order history.');
    }

    const query = new URLSearchParams();
    if (statusFilter && statusFilter.trim()) {
      query.set('status', statusFilter.trim());
    }

    const path = '/orders/my-orders' + (query.toString() ? '?' + query.toString() : '');
    const res = await request(path, { method: 'GET' }, token);

    const list = Array.isArray(res) ? res : (Array.isArray(res?.data) ? res.data : []);
    const total = res?.pagination?.total !== undefined ? res.pagination.total : list.length;

    return { orders: list, total };
  },

  /**
   * Fetches single order details (/api/orders/:orderId).
   */
  async fetchOrderDetails(orderId: string, token: string): Promise<CustomerOrderData> {
    if (!token) {
      throw new Error('Authentication required to view order details.');
    }
    if (!orderId) {
      throw new Error('Order ID is required.');
    }

    const res = await request(`/orders/${orderId}`, { method: 'GET' }, token);
    const orderData = res && res.data ? res.data : res;

    if (!orderData || !orderData.id) {
      throw new Error('Order details could not be retrieved.');
    }

    return orderData;
  },

  /**
   * Cancels a pending order before store confirmation (/api/orders/:orderId/cancel).
   */
  async cancelPendingOrder(orderId: string, reason: string, token: string): Promise<CustomerOrderData> {
    if (!token) {
      throw new Error('Authentication required to cancel order.');
    }
    if (!orderId) {
      throw new Error('Order ID is required.');
    }

    const res = await request(`/orders/${orderId}/cancel`, {
      method: 'PATCH',
      body: JSON.stringify({ reason: reason || 'Cancelled by customer' })
    }, token);

    return res && res.data ? res.data : res;
  },

  /**
   * Fetches the Mappls authoritative shortest road route (/api/orders/:orderId/route).
   */
  async fetchOrderRoute(
    orderId: string,
    token: string,
    coords?: { lat?: number; lng?: number }
  ): Promise<{
    route: {
      distanceKm: number;
      durationMinutes: number;
      geometry?: string | null;
      steps?: Array<{
        instruction: string;
        streetName?: string;
        maneuverType?: string;
        maneuverModifier?: string;
        distanceMeters?: number;
        durationSeconds?: number;
        location?: { lat: number; lng: number } | null;
      }>;
      provider?: string;
    };
    origin?: { lat: number; lng: number };
    destination?: { lat: number; lng: number };
    waypoints?: {
      shops?: Array<{ id: string; name: string; address?: string; lat: number; lng: number }>;
      rider?: { lat: number; lng: number; heading?: number | null; updatedAt?: string | null } | null;
      home?: { lat: number; lng: number };
    };
  }> {
    if (!token) {
      throw new Error('Authentication required to view order route.');
    }
    if (!orderId) {
      throw new Error('Order ID is required.');
    }

    let url = `/orders/${orderId}/route`;
    if (coords?.lat !== undefined && coords?.lng !== undefined && Number.isFinite(coords.lat) && Number.isFinite(coords.lng)) {
      url += `?lat=${coords.lat}&lng=${coords.lng}`;
    }

    const res = await request(url, { method: 'GET' }, token);
    const data = res && res.data ? res.data : res;

    const routeObj = data?.route || {
      distanceKm: data?.distanceKm,
      durationMinutes: data?.durationMinutes,
      geometry: data?.geometry,
      steps: data?.steps || [],
      provider: data?.provider || 'mappls_shortest_route',
    };

    return {
      route: routeObj,
      origin: data?.origin,
      destination: data?.destination,
      waypoints: data?.waypoints,
    };
  },

  /**
   * Submits or updates a customer's 1-5 star rating and optional written review for a delivered order.
   */
  async rateDeliveredOrder(
    orderId: string,
    payload: { rating: number; comment?: string; productId?: string },
    token: string
  ): Promise<{ order: CustomerOrderData; rating: number; comment: string }> {
    if (!token) {
      throw new Error('Authentication required to submit rating.');
    }
    if (!orderId) {
      throw new Error('Order ID is required.');
    }
    const res = await request(
      `/orders/${orderId}/rate`,
      {
        method: 'POST',
        body: JSON.stringify(payload)
      },
      token
    );
    const data = res && res.data ? res.data : res;
    return {
      order: data.order,
      rating: data.rating,
      comment: data.comment || ''
    };
  }
};
