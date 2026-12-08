import React, { useEffect, useRef, useState } from 'react';
import { Check, Crosshair, Layers, Loader2, MapPin, Search } from 'lucide-react';
import { geocodeAddress } from '../../api/geocoding';

// Central coordinates for Darrang District, Assam (Mangaldai hub)
const DARRANG_CENTER = { lat: 26.4425, lng: 92.0279 };

let googleMapsLoaderPromise = null;

function loadGoogleMapsScript(apiKey) {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Window is unavailable'));
  }
  if (window.google?.maps) {
    return Promise.resolve(window.google.maps);
  }
  if (googleMapsLoaderPromise) {
    return googleMapsLoaderPromise;
  }

  googleMapsLoaderPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector('script[data-jesfi-gmaps="true"]');
    if (existing) {
      existing.addEventListener('load', () => resolve(window.google?.maps));
      existing.addEventListener('error', () => reject(new Error('Failed to load Google Maps')));
      return;
    }

    const script = document.createElement('script');
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}&libraries=places`;
    script.async = true;
    script.defer = true;
    script.dataset.jesfiGmaps = 'true';
    script.onload = () => {
      if (window.google?.maps) {
        resolve(window.google.maps);
      } else {
        reject(new Error('Google Maps failed to initialize'));
      }
    };
    script.onerror = () => {
      googleMapsLoaderPromise = null;
      reject(new Error('Could not load Google Maps script. Check your API key & billing.'));
    };
    document.head.appendChild(script);
  });

  return googleMapsLoaderPromise;
}

function createRedPinSvgIcon(gmaps) {
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="38" height="46" viewBox="0 0 38 46">
      <path d="M19 2C9.6 2 2 9.6 2 19c0 12.2 15.2 24.1 16.1 24.8a1.5 1.5 0 0 0 1.8 0C20.8 43.1 36 31.2 36 19 36 9.6 28.4 2 19 2z" fill="#DC2626" stroke="#FFFFFF" stroke-width="2.5"/>
      <circle cx="19" cy="18.5" r="6.5" fill="#FFFFFF"/>
    </svg>
  `.trim();
  return {
    url: `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`,
    scaledSize: new gmaps.Size(38, 46),
    anchor: new gmaps.Point(19, 45),
  };
}

