import { request } from './api';

export interface WishlistProduct {
  _id: string;
  id?: string;
  name: string;
  category: string;
  description?: string;
  unit: string;
  price: number;
  originalPrice?: number;
  stock: number;
  image?: string;
  imageUrl?: string;
  isAvailable: boolean;
  shop?: {
    _id: string;
    id?: string;
    name: string;
    address?: string;
    phone?: string;
    category?: string;
    location?: { lat: number; lng: number };
    isActive?: boolean;
  };
  town?: {
    _id: string;
    id?: string;
    name: string;
    district?: string;
    state?: string;
  };
}

export interface WishlistItem {
  _id: string;
  productId: string;
  product: WishlistProduct;
  shop?: WishlistProduct['shop'];
  town?: WishlistProduct['town'];
  createdAt?: string;
}

export const wishlistService = {
  /**
   * Fetches the authenticated customer's saved wishlist products (/api/wishlist).
   */
  async fetchWishlist(token: string): Promise<WishlistItem[]> {
    if (!token) return [];
    const res = await request('/wishlist', { method: 'GET' }, token);
    return Array.isArray(res) ? res : [];
  },

  /**
   * Adds a product to the authenticated customer's wishlist (/api/wishlist).
   */
  async addToWishlist(productId: string, token: string): Promise<WishlistItem> {
    if (!token) {
      throw new Error('Authentication required to save products to your wishlist.');
    }
    if (!productId) {
      throw new Error('Product ID is required.');
    }

    const res = await request(
      '/wishlist',
      {
        method: 'POST',
        body: JSON.stringify({ productId }),
      },
      token
    );

    return res.wishlist || res;
  },

  /**
   * Removes a product from the authenticated customer's wishlist (/api/wishlist/:productId).
   */
  async removeFromWishlist(
    productId: string,
    token: string
  ): Promise<{ message: string; productId: string }> {
    if (!token) {
      throw new Error('Authentication required to update wishlist.');
    }
    if (!productId) {
      throw new Error('Product ID is required.');
    }

    const res = await request(
      `/wishlist/${productId}`,
      {
        method: 'DELETE',
      },
      token
    );

    return res;
  },

  /**
   * Checks whether a product is in the customer's wishlist (/api/wishlist/check/:productId).
   */
  async checkWishlist(productId: string, token: string): Promise<boolean> {
    if (!token || !productId) return false;
    try {
      const res = await request(`/wishlist/check/${productId}`, { method: 'GET' }, token);
      return Boolean(res?.isSaved);
    } catch {
      return false;
    }
  },
};
