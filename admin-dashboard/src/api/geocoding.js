import apiClient from './client';

/**
 * Forward geocoding: translates physical address or landmark into [lat, lng].
 * @param {string} address - Physical address string
 * @param {string} [district] - Optional region / district context
 * @returns {Promise<{success: boolean, data: {lat: number, lng: number, displayName: string, source: string}}>}
 */
export async function geocodeAddress(address, district = '') {
  if (!address || !address.trim()) {
    throw new Error('Please enter an address to calculate location.');
  }
  const params = new URLSearchParams({
    address: address.trim()
  });
  if (district && district.trim()) {
    params.set('district', district.trim());
  }
  return apiClient(`/geocoding/forward?${params.toString()}`);
}

/**
 * Reverse geocoding: translates [lat, lng] into a formatted address string.
 * @param {number} lat - Latitude
 * @param {number} lng - Longitude
 * @returns {Promise<{success: boolean, data: {displayName: string}}>}
 */
export async function reverseGeocode(lat, lng) {
  const params = new URLSearchParams({
    lat: String(lat),
    lng: String(lng)
  });
  return apiClient(`/geocoding/reverse?${params.toString()}`);
}
