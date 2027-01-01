import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Audio } from 'expo-av';
import { apiRequest } from './api';

export const ORDER_CHANNEL_ID = 'new-orders-bell';
export const ORDER_ACTION_CATEGORY = 'ORDER_ACTION';
export const ACTION_ACCEPT_ORDER = 'ACCEPT_ORDER';
export const ACTION_DECLINE_ORDER = 'DECLINE_ORDER';

let handlerConfigured = false;
let activeSirenSound: Audio.Sound | null = null;
let sirenAutoStopTimer: ReturnType<typeof setTimeout> | null = null;

export function ensureNotificationHandlerConfigured() {
  if (handlerConfigured) return;
  handlerConfigured = true;
  try {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowAlert: true,
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: true
      })
    });
  } catch (err) {
    console.warn('[ShopkeeperNotifications] Handler setup skipped:', err);
  }
}

export async function configureShopkeeperNotificationChannelsAndActions() {
  ensureNotificationHandlerConfigured();

  if (Platform.OS === 'android') {
    try {
      await Notifications.setNotificationChannelAsync(ORDER_CHANNEL_ID, {
        name: 'Incoming Shop Orders (Bell)',
        importance: Notifications.AndroidImportance.MAX,
        sound: 'order_ring.wav',
        vibrationPattern: [0, 400, 200, 400],
        enableVibrate: true,
        lightColor: '#FFE500',
        lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
        bypassDnd: true
      });
      await Notifications.setNotificationChannelAsync('new-orders', {
        name: 'Shop Orders Fallback',
        importance: Notifications.AndroidImportance.MAX,
        sound: 'order_ring.wav',
        vibrationPattern: [0, 400, 200, 400],
        enableVibrate: true,
        lightColor: '#FFE500',
        lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
        bypassDnd: true
      });
    } catch (err) {
      console.warn('[ShopkeeperNotifications] Channel setup error:', err);
    }
  }

  try {
    await Notifications.setNotificationCategoryAsync(ORDER_ACTION_CATEGORY, [
      {
        identifier: ACTION_ACCEPT_ORDER,
        buttonTitle: '✓ Accept',
        options: {
          opensAppToForeground: false
        }
      },
      {
        identifier: ACTION_DECLINE_ORDER,
        buttonTitle: '✕ Decline',
        options: {
          isDestructive: true,
          opensAppToForeground: false
        }
      }
    ]);
  } catch (err) {
    console.warn('[ShopkeeperNotifications] Category setup error:', err);
  }
}

export async function requestShopkeeperNotificationPermission(): Promise<boolean> {
  await configureShopkeeperNotificationChannelsAndActions();
  try {
    const existing = await Notifications.getPermissionsAsync();
    let finalStatus = existing.status;
    if (finalStatus !== 'granted') {
      const requested = await Notifications.requestPermissionsAsync();
      finalStatus = requested.status;
    }
    return finalStatus === 'granted';
  } catch {
    return false;
  }
}

export async function registerShopkeeperPushToken(authToken: string): Promise<string | null> {
  if (!authToken) return null;
  const granted = await requestShopkeeperNotificationPermission();
  if (!granted || !Device.isDevice) {
    return null;
  }

  try {
    const projectId =
      Constants?.expoConfig?.extra?.eas?.projectId ||
      Constants?.easConfig?.projectId ||
      undefined;

    if (!projectId) {
      // Remote Expo push tokens require EAS projectId + google-services.json; local Socket.IO banners still work
      return null;
    }

    const tokenRes = await Notifications.getExpoPushTokenAsync({ projectId });
    const expoPushToken = tokenRes?.data;
    if (!expoPushToken) return null;

    await apiRequest(
      '/notifications/push-token',
      {
        method: 'POST',
        body: JSON.stringify({
          token: expoPushToken,
          platform: Platform.OS
        })
      },
      authToken
    );

    return expoPushToken;
  } catch (err: any) {
    console.warn('[ShopkeeperNotifications] Push token registration skipped:', err?.message || err);
    return null;
  }
}

export async function unregisterShopkeeperPushToken(
  authToken: string,
  expoPushToken?: string | null
): Promise<void> {
  if (!authToken || !expoPushToken) return;
  try {
    await apiRequest(
      '/notifications/push-token',
      {
        method: 'DELETE',
        body: JSON.stringify({ token: expoPushToken })
      },
      authToken
    );
  } catch {
    // Non-blocking cleanup on logout
  }
}

export async function triggerLocalHeavyOrderBanner(payload: {
  orderId: string;
  title: string;
  body: string;
}) {
  try {
    await requestShopkeeperNotificationPermission();
    await Notifications.scheduleNotificationAsync({
      content: {
        title: payload.title,
        body: payload.body,
        sound: 'order_ring.wav',
        priority: Notifications.AndroidNotificationPriority.MAX,
        vibrate: [0, 600, 250, 600, 250, 600],
        categoryIdentifier: ORDER_ACTION_CATEGORY,
        data: {
          orderId: payload.orderId,
          categoryId: ORDER_ACTION_CATEGORY,
          type: 'shopkeeper_new_order'
        }
      },
      trigger: Platform.OS === 'android' ? { channelId: ORDER_CHANNEL_ID } : null
    });
  } catch (err) {
    console.warn('[ShopkeeperNotifications] Local banner failed:', err);
  }
}

export async function startOrderSirenLoop() {
  try {
    if (activeSirenSound) {
      return;
    }
    await Audio.setAudioModeAsync({
      playsInSilentModeIOS: true,
      staysActiveInBackground: true,
      shouldDuckAndroid: false
    });
    const { sound } = await Audio.Sound.createAsync(
      require('../../assets/sounds/order_ring.wav'),
      { isLooping: true, shouldPlay: true, volume: 0.65 }
    );
    activeSirenSound = sound;
    if (sirenAutoStopTimer) clearTimeout(sirenAutoStopTimer);
    sirenAutoStopTimer = setTimeout(() => {
      stopOrderSirenLoop();
    }, 30000);
  } catch (err) {
    console.warn('[ShopkeeperNotifications] Bell playback failed:', err);
  }
}

export async function stopOrderSirenLoop() {
  if (sirenAutoStopTimer) {
    clearTimeout(sirenAutoStopTimer);
    sirenAutoStopTimer = null;
  }
  const s = activeSirenSound;
  activeSirenSound = null;
  if (!s) return;
  try {
    await s.stopAsync();
    await s.unloadAsync();
  } catch {}
}
