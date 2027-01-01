import { request, isCancellationError } from './api';
import { ShopItemData } from './shopDiscoveryService';
import {
  SearchMatchMeta,
  SEARCH_CAPABILITY_HEADER,
  CURRENT_SEARCH_CONTRACT_VERSION,
  SEARCH_BUSY_USER_MESSAGE,
  SEARCH_BUDGET_USER_MESSAGE,
  isSearchBudgetError,
  isSearchTemporarilyBusyError,
  parseValidSearchMatchMeta
} from '../utils/matchedSearchSelection';

export interface SearchSuggestionsStatusResult {
  suggestions: SearchSuggestionItem[];
  status: 'ok' | 'empty' | 'busy' | 'error';
  errorMessage?: string;
  errorCode?: string;
}

export type { SearchMatchMeta };

export type ProductSortOption = 'name_asc' | 'price_asc' | 'price_desc' | 'distance_asc';

export interface ProductShopInfo {
  id: string;
  name?: string;
  category?: string;
  address?: string;
  isAcceptingOrders?: boolean;
}

export interface ProductTownInfo {
  id: string;
  name?: string;
  district?: string;
}

export interface ProductVariantItem {
  label: string;
  price: number;
  originalPrice?: number | null;
  stock?: number | null;
}

export interface ColorVariantItem {
  colorName: string;
  images?: string[];
  price: number;
  originalPrice?: number | null;
  stock?: number | null;
  variants?: ProductVariantItem[];
}

export interface ShopProductItem {
  id: string;
  _id?: string;
  name: string;
  category: string;
  description?: string;
  unit: string;
  price: number;
  originalPrice?: number | null;
  stock: number;
  image?: string;
  imageUrl?: string;
  images?: string[];
  variants?: ProductVariantItem[];
  defaultColorName?: string;
  colorVariants?: ColorVariantItem[];
  isAvailable: boolean;
  shop: ProductShopInfo;
  town: ProductTownInfo;
  distanceKm?: number | null;
  deliveryEstimate?: string;
  deliveryTime?: string;
  rating?: number;
  reviewCount?: number | string;
  ratingCount?: number | string;
  soldCount?: number;
  openBoxDelivery?: boolean;
  isReturnable?: boolean;
  reviews?: Array<{
    id?: string;
    customerName: string;
    rating: number;
    comment: string;
    createdAt?: string;
  }>;
  searchMatchMeta?: SearchMatchMeta | null;
}

export interface FetchProductsParams {
  shopId?: string;
  townId?: string;
  category?: string;
  search?: string;
  sort?: ProductSortOption;
  lat?: number | null;
  lng?: number | null;
  page?: number;
  limit?: number;
  bypassCache?: boolean;
  signal?: AbortSignal;
}

export interface FetchProductsResponse {
  products: ShopProductItem[];
  total: number;
  page: number;
  totalPages: number;
}

export interface SearchSuggestionItem {
  id: string;
  name: string;
  category: string;
  image?: string;
  price?: number;
  unit?: string;
  shopName?: string;
  shopIsAcceptingOrders?: boolean;
  distanceKm?: number | null;
}

// Bounded in-memory cache with 30s TTL
interface CacheEntry<T> {
  data: T;
  timestamp: number;
}
const cache = new Map<string, CacheEntry<any>>();
const inFlightRequests = new Map<string, Promise<any>>();
const CACHE_TTL_MS = 30000;
const MAX_CACHE_ENTRIES = 120;

function setBoundedCache<T>(key: string, data: T): void {
  if (cache.has(key)) {
    cache.delete(key);
  }
  cache.set(key, { data, timestamp: Date.now() });
  while (cache.size > MAX_CACHE_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey === undefined) break;
    cache.delete(oldestKey);
  }
}

function createAbortError(): Error & { isAborted?: boolean } {
  const err: Error & { isAborted?: boolean } = new Error('Request cancelled');
  err.name = 'AbortError';
  err.isAborted = true;
  return err;
}

/**
 * Curated offline fallback products strictly scoped by shop ID.
 * Ensures multi-store isolation even when local dev server is offline.
 * NOTE: costPrice is strictly omitted.
 */
