import React, { useEffect, useRef, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, ScrollView, Alert, BackHandler, Linking, ActivityIndicator, Platform, AppState, LogBox } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

// Ignore unprovisioned Mappls license notifications in development LogBox
LogBox.ignoreLogs([
  'setLogoGravity: Method not Provisioned',
  'Mappls error setLogoGravity: Method not Provisioned',
  'Method not Provisioned',
  'Mappls error',
  'Failed to load tile',
  'HTTP status code 422',
]);
import * as Location from 'expo-location';
import * as ExpoSplashScreen from 'expo-splash-screen';
import { io } from 'socket.io-client';
import { ThemeProvider } from './src/design-system';
import { DesignSystemShowcase } from './src/design-system/showcase/DesignSystemShowcase';
import { SplashScreen } from './src/features/launch/SplashScreen';
import { AnimatedSplash } from './src/components/AnimatedSplash';
import { ErrorBoundary } from './src/components/ErrorBoundary';
import { JesFiDialogModal } from './src/components/JesFiDialogModal';
import { WelcomeScreen, OtpVerificationScreen, authService, decodeJwtPayload } from './src/features/auth';
import { INITIAL_AUTH_MODE } from './src/config/authConfig';
import { HomeScreen, HomeBottomNavigation, AllNearbyShopsScreen } from './src/features/home';
import { CategoriesScreen } from './src/features/categories';
import { SearchScreen } from './src/features/search';
import { ShopStorefrontScreen } from './src/features/shop';
import { ProductDetailScreen } from './src/features/product';
import { CartScreen } from './src/features/cart';
import { CheckoutScreen, PaymentSelectionScreen, OrderConfirmationScreen } from './src/features/checkout';
import { OrdersScreen, OrderDetailsScreen } from './src/features/orders';
import { OrderTrackingScreen } from './src/features/tracking';
import {
  ShoppingSlipScreen,
  ShoppingSlipSuccessScreen,
  MyShoppingSlipsScreen,
  ShoppingSlipDetailsScreen,
} from './src/features/slips';
import {
  ProfileScreen,
  MyAddressesScreen,
  WishlistScreen,
  JesfiCoinsScreen,
} from './src/features/profile';
import { NotificationsScreen } from './src/features/notifications';
import { wishlistService } from './src/services/wishlistService';
import { notificationService } from './src/services/notificationService';
import {
  registerCustomerExpoPushToken,
  subscribeToCustomerNotificationTaps
} from './src/services/pushNotificationSetup';
import { shopDiscoveryService } from './src/services/shopDiscoveryService';
import { addressService } from './src/services/addressService';
import { Icon } from './src/design-system/components/Navigation/Icon';
import { cartStorageService } from './src/services/cartStorageService';
import { authStorageService } from './src/services/authStorageService';
import { useFonts } from 'expo-font';
import { CUSTOM_FONT_MAP } from './src/design-system/theme/fonts';
import { DevDiagnosticsBanner } from './src/components/DevDiagnosticsBanner';
import { API_URL, networkConfig } from './src/services/api';

// Prevent the native splash screen from auto-hiding until initial preparation is ready
ExpoSplashScreen.preventAutoHideAsync().catch(() => { });

const API = API_URL;
const C = { yellow: '#FFE500', black: '#171717', bg: '#F7F7F5', red: '#E52222', muted: '#707070', green: '#16834A' };

