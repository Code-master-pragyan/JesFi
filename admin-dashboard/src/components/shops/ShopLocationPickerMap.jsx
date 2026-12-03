import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Crosshair, Layers, MapPin, Loader2 } from 'lucide-react';

const DEFAULT_CENTER = { lat: 26.4385, lng: 92.0354 }; // Darrang District hub fallback

function createShopPinIcon() {
  return L.divIcon({
    className: 'jesfi-custom-pin',
    html: `
      <div style="position:relative;width:34px;height:42px;display:flex;flex-direction:column;align-items:center;cursor:grab;">
        <div style="width:30px;height:30px;border-radius:9999px;background:#171717;border:3px solid #FFE500;box-shadow:0 6px 14px rgba(0,0,0,0.35);display:flex;align-items:center;justify-content:center;">
          <div style="width:8px;height:8px;border-radius:9999px;background:#FFE500;"></div>
        </div>
        <div style="width:0;height:0;border-left:6px solid transparent;border-right:6px solid transparent;border-top:10px solid #171717;margin-top:-2px;"></div>
      </div>
    `,
    iconSize: [34, 42],
    iconAnchor: [17, 42],
  });
}

export default function ShopLocationPickerMap({
  lat,
  lng,
  fallbackCenter,
  onChange,
  heightClass = 'h-64',
}) {
  const mapContainerRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const markerRef = useRef(null);
  const streetLayerRef = useRef(null);
  const satelliteLayerRef = useRef(null);

  const [mapStyle, setMapStyle] = useState('satellite');
  const [locating, setLocating] = useState(false);
  const [gpsError, setGpsError] = useState('');

  const parsedLat = Number(lat);
  const parsedLng = Number(lng);
  const hasValidPin =
    lat !== '' &&
    lng !== '' &&
    Number.isFinite(parsedLat) &&
    Number.isFinite(parsedLng) &&
    !(parsedLat === 0 && parsedLng === 0);

  const initialLat = hasValidPin
    ? parsedLat
    : Number.isFinite(Number(fallbackCenter?.lat))
    ? Number(fallbackCenter.lat)
    : DEFAULT_CENTER.lat;
  const initialLng = hasValidPin
    ? parsedLng
    : Number.isFinite(Number(fallbackCenter?.lng))
    ? Number(fallbackCenter.lng)
    : DEFAULT_CENTER.lng;

  // Initialize Leaflet map once
  useEffect(() => {
    if (!mapContainerRef.current || mapInstanceRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: [initialLat, initialLng],
      zoom: hasValidPin ? 17 : 14,
      zoomControl: true,
    });

    const streetLayer = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap',
    });

    const satelliteLayer = L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      {
        maxZoom: 19,
        attribution: '&copy; Esri',
      }
    );

    streetLayerRef.current = streetLayer;
    satelliteLayerRef.current = satelliteLayer;

    satelliteLayer.addTo(map);

    const marker = L.marker([initialLat, initialLng], {
      draggable: true,
      icon: createShopPinIcon(),
    }).addTo(map);

    marker.on('dragend', () => {
      const pos = marker.getLatLng();
      onChange?.({
        lat: Number(pos.lat.toFixed(6)),
        lng: Number(pos.lng.toFixed(6)),
      });
    });

    map.on('click', (e) => {
      const { lat: clickLat, lng: clickLng } = e.latlng;
      marker.setLatLng([clickLat, clickLng]);
      onChange?.({
        lat: Number(clickLat.toFixed(6)),
        lng: Number(clickLng.toFixed(6)),
      });
    });

    mapInstanceRef.current = map;
    markerRef.current = marker;

    const resizeTimer = setTimeout(() => {
      map.invalidateSize();
    }, 180);

    return () => {
      clearTimeout(resizeTimer);
      map.remove();
      mapInstanceRef.current = null;
      markerRef.current = null;
    };
  }, []);

  // Switch between Satellite and Street tile layers
  useEffect(() => {
    const map = mapInstanceRef.current;
    const street = streetLayerRef.current;
    const satellite = satelliteLayerRef.current;
    if (!map || !street || !satellite) return;

    if (mapStyle === 'satellite') {
      if (map.hasLayer(street)) map.removeLayer(street);
      if (!map.hasLayer(satellite)) satellite.addTo(map);
    } else {
      if (map.hasLayer(satellite)) map.removeLayer(satellite);
      if (!map.hasLayer(street)) street.addTo(map);
    }
  }, [mapStyle]);

  // Sync external coordinate updates (e.g. from Verify GPS or Edit Shop)
  useEffect(() => {
    const map = mapInstanceRef.current;
    const marker = markerRef.current;
    if (!map || !marker) return;

    const targetLat = hasValidPin
      ? parsedLat
      : Number.isFinite(Number(fallbackCenter?.lat))
      ? Number(fallbackCenter.lat)
      : null;
    const targetLng = hasValidPin
      ? parsedLng
      : Number.isFinite(Number(fallbackCenter?.lng))
      ? Number(fallbackCenter.lng)
      : null;

    if (targetLat === null || targetLng === null) return;

    const cur = marker.getLatLng();
    if (Math.abs(cur.lat - targetLat) > 0.000001 || Math.abs(cur.lng - targetLng) > 0.000001) {
      marker.setLatLng([targetLat, targetLng]);
      map.setView([targetLat, targetLng], hasValidPin ? Math.max(map.getZoom(), 16) : 14, {
        animate: true,
      });
    }
  }, [parsedLat, parsedLng, hasValidPin, fallbackCenter?.lat, fallbackCenter?.lng]);

  const handleUseCurrentGps = () => {
    setGpsError('');
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsError('Browser GPS is unavailable on this device.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const nextLat = Number(pos.coords.latitude.toFixed(6));
        const nextLng = Number(pos.coords.longitude.toFixed(6));
        if (markerRef.current && mapInstanceRef.current) {
          markerRef.current.setLatLng([nextLat, nextLng]);
          mapInstanceRef.current.setView([nextLat, nextLng], 18, { animate: true });
        }
        onChange?.({ lat: nextLat, lng: nextLng });
        setLocating(false);
      },
      (err) => {
        setGpsError(err.message || 'Unable to read current GPS location.');
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  return (
    <div className="rounded-2xl border border-gray-200 overflow-hidden bg-slate-100">
      {/* Map Toolbar */}
      <div className="px-3 py-2 bg-white border-b border-gray-200 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#171717]">
          <MapPin size={13} className="text-emerald-600 shrink-0" />
          <span>Click map or drag pin onto exact storefront</span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setMapStyle((s) => (s === 'satellite' ? 'street' : 'satellite'))}
            className="px-2.5 py-1 rounded-lg border border-gray-200 bg-gray-50 hover:bg-gray-100 text-[11px] font-bold text-gray-700 flex items-center gap-1 transition"
          >
            <Layers size={12} />
            {mapStyle === 'satellite' ? 'Street View' : 'Satellite View'}
          </button>
          <button
            type="button"
            onClick={handleUseCurrentGps}
            disabled={locating}
            className="px-2.5 py-1 rounded-lg bg-[#FFE500] hover:bg-[#F2DA00] text-[#171717] text-[11px] font-extrabold flex items-center gap-1 transition disabled:opacity-60"
          >
            {locating ? <Loader2 size={12} className="animate-spin" /> : <Crosshair size={12} />}
            Use My GPS
          </button>
        </div>
      </div>

      {gpsError && (
        <div className="px-3 py-1.5 bg-rose-50 border-b border-rose-200 text-[11px] font-semibold text-rose-700">
          {gpsError}
        </div>
      )}

      {/* Leaflet Interactive Map Canvas */}
      <div ref={mapContainerRef} className={`w-full ${heightClass} z-0`} />
    </div>
  );
}
