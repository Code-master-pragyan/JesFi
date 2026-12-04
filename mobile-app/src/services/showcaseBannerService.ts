import { request } from './api';

export interface ShowcaseMediaFraming {
  focusX?: number;
  focusY?: number;
  zoom?: number;
}

export interface ShowcaseBannerData {
  id: string;
  title?: string;
  imageUrl: string;
  mediaType?: 'image' | 'video';
  altText?: string;
  aspectRatio?: number;
  mediaFraming?: ShowcaseMediaFraming;
  displayOrder?: number;
  targetUrl?: string;
  isActive: boolean;
  updatedAt?: string;
}

export interface ShowcaseBannerResponse {
  success: boolean;
  banners?: ShowcaseBannerData[];
  banner?: ShowcaseBannerData | null;
}

let cachedBanners: ShowcaseBannerData[] = [];
let lastFetchedAt = 0;
const CACHE_TTL_MS = 60 * 1000;

export const showcaseBannerService = {
  /**
   * Fetches all active showcase carousel slides from /api/homepage/showcase.
   */
  async fetchActiveBanners(forceRefresh = false): Promise<ShowcaseBannerData[]> {
    const now = Date.now();
    if (!forceRefresh && cachedBanners.length > 0 && now - lastFetchedAt < CACHE_TTL_MS) {
      return cachedBanners;
    }

    try {
      const res: ShowcaseBannerResponse = await request('/homepage/showcase');
      if (res && res.success) {
        const list = Array.isArray(res.banners)
          ? res.banners
          : res.banner
          ? [res.banner]
          : [];
        cachedBanners = list;
        lastFetchedAt = now;
        return cachedBanners;
      }
      return [];
    } catch {
      return cachedBanners;
    }
  },

  async fetchActiveBanner(forceRefresh = false): Promise<ShowcaseBannerData | null> {
    const list = await this.fetchActiveBanners(forceRefresh);
    return list[0] || null;
  },

  clearCache(): void {
    cachedBanners = [];
    lastFetchedAt = 0;
  }
};
