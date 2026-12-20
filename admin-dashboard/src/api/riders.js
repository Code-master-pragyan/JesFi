import apiClient from './client';

/**
 * Retrieves delivery partners for dispatch.
 * Backend security invariant:
 * - All active delivery partners across all towns are returned for cross-town dispatch.
 * - Super Admin can optionally supply townId.
 *
 * @param {string} [townId] - Super Admin optional town filter
 * @returns {Promise<Array<{ _id: string, name: string, phone: string, email: string, town: object, isActive: boolean, availabilityStatus: string, assignedOrdersCount: number, activeDeliveriesCount: number, lastLocation: object }>>}
 */
export async function getTownRiders(townId, date) {
  const params = new URLSearchParams();
  if (townId) params.set('townId', townId);
  if (date) params.set('date', date);
  const qs = params.toString();
  return apiClient(`/auth/riders${qs ? `?${qs}` : ''}`, { method: 'GET' });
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
