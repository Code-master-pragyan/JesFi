import { apiClient } from './client';

/**
 * Super Admin API Service
 * Interacts with backend /api/admin endpoints strictly guarded for super_admin.
 */

// Helper to serialize query params safely
function buildQueryString(params = {}) {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([key, val]) => {
    if (val !== undefined && val !== null && val !== '') {
      query.append(key, val);
    }
  });
  const qs = query.toString();
  return qs ? `?${qs}` : '';
}

// ============================================================================
// 1. DASHBOARD & ANALYTICS
// ============================================================================

export async function getAdminDashboard() {
  return apiClient('/admin/dashboard');
}

export async function getAnalyticsOverview() {
  return apiClient('/admin/analytics/overview');
}

export async function getAnalyticsRevenue(params = {}) {
  return apiClient(`/admin/analytics/revenue${buildQueryString(params)}`);
}

export async function getAnalyticsTowns() {
  return apiClient('/admin/analytics/towns');
}

export async function getAnalyticsShops(params = {}) {
  return apiClient(`/admin/analytics/shops${buildQueryString(params)}`);
}

export async function getAnalyticsRiders(params = {}) {
  return apiClient(`/admin/analytics/riders${buildQueryString(params)}`);
}

// ============================================================================
// 2. TOWN MANAGEMENT
// ============================================================================

export async function getAdminTowns(params = {}) {
  return apiClient(`/admin/towns${buildQueryString(params)}`);
}

export async function getAdminTownDetails(townId) {
  return apiClient(`/admin/towns/${townId}`);
}

export async function createAdminTown(data) {
  return apiClient('/admin/towns', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function updateAdminTown(townId, data) {
  return apiClient(`/admin/towns/${townId}`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  });
}

export async function toggleAdminTownStatus(townId, isActive) {
  return apiClient(`/admin/towns/${townId}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ isActive }),
  });
}

// ============================================================================
// 3. SHOP MANAGEMENT
// ============================================================================

export async function getAdminShops(params = {}) {
  return apiClient(`/admin/shops${buildQueryString(params)}`);
}

export async function getAdminShopDetails(shopId) {
  return apiClient(`/admin/shops/${shopId}`);
}

export async function createAdminShop(data) {
  return apiClient('/admin/shops', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function updateAdminShop(shopId, data) {
  return apiClient(`/admin/shops/${shopId}`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  });
}

export async function toggleAdminShopStatus(shopId, isActive) {
  return apiClient(`/admin/shops/${shopId}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ isActive }),
  });
}

export async function assignAdminShopManager(shopId, managerId) {
  return apiClient(`/admin/shops/${shopId}/manager`, {
    method: 'PATCH',
    body: JSON.stringify({ managerId }),
  });
}

// ============================================================================
// 4. RIDER & USER MANAGEMENT
// ============================================================================

export async function getAdminRiders(params = {}) {
  return apiClient(`/admin/riders${buildQueryString(params)}`);
}

export async function createAdminRider(data) {
  return apiClient('/admin/riders', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function updateAdminRider(riderId, data) {
  return apiClient(`/admin/riders/${riderId}`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  });
}

export async function toggleAdminRiderStatus(riderId, isActive) {
  return apiClient(`/admin/riders/${riderId}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ isActive }),
  });
}

export async function deleteAdminRider(riderId) {
  return apiClient(`/admin/riders/${riderId}`, {
    method: 'DELETE',
  });
}

export async function getAdminUsers(params = {}) {
  return apiClient(`/admin/users${buildQueryString(params)}`);
}

// ============================================================================
// 5. DISTRICT-WIDE ORDERS
// ============================================================================

export async function getAdminOrders(params = {}) {
  return apiClient(`/admin/orders${buildQueryString(params)}`);
}

export async function getAdminOrderDetails(orderId) {
  return apiClient(`/admin/orders/${orderId}`);
}

export async function confirmAdminOrder(orderId) {
  return apiClient(`/orders/${orderId}/confirm`, {
    method: 'PATCH',
  });
}

export async function cancelAdminOrder(orderId, cancellationReason = 'Cancelled by administrator') {
  return apiClient(`/orders/${orderId}/cancel`, {
    method: 'PATCH',
    body: JSON.stringify({ reason: cancellationReason }),
  });
}

export async function assignAdminOrderRider(orderId, riderId) {
  return apiClient(`/orders/${orderId}/assign-rider`, {
    method: 'PATCH',
    body: JSON.stringify({ riderId }),
  });
}

export async function prepareAdminOrder(orderId) {
  return apiClient(`/orders/${orderId}/preparing`, {
    method: 'PATCH',
  });
}

export async function readyAdminOrder(orderId) {
  return apiClient(`/orders/${orderId}/ready`, {
    method: 'PATCH',
  });
}

export async function getAdminSlips(params = {}) {
  return apiClient(`/slips${buildQueryString(params)}`);
}

// ============================================================================
// 6. COD RECONCILIATION & FINANCE
// ============================================================================

export async function getAdminCodReconciliation(params = {}) {
  return apiClient(`/admin/cod-reconciliation${buildQueryString(params)}`);
}

// ============================================================================
// 7. HOMEPAGE SHOWCASE BANNER MANAGEMENT
// ============================================================================

export async function getAdminShowcaseBanners() {
  return apiClient('/admin/homepage-showcase');
}

export async function createAdminShowcaseBanner(data) {
  const isFormData = typeof FormData !== 'undefined' && data instanceof FormData;
  return apiClient('/admin/homepage-showcase', {
    method: 'POST',
    body: isFormData ? data : JSON.stringify(data),
  });
}

export async function updateAdminShowcaseBanner(bannerId, data) {
  const isFormData = typeof FormData !== 'undefined' && data instanceof FormData;
  return apiClient(`/admin/homepage-showcase/${bannerId}`, {
    method: 'PUT',
    body: isFormData ? data : JSON.stringify(data),
  });
}

export async function toggleAdminShowcaseBannerStatus(bannerId, isActive) {
  return apiClient(`/admin/homepage-showcase/${bannerId}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ isActive }),
  });
}

