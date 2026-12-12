import apiClient from './client';

/**
 * Retrieves the authenticated shop manager's complete shop profile.
 * @returns {Promise<{ success: boolean, data: object }>}
 */
export async function getMyShopProfile() {
  return apiClient('/shops/manage/my-shop', { method: 'GET' });
}

/**
 * Updates permitted store operational settings.
 * @param {object} settingsData - { name, phone, address, description, logo, operatingHours }
 * @returns {Promise<{ success: boolean, message: string, data: object }>}
 */
export async function updateShopSettings(settingsData) {
  return apiClient('/shops/manage/settings', {
    method: 'PATCH',
    body: JSON.stringify(settingsData)
  });
}

/**
 * Toggles whether the shop is currently accepting customer orders.
 * @param {boolean} isAcceptingOrders
 * @returns {Promise<{ success: boolean, message: string, data: object }>}
 */
export async function updateShopOperatingStatus(isAcceptingOrders) {
  return apiClient('/shops/manage/status', {
    method: 'PATCH',
    body: JSON.stringify({ isAcceptingOrders })
  });
}

/**
 * Retrieves comprehensive operational telemetry, slip pipeline,
 * and business financial summary strictly scoped to the manager's shop.
 * @param {string} [range='7d'] - 'today' | '7d' | '30d' | 'all'
 * @returns {Promise<{ success: boolean, data: object }>}
 */
export async function getShopOverviewMetrics(range = '7d') {
  return apiClient(`/shops/manage/overview?range=${encodeURIComponent(range)}`, { method: 'GET' });
}

// ============================================================================
// LOCATION & MULTI-SHOP MANAGEMENT (1 Location = 1 Location Manager Architecture)
// ============================================================================

/**
 * Retrieves the Location Manager's assigned town profile, coordinates, and aggregate metrics.
 */
export async function getLocationTown() {
  return apiClient('/shops/manage/my-town', { method: 'GET' });
}

/**
 * Retrieves all shops belonging to the Location Manager's town.
 */
export async function getLocationShops() {
  return apiClient('/shops/manage/shops', { method: 'GET' });
}

/**
 * Uploads a real shop storefront photo to Cloudinary via backend.
 * @param {File} file
 */
export async function uploadShopImage(file) {
  const formData = new FormData();
  formData.append('image', file);
  return apiClient('/uploads/shop', {
    method: 'POST',
    body: formData
  });
}

/**
 * Location Manager provisions a new shop in their town.
 */
export async function createLocationShop(data) {
  return apiClient('/shops/manage/shops', {
    method: 'POST',
    body: JSON.stringify(data)
  });
}

/**
 * Location Manager updates any shop in their town.
 */
export async function updateLocationShop(shopId, data) {
  return apiClient(`/shops/manage/shops/${shopId}`, {
    method: 'PATCH',
    body: JSON.stringify(data)
  });
}

/**
 * Location Manager deactivates a shop in their town.
 */
export async function deleteLocationShop(shopId) {
  return apiClient(`/shops/manage/shops/${shopId}`, {
    method: 'DELETE'
  });
}