function MainApp({ fontsLoaded = false, fontError = null }) {
  const [token, setToken] = useState(''), [me, setMe] = useState(null), [isRestoringAuth, setIsRestoringAuth] = useState(true), [mode, setMode] = useState('login');
  const [authView, setAuthView] = useState('welcome'); // 'welcome' | 'otp' | 'legacy'
  const [pendingAuth, setPendingAuth] = useState({ authType: INITIAL_AUTH_MODE, identifier: '', phone: '' });
  const [showDesignSystem, setShowDesignSystem] = useState(false);
  const [email, setEmail] = useState(''), [password, setPassword] = useState(''), [name, setName] = useState(''), [phone, setPhone] = useState('');
  const [products, setProducts] = useState([]), [cart, setCart] = useState([]), [orders, setOrders] = useState([]), [riders, setRiders] = useState([]);
  const [cartShop, setCartShop] = useState(null), [selectedShop, setSelectedShop] = useState(null);
  const [selectedProduct, setSelectedProduct] = useState(null), [productDetailSourceTab, setProductDetailSourceTab] = useState('home');
  const [tab, _setTab] = useState('shop');
  const tabRef = useRef('shop');
  const navHistoryRef = useRef([]);
  const selectedProductRef = useRef(null);
  const selectedShopRef = useRef(null);
  const [dialogState, setDialogState] = useState({
    visible: false,
    title: '',
    message: '',
    icon: 'alert-circle-outline',
    confirmText: 'OK',
    cancelText: '',
    onConfirm: null
  });

  useEffect(() => {
    selectedProductRef.current = selectedProduct;
  }, [selectedProduct]);

  useEffect(() => {
    selectedShopRef.current = selectedShop;
  }, [selectedShop]);

  const normalizeRootTab = (t) => (t === 'shop' ? 'home' : t);

  const setTab = (nextTab) => {
    const current = normalizeRootTab(tabRef.current);
    const target = normalizeRootTab(nextTab);
    if (current === target) return;

    if (target === 'home' || target === 'order_confirmed') {
      navHistoryRef.current = [];
    } else if (current && current !== 'order_confirmed') {
      const stack = navHistoryRef.current;
      // Prevent navigation cycles (e.g., cart -> storefront -> cart):
      // if target tab is already in history, unwind back to it instead of stacking a loop
      const existingIdx = stack.findIndex((entry) => entry && entry.tab === target);
      if (existingIdx !== -1) {
        navHistoryRef.current = stack.slice(0, existingIdx);
      } else {
        const top = stack[stack.length - 1];
        const curPid = selectedProductRef.current?._id || selectedProductRef.current?.id || null;
        const topPid = top?.product?._id || top?.product?.id || null;
        const curSid = selectedShopRef.current?._id || selectedShopRef.current?.id || null;
        const topSid = top?.shop?._id || top?.shop?.id || null;

        if (!top || top.tab !== current || topPid !== curPid || topSid !== curSid) {
          stack.push({
            tab: current,
            product: selectedProductRef.current,
            shop: selectedShopRef.current
          });
        }
        if (stack.length > 30) stack.shift();
      }
    }

    tabRef.current = nextTab;
    _setTab(nextTab);
  };

  const goBack = (fallback = 'home') => {
    const current = normalizeRootTab(tabRef.current);
    const stack = navHistoryRef.current;

    // Going back from My Cart should return cleanly to Home without cycling back through Shop
    if (current === 'cart') {
      navHistoryRef.current = [];
      tabRef.current = 'home';
      _setTab('home');
      return true;
    }

    // Going back from Live Tracking should always open the Orders page cleanly
    if (current === 'tracking') {
      navHistoryRef.current = [];
      tabRef.current = 'orders';
      _setTab('orders');
      refreshOrders();
      return true;
    }

    // Going back from Order Confirmation goes cleanly to Home
    if (current === 'order_confirmed') {
      setLastConfirmedOrder(null);
      navHistoryRef.current = [];
      tabRef.current = 'home';
      _setTab('home');
      return true;
    }

    if (stack.length > 0) {
      const prev = stack.pop();
      if (prev && prev.tab) {
        if (prev.product !== undefined) {
          selectedProductRef.current = prev.product;
          setSelectedProduct(prev.product);
        }
        if (prev.shop !== undefined) {
          selectedShopRef.current = prev.shop;
          setSelectedShop(prev.shop);
        }
        tabRef.current = prev.tab;
        _setTab(prev.tab);
        return true;
      }
    }

    if (current !== 'home') {
      const target = normalizeRootTab(fallback);
      tabRef.current = target;
      _setTab(target);
      return true;
    }

    return false;
  };

  const showDialog = ({
    title,
    message,
    icon = 'alert-circle-outline',
    confirmText = 'OK',
    cancelText = '',
    onConfirm = null
  }) => {
    setDialogState({
      visible: true,
      title,
      message,
      icon,
      confirmText,
      cancelText,
      onConfirm
    });
  };

  function openProductDetail(p, fromTab = 'home') {
    setSelectedProduct(p);
    setProductDetailSourceTab(fromTab);
    setTab('product-details');
  }
  const [lastConfirmedOrder, setLastConfirmedOrder] = useState(null);
  const [pendingCheckoutData, setPendingCheckoutData] = useState(null);
  const [selectedOrderId, setSelectedOrderId] = useState(null);
  const [selectedOrderData, setSelectedOrderData] = useState(null);
  const [trackingOrderId, setTrackingOrderId] = useState(null);
  const [submittedSlip, setSubmittedSlip] = useState(null);
  const [selectedSlipId, setSelectedSlipId] = useState(null);
  const [selectedSlipData, setSelectedSlipData] = useState(null);
  const [slipReturnTab, setSlipReturnTab] = useState('profile');
  const [categories, setCategories] = useState(['All']), [category, setCategory] = useState('All'), [categoriesPageCategory, setCategoriesPageCategory] = useState('All'), [search, setSearch] = useState('');
  const [addresses, setAddresses] = useState([]), [addressLabel, setAddressLabel] = useState('Home'), [selectedAddressId, setSelectedAddressId] = useState(''), [editingAddressId, setEditingAddressId] = useState('');
  const [address, setAddress] = useState(''), [coords, setCoords] = useState(null), [busy, setBusy] = useState(false), [isLocating, setIsLocating] = useState(false);
  const [activeTowns, setActiveTowns] = useState([]);
  const [wishlistIds, setWishlistIds] = useState([]);
  const [unreadNotificationCount, setUnreadNotificationCount] = useState(0);
  const expoPushTokenRef = useRef(null);
  const paymentSubmittingRef = useRef(false);
  const [socket, setSocket] = useState(null);
  const watchedOrderIdsRef = useRef(new Set());
  const headers = () => ({ 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) });
  async function api(path, opts = {}) {
    const apiPath = path.startsWith('/api/') ? path : '/api' + path;
    const timeoutMs = typeof opts?.timeoutMs === 'number' ? opts.timeoutMs : 20000;
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    let timedOut = false;
    const timer = controller
      ? setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, timeoutMs)
      : null;
    try {
      const r = await fetch(networkConfig.getServerRootUrl() + apiPath, {
        ...opts,
        headers: { ...headers(), ...(opts.headers || {}) },
        ...(controller && !opts.signal ? { signal: controller.signal } : {})
      });
      const raw = await r.json().catch(() => ({}));
      const d = raw && typeof raw === 'object' ? raw : {};
      if (!r.ok) {
        const err = new Error(d.message || 'Request failed (' + r.status + ')');
        err.status = r.status;
        if (d.code) err.code = d.code;
        throw err;
      }
      return d;
    } catch (e) {
      if (e?.status) throw e;
      if (timedOut || e?.name === 'AbortError') {
        const timeoutErr = new Error('Request timed out. Please check your internet connection.');
        timeoutErr.isTimeout = true;
        timeoutErr.isNetworkError = true;
        throw timeoutErr;
      }
      throw e;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  function notice(t) {
    showDialog({
      title: 'JesFi',
      message: String(t || ''),
      icon: 'information-circle-outline',
      confirmText: 'OK'
    });
  }

  useEffect(() => {
    const onHardwareBack = () => {
      if (showDesignSystem) {
        setShowDesignSystem(false);
        return true;
      }
      if (dialogState.visible) {
        setDialogState((prev) => ({ ...prev, visible: false }));
        return true;
      }
      if (!token || !me) {
        if (authView === 'otp' || authView === 'legacy') {
          setAuthView('welcome');
          return true;
        }
        return false;
      }
      if (paymentSubmittingRef.current) {
        return true;
      }
      const handled = goBack('home');
      if (handled) return true;

      if (normalizeRootTab(tabRef.current) === 'home') {
        showDialog({
          title: 'Exit JesFi?',
          message: 'Are you sure you want to exit the app?',
          icon: 'exit-outline',
          cancelText: 'No',
          confirmText: 'Yes',
          onConfirm: () => BackHandler.exitApp()
        });
        return true;
      }

      return false;
    };

    const sub = BackHandler.addEventListener('hardwareBackPress', onHardwareBack);
    return () => sub.remove();
  }, [showDesignSystem, dialogState.visible, token, me, authView]);
  // Legacy discovery fallback is loaded lazily only for legacy admin/rider roles inside MainApp
  useEffect(() => {
    if (me && me.role && me.role !== 'customer' && me.role !== 'guest') {
      loadProducts();
      loadCategories();
    }
  }, [me?.role]);

  // Load active Super Admin towns for dynamic nearest hub calculation
  useEffect(() => {
    let isMounted = true;
    (async () => {
      try {
        const towns = await shopDiscoveryService.getActiveTowns();
        if (isMounted && Array.isArray(towns) && towns.length > 0) {
          setActiveTowns(towns);
        }
      } catch (e) {
        console.warn('Could not load active towns:', e);
      }
    })();
    return () => { isMounted = false; };
  }, []);

  // Dynamically calculate nearest town location, distance in km, and delivery time estimate (authoritative Mappls road route)
  const [nearestTownInfo, setNearestTownInfo] = useState({
    deliveryTimeEstimate: '15 mins',
    deliveryDistanceLabel: '1.2 km from Mangaldai',
    distanceKm: 1.2,
    isWithinServiceRadius: true,
    town: { name: 'Mangaldai' }
  });

  useEffect(() => {
    let isMounted = true;
    if (coords && Number.isFinite(coords.lat) && Number.isFinite(coords.lng)) {
      // 1. Instant local baseline calculation
      if (activeTowns.length > 0) {
        const localCalc = shopDiscoveryService.calculateNearestTownLocation(coords.lat, coords.lng, activeTowns);
        if (localCalc && isMounted) setNearestTownInfo(localCalc);
      }

      // 2. Authoritative backend Mappls road-routing calculation
      shopDiscoveryService.getNearestTown(coords.lat, coords.lng).then(roadResult => {
        if (isMounted && roadResult) {
          setNearestTownInfo(roadResult);
        }
      }).catch(() => { });
    }
    return () => { isMounted = false; };
  }, [coords, activeTowns]);

  // Restore active delivery location from storage on startup
  useEffect(() => {
    let isMounted = true;
    (async () => {
      try {
        const savedLoc = await addressService.loadActiveLocation();
        if (isMounted && savedLoc && savedLoc.coords && Number.isFinite(savedLoc.coords.lat) && Number.isFinite(savedLoc.coords.lng)) {
          setCoords(savedLoc.coords);
          setAddress(savedLoc.address);
          setAddressLabel(savedLoc.label || 'Current Location');
          if (savedLoc.addressId) setSelectedAddressId(savedLoc.addressId);
        }
      } catch (e) {
        console.warn('Could not restore active location:', e);
      }
    })();
    return () => { isMounted = false; };
  }, []);

  // Prompt for GPS location access once after customer login if no location is saved yet
  const hasPromptedGpsRef = useRef(false);
  useEffect(() => {
    if (me && me.role === 'customer' && !coords && !hasPromptedGpsRef.current) {
      hasPromptedGpsRef.current = true;
      handleUseCurrentLocation().catch(() => { });
    }
  }, [me?.id, me?._id, me?.role, coords]);

  // Session persistence: Restore authenticated session on startup with instant local hydration
  // for valid unexpired customer JWTs, followed by authoritative /api/auth/me validation
  useEffect(() => {
    let isMounted = true;
    (async () => {
      let hydratedLocally = false;
      try {
        const saved = await authStorageService.loadAuth();
        if (isMounted && saved && saved.token && saved.user) {
          const payload = decodeJwtPayload(saved.token);
          const isLocallyValidCustomerJwt = Boolean(
            payload &&
            (!payload.exp || Date.now() < payload.exp * 1000) &&
            (!payload.role || payload.role === 'customer') &&
            saved.user.role === 'customer'
          );

          if (isLocallyValidCustomerJwt) {
            hydratedLocally = true;
            setToken(saved.token);
            setMe(saved.user);
            setIsRestoringAuth(false);
          }

          // Authoritatively validate token with backend /api/auth/me
          const validated = await authService.validateSession(saved.token);
          if (isMounted && validated.success && validated.user) {
            const activeToken = validated.token || saved.token;
            if (activeToken !== saved.token || !hydratedLocally) {
              setToken(activeToken);
            }
            setMe(validated.user);
            authStorageService.saveAuth(activeToken, validated.user).catch(() => { });
          } else if (isMounted && validated.isNetworkError) {
            // Keep customer signed in on temporary network outage
            if (!hydratedLocally) {
              setToken(saved.token);
              setMe(saved.user);
            }
          } else if (isMounted && (validated.status === 401 || validated.status === 403)) {
            // Explicitly rejected or deactivated: clean up storage
            await authStorageService.clearAuth().catch(() => { });
            setToken('');
            setMe(null);
          }
        }
      } catch (e) {
        console.warn('Could not restore auth session:', e);
      } finally {
        if (isMounted) {
          setIsRestoringAuth(false);
        }
      }
    })();
    return () => { isMounted = false; };
  }, []);

  // Unified customer logout handler
  async function handleLogout() {
    const currentToken = token;
    setToken('');
    setMe(null);
    setAuthView('welcome');
    setPendingAuth({ authType: INITIAL_AUTH_MODE, identifier: '', phone: '' });
    setAddresses([]);
    setSelectedAddressId('');
    setAddress('');
    setCoords(null);
    setCartShop(null);
    setCart([]);
    setOrders([]);
    setSelectedShop(null);
    setSelectedProduct(null);
    setPendingCheckoutData(null);
    setLastConfirmedOrder(null);
    setSelectedOrderId(null);
    setSelectedOrderData(null);
    setTrackingOrderId(null);
    setSubmittedSlip(null);
    setSelectedSlipId(null);
    setSelectedSlipData(null);
    setWishlistIds([]);
    setUnreadNotificationCount(0);
    navHistoryRef.current = [];
    hasPromptedGpsRef.current = false;
    watchedOrderIdsRef.current.clear();
    setTab('home');
    trackingSocketService.disconnect();
    if (socket) {
      socket.disconnect();
      setSocket(null);
    }
    await Promise.all([
      authStorageService.clearAuth().catch(() => { }),
      cartStorageService.clearCartState().catch(() => { })
    ]);
    if (currentToken && !currentToken.startsWith('guest_') && expoPushTokenRef.current) {
      notificationService.unregisterPushToken(currentToken, expoPushTokenRef.current).catch(() => { });
      expoPushTokenRef.current = null;
    }
  }

  // Cart persistence: Restore saved cart on startup
  useEffect(() => {
    let isMounted = true;
    (async () => {
      try {
        const saved = await cartStorageService.loadCartState();
        if (isMounted && saved && Array.isArray(saved.items) && saved.items.length > 0) {
          setCart(saved.items);
          if (saved.shop) {
            setCartShop(saved.shop);
          }
        }
      } catch (e) {
        console.warn('Could not restore persisted cart:', e);
      }
    })();
    return () => { isMounted = false; };
  }, []);

  // Cart persistence: Save cart changes automatically
  useEffect(() => {
    cartStorageService.saveCartState(cartShop, cart).catch(() => { });
  }, [cart, cartShop]);

  // Wishlist sync
  useEffect(() => {
    if (token && me?.role === 'customer' && !token.startsWith('guest_')) {
      wishlistService.fetchWishlist(token)
        .then(items => {
          if (Array.isArray(items)) {
            setWishlistIds(items.map(x => String(x.productId || x.product?._id)));
          }
        })
        .catch(() => { });
    } else {
      setWishlistIds([]);
    }
  }, [token, me?.role]);

  const handleToggleWishlist = async (product) => {
    if (!token || me?.role === 'guest' || token.startsWith('guest_')) {
      Alert.alert(
        'Sign In Required',
        'Please sign in with your mobile number to save products to your wishlist.',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Sign In', onPress: () => { setToken(''); setMe(null); setAuthView('welcome'); } }
        ]
      );
      return;
    }
    const pid = String(product._id || product.id);
    const isSaved = wishlistIds.includes(pid);
    setWishlistIds(old => isSaved ? old.filter(x => x !== pid) : [...old, pid]);
    try {
      if (isSaved) {
        await wishlistService.removeFromWishlist(pid, token);
      } else {
        await wishlistService.addToWishlist(pid, token);
      }
    } catch {
      // Rollback
      if (token) {
        wishlistService.fetchWishlist(token).then(items => {
          if (Array.isArray(items)) setWishlistIds(items.map(x => String(x.productId || x.product?._id)));
        }).catch(() => { });
      }
    }
  };
  useEffect(() => { if (token && me?.role === 'customer' && !token.startsWith('guest_')) loadAddresses() }, [token, me?.role]);
  useEffect(() => {
    if (token && me?.role === 'customer' && !token.startsWith('guest_')) {
      notificationService.fetchUnreadCount(token).then(setUnreadNotificationCount).catch(() => { });
      registerCustomerExpoPushToken(token).then((pushToken) => {
        if (pushToken) expoPushTokenRef.current = pushToken;
      }).catch(() => { });
    } else {
      setUnreadNotificationCount(0);
    }
  }, [token, me?.role]);

  useEffect(() => {
    if (!token || me?.role !== 'customer') return;
    return subscribeToCustomerNotificationTaps(({ screen, orderId, slipId }) => {
      if (screen === 'OrderTracking' && orderId) {
        setTrackingOrderId(orderId);
        setTab('tracking');
      } else if ((screen === 'OrderDetails' || orderId) && orderId) {
        setSelectedOrderId(orderId);
        setTab('order_details');
      } else if (slipId) {
        setSelectedSlipId(slipId);
        setTab('slip_details');
      } else if (screen === 'Notifications') {
        setTab('notifications');
      } else if (screen === 'Orders') {
        setTab('orders');
      } else if (screen === 'Category') {
        setTab('categories');
      } else {
        setTab('home');
      }
    });
  }, [token, me?.role]);
  useEffect(() => {
    if (!token || token.startsWith('guest_') || me?.role === 'guest') return;
    if (me?.role && me.role !== 'customer') {
      Alert.alert('Access Restricted', 'This application is for customers only. Please use the JesFi Rider or Admin portal.');
      handleLogout().catch(() => { });
      return;
    }
    if (me?.role === 'customer') {
      refreshOrders();
    }
  }, [token, me?.role, me?.id, me?._id]);
  async function refreshCartShopStatus() {
    const targetShopId = cartShop?.id || cartShop?._id;
    if (!targetShopId) return;
    try {
      const refreshed = await shopDiscoveryService.getShopById(targetShopId);
      if (refreshed) {
        setCartShop(prev => prev ? ({
          ...prev,
          isActive: refreshed.isActive !== undefined ? refreshed.isActive : true,
          isAcceptingOrders: refreshed.isAcceptingOrders !== undefined ? refreshed.isAcceptingOrders : true
        }) : null);
      }
    } catch { }
  }

  // AppState lifecycle: refresh authoritative availability on return from background
  useEffect(() => {
    const subscription = AppState.addEventListener('change', nextAppState => {
      if (nextAppState === 'active') {
        shopDiscoveryService.clearCache();
        refreshCartShopStatus();
      }
    });
    return () => {
      subscription.remove();
    };
  }, [cartShop?.id]);

  const activeCustomerTownId =
    (me?.town && typeof me.town === 'object' ? me.town._id || me.town.id : me?.town) || '';

  useEffect(() => {
    if (!token || token.startsWith('guest_')) return;
    const socketUrl = networkConfig.getSocketUrl();
    watchedOrderIdsRef.current.clear();
    const s = io(socketUrl, {
      transports: ['websocket', 'polling'],
      auth: { token },
      extraHeaders: { Authorization: 'Bearer ' + token },
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1500,
      reconnectionDelayMax: 15000,
      randomizationFactor: 0.5
    });

    s.on('order:updated', o => {
      const statusText = typeof o?.status === 'string' ? o.status.replace(/_/g, ' ') : 'updated';
      notice('Order ' + statusText);
      refreshOrders();
    });
    s.on('rider:location', () => { refreshOrders(); });
    s.on('notification:new', () => {
      setUnreadNotificationCount(prev => prev + 1);
    });

    // Real-time synchronization: handle scoped shop operational changes
    s.on('shop:status_changed', payload => {
      shopDiscoveryService.notifyShopStatusChange(payload);

      setSelectedShop(prev => {
        if (!prev) return null;
        const prevId = prev.id || prev._id;
        if (prevId === payload.shopId) {
          return {
            ...prev,
            ...(payload.isAcceptingOrders !== undefined ? { isAcceptingOrders: payload.isAcceptingOrders } : {}),
            ...(payload.isActive !== undefined ? { isActive: payload.isActive } : {})
          };
        }
        return prev;
      });

      setCartShop(prev => {
        if (!prev) return null;
        const prevId = prev.id || prev._id;
        if (prevId === payload.shopId) {
          return {
            ...prev,
            ...(payload.isAcceptingOrders !== undefined ? { isAcceptingOrders: payload.isAcceptingOrders } : {}),
            ...(payload.isActive !== undefined ? { isActive: payload.isActive } : {})
          };
        }
        return prev;
      });
    });

    // Socket.IO v4 Manager event on reconnect
    if (s.io && typeof s.io.on === 'function') {
      s.io.on('reconnect', () => {
        watchedOrderIdsRef.current.clear();
        shopDiscoveryService.clearCache();
        refreshCartShopStatus();
        if (activeCustomerTownId) {
          s.emit('town:join', { townId: activeCustomerTownId });
        }
      });
    }

    s.on('connect', () => {
      if (activeCustomerTownId) {
        s.emit('town:join', { townId: activeCustomerTownId });
      }
    });

    setSocket(s);
    return () => {
      watchedOrderIdsRef.current.clear();
      s.disconnect();
    };
  }, [token, activeCustomerTownId]);

  useEffect(() => {
    if (!socket || !token || !Array.isArray(orders) || orders.length === 0) return;
    orders.forEach(o => {
      if (!o) return;
      const oid = o._id || o.id;
      if (!oid) return;
      if (o.status === 'delivered' || o.status === 'cancelled') return;
      if (watchedOrderIdsRef.current.has(oid)) return;
      watchedOrderIdsRef.current.add(oid);
      socket.emit('order:watch', { orderId: oid, token });
    });
  }, [socket, orders, token]);
  async function loadProducts(nextSearch = search, nextCategory = category, nextCoords = coords) {
    try {
      const q = new URLSearchParams();
      if (nextSearch.trim()) q.set('search', nextSearch.trim());
      if (nextCategory && nextCategory !== 'All') q.set('category', nextCategory);
      if (nextCoords && Number.isFinite(nextCoords.lat) && Number.isFinite(nextCoords.lng)) {
        q.set('lat', String(nextCoords.lat));
        q.set('lng', String(nextCoords.lng));
        q.set('sort', 'distance_asc');
      }
      q.set('limit', '10');
      const res = await api('/products' + (q.toString() ? '?' + q.toString() : ''));
      const items = Array.isArray(res) ? res : (Array.isArray(res?.data) ? res.data : []);
      setProducts(items);
    } catch (e) {
      notice('Cannot reach JesFi server: ' + e.message);
    }
  }

  async function loadCategories() {
    try {
      const res = await api('/products/categories');
      const raw = Array.isArray(res) ? res : (Array.isArray(res?.data) ? res.data : []);
      const clean = raw.filter(Boolean);
      setCategories(clean.includes('All') ? clean : ['All', ...clean]);
    } catch {
      setCategories(['All']);
    }
  }

  async function loadAddresses() {
    try {
      const res = await api('/addresses');
      const list = Array.isArray(res) ? res : (Array.isArray(res?.data) ? res.data : []);
      setAddresses(list);
      const preferred = list.find(a => a.isDefault) || list[0];
      if (preferred && !selectedAddressId) {
        setSelectedAddressId(preferred._id || preferred.id);
        setAddress(preferred.address);
        setCoords({ lat: preferred.lat, lng: preferred.lng });
        setAddressLabel(preferred.label);
      }
    } catch (e) {
      notice('Could not load saved addresses: ' + e.message);
    }
  }

  function chooseAddress(a) {
    const newCoords = { lat: a.lat, lng: a.lng };
    const newAddress = a.address;
    const newLabel = a.label;
    const newId = a._id || a.id;

    setSelectedAddressId(newId);
    setAddress(newAddress);
    setCoords(newCoords);
    setAddressLabel(newLabel);

    addressService.saveActiveLocation({
      coords: newCoords,
      address: newAddress,
      label: newLabel,
      addressId: newId
    }).catch(() => { });

    shopDiscoveryService.clearCache();
    if (me?.role && me.role !== 'customer' && me.role !== 'guest') {
      loadProducts(search, category, newCoords);
    }
  }

  async function handleUseCurrentLocation() {
    setIsLocating(true);
    try {
      const result = await addressService.requestCurrentGpsAddress(token);
      setCoords(result.coords);
      setAddress(result.formattedAddress);
      setAddressLabel(result.label);
      if (result.addressId) {
        setSelectedAddressId(result.addressId);
      }

      // Auto-refresh address book if saved to user profile
      if (result.autoSaved && token && !token.startsWith('guest_')) {
        await loadAddresses();
      }

      // Instantly refresh nearest shops and products for new GPS location
      shopDiscoveryService.clearCache();
      if (me?.role && me.role !== 'customer' && me.role !== 'guest') {
        loadProducts(search, category, result.coords);
      }
      notice('GPS Location active: ' + result.formattedAddress);
    } catch (err) {
      notice(err.message || 'Could not acquire GPS location.');
    } finally {
      setIsLocating(false);
    }
  }

  async function saveAddress() {
    if (!addressLabel.trim() || !address.trim() || !coords) return notice('Enter an address and select a GPS location first');
    setBusy(true);
    try {
      const existing = addresses.find(a => (a._id || a.id) === editingAddressId);
      const payload = { label: addressLabel, address, lat: coords.lat, lng: coords.lng, isDefault: existing ? existing.isDefault : addresses.length === 0 };
      const saved = await api(editingAddressId ? '/addresses/' + editingAddressId : '/addresses', { method: editingAddressId ? 'PATCH' : 'POST', body: JSON.stringify(payload) });
      const list = await api('/addresses');
      const addressList = Array.isArray(list) ? list : (Array.isArray(list?.data) ? list.data : []);
      setAddresses(addressList);
      chooseAddress(saved);
      setEditingAddressId('');
      notice(editingAddressId ? 'Delivery address updated' : 'Delivery address saved');
    } catch (e) {
      notice(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function makeDefaultAddress(id) {
    try {
      await api('/addresses/' + id + '/default', { method: 'PATCH' });
      await loadAddresses();
      notice('Default address updated');
    } catch (e) {
      notice(e.message);
    }
  }

  async function removeAddress(id) {
    try {
      await api('/addresses/' + id, { method: 'DELETE' });
      const list = await api('/addresses');
      const addressList = Array.isArray(list) ? list : (Array.isArray(list?.data) ? list.data : []);
      setAddresses(addressList);
      if (selectedAddressId === id) {
        const a = addressList.find(x => x.isDefault) || addressList[0];
        if (a) chooseAddress(a);
        else {
          setSelectedAddressId('');
          setAddress('');
          setCoords(null);
        }
      }
      notice('Address deleted');
    } catch (e) {
      notice(e.message);
    }
  }

  async function auth() {
    setBusy(true);
    try {
      const d = await api('/auth/' + mode, { method: 'POST', body: JSON.stringify({ name, email, phone, password }) });
      setAddresses([]);
      setSelectedAddressId('');
      setAddress('');
      setCoords(null);
      setToken(d.token);
      setMe(d.user);
      authStorageService.saveAuth(d.token, d.user).catch(() => { });
    } catch (e) {
      notice(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function locate() {
    setBusy(true);
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== 'granted') throw Error('Location permission was not granted');
      const p = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      setCoords({ lat: p.coords.latitude, lng: p.coords.longitude });
      try {
        const places = await Location.reverseGeocodeAsync({ latitude: p.coords.latitude, longitude: p.coords.longitude });
        if (places[0]) {
          const x = places[0];
          setAddress([x.name, x.street, x.district, x.city, x.region, x.postalCode].filter(Boolean).join(', '));
        }
      } catch { }
      notice('GPS location selected. Please verify the address.');
    } catch (e) {
      notice(e.message);
    } finally {
      setBusy(false);
    }
  }

  function reconcileCartShop(nextItems) {
    if (!Array.isArray(nextItems) || nextItems.length === 0) {
      setCartShop(null);
      return;
    }
    const remainingShopIds = new Set(nextItems.map(x => String(x.shopId || '')).filter(Boolean));
    const currentShopId = cartShop?.id ? String(cartShop.id) : '';
    if (!currentShopId || !remainingShopIds.has(currentShopId)) {
      const anchor = nextItems.find(x => x.shopId) || nextItems[0];
      if (anchor && anchor.shopId) {
        setCartShop({
          id: anchor.shopId,
          name: anchor.shopName || 'Selected Shop',
          location: anchor.shopLocation || null,
          distanceKm: anchor.distanceKm ?? null,
          townId: anchor.townId || '',
          townName: anchor.townName || ''
        });
      } else {
        setCartShop(null);
      }
    }
  }

  useEffect(() => {
    reconcileCartShop(cart);
  }, [cart]);

  function add(p) {
    const pid = p.productId || p._id || p.id;
    const selectedShopId = selectedShop?.id || selectedShop?._id || '';
    const pShopId = p.shopId || p.shop?.id || p.shop?._id || (typeof p.shop === 'string' ? p.shop : '') || selectedShopId || '';
    const matchesSelectedShop = Boolean(selectedShopId && pShopId && String(selectedShopId) === String(pShopId));
    const pShopName = p.shop?.name || p.shopName || (matchesSelectedShop ? selectedShop?.name : '') || (cartShop?.id === pShopId ? cartShop?.name : '') || 'Selected Shop';
    const pShopLocation = p.shop?.location || p.shopLocation || (matchesSelectedShop ? selectedShop?.location : null) || (cartShop?.id === pShopId ? cartShop?.location : null) || null;
    const pShopDistance = p.distanceKm ?? p.shop?.distanceKm ?? (matchesSelectedShop ? selectedShop?.distanceKm : null) ?? (cartShop?.id === pShopId ? cartShop?.distanceKm : null) ?? null;

    const pTownId = p.townId || p.town?._id || p.town?.id || p.shop?.town?._id || p.shop?.town?.id || (typeof p.shop?.town === 'string' ? p.shop.town : '') || (matchesSelectedShop ? (selectedShop?.town?._id || selectedShop?.town?.id || (typeof selectedShop?.town === 'string' ? selectedShop.town : '')) : '') || cartShop?.townId || '';
    const pTownName = p.townName || p.town?.name || p.shop?.town?.name || (matchesSelectedShop ? selectedShop?.town?.name : '') || cartShop?.townName || '';

    const itemPayload = {
      productId: pid,
      quantity: 1,
      shopId: pShopId,
      shopName: pShopName,
      shopLocation: pShopLocation,
      distanceKm: pShopDistance,
      townId: pTownId,
      townName: pTownName,
      name: p.name,
      price: p.price,
      originalPrice: p.originalPrice || null,
      unit: p.unit || '',
      variantLabel: p.variantLabel || '',
      colorName: p.colorName || '',
      category: p.category || '',
      image: p.image || p.imageUrl || '',
      imageUrl: p.imageUrl || p.image || '',
      stock: p.stock !== undefined ? p.stock : 99
    };

    // Same-Town Multi-Store Cart Rule:
    // Customers can buy from different shops in the SAME town.
    // Cart items are only rejected/prompted if attempting to mix shops from DIFFERENT towns.
    const currentTownId = cartShop?.townId || cart.find(x => x.townId)?.townId || '';
    const currentTownName = cartShop?.townName || cart.find(x => x.townName)?.townName || 'another town';

    if (cart.length > 0 && currentTownId && pTownId && currentTownId !== pTownId) {
      showDialog({
        title: 'Start Cart in New Town?',
        message: `Your cart contains items from shops in ${currentTownName}. You can buy from multiple shops within the same town, but orders cannot mix products across different towns.\n\nDo you want to discard your existing cart and start shopping from ${pTownName || 'this town'}?`,
        icon: 'cart-outline',
        cancelText: 'Keep Current Cart',
        confirmText: 'Start New Cart',
        onConfirm: () => {
          setCartShop({
            id: pShopId,
            name: pShopName,
            location: pShopLocation,
            distanceKm: pShopDistance,
            townId: pTownId,
            townName: pTownName
          });
          setCart([itemPayload]);
        }
      });
      return;
    }

    // If cart was empty, bind to this shop with authoritative location, distance, and town
    if (cart.length === 0 && pShopId) {
      setCartShop({
        id: pShopId,
        name: pShopName,
        location: pShopLocation,
        distanceKm: pShopDistance,
        townId: pTownId,
        townName: pTownName
      });
    }

    setCart(old => {
      const targetColor = p.colorName || '';
      const targetVariant = p.variantLabel || '';
      const found = old.find(
        x => x.productId === pid && (x.colorName || '') === targetColor && (x.variantLabel || '') === targetVariant
      );
      if (found) {
        const maxStock = p.stock !== undefined ? p.stock : (found.stock !== undefined ? found.stock : 99);
        if (found.quantity >= maxStock) {
          notice(`Maximum available stock (${maxStock}) reached for ${p.name}`);
          return old;
        }
        return old.map(x =>
          x.productId === pid && (x.colorName || '') === targetColor && (x.variantLabel || '') === targetVariant
            ? { ...x, quantity: x.quantity + 1 }
            : x
        );
      }
      return [...old, itemPayload];
    });
  }

  function decrement(p) {
    const pid = p.productId || p._id || p.id;
    const targetColor = p.colorName || '';
    const targetVariant = p.variantLabel || '';
    setCart(old => {
      const found = old.find(
        x => x.productId === pid && (x.colorName || '') === targetColor && (x.variantLabel || '') === targetVariant
      );
      if (!found) return old;
      if (found.quantity <= 1) {
        const updated = old.filter(
          x => !(x.productId === pid && (x.colorName || '') === targetColor && (x.variantLabel || '') === targetVariant)
        );
        if (updated.length === 0) setCartShop(null);
        return updated;
      }
      return old.map(x =>
        x.productId === pid && (x.colorName || '') === targetColor && (x.variantLabel || '') === targetVariant
          ? { ...x, quantity: x.quantity - 1 }
          : x
      );
    });
  }

  async function checkout() {
    if (!me || me.role !== 'customer') return notice('Please sign in with a customer account');
    if (!cart.length) return notice('Your cart is empty');
    if (!address.trim() || !coords) return notice('Enter your full address and select a GPS map location');

    // Out-of-zone check: Allow app exploration, but block order placement if address exceeds bike delivery zone
    if (nearestTownInfo && nearestTownInfo.isWithinServiceRadius === false) {
      return notice(`Delivery unavailable for this address (${nearestTownInfo.distanceKm} km away). JesFi operates within a 20 km bike delivery zone in Darrang District. You can continue browsing items in the app.`);
    }

    setBusy(true);
    try {
      const payload = {
        items: cart,
        customerName: name || me.name,
        phone,
        address,
        deliveryLocation: coords
      };
      if (cartShop?.id) {
        payload.shopId = cartShop.id;
      }
      const o = await api('/orders', { method: 'POST', body: JSON.stringify(payload) });
      setCart([]);
      setCartShop(null);
      notice('Order placed successfully. Order ID: ' + (o._id || o.id || ''));
      setTab('orders');
      refreshOrders();
    } catch (e) {
      notice(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function refreshOrders() {
    try {
      let endpoint = '/orders';
      if (me?.role === 'customer') endpoint = '/orders/my-orders';
      else if (me?.role === 'rider') endpoint = '/orders/rider/tasks';
      const res = await api(endpoint);
      const list = Array.isArray(res) ? res : (Array.isArray(res?.data) ? res.data : []);
      setOrders(list);
    } catch {
      setOrders([]);
    }
  }
  async function status(id, status, riderId) { try { await api('/orders/' + id + '/status', { method: 'PATCH', body: JSON.stringify({ status, ...(riderId ? { riderId } : {}) }) }); notice('Order updated'); refreshOrders() } catch (e) { notice(e.message) } }
  async function navigate(o) { const loc = o.deliveryLocation; if (!loc) return notice('This order has no saved delivery coordinates'); const url = Platform.OS === 'ios' ? `http://maps.apple.com/?daddr=${loc.lat},${loc.lng}` : `https://www.google.com/maps/dir/?api=1&destination=${loc.lat},${loc.lng}&travelmode=driving`; Linking.openURL(url) }
  async function shareLocation(o) { try { const perm = await Location.requestForegroundPermissionsAsync(); if (perm.status !== 'granted') throw Error('Location permission required'); const p = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }); await api('/orders/' + o._id + '/location', { method: 'PATCH', body: JSON.stringify({ lat: p.coords.latitude, lng: p.coords.longitude }) }); notice('Your current location was shared with the customer') } catch (e) { notice(e.message) } }
  const btn = (label, onPress, style = {}, key = undefined) => <TouchableOpacity key={key} onPress={onPress} style={[{ backgroundColor: C.yellow, padding: 12, borderRadius: 10, alignItems: 'center', marginVertical: 5 }, style]}><Text style={{ fontWeight: '800', color: C.black }}>{label}</Text></TouchableOpacity>;
  const field = (label, value, set, props = {}) => <View style={{ marginVertical: 5 }}><Text style={{ fontWeight: '700', marginBottom: 4 }}>{label}</Text><TextInput value={value} onChangeText={set} placeholder={label} {...props} style={{ backgroundColor: 'white', borderWidth: 1, borderColor: '#ddd', padding: 12, borderRadius: 9, color: C.black }} /></View>;
  const card = (children, key = undefined) => <View key={key} style={{ backgroundColor: 'white', padding: 14, borderRadius: 13, marginVertical: 7, borderWidth: 1, borderColor: '#e5e5e5' }}>{children}</View>;

  const renderScreen = (overrideTab = tab) => {
    const activeTabValue = overrideTab;
    if (showDesignSystem) {
      return (
        <SafeAreaView style={{ flex: 1, backgroundColor: '#F7F7F5' }}>
          <View style={{ backgroundColor: '#171717', padding: 12, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={{ color: '#FFE500', fontWeight: '900', fontSize: 16 }}>JesFi Design System (Stage 3.1)</Text>
            <TouchableOpacity onPress={() => setShowDesignSystem(false)} style={{ backgroundColor: '#FFE500', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 6 }}>
              <Text style={{ color: '#171717', fontWeight: '800', fontSize: 12 }}>Back to App</Text>
            </TouchableOpacity>
          </View>
          <DesignSystemShowcase />
        </SafeAreaView>
      );
    }

    if (!me) {
      if (isRestoringAuth) {
        return (
          <View style={{ flex: 1, backgroundColor: '#FFE600', alignItems: 'center', justifyContent: 'center' }}>
            <ActivityIndicator size="large" color={C.black} />
          </View>
        );
      }
      if (authView === 'welcome') {
        return (
          <WelcomeScreen
            initialAuth={pendingAuth}
            onContinueToOtp={(authParams) => {
              if (typeof authParams === 'string') {
                setPendingAuth({ authType: INITIAL_AUTH_MODE, identifier: authParams, phone: authParams });
              } else {
                setPendingAuth(authParams);
              }
              setAuthView('otp');
            }}
            onSkipLogin={() => {
              const guest = authService.createGuestSession();
              setMe(guest);
              setToken('');
            }}
            onStaffLogin={() => setAuthView('legacy')}
          />
        );
      }
      if (authView === 'otp') {
        return (
          <OtpVerificationScreen
            authType={pendingAuth.authType}
            identifier={pendingAuth.identifier}
            phoneNumber={pendingAuth.phone}
            deliveryChannel={pendingAuth.channel}
            onBack={() => setAuthView('welcome')}
            onVerificationSuccess={(u, t) => {
              setToken(t);
              setMe(u);
              setAuthView('welcome');
              authStorageService.saveAuth(t, u).catch(() => { });
            }}
          />
        );
      }
      return (
        <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }}>
          <View style={{ backgroundColor: C.black, padding: 16, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={{ color: C.yellow, fontSize: 25, fontWeight: '900' }}>JesFi ⚡</Text>
            <TouchableOpacity onPress={() => setAuthView('welcome')} style={{ backgroundColor: C.yellow, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 6 }}>
              <Text style={{ color: C.black, fontWeight: '800', fontSize: 11 }}>← Back to Login</Text>
            </TouchableOpacity>
          </View>
          <ScrollView contentContainerStyle={{ padding: 18 }}>
            <Text style={{ fontSize: 24, fontWeight: '900', marginBottom: 12 }}>Admin & Staff Sign in</Text>
            {field('Full name', name, setName)}
            {field('Phone number', phone, setPhone, { keyboardType: 'phone-pad' })}
            {field('Email', email, setEmail, { keyboardType: 'email-address', autoCapitalize: 'none' })}
            {field('Password (8+ characters)', password, setPassword, { secureTextEntry: true })}
            {btn(mode === 'login' ? 'Sign in' : 'Create customer account', auth)}
            {btn(mode === 'login' ? 'New customer? Register' : 'Already registered? Login', () => setMode(mode === 'login' ? 'register' : 'login'), { backgroundColor: '#ddd' })}
            <Text style={{ color: C.muted, marginTop: 8 }}>Admin and delivery partner accounts are created by the system owner in the backend.</Text>
          </ScrollView>
        </SafeAreaView>
      );
    }

    function buildCartQuantitiesMap(cartList) {
      return (Array.isArray(cartList) ? cartList : []).reduce((acc, item) => {
        if (item.productId) {
          const pid = String(item.productId);
          const color = (item.colorName || '').trim();
          const variant = (item.variantLabel || '').trim();
          acc[pid] = (acc[pid] || 0) + item.quantity;
          if (color || variant) {
            acc[`${pid}::VARIANT_TOTAL`] = (acc[`${pid}::VARIANT_TOTAL`] || 0) + item.quantity;
            const exactKey = `${pid}::${color}::${variant}`;
            acc[exactKey] = (acc[exactKey] || 0) + item.quantity;
          } else {
            acc[`${pid}::BASE`] = (acc[`${pid}::BASE`] || 0) + item.quantity;
          }
        }
        return acc;
      }, {});
    }

    if ((me?.role === 'customer' || me?.role === 'guest') && (activeTabValue === 'shop' || activeTabValue === 'home')) {
      const cartQuantities = buildCartQuantitiesMap(cart);

      return (
        <HomeScreen
          isVisible={tab === 'shop' || tab === 'home'}
          locationLabel={addressLabel || 'Current Location'}
          locationAddress={address || 'Mangaldai, Darrang, Assam'}
          deliveryEstimate={nearestTownInfo.deliveryTimeEstimate}
          deliveryDistance={nearestTownInfo.deliveryDistanceLabel}
          nearestTownName={nearestTownInfo.town?.name || ''}
          nearestTownDistanceKm={nearestTownInfo.distanceKm}
          walletBalance={String(me?.coins ?? 0)}
          unreadNotificationCount={unreadNotificationCount}
          savedAddresses={addresses}
          selectedAddressId={selectedAddressId}
          onSelectSavedAddress={chooseAddress}
          onUseCurrentLocation={handleUseCurrentLocation}
          isLocating={isLocating}
          onManageAddresses={() => setTab('profile')}
          onRefresh={async () => {
            try {
              const [freshTowns, freshCoins] = await Promise.all([
                shopDiscoveryService.getActiveTowns().catch(() => activeTowns),
                me?.role === 'customer' && token ? api('/auth/coins').catch(() => null) : Promise.resolve(null),
                loadProducts(search, category, coords),
                typeof refreshOrders === 'function' ? refreshOrders() : Promise.resolve()
              ]);
              if (Array.isArray(freshTowns) && freshTowns.length > 0) {
                setActiveTowns(freshTowns);
              }
              if (freshCoins && typeof freshCoins.balance === 'number') {
                setMe((prev) => (prev ? { ...prev, coins: freshCoins.balance } : prev));
              }
            } catch (err) {
              console.warn('Pull-to-refresh error:', err);
            }
          }}
          onNotificationPress={() => {
            if (me?.role === 'guest') {
              showDialog({
                title: 'Sign In Required',
                message: 'Please sign in to view your notifications.',
                icon: 'notifications-outline',
                cancelText: 'Cancel',
                confirmText: 'Sign In',
                onConfirm: () => { setToken(''); setMe(null); setAuthView('welcome'); }
              });
              return;
            }
            setTab('notifications');
          }}
          selectedCategory={category}
          coords={coords}
          selectedShop={selectedShop}
          cartQuantities={cartQuantities}
          onSelectCategory={(cat) => {
            setCategory(cat);
            loadProducts(search, cat);
          }}
          onOpenPopularCategory={(catId) => {
            setCategoriesPageCategory(catId || 'All');
            setTab('categories');
          }}
          onSelectShop={(shop) => {
            setSelectedShop(shop);
            setTab('storefront');
          }}
          onChangeShop={() => {
            setSelectedShop(null);
          }}
          onSeeAllShops={() => {
            setTab('all_nearby_shops');
          }}
          products={products}
          cartCount={(Array.isArray(cart) ? cart : []).reduce((n, x) => n + x.quantity, 0)}
          cartSubtotal={(Array.isArray(cart) ? cart : []).reduce((sum, x) => sum + (x.price * x.quantity), 0)}
          cartShop={cartShop}
          cartItems={Array.isArray(cart) ? cart : []}
          onViewCart={() => setTab('cart')}
          onOpenShoppingSlip={() => {
            if (me?.role === 'guest') {
              showDialog({
                title: 'Sign In Required',
                message: 'Please sign in with your phone number to upload shopping slips and receive quotations from local stores.',
                icon: 'document-text-outline',
                cancelText: 'Cancel',
                confirmText: 'Sign In',
                onConfirm: () => { setToken(''); setMe(null); setAuthView('welcome'); }
              });
              return;
            }
            setTab('shopping_slip');
          }}
          onViewMySlips={() => {
            if (me?.role === 'guest') {
              showDialog({
                title: 'Sign In Required',
                message: 'Please sign in to view your shopping slips.',
                icon: 'document-text-outline',
                confirmText: 'OK'
              });
              return;
            }
            setTab('my_slips');
          }}
          activeTab="home"
          onTabChange={(nextTab) => {
            if (nextTab === 'orders') {
              setTab('orders');
              refreshOrders();
            } else if (nextTab === 'cart') {
              setTab('cart');
            } else if (nextTab === 'categories') {
              setCategoriesPageCategory(category || 'All');
              setTab('categories');
            } else if (nextTab === 'profile') {
              setTab('profile');
            }
          }}
          onWalletPress={() => {
            if (me?.role === 'guest') {
              Alert.alert(
                'Sign In Required',
                'Please sign in to view your JesFi Coins wallet.',
                [
                  { text: 'Cancel', style: 'cancel' },
                  { text: 'Sign In', onPress: () => { setToken(''); setMe(null); setAuthView('welcome'); } }
                ]
              );
              return;
            }
            setTab('coins');
          }}
          onProfilePress={() => {
            setTab('profile');
          }}
          onSearchPress={() => {
            setTab('search');
          }}
          onSearchChange={(query) => {
            setSearch(query);
            loadProducts(query, category);
          }}
          onAddToCart={(p) => add(p)}
          onIncrement={(p) => add(p)}
          onDecrement={(p) => decrement(p)}
          onProductPress={(p) => openProductDetail(p, 'home')}
          onSelectOffer={(offerId) => {
            Alert.alert('JesFi Promotion Applied', `Offer '${offerId.toUpperCase()}' active on your cart.`);
          }}
          wishlistIds={wishlistIds}
          onToggleWishlist={handleToggleWishlist}
        />
      );
    }

    if ((me?.role === 'customer' || me?.role === 'guest') && activeTabValue === 'categories') {
      const cartQuantities = buildCartQuantitiesMap(cart);
      const activeTownId = me?.town?._id || me?.town || nearestTownInfo?.town?.id || undefined;
      const activeAddressObj = (Array.isArray(addresses) ? addresses : []).find(
        (a) => (a._id || a.id) === selectedAddressId
      );
      const locLabel = activeAddressObj?.label || (address ? 'Selected Location' : 'Your Location');

      return (
        <CategoriesScreen
          isVisible={tab === 'categories'}
          initialCategory={categoriesPageCategory || category || 'All'}
          locationLabel={locLabel}
          nearestTownName={nearestTownInfo?.town?.name || ''}
          coords={coords}
          cartQuantities={cartQuantities}
          cartCount={(Array.isArray(cart) ? cart : []).reduce((n, x) => n + x.quantity, 0)}
          cartSubtotal={(Array.isArray(cart) ? cart : []).reduce((sum, x) => sum + (x.price * x.quantity), 0)}
          cartShop={cartShop}
          cartItems={Array.isArray(cart) ? cart : []}
          wishlistIds={wishlistIds}
          onAddToCart={(p) => add(p)}
          onIncrement={(p) => add(p)}
          onDecrement={(p) => decrement(p)}
          onToggleWishlist={handleToggleWishlist}
          onViewCart={() => setTab('cart')}
          onSearchPress={() => setTab('search')}
          onPressProduct={(p) => openProductDetail(p, 'categories')}
          onBack={() => goBack('home')}
          onTabChange={(nextTab) => {
            if (nextTab === 'home') {
              setTab('home');
            } else if (nextTab === 'orders') {
              setTab('orders');
              refreshOrders();
            } else if (nextTab === 'cart') {
              setTab('cart');
            } else if (nextTab === 'profile') {
              setTab('profile');
            }
          }}
        />
      );
    }

    if ((me?.role === 'customer' || me?.role === 'guest') && tab === 'product-details' && selectedProduct) {
      const cartQuantities = buildCartQuantitiesMap(cart);
      const activeTownId = me?.town?._id || me?.town || undefined;

      return (
        <ProductDetailScreen
          key={`product-${selectedProduct.id || selectedProduct._id || selectedProduct.name}`}
          product={selectedProduct}
          townId={activeTownId}
          coords={coords}
          cartQuantities={cartQuantities}
          cartCount={(Array.isArray(cart) ? cart : []).reduce((n, x) => n + x.quantity, 0)}
          cartSubtotal={(Array.isArray(cart) ? cart : []).reduce((sum, x) => sum + (x.price * x.quantity), 0)}
          cartShop={cartShop}
          wishlistIds={wishlistIds}
          onAddToCart={(p) => add(p)}
          onIncrement={(p) => add(p)}
          onDecrement={(p) => decrement(p)}
          onToggleWishlist={handleToggleWishlist}
          onBack={() => goBack(productDetailSourceTab || 'home')}
          onViewCart={() => setTab('cart')}
          onSearchPress={() => setTab('search')}
          locationAddress={address || ''}
          onPressChangeLocation={() => setTab('my_addresses')}
          onSelectShop={(shop) => {
            setSelectedShop(shop);
            setTab('storefront');
          }}
          onPressSimilarProduct={(p) => {
            if (selectedProductRef.current) {
              navHistoryRef.current.push({
                tab: 'product-details',
                product: selectedProductRef.current,
                shop: selectedShopRef.current
              });
              if (navHistoryRef.current.length > 30) navHistoryRef.current.shift();
            }
            setSelectedProduct(p);
          }}
        />
      );
    }

    if ((me?.role === 'customer' || me?.role === 'guest') && activeTabValue === 'search') {
      const cartQuantities = buildCartQuantitiesMap(cart);
      const isValidTownObjectId = (v) => typeof v === 'string' && /^[0-9a-fA-F]{24}$/.test(v.trim());
      const rawNearestTownId = nearestTownInfo?.isWithinServiceRadius !== false
        ? (nearestTownInfo?.town?.id || nearestTownInfo?.town?._id || undefined)
        : undefined;
      const resolvedNearestTownId = isValidTownObjectId(rawNearestTownId) ? rawNearestTownId.trim() : undefined;
      const rawUserTownId = me?.town?._id || (typeof me?.town === 'string' ? me.town : me?.town?.id) || undefined;
      const resolvedUserTownId = isValidTownObjectId(rawUserTownId) ? rawUserTownId.trim() : undefined;
      const activeTownId = resolvedNearestTownId || resolvedUserTownId || undefined;

      return (
        <SearchScreen
          isVisible={tab === 'search'}
          townId={activeTownId}
          isResolvingTown={isLocating}
          coords={coords}
          cartQuantities={cartQuantities}
          cartCount={(Array.isArray(cart) ? cart : []).reduce((n, x) => n + x.quantity, 0)}
          cartSubtotal={(Array.isArray(cart) ? cart : []).reduce((sum, x) => sum + (x.price * x.quantity), 0)}
          cartShop={cartShop}
          wishlistIds={wishlistIds}
          onAddToCart={(p) => add(p)}
          onIncrement={(p) => add(p)}
          onDecrement={(p) => decrement(p)}
          onToggleWishlist={handleToggleWishlist}
          onBack={() => goBack('home')}
          onViewCart={() => setTab('cart')}
          onPressProduct={(p) => openProductDetail(p, 'search')}
          onSelectShop={(shop) => {
            setSelectedShop(shop);
            setTab('storefront');
          }}
        />
      );
    }

    if ((me?.role === 'customer' || me?.role === 'guest') && activeTabValue === 'storefront' && selectedShop) {
      const cartQuantities = buildCartQuantitiesMap(cart);

      return (
        <ShopStorefrontScreen
          isVisible={tab === 'storefront'}
          isModalOpen={dialogState.visible}
          key={`shop-${selectedShop.id || selectedShop._id || selectedShop.name}`}
          shopId={selectedShop.id || selectedShop._id}
          initialShop={selectedShop}
          coords={coords}
          cartQuantities={cartQuantities}
          cartCount={(Array.isArray(cart) ? cart : []).reduce((n, x) => n + x.quantity, 0)}
          cartSubtotal={(Array.isArray(cart) ? cart : []).reduce((sum, x) => sum + (x.price * x.quantity), 0)}
          cartShop={cartShop}
          wishlistIds={wishlistIds}
          onAddToCart={(p) => add(p)}
          onIncrement={(p) => add(p)}
          onDecrement={(p) => decrement(p)}
          onToggleWishlist={handleToggleWishlist}
          onBack={() => goBack('home')}
          onViewCart={() => setTab('cart')}
          onPressProduct={(p) => openProductDetail(p, 'storefront')}
        />
      );
    }

    if ((me?.role === 'customer' || me?.role === 'guest') && tab === 'cart') {
      return (
        <CartScreen
          shop={cartShop}
          items={cart}
          userCoords={coords}
          userToken={token}
          onIncrement={(item) => add(item)}
          onDecrement={(item) => decrement(item)}
          onRemove={(item) => {
            const pid = item.productId || item._id || item.id;
            const targetColor = String(item.colorName || '').trim().toLowerCase();
            const targetVariant = String(item.variantLabel || '').trim().toLowerCase();
            setCart(old => {
              const updated = old.filter(
                x =>
                  !(
                    x.productId === pid &&
                    String(x.colorName || '').trim().toLowerCase() === targetColor &&
                    String(x.variantLabel || '').trim().toLowerCase() === targetVariant
                  )
              );
              if (updated.length === 0) setCartShop(null);
              return updated;
            });
          }}
          onClearCart={() => {
            setCart([]);
            setCartShop(null);
          }}
          onBack={() => goBack('home')}
          onContinueShopping={() => {
            if (cartShop) {
              setSelectedShop(cartShop);
              setTab('storefront');
            } else {
              setTab('home');
            }
          }}
          onProceedToCheckout={(shop, items) => {
            if (me?.role === 'guest') {
              Alert.alert(
                'Sign in to Checkout',
                'Please sign in with your mobile number to complete your order and track live delivery.',
                [
                  { text: 'Cancel', style: 'cancel' },
                  { text: 'Sign in / Register', onPress: () => { setToken(''); setMe(null); setAuthView('welcome'); } }
                ]
              );
              return;
            }
            setTab('checkout');
          }}
        />
      );
    }

    if ((me?.role === 'customer' || me?.role === 'guest') && tab === 'checkout') {
      return (
        <CheckoutScreen
          shop={cartShop}
          items={cart}
          userToken={token}
          userName={me?.name || name || 'Customer'}
          userPhone={me?.phone || phone || ''}
          userCoins={me?.coins || 0}
          savedAddresses={addresses}
          initialCoords={coords}
          initialAddress={address}
          onBackToCart={() => goBack('cart')}
          onProceedToPayment={(checkoutData) => {
            setPendingCheckoutData(checkoutData);
            setTab('payment_selection');
          }}
          onOrderPlaced={(createdOrder) => {
            setLastConfirmedOrder(createdOrder);
            if (typeof createdOrder?.updatedCoinBalance === 'number') {
              setMe(prev => (prev ? { ...prev, coins: createdOrder.updatedCoinBalance } : prev));
            }
            setCart([]);
            setCartShop(null);
            cartStorageService.clearCartState().catch(() => { });
            setTab('order_confirmed');
          }}
        />
      );
    }

    if ((me?.role === 'customer' || me?.role === 'guest') && tab === 'payment_selection' && pendingCheckoutData) {
      return (
        <PaymentSelectionScreen
          shop={pendingCheckoutData.shop || cartShop}
          items={pendingCheckoutData.items || cart}
          totalAmount={pendingCheckoutData.totalAmount}
          deliveryFee={pendingCheckoutData.deliveryFee}
          deliveryAddress={pendingCheckoutData.address}
          deliveryCoords={pendingCheckoutData.coords}
          applyCoins={Boolean(pendingCheckoutData.applyCoins)}
          coinsToRedeem={Number(pendingCheckoutData.coinsToRedeem) || 0}
          couponCode={pendingCheckoutData.couponCode}
          couponDiscount={pendingCheckoutData.couponDiscount}
          userToken={token}
          userName={me?.name || name || 'Customer'}
          userPhone={me?.phone || phone || ''}
          onBack={() => {
            if (!paymentSubmittingRef.current) {
              goBack('checkout');
            }
          }}
          onSubmittingChange={(submitting) => {
            paymentSubmittingRef.current = Boolean(submitting);
          }}
          onOrderPlaced={(createdOrder) => {
            paymentSubmittingRef.current = false;
            setPendingCheckoutData(null);
            setLastConfirmedOrder(createdOrder);
            if (typeof createdOrder?.updatedCoinBalance === 'number') {
              setMe(prev => (prev ? { ...prev, coins: createdOrder.updatedCoinBalance } : prev));
            }
            setCart([]);
            setCartShop(null);
            cartStorageService.clearCartState().catch(() => { });
            setTab('order_confirmed');
          }}
        />
      );
    }

    if ((me?.role === 'customer' || me?.role === 'guest') && tab === 'order_confirmed' && lastConfirmedOrder) {
      return (
        <OrderConfirmationScreen
          order={lastConfirmedOrder}
          onContinueShopping={() => {
            setLastConfirmedOrder(null);
            setTab('home');
          }}
          onViewOrders={() => {
            setLastConfirmedOrder(null);
            setTab('orders');
            refreshOrders();
          }}
          onTrackOrder={(orderId) => {
            setSelectedOrderId(orderId);
            setSelectedOrderData(lastConfirmedOrder);
            setLastConfirmedOrder(null);
            setTrackingOrderId(orderId);
            navHistoryRef.current = [];
            setTab('tracking');
          }}
        />
      );
    }

    if ((me?.role === 'customer' || me?.role === 'guest') && tab === 'orders') {
      const handleBottomNav = (nextTab) => {
        if (nextTab === 'home') {
          setTab('home');
        } else if (nextTab === 'categories') {
          setTab('categories');
        } else if (nextTab === 'cart') {
          setTab('cart');
        } else if (nextTab === 'profile') {
          setTab('profile');
        }
      };
      const currentCartCount = (Array.isArray(cart) ? cart : []).reduce((n, x) => n + x.quantity, 0);

      if (me?.role === 'guest') {
        return (
          <SafeAreaView style={{ flex: 1, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center', padding: 24, paddingBottom: 96 }}>
            <View style={{ width: 68, height: 68, borderRadius: 34, backgroundColor: '#FFF5B8', alignItems: 'center', justifyContent: 'center', marginBottom: 16 }}>
              <Icon name="person-outline" size={32} color="#171717" />
            </View>
            <Text style={{ fontSize: 18, fontWeight: '800', color: '#171717', marginBottom: 8, textAlign: 'center' }}>Sign In to View Orders</Text>
            <Text style={{ fontSize: 13, color: '#6B7280', textAlign: 'center', lineHeight: 19, marginBottom: 20 }}>
              You are currently browsing as a guest. Please log in with your phone number to view your past orders and track deliveries.
            </Text>
            <TouchableOpacity
              onPress={() => { setToken(''); setMe(null); setAuthView('welcome'); }}
              style={{ backgroundColor: '#FFE500', paddingHorizontal: 24, paddingVertical: 12, borderRadius: 12, marginBottom: 12 }}
            >
              <Text style={{ fontSize: 14, fontWeight: '800', color: '#171717' }}>Sign In with Phone</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setTab('home')} style={{ paddingVertical: 8 }}>
              <Text style={{ fontSize: 13, fontWeight: '700', color: '#6B7280' }}>Return to Home</Text>
            </TouchableOpacity>
            <HomeBottomNavigation
              activeTab="orders"
              onTabChange={handleBottomNav}
              cartCount={currentCartCount}
            />
          </SafeAreaView>
        );
      }

      return (
        <OrdersScreen
          userToken={token}
          cartCount={currentCartCount}
          onTabChange={handleBottomNav}
          onSelectOrder={(selectedOrder) => {
            setSelectedOrderId(selectedOrder.id);
            setSelectedOrderData(selectedOrder);
            setTab('order_details');
          }}
          onTrackOrder={(order) => {
            setTrackingOrderId(order.id);
            setSelectedOrderId(order.id);
            setSelectedOrderData(order);
            setTab('tracking');
          }}
          onBack={() => goBack('profile')}
          onStartShopping={() => setTab('home')}
        />
      );
    }

    if ((me?.role === 'customer' || me?.role === 'guest') && tab === 'order_details' && selectedOrderId) {
      return (
        <OrderDetailsScreen
          orderId={selectedOrderId}
          userToken={token}
          initialOrderData={selectedOrderData}
          onBack={() => goBack('orders')}
          onOrderCancelled={(updatedOrder) => {
            setSelectedOrderData(updatedOrder);
          }}
          onTrackOrder={(orderId) => {
            setTrackingOrderId(orderId);
            setTab('tracking');
          }}
        />
      );
    }

    if ((me?.role === 'customer' || me?.role === 'guest') && tab === 'tracking' && trackingOrderId) {
      return (
        <OrderTrackingScreen
          orderId={trackingOrderId}
          token={token}
          initialOrderData={selectedOrderData?.id === trackingOrderId ? selectedOrderData : undefined}
          onBack={() => {
            navHistoryRef.current = [];
            setTab('orders');
            refreshOrders();
          }}
          onViewOrderDetails={(orderId) => {
            setSelectedOrderId(orderId);
            setTab('order_details');
          }}
          onContinueShopping={() => {
            if (cartShop) {
              setSelectedShop(cartShop);
              setTab('storefront');
            } else {
              setTab('home');
            }
          }}
        />
      );
    }

    if ((me?.role === 'customer' || me?.role === 'guest') && tab === 'shopping_slip') {
      return (
        <ShoppingSlipScreen
          userToken={token}
          initialShop={selectedShop}
          currentAddress={address}
          currentCoords={coords}
          onBack={() => setTab(slipReturnTab || 'profile')}
          onSlipSubmitted={(createdSlip) => {
            setSubmittedSlip(createdSlip);
            setTab('shopping_slip_success');
          }}
          onViewMySlips={() => setTab('my_slips')}
        />
      );
    }

    if ((me?.role === 'customer' || me?.role === 'guest') && tab === 'shopping_slip_success' && submittedSlip) {
      return (
        <ShoppingSlipSuccessScreen
          slip={submittedSlip}
          onViewMySlips={() => {
            setSubmittedSlip(null);
            setTab('my_slips');
          }}
          onContinueShopping={() => {
            setSubmittedSlip(null);
            setTab('home');
          }}
        />
      );
    }

    if ((me?.role === 'customer' || me?.role === 'guest') && tab === 'my_slips') {
      return (
        <MyShoppingSlipsScreen
          userToken={token}
          onBack={() => setTab(slipReturnTab || 'profile')}
          onSelectSlip={(slip) => {
            setSelectedSlipId(slip._id || slip.id);
            setSelectedSlipData(slip);
            setTab('slip_details');
          }}
          onUploadNewSlip={() => setTab('shopping_slip')}
        />
      );
    }

    if ((me?.role === 'customer' || me?.role === 'guest') && tab === 'slip_details' && selectedSlipId) {
      return (
        <ShoppingSlipDetailsScreen
          slipId={selectedSlipId}
          userToken={token}
          initialSlipData={selectedSlipData}
          onBack={() => setTab('my_slips')}
          onViewOrder={(orderId) => {
            setSelectedOrderId(orderId);
            setTab('order_details');
          }}
          onSlipUpdated={(updated) => {
            setSelectedSlipData(updated);
          }}
        />
      );
    }

    if ((me?.role === 'customer' || me?.role === 'guest') && tab === 'profile') {
      return (
        <ProfileScreen
          user={me}
          token={token}
          onBack={() => goBack('home')}
          onNavigateToOrders={() => {
            setTab('orders');
            refreshOrders();
          }}
          onNavigateToWishlist={() => setTab('wishlist')}
          onNavigateToAddresses={() => setTab('my_addresses')}
          onNavigateToCoins={() => setTab('coins')}
          onNavigateToShoppingSlips={() => {
            if (me?.role === 'guest') {
              Alert.alert('Sign In Required', 'Please sign in to view your shopping slips.');
              return;
            }
            setSlipReturnTab('profile');
            setTab('my_slips');
          }}
          onUploadShoppingSlip={() => {
            if (me?.role === 'guest') {
              Alert.alert(
                'Sign In Required',
                'Please sign in with your phone number to upload shopping slips and receive quotations from local stores.',
                [
                  { text: 'Cancel', style: 'cancel' },
                  { text: 'Sign In', onPress: () => { setToken(''); setMe(null); setAuthView('welcome'); } }
                ]
              );
              return;
            }
            setSlipReturnTab('profile');
            setTab('shopping_slip');
          }}
          onLogout={handleLogout}
          onDeleteAccount={async () => {
            await api('/auth/me', { method: 'DELETE' });
            await handleLogout();
          }}
        />
      );
    }

    if ((me?.role === 'customer' || me?.role === 'guest') && tab === 'my_addresses') {
      return (
        <MyAddressesScreen
          token={token}
          onBack={() => goBack('profile')}
          onAddressUpdated={() => {
            api('/addresses').then(data => {
              if (Array.isArray(data)) setAddresses(data);
            }).catch(() => { });
          }}
        />
      );
    }

    if ((me?.role === 'customer' || me?.role === 'guest') && tab === 'wishlist') {
      return (
        <WishlistScreen
          token={token}
          isGuest={me?.role === 'guest'}
          cartShop={cartShop}
          onBack={() => goBack('profile')}
          onBrowseProducts={() => setTab('home')}
          onAddToCart={(p) => add(p)}
          onWishlistChanged={(updatedIds) => {
            if (Array.isArray(updatedIds)) setWishlistIds(updatedIds);
          }}
          onLoginPrompt={handleLogout}
        />
      );
    }

    if ((me?.role === 'customer' || me?.role === 'guest') && tab === 'coins') {
      return (
        <JesfiCoinsScreen
          token={token}
          userCoins={me?.coins || 0}
          onBack={() => goBack('profile')}
          onBrowseGroceries={() => setTab('home')}
        />
      );
    }

    if ((me?.role === 'customer' || me?.role === 'guest') && activeTabValue === 'all_nearby_shops') {
      return (
        <AllNearbyShopsScreen
          isVisible={tab === 'all_nearby_shops'}
          townId={nearestTownInfo?.town?.id || nearestTownInfo?.town?._id || ''}
          userLat={coords?.lat}
          userLng={coords?.lng}
          currentAddress={address}
          selectedCategory={category}
          onBack={() => goBack('home')}
          onSelectShop={(shop) => {
            setSelectedShop(shop);
            setTab('storefront');
          }}
        />
      );
    }

    if ((me?.role === 'customer' || me?.role === 'guest') && tab === 'notifications') {
      return (
        <NotificationsScreen
          token={token}
          onBack={() => goBack('profile')}
          onNavigateToOrderDetails={(orderId) => {
            setSelectedOrderId(orderId);
            setTab('order_details');
          }}
          onNavigateToTracking={(orderId) => {
            setTrackingOrderId(orderId);
            setTab('tracking');
          }}
          onNavigateToSlipDetails={(slipId) => {
            setSelectedSlipId(slipId);
            setTab('slip_details');
          }}
          onUnreadCountChange={setUnreadNotificationCount}
        />
      );
    }

    if (me?.role === 'customer' || me?.role === 'guest') {
      return (
        <SafeAreaView style={{ flex: 1, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
          <Text style={{ fontSize: 16, fontWeight: '800', color: '#171717', marginBottom: 12 }}>JesFi</Text>
          <TouchableOpacity
            onPress={() => {
              navHistoryRef.current = [];
              setTab('home');
            }}
            style={{ backgroundColor: '#FFE500', paddingHorizontal: 22, paddingVertical: 12, borderRadius: 12 }}
          >
            <Text style={{ fontSize: 14, fontWeight: '800', color: '#171717' }}>Go to Home</Text>
          </TouchableOpacity>
        </SafeAreaView>
      );
    }

    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }}>
        <View style={{ backgroundColor: C.black, padding: 16, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Text style={{ color: C.yellow, fontSize: 25, fontWeight: '900' }}>JesFi ⚡</Text>
          <TouchableOpacity onPress={() => setShowDesignSystem(true)} style={{ backgroundColor: C.yellow, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 6, marginHorizontal: 8 }}>
            <Text style={{ color: C.black, fontWeight: '800', fontSize: 11 }}>🎨 Design System</Text>
          </TouchableOpacity>
          <Text style={{ color: 'white' }}>{me ? (me.role === 'guest' ? 'Guest Shopper' : me.name + ' · ' + me.role) : 'Welcome'}</Text>
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-around', padding: 8, backgroundColor: 'white' }}>
          {['home', 'orders', 'dashboard'].map(t => (
            <TouchableOpacity key={t} onPress={() => { setTab(t === 'home' ? 'shop' : t); if (t !== 'home') refreshOrders(); }}>
              <Text style={{ fontWeight: '800', color: (tab === t || (t === 'home' && tab === 'shop')) ? '#9A7300' : C.muted, padding: 7 }}>{t.toUpperCase()}</Text>
            </TouchableOpacity>
          ))}
          <TouchableOpacity onPress={handleLogout}>
            <Text style={{ fontWeight: '800', color: C.red, padding: 7 }}>LOGOUT</Text>
          </TouchableOpacity>
        </View>
        <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 50 }}>
          {me?.role === 'guest' && tab === 'shop' && (
            <View style={{ backgroundColor: '#FFFBEA', borderWidth: 1, borderColor: '#FDE68A', borderRadius: 12, padding: 12, marginBottom: 14, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <View style={{ flex: 1, marginRight: 8 }}>
                <Text style={{ color: '#92400E', fontSize: 13, fontWeight: '800' }}>Guest Browsing Mode</Text>
                <Text style={{ color: '#B45309', fontSize: 11, marginTop: 2 }}>Log in with your mobile number to checkout grocery orders.</Text>
              </View>
              <TouchableOpacity onPress={() => { setToken(''); setMe(null); setAuthView('welcome'); }} style={{ backgroundColor: '#171717', paddingHorizontal: 12, paddingVertical: 7, borderRadius: 8 }}>
                <Text style={{ color: '#FFE500', fontSize: 12, fontWeight: '800' }}>LOG IN</Text>
              </TouchableOpacity>
            </View>
          )}
          {tab === 'shop' && me.role === 'customer' && <><Text style={{ fontSize: 22, fontWeight: '900' }}>Fresh groceries</Text>
            {field('Search groceries', search, (v) => { setSearch(v); loadProducts(v, category) }, { autoCapitalize: 'none' })}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginVertical: 7 }}>{(Array.isArray(categories) ? categories : ['All']).map(cat => <TouchableOpacity key={cat} onPress={() => { setCategory(cat); loadProducts(search, cat) }} style={{ backgroundColor: category === cat ? C.black : 'white', paddingHorizontal: 14, paddingVertical: 9, borderRadius: 20, marginRight: 7, borderWidth: 1, borderColor: '#ddd' }}><Text style={{ color: category === cat ? C.yellow : C.black, fontWeight: '800' }}>{cat}</Text></TouchableOpacity>)}</ScrollView>
            {(!Array.isArray(products) || products.length === 0) && <Text style={{ color: C.muted, marginVertical: 12 }}>No products found. Try another search or category.</Text>}
            {(Array.isArray(products) ? products : []).map((p, idx) => { const pId = p._id || p.id || `product-${idx}`; return card(<React.Fragment key={pId}><Text style={{ fontWeight: '800', fontSize: 17 }}>{p.name}</Text><Text style={{ color: C.muted }}>{p.category} · {p.unit} · Stock {p.stock}</Text><Text style={{ color: C.muted }}>{p.description}</Text><Text style={{ fontSize: 18, fontWeight: '900', marginVertical: 5 }}>₹{p.price}</Text>{btn('Add to cart', () => add(p), { alignSelf: 'flex-start' })}</React.Fragment>, pId); })}
            <Text style={{ fontSize: 20, fontWeight: '900', marginTop: 12 }}>Cart ({(Array.isArray(cart) ? cart : []).reduce((n, x) => n + x.quantity, 0)} items)</Text>{(Array.isArray(cart) ? cart : []).map((x, idx) => { const p = (Array.isArray(products) ? products : []).find(z => (z._id || z.id) === x.productId); const cKey = x.productId || `cart-${idx}`; return p ? card(<Text key={cKey}>{p.name} × {x.quantity} — ₹{p.price * x.quantity}</Text>, cKey) : null; })}
            <Text style={{ fontSize: 20, fontWeight: '900', marginTop: 12 }}>Delivery address book</Text>
            {(Array.isArray(addresses) ? addresses : []).map((a, idx) => { const aId = a._id || a.id || `addr-${idx}`; return card(<React.Fragment key={aId}><TouchableOpacity onPress={() => chooseAddress(a)}><Text style={{ fontWeight: '900' }}>{selectedAddressId === aId ? '◉' : '○'} {a.label} {a.isDefault ? ' · DEFAULT' : ''}</Text><Text>{a.address}</Text><Text style={{ color: C.muted, fontSize: 12 }}>Map pin: {typeof a.lat === 'number' ? a.lat.toFixed(5) : a.lat}, {typeof a.lng === 'number' ? a.lng.toFixed(5) : a.lng}</Text></TouchableOpacity><View style={{ flexDirection: 'row', flexWrap: 'wrap' }}> {btn('Edit', () => { setEditingAddressId(aId); setAddressLabel(a.label); setAddress(a.address); setCoords({ lat: a.lat, lng: a.lng }); setSelectedAddressId(aId) }, { backgroundColor: '#eee', marginRight: 6 })}{!a.isDefault && btn('Make default', () => makeDefaultAddress(aId), { backgroundColor: '#eee', marginRight: 6 })}{btn('Delete', () => removeAddress(aId), { backgroundColor: '#eee' })}</View></React.Fragment>, aId); })}
            <Text style={{ fontWeight: '900', marginTop: 8 }}>Add a delivery address</Text>{field('Address label (Home, Work, etc.)', addressLabel, setAddressLabel)}{field('Full delivery address', address, setAddress, { multiline: true })}{btn('Use current GPS location', locate)}{coords && Number.isFinite(coords.lat) && Number.isFinite(coords.lng) && <Text style={{ color: C.green }}>Map pin selected: {coords.lat.toFixed(5)}, {coords.lng.toFixed(5)}</Text>}{btn(busy ? 'Please wait...' : (editingAddressId ? 'Update delivery address' : 'Save delivery address'), saveAddress)}{btn(busy ? 'Please wait...' : 'Place Cash on Delivery order', checkout)}</>}
          {tab === 'orders' && <><Text style={{ fontSize: 22, fontWeight: '900' }}>Orders & delivery tracking</Text>{(Array.isArray(orders) ? orders : []).map((o, idx) => { const oId = o._id || o.id || `order-${idx}`; return card(<React.Fragment key={oId}><Text style={{ fontWeight: '900' }}>Order {String(oId).slice(-7)}</Text><Text>Status: {String(o.status || '').replace(/_/g, ' ').toUpperCase()}</Text><Text>₹{o.totalAmount} · {o.address}</Text>{o.deliveryLocation && <Text style={{ color: C.muted }}>Delivery pin: {typeof o.deliveryLocation.lat === 'number' ? o.deliveryLocation.lat.toFixed(5) : o.deliveryLocation.lat}, {typeof o.deliveryLocation.lng === 'number' ? o.deliveryLocation.lng.toFixed(5) : o.deliveryLocation.lng}</Text>}{o.riderLocation && <><Text style={{ color: C.green }}>Latest rider GPS: {typeof o.riderLocation.lat === 'number' ? o.riderLocation.lat.toFixed(5) : o.riderLocation.lat}, {typeof o.riderLocation.lng === 'number' ? o.riderLocation.lng.toFixed(5) : o.riderLocation.lng}</Text>{me.role === 'customer' && btn('View rider location on map', () => { const u = `https://www.google.com/maps/search/?api=1&query=${o.riderLocation.lat},${o.riderLocation.lng}`; Linking.openURL(u) })}</>}{me.role === 'customer' && btn('View delivery destination', () => navigate(o))}{me.role === 'rider' && <>{btn('Navigate to customer', () => navigate(o))}{btn('Share my current GPS', () => shareLocation(o))}{btn('Accept order', () => status(oId, 'accepted'))}{btn('Out for delivery', () => status(oId, 'out_for_delivery'))}{btn('Mark delivered', () => status(oId, 'delivered'))}</>}</React.Fragment>, oId); })}</>}
          {tab === 'dashboard' && <><Text style={{ fontSize: 22, fontWeight: '900' }}>{String(me?.role || 'customer').toUpperCase()} DASHBOARD</Text>{me.role === 'admin' ? <>{btn('Refresh orders and riders', async () => { refreshOrders(); setRiders(await api('/auth/riders')) })}{(Array.isArray(orders) ? orders : []).map((o, idx) => { const oId = o._id || o.id || `order-admin-${idx}`; return card(<React.Fragment key={oId}><Text style={{ fontWeight: '900' }}>Order {String(oId).slice(-7)} · ₹{o.totalAmount}</Text><Text>{o.customerName} · {o.phone}</Text><Text>{o.address}</Text>{o.deliveryLocation && btn('Open customer pin', () => navigate(o))}<Text style={{ marginVertical: 5 }}>Current status: {o.status}</Text><Text style={{ fontWeight: '700' }}>Assign delivery partner</Text>{(Array.isArray(riders) ? riders : []).map((r, rIdx) => { const rId = r._id || r.id || `rider-${rIdx}`; return btn('Assign ' + r.name, () => status(oId, 'assigned', rId), { backgroundColor: '#eee' }, rId); })}{btn('Confirm order', () => status(oId, 'confirmed'))}</React.Fragment>, oId); })}</> : me.role === 'rider' ? <>{(Array.isArray(orders) ? orders : []).map((o, idx) => { const oId = o._id || o.id || `rider-order-${idx}`; return card(<React.Fragment key={oId}><Text style={{ fontWeight: '900' }}>Order {String(oId).slice(-7)}</Text><Text>{o.customerName} · {o.phone}</Text><Text>{o.address}</Text>{btn('Navigate to customer', () => navigate(o))}{btn('Share GPS', () => shareLocation(o))}</React.Fragment>, oId); })}</> : <Text>Use the Shop and Orders tabs to manage your grocery purchases.</Text>}</>}
        </ScrollView>
      </SafeAreaView>
    );
  };

  const showPersistentHome =
    Boolean(me && (me.role === 'guest' || (me.role === 'customer' && token))) &&
    authView !== 'otp' &&
    authView !== 'legacy' &&
    !showDesignSystem;
  const isHomeActive = showPersistentHome && (tab === 'shop' || tab === 'home');
  const isTabAlive = (targetTab) =>
    showPersistentHome &&
    (tab === targetTab || navHistoryRef.current.some((entry) => entry && entry.tab === targetTab));
  const keepCategoriesAlive = isTabAlive('categories');
  const keepSearchAlive = isTabAlive('search');
  const keepStorefrontAlive = Boolean(selectedShop) && isTabAlive('storefront');
  const keepNearbyShopsAlive = isTabAlive('all_nearby_shops');
  const isPersistentOverlayActive =
    (keepCategoriesAlive && tab === 'categories') ||
    (keepSearchAlive && tab === 'search') ||
    (keepStorefrontAlive && tab === 'storefront') ||
    (keepNearbyShopsAlive && tab === 'all_nearby_shops');

  return (
    <View style={{ flex: 1 }}>
      {showPersistentHome && (
        <View style={{ flex: 1, display: isHomeActive ? 'flex' : 'none' }}>
          {renderScreen('home')}
        </View>
      )}
      {keepCategoriesAlive && (
        <View style={{ flex: 1, display: tab === 'categories' ? 'flex' : 'none' }}>
          {renderScreen('categories')}
        </View>
      )}
      {keepSearchAlive && (
        <View style={{ flex: 1, display: tab === 'search' ? 'flex' : 'none' }}>
          {renderScreen('search')}
        </View>
      )}
      {keepStorefrontAlive && (
        <View style={{ flex: 1, display: tab === 'storefront' ? 'flex' : 'none' }}>
          {renderScreen('storefront')}
        </View>
      )}
      {keepNearbyShopsAlive && (
        <View style={{ flex: 1, display: tab === 'all_nearby_shops' ? 'flex' : 'none' }}>
          {renderScreen('all_nearby_shops')}
        </View>
      )}
      {!isHomeActive && !isPersistentOverlayActive && renderScreen()}
      <JesFiDialogModal
        visible={dialogState.visible}
        title={dialogState.title}
        message={dialogState.message}
        icon={dialogState.icon}
        confirmText={dialogState.confirmText}
        cancelText={dialogState.cancelText || undefined}
        onConfirm={dialogState.onConfirm || undefined}
        onClose={() => setDialogState((prev) => ({ ...prev, visible: false }))}
      />
      <DevDiagnosticsBanner fontsLoaded={fontsLoaded} fontError={fontError} currentUser={me} />
    </View>
  );
}

export default function App() {
  const [fontsLoaded, fontError] = useFonts(CUSTOM_FONT_MAP);
  const [appIsReady, setAppIsReady] = useState(false);
  const [splashFinished, setSplashFinished] = useState(false);

  useEffect(() => {
    ExpoSplashScreen.hideAsync().catch(() => { });
  }, []);

  useEffect(() => {
    async function prepare() {
      if (fontsLoaded || fontError) {
        if (fontError) {
          console.warn('JesFi custom fonts failed to load; using system fallback:', fontError);
        }
        setAppIsReady(true);
      }
    }
    prepare();
  }, [fontsLoaded, fontError]);

  return (
    <ErrorBoundary>
      <SafeAreaProvider>
        <ThemeProvider initialPreference="light">
          <MainApp fontsLoaded={fontsLoaded} fontError={fontError} />
          {/* Render custom AnimatedSplash immediately as the very first screen */}
          {!splashFinished && (
            <AnimatedSplash onFinish={() => setSplashFinished(true)} />
          )}
        </ThemeProvider>
      </SafeAreaProvider>
    </ErrorBoundary>
  );
}
