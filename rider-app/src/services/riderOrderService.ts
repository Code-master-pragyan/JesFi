import apiClient from '../api/client';
import { DeliveryOrder, RouteStep } from '../types';

export interface RiderTasksResponse {
  success: boolean;
  data: DeliveryOrder[];
  riderStats?: {
    points: number;
    totalDeliveries: number;
  };
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface OrderDetailsResponse {
  success: boolean;
  data: DeliveryOrder;
}

export interface OrderActionResponse {
  success: boolean;
  message: string;
  data: DeliveryOrder;
}

export const riderOrderService = {
  /**
   * Retrieves active deliveries assigned to the calling delivery partner.
   * By default, retrieves orders in 'ready_for_pickup' and 'out_for_delivery'.
   */
  async fetchTasks(params: {
    status?: string;
    page?: number;
    limit?: number;
  } = {}): Promise<RiderTasksResponse> {
    const queryParts: string[] = [];

    if (params.status) {
      queryParts.push(`status=${encodeURIComponent(params.status)}`);
    }
    if (params.page) {
      queryParts.push(`page=${params.page}`);
    }
    if (params.limit) {
      queryParts.push(`limit=${params.limit}`);
    }

    const queryString = queryParts.length > 0 ? `?${queryParts.join('&')}` : '';
    const response = await apiClient.get<RiderTasksResponse>(
      `/orders/rider/tasks${queryString}`
    );

    return response;
  },

  /**
   * Retrieves paginated history of delivered orders + rider points stats.
   */
  async fetchDeliveredHistory(page = 1, limit = 15): Promise<RiderTasksResponse> {
    return this.fetchTasks({ status: 'delivered', page, limit });
  },

  /**
   * Retrieves detailed specifications for a specific order.
   * Backend enforces strict rider assignment ownership (HTTP 403 if not assigned).
   */
  async fetchOrderDetails(orderId: string): Promise<DeliveryOrder> {
    if (!orderId || !orderId.trim()) {
      throw new Error('Valid orderId is required.');
    }

    const response = await apiClient.get<OrderDetailsResponse>(
      `/orders/${encodeURIComponent(orderId)}`
    );

    if (!response || !response.data) {
      throw new Error('Failed to retrieve order details.');
    }

    return response.data;
  },

  /**
   * Confirms pickup from the assigned shop.
   * Transitions status from 'ready_for_pickup' -> 'out_for_delivery'.
   * Backend route: PATCH /api/orders/:orderId/pickup
   */
  async confirmPickup(
    orderId: string,
    initialCoords?: {
      lat: number;
      lng: number;
      heading?: number | null;
      speed?: number | null;
      timestamp?: number | string | Date;
    } | null
  ): Promise<DeliveryOrder> {
    if (!orderId || !orderId.trim()) {
      throw new Error('Valid orderId is required.');
    }

    const body =
      initialCoords && Number.isFinite(initialCoords.lat) && Number.isFinite(initialCoords.lng)
        ? initialCoords
        : undefined;

    const response = await apiClient.patch<OrderActionResponse>(
      `/orders/${encodeURIComponent(orderId)}/pickup`,
      body
    );

    if (!response || !response.data) {
      throw new Error(response?.message || 'Failed to confirm pickup.');
    }

    return response.data;
  },

  /**
   * Collects Cash on Delivery (COD) payment from the customer.
   * Transitions payment.status to 'collected', depositStatus to 'held_by_rider'.
   * Backend is the sole authority for order amount (no request body accepted).
   * Backend route: PATCH /api/orders/:orderId/collect-cod
   */
  async collectCod(orderId: string): Promise<DeliveryOrder> {
    if (!orderId || !orderId.trim()) {
      throw new Error('Valid orderId is required.');
    }

    const response = await apiClient.patch<OrderActionResponse>(
      `/orders/${encodeURIComponent(orderId)}/collect-cod`
    );

    if (!response || !response.data) {
      throw new Error(response?.message || 'Failed to collect COD payment.');
    }

    return response.data;
  },

  /**
   * Completes the delivery once items are handed over to customer.
   * Backend strictly requires order.payment.status === 'collected' before allowing delivery.
   * Transitions status from 'out_for_delivery' -> 'delivered'.
   * Backend route: PATCH /api/orders/:orderId/delivered
   */
  async markDelivered(orderId: string): Promise<DeliveryOrder> {
    if (!orderId || !orderId.trim()) {
      throw new Error('Valid orderId is required.');
    }

    const response = await apiClient.patch<OrderActionResponse>(
      `/orders/${encodeURIComponent(orderId)}/delivered`
    );

    if (!response || !response.data) {
      throw new Error(response?.message || 'Failed to mark order as delivered.');
    }

    return response.data;
  },

  /**
   * Generates (or idempotently fetches) a single-use fixed-amount Razorpay UPI QR
   * for a COD order fallback.
   * Backend route: POST /api/orders/:orderId/upi-qr
   */
  async generateUpiQr(orderId: string): Promise<{
    success: boolean;
    isExisting?: boolean;
    data: {
      qrCodeId?: string;
      qrImageUrl?: string;
      amountPaise?: number;
      qrStatus?: string;
      expiresAt?: string | number | null;
      closeBy?: number | null;
      [key: string]: any;
    };
  }> {
    if (!orderId || !orderId.trim()) {
      throw new Error('Valid orderId is required.');
    }

    const response = await apiClient.post<any>(
      `/orders/${encodeURIComponent(orderId)}/upi-qr`
    );

    if (!response || !response.data) {
      throw new Error(response?.message || 'Failed to generate UPI QR code.');
    }

    return {
      success: Boolean(response.success ?? true),
      isExisting: response.isExisting,
      data: response.data,
    };
  },

  /**
   * Fetches and reconciles order payment status.
   * Backend route: GET /api/orders/:orderId/payment-status
   */
  async getPaymentStatus(orderId: string): Promise<{
    success: boolean;
    data: {
      payment?: {
        method?: string;
        status?: string;
        depositStatus?: string;
        razorpay?: {
          qrCodeId?: string | null;
          qrImageUrl?: string;
          qrStatus?: string;
          paymentId?: string | null;
        };
      };
      status?: string;
      qrStatus?: string;
      [key: string]: any;
    };
  }> {
    if (!orderId || !orderId.trim()) {
      throw new Error('Valid orderId is required.');
    }

    const response = await apiClient.get<any>(
      `/orders/${encodeURIComponent(orderId)}/payment-status`
    );

    if (!response || !response.data) {
      throw new Error(response?.message || 'Failed to check payment status.');
    }

    return {
      success: Boolean(response.success ?? true),
      data: response.data,
    };
  },

  /**
   * REST fallback for transmitting real-time GPS coordinates when Socket.IO is disconnected.
   * Backend route: PATCH /api/orders/:orderId/location
   */
  async updateLocation(
    orderId: string,
    coords: {
      lat: number;
      lng: number;
      heading?: number | null;
      speed?: number | null;
      timestamp?: number | string | Date;
    }
  ): Promise<{ lat: number; lng: number; updatedAt?: string }> {
    if (!orderId || !orderId.trim()) {
      throw new Error('Valid orderId is required.');
    }

    const response = await apiClient.patch<{
      success: boolean;
      message: string;
      data: { lat: number; lng: number; updatedAt?: string };
    }>(`/orders/${encodeURIComponent(orderId)}/location`, coords);

    if (!response || !response.data) {
      throw new Error(response?.message || 'Failed to update location.');
    }

    return response.data;
  },

  /**
   * Retrieves the Mappls shortest road route between rider/store and customer home.
   * Backend route: GET /api/orders/:orderId/route
   */
  async fetchShortestRoute(
    orderId: string,
    coords?: { lat?: number; lng?: number } | null
  ): Promise<{
    route: {
      distanceKm: number;
      durationMinutes: number;
      geometry?: string | null;
      steps?: RouteStep[];
      source: string;
      mode: string;
    };
    origin: { lat: number; lng: number };
    destination: { lat: number; lng: number };
    waypoints?: {
      shops?: Array<{ id: string; name: string; address?: string; lat: number; lng: number }>;
      rider?: { lat: number; lng: number; heading?: number | null; updatedAt?: string | null } | null;
      home?: { lat: number; lng: number };
    };
  }> {
    if (!orderId || !orderId.trim()) {
      throw new Error('Valid orderId is required.');
    }

    let url = `/orders/${encodeURIComponent(orderId)}/route`;
    if (
      coords &&
      coords.lat !== undefined &&
      coords.lng !== undefined &&
      Number.isFinite(coords.lat) &&
      Number.isFinite(coords.lng) &&
      !(coords.lat === 0 && coords.lng === 0)
    ) {
      url += `?lat=${coords.lat}&lng=${coords.lng}`;
    }

    const response = await apiClient.get<{
      success: boolean;
      data: {
        route?: {
          distanceKm: number;
          durationMinutes: number;
          geometry?: string | null;
          steps?: RouteStep[];
          source?: string;
          mode?: string;
        };
        distanceKm?: number;
        durationMinutes?: number;
        geometry?: string | null;
        steps?: RouteStep[];
        origin: { lat: number; lng: number };
        destination: { lat: number; lng: number };
        waypoints?: {
          shops?: Array<{ id: string; name: string; address?: string; lat: number; lng: number }>;
          rider?: { lat: number; lng: number; heading?: number | null; updatedAt?: string | null } | null;
          home?: { lat: number; lng: number };
        };
      };
    }>(url);

    if (!response || !response.data) {
      throw new Error('Failed to retrieve shortest route.');
    }

    const resData = response.data;
    const routeObj = resData.route || {
      distanceKm: resData.distanceKm ?? 0,
      durationMinutes: resData.durationMinutes ?? 0,
      geometry: resData.geometry,
      steps: resData.steps || [],
      source: 'mappls_shortest_route',
      mode: 'driving',
    };

    return {
      route: {
        distanceKm: routeObj.distanceKm,
        durationMinutes: routeObj.durationMinutes,
        geometry: routeObj.geometry,
        steps: Array.isArray(routeObj.steps) ? routeObj.steps : (resData.steps || []),
        source: routeObj.source || 'mappls_shortest_route',
        mode: routeObj.mode || 'driving',
      },
      origin: resData.origin,
      destination: resData.destination,
      waypoints: resData.waypoints,
    };
  },
};

export default riderOrderService;
