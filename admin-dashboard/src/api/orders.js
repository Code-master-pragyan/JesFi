/**
 * Shop Manager Orders API Service
 * Centralizes REST communication with backend for shop-scoped orders.
 */

import apiClient from './client';

/**
 * Fetch orders for the authenticated shop manager's assigned shop.
 *
 * @param {object} params
 * @param {string} [params.status] - Filter by canonical status ('pending', 'confirmed', 'preparing', 'ready_for_pickup', 'out_for_delivery', 'delivered', 'cancelled')
 * @param {string} [params.search] - Search by customer name, phone, or order ID
 * @param {number} [params.page=1]
 * @param {number} [params.limit=20]
 * @returns {Promise<{ success: boolean, data: Array, summary: object, pagination: object }>}
 */
export async function getShopOrders({ status = '', search = '', shopId = '', page = 1, limit = 20 } = {}) {
  const query = new URLSearchParams();
  if (status && status !== 'all') query.set('status', status);
  if (search && search.trim()) query.set('search', search.trim());
  if (shopId && shopId !== 'all') query.set('shopId', shopId);
  if (page) query.set('page', String(page));
  if (limit) query.set('limit', String(limit));

  const endpoint = `/orders/shop${query.toString() ? `?${query.toString()}` : ''}`;
  return apiClient(endpoint, { method: 'GET' });
}

/**
 * Fetch detailed order inspection by ID.
 *
 * @param {string} orderId
 * @returns {Promise<{ success: boolean, data: object }>}
 */
export async function getOrderDetails(orderId) {
  if (!orderId) throw new Error('Order ID is required.');
  return apiClient(`/orders/${orderId}`, { method: 'GET' });
}

/**
 * Confirm pending order. Atomically validates stock, decrements inventory,
 * and sets status to 'confirmed'.
 *
 * @param {string} orderId
 * @returns {Promise<{ success: boolean, message: string, data: object }>}
 */
export async function confirmOrder(orderId) {
  if (!orderId) throw new Error('Order ID is required.');
  return apiClient(`/orders/${orderId}/confirm`, { method: 'PATCH' });
}

/**
 * Transition order from confirmed to preparing.
 *
 * @param {string} orderId
 * @returns {Promise<{ success: boolean, message: string, data: object }>}
 */
export async function markOrderPreparing(orderId) {
  if (!orderId) throw new Error('Order ID is required.');
  return apiClient(`/orders/${orderId}/preparing`, { method: 'PATCH' });
}

/**
 * Transition order from preparing/confirmed to ready_for_pickup.
 * Commits estimated delivery minutes.
 *
 * @param {string} orderId
 * @param {number} estimatedDeliveryMinutes - Positive integer
 * @returns {Promise<{ success: boolean, message: string, data: object }>}
 */
export async function markOrderReady(orderId, estimatedDeliveryMinutes) {
  if (!orderId) throw new Error('Order ID is required.');
  const mins = Number(estimatedDeliveryMinutes);
  if (!Number.isInteger(mins) || mins < 1) {
    throw new Error('Committed delivery time must be at least 1 minute.');
  }

  return apiClient(`/orders/${orderId}/ready`, {
    method: 'PATCH',
    body: JSON.stringify({ estimatedDeliveryMinutes: mins })
  });
}

/**
 * Assigns an active delivery partner (rider) to an order.
 *
 * @param {string} orderId - Target order ID
 * @param {string} riderId - Assigned delivery partner ID
 * @returns {Promise<{ success: boolean, message: string, data: object }>}
 */
export async function assignRiderToOrder(orderId, riderId) {
  if (!orderId) throw new Error('Order ID is required.');
  if (!riderId) throw new Error('Rider ID is required.');

  return apiClient(`/orders/${orderId}/assign-rider`, {
    method: 'PATCH',
    body: JSON.stringify({ riderId })
  });
}

/**
 * Cancels an order with a mandatory cancellation reason.
 *
 * @param {string} orderId - Target order ID
 * @param {string} reason - Cancellation reason
 * @returns {Promise<{ success: boolean, message: string, data: object }>}
 */
export async function cancelOrder(orderId, reason = 'Cancelled by store manager') {
  if (!orderId) throw new Error('Order ID is required.');

  return apiClient(`/orders/${orderId}/cancel`, {
    method: 'PATCH',
    body: JSON.stringify({ reason })
  });
}
