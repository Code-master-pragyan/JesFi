/**
 * Geospatial Utilities for JesFi Multi-Store Hyperlocal Architecture
 */

/**
 * Validates whether latitude and longitude are valid decimal coordinates.
 * @param {any} lat 
 * @param {any} lng 
 * @returns {boolean}
 */
function isValidCoordinate(lat, lng) {
  if (lat === undefined || lat === null || lng === undefined || lng === null) {
    return false;
  }
  const numLat = Number(lat);
  const numLng = Number(lng);
  return (
    Number.isFinite(numLat) &&
    Number.isFinite(numLng) &&
    numLat >= -90 &&
    numLat <= 90 &&
    numLng >= -180 &&
    numLng <= 180
  );
}

/**
 * Calculates the great-circle distance between two coordinate pairs using the Haversine formula.
 * @param {number} lat1 Latitude of point 1
 * @param {number} lon1 Longitude of point 1
 * @param {number} lat2 Latitude of point 2
 * @param {number} lon2 Longitude of point 2
 * @returns {number} Distance in kilometers, rounded to 2 decimal places.
 */
function calculateDistanceKm(lat1, lon1, lat2, lon2) {
  const R = 6371; // Earth's mean radius in kilometers
  const dLat = (Number(lat2) - Number(lat1)) * Math.PI / 180;
  const dLon = (Number(lon2) - Number(lon1)) * Math.PI / 180;
  const radLat1 = Number(lat1) * Math.PI / 180;
  const radLat2 = Number(lat2) * Math.PI / 180;

  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(radLat1) * Math.cos(radLat2) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  const d = R * c;

  return Math.round(d * 100) / 100;
}

module.exports = {
  isValidCoordinate,
  calculateDistanceKm
};

