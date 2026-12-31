const https = require('https');
const http = require('http');

/**
 * Known coordinate fallbacks for major Darrang, Kamrup/Guwahati, and Assam regional commercial hubs
 */
const FALLBACK_TOWNS = {
  // Darrang District, Assam, India - Key Towns & Commercial Hubs
  darrang: { lat: 26.4385, lng: 92.0354, name: 'Darrang District Center, Assam, India' },
  darang: { lat: 26.4385, lng: 92.0354, name: 'Darrang District Center, Assam, India' },
  mangaldai: { lat: 26.4385, lng: 92.0354, name: 'Mangaldai, Darrang, Assam, India' },
  mangaldoi: { lat: 26.4385, lng: 92.0354, name: 'Mangaldoi, Darrang, Assam, India' },
  bhebarghat: { lat: 26.4380, lng: 92.0300, name: 'Bhebarghat, Mangaldai, Darrang, Assam' },
  'civil hospital': { lat: 26.4377, lng: 92.0365, name: 'Civil Hospital, Mangaldai, Darrang, Assam' },
  'hospital': { lat: 26.4377, lng: 92.0365, name: 'Civil Hospital, Mangaldai, Darrang, Assam' },
  'gandhi maidan': { lat: 26.4437, lng: 92.0373, name: 'Gandhi Maidan / Stadium, Mangaldai, Darrang, Assam' },
  kharupetia: { lat: 26.5186, lng: 92.1386, name: 'Kharupetia, Darrang, Assam, India' },
  sipajhar: { lat: 26.3186, lng: 91.8614, name: 'Sipajhar, Darrang, Assam, India' },
  dalgaon: { lat: 26.5408, lng: 92.2224, name: 'Dalgaon, Darrang, Assam, India' },
  dhula: { lat: 26.4886, lng: 92.0928, name: 'Dhula, Darrang, Assam, India' },
  deomornoi: { lat: 26.4976, lng: 91.9223, name: 'Deomornoi, Darrang, Assam, India' },
  duni: { lat: 26.4605, lng: 91.8284, name: 'Duni, Darrang, Assam, India' },
  kurua: { lat: 26.2376, lng: 91.8206, name: 'Kurua, Darrang, Assam, India' },
  kalaigaon: { lat: 26.6007, lng: 91.9579, name: 'Kalaigaon, Assam, India' },
  patharighat: { lat: 26.3980, lng: 91.8700, name: 'Patharighat, Darrang, Assam, India' },
  patharughat: { lat: 26.3980, lng: 91.8700, name: 'Patharughat, Darrang, Assam, India' },
  tangla: { lat: 26.6572, lng: 91.9052, name: 'Tangla, Assam, India' },
  dumunichowki: { lat: 26.2900, lng: 91.8300, name: 'Dumunichowki, Darrang, Assam, India' },
  bechimari: { lat: 26.5020, lng: 92.2540, name: 'Bechimari, Darrang, Assam, India' },
  byaspara: { lat: 26.3300, lng: 91.8800, name: 'Byaspara, Darrang, Assam, India' },

  // Kamrup Metropolitan & Guwahati Commercial Hubs
  guwahati: { lat: 26.1445, lng: 91.7362, name: 'Guwahati, Assam, India' },
  'kamrup metropolitan': { lat: 26.1445, lng: 91.7362, name: 'Kamrup Metropolitan, Assam, India' },
  'kamrup metro': { lat: 26.1445, lng: 91.7362, name: 'Kamrup Metropolitan, Assam, India' },
  kamrup: { lat: 26.1850, lng: 91.7500, name: 'Kamrup District, Assam, India' },
  dispur: { lat: 26.1433, lng: 91.7898, name: 'Dispur, Guwahati, Assam, India' },
  narengi: { lat: 26.1811, lng: 91.8322, name: 'Narengi, Guwahati, Kamrup Metropolitan, Assam' },
  narangi: { lat: 26.1811, lng: 91.8322, name: 'Narangi, Guwahati, Kamrup Metropolitan, Assam' },
  'narengi tiniali': { lat: 26.1811, lng: 91.8322, name: 'Narengi Tiniali, Guwahati, Kamrup Metropolitan, Assam' },
  'narangi tiniali': { lat: 26.1811, lng: 91.8322, name: 'Narangi Tiniali, Guwahati, Kamrup Metropolitan, Assam' },
  'narengi tinali': { lat: 26.1811, lng: 91.8322, name: 'Narengi Tinali, Guwahati, Kamrup Metropolitan, Assam' },
  'narangi tinali': { lat: 26.1811, lng: 91.8322, name: 'Narangi Tinali, Guwahati, Kamrup Metropolitan, Assam' },
  chandmari: { lat: 26.1887, lng: 91.7770, name: 'Chandmari, Guwahati, Assam, India' },
  'paltan bazaar': { lat: 26.1805, lng: 91.7539, name: 'Paltan Bazaar, Guwahati, Assam, India' },
  'pan bazaar': { lat: 26.1874, lng: 91.7458, name: 'Pan Bazaar, Guwahati, Assam, India' },
  'fancy bazaar': { lat: 26.1850, lng: 91.7390, name: 'Fancy Bazaar, Guwahati, Assam, India' },
  ganeshguri: { lat: 26.1524, lng: 91.7876, name: 'Ganeshguri, Guwahati, Assam, India' },
  'six mile': { lat: 26.1360, lng: 91.8080, name: 'Six Mile, Guwahati, Assam, India' },
  beltola: { lat: 26.1265, lng: 91.7928, name: 'Beltola, Guwahati, Assam, India' },
  maligaon: { lat: 26.1557, lng: 91.6967, name: 'Maligaon, Guwahati, Assam, India' },
  jalukbari: { lat: 26.1465, lng: 91.6625, name: 'Jalukbari, Guwahati, Assam, India' },
  noonmati: { lat: 26.1956, lng: 91.8080, name: 'Noonmati, Guwahati, Assam, India' },
  khanapara: { lat: 26.1158, lng: 91.8214, name: 'Khanapara, Guwahati, Assam, India' },
  lokhra: { lat: 26.1120, lng: 91.7370, name: 'Lokhra, Guwahati, Assam, India' },
  borjhar: { lat: 26.1061, lng: 91.5859, name: 'Borjhar / Airport, Guwahati, Assam, India' },
  silpukhuri: { lat: 26.1880, lng: 91.7650, name: 'Silpukhuri, Guwahati, Assam, India' },
  ulubari: { lat: 26.1720, lng: 91.7580, name: 'Ulubari, Guwahati, Assam, India' },
  hatigaon: { lat: 26.1380, lng: 91.7860, name: 'Hatigaon, Guwahati, Assam, India' },
  kahilipara: { lat: 26.1420, lng: 91.7600, name: 'Kahilipara, Guwahati, Assam, India' },
  lalganesh: { lat: 26.1390, lng: 91.7320, name: 'Lalganesh, Guwahati, Assam, India' },

  // Other Major Assam Regional District Centers
  tezpur: { lat: 26.6528, lng: 92.7926, name: 'Tezpur, Sonitpur, Assam, India' },
  sonitpur: { lat: 26.6528, lng: 92.7926, name: 'Sonitpur District, Assam, India' },
  nagaon: { lat: 26.3468, lng: 92.6840, name: 'Nagaon, Assam, India' },
  morigaon: { lat: 26.2570, lng: 92.3420, name: 'Morigaon, Assam, India' },
  nalbari: { lat: 26.4440, lng: 91.4420, name: 'Nalbari, Assam, India' },
  barpeta: { lat: 26.3210, lng: 91.0060, name: 'Barpeta, Assam, India' },
  bongaigaon: { lat: 26.5000, lng: 90.5500, name: 'Bongaigaon, Assam, India' },
  goalpara: { lat: 26.1750, lng: 90.6250, name: 'Goalpara, Assam, India' },
  dhubri: { lat: 26.0200, lng: 89.9800, name: 'Dhubri, Assam, India' },
  dibrugarh: { lat: 27.4728, lng: 94.9120, name: 'Dibrugarh, Assam, India' },
  jorhat: { lat: 26.7509, lng: 94.2037, name: 'Jorhat, Assam, India' },
  sivasagar: { lat: 26.9840, lng: 94.6380, name: 'Sivasagar, Assam, India' },
  tinsukia: { lat: 27.4922, lng: 95.3468, name: 'Tinsukia, Assam, India' },
  silchar: { lat: 24.8333, lng: 92.7789, name: 'Silchar, Cachar, Assam, India' },
  cachar: { lat: 24.8333, lng: 92.7789, name: 'Cachar District, Assam, India' },

  // PIN Codes in Darrang & Kamrup
  '784125': { lat: 26.4384, lng: 92.0298, name: 'PIN 784125 (Mangaldai, Darrang, Assam)' },
  '784115': { lat: 26.4010, lng: 91.9196, name: 'PIN 784115 (Sipajhar, Darrang, Assam)' },
  '784145': { lat: 26.5408, lng: 92.2224, name: 'PIN 784145 (Dalgaon, Darrang, Assam)' },
  '784114': { lat: 26.5186, lng: 92.1386, name: 'PIN 784114 (Kharupetia, Darrang, Assam)' },
  '781005': { lat: 26.1821, lng: 91.8334, name: 'PIN 781005 (Narangi / Narengi, Guwahati, Assam)' },
  '781026': { lat: 26.1811, lng: 91.8322, name: 'PIN 781026 (Narengi / Birkuchi, Guwahati, Assam)' },
  '781001': { lat: 26.1805, lng: 91.7539, name: 'PIN 781001 (Pan Bazaar, Guwahati, Assam)' },
  '781006': { lat: 26.1433, lng: 91.7898, name: 'PIN 781006 (Dispur, Guwahati, Assam)' },

  // Secondary regional fallbacks
  kozhikode: { lat: 11.2588, lng: 75.7804, name: 'Kozhikode City Center, Kerala' },
  calicut: { lat: 11.2588, lng: 75.7804, name: 'Calicut Center, Kerala' },
  feroke: { lat: 11.1667, lng: 75.8333, name: 'Feroke, Kozhikode, Kerala' },
  vadakara: { lat: 11.6083, lng: 75.5917, name: 'Vadakara, Kozhikode, Kerala' }
};

