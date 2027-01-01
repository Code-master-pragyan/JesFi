import React, { useEffect, useRef, useState } from 'react';
import { View, StyleSheet, TouchableOpacity, Text, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { colors, spacing, typography, radii } from '../design-system/tokens';
import { Header } from '../design-system/Header';
import { useAuth } from '../context/AuthContext';
import { LoginScreen } from '../features/auth/LoginScreen';
import { RiderDashboardScreen } from '../features/dashboard/RiderDashboardScreen';
import { DeliveredHistoryScreen } from '../features/deliveries/DeliveredHistoryScreen';
import { DeliveryDetailsScreen } from '../features/deliveries/DeliveryDetailsScreen';
import { ProfileScreen } from '../features/profile/ProfileScreen';
import { RiderNotificationsScreen } from '../features/notifications/RiderNotificationsScreen';
import {
  riderNotificationService,
  subscribeToRiderNotificationTaps,
} from '../services/riderNotificationService';
import riderSocketService from '../services/riderSocketService';
import riderLocationService from '../services/riderLocationService';
import { BackgroundLocationDisclosureModal } from '../components/BackgroundLocationDisclosureModal';

export type ActiveTab = 'dashboard' | 'history' | 'profile' | 'notifications';

export const AppNavigator: React.FC = () => {
  const { isAuthenticated, isLoading, user } = useAuth();

  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [dashboardVersion, setDashboardVersion] = useState<number>(0);
  const [unreadCount, setUnreadCount] = useState<number>(0);
  const [bgDisclosureVisible, setBgDisclosureVisible] = useState<boolean>(false);
  const bgDisclosureResolverRef = useRef<((allowed: boolean) => void) | null>(null);

  useEffect(() => {
    const unregister = riderLocationService.registerBackgroundDisclosurePresenter(() => {
      return new Promise<boolean>((resolve) => {
        if (bgDisclosureResolverRef.current) {
          bgDisclosureResolverRef.current(false);
        }
        bgDisclosureResolverRef.current = resolve;
        setBgDisclosureVisible(true);
      });
    });

    return () => {
      unregister();
      if (bgDisclosureResolverRef.current) {
        bgDisclosureResolverRef.current(false);
        bgDisclosureResolverRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!isAuthenticated) {
      setBgDisclosureVisible(false);
      if (bgDisclosureResolverRef.current) {
        bgDisclosureResolverRef.current(false);
        bgDisclosureResolverRef.current = null;
      }
      riderLocationService.resetBackgroundDisclosureSession();
    }
  }, [isAuthenticated]);

  const handleDeclineBackgroundDisclosure = () => {
    setBgDisclosureVisible(false);
    const resolve = bgDisclosureResolverRef.current;
    bgDisclosureResolverRef.current = null;
    resolve?.(false);
  };

  const handleAllowBackgroundDisclosure = () => {
    setBgDisclosureVisible(false);
    const resolve = bgDisclosureResolverRef.current;
    bgDisclosureResolverRef.current = null;
    resolve?.(true);
  };

  useEffect(() => {
    if (!isAuthenticated || !user) {
      setUnreadCount(0);
      return;
    }

    riderNotificationService.fetchUnreadCount().then(setUnreadCount).catch(() => {});
    const unsubSocket = riderSocketService.subscribeNotifications(() => {
      setUnreadCount((prev) => prev + 1);
    });
    const unsubTap = subscribeToRiderNotificationTaps((orderId) => {
      setSelectedOrderId(orderId);
    });

    return () => {
      unsubSocket();
      unsubTap();
    };
  }, [isAuthenticated, user]);

  // 1. Initial Session Restoration State
  if (isLoading) {
    return (
      <SafeAreaView style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={colors.primaryYellow} />
        <Text style={styles.loadingText}>Restoring delivery session...</Text>
      </SafeAreaView>
    );
  }

  // 2. Unauthenticated State -> Render Login Screen
  if (!isAuthenticated || !user) {
    return <LoginScreen />;
  }

  // 3. Drill-down: Delivery Details Screen
  if (selectedOrderId) {
    return (
      <>
        <SafeAreaView style={styles.container}>
          <DeliveryDetailsScreen
            orderId={selectedOrderId}
            onBack={() => {
              setSelectedOrderId(null);
              setDashboardVersion((v) => v + 1);
            }}
            onOrderUpdated={() => {
              setDashboardVersion((v) => v + 1);
            }}
          />
        </SafeAreaView>
        <BackgroundLocationDisclosureModal
          visible={bgDisclosureVisible}
          onAllow={handleAllowBackgroundDisclosure}
          onDecline={handleDeclineBackgroundDisclosure}
        />
      </>
    );
  }

  // 4. Authenticated Main Navigation
  const getHeaderTitle = (): string => {
    switch (activeTab) {
      case 'notifications':
        return 'Notifications';
      case 'history':
        return 'Delivered History';
      case 'profile':
        return 'Partner Profile';
      case 'dashboard':
      default:
        return 'JesFi Rider';
    }
  };

  const getHeaderSubtitle = (): string => {
    switch (activeTab) {
      case 'notifications':
        return 'Dispatch & Delivery Alerts';
      case 'history':
        return 'Completed Orders & +5 Pts Rewards';
      case 'profile':
        return 'Account & Station Details';
      case 'dashboard':
      default:
        return 'Assigned Deliveries';
    }
  };

  return (
    <>
      <SafeAreaView style={styles.container}>
      {/* Dynamic Screen Header */}
      <Header
        title={getHeaderTitle()}
        subtitle={getHeaderSubtitle()}
        onBack={activeTab !== 'dashboard' ? () => setActiveTab('dashboard') : undefined}
        rightAction={
          activeTab !== 'notifications' ? (
            <TouchableOpacity
              onPress={() => setActiveTab('notifications')}
              activeOpacity={0.75}
              style={{ padding: 6, position: 'relative' }}
              accessibilityLabel="Open rider notifications"
            >
              <Ionicons name="notifications-outline" size={22} color={colors.charcoal} />
              {unreadCount > 0 && (
                <View
                  style={{
                    position: 'absolute',
                    top: 2,
                    right: 2,
                    minWidth: 16,
                    height: 16,
                    borderRadius: 8,
                    backgroundColor: '#E52222',
                    alignItems: 'center',
                    justifyContent: 'center',
                    paddingHorizontal: 3,
                  }}
                >
                  <Text style={{ color: '#FFFFFF', fontSize: 9, fontWeight: '800' }}>
                    {unreadCount > 99 ? '99+' : unreadCount}
                  </Text>
                </View>
              )}
            </TouchableOpacity>
          ) : undefined
        }
      />

      {/* Screen Container */}
      <View style={styles.screenContainer}>
        {activeTab === 'dashboard' && (
          <RiderDashboardScreen
            key={`dashboard-${dashboardVersion}`}
            onSelectOrder={(orderId) => setSelectedOrderId(orderId)}
          />
        )}
        {activeTab === 'history' && (
          <DeliveredHistoryScreen
            key={`history-${dashboardVersion}`}
            onSelectOrder={(orderId) => setSelectedOrderId(orderId)}
          />
        )}
        {activeTab === 'profile' && <ProfileScreen />}
        {activeTab === 'notifications' && (
          <RiderNotificationsScreen
            onSelectOrder={(orderId) => setSelectedOrderId(orderId)}
            onUnreadCountChange={setUnreadCount}
          />
        )}
      </View>

      {/* Bottom Navigation Tab Bar */}
      <View style={styles.tabBar}>
        {/* Tab 1: Dashboard / Deliveries */}
        <TouchableOpacity
          style={styles.tabItem}
          onPress={() => setActiveTab('dashboard')}
          activeOpacity={0.8}
          accessibilityRole="tab"
          accessibilityLabel="Deliveries Dashboard Tab"
          accessibilityState={{ selected: activeTab === 'dashboard' }}
        >
          <View
            style={[
              styles.tabCapsule,
              activeTab === 'dashboard' && styles.tabCapsuleActive,
            ]}
          >
            <Ionicons
              name={activeTab === 'dashboard' ? 'bicycle' : 'bicycle-outline'}
              size={20}
              color={activeTab === 'dashboard' ? colors.charcoal : colors.textSecondary}
            />
            <Text
              numberOfLines={1}
              style={[
                styles.tabLabel,
                activeTab === 'dashboard' && styles.tabLabelActive,
              ]}
            >
              Tasks
            </Text>
          </View>
        </TouchableOpacity>

        {/* Tab 2: Delivered History */}
        <TouchableOpacity
          style={styles.tabItem}
          onPress={() => setActiveTab('history')}
          activeOpacity={0.8}
          accessibilityRole="tab"
          accessibilityLabel="Delivered History Tab"
          accessibilityState={{ selected: activeTab === 'history' }}
        >
          <View
            style={[
              styles.tabCapsule,
              activeTab === 'history' && styles.tabCapsuleActive,
            ]}
          >
            <Ionicons
              name={activeTab === 'history' ? 'checkmark-done-circle' : 'checkmark-done-circle-outline'}
              size={20}
              color={activeTab === 'history' ? colors.charcoal : colors.textSecondary}
            />
            <Text
              numberOfLines={1}
              style={[
                styles.tabLabel,
                activeTab === 'history' && styles.tabLabelActive,
              ]}
            >
              History
            </Text>
          </View>
        </TouchableOpacity>

        {/* Tab 3: Profile */}
        <TouchableOpacity
          style={styles.tabItem}
          onPress={() => setActiveTab('profile')}
          activeOpacity={0.8}
          accessibilityRole="tab"
          accessibilityLabel="Partner Profile Tab"
          accessibilityState={{ selected: activeTab === 'profile' }}
        >
          <View
            style={[
              styles.tabCapsule,
              activeTab === 'profile' && styles.tabCapsuleActive,
            ]}
          >
            <Ionicons
              name={activeTab === 'profile' ? 'person' : 'person-outline'}
              size={18}
              color={activeTab === 'profile' ? colors.charcoal : colors.textSecondary}
            />
            <Text
              numberOfLines={1}
              style={[
                styles.tabLabel,
                activeTab === 'profile' && styles.tabLabelActive,
              ]}
            >
              Profile
            </Text>
          </View>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
    <BackgroundLocationDisclosureModal
      visible={bgDisclosureVisible}
      onAllow={handleAllowBackgroundDisclosure}
      onDecline={handleDeclineBackgroundDisclosure}
    />
  </>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.white,
  },
  loadingContainer: {
    flex: 1,
    backgroundColor: colors.white,
    justifyContent: 'center',
    alignItems: 'center',
    gap: spacing.md,
  },
  loadingText: {
    fontSize: typography.sizes.sm,
    color: colors.textSecondary,
    fontWeight: typography.weights.medium,
  },
  screenContainer: {
    flex: 1,
  },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: colors.white,
    borderTopWidth: 1,
    borderTopColor: colors.borderGrey,
    paddingVertical: spacing.sm,
    paddingBottom: spacing.sm + 4,
    justifyContent: 'space-around',
    alignItems: 'center',
  },
  tabItem: {
    alignItems: 'center',
    justifyContent: 'center',
    flex: 1,
  },
  tabCapsule: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 999,
    overflow: 'hidden',
  },
  tabCapsuleActive: {
    backgroundColor: colors.primaryYellow,
  },
  tabLabel: {
    fontSize: typography.sizes.xs,
    color: colors.textSecondary,
    fontWeight: typography.weights.semibold,
  },
  tabLabelActive: {
    color: colors.charcoal,
    fontWeight: typography.weights.bold,
  },
});

export default AppNavigator;