export const JESFI_SHOP_FALLBACK_PRODUCTS: Record<string, ShopProductItem[]> = {
  'shop-central-kirana': [
    {
      id: 'p-kirana-atta',
      name: 'Aashirvaad Shudh Chakki Atta',
      category: 'Grocery',
      description: '100% whole wheat flour with natural dietary fiber',
      unit: '5 kg',
      price: 245,
      originalPrice: 275,
      stock: 20,
      image: '',
      isAvailable: true,
      shop: { id: 'shop-central-kirana', name: 'Lakshmi Kirana & General Store', category: 'Grocery' },
      town: { id: 'town-dharamjaigarh', name: 'Dharamjaigarh' }
    },
    {
      id: 'p-kirana-rice',
      name: 'India Gate Basmati Rice Feast',
      category: 'Grocery',
      description: 'Aromatic long-grain basmati rice for daily meals',
      unit: '1 kg',
      price: 110,
      originalPrice: 135,
      stock: 35,
      image: '',
      isAvailable: true,
      shop: { id: 'shop-central-kirana', name: 'Lakshmi Kirana & General Store', category: 'Grocery' },
      town: { id: 'town-dharamjaigarh', name: 'Dharamjaigarh' }
    },
    {
      id: 'p-kirana-oil',
      name: 'Fortune Kachi Ghani Mustard Oil',
      category: 'Grocery',
      description: 'Cold-pressed pure mustard oil rich in natural antioxidants',
      unit: '1 L',
      price: 145,
      originalPrice: 165,
      stock: 25,
      image: '',
      isAvailable: true,
      shop: { id: 'shop-central-kirana', name: 'Lakshmi Kirana & General Store', category: 'Grocery' },
      town: { id: 'town-dharamjaigarh', name: 'Dharamjaigarh' }
    },
    {
      id: 'p-kirana-tea',
      name: 'Tata Tea Premium Desh Ki Chai',
      category: 'Beverages',
      description: 'Unique blend of big and small tea grains for strong aroma',
      unit: '500 g',
      price: 130,
      originalPrice: 150,
      stock: 40,
      image: '',
      isAvailable: true,
      shop: { id: 'shop-central-kirana', name: 'Lakshmi Kirana & General Store', category: 'Grocery' },
      town: { id: 'town-dharamjaigarh', name: 'Dharamjaigarh' }
    },
    {
      id: 'p-kirana-sugar',
      name: 'Madhur Pure & Hygienic Sugar',
      category: 'Grocery',
      description: 'Sulphur-free clean sparkling sugar crystals',
      unit: '1 kg',
      price: 48,
      originalPrice: null, // Genuine original price only
      stock: 50,
      image: '',
      isAvailable: true,
      shop: { id: 'shop-central-kirana', name: 'Lakshmi Kirana & General Store', category: 'Grocery' },
      town: { id: 'town-dharamjaigarh', name: 'Dharamjaigarh' }
    },
    {
      id: 'p-kirana-dal',
      name: 'Tata Sampann Unpolished Toor Dal',
      category: 'Grocery',
      description: 'Protein-rich natural unpolished pigeon pea pulses',
      unit: '1 kg',
      price: 168,
      originalPrice: 190,
      stock: 18,
      image: '',
      isAvailable: true,
      shop: { id: 'shop-central-kirana', name: 'Lakshmi Kirana & General Store', category: 'Grocery' },
      town: { id: 'town-dharamjaigarh', name: 'Dharamjaigarh' }
    }
  ],
  'shop-fresh-farm': [
    {
      id: 'p-farm-tomato',
      name: 'Fresh Farm Tomatoes (Tamatar)',
      category: 'Fruits & Vegetables',
      description: 'Juicy, naturally ripened local farm tomatoes',
      unit: '1 kg',
      price: 38,
      originalPrice: 50,
      stock: 60,
      image: '',
      isAvailable: true,
      shop: { id: 'shop-fresh-farm', name: 'Kisan Fresh Sabzi & Fruits', category: 'Fruits & Vegetables' },
      town: { id: 'town-dharamjaigarh', name: 'Dharamjaigarh' }
    },
    {
      id: 'p-farm-onion',
      name: 'Fresh Red Onions (Pyaz)',
      category: 'Fruits & Vegetables',
      description: 'Crisp and pungent red kitchen onions',
      unit: '1 kg',
      price: 35,
      originalPrice: 45,
      stock: 45,
      image: '',
      isAvailable: true,
      shop: { id: 'shop-fresh-farm', name: 'Kisan Fresh Sabzi & Fruits', category: 'Fruits & Vegetables' },
      town: { id: 'town-dharamjaigarh', name: 'Dharamjaigarh' }
    },
    {
      id: 'p-farm-potato',
      name: 'Farm Fresh Potatoes (Aloo)',
      category: 'Fruits & Vegetables',
      description: 'Versatile, premium quality table potatoes',
      unit: '1 kg',
      price: 28,
      originalPrice: 35,
      stock: 70,
      image: '',
      isAvailable: true,
      shop: { id: 'shop-fresh-farm', name: 'Kisan Fresh Sabzi & Fruits', category: 'Fruits & Vegetables' },
      town: { id: 'town-dharamjaigarh', name: 'Dharamjaigarh' }
    },
    {
      id: 'p-farm-banana',
      name: 'Fresh Robusta Bananas',
      category: 'Fruits & Vegetables',
      description: 'Sweet, potassium-packed fresh ripe bananas',
      unit: '1 dozen',
      price: 48,
      originalPrice: 60,
      stock: 30,
      image: '',
      isAvailable: true,
      shop: { id: 'shop-fresh-farm', name: 'Kisan Fresh Sabzi & Fruits', category: 'Fruits & Vegetables' },
      town: { id: 'town-dharamjaigarh', name: 'Dharamjaigarh' }
    },
    {
      id: 'p-farm-apple',
      name: 'Kashmiri Royal Delicious Apples',
      category: 'Fruits & Vegetables',
      description: 'Crunchy sweet red apples picked from the orchard',
      unit: '500 g (3 pcs)',
      price: 110,
      originalPrice: 140,
      stock: 22,
      image: '',
      isAvailable: true,
      shop: { id: 'shop-fresh-farm', name: 'Kisan Fresh Sabzi & Fruits', category: 'Fruits & Vegetables' },
      town: { id: 'town-dharamjaigarh', name: 'Dharamjaigarh' }
    }
  ],
  'shop-dairy-hub': [
    {
      id: 'p-dairy-milk',
      name: 'Amul Taaza Toned Fresh Milk',
      category: 'Dairy',
      description: 'Pasteurized toned milk with 3% fat and 8.5% SNF',
      unit: '500 ml',
      price: 28,
      originalPrice: 30,
      stock: 80,
      image: '',
      isAvailable: true,
      shop: { id: 'shop-dairy-hub', name: 'Shree Krishna Dairy & Sweets', category: 'Dairy' },
      town: { id: 'town-dharamjaigarh', name: 'Dharamjaigarh' }
    },
    {
      id: 'p-dairy-paneer',
      name: 'Fresh Malai Paneer Block',
      category: 'Dairy',
      description: 'Soft, creamy cottage cheese made from fresh cow milk',
      unit: '200 g',
      price: 85,
      originalPrice: 95,
      stock: 25,
      image: '',
      isAvailable: true,
      shop: { id: 'shop-dairy-hub', name: 'Shree Krishna Dairy & Sweets', category: 'Dairy' },
      town: { id: 'town-dharamjaigarh', name: 'Dharamjaigarh' }
    },
    {
      id: 'p-dairy-curd',
      name: 'Amul Masti Dahi Pouch',
      category: 'Dairy',
      description: 'Thick, creamy and delicious curd with active cultures',
      unit: '400 g',
      price: 35,
      originalPrice: null,
      stock: 30,
      image: '',
      isAvailable: true,
      shop: { id: 'shop-dairy-hub', name: 'Shree Krishna Dairy & Sweets', category: 'Dairy' },
      town: { id: 'town-dharamjaigarh', name: 'Dharamjaigarh' }
    },
    {
      id: 'p-dairy-butter',
      name: 'Amul Pasteurized Salted Butter',
      category: 'Dairy',
      description: 'The taste of India - delicious butter block',
      unit: '100 g',
      price: 58,
      originalPrice: 60,
      stock: 40,
      image: '',
      isAvailable: true,
      shop: { id: 'shop-dairy-hub', name: 'Shree Krishna Dairy & Sweets', category: 'Dairy' },
      town: { id: 'town-dharamjaigarh', name: 'Dharamjaigarh' }
    }
  ],
  'shop-bakery-delight': [
    {
      id: 'p-bakery-bread',
      name: 'Whole Wheat Brown Bread',
      category: 'Bakery',
      description: 'Freshly baked wholesome 100% whole wheat brown bread',
      unit: '400 g',
      price: 45,
      originalPrice: 55,
      stock: 35,
      image: '',
      isAvailable: true,
      shop: { id: 'shop-bakery-delight', name: 'New Royal Bakery & Confectionery', category: 'Bakery' },
      town: { id: 'town-dharamjaigarh', name: 'Dharamjaigarh' }
    },
    {
      id: 'p-bakery-rusk',
      name: 'Crunchy Milk & Elaichi Toast Rusk',
      category: 'Bakery',
      description: 'Crispy twice-baked toast biscuits perfect for tea-time dipping',
      unit: '250 g',
      price: 40,
      originalPrice: 48,
      stock: 28,
      image: '',
      isAvailable: true,
      shop: { id: 'shop-bakery-delight', name: 'New Royal Bakery & Confectionery', category: 'Bakery' },
      town: { id: 'town-dharamjaigarh', name: 'Dharamjaigarh' }
    },
    {
      id: 'p-bakery-cake',
      name: 'Rich Butter Fruit Cake Bar',
      category: 'Bakery',
      description: 'Moist sponge cake enriched with candied fruits',
      unit: '150 g',
      price: 65,
      originalPrice: null,
      stock: 15,
      image: '',
      isAvailable: true,
      shop: { id: 'shop-bakery-delight', name: 'New Royal Bakery & Confectionery', category: 'Bakery' },
      town: { id: 'town-dharamjaigarh', name: 'Dharamjaigarh' }
    }
  ],
  'shop-daily-mart': [
    {
      id: 'p-daily-detergent',
      name: 'Surf Excel Easy Wash Detergent',
      category: 'Daily Essentials',
      description: 'Removes tough stains easily with superior foam technology',
      unit: '1 kg',
      price: 140,
      originalPrice: 160,
      stock: 25,
      image: '',
      isAvailable: true,
      shop: { id: 'shop-daily-mart', name: 'Apna Supermarket & Provisions', category: 'Daily Essentials' },
      town: { id: 'town-dharamjaigarh', name: 'Dharamjaigarh' }
    },
    {
      id: 'p-daily-soap',
      name: 'Dettol Original Germ Protection Soap',
      category: 'Daily Essentials',
      description: 'Trusted antibacterial bath soap with pine fragrance',
      unit: 'Pack of 3 (75g each)',
      price: 98,
      originalPrice: 110,
      stock: 32,
      image: '',
      isAvailable: true,
      shop: { id: 'shop-daily-mart', name: 'Apna Supermarket & Provisions', category: 'Daily Essentials' },
      town: { id: 'town-dharamjaigarh', name: 'Dharamjaigarh' }
    },
    {
      id: 'p-daily-toothpaste',
      name: 'Colgate Strong Teeth Anticavity Toothpaste',
      category: 'Daily Essentials',
      description: 'With calcium boost technology for stronger teeth',
      unit: '200 g Saver Pack',
      price: 115,
      originalPrice: 130,
      stock: 45,
      image: '',
      isAvailable: true,
      shop: { id: 'shop-daily-mart', name: 'Apna Supermarket & Provisions', category: 'Daily Essentials' },
      town: { id: 'town-dharamjaigarh', name: 'Dharamjaigarh' }
    }
  ]
};