export async function deleteAdminShowcaseBanner(bannerId) {
  return apiClient(`/admin/homepage-showcase/${bannerId}`, {
    method: 'DELETE',
  });
}

// ============================================================================
// 9. LOCATION MANAGERS (1 Location = 1 Location Manager Architecture)
// ============================================================================

export async function getLocationManagers(params = {}) {
  return apiClient(`/admin/managers${buildQueryString(params)}`);
}

export async function createLocationManager(data) {
  return apiClient('/admin/managers', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function updateLocationManager(managerId, data) {
  return apiClient(`/admin/managers/${managerId}`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  });
}

export async function toggleLocationManagerStatus(managerId, isActive) {
  return apiClient(`/admin/managers/${managerId}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ isActive }),
  });
}

export async function deleteLocationManager(managerId) {
  return apiClient(`/admin/managers/${managerId}`, {
    method: 'DELETE',
  });
}

/**
 * Rotates Super Admin password.
 * @param {{ currentPassword: string, newPassword: string, confirmPassword?: string }} data
 * @returns {Promise<{ success: boolean, message: string, passwordChangedAt?: string }>}
 */
export async function changeAdminPassword(data) {
  return apiClient('/admin/profile/password', {
    method: 'PUT',
    body: JSON.stringify(data)
  });
}

// ============================================================================
// 10. APP CELEBRATION MUSIC & AUDIO SETTINGS
// ============================================================================

/**
 * Retrieves the current order success celebration music.
 */
export async function getOrderSuccessSound() {
  return apiClient('/admin/settings/order-success-sound');
}

/**
 * Uploads a new order celebration audio file or sets audio URL.
 * @param {FormData|{ url: string, name?: string }} data
 */
export async function updateOrderSuccessSound(data) {
  const isFormData = typeof FormData !== 'undefined' && data instanceof FormData;
  return apiClient('/admin/settings/order-success-sound', {
    method: 'POST',
    body: isFormData ? data : JSON.stringify(data)
  });
}

/**
 * Toggles whether celebration music is enabled or disabled.
 */
export async function toggleOrderSuccessSound(enabled) {
  return apiClient('/admin/settings/order-success-sound/toggle', {
    method: 'PATCH',
    body: JSON.stringify({ enabled })
  });
}

/**
 * Resets the celebration music back to default track.
 */
export async function resetOrderSuccessSound() {
  return apiClient('/admin/settings/order-success-sound', {
    method: 'DELETE'
  });
}

// ============================================================================
// 11. PUSH NOTIFICATION BROADCASTS
// ============================================================================

export async function sendAdminBroadcastNotification(payload) {
  const isFormData = typeof FormData !== 'undefined' && payload instanceof FormData;
  return apiClient('/admin/notifications/broadcast', {
    method: 'POST',
    body: isFormData ? payload : JSON.stringify(payload)
  });
}

export async function getAdminBroadcastHistory(params = {}) {
  return apiClient(`/admin/notifications/broadcasts${buildQueryString(params)}`);
}

// ============================================================================
// 12. DELIVERY PRICING RATE (₹/km)
// ============================================================================

export async function getAdminDeliveryRate() {
  return apiClient('/admin/settings/delivery-rate');
}

// ============================================================================
// 13. COUPON CODES (SUPER ADMIN)
// ============================================================================

export async function getAdminCoupons() {
  return apiClient('/admin/coupons');
}

export async function createAdminCoupon(payload) {
  return apiClient('/admin/coupons', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

export async function deleteAdminCoupon(couponId) {
  return apiClient(`/admin/coupons/${couponId}`, {
    method: 'DELETE'
  });
}

export async function updateAdminDeliveryRate(ratePerKm) {
  return apiClient('/admin/settings/delivery-rate', {
    method: 'PUT',
    body: JSON.stringify({ ratePerKm })
  });
}

export async function getAdminCategoryDeliveryFees() {
  return apiClient('/admin/settings/category-delivery-fees');
}

export async function updateAdminCategoryDeliveryFees(fees) {
  return apiClient('/admin/settings/category-delivery-fees', {
    method: 'PUT',
    body: JSON.stringify({ fees })
  });
}
