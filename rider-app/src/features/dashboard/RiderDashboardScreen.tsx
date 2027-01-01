import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  RefreshControl,
  TouchableOpacity,
  ActivityIndicator,
  AppState,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, spacing, typography, radii } from '../../design-system/tokens';
import { Card } from '../../design-system/Card';
import { Badge } from '../../design-system/Badge';
import { Button } from '../../design-system/Button';
import { DeliveryOrder } from '../../types';
import riderOrderService from '../../services/riderOrderService';
import riderSocketService from '../../services/riderSocketService';
import riderLocationService from '../../services/riderLocationService';
import { useAuth } from '../../context/AuthContext';

export interface RiderDashboardScreenProps {
  onSelectOrder: (orderId: string) => void;
}

export const RiderDashboardScreen: React.FC<RiderDashboardScreenProps> = ({
  onSelectOrder,
}) => {
  const { user, token } = useAuth();

  const [orders, setOrders] = useState<DeliveryOrder[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isBackgroundLocationGranted, setIsBackgroundLocationGranted] = useState<boolean | null>(
    null
  );

  const syncBackgroundLocationStatus = useCallback(async (autoPromptIfMissing: boolean) => {
    try {
      const perms = await riderLocationService.checkPermissions();
      setIsBackgroundLocationGranted(perms.backgroundGranted);

      if (!perms.backgroundGranted && autoPromptIfMissing) {
        await riderLocationService.requestBackgroundPermissions();
        const updatedPerms = await riderLocationService.checkPermissions();
        setIsBackgroundLocationGranted(updatedPerms.backgroundGranted);
      }
    } catch {
      // Keep dashboard operational even if permission inspection fails
    }
  }, []);

  const handleEnableBackgroundLocationPress = useCallback(async () => {
    try {
      await riderLocationService.requestBackgroundPermissions({ forcePrompt: true });
      const updatedPerms = await riderLocationService.checkPermissions();
      setIsBackgroundLocationGranted(updatedPerms.backgroundGranted);
    } catch {
      // Non-fatal
    }
  }, []);

  useEffect(() => {
    syncBackgroundLocationStatus(true);
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        syncBackgroundLocationStatus(false);
      }
    });
    return () => {
      sub.remove();
    };
  }, [syncBackgroundLocationStatus]);

  const fetchTasks = useCallback(async (isPullRefresh = false) => {
    if (isPullRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setErrorMessage(null);

    try {
      const response = await riderOrderService.fetchTasks();
      if (response && response.data) {
        setOrders(response.data);
      } else {
        setOrders([]);
      }
    } catch (err: any) {
      setErrorMessage(
        err.message || 'Failed to retrieve assigned deliveries. Please check your network.'
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchTasks();
  }, [fetchTasks]);

  // Real-time assignment listener: auto-refresh task board when Shop Manager assigns an order
  useEffect(() => {
    if (!token) return;

    try {
      const socket = riderSocketService.connect(token);
      const handleTaskAssignment = () => {
        fetchTasks(true);
      };

      socket.on('order:rider_assigned', handleTaskAssignment);
      socket.on('orders:assigned', handleTaskAssignment);
      socket.on('order:ready_for_pickup', handleTaskAssignment);

      return () => {
        socket.off('order:rider_assigned', handleTaskAssignment);
        socket.off('orders:assigned', handleTaskAssignment);
        socket.off('order:ready_for_pickup', handleTaskAssignment);
      };
    } catch (err) {
      console.warn('[RiderDashboard] Real-time assignment listener error:', err);
    }
  }, [token, fetchTasks]);

  const townName =
    user?.town && typeof user.town === 'object'
      ? user.town.name
      : typeof user?.town === 'string'
      ? user.town
      : 'Designated Town';

  const renderOrderItem = ({ item }: { item: DeliveryOrder }) => {
    const isReady = item.status === 'ready_for_pickup';
    const isOut = item.status === 'out_for_delivery';

    return (
      <TouchableOpacity
        activeOpacity={0.85}
        onPress={() => onSelectOrder(item.id)}
        style={styles.cardWrapper}
        accessibilityRole="button"
        accessibilityLabel={`Order ${item.id.slice(-6)} from ${item.shop?.name || 'Shop'}`}
      >
        <Card variant="outlined" style={styles.orderCard}>
          {/* Card Header: Order Reference & Status Badge */}
          <View style={styles.cardHeader}>
            <View style={styles.orderIdGroup}>
              <Text style={styles.orderLabel}>ORDER</Text>
              <Text style={styles.orderId}>#{item.id.slice(-6).toUpperCase()}</Text>
            </View>

            <Badge
              label={isReady ? 'Ready for Pickup' : isOut ? 'Out for Delivery' : item.status}
              variant={isReady ? 'ready' : isOut ? 'out_for_delivery' : 'neutral'}
            />
          </View>

          {/* Store Origin Row */}
          <View style={styles.sectionRow}>
            <View style={styles.pinIconBox}>
              <Ionicons name="storefront-outline" size={16} color={colors.charcoal} />
            </View>
            <View style={styles.addressTextGroup}>
              <Text style={styles.sectionTitle} numberOfLines={1}>
                {item.shop?.name || 'Local Merchant'}
              </Text>
              <Text style={styles.addressText} numberOfLines={1}>
                {item.shop?.address || 'Storefront pickup'}
              </Text>
            </View>
          </View>

          {/* Customer Destination Row */}
          <View style={styles.sectionRow}>
            <View style={[styles.pinIconBox, styles.destIconBox]}>
              <Ionicons name="location-outline" size={16} color={colors.primaryRed} />
            </View>
            <View style={styles.addressTextGroup}>
              <Text style={styles.sectionTitle} numberOfLines={1}>
                {item.customerName || 'Valued Customer'}
              </Text>
              <Text style={styles.addressText} numberOfLines={2}>
                {item.address || 'Delivery destination'}
              </Text>
            </View>
          </View>

          {/* Footer: COD Amount & Action Trigger */}
          <View style={styles.cardFooter}>
            <View style={styles.codBox}>
              <Text style={styles.codLabel}>Cash on Delivery</Text>
              <Text style={styles.codAmount}>₹{item.totalAmount}</Text>
            </View>

            <View style={styles.viewDetailsRow}>
              <Text style={styles.viewDetailsText}>View Details</Text>
              <Ionicons name="chevron-forward" size={16} color={colors.charcoal} />
            </View>
          </View>
        </Card>
      </TouchableOpacity>
    );
  };

  const renderEmptyState = () => {
    if (loading) return null;

    return (
      <View style={styles.emptyContainer}>
        <View style={styles.emptyIconCircle}>
          <Ionicons name="bicycle-outline" size={40} color={colors.textSecondary} />
        </View>
        <Text style={styles.emptyTitle}>No Deliveries Assigned</Text>
        <Text style={styles.emptySubtitle}>
          You currently have no active orders in {townName}. When store managers assign orders to you, they will appear here automatically.
        </Text>
        <Button
          title="Refresh Task Board"
          onPress={() => fetchTasks(false)}
          variant="secondary"
          size="md"
          icon={<Ionicons name="refresh" size={16} color={colors.charcoal} />}
          style={styles.refreshButton}
        />
      </View>
    );
  };

  return (
    <View style={styles.container}>
      {/* Rider Status Ribbon */}
      <View style={styles.statusRibbon}>
        <View style={styles.ribbonLeft}>
          <View style={styles.onlineDot} />
          <Text style={styles.riderGreeting}>
            Partner: <Text style={styles.boldText}>{user?.name || 'Rider'}</Text>
          </Text>
        </View>
        <Badge label={townName} variant="neutral" />
      </View>

      {/* Prominent Background Location Disclosure Banner (shown whenever not yet granted, even with 0 deliveries) */}
      {isBackgroundLocationGranted === false ? (
        <View style={styles.bgLocationBanner}>
          <View style={styles.bgLocationBannerHeader}>
            <View style={styles.bgLocationIconBox}>
              <Ionicons name="navigate" size={18} color={colors.charcoal} />
            </View>
            <View style={styles.bgLocationTextGroup}>
              <Text style={styles.bgLocationTitle}>Enable Background Location</Text>
              <Text style={styles.bgLocationSubtitle}>
                Required for live delivery tracking, route updates, and nearby order assignments when the app is closed or not in use.
              </Text>
            </View>
          </View>
          <Button
            title="Enable Background Location"
            onPress={handleEnableBackgroundLocationPress}
            variant="primary"
            size="sm"
            style={styles.bgLocationButton}
          />
        </View>
      ) : null}

      {/* Error View */}
      {errorMessage ? (
        <View style={styles.errorContainer}>
          <Ionicons name="warning-outline" size={24} color={colors.primaryRed} />
          <Text style={styles.errorText}>{errorMessage}</Text>
          <Button
            title="Retry Connection"
            onPress={() => fetchTasks(false)}
            variant="outline"
            size="sm"
          />
        </View>
      ) : null}

      {/* Loading Indicator */}
      {loading && !refreshing ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={colors.primaryYellow} />
          <Text style={styles.loadingText}>Fetching assigned deliveries...</Text>
        </View>
      ) : (
        <FlatList
          data={orders}
          keyExtractor={(item) => item.id}
          renderItem={renderOrderItem}
          contentContainerStyle={[
            styles.listContent,
            orders.length === 0 && styles.listContentEmpty,
          ]}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => fetchTasks(true)}
              tintColor={colors.charcoal}
              colors={[colors.primaryYellow]}
            />
          }
          ListEmptyComponent={renderEmptyState}
        />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.white,
  },
  statusRibbon: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    backgroundColor: colors.lightGrey,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderGrey,
  },
  ribbonLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  onlineDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.successGreen,
  },
  riderGreeting: {
    fontSize: typography.sizes.xs,
    color: colors.textSecondary,
  },
  boldText: {
    fontWeight: typography.weights.bold,
    color: colors.charcoal,
  },
  listContent: {
    padding: spacing.lg,
    paddingBottom: 40,
    gap: spacing.md,
  },
  listContentEmpty: {
    flexGrow: 1,
  },
  cardWrapper: {
    marginBottom: spacing.xs,
  },
  orderCard: {
    padding: spacing.md,
    gap: spacing.md,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: colors.lightGrey,
    paddingBottom: spacing.sm,
  },
  orderIdGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  orderLabel: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.bold,
    color: colors.textMuted,
  },
  orderId: {
    fontSize: typography.sizes.md,
    fontWeight: typography.weights.heavy,
    color: colors.charcoal,
  },
  sectionRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
  },
  pinIconBox: {
    width: 28,
    height: 28,
    borderRadius: radii.sm,
    backgroundColor: colors.lightGrey,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  destIconBox: {
    backgroundColor: '#FEE2E2',
  },
  addressTextGroup: {
    flex: 1,
  },
  sectionTitle: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.bold,
    color: colors.charcoal,
  },
  addressText: {
    fontSize: typography.sizes.xs,
    color: colors.textSecondary,
    marginTop: 2,
    lineHeight: 16,
  },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: colors.surfaceSubtle,
    marginHorizontal: -spacing.md,
    marginBottom: -spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderBottomLeftRadius: radii.lg,
    borderBottomRightRadius: radii.lg,
    borderTopWidth: 1,
    borderTopColor: colors.borderGrey,
  },
  codBox: {
    flexDirection: 'column',
  },
  codLabel: {
    fontSize: typography.sizes.xs,
    color: colors.textSecondary,
    fontWeight: typography.weights.medium,
  },
  codAmount: {
    fontSize: typography.sizes.md,
    fontWeight: typography.weights.heavy,
    color: colors.charcoal,
  },
  viewDetailsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  viewDetailsText: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.bold,
    color: colors.charcoal,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: spacing.md,
  },
  loadingText: {
    fontSize: typography.sizes.sm,
    color: colors.textSecondary,
  },
  errorContainer: {
    margin: spacing.lg,
    padding: spacing.lg,
    backgroundColor: '#FEF2F2',
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: '#FECACA',
    alignItems: 'center',
    gap: spacing.sm,
  },
  errorText: {
    fontSize: typography.sizes.sm,
    color: colors.primaryRed,
    textAlign: 'center',
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.xxxl,
    gap: spacing.md,
  },
  emptyIconCircle: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: colors.lightGrey,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xs,
  },
  emptyTitle: {
    fontSize: typography.sizes.lg,
    fontWeight: typography.weights.bold,
    color: colors.charcoal,
  },
  emptySubtitle: {
    fontSize: typography.sizes.sm,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 20,
  },
  refreshButton: {
    marginTop: spacing.sm,
  },
  bgLocationBanner: {
    marginHorizontal: spacing.lg,
    marginTop: spacing.md,
    padding: spacing.md,
    backgroundColor: '#FFFBEB',
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: '#FDE68A',
    gap: spacing.sm,
  },
  bgLocationBannerHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  bgLocationIconBox: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.primaryYellow,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  bgLocationTextGroup: {
    flex: 1,
    gap: 2,
  },
  bgLocationTitle: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.bold,
    color: colors.charcoal,
  },
  bgLocationSubtitle: {
    fontSize: typography.sizes.xs,
    color: colors.textSecondary,
    lineHeight: 16,
  },
  bgLocationButton: {
    alignSelf: 'stretch',
  },
});

export default RiderDashboardScreen;
