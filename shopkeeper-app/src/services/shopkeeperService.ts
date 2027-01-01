import { apiRequest } from './api';

export interface ShopkeeperOrderItem {
  product: string;
  name: string;
  unit?: string;
  variantLabel?: string;
  quantity: number;
  price: number;
  retailPrice: number;
  wholesalePrice: number;
  lineTotal: number;
  wholesaleTotal: number;
  image?: string;
}

export interface ShopkeeperOrder {
  id: string;
  orderNumber: string;
  status: string;
  customerName: string;
  phone: string;
  address: string;
  instructions?: string;
  items: ShopkeeperOrderItem[];
  shopSubtotal: number;
  shopWholesaleTotal: number;
  totalAmount: number;
  payment: {
    method: string;
    status: string;
  };
  cancellationReason?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ShopkeeperOrdersSummary {
  todayCount: number;
  todayRevenue: number;
  selectedCount?: number;
  selectedRevenue?: number;
  pendingCount: number;
  previousCount: number;
}

export interface ShopkeeperShopInfo {
  id: string;
  name: string;
  category?: string;
  address?: string;
  phone?: string;
  shopkeeperName?: string;
  shopkeeperEmail?: string;
  shopkeeperPhone?: string;
  isAcceptingOrders?: boolean;
  town?: {
    _id?: string;
    name?: string;
    district?: string;
  };
}

export interface ShopkeeperUserInfo {
  id: string;
  name: string;
  email?: string;
  phone: string;
  role: string;
  shop?: string;
}

export const shopkeeperService = {
  async login(phone: string, email?: string): Promise<{
    token: string;
    user: ShopkeeperUserInfo;
    shop: ShopkeeperShopInfo;
  }> {
    const res = await apiRequest<any>('/shopkeeper/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        phone: phone.trim(),
        ...(email && email.trim() ? { email: email.trim() } : {})
      })
    });
    return {
      token: res.token,
      user: res.user,
      shop: res.shop
    };
  },

  async getProfile(token: string): Promise<{
    user: ShopkeeperUserInfo;
    shop: ShopkeeperShopInfo | null;
  }> {
    const res = await apiRequest<any>('/shopkeeper/me', { method: 'GET' }, token);
    return {
      user: res.user,
      shop: res.shop || null
    };
  },

  async getOrders(
    params: {
      range?: 'today' | 'previous' | 'all';
      date?: string;
      status?: string;
      page?: number;
      limit?: number;
    },
    token: string
  ): Promise<{
    orders: ShopkeeperOrder[];
    summary: ShopkeeperOrdersSummary;
    pagination: { page: number; limit: number; total: number; totalPages: number };
  }> {
    const q = new URLSearchParams();
    if (params.range) q.set('range', params.range);
    if (params.date) q.set('date', params.date);
    if (params.status && params.status !== 'all') q.set('status', params.status);
    if (params.page) q.set('page', String(params.page));
    if (params.limit) q.set('limit', String(params.limit));

    const res = await apiRequest<any>(`/shopkeeper/orders?${q.toString()}`, { method: 'GET' }, token);
    return {
      orders: Array.isArray(res.data) ? res.data : [],
      summary: res.summary || { todayCount: 0, todayRevenue: 0, pendingCount: 0, previousCount: 0 },
      pagination: res.pagination || { page: 1, limit: 25, total: 0, totalPages: 1 }
    };
  },

  async acceptOrder(orderId: string, token: string): Promise<ShopkeeperOrder> {
    const res = await apiRequest<any>(
      `/shopkeeper/orders/${orderId}/accept`,
      { method: 'PATCH' },
      token
    );
    return res.data;
  },

  async declineOrder(orderId: string, reason: string, token: string): Promise<ShopkeeperOrder> {
    const res = await apiRequest<any>(
      `/shopkeeper/orders/${orderId}/decline`,
      {
        method: 'PATCH',
        body: JSON.stringify({ reason: reason || 'Declined by shopkeeper' })
      },
      token
    );
    return res.data;
  },

  async updateShopStatus(
    isAcceptingOrders: boolean,
    token: string
  ): Promise<{ shopId: string; isAcceptingOrders: boolean; isActive: boolean }> {
    const res = await apiRequest<any>(
      '/shopkeeper/shop/status',
      {
        method: 'PATCH',
        body: JSON.stringify({ isAcceptingOrders })
      },
      token
    );
    return res.data;
  },

  async deleteAccount(token: string): Promise<void> {
    await apiRequest<any>('/auth/me', { method: 'DELETE' }, token);
  }
};
