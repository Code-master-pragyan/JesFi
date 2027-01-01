import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, BackHandler, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import * as Notifications from 'expo-notifications';
import { ErrorBoundary } from './src/components/ErrorBoundary';
import { LoginScreen } from './src/screens/LoginScreen';
import { OrdersDashboardScreen } from './src/screens/OrdersDashboardScreen';
import { ProfileScreen } from './src/screens/ProfileScreen';
import { registerUnauthorizedHandler } from './src/services/api';
import {
  shopkeeperService,
  ShopkeeperShopInfo,
  ShopkeeperUserInfo
} from './src/services/shopkeeperService';
import {
  ACTION_ACCEPT_ORDER,
  ACTION_DECLINE_ORDER,
  configureShopkeeperNotificationChannelsAndActions,
  ensureNotificationHandlerConfigured,
  registerShopkeeperPushToken,
  stopOrderSirenLoop,
  unregisterShopkeeperPushToken
} from './src/services/shopkeeperNotificationService';
import { shopkeeperSocketService } from './src/services/shopkeeperSocketService';

const STORAGE_KEY = '@jesfi_shopkeeper_session_v1';

ensureNotificationHandlerConfigured();

export default function App() {
  const [booting, setBooting] = useState(true);
  const [token, setToken] = useState<string>('');
  const [user, setUser] = useState<ShopkeeperUserInfo | null>(null);
  const [shop, setShop] = useState<ShopkeeperShopInfo | null>(null);
  const [refreshSignal, setRefreshSignal] = useState(0);
  const [activeScreen, setActiveScreen] = useState<'dashboard' | 'profile'>('dashboard');
  const expoPushTokenRef = useRef<string | null>(null);
  const tokenRef = useRef<string>('');

  useEffect(() => {
    tokenRef.current = token;
  }, [token]);

  const handleLogout = useCallback(async () => {
    const activeTok = tokenRef.current;
    const pushTok = expoPushTokenRef.current;
    expoPushTokenRef.current = null;
    stopOrderSirenLoop();
    shopkeeperSocketService.disconnect();
    setActiveScreen('dashboard');
    setToken('');
    setUser(null);
    setShop(null);
    await AsyncStorage.removeItem(STORAGE_KEY).catch(() => {});
    if (activeTok && pushTok) {
      unregisterShopkeeperPushToken(activeTok, pushTok);
    }
  }, []);

  useEffect(() => {
    registerUnauthorizedHandler(() => {
      handleLogout();
    });
    return () => registerUnauthorizedHandler(null);
  }, [handleLogout]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (activeScreen === 'profile') {
        setActiveScreen('dashboard');
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [activeScreen]);

  useEffect(() => {
    configureShopkeeperNotificationChannelsAndActions();
    AsyncStorage.getItem(STORAGE_KEY)
      .then((raw) => {
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (parsed?.token && parsed?.user && parsed?.shop) {
          setToken(parsed.token);
          setUser(parsed.user);
          setShop(parsed.shop);
          shopkeeperService
            .getProfile(parsed.token)
            .then((fresh) => {
              if (fresh?.user) setUser(fresh.user);
              if (fresh?.shop) setShop(fresh.shop);
            })
            .catch(() => {});
        }
      })
      .catch(() => {})
      .finally(() => setBooting(false));
  }, []);

  const applyShopStatusUpdate = useCallback((isAcceptingOrders: boolean) => {
    setShop((prev) => {
      if (!prev) return prev;
      const updated = { ...prev, isAcceptingOrders };
      AsyncStorage.getItem(STORAGE_KEY)
        .then((raw) => {
          if (!raw) return;
          const parsed = JSON.parse(raw);
          AsyncStorage.setItem(STORAGE_KEY, JSON.stringify({ ...parsed, shop: updated })).catch(() => {});
        })
        .catch(() => {});
      return updated;
    });
  }, []);

  useEffect(() => {
    if (!token) return;
    shopkeeperSocketService.connect(token);

    const unsubShopStatus = shopkeeperSocketService.on('shop:status_changed', (payload: any) => {
      if (!payload || typeof payload.isAcceptingOrders !== 'boolean') return;
      setShop((prev) => {
        if (!prev) return prev;
        if (payload.shopId && String(payload.shopId) !== String(prev.id)) {
          return prev;
        }
        const updated = { ...prev, isAcceptingOrders: payload.isAcceptingOrders };
        AsyncStorage.getItem(STORAGE_KEY)
          .then((raw) => {
            if (!raw) return;
            const parsed = JSON.parse(raw);
            AsyncStorage.setItem(STORAGE_KEY, JSON.stringify({ ...parsed, shop: updated })).catch(() => {});
          })
          .catch(() => {});
        return updated;
      });
    });

    const appSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        shopkeeperService
          .getProfile(token)
          .then((fresh) => {
            if (fresh?.shop) setShop(fresh.shop);
          })
          .catch(() => {});
      }
    });

    return () => {
      unsubShopStatus();
      appSub.remove();
    };
  }, [token]);

  useEffect(() => {
    if (!token) return;
    registerShopkeeperPushToken(token).then((tok) => {
      if (tok) expoPushTokenRef.current = tok;
    });

    const sub = Notifications.addNotificationResponseReceivedListener(async (response) => {
      const actionId = response.actionIdentifier;
      const data: any = response.notification.request.content.data || {};
      const orderId = data?.orderId ? String(data.orderId) : '';
      if (!orderId) return;

      if (actionId === ACTION_ACCEPT_ORDER) {
        stopOrderSirenLoop();
        try {
          await shopkeeperService.acceptOrder(orderId, token);
          setRefreshSignal((n) => n + 1);
        } catch {}
      } else if (actionId === ACTION_DECLINE_ORDER) {
        stopOrderSirenLoop();
        try {
          await shopkeeperService.declineOrder(orderId, 'Declined from notification', token);
          setRefreshSignal((n) => n + 1);
        } catch {}
      } else {
        setRefreshSignal((n) => n + 1);
      }
    });

    return () => {
      sub.remove();
    };
  }, [token]);

  const handleLoginSuccess = async (session: {
    token: string;
    user: ShopkeeperUserInfo;
    shop: ShopkeeperShopInfo;
  }) => {
    setToken(session.token);
    setUser(session.user);
    setShop(session.shop);
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(session)).catch(() => {});
  };

  if (booting) {
    return (
      <SafeAreaProvider>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFE500' }}>
          <ActivityIndicator size="large" color="#171717" />
        </View>
      </SafeAreaProvider>
    );
  }

  return (
    <ErrorBoundary>
      <SafeAreaProvider>
        {token && user && shop ? (
          activeScreen === 'profile' ? (
            <ProfileScreen
              token={token}
              user={user}
              shop={shop}
              onBack={() => setActiveScreen('dashboard')}
              onShopStatusChange={applyShopStatusUpdate}
              onLogout={handleLogout}
            />
          ) : (
            <OrdersDashboardScreen
              token={token}
              user={user}
              shop={shop}
              onOpenProfile={() => setActiveScreen('profile')}
              refreshSignal={refreshSignal}
            />
          )
        ) : (
          <LoginScreen onLoginSuccess={handleLoginSuccess} />
        )}
      </SafeAreaProvider>
    </ErrorBoundary>
  );
}
