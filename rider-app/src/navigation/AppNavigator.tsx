import React, { useState } from 'react';
import { View, StyleSheet, TouchableOpacity, Text, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { colors, spacing, typography, radii } from '../design-system/tokens';
import { Header } from '../design-system/Header';
import { useAuth } from '../context/AuthContext';
import { LoginScreen } from '../features/auth/LoginScreen';
import { RiderDashboardScreen } from '../features/dashboard/RiderDashboardScreen';
import { DeliveryDetailsScreen } from '../features/deliveries/DeliveryDetailsScreen';
import { ProfileScreen } from '../features/profile/ProfileScreen';

export type ActiveTab = 'dashboard' | 'profile';

export const AppNavigator: React.FC = () => {
  const { isAuthenticated, isLoading, user } = useAuth();

  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [dashboardVersion, setDashboardVersion] = useState<number>(0);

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
    );
  }

  // 4. Authenticated Main Navigation
  const getHeaderTitle = (): string => {
    switch (activeTab) {
      case 'profile':
        return 'Partner Profile';
      case 'dashboard':
      default:
        return 'JesFi Rider';
    }
  };

  const getHeaderSubtitle = (): string => {
    switch (activeTab) {
      case 'profile':
        return 'Account & Station Details';
      case 'dashboard':
      default:
        return 'Assigned Deliveries';
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      {/* Dynamic Screen Header */}
      <Header
        title={getHeaderTitle()}
        subtitle={getHeaderSubtitle()}
        onBack={activeTab !== 'dashboard' ? () => setActiveTab('dashboard') : undefined}
      />

      {/* Screen Container */}
      <View style={styles.screenContainer}>
        {activeTab === 'dashboard' && (
          <RiderDashboardScreen
            key={`dashboard-${dashboardVersion}`}
            onSelectOrder={(orderId) => setSelectedOrderId(orderId)}
          />
        )}
        {activeTab === 'profile' && <ProfileScreen />}
      </View>

      {/* Bottom Navigation Tab Bar */}
      <View style={styles.tabBar}>
        {/* Tab 1: Dashboard / Deliveries */}
        <TouchableOpacity
          style={styles.tabItem}
          onPress={() => setActiveTab('dashboard')}
          activeOpacity={0.7}
          accessibilityRole="tab"
          accessibilityLabel="Deliveries Dashboard Tab"
          accessibilityState={{ selected: activeTab === 'dashboard' }}
        >
          <View
            style={[
              styles.iconWrapper,
              activeTab === 'dashboard' && styles.iconWrapperActive,
            ]}
          >
            <Ionicons
              name={activeTab === 'dashboard' ? 'bicycle' : 'bicycle-outline'}
              size={22}
              color={activeTab === 'dashboard' ? colors.charcoal : colors.textSecondary}
            />
          </View>
          <Text
            style={[
              styles.tabLabel,
              activeTab === 'dashboard' && styles.tabLabelActive,
            ]}
          >
            Tasks
          </Text>
        </TouchableOpacity>

        {/* Tab 2: Profile */}
        <TouchableOpacity
          style={styles.tabItem}
          onPress={() => setActiveTab('profile')}
          activeOpacity={0.7}
          accessibilityRole="tab"
          accessibilityLabel="Partner Profile Tab"
          accessibilityState={{ selected: activeTab === 'profile' }}
        >
          <View
            style={[
              styles.iconWrapper,
              activeTab === 'profile' && styles.iconWrapperActive,
            ]}
          >
            <Ionicons
              name={activeTab === 'profile' ? 'person' : 'person-outline'}
              size={20}
              color={activeTab === 'profile' ? colors.charcoal : colors.textSecondary}
            />
          </View>
          <Text
            style={[
              styles.tabLabel,
              activeTab === 'profile' && styles.tabLabelActive,
            ]}
          >
            Profile
          </Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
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
  iconWrapper: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.xs,
    borderRadius: radii.pill,
  },
  iconWrapperActive: {
    backgroundColor: colors.primaryYellow,
  },
  tabLabel: {
    fontSize: typography.sizes.xs,
    color: colors.textSecondary,
    fontWeight: typography.weights.medium,
    marginTop: 2,
  },
  tabLabelActive: {
    color: colors.charcoal,
    fontWeight: typography.weights.bold,
  },
});

export default AppNavigator;