/**
 * Performs HTTP/HTTPS request with timeout and custom headers
 */
function requestJson(url, options = {}) {
  return new Promise((resolve, reject) => {
    const parsedUrl = new URL(url);
    const lib = parsedUrl.protocol === 'https:' ? https : http;

    const reqOptions = {
      method: options.method || 'GET',
      headers: {
        'User-Agent': 'JesFi-Delivery-Platform/1.0 (contact@jesfi.local)',
        Accept: 'application/json',
        ...(options.headers || {})
      },
      timeout: options.timeout || 6000
    };

    const req = lib.request(url, reqOptions, (res) => {
      let data = '';
      res.on('data', (chunk) => {
        data += chunk;
      });
      res.on('end', () => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          try {
            const parsed = JSON.parse(data);
            resolve(parsed);
          } catch (e) {
            reject(new Error(`Failed to parse JSON response: ${e.message}`));
          }
        } else {
          reject(new Error(`HTTP ${res.statusCode}: ${data.substring(0, 200)}`));
        }
      });
    });

    req.on('timeout', () => {
      req.destroy();
      reject(new Error('Geocoding request timed out'));
    });

    req.on('error', (err) => {
      reject(err);
    });

    if (options.body) {
      req.write(typeof options.body === 'string' ? options.body : JSON.stringify(options.body));
    }
    req.end();
  });
}