export const productDiscoveryService = {
  clearCache(): void {
    cache.clear();
  },

  /**
   * Fetches products scoped strictly to the selected shop (or town-wide global search).
   * Calls GET /api/products?shopId=:shopId&townId=:townId&category=:category&search=:search&sort=:sort
   */
  async getShopProducts(params: FetchProductsParams): Promise<FetchProductsResponse> {
    const {
      shopId,
      townId,
      category,
      search,
      sort = 'name_asc',
      lat,
      lng,
      page = 1,
      limit = 10,
      bypassCache = false,
      signal
    } = params;

    if (signal?.aborted) {
      throw createAbortError();
    }

    const normSearch = (search || '').trim().toLowerCase();
    const normCategory = category && category !== 'All' ? category.trim() : 'all';
    const hasSearchQuery = normSearch.length > 0 ? 'q1' : 'q0';
    const quantLat = lat !== undefined && lat !== null && Number.isFinite(lat) ? lat.toFixed(3) : 'x';
    const quantLng = lng !== undefined && lng !== null && Number.isFinite(lng) ? lng.toFixed(3) : 'y';
    const cacheKey = `products_${hasSearchQuery}_${shopId || 'all'}_${townId || 'all'}_${normCategory}_${encodeURIComponent(normSearch)}_${sort}_${quantLat}_${quantLng}_${page}_${limit}`;
    const cached = cache.get(cacheKey);
    if (!bypassCache && cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
      return cached.data;
    }

    if (!bypassCache && !signal && inFlightRequests.has(cacheKey)) {
      return inFlightRequests.get(cacheKey)!;
    }

    const q = new URLSearchParams();
    if (shopId) q.set('shopId', shopId);
    if (townId) q.set('townId', townId);
    if (category && category !== 'All') q.set('category', category);
    if (search && search.trim()) q.set('search', search.trim());
    if (sort) q.set('sort', sort);
    if (page) q.set('page', String(page));
    if (limit) q.set('limit', String(limit));
    if (lat !== undefined && lat !== null && lng !== undefined && lng !== null) {
      q.set('lat', String(lat));
      q.set('lng', String(lng));
    }

    const execFetch = (async () => {
      const reqOpts: any = {
        headers: {
          [SEARCH_CAPABILITY_HEADER]: CURRENT_SEARCH_CONTRACT_VERSION
        }
      };
      if (signal) reqOpts.signal = signal;
      const res = await request(`/products?${q.toString()}`, reqOpts);
      if (signal?.aborted) {
        throw createAbortError();
      }
      const rawProducts: any[] = Array.isArray(res) ? res : (Array.isArray(res?.data) ? res.data : []);
      
      const products: ShopProductItem[] = rawProducts.map(p => {
        const mapped: ShopProductItem = {
          id: p._id || p.id,
          _id: p._id || p.id,
          name: p.name,
          category: p.category,
          description: p.description || '',
          unit: p.unit || '1 unit',
          price: p.price,
          originalPrice: p.originalPrice !== undefined && p.originalPrice !== null ? p.originalPrice : null,
          stock: p.stock !== undefined ? p.stock : 10,
          image: p.image || (Array.isArray(p.images) && p.images[0]) || '',
          imageUrl: p.imageUrl || p.image || (Array.isArray(p.images) && p.images[0]) || '',
          images: Array.isArray(p.images) && p.images.length > 0 ? p.images : (p.image ? [p.image] : []),
          variants: Array.isArray(p.variants) ? p.variants : [],
          defaultColorName: p.defaultColorName || '',
          colorVariants: Array.isArray(p.colorVariants) ? p.colorVariants : [],
          isAvailable: p.isAvailable !== undefined ? p.isAvailable : true,
          openBoxDelivery: Boolean(p.openBoxDelivery),
          isReturnable: p.isReturnable !== false,
          rating: p.rating,
          ratingCount: p.ratingCount,
          reviewCount: p.reviewCount,
          soldCount: p.soldCount,
          reviews: Array.isArray(p.reviews) ? p.reviews : [],
          shop: {
            id: p.shop?.id || p.shop?._id || (typeof p.shop === 'string' ? p.shop : ''),
            name: p.shop?.name || '',
            category: p.shop?.category || '',
            address: p.shop?.address || '',
            ...(p.shop && typeof p.shop === 'object' && p.shop.isAcceptingOrders !== undefined
              ? { isAcceptingOrders: p.shop.isAcceptingOrders }
              : {})
          },
          town: {
            id: p.town?.id || p.town?._id || (typeof p.town === 'string' ? p.town : ''),
            name: p.town?.name || '',
            district: p.town?.district || ''
          },
          distanceKm: p.distanceKm !== undefined ? p.distanceKm : null
        };
        if (normSearch.length > 0 && p.searchMatchMeta) {
          const validMatch = parseValidSearchMatchMeta(p.searchMatchMeta, mapped);
          if (validMatch) {
            mapped.searchMatchMeta = validMatch;
          }
        }
        return mapped;
      });

      const total = res?.pagination?.total !== undefined ? res.pagination.total : products.length;
      const totalPages = res?.pagination?.totalPages !== undefined ? res.pagination.totalPages : Math.ceil(total / limit);

      const result: FetchProductsResponse = {
        products,
        total,
        page,
        totalPages
      };

      setBoundedCache(cacheKey, result);
      return result;
    })();

    if (!signal) {
      inFlightRequests.set(cacheKey, execFetch);
    }

    try {
      return await execFetch;
    } catch (err: any) {
      if (isCancellationError(err) || signal?.aborted) {
        throw err;
      }
      // Phase E: Propagate real error so UI displays genuine error/retry state rather than disguising failures
      throw err;
    } finally {
      if (!signal && inFlightRequests.get(cacheKey) === execFetch) {
        inFlightRequests.delete(cacheKey);
      }
    }
  },

  /**
   * Fetches distinct categories available for the selected shop.
   * Calls GET /api/products/categories?shopId=:shopId&townId=:townId
   */
  async getShopCategories(shopId?: string, townId?: string, signal?: AbortSignal): Promise<string[]> {
    if (signal?.aborted) {
      throw createAbortError();
    }
    const cacheKey = `categories_${shopId || 'all'}_${townId || 'all'}`;
    const cached = cache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
      return cached.data;
    }

    const q = new URLSearchParams();
    if (shopId) q.set('shopId', shopId);
    if (townId) q.set('townId', townId);

    try {
      const res = await request(`/products/categories?${q.toString()}`, signal ? { signal } : {});
      if (signal?.aborted) {
        throw createAbortError();
      }
      const raw: string[] = Array.isArray(res) ? res : (Array.isArray(res?.data) ? res.data : []);
      const clean = raw.filter(Boolean);
      const sorted = clean.includes('All') ? clean : ['All', ...clean];

      setBoundedCache(cacheKey, sorted);
      return sorted;
    } catch (err: any) {
      if (isCancellationError(err) || signal?.aborted) {
        throw err;
      }
      // Fallback categories from fallback products
      const fallbackList = (shopId && JESFI_SHOP_FALLBACK_PRODUCTS[shopId])
        ? JESFI_SHOP_FALLBACK_PRODUCTS[shopId]
        : Object.values(JESFI_SHOP_FALLBACK_PRODUCTS)[0] || [];
      const distinctCats = Array.from(new Set(fallbackList.map(p => p.category))).sort();
      return ['All', ...distinctCats];
    }
  },

  /**
   * Status-aware autocomplete suggestions: cleanly distinguishes empty vs busy (HTTP 503) vs network error,
   * never caches failed/cancelled responses, and propagates cancellation so callers ignore stale requests.
   */
  async getSearchSuggestionsWithStatus(params: {
    q: string;
    townId?: string;
    lat?: number | null;
    lng?: number | null;
    limit?: number;
    signal?: AbortSignal;
    bypassCache?: boolean;
  }): Promise<SearchSuggestionsStatusResult> {
    const { q, townId, lat, lng, limit = 8, signal, bypassCache = false } = params;
    if (signal?.aborted) {
      throw createAbortError();
    }
    if (!q || q.trim().length < 2) {
      return { suggestions: [], status: 'empty' };
    }

    const cleanQ = q.trim();
    const cacheKey = `suggestions_${townId || 'all'}_${cleanQ.toLowerCase()}_${lat ?? 'x'}_${lng ?? 'y'}_${limit}`;
    const cached = cache.get(cacheKey);
    if (!bypassCache && cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
      const list = Array.isArray(cached.data) ? cached.data : [];
      return { suggestions: list, status: list.length > 0 ? 'ok' : 'empty' };
    }

    const query = new URLSearchParams();
    query.set('q', cleanQ);
    if (townId) query.set('townId', townId);
    if (lat !== undefined && lat !== null && lng !== undefined && lng !== null) {
      query.set('lat', String(lat));
      query.set('lng', String(lng));
    }
    if (limit) query.set('limit', String(limit));

    try {
      const reqOpts: any = {
        headers: {
          [SEARCH_CAPABILITY_HEADER]: CURRENT_SEARCH_CONTRACT_VERSION
        }
      };
      if (signal) reqOpts.signal = signal;
      const res = await request(`/products/suggestions?${query.toString()}`, reqOpts);
      if (signal?.aborted) {
        throw createAbortError();
      }
      const list = Array.isArray(res) ? res : (Array.isArray(res?.data) ? res.data : []);
      setBoundedCache(cacheKey, list);
      return {
        suggestions: list,
        status: list.length > 0 ? 'ok' : 'empty'
      };
    } catch (err: any) {
      if (isCancellationError(err) || signal?.aborted) {
        throw err;
      }
      if (isSearchTemporarilyBusyError(err)) {
        return {
          suggestions: [],
          status: 'busy',
          errorMessage: SEARCH_BUSY_USER_MESSAGE,
          errorCode: err?.code || err?.data?.code
        };
      }
      if (isSearchBudgetError(err)) {
        return {
          suggestions: [],
          status: 'busy',
          errorMessage: SEARCH_BUDGET_USER_MESSAGE,
          errorCode: err?.code || err?.data?.code
        };
      }
      return {
        suggestions: [],
        status: 'error',
        errorMessage: 'Could not load live suggestions. Check connection or search directly.'
      };
    }
  },

  /**
   * Fetches live search suggestions for autocomplete.
   * Debounced by caller, cancelled when stale. Never fabricates live products offline.
   * Calls GET /api/products/suggestions?q=:q&townId=:townId&lat=:lat&lng=:lng&limit=:limit
   */
  async getSearchSuggestions(params: {
    q: string;
    townId?: string;
    lat?: number | null;
    lng?: number | null;
    limit?: number;
    signal?: AbortSignal;
    bypassCache?: boolean;
  }): Promise<SearchSuggestionItem[]> {
    const res = await this.getSearchSuggestionsWithStatus(params);
    return res.suggestions;
  },

  /**
   * Fetches full product details by ID for the dedicated Product Detail Screen.
   * Calls GET /api/products/:id
   */
  async getProductById(id: string, coords?: { lat: number; lng: number } | null): Promise<ShopProductItem | null> {
    const q = new URLSearchParams();
    if (coords?.lat !== undefined && coords?.lat !== null && coords?.lng !== undefined && coords?.lng !== null) {
      q.set('lat', String(coords.lat));
      q.set('lng', String(coords.lng));
    }
    const queryStr = q.toString() ? `?${q.toString()}` : '';
    try {
      const res = await request(`/products/${id}${queryStr}`);
      const p = res?.data || res;
      if (!p || (!p._id && !p.id)) return null;

      return {
        id: p._id || p.id,
        _id: p._id || p.id,
        name: p.name,
        category: p.category,
        description: p.description || '',
        unit: p.unit || '1 unit',
        price: p.price,
        originalPrice: p.originalPrice !== undefined && p.originalPrice !== null ? p.originalPrice : null,
        stock: p.stock !== undefined ? p.stock : 10,
        image: p.image || (Array.isArray(p.images) && p.images[0]) || '',
        imageUrl: p.imageUrl || p.image || (Array.isArray(p.images) && p.images[0]) || '',
        images: Array.isArray(p.images) && p.images.length > 0 ? p.images : (p.image ? [p.image] : []),
        variants: Array.isArray(p.variants) ? p.variants : [],
        defaultColorName: p.defaultColorName || '',
        colorVariants: Array.isArray(p.colorVariants) ? p.colorVariants : [],
        isAvailable: p.isAvailable !== undefined ? p.isAvailable : true,
        openBoxDelivery: Boolean(p.openBoxDelivery),
        isReturnable: p.isReturnable !== false,
        rating: p.rating,
        ratingCount: p.ratingCount,
        reviewCount: p.reviewCount,
        soldCount: p.soldCount,
        reviews: Array.isArray(p.reviews) ? p.reviews : [],
        deliveryEstimate: p.deliveryEstimate,
        deliveryTime: p.deliveryTime,
        shop: {
          id: p.shop?.id || p.shop?._id || (typeof p.shop === 'string' ? p.shop : ''),
          name: p.shop?.name || '',
          category: p.shop?.category || '',
          address: p.shop?.address || '',
          ...(p.shop && typeof p.shop === 'object' && p.shop.isAcceptingOrders !== undefined
            ? { isAcceptingOrders: p.shop.isAcceptingOrders }
            : {})
        },
        town: {
          id: p.town?.id || p.town?._id || (typeof p.town === 'string' ? p.town : ''),
          name: p.town?.name || '',
          district: p.town?.district || ''
        },
        distanceKm: p.distanceKm !== undefined ? p.distanceKm : null
      };
    } catch {
      return null;
    }
  }
};
