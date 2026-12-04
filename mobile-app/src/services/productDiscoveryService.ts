import { request } from './api';
import { ShopItemData } from './shopDiscoveryService';

export type ProductSortOption = 'name_asc' | 'price_asc' | 'price_desc' | 'distance_asc';

export interface ProductShopInfo {
  id: string;
  name?: string;
  category?: string;
  address?: string;
}

export interface ProductTownInfo {
  id: string;
  name?: string;
  district?: string;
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
  isAvailable: boolean;
  shop: ProductShopInfo;
  town: ProductTownInfo;
  distanceKm?: number | null;
  deliveryEstimate?: string;
  deliveryTime?: string;
  rating?: number;
  reviewCount?: number | string;
  ratingCount?: number | string;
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
  distanceKm?: number | null;
}

// In-memory cache with 30s TTL
interface CacheEntry<T> {
  data: T;
  timestamp: number;
}
const cache = new Map<string, CacheEntry<any>>();
const CACHE_TTL_MS = 30000;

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
  /**
   * Fetches products scoped strictly to the selected shop.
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
      bypassCache = false
    } = params;

    const cacheKey = `products_${shopId || 'all'}_${townId || 'all'}_${category || 'all'}_${search || ''}_${sort}_${lat ?? 'x'}_${lng ?? 'y'}_${page}_${limit}`;
    const cached = cache.get(cacheKey);
    if (!bypassCache && cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
      return cached.data;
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

    try {
      const res = await request(`/products?${q.toString()}`);
      const rawProducts: any[] = Array.isArray(res) ? res : (Array.isArray(res?.data) ? res.data : []);
      
      const products: ShopProductItem[] = rawProducts.map(p => ({
        id: p._id || p.id,
        _id: p._id || p.id,
        name: p.name,
        category: p.category,
        description: p.description || '',
        unit: p.unit || '1 unit',
        price: p.price,
        originalPrice: p.originalPrice !== undefined && p.originalPrice !== null ? p.originalPrice : null,
        stock: p.stock !== undefined ? p.stock : 10,
        image: p.image || '',
        imageUrl: p.imageUrl || p.image || '',
        isAvailable: p.isAvailable !== undefined ? p.isAvailable : true,
        shop: {
          id: p.shop?.id || p.shop?._id || (typeof p.shop === 'string' ? p.shop : ''),
          name: p.shop?.name || '',
          category: p.shop?.category || '',
          address: p.shop?.address || ''
        },
        town: {
          id: p.town?.id || p.town?._id || (typeof p.town === 'string' ? p.town : ''),
          name: p.town?.name || '',
          district: p.town?.district || ''
        },
        distanceKm: p.distanceKm !== undefined ? p.distanceKm : null
      }));

      const total = res?.pagination?.total !== undefined ? res.pagination.total : products.length;
      const totalPages = res?.pagination?.totalPages !== undefined ? res.pagination.totalPages : Math.ceil(total / limit);

      const result: FetchProductsResponse = {
        products,
        total,
        page,
        totalPages
      };

      cache.set(cacheKey, { data: result, timestamp: Date.now() });
      return result;
    } catch (err: any) {
      // Phase E: Propagate real error so UI displays genuine error/retry state rather than disguising failures
      throw err;
    }
  },

  /**
   * Fetches distinct categories available for the selected shop.
   * Calls GET /api/products/categories?shopId=:shopId&townId=:townId
   */
  async getShopCategories(shopId?: string, townId?: string): Promise<string[]> {
    const cacheKey = `categories_${shopId || 'all'}_${townId || 'all'}`;
    const cached = cache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
      return cached.data;
    }

    const q = new URLSearchParams();
    if (shopId) q.set('shopId', shopId);
    if (townId) q.set('townId', townId);

    try {
      const res = await request(`/products/categories?${q.toString()}`);
      const raw: string[] = Array.isArray(res) ? res : (Array.isArray(res?.data) ? res.data : []);
      const clean = raw.filter(Boolean);
      const sorted = clean.includes('All') ? clean : ['All', ...clean];

      cache.set(cacheKey, { data: sorted, timestamp: Date.now() });
      return sorted;
    } catch {
      // Fallback categories from fallback products
      const fallbackList = (shopId && JESFI_SHOP_FALLBACK_PRODUCTS[shopId])
        ? JESFI_SHOP_FALLBACK_PRODUCTS[shopId]
        : Object.values(JESFI_SHOP_FALLBACK_PRODUCTS)[0] || [];
      const distinctCats = Array.from(new Set(fallbackList.map(p => p.category))).sort();
      return ['All', ...distinctCats];
    }
  },

  /**
   * Fetches live search suggestions for autocomplete.
   * Debounced by caller, cancelled when stale.
   * Calls GET /api/products/suggestions?q=:q&townId=:townId&lat=:lat&lng=:lng&limit=:limit
   */
  async getSearchSuggestions(params: {
    q: string;
    townId?: string;
    lat?: number | null;
    lng?: number | null;
    limit?: number;
  }): Promise<SearchSuggestionItem[]> {
    const { q, townId, lat, lng, limit = 8 } = params;
    if (!q || q.trim().length < 2) {
      return [];
    }

    const query = new URLSearchParams();
    query.set('q', q.trim());
    if (townId) query.set('townId', townId);
    if (lat !== undefined && lat !== null && lng !== undefined && lng !== null) {
      query.set('lat', String(lat));
      query.set('lng', String(lng));
    }
    if (limit) query.set('limit', String(limit));

    try {
      const res = await request(`/products/suggestions?${query.toString()}`);
      return Array.isArray(res) ? res : (Array.isArray(res?.data) ? res.data : []);
    } catch {
      // Offline fallback: match against curated offline catalog
      const cleanQ = q.trim().toLowerCase();
      const allFallbackProducts = Object.values(JESFI_SHOP_FALLBACK_PRODUCTS).flat();
      const matched = allFallbackProducts.filter(p =>
        p.name.toLowerCase().includes(cleanQ) || p.category.toLowerCase().includes(cleanQ)
      );
      const seen = new Set<string>();
      const results: SearchSuggestionItem[] = [];
      for (const p of matched) {
        if (!seen.has(p.name.toLowerCase())) {
          seen.add(p.name.toLowerCase());
          results.push({
            id: p.id,
            name: p.name,
            category: p.category,
            image: p.image || p.imageUrl || '',
            price: p.price,
            unit: p.unit,
            shopName: p.shop?.name || ''
          });
          if (results.length >= limit) break;
        }
      }
      return results;
    }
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
        image: p.image || '',
        imageUrl: p.imageUrl || p.image || '',
        isAvailable: p.isAvailable !== undefined ? p.isAvailable : true,
        rating: p.rating,
        ratingCount: p.ratingCount,
        reviewCount: p.reviewCount,
        deliveryEstimate: p.deliveryEstimate,
        deliveryTime: p.deliveryTime,
        shop: {
          id: p.shop?.id || p.shop?._id || (typeof p.shop === 'string' ? p.shop : ''),
          name: p.shop?.name || '',
          category: p.shop?.category || '',
          address: p.shop?.address || ''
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
  },

  /**
   * Clears in-memory product cache.
   */
  clearCache(): void {
    cache.clear();
  }
};