/**
 * Queries OpenStreetMap Nominatim for a single query string.
 */
async function queryNominatim(queryStr) {
  try {
    const nominatimUrl = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(queryStr)}&format=json&limit=1&addressdetails=1`;
    const results = await requestJson(nominatimUrl, { timeout: 4500 });
    if (Array.isArray(results) && results.length > 0 && results[0].lat && results[0].lon) {
      const lat = parseFloat(results[0].lat);
      const lng = parseFloat(results[0].lon);
      if (Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
        return {
          success: true,
          lat,
          lng,
          displayName: results[0].display_name || queryStr,
          addressComponents: results[0].address || {},
          source: 'nominatim'
        };
      }
    }
  } catch (err) {
    // Silently continue to next search candidate
  }
  return null;
}

/**
 * Geocodes a free-form address string into geographical coordinates [lat, lng].
 *
 * Uses Multi-Tier Progressive Geocoding:
 *   1. Direct search with regional Assam context (avoids over-constraining OSM administrative tree)
 *   2. Search with explicit district and state
 *   3. Stripped search removing noise words (Shop No, Near, Opposite, Ward No)
 *   4. Town/locality segment fallback
 *   5. Intelligent Darrang Landmark & POI dictionary matching
 *   6. District center calibration
 *
 * @param {string} address - Physical address or landmark name
 * @param {string} district - District or region context (default: 'Darrang')
 * @returns {Promise<{success: boolean, lat: number, lng: number, displayName: string, source: string}>}
 */
const GEO_CACHE_TTL_MS = 15 * 60 * 1000;
const GEO_MAX_CACHE_ENTRIES = 400;
const geocodeCache = new Map();

function getCachedGeo(key) {
  const entry = geocodeCache.get(key);
  if (entry && Date.now() - entry.at < GEO_CACHE_TTL_MS) {
    return entry.value;
  }
  if (entry) geocodeCache.delete(key);
  return null;
}

function setCachedGeo(key, value) {
  if (geocodeCache.has(key)) geocodeCache.delete(key);
  geocodeCache.set(key, { value, at: Date.now() });
  while (geocodeCache.size > GEO_MAX_CACHE_ENTRIES) {
    const oldest = geocodeCache.keys().next().value;
    if (oldest === undefined) break;
    geocodeCache.delete(oldest);
  }
}

async function geocodeAddress(address, district = '') {
  if (!address || typeof address !== 'string' || !address.trim()) {
    throw new Error('Address string is required for geocoding.');
  }

  const cleanAddress = address.trim();
  const cleanDistrict = (district || '').trim();
  const cacheKey = `fwd:${cleanAddress.toLowerCase()}|${cleanDistrict.toLowerCase()}`;
  const cached = getCachedGeo(cacheKey);
  if (cached) return cached;
  const lower = cleanAddress.toLowerCase();

  // 1. Progressive Multi-Tier OpenStreetMap Querying
  const searchCandidates = [];
  const addCandidate = (q) => {
    if (q && q.length > 2 && !searchCandidates.includes(q)) {
      searchCandidates.push(q);
    }
  };

  // Junction suffix stripping: tiniali, tinali, chariali, charali, chowk, point, market, etc.
  const strippedJunction = cleanAddress
    .replace(/\b(tiniali|tinali|tin\s*ali|chariali|charali|char\s*ali|chowk|chawk|point|more|morh|crossing|intersection|bazar|bazaar|market|daily\s*market|sub\s*market)\b/gi, '')
    .replace(/[,\s]+/g, ' ')
    .trim();

  // Strip Indian address noise prefixes (Shop No, Plot, Ward No, Near, Opp, Behind)
  const strippedNoise = (strippedJunction || cleanAddress)
    .replace(/\b(shop|shop\s*no\.?|plot|ward|ward\s*no\.?|room|floor|near|opp\.?|opposite|behind|beside)\s*[\w\d\-\/]+/gi, '')
    .replace(/[,\s]+/g, ' ')
    .trim();

  // Candidate A: Clean address with Assam, India
  if (!lower.includes('assam') && !lower.includes('india')) {
    addCandidate(`${cleanAddress}, Assam, India`);
  } else {
    addCandidate(cleanAddress);
  }

  // Candidate B: Stripped junction (e.g. "Narengi, Assam, India")
  if (strippedJunction && strippedJunction !== cleanAddress) {
    if (!strippedJunction.toLowerCase().includes('assam')) {
      addCandidate(`${strippedJunction}, Assam, India`);
    } else {
      addCandidate(strippedJunction);
    }
  }

  // Candidate C: Phonetic / Spelling variants (Narengi <-> Narangi)
  if (/narengi/i.test(cleanAddress)) {
    const narangi = cleanAddress.replace(/narengi/gi, 'Narangi');
    addCandidate(narangi.includes('assam') ? narangi : `${narangi}, Assam, India`);
    const narangiBase = strippedJunction ? strippedJunction.replace(/narengi/gi, 'Narangi') : 'Narangi';
    addCandidate(narangiBase.includes('assam') ? narangiBase : `${narangiBase}, Assam, India`);
  } else if (/narangi/i.test(cleanAddress)) {
    const narengi = cleanAddress.replace(/narangi/gi, 'Narengi');
    addCandidate(narengi.includes('assam') ? narengi : `${narengi}, Assam, India`);
    const narengiBase = strippedJunction ? strippedJunction.replace(/narangi/gi, 'Narengi') : 'Narengi';
    addCandidate(narengiBase.includes('assam') ? narengiBase : `${narengiBase}, Assam, India`);
  }

  // Candidate D: Clean address or stripped junction with District context
  if (cleanDistrict && !lower.includes(cleanDistrict.toLowerCase())) {
    addCandidate(`${cleanAddress}, ${cleanDistrict}, Assam, India`);
    if (strippedJunction && strippedJunction !== cleanAddress) {
      addCandidate(`${strippedJunction}, ${cleanDistrict}, Assam, India`);
    }
  }

  // Candidate E: Stripped noise prefixes
  if (strippedNoise && strippedNoise !== cleanAddress && strippedNoise !== strippedJunction) {
    if (!strippedNoise.toLowerCase().includes('assam')) {
      addCandidate(`${strippedNoise}, Assam, India`);
    } else {
      addCandidate(strippedNoise);
    }
  }

  // Candidate F: If comma-separated, try the primary locality/town portion
  const parts = cleanAddress.split(',').map(s => s.trim()).filter(Boolean);
  if (parts.length > 1) {
    const lastPart = parts[parts.length - 1];
    if (lastPart.length > 2 && !lastPart.toLowerCase().includes('assam')) {
      addCandidate(`${lastPart}, Assam, India`);
    }
  }

  for (const q of searchCandidates.slice(0, 3)) {
    const geo = await queryNominatim(q);
    if (geo) {
      setCachedGeo(cacheKey, geo);
      return geo;
    }
  }

  // 2. Intelligent Landmark Matching from known regional index (sorted longest key first)
  const queryLower = cleanAddress.toLowerCase();
  const sortedKeys = Object.keys(FALLBACK_TOWNS).sort((a, b) => b.length - a.length);
  for (const key of sortedKeys) {
    if (queryLower.includes(key)) {
      const hub = FALLBACK_TOWNS[key];
      return {
        success: true,
        lat: hub.lat,
        lng: hub.lng,
        displayName: `${cleanAddress} (${hub.name})`,
        source: 'regional_index'
      };
    }
  }

  // Also check stripped junction in fallback index
  if (strippedJunction) {
    const strippedLower = strippedJunction.toLowerCase();
    for (const key of sortedKeys) {
      if (strippedLower.includes(key) || key.includes(strippedLower)) {
        const hub = FALLBACK_TOWNS[key];
        return {
          success: true,
          lat: hub.lat,
          lng: hub.lng,
          displayName: `${cleanAddress} (${hub.name})`,
          source: 'regional_index'
        };
      }
    }
  }

  // 3. Smart District Center Fallback
  const districtKey = cleanDistrict.toLowerCase();
  let fallbackHub = districtKey ? FALLBACK_TOWNS[districtKey] : null;
  if (!fallbackHub && districtKey) {
    for (const [key, hub] of Object.entries(FALLBACK_TOWNS)) {
      if (districtKey.includes(key) || key.includes(districtKey)) {
        fallbackHub = hub;
        break;
      }
    }
  }

  // Fallback priority: Matched District -> Address locality -> Guwahati / Assam center -> Darrang default
  if (!fallbackHub) {
    if (
      districtKey.includes('kamrup') ||
      districtKey.includes('guwahati') ||
      districtKey.includes('dispur') ||
      lower.includes('kamrup') ||
      lower.includes('guwahati') ||
      lower.includes('narengi') ||
      lower.includes('narangi') ||
      lower.includes('dispur')
    ) {
      fallbackHub = FALLBACK_TOWNS['narengi tiniali'] || FALLBACK_TOWNS.guwahati;
    } else {
      fallbackHub = cleanDistrict ? (FALLBACK_TOWNS.darrang || { lat: 26.4385, lng: 92.0354, name: 'Darrang District Center, Assam' }) : (FALLBACK_TOWNS.guwahati || FALLBACK_TOWNS.darrang);
    }
  }

  const regionLabel = cleanDistrict ? `${cleanDistrict}, Assam` : 'Assam';
  return {
    success: true,
    lat: fallbackHub.lat,
    lng: fallbackHub.lng,
    displayName: `${cleanAddress}, ${regionLabel} (Calibrated to Regional Center)`,
    source: 'district_fallback'
  };
}

/**
 * Reverse geocodes coordinates [lat, lng] into a human-readable address.
 */
async function reverseGeocode(lat, lng) {
  const numLat = parseFloat(lat);
  const numLng = parseFloat(lng);

  if (!Number.isFinite(numLat) || !Number.isFinite(numLng)) {
    throw new Error('Valid latitude and longitude are required for reverse geocoding.');
  }

  try {
    const url = `https://nominatim.openstreetmap.org/reverse?lat=${numLat}&lon=${numLng}&format=json`;
    const result = await requestJson(url, { timeout: 5000 });

    if (result && result.display_name) {
      return {
        success: true,
        displayName: result.display_name,
        addressComponents: result.address || {},
        source: 'nominatim'
      };
    }
  } catch (err) {
    console.warn(`[Geocoding] Reverse query failed for ${lat}, ${lng}: ${err.message}`);
  }

  return {
    success: true,
    displayName: `${numLat.toFixed(4)}, ${numLng.toFixed(4)}, Darrang District, Assam, India`,
    source: 'coordinate_string'
  };
}

module.exports = {
  geocodeAddress,
  reverseGeocode,
  FALLBACK_TOWNS
};
