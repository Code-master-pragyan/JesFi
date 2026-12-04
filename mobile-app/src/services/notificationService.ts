import { request } from './api';

export interface NotificationData {
  orderId?: string | null;
  slipId?: string | null;
  type?: string;
  meta?: Record<string, any>;
}

export interface CustomerNotification {
  _id: string;
  id?: string;
  recipient: string;
  type: 'order' | 'slip' | 'delivery' | 'general';
  event: string;
  title: string;
  message: string;
  data?: NotificationData;
  isRead: boolean;
  readAt?: string | null;
  createdAt: string;
  updatedAt?: string;
}

export interface NotificationPagination {
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  hasMore: boolean;
}

export interface NotificationResponse {
  notifications: CustomerNotification[];
  pagination: NotificationPagination;
  unreadCount: number;
}

export interface NotificationPreferences {
  orderUpdates: boolean;
  slipUpdates: boolean;
  deliveryUpdates: boolean;
}

export const notificationService = {
  /**
   * Fetches paginated customer notifications (/api/notifications).
   */
  async fetchNotifications(
    token: string,
    page: number = 1,
    limit: number = 20
  ): Promise<NotificationResponse> {
    if (!token) {
      return {
        notifications: [],
        pagination: { total: 0, page: 1, limit, totalPages: 1, hasMore: false },
        unreadCount: 0
      };
    }
    const res = await request(`/notifications?page=${page}&limit=${limit}`, { method: 'GET' }, token);
    return {
      notifications: res.notifications || [],
      pagination: res.pagination || { total: 0, page, limit, totalPages: 1, hasMore: false },
      unreadCount: res.unreadCount ?? 0
    };
  },

  /**
   * Fetches unread notification count (/api/notifications/unread-count).
   */
  async fetchUnreadCount(token: string): Promise<number> {
    if (!token) return 0;
    try {
      const res = await request('/notifications/unread-count', { method: 'GET' }, token);
      return res.unreadCount ?? 0;
    } catch (e) {
      return 0;
    }
  },

  /**
   * Marks a single notification as read (/api/notifications/:id/read).
   */
  async markAsRead(notificationId: string, token: string): Promise<CustomerNotification | null> {
    if (!token || !notificationId) return null;
    const res = await request(`/notifications/${notificationId}/read`, { method: 'PATCH' }, token);
    return res.notification || null;
  },

  /**
   * Marks all customer notifications as read (/api/notifications/read-all).
   */
  async markAllAsRead(token: string): Promise<boolean> {
    if (!token) return false;
    const res = await request('/notifications/read-all', { method: 'PATCH' }, token);
    return !!res.success;
  },

  /**
   * Deletes a single notification (/api/notifications/:id).
   */
  async deleteNotification(notificationId: string, token: string): Promise<boolean> {
    if (!token || !notificationId) return false;
    const res = await request(`/notifications/${notificationId}`, { method: 'DELETE' }, token);
    return !!res.success;
  },

  /**
   * Registers device push token with backend (/api/notifications/push-token).
   */
  async registerPushToken(token: string, pushToken: string, platform = 'android'): Promise<boolean> {
    if (!token || !pushToken) return false;
    try {
      const res = await request('/notifications/push-token', {
        method: 'POST',
        body: JSON.stringify({ token: pushToken, platform })
      }, token);
      return !!res.success;
    } catch (e) {
      return false;
    }
  },

  /**
   * Unregisters device push token on logout (/api/notifications/push-token).
   */
  async unregisterPushToken(token: string, pushToken: string): Promise<boolean> {
    if (!token || !pushToken) return false;
    try {
      const res = await request('/notifications/push-token', {
        method: 'DELETE',
        body: JSON.stringify({ token: pushToken })
      }, token);
      return !!res.success;
    } catch (e) {
      return false;
    }
  },

  /**
   * Fetches customer notification preferences (/api/notifications/preferences).
   */
  async fetchPreferences(token: string): Promise<NotificationPreferences> {
    const fallback: NotificationPreferences = {
      orderUpdates: true,
      slipUpdates: true,
      deliveryUpdates: true
    };
    if (!token) return fallback;
    try {
      const res = await request('/notifications/preferences', { method: 'GET' }, token);
      return res.preferences || fallback;
    } catch (e) {
      return fallback;
    }
  },

  /**
   * Updates customer notification preferences (/api/notifications/preferences).
   */
  async updatePreferences(
    token: string,
    preferences: Partial<NotificationPreferences>
  ): Promise<NotificationPreferences> {
    const res = await request('/notifications/preferences', {
      method: 'PATCH',
      body: JSON.stringify(preferences)
    }, token);
    return res.preferences;
  }
};
