import apiClient from './client';

/**
 * Retrieves shopping slips for the merchant shop manager or super admin.
 *
 * @param {object} params
 * @param {string} [params.status] - Filter by slip status ('submitted', 'reviewing', 'quoted', 'accepted', 'rejected', 'converted')
 * @param {string} [params.search] - Search by customer name, phone, or slip ID
 * @param {string} [params.shopId] - Optional shopId (Super Admin only)
 * @returns {Promise<{ success: boolean, data: Array, summary: object }>}
 */
export async function getShopSlips({ status = '', search = '', shopId = '' } = {}) {
  const query = new URLSearchParams();
  if (status && status !== 'all') query.set('status', status);
  if (search && search.trim()) query.set('search', search.trim());
  if (shopId) query.set('shopId', shopId);

  const endpoint = `/slips${query.toString() ? `?${query.toString()}` : ''}`;
  return apiClient(endpoint, { method: 'GET' });
}

/**
 * Retrieves a single shopping slip by ID.
 *
 * @param {string} id
 * @returns {Promise<object>}
 */
export async function getSlipById(id) {
  if (!id) throw new Error('Slip ID is required.');
  return apiClient(`/slips/${id}`, { method: 'GET' });
}

/**
 * Submits an itemized quotation for a shopping slip.
 *
 * @param {string} id - Slip ID
 * @param {object} payload - { quotedItems: Array<{ name, price, quantity, unit, product }>, operatorNotes: string }
 * @returns {Promise<{ success: boolean, message: string, data: object }>}
 */
export async function submitSlipQuotation(id, { quotedItems = [], operatorNotes = '' } = {}) {
  if (!id) throw new Error('Slip ID is required.');
  if (!Array.isArray(quotedItems) || quotedItems.length === 0) {
    throw new Error('At least one quoted product item is required.');
  }

  return apiClient(`/slips/${id}/quote`, {
    method: 'PATCH',
    body: JSON.stringify({ quotedItems, operatorNotes })
  });
}

/**
 * Confirms a shopping slip directly into a live confirmed Order (no OCR needed).
 */
export async function confirmSlipOrder(id, { itemsTotal = 0, itemsSummary = '', operatorNotes = '' } = {}) {
  if (!id) throw new Error('Slip ID is required.');
  return apiClient(`/slips/${id}/confirm`, {
    method: 'POST',
    body: JSON.stringify({ itemsTotal, itemsSummary, operatorNotes })
  });
}

/**
 * Cancels / declines a shopping slip.
 */
export async function cancelSlipOrder(id, reason = '') {
  if (!id) throw new Error('Slip ID is required.');
  return apiClient(`/slips/${id}/cancel`, {
    method: 'PATCH',
    body: JSON.stringify({ reason })
  });
}
