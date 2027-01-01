import { Platform } from 'react-native';
import Constants from 'expo-constants';
import { notificationService } from './notificationService';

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

export async function configureCustomerNotificationChannels(): Promise<void> {
  if (Platform.OS !== 'android') return;
  const Notifications = getNotificationsModule();
  if (!Notifications?.setNotificationChannelAsync) return;

  try {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'Order & Offer Updates',
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: '#FFE600',
      sound: 'default',
    });
  } catch (err) {
    console.warn('[PushSetup] Failed to configure Android notification channel:', err);
  }
}

export async function registerCustomerExpoPushToken(authToken: string): Promise<string | null> {
  if (!authToken || authToken.startsWith('guest_')) return null;

  const Notifications = getNotificationsModule();
  const Device = getDeviceModule();
  if (!Notifications) return null;

  await configureCustomerNotificationChannels();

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
      '3ad9c18e-6a7c-4c92-b914-3dbdc3d795d9';

    const tokenRes = await Notifications.getExpoPushTokenAsync({ projectId });
    const pushToken = tokenRes?.data;
    if (!pushToken) return null;

    const registered = await notificationService.registerPushToken(
      authToken,
      pushToken,
      Platform.OS === 'ios' ? 'ios' : 'android'
    );
    console.log('[PushSetup] Push token registered:', registered, pushToken);
    return pushToken;
  } catch (err) {
    console.warn('[PushSetup] Expo push token registration skipped/failed:', err);
    return null;
  }
}

export interface NotificationTapTarget {
  screen?: string;
  orderId?: string;
  slipId?: string;
}

export function subscribeToCustomerNotificationTaps(
  onNavigate: (target: NotificationTapTarget) => void
): () => void {
  const Notifications = getNotificationsModule();
  if (!Notifications?.addNotificationResponseReceivedListener) {
    return () => {};
  }

  const handleData = (rawData: any) => {
    if (!rawData || typeof rawData !== 'object') return;
    const screen = typeof rawData.screen === 'string' ? rawData.screen : undefined;
    const orderId = rawData.orderId ? String(rawData.orderId) : undefined;
    const slipId = rawData.slipId ? String(rawData.slipId) : undefined;
    onNavigate({ screen, orderId, slipId });
  };

  Notifications.getLastNotificationResponseAsync()
    .then((response) => {
      if (response?.notification?.request?.content?.data) {
        handleData(response.notification.request.content.data);
      }
    })
    .catch(() => {});

  const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
    const data = response?.notification?.request?.content?.data;
    handleData(data);
  });

  return () => {
    subscription.remove();
  };
}
