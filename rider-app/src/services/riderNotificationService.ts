import { Platform } from 'react-native';
import Constants from 'expo-constants';
import apiClient from '../api/client';

function isExpoModuleLinked(moduleName: string): boolean {
  try {
    const { requireOptionalNativeModule } = require('expo-modules-core');
    return Boolean(requireOptionalNativeModule(moduleName));
  } catch {
    return false;
  }
}

function getNotificationsModule(): typeof import('expo-notifications') | null {
  if (!isExpoModuleLinked('ExpoPushTokenManager')) return null;
  try {
    return require('expo-notifications');
  } catch {
    return null;
  }
}

function getDeviceModule(): typeof import('expo-device') | null {
  if (!isExpoModuleLinked('ExpoDevice')) return null;
  try {
    return require('expo-device');
  } catch {
    return null;
  }
}

// Configure foreground display behavior safely if native module is linked
const initialNotifications = getNotificationsModule();
if (initialNotifications?.setNotificationHandler) {
  initialNotifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert: true,
      shouldPlaySound: true,
      shouldSetBadge: true,
      shouldShowBanner: true,
      shouldShowList: true,
    }),
  });
}

let cachedExpoPushToken: string | null = null;

export interface RiderNotificationItem {
  _id: string;
  type: 'order' | 'slip' | 'delivery' | 'general';
  event: string;
  title: string;
  message: string;
  data?: {
    orderId?: string | null;
    type?: string;
    meta?: Record<string, any>;
  };
  isRead: boolean;
  createdAt: string;
}

export async function configureRiderNotificationChannels(): Promise<void> {
  if (Platform.OS !== 'android') return;
  const Notifications = getNotificationsModule();
  if (!Notifications?.setNotificationChannelAsync) return;

  try {
    await Notifications.setNotificationChannelAsync('new-orders', {
      name: 'New Delivery Assignments',
      importance: Notifications.AndroidImportance.MAX,
      enableVibrate: true,
      vibrationPattern: [0, 350, 200, 350],
      lightColor: '#FFE500',
      sound: 'order_ring.wav',
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
      bypassDnd: true,
    });

    await Notifications.setNotificationChannelAsync('default', {
      name: 'General Rider Alerts',
      importance: Notifications.AndroidImportance.HIGH,
      enableVibrate: true,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: '#FFE500',
      sound: 'default',
    });
  } catch (err) {
    console.warn('[RiderPush] Failed to configure Android notification channels:', err);
  }
}

export async function registerRiderExpoPushToken(): Promise<string | null> {
  const Notifications = getNotificationsModule();
  const Device = getDeviceModule();
  if (!Notifications) return null;

  await configureRiderNotificationChannels();

  if (Device && !Device.isDevice) {
    return null;
  }

  try {
    const { status: existingStatus } = await Notifications.getPermissionsAsync();
    let finalStatus = existingStatus;
    if (existingStatus !== 'granted') {
      const { status } = await Notifications.requestPermissionsAsync();
      finalStatus = status;
    }

    if (finalStatus !== 'granted') {
      return null;
    }

    const projectId =
      Constants?.expoConfig?.extra?.eas?.projectId ||
      (Constants as any)?.easConfig?.projectId ||
      '4bd527dd-b6a0-4f7c-8b75-a18fc9adea7a';

    const tokenRes = await Notifications.getExpoPushTokenAsync({ projectId });
    const pushToken = tokenRes?.data;
    if (!pushToken) return null;

    cachedExpoPushToken = pushToken;
    await apiClient.post('/notifications/push-token', {
      token: pushToken,
      platform: Platform.OS === 'ios' ? 'ios' : 'android',
    });
    console.log('[RiderPush] Push token registered:', pushToken);
    return pushToken;
  } catch (err) {
    console.warn('[RiderPush] Failed to register Expo push token:', err);
    return null;
  }
}

export async function unregisterRiderExpoPushToken(): Promise<void> {
  if (!cachedExpoPushToken) return;
  const tokenToRemove = cachedExpoPushToken;
  cachedExpoPushToken = null;
  try {
    await apiClient.request('/notifications/push-token', {
      method: 'DELETE',
      body: JSON.stringify({ token: tokenToRemove }),
    });
  } catch (err) {
    console.warn('[RiderPush] Failed to unregister push token:', err);
  }
}

export function subscribeToRiderNotificationTaps(
  onOpenOrder: (orderId: string) => void
): () => void {
  const Notifications = getNotificationsModule();
  if (!Notifications?.addNotificationResponseReceivedListener) {
    return () => {};
  }

  const handleData = (rawData: any) => {
    if (!rawData || typeof rawData !== 'object') return;
    if (rawData.orderId) {
      onOpenOrder(String(rawData.orderId));
    }
  };

  Notifications.getLastNotificationResponseAsync()
    .then((response) => {
      if (response?.notification?.request?.content?.data) {
        handleData(response.notification.request.content.data);
      }
    })
    .catch(() => {});

  const sub = Notifications.addNotificationResponseReceivedListener((response) => {
    const data = response?.notification?.request?.content?.data;
    handleData(data);
  });

  return () => {
    sub.remove();
  };
}

export interface RiderNotificationPagination {
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  hasMore: boolean;
}

export const riderNotificationService = {
  async fetchNotifications(page = 1, limit = 12): Promise<{
    notifications: RiderNotificationItem[];
    unreadCount: number;
    pagination: RiderNotificationPagination;
  }> {
    const res = await apiClient.get(`/notifications?page=${page}&limit=${limit}`);
    const notifications: RiderNotificationItem[] = Array.isArray(res?.notifications)
      ? res.notifications
      : [];
    const rawPagination = res?.pagination;
    const pagination: RiderNotificationPagination = {
      total: typeof rawPagination?.total === 'number' ? rawPagination.total : notifications.length,
      page: typeof rawPagination?.page === 'number' ? rawPagination.page : page,
      limit: typeof rawPagination?.limit === 'number' ? rawPagination.limit : limit,
      totalPages: typeof rawPagination?.totalPages === 'number' ? rawPagination.totalPages : page,
      hasMore:
        typeof rawPagination?.hasMore === 'boolean'
          ? rawPagination.hasMore
          : notifications.length >= limit,
    };
    return {
      notifications,
      unreadCount: typeof res?.unreadCount === 'number' ? res.unreadCount : 0,
      pagination,
    };
  },

  async fetchUnreadCount(): Promise<number> {
    try {
      const res = await apiClient.get('/notifications/unread-count');
      return typeof res?.unreadCount === 'number' ? res.unreadCount : 0;
    } catch {
      return 0;
    }
  },

  async markAsRead(notificationId: string): Promise<void> {
    if (!notificationId) return;
    await apiClient.patch(`/notifications/${notificationId}/read`);
  },

  async markAllAsRead(): Promise<void> {
    await apiClient.patch('/notifications/read-all');
  },
};
