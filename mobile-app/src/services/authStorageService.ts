import AsyncStorage from '@react-native-async-storage/async-storage';

const TOKEN_KEY = '@jesfi_auth_token';
const USER_KEY = '@jesfi_auth_user';

// In-memory fallback for headless/test environments
let memoryToken: string | null = null;
let memoryUser: any = null;

function getStorage() {
  if (!AsyncStorage) return null;
  return (AsyncStorage as any).default || AsyncStorage;
}

export interface StoredUser {
  id?: string;
  _id?: string;
  name: string;
  phone: string;
  role: 'customer' | 'guest' | 'rider' | 'shop_manager' | 'super_admin';
  coins?: number;
  email?: string;
}

export const authStorageService = {
  /**
   * Persists customer auth token and user profile into local storage.
   */
  async saveAuth(token: string, user: StoredUser | null): Promise<void> {
    memoryToken = token;
    memoryUser = user;

    const storage = getStorage();
    if (!storage) return;

    try {
      if (token) {
        await storage.setItem(TOKEN_KEY, token);
      } else {
        await storage.removeItem(TOKEN_KEY);
      }

      if (user) {
        await storage.setItem(USER_KEY, JSON.stringify(user));
      } else {
        await storage.removeItem(USER_KEY);
      }
    } catch (err) {
      console.warn('[authStorageService] Failed to save auth to storage:', err);
    }
  },

  /**
   * Loads persisted customer session on application launch.
   */
  async loadAuth(): Promise<{ token: string | null; user: StoredUser | null }> {
    const storage = getStorage();
    if (!storage) {
      return { token: memoryToken, user: memoryUser };
    }

    try {
      const [token, userRaw] = await Promise.all([
        storage.getItem(TOKEN_KEY),
        storage.getItem(USER_KEY)
      ]);

      const user = userRaw ? JSON.parse(userRaw) : null;
      memoryToken = token;
      memoryUser = user;

      return { token, user };
    } catch (err) {
      console.warn('[authStorageService] Failed to load auth from storage:', err);
      return { token: memoryToken, user: memoryUser };
    }
  },

  /**
   * Clears stored auth session on customer logout.
   */
  async clearAuth(): Promise<void> {
    memoryToken = null;
    memoryUser = null;

    const storage = getStorage();
    if (!storage) return;

    try {
      await Promise.all([
        storage.removeItem(TOKEN_KEY),
        storage.removeItem(USER_KEY)
      ]);
    } catch (err) {
      console.warn('[authStorageService] Failed to clear auth from storage:', err);
    }
  }
};
