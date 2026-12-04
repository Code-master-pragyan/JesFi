/**
 * JesFi Stage 6.2.7D — Geographic and Polyline Utilities
 */

/**
 * Decodes Mappls road route encoded polyline string (5 decimals)
 * into GeoJSON LineString coordinates [[lng, lat], ...]
 */
export function decodePolyline(encoded?: string | null): [number, number][] {
  if (!encoded || typeof encoded !== 'string') return [];
  const coordinates: [number, number][] = [];
  let index = 0;
  const len = encoded.length;
  let lat = 0;
  let lng = 0;

  while (index < len) {
    let b: number;
    let shift = 0;
    let result = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    const dlat = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
    lat += dlat;

    shift = 0;
    result = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    const dlng = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
    lng += dlng;

    // GeoJSON coordinate order: [longitude, latitude]
    coordinates.push([lng / 1e5, lat / 1e5]);
  }

  return coordinates;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { decodePolyline };
}
