import AsyncStorage from '@react-native-async-storage/async-storage';

export interface CartItem {
  id?: string;
  productId: string;
  quantity: number;
  shopId: string;
  shopName?: string;
  shopLocation?: { type?: string; coordinates?: [number, number] } | { lat: number; lng: number } | null;
  distanceKm?: number | null;
  townId?: string;
  townName?: string;
  name: string;
  price: number;
  originalPrice?: number | null;
  unit?: string;
  variantLabel?: string;
  colorName?: string;
  category?: string;
  image?: string;
  imageUrl?: string;
  stock?: number;
}

export interface CartShopContext {
  id: string;
  name: string;
  townId?: string;
  townName?: string;
  category?: string;
  address?: string;
  location?: { type?: string; coordinates?: [number, number] } | { lat: number; lng: number };
  distanceKm?: number;
  isActive?: boolean;
  isAcceptingOrders?: boolean;
}

export interface PersistedCartState {
  shop: CartShopContext | null;
  shops?: CartShopContext[];
  town?: { id: string; name: string } | null;
  items: CartItem[];
  lastUpdated: number;
}

export const CART_STORAGE_KEY = '@jesfi_cart_state_v1';

// In-memory fallback for environments where native AsyncStorage is unavailable
let memoryStore: Record<string, string> = {};

const getStorage = () => {
  if (!AsyncStorage) return null;
  return (AsyncStorage as any).default || AsyncStorage;
};

/**
 * Stage 3.3.2D — Cart Storage & Persistence Service
 * Provides reliable, crash-resilient persistence for customer cart items and shop context.
 */
export const cartStorageService = {
  /**
   * Persists current cart state to local storage.
   */
  async saveCartState(shop: CartShopContext | null, items: CartItem[], extra?: { shops?: CartShopContext[]; town?: { id: string; name: string } | null }): Promise<void> {
    try {
      // Validate items to ensure data integrity
      const validItems = (Array.isArray(items) ? items : []).filter(
        item => item && (item.productId || (item as any).id) && Number.isInteger(item.quantity) && item.quantity > 0
      );

      const state: PersistedCartState = {
        shop: validItems.length > 0 ? shop : null,
        shops: validItems.length > 0 ? (extra?.shops || (shop ? [shop] : [])) : [],
        town: validItems.length > 0 ? (extra?.town || (shop?.townId ? { id: shop.townId, name: shop.townName || '' } : null)) : null,
        items: validItems,
        lastUpdated: Date.now()
      };

      const serialized = JSON.stringify(state);

      try {
        const storage = getStorage();
        if (storage && typeof storage.setItem === 'function') {
          await storage.setItem(CART_STORAGE_KEY, serialized);
        }
      } catch {
        // Fallback to in-memory store if AsyncStorage is unavailable
      }
      memoryStore[CART_STORAGE_KEY] = serialized;
    } catch (err) {
      console.warn('[CartStorage] Failed to serialize cart state:', err);
    }
  },

  /**
   * Loads persisted cart state from local storage.
   * Gracefully recovers from corrupted or outdated JSON.
   */
  async loadCartState(): Promise<PersistedCartState | null> {
    try {
      let serialized: string | null = null;

      try {
        const storage = getStorage();
        if (storage && typeof storage.getItem === 'function') {
          serialized = await storage.getItem(CART_STORAGE_KEY);
        }
      } catch {
        // Fallback to in-memory store
      }

      if (serialized === null || serialized === undefined) {
        serialized = memoryStore[CART_STORAGE_KEY] || null;
      }

      if (!serialized) {
        return null;
      }

      const parsed = JSON.parse(serialized);

      // Validate parsed data structure
      if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.items)) {
        console.warn('[CartStorage] Corrupt cart state found in storage. Resetting.');
        await this.clearCartState();
        return null;
      }

      // Filter out stale or corrupted items
      const sanitizedItems: CartItem[] = parsed.items.filter(
        (item: any) =>
          item &&
          typeof item.productId === 'string' &&
          typeof item.name === 'string' &&
          typeof item.price === 'number' &&
          typeof item.quantity === 'number' &&
          item.quantity > 0
      );

      return {
        shop: sanitizedItems.length > 0 && parsed.shop && typeof parsed.shop === 'object' ? parsed.shop : null,
        shops: Array.isArray(parsed.shops) ? parsed.shops : (parsed.shop ? [parsed.shop] : []),
        town: parsed.town && typeof parsed.town === 'object' ? parsed.town : null,
        items: sanitizedItems,
        lastUpdated: typeof parsed.lastUpdated === 'number' ? parsed.lastUpdated : Date.now()
      };
    } catch (err) {
      console.warn('[CartStorage] Corrupted persisted cart data encountered, recovering gracefully:', err);
      try {
        await this.clearCartState();
      } catch {}
      return null;
    }
  },

  /**
   * Clears persisted cart state from local storage.
   */
  async clearCartState(): Promise<void> {
    try {
      try {
        const storage = getStorage();
        if (storage && typeof storage.removeItem === 'function') {
          await storage.removeItem(CART_STORAGE_KEY);
        }
      } catch {}
      delete memoryStore[CART_STORAGE_KEY];
    } catch (err) {
      console.warn('[CartStorage] Error clearing cart state:', err);
    }
  },

  /**
   * Testing helper to reset in-memory fallback.
   */
  _resetMemoryStore(): void {
    memoryStore = {};
  }
};
