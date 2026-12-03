import apiClient from './client';

/**
 * Retrieves the merchant's scoped products including unavailable and out-of-stock items,
 * along with inventory summary metrics and pagination.
 *
 * @param {object} params - { search, category, status, sort, page, limit }
 * @returns {Promise<{ success: boolean, data: Array, summary: object, pagination: object }>}
 */
export async function getMerchantProducts(params = {}) {
  const query = new URLSearchParams();
  if (params.search) query.append('search', params.search);
  if (params.category && params.category !== 'All') query.append('category', params.category);
  if (params.status && params.status !== 'all') query.append('status', params.status);
  if (params.shopId && params.shopId !== 'all') query.append('shopId', params.shopId);
  if (params.sort) query.append('sort', params.sort);
  if (params.page) query.append('page', params.page);
  if (params.limit) query.append('limit', params.limit);

  const queryString = query.toString();
  return apiClient(`/products/merchant${queryString ? `?${queryString}` : ''}`);
}

/**
 * Retrieves available product categories.
 * @param {string} [shopId]
 * @returns {Promise<{ success: boolean, data: string[] }>}
 */
export async function getProductCategories(shopId) {
  const query = shopId ? `?shopId=${shopId}` : '';
  return apiClient(`/products/categories${query}`);
}

/**
 * Creates a new product for the authenticated shop manager's shop.
 * @param {object} productData
 * @returns {Promise<{ success: boolean, data: object }>}
 */
export async function createProduct(productData) {
  return apiClient('/products', {
    method: 'POST',
    body: JSON.stringify(productData)
  });
}

/**
 * Updates an existing product owned by the authenticated shop manager.
 * @param {string} id
 * @param {object} productData
 * @returns {Promise<{ success: boolean, data: object }>}
 */
export async function updateProduct(id, productData) {
  return apiClient(`/products/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(productData)
  });
}

/**
 * Deletes a product owned by the authenticated shop manager.
 * @param {string} id
 * @returns {Promise<{ success: boolean, message: string }>}
 */
export async function deleteProduct(id) {
  return apiClient(`/products/${id}`, {
    method: 'DELETE'
  });
}

/**
 * Uploads a product photo to Cloudinary via backend.
 * @param {File} file
 * @param {string} [shopId]
 * @returns {Promise<{ secure_url: string, public_id: string, format: string, bytes: number }>}
 */
export async function uploadProductImage(file, shopId) {
  const formData = new FormData();
  formData.append('image', file);
  if (shopId) {
    formData.append('shopId', shopId);
  }

  return apiClient('/uploads/product', {
    method: 'POST',
    body: formData
  });
}
