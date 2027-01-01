import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  RefreshControl,
  TouchableOpacity,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, spacing, typography, radii } from '../../design-system/tokens';
import { Card } from '../../design-system/Card';
import { Badge } from '../../design-system/Badge';
import { Button } from '../../design-system/Button';
import { DeliveryOrder } from '../../types';
import riderOrderService from '../../services/riderOrderService';
import { useAuth } from '../../context/AuthContext';

export interface DeliveredHistoryScreenProps {
  onSelectOrder: (orderId: string) => void;
}

const PAGE_LIMIT = 15;

const formatDeliveredDate = (iso?: string | null): string => {
  if (!iso) return 'Completed';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Completed';
  return date.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

export const DeliveredHistoryScreen: React.FC<DeliveredHistoryScreenProps> = ({
  onSelectOrder,
}) => {
  const { user } = useAuth();

  const [orders, setOrders] = useState<DeliveryOrder[]>([]);
  const [totalPoints, setTotalPoints] = useState<number>(user?.riderPoints ?? 0);
  const [totalDeliveries, setTotalDeliveries] = useState<number>(user?.totalDeliveries ?? 0);
  const [page, setPage] = useState<number>(1);
  const [totalPages, setTotalPages] = useState<number>(1);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadHistory = useCallback(async (targetPage = 1, mode: 'initial' | 'refresh' | 'more' = 'initial') => {
    if (mode === 'refresh') {
      setRefreshing(true);
    } else if (mode === 'more') {
      setLoadingMore(true);
    } else {
      setLoading(true);
    }
    setErrorMessage(null);

    try {
      const response = await riderOrderService.fetchDeliveredHistory(targetPage, PAGE_LIMIT);
      const list = Array.isArray(response?.data) ? response.data : [];

      if (targetPage === 1) {
        setOrders(list);
      } else {
        setOrders((prev) => {
          const seen = new Set(prev.map((o) => o.id));
          const uniqueNext = list.filter((o) => !seen.has(o.id));
          return [...prev, ...uniqueNext];
        });
      }

      if (response?.riderStats) {
        setTotalPoints(response.riderStats.points);
        setTotalDeliveries(response.riderStats.totalDeliveries);
      } else if (response?.pagination) {
        const count = response.pagination.total ?? list.length;
        setTotalDeliveries((prev) => Math.max(prev, count));
        setTotalPoints((prev) => Math.max(prev, count * 5));
      }

      setPage(response?.pagination?.page ?? targetPage);
      setTotalPages(response?.pagination?.totalPages ?? 1);
    } catch (err: any) {
      setErrorMessage(
        err?.message || 'Failed to load delivered history. Please check your connection.'
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
      setLoadingMore(false);
    }
  }, []);

  useEffect(() => {
    loadHistory(1, 'initial');
  }, [loadHistory]);

  const handleLoadMore = () => {
    if (loading || refreshing || loadingMore) return;
    if (page >= totalPages) return;
    loadHistory(page + 1, 'more');
  };

  const renderOrderItem = ({ item }: { item: DeliveryOrder }) => {
    const shopNames =
      Array.isArray(item.shops) && item.shops.length > 0
        ? item.shops.map((s) => s.name).filter(Boolean).join(', ')
        : item.shop?.name || 'Partner Store';
    const itemCount = (item.items || []).reduce((sum, it) => sum + (Number(it.quantity) || 1), 0);
    const points = item.pointsEarned ?? 5;
    const deliveredWhen = formatDeliveredDate(item.deliveredAt || item.updatedAt);

    return (
      <TouchableOpacity
        activeOpacity={0.85}
        onPress={() => onSelectOrder(item.id)}
        style={styles.cardWrapper}
        accessibilityRole="button"
        accessibilityLabel={`Delivered order ${item.id.slice(-6)}`}
      >
        <Card variant="outlined" style={styles.orderCard}>
          <View style={styles.cardHeader}>
            <View style={styles.orderIdGroup}>
              <Text style={styles.orderLabel}>ORDER</Text>
              <Text style={styles.orderId}>#{item.id.slice(-6).toUpperCase()}</Text>
            </View>

            <View style={styles.badgeGroup}>
              <View style={styles.pointsPill}>
                <Ionicons name="star" size={11} color="#8A5A00" />
                <Text style={styles.pointsPillText}>+{points} pts</Text>
              </View>
              <Badge label="Delivered" variant="delivered" />
            </View>
          </View>

          <View style={styles.routeContainer}>
            <View style={styles.routeNode}>
              <View style={styles.pickupIcon}>
                <Ionicons name="storefront-outline" size={14} color={colors.charcoal} />
              </View>
              <View style={styles.nodeDetails}>
                <Text style={styles.nodeLabel}>PICKED UP FROM</Text>
                <Text style={styles.nodeTitle} numberOfLines={1}>
                  {shopNames}
                </Text>
                <Text style={styles.nodeAddress} numberOfLines={1}>
                  {item.shop?.address || 'Store location'}
                </Text>
              </View>
            </View>

            <View style={styles.routeConnector} />

            <View style={styles.routeNode}>
              <View style={styles.dropIcon}>
                <Ionicons name="location-outline" size={14} color={colors.successGreen} />
              </View>
              <View style={styles.nodeDetails}>
                <Text style={styles.nodeLabel}>DELIVERED TO</Text>
                <Text style={styles.nodeTitle} numberOfLines={1}>
                  {item.customerName || 'Customer'}
                </Text>
                <Text style={styles.nodeAddress} numberOfLines={2}>
                  {item.address || 'Customer delivery address'}
                </Text>
              </View>
            </View>
          </View>

          <View style={styles.cardFooter}>
            <View style={styles.metaGroup}>
              <Text style={styles.metaText}>
                {itemCount} {itemCount === 1 ? 'item' : 'items'} • ₹{Math.round(item.totalAmount || 0)}
              </Text>
              <Text style={styles.dateText}>{deliveredWhen}</Text>
            </View>

            <View style={styles.viewChip}>
              <Text style={styles.viewChipText}>Details</Text>
              <Ionicons name="chevron-forward" size={14} color={colors.charcoal} />
            </View>
          </View>
        </Card>
      </TouchableOpacity>
    );
  };

  const renderHeader = () => (
    <View style={styles.summarySection}>
      <View style={styles.pointsHeroCard}>
        <View style={styles.pointsHeroTop}>
          <View>
            <Text style={styles.pointsEyebrow}>JESFI RIDER REWARDS</Text>
            <Text style={styles.pointsHeroValue}>{totalPoints} pts</Text>
            <Text style={styles.pointsSubtext}>+5 points earned per successful delivery</Text>
          </View>
          <View style={styles.trophyBadge}>
            <Ionicons name="trophy" size={26} color={colors.charcoal} />
          </View>
        </View>

        <View style={styles.statsDivider} />

        <View style={styles.statsRow}>
          <View style={styles.statItem}>
            <Text style={styles.statLabel}>COMPLETED DELIVERIES</Text>
            <Text style={styles.statValue}>{totalDeliveries}</Text>
          </View>
          <View style={styles.statVerticalDivider} />
          <View style={styles.statItem}>
            <Text style={styles.statLabel}>RATE PER ORDER</Text>
            <Text style={styles.statValue}>+5 Points</Text>
          </View>
        </View>
      </View>

      <Text style={styles.sectionTitle}>DELIVERY HISTORY</Text>
    </View>
  );

  const renderEmpty = () => {
    if (loading) return null;

    if (errorMessage) {
      return (
        <View style={styles.emptyContainer}>
          <Ionicons name="cloud-offline-outline" size={48} color={colors.primaryRed} />
          <Text style={styles.emptyTitle}>Connection Interrupted</Text>
          <Text style={styles.emptyDesc}>{errorMessage}</Text>
          <Button
            title="Retry"
            onPress={() => loadHistory(1, 'initial')}
            style={styles.retryBtn}
          />
        </View>
      );
    }

    return (
      <View style={styles.emptyContainer}>
        <View style={styles.emptyIconCircle}>
          <Ionicons name="checkmark-done-outline" size={40} color={colors.charcoal} />
        </View>
        <Text style={styles.emptyTitle}>No Completed Deliveries Yet</Text>
        <Text style={styles.emptyDesc}>
          Every order you successfully deliver earns +5 JesFi Points and appears here in your permanent log.
        </Text>
      </View>
    );
  };

  return (
    <View style={styles.container}>
      {loading && orders.length === 0 ? (
        <View style={styles.loaderContainer}>
          <ActivityIndicator size="large" color={colors.primaryYellow} />
          <Text style={styles.loaderText}>Loading delivery history...</Text>
        </View>
      ) : (
        <FlatList
          data={orders}
          keyExtractor={(item) => item.id}
          renderItem={renderOrderItem}
          ListHeaderComponent={renderHeader}
          ListEmptyComponent={renderEmpty}
          ListFooterComponent={
            loadingMore ? (
              <View style={styles.footerLoader}>
                <ActivityIndicator size="small" color={colors.charcoal} />
              </View>
            ) : null
          }
          onEndReached={handleLoadMore}
          onEndReachedThreshold={0.3}
          contentContainerStyle={[
            styles.listContent,
            orders.length === 0 && styles.emptyListContent,
          ]}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => loadHistory(1, 'refresh')}
              colors={[colors.charcoal]}
              tintColor={colors.charcoal}
            />
          }
          showsVerticalScrollIndicator={false}
        />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.lightGrey,
  },
  loaderContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: spacing.md,
  },
  loaderText: {
    fontSize: typography.sizes.sm,
    color: colors.textSecondary,
    fontWeight: typography.weights.medium,
  },
  listContent: {
    padding: spacing.lg,
    paddingBottom: spacing.xxxl,
  },
  emptyListContent: {
    flexGrow: 1,
  },
  summarySection: {
    marginBottom: spacing.md,
  },
  pointsHeroCard: {
    backgroundColor: colors.primaryYellow,
    borderRadius: radii.lg,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: '#E5CF00',
    marginBottom: spacing.lg,
  },
  pointsHeroTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  pointsEyebrow: {
    fontSize: 10,
    fontWeight: typography.weights.bold,
    color: colors.charcoal,
    letterSpacing: 0.7,
    opacity: 0.75,
  },
  pointsHeroValue: {
    fontSize: 28,
    fontWeight: typography.weights.heavy,
    color: colors.charcoal,
    marginTop: 2,
  },
  pointsSubtext: {
    fontSize: typography.sizes.xs,
    color: colors.charcoal,
    fontWeight: typography.weights.medium,
    marginTop: 2,
    opacity: 0.85,
  },
  trophyBadge: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: 'rgba(255,255,255,0.65)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  statsDivider: {
    height: 1,
    backgroundColor: 'rgba(20, 20, 20, 0.12)',
    marginVertical: spacing.md,
  },
  statsRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  statItem: {
    flex: 1,
  },
  statVerticalDivider: {
    width: 1,
    height: 28,
    backgroundColor: 'rgba(20, 20, 20, 0.12)',
    marginHorizontal: spacing.md,
  },
  statLabel: {
    fontSize: 10,
    fontWeight: typography.weights.bold,
    color: colors.charcoal,
    opacity: 0.7,
    letterSpacing: 0.5,
  },
  statValue: {
    fontSize: typography.sizes.md,
    fontWeight: typography.weights.bold,
    color: colors.charcoal,
    marginTop: 2,
  },
  sectionTitle: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.bold,
    color: colors.textSecondary,
    letterSpacing: 0.7,
    marginBottom: spacing.xs,
  },
  cardWrapper: {
    marginBottom: spacing.md,
  },
  orderCard: {
    padding: spacing.lg,
    backgroundColor: colors.white,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  orderIdGroup: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 4,
  },
  orderLabel: {
    fontSize: 10,
    fontWeight: typography.weights.bold,
    color: colors.textSecondary,
    letterSpacing: 0.5,
  },
  orderId: {
    fontSize: typography.sizes.md,
    fontWeight: typography.weights.bold,
    color: colors.charcoal,
  },
  badgeGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  pointsPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#FFF5CC',
    borderWidth: 1,
    borderColor: '#FFE066',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radii.pill,
  },
  pointsPillText: {
    fontSize: 11,
    fontWeight: typography.weights.bold,
    color: '#8A5A00',
  },
  routeContainer: {
    backgroundColor: colors.lightGrey,
    padding: spacing.md,
    borderRadius: radii.md,
    marginBottom: spacing.md,
  },
  routeNode: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  pickupIcon: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: colors.primaryYellow,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  dropIcon: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: colors.successBackground,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  routeConnector: {
    width: 2,
    height: 14,
    backgroundColor: colors.borderGrey,
    marginLeft: 12,
    marginVertical: 2,
  },
  nodeDetails: {
    flex: 1,
  },
  nodeLabel: {
    fontSize: 9,
    fontWeight: typography.weights.bold,
    color: colors.textSecondary,
    letterSpacing: 0.4,
  },
  nodeTitle: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.semibold,
    color: colors.charcoal,
  },
  nodeAddress: {
    fontSize: typography.sizes.xs,
    color: colors.textSecondary,
    marginTop: 1,
  },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: colors.borderGrey,
  },
  metaGroup: {
    flex: 1,
    gap: 2,
  },
  metaText: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.bold,
    color: colors.charcoal,
  },
  dateText: {
    fontSize: typography.sizes.xs,
    color: colors.textSecondary,
  },
  viewChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    backgroundColor: colors.lightGrey,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: radii.sm,
  },
  viewChipText: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.semibold,
    color: colors.charcoal,
  },
  footerLoader: {
    paddingVertical: spacing.lg,
    alignItems: 'center',
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.xxl,
    gap: spacing.sm,
  },
  emptyIconCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: '#FFF5CC',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xs,
  },
  emptyTitle: {
    fontSize: typography.sizes.lg,
    fontWeight: typography.weights.bold,
    color: colors.charcoal,
    textAlign: 'center',
  },
  emptyDesc: {
    fontSize: typography.sizes.sm,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 20,
  },
  retryBtn: {
    marginTop: spacing.md,
    paddingHorizontal: spacing.xl,
  },
});

export default DeliveredHistoryScreen;
