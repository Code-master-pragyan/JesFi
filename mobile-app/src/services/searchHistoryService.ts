import AsyncStorage from '@react-native-async-storage/async-storage';

export const RECENT_SEARCHES_STORAGE_KEY = '@jesfi_recent_searches_v1';
export const MAX_RECENT_SEARCHES = 10;

// In-memory fallback for environments without native AsyncStorage
let memoryStore: Record<string, string> = {};

const getStorage = () => {
  if (!AsyncStorage) return null;
  return (AsyncStorage as any).default || AsyncStorage;
};

/**
 * Phase 4 — Recent Search History Service
 * Provides bounded, crash-resilient local persistence for customer search queries.
 */
export const searchHistoryService = {
  /**
   * Retrieves ordered recent searches (most recent first).
   */
  async getRecentSearches(): Promise<string[]> {
    try {
      const storage = getStorage();
      let raw: string | null = null;
      if (storage?.getItem) {
        raw = await storage.getItem(RECENT_SEARCHES_STORAGE_KEY);
      } else {
        raw = memoryStore[RECENT_SEARCHES_STORAGE_KEY] || null;
      }

      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch (err) {
      console.warn('[searchHistoryService] Error loading recent searches:', err);
      return [];
    }
  },

  /**
   * Saves a new query into recent searches.
   * Deduplicates case-insensitively, places at the top, and bounds to MAX_RECENT_SEARCHES.
   */
  async saveSearchQuery(query: string): Promise<string[]> {
    const cleanQuery = (query || '').trim();
    if (!cleanQuery || cleanQuery.length < 2) {
      return this.getRecentSearches();
    }

    try {
      const current = await this.getRecentSearches();
      // Case-insensitive deduplication: remove any existing entry matching cleanQuery
      const filtered = current.filter(
        item => item.toLowerCase() !== cleanQuery.toLowerCase()
      );

      // Prepend newest query to the top and slice to max limit
      const updated = [cleanQuery, ...filtered].slice(0, MAX_RECENT_SEARCHES);

      const storage = getStorage();
      const serialized = JSON.stringify(updated);
      if (storage?.setItem) {
        await storage.setItem(RECENT_SEARCHES_STORAGE_KEY, serialized);
      } else {
        memoryStore[RECENT_SEARCHES_STORAGE_KEY] = serialized;
      }

      return updated;
    } catch (err) {
      console.warn('[searchHistoryService] Error saving search query:', err);
      return [];
    }
  },

  /**
   * Removes a single query from recent search history.
   */
  async removeSearchQuery(query: string): Promise<string[]> {
    const target = (query || '').trim().toLowerCase();
    try {
      const current = await this.getRecentSearches();
      const updated = current.filter(item => item.toLowerCase() !== target);

      const storage = getStorage();
      const serialized = JSON.stringify(updated);
      if (storage?.setItem) {
        await storage.setItem(RECENT_SEARCHES_STORAGE_KEY, serialized);
      } else {
        memoryStore[RECENT_SEARCHES_STORAGE_KEY] = serialized;
      }

      return updated;
    } catch (err) {
      console.warn('[searchHistoryService] Error removing search query:', err);
      return [];
    }
  },

  /**
   * Clears all recent searches completely without affecting cart or auth.
   */
  async clearRecentSearches(): Promise<void> {
    try {
      const storage = getStorage();
      if (storage?.removeItem) {
        await storage.removeItem(RECENT_SEARCHES_STORAGE_KEY);
      } else {
        delete memoryStore[RECENT_SEARCHES_STORAGE_KEY];
      }
    } catch (err) {
      console.warn('[searchHistoryService] Error clearing recent searches:', err);
    }
  }
};