export default function ShopLocationPickerMap({
  lat,
  lng,
  fallbackCenter,
  onChange,
  heightClass = 'h-72',
  entityLabel = 'Location',
}) {
  const apiKey = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();
  const mapContainerRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const markerRef = useRef(null);
  const autocompleteServiceRef = useRef(null);
  const placesServiceRef = useRef(null);

  const parsedLat = Number(lat);
  const parsedLng = Number(lng);
  const hasSavedPin =
    lat !== '' &&
    lng !== '' &&
    Number.isFinite(parsedLat) &&
    Number.isFinite(parsedLng) &&
    !(parsedLat === 0 && parsedLng === 0);

  const initialLat = hasSavedPin
    ? parsedLat
    : Number.isFinite(Number(fallbackCenter?.lat))
    ? Number(fallbackCenter.lat)
    : DARRANG_CENTER.lat;
  const initialLng = hasSavedPin
    ? parsedLng
    : Number.isFinite(Number(fallbackCenter?.lng))
    ? Number(fallbackCenter.lng)
    : DARRANG_CENTER.lng;

  const [mapReady, setMapReady] = useState(false);
  const [mapLoadError, setMapLoadError] = useState('');
  const [mapType, setMapType] = useState('hybrid');
  const [locating, setLocating] = useState(false);
  const [gpsError, setGpsError] = useState('');

  // Pending red pin coordinates before clicking "Save Pin Location"
  const [pendingPin, setPendingPin] = useState({ lat: initialLat, lng: initialLng });
  const [hasUnsavedPin, setHasUnsavedPin] = useState(false);
  const [justSaved, setJustSaved] = useState(false);

  // Place search state (biased to Darrang, Assam)
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [suggestions, setSuggestions] = useState([]);
  const [searchError, setSearchError] = useState('');

  const moveRedPin = (nextLat, nextLng, zoomLevel) => {
    const rounded = {
      lat: Number(Number(nextLat).toFixed(6)),
      lng: Number(Number(nextLng).toFixed(6)),
    };
    setPendingPin(rounded);
    setHasUnsavedPin(true);
    setJustSaved(false);

    if (markerRef.current) {
      markerRef.current.setPosition(rounded);
    }
    if (mapInstanceRef.current) {
      mapInstanceRef.current.panTo(rounded);
      if (zoomLevel) {
        mapInstanceRef.current.setZoom(zoomLevel);
      }
    }
  };

  // Initialize Google Map
  useEffect(() => {
    let cancelled = false;
    if (!apiKey) {
      setMapLoadError('VITE_GOOGLE_MAPS_API_KEY is not configured in admin-dashboard/.env.');
      return;
    }
    if (!mapContainerRef.current) return;

    loadGoogleMapsScript(apiKey)
      .then((gmaps) => {
        if (cancelled || !mapContainerRef.current) return;

        const map = new gmaps.Map(mapContainerRef.current, {
          center: { lat: initialLat, lng: initialLng },
          zoom: hasSavedPin ? 17 : 13,
          mapTypeId: mapType,
          streetViewControl: false,
          fullscreenControl: false,
          mapTypeControl: false,
          gestureHandling: 'greedy',
        });

        const marker = new gmaps.Marker({
          position: { lat: initialLat, lng: initialLng },
          map,
          draggable: true,
          icon: createRedPinSvgIcon(gmaps),
          title: 'Drag or click map to place red pin',
        });

        marker.addListener('dragend', (e) => {
          const pos = e.latLng;
          if (!pos) return;
          moveRedPin(pos.lat(), pos.lng());
        });

        map.addListener('click', (e) => {
          const pos = e.latLng;
          if (!pos) return;
          moveRedPin(pos.lat(), pos.lng());
        });

        if (gmaps.places) {
          autocompleteServiceRef.current = new gmaps.places.AutocompleteService();
          placesServiceRef.current = new gmaps.places.PlacesService(map);
        }

        mapInstanceRef.current = map;
        markerRef.current = marker;
        setMapLoadError('');
        setMapReady(true);
      })
      .catch((err) => {
        if (!cancelled) {
          setMapLoadError(err?.message || 'Unable to load Google Maps.');
        }
      });

    return () => {
      cancelled = true;
      mapInstanceRef.current = null;
      markerRef.current = null;
    };
  }, [apiKey]);

  // Keep mapType synced
  useEffect(() => {
    if (mapInstanceRef.current) {
      mapInstanceRef.current.setMapTypeId(mapType);
    }
  }, [mapType]);

  // Sync when parent updates saved lat/lng (e.g. Edit modal or Calculate Location)
  useEffect(() => {
    if (!hasSavedPin) return;
    const next = { lat: parsedLat, lng: parsedLng };
    setPendingPin(next);
    setHasUnsavedPin(false);
    if (markerRef.current) {
      markerRef.current.setPosition(next);
    }
    if (mapInstanceRef.current) {
      mapInstanceRef.current.panTo(next);
      if (mapInstanceRef.current.getZoom() < 15) {
        mapInstanceRef.current.setZoom(16);
      }
    }
  }, [parsedLat, parsedLng, hasSavedPin]);

  // Debounced Google Places Autocomplete biased to Darrang, Assam
  useEffect(() => {
    const q = searchQuery.trim();
    if (!q || q.length < 2 || !autocompleteServiceRef.current || !window.google?.maps) {
      setSuggestions([]);
      return;
    }

    const timer = setTimeout(() => {
      const gmaps = window.google.maps;
      const darrangBounds = new gmaps.LatLngBounds(
        new gmaps.LatLng(26.25, 91.75),
        new gmaps.LatLng(26.68, 92.35)
      );
      autocompleteServiceRef.current.getPlacePredictions(
        {
          input: q,
          bounds: darrangBounds,
          componentRestrictions: { country: 'in' },
        },
        (predictions, status) => {
          if (status === gmaps.places.PlacesServiceStatus.OK && Array.isArray(predictions)) {
            setSuggestions(predictions.slice(0, 5));
          } else {
            setSuggestions([]);
          }
        }
      );
    }, 280);

    return () => clearTimeout(timer);
  }, [searchQuery]);

  const handleSelectSuggestion = (prediction) => {
    setSearchQuery(prediction.description);
    setSuggestions([]);
    setSearchError('');

    if (!placesServiceRef.current || !window.google?.maps) return;
    setSearching(true);
    placesServiceRef.current.getDetails(
      { placeId: prediction.place_id, fields: ['geometry', 'name', 'formatted_address'] },
      (place, status) => {
        setSearching(false);
        const loc = place?.geometry?.location;
        if (status === window.google.maps.places.PlacesServiceStatus.OK && loc) {
          moveRedPin(loc.lat(), loc.lng(), 17);
        } else {
          setSearchError('Could not resolve coordinates for selected place.');
        }
      }
    );
  };

  const handleManualSearch = async (e) => {
    e?.preventDefault?.();
    const q = searchQuery.trim();
    if (!q) return;

    setSearching(true);
    setSearchError('');
    setSuggestions([]);

    try {
      // Try Google Maps Geocoder first if available (biased to Darrang, Assam)
      if (window.google?.maps) {
        const geocoder = new window.google.maps.Geocoder();
        const gRes = await new Promise((resolve) => {
          geocoder.geocode(
            { address: q.toLowerCase().includes('darrang') ? q : `${q}, Darrang, Assam, India` },
            (results, status) => resolve({ results, status })
          );
        });
        if (gRes.status === 'OK' && gRes.results?.[0]?.geometry?.location) {
          const loc = gRes.results[0].geometry.location;
          moveRedPin(loc.lat(), loc.lng(), 16);
          setSearching(false);
          return;
        }
      }

      // Fallback to backend geocoding service
      const res = await geocodeAddress(q, 'Darrang');
      if (res?.success && res?.data?.lat && res?.data?.lng) {
        moveRedPin(res.data.lat, res.data.lng, 16);
      } else {
        setSearchError('Place not found in Darrang. Try another town or landmark.');
      }
    } catch (err) {
      setSearchError(err?.message || 'Search failed. Try clicking directly on the map.');
    } finally {
      setSearching(false);
    }
  };

  const handleUseCurrentGps = () => {
    if (!navigator.geolocation) {
      setGpsError('Browser GPS is unavailable.');
      return;
    }
    setLocating(true);
    setGpsError('');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        moveRedPin(pos.coords.latitude, pos.coords.longitude, 18);
      },
      (err) => {
        setLocating(false);
        setGpsError(err?.message || 'Unable to fetch current GPS location.');
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleSavePin = () => {
    onChange?.({
      lat: pendingPin.lat,
      lng: pendingPin.lng,
    });
    setHasUnsavedPin(false);
    setJustSaved(true);
  };

  return (
    <div className="space-y-2.5">
      {/* Search Place Input (Darrang, Assam biased) */}
      <div className="relative">
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                if (searchError) setSearchError('');
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleManualSearch();
                }
              }}
              placeholder="Search town or shop in Darrang (e.g. Mangaldai, Kharupetia, Dalgaon)..."
              className="w-full pl-9 pr-3 py-2 bg-white border border-gray-300 rounded-xl text-xs font-medium text-gray-900 focus:outline-none focus:ring-2 focus:ring-[#FFE500] focus:border-[#171717]"
            />
          </div>
          <button
            type="button"
            onClick={handleManualSearch}
            disabled={searching || !searchQuery.trim()}
            className="px-3.5 py-2 bg-[#171717] hover:bg-black disabled:opacity-50 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shrink-0 transition"
          >
            {searching ? <Loader2 size={13} className="animate-spin" /> : <Search size={13} />}
            <span>Find</span>
          </button>
        </div>

        {/* Autocomplete Dropdown */}
        {suggestions.length > 0 && (
          <div className="absolute z-50 left-0 right-0 mt-1 bg-white border border-gray-200 rounded-xl shadow-lg overflow-hidden">
            {suggestions.map((item) => (
              <button
                key={item.place_id}
                type="button"
                onClick={() => handleSelectSuggestion(item)}
                className="w-full text-left px-3 py-2 text-xs hover:bg-amber-50 border-b border-gray-100 last:border-b-0 flex items-start gap-2"
              >
                <MapPin size={14} className="text-red-600 shrink-0 mt-0.5" />
                <span className="text-gray-800 font-medium line-clamp-1">{item.description}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {searchError && (
        <p className="text-[11px] font-semibold text-red-600">{searchError}</p>
      )}

      {/* Google Map Canvas with Red Pin */}
      <div className="relative rounded-xl overflow-hidden border border-gray-300 bg-gray-100">
        <div ref={mapContainerRef} className={`w-full ${heightClass}`} />

        {!mapReady && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-gray-50/95 p-4 text-center">
            {mapLoadError ? (
              <>
                <MapPin size={24} className="text-red-600 mb-2" />
                <p className="text-xs font-bold text-gray-800">{mapLoadError}</p>
                <p className="text-[11px] text-gray-500 mt-1">
                  Add a valid Maps JavaScript API key to <code className="font-mono">VITE_GOOGLE_MAPS_API_KEY</code>. You can still use Search / Find above.
                </p>
              </>
            ) : (
              <>
                <Loader2 size={22} className="animate-spin text-gray-700 mb-2" />
                <p className="text-xs font-semibold text-gray-700">Loading Google Map (Darrang, Assam)...</p>
              </>
            )}
          </div>
        )}

        {/* Top-right Map Controls */}
        {mapReady && (
          <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5 z-10">
            <button
              type="button"
              onClick={() => setMapType((prev) => (prev === 'hybrid' ? 'roadmap' : 'hybrid'))}
              className="px-2.5 py-1.5 bg-white/95 hover:bg-white border border-gray-200 rounded-lg shadow-sm text-[11px] font-bold text-[#171717] flex items-center gap-1.5"
            >
              <Layers size={13} />
              <span>{mapType === 'hybrid' ? 'Street View' : 'Satellite'}</span>
            </button>

            <button
              type="button"
              onClick={handleUseCurrentGps}
              disabled={locating}
              className="px-2.5 py-1.5 bg-[#FFE500] hover:bg-[#f2d900] border border-[#171717]/20 rounded-lg shadow-sm text-[11px] font-bold text-[#171717] flex items-center gap-1.5"
            >
              {locating ? <Loader2 size={13} className="animate-spin" /> : <Crosshair size={13} />}
              <span>{locating ? 'Locating...' : 'My GPS'}</span>
            </button>
          </div>
        )}
      </div>

      {gpsError && <p className="text-[11px] font-semibold text-red-600">{gpsError}</p>}

      {/* Red Pin Coordinates + Save Pin Location Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 bg-gray-50 border border-gray-200 rounded-xl">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-red-50 border border-red-200 flex items-center justify-center shrink-0">
            <MapPin size={15} className="text-red-600" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-bold text-gray-800 truncate">
              Red Pin: <span className="font-mono">{pendingPin.lat.toFixed(6)}, {pendingPin.lng.toFixed(6)}</span>
            </p>
            <p className="text-[10px] text-gray-500">
              {hasUnsavedPin
                ? `Click "Save Pin Location" to apply this pin to the ${entityLabel.toLowerCase()}.`
                : justSaved || hasSavedPin
                ? `${entityLabel} coordinates saved.`
                : 'Click map, drag red pin, or search a place in Darrang.'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleSavePin}
          className={`px-3.5 py-2 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 shrink-0 transition ${
            hasUnsavedPin
              ? 'bg-[#FFE500] hover:bg-[#f2d900] text-[#171717] border border-[#171717]'
              : 'bg-emerald-600 hover:bg-emerald-700 text-white'
          }`}
        >
          <Check size={14} />
          <span>{hasUnsavedPin ? 'Save Pin Location' : 'Pin Saved'}</span>
        </button>
      </div>
    </div>
  );
}
