import { request } from './api';
import { AddressItem } from './checkoutService';
import * as Location from 'expo-location';
import AsyncStorage from '@react-native-async-storage/async-storage';

const ACTIVE_LOCATION_STORAGE_KEY = '@jesfi_active_customer_location';

function getStorage() {
  if (!AsyncStorage) return null;
  return (AsyncStorage as any).default || AsyncStorage;
}

export interface AddressPayload {
  label: string;
  address: string;
  lat: number;
  lng: number;
  isDefault?: boolean;
}

export const addressService = {
  /**
   * Fetches saved delivery addresses for the authenticated user (/api/addresses).
   */
  async fetchAddresses(token: string): Promise<AddressItem[]> {
    if (!token) return [];
    const res = await request('/addresses', { method: 'GET' }, token);
    const list = Array.isArray(res) ? res : (Array.isArray(res?.data) ? res.data : []);
    return list;
  },

  /**
   * Creates a new delivery address (/api/addresses).
   */
  async createAddress(payload: AddressPayload, token: string): Promise<AddressItem> {
    if (!token) {
      throw new Error('Authentication required to save delivery address.');
    }
    if (!payload.label || !payload.label.trim()) {
      throw new Error('Address label (e.g. Home, Work) is required.');
    }
    if (!payload.address || !payload.address.trim()) {
      throw new Error('Full delivery address is required.');
    }
    if (typeof payload.lat !== 'number' || typeof payload.lng !== 'number') {
      throw new Error('Valid GPS coordinates are required.');
    }

    const res = await request(
      '/addresses',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      token
    );
    return res;
  },

  /**
   * Updates an existing address (/api/addresses/:id).
   */
  async updateAddress(addressId: string, payload: AddressPayload, token: string): Promise<AddressItem> {
    if (!token) {
      throw new Error('Authentication required to update delivery address.');
    }
    if (!addressId) {
      throw new Error('Address ID is required.');
    }

    const res = await request(
      `/addresses/${addressId}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      },
      token
    );
    return res;
  },

  /**
   * Marks an address as the default delivery address (/api/addresses/:id/default).
   */
  async setDefaultAddress(addressId: string, token: string): Promise<AddressItem> {
    if (!token) {
      throw new Error('Authentication required to set default address.');
    }
    if (!addressId) {
      throw new Error('Address ID is required.');
    }

    const res = await request(
      `/addresses/${addressId}/default`,
      {
        method: 'PATCH',
      },
      token
    );
    return res;
  },

  /**
   * Deletes an address (/api/addresses/:id).
   */
  async deleteAddress(addressId: string, token: string): Promise<{ message: string }> {
    if (!token) {
      throw new Error('Authentication required to delete address.');
    }
    if (!addressId) {
      throw new Error('Address ID is required.');
    }

    const res = await request(
      `/addresses/${addressId}`,
      {
        method: 'DELETE',
      },
      token
    );
    return res;
  },

  /**
   * Acquires high-accuracy GPS coordinates, reverse-geocodes to an authentic physical address,
   * automatically saves it to the authenticated user's profile (/api/addresses),
   * and persists the active location.
   */
  async requestCurrentGpsAddress(token?: string): Promise<{
    coords: { lat: number; lng: number };
    formattedAddress: string;
    label: string;
    addressId?: string;
    autoSaved?: boolean;
  }> {
    const perm = await Location.requestForegroundPermissionsAsync();
    if (perm.status !== 'granted') {
      throw new Error('Location permission was denied. Please allow location access to use your current GPS location.');
    }

    const pos = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.High,
    });

    const coords = {
      lat: pos.coords.latitude,
      lng: pos.coords.longitude,
    };

    let formattedAddress = '';
    // 1. Primary reverse-geocoding via device Expo Location
    try {
      const places = await Location.reverseGeocodeAsync({
        latitude: coords.lat,
        longitude: coords.lng,
      });
      if (places && places.length > 0) {
        const p = places[0];
        formattedAddress = [p.name, p.street, p.subregion, p.city || p.district, p.region, p.postalCode]
          .filter(Boolean)
          .join(', ');
      }
    } catch {}

    // 2. Fallback to backend reverse-geocoding (/api/geocoding/reverse)
    if (!formattedAddress) {
      try {
        const geoRes = await request(`/geocoding/reverse?lat=${coords.lat}&lng=${coords.lng}`, { method: 'GET' });
        if (geoRes && geoRes.data && geoRes.data.displayName) {
          formattedAddress = geoRes.data.displayName;
        }
      } catch {}
    }

    // 3. Fallback coordinate descriptor in Darrang, Assam
    if (!formattedAddress) {
      formattedAddress = `${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)}, Darrang District, Assam`;
    }

    let addressId: string | undefined;
    let autoSaved = false;

    // 4. Automatically save to customer profile if authenticated
    if (token && !token.startsWith('guest_')) {
      try {
        const existingList = await addressService.fetchAddresses(token).catch(() => []);
        const alreadyExists = existingList.find(a => 
          Math.abs(a.lat - coords.lat) < 0.0005 && Math.abs(a.lng - coords.lng) < 0.0005
        );

        if (alreadyExists) {
          addressId = alreadyExists.id || alreadyExists._id;
          if (addressId && !alreadyExists.isDefault) {
            await addressService.setDefaultAddress(addressId, token).catch(() => {});
          }
          autoSaved = true;
        } else {
          const created = await addressService.createAddress({
            label: 'Current Location',
            address: formattedAddress,
            lat: coords.lat,
            lng: coords.lng,
            isDefault: true,
          }, token);
          addressId = created?.id || created?._id;
          autoSaved = true;
        }
      } catch (saveErr) {
        console.warn('Auto-save address to profile warning:', saveErr);
      }
    }

    // 5. Persist to active location storage for instant recovery on app restarts
    await addressService.saveActiveLocation({
      coords,
      address: formattedAddress,
      label: 'Current Location',
      addressId,
    });

    return {
      coords,
      formattedAddress,
      label: 'Current Location',
      addressId,
      autoSaved,
    };
  },

  /**
   * Retrieves active customer location persisted in storage.
   */
  async loadActiveLocation(): Promise<{ coords: { lat: number; lng: number }; address: string; label: string; addressId?: string } | null> {
    try {
      const storage = getStorage();
      if (!storage) return null;
      const raw = await storage.getItem(ACTIVE_LOCATION_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed && parsed.coords && Number.isFinite(parsed.coords.lat) && Number.isFinite(parsed.coords.lng)) {
        return parsed;
      }
      return null;
    } catch {
      return null;
    }
  },

  /**
   * Persists active customer location to storage.
   */
  async saveActiveLocation(location: { coords: { lat: number; lng: number }; address: string; label: string; addressId?: string }): Promise<void> {
    try {
      const storage = getStorage();
      if (!storage) return;
      await storage.setItem(ACTIVE_LOCATION_STORAGE_KEY, JSON.stringify(location));
    } catch {}
  },
};
