import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { RiderUser } from '../types';

const TOKEN_KEY = '@jesfi_rider_token';
const USER_KEY = '@jesfi_rider_user';

// In-memory fallback map (for web, headless tests, or unlinked native modules)
const memoryStorage: Record<string, string> = {};

/**
 * Safely reads a string from storage:
 * 1. Attempts AsyncStorage (native storage)
 * 2. Falls back to window.localStorage (web platform)
 * 3. Falls back to in-memory map
 */
const safeGetItem = async (key: string): Promise<string | null> => {
  // 1. Try AsyncStorage
  try {
    const val = await AsyncStorage.getItem(key);
    if (val !== null && val !== undefined) {
      return val;
    }
  } catch (err: any) {
    // Silently fall through to web/memory fallback when native module is null
  }

  // 2. Try window.localStorage on Web
  if (Platform.OS === 'web' && typeof window !== 'undefined' && window.localStorage) {
    try {
      const val = window.localStorage.getItem(key);
      if (val !== null) return val;
    } catch {
      // Ignore web storage security errors (e.g. private mode)
    }
  }

  // 3. Fallback to in-memory map
  return memoryStorage[key] ?? null;
};

/**
 * Safely writes a string into storage with fallback propagation.
 */
const safeSetItem = async (key: string, value: string): Promise<void> => {
  memoryStorage[key] = value;

  if (Platform.OS === 'web' && typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(key, value);
    } catch {}
  }

  try {
    await AsyncStorage.setItem(key, value);
  } catch (err: any) {
    // Handled by memory/web fallback
  }
};

/**
 * Safely removes a key from storage with fallback propagation.
 */
const safeRemoveItem = async (key: string): Promise<void> => {
  delete memoryStorage[key];

  if (Platform.OS === 'web' && typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.removeItem(key);
    } catch {}
  }

  try {
    await AsyncStorage.removeItem(key);
  } catch (err: any) {
    // Handled by memory/web fallback
  }
};

export const authStorageService = {
  /**
   * Persists authentication token and rider profile to storage.
   */
  async saveSession(token: string, user: RiderUser): Promise<void> {
    try {
      await Promise.all([
        safeSetItem(TOKEN_KEY, token),
        safeSetItem(USER_KEY, JSON.stringify(user)),
      ]);
    } catch (err) {
      console.warn('[authStorageService] Failed to save session:', err);
    }
  },

  /**
   * Retrieves the saved JWT session token.
   */
  async getToken(): Promise<string | null> {
    try {
      return await safeGetItem(TOKEN_KEY);
    } catch (err) {
      console.warn('[authStorageService] Failed to get token:', err);
      return null;
    }
  },

  /**
   * Retrieves the cached RiderUser object.
   */
  async getUser(): Promise<RiderUser | null> {
    try {
      const raw = await safeGetItem(USER_KEY);
      if (!raw) return null;
      return JSON.parse(raw) as RiderUser;
    } catch (err) {
      console.warn('[authStorageService] Failed to get user:', err);
      return null;
    }
  },

  /**
   * Clears the saved session from storage on logout or token expiration.
   */
  async clearSession(): Promise<void> {
    try {
      await Promise.all([
        safeRemoveItem(TOKEN_KEY),
        safeRemoveItem(USER_KEY),
      ]);
    } catch (err) {
      console.warn('[authStorageService] Failed to clear session:', err);
    }
  },
};

export default authStorageService;
