import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  RefreshControl,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ViewStyle
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BRAND_COLORS } from '../../design-system/theme/colors';
import { Icon } from '../../design-system/components/Navigation/Icon';
import {
  CustomerOrderData,
  isOrderActive,
  isOrderPast,
  orderService
} from '../../services/orderService';
import { OrderCard } from './components/OrderCard';
import { OrderEmptyState } from './components/OrderEmptyState';
import { HomeBottomNavigation, HomeNavTab } from '../home/components/HomeBottomNavigation';

export type OrderFilterTab = 'active' | 'past';

export interface OrdersScreenProps {
  userToken: string;
  onSelectOrder: (order: CustomerOrderData) => void;
  onTrackOrder?: (order: CustomerOrderData) => void;
  onBack: () => void;
  onStartShopping: () => void;
  onTabChange?: (tab: HomeNavTab) => void;
  cartCount?: number;
  style?: ViewStyle;
}

/**
 * Stage 3.3.4 — Customer Orders Screen
 * Displays active and past order history with tabs, pull-to-refresh,
 * empty states, and order details navigation.
 */
export const OrdersScreen: React.FC<OrdersScreenProps> = ({
  userToken,
  onSelectOrder,
  onTrackOrder,
  onBack,
  onStartShopping,
  onTabChange,
  cartCount = 0,
  style
}) => {
  const insets = useSafeAreaInsets();
  const topInset = Math.max(
    insets.top,
    Platform.OS === 'android' ? (StatusBar.currentHeight || 28) : 0
  );
  const [activeTab, setActiveTab] = useState<OrderFilterTab>('active');
  const [orders, setOrders] = useState<CustomerOrderData[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadOrders = async (showLoadingSpinner = true) => {
    if (!userToken) {
      setIsLoading(false);
      return;
    }
    if (showLoadingSpinner) setIsLoading(true);
    setErrorMessage(null);

    try {
      const res = await orderService.fetchCustomerOrders(userToken);
      setOrders(res.orders || []);
    } catch (err: any) {
      setErrorMessage(err.message || 'Failed to retrieve order history.');
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    loadOrders(true);
  }, [userToken]);

  const handleRefresh = () => {
    setIsRefreshing(true);
    loadOrders(false);
  };

  const handleRateOrder = async (targetOrder: CustomerOrderData, rating: number) => {
    if (!userToken || !targetOrder?.id) return;
    const prevRating = targetOrder.customerRating ?? null;
    setOrders((prev) =>
      prev.map((o) => (o.id === targetOrder.id ? { ...o, customerRating: rating } : o))
    );
    try {
      const res = await orderService.rateDeliveredOrder(
        targetOrder.id,
        { rating, comment: targetOrder.customerReview || '' },
        userToken
      );
      if (res?.order) {
        setOrders((prev) =>
          prev.map((o) => (o.id === targetOrder.id ? { ...o, ...res.order } : o))
        );
      }
    } catch {
      setOrders((prev) =>
        prev.map((o) => (o.id === targetOrder.id ? { ...o, customerRating: prevRating } : o))
      );
    }
  };

  // Segregate orders by active vs past
  const activeOrders = orders.filter(o => isOrderActive(o.status));
  const pastOrders = orders.filter(o => isOrderPast(o.status));

  const currentList = activeTab === 'active' ? activeOrders : pastOrders;
  const hasActiveOrders = activeOrders.length > 0;

  return (
    <View style={[styles.root, style]}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />

      {/* Screen Header (Hardware-Aware Top Notch Inset) */}
      <View style={[styles.navHeader, { paddingTop: topInset + 8 }]}>
        <View style={styles.navHeaderRow}>
          <TouchableOpacity
            onPress={onBack}
            style={styles.backBtn}
            accessibilityRole="button"
            accessibilityLabel="Back to Profile"
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <Icon name="arrow-back" size={20} color={BRAND_COLORS.charcoal} />
          </TouchableOpacity>

          <View style={styles.headerTitleGroup} pointerEvents="none">
            <Text style={styles.headerTitle}>My Orders</Text>
          </View>

          <View style={styles.headerRightPlaceholder} />
        </View>
      </View>

      {/* Filter Tabs (Active vs Past) */}
      <View style={styles.tabBar}>
        <TouchableOpacity
          activeOpacity={0.8}
          onPress={() => setActiveTab('active')}
          style={[
            styles.tabItem,
            activeTab === 'active' && (hasActiveOrders ? styles.tabItemActiveGreen : styles.tabItemActive),
          ]}
          accessibilityRole="tab"
          accessibilityState={{ selected: activeTab === 'active' }}
        >
          <View style={styles.tabItemInner}>
            {hasActiveOrders && <View style={styles.activeOrdersPulseDot} />}
            <Text
              style={[
                styles.tabLabel,
                activeTab === 'active' && (hasActiveOrders ? styles.tabLabelActiveGreen : styles.tabLabelActive),
                hasActiveOrders && activeTab !== 'active' && styles.tabLabelHasActive,
              ]}
            >
              Active Orders ({activeOrders.length})
            </Text>
          </View>
        </TouchableOpacity>

        <TouchableOpacity
          activeOpacity={0.8}
          onPress={() => setActiveTab('past')}
          style={[styles.tabItem, activeTab === 'past' && styles.tabItemActive]}
          accessibilityRole="tab"
          accessibilityState={{ selected: activeTab === 'past' }}
        >
          <Text style={[styles.tabLabel, activeTab === 'past' && styles.tabLabelActive]}>
            Past Orders ({pastOrders.length})
          </Text>
        </TouchableOpacity>
      </View>

      {/* Main List / Empty State */}
      {isLoading ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color={BRAND_COLORS.charcoal} />
          <Text style={styles.loadingText}>Loading your orders...</Text>
        </View>
      ) : errorMessage ? (
        <View style={styles.centerContainer}>
          <Icon name="alert-circle-outline" size={40} color={BRAND_COLORS.red} style={{ marginBottom: 10 }} />
          <Text style={styles.errorTitle}>Could not load orders</Text>
          <Text style={styles.errorSubtitle}>{errorMessage}</Text>
          <TouchableOpacity onPress={() => loadOrders(true)} style={styles.retryBtn}>
            <Text style={styles.retryBtnText}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <ScrollView
          style={styles.scrollList}
          contentContainerStyle={[
            styles.scrollContent,
            currentList.length === 0 && styles.scrollContentEmpty,
            { paddingBottom: Math.max(insets.bottom, 10) + 96 }
          ]}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={handleRefresh}
              colors={[BRAND_COLORS.charcoal]}
              tintColor={BRAND_COLORS.charcoal}
            />
          }
        >
          {currentList.length === 0 ? (
            <OrderEmptyState
              filter={activeTab}
              onStartShopping={onStartShopping}
            />
          ) : (
            currentList.map(order => (
              <OrderCard
                key={order.id}
                order={order}
                onPress={onSelectOrder}
                onTrack={onTrackOrder}
                onRateOrder={handleRateOrder}
              />
            ))
          )}
        </ScrollView>
      )}

      {onTabChange && (
        <HomeBottomNavigation
          activeTab="orders"
          onTabChange={onTabChange}
          cartCount={cartCount}
        />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#F9FAFB'
  },
  navHeader: {
    backgroundColor: '#FFFFFF',
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
    zIndex: 10,
  },
  navHeaderRow: {
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    position: 'relative',
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
  headerTitleGroup: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1,
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: 0.2,
    color: BRAND_COLORS.charcoal,
  },
  headerRightPlaceholder: {
    width: 38,
  },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#E5E7EB'
  },
  tabItem: {
    flex: 1,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
    borderBottomWidth: 2.5,
    borderBottomColor: 'transparent'
  },
  tabItemActive: {
    borderBottomColor: BRAND_COLORS.charcoal
  },
  tabItemActiveGreen: {
    borderBottomColor: '#10B981',
  },
  tabItemInner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  activeOrdersPulseDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: '#10B981',
  },
  tabLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: '#6B7280'
  },
  tabLabelActive: {
    color: BRAND_COLORS.charcoal,
    fontWeight: '800'
  },
  tabLabelActiveGreen: {
    color: '#10B981',
    fontWeight: '800',
  },
  tabLabelHasActive: {
    color: '#059669',
    fontWeight: '700',
  },
  scrollList: {
    flex: 1
  },
  scrollContent: {
    padding: 16
  },
  scrollContentEmpty: {
    flexGrow: 1,
    justifyContent: 'center'
  },
  centerContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24
  },
  loadingText: {
    marginTop: 12,
    fontSize: 13,
    color: '#6B7280',
    fontWeight: '600'
  },
  errorTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: BRAND_COLORS.charcoal,
    marginBottom: 6
  },
  errorSubtitle: {
    fontSize: 13,
    color: '#6B7280',
    textAlign: 'center',
    lineHeight: 18,
    marginBottom: 16
  },
  retryBtn: {
    backgroundColor: BRAND_COLORS.yellow,
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 10
  },
  retryBtnText: {
    fontSize: 13,
    fontWeight: '800',
    color: BRAND_COLORS.charcoal
  }
});

export default OrdersScreen;
