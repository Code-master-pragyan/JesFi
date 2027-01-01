import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radii, spacing, typography } from '../../design-system/tokens';
import {
  RiderNotificationItem,
  riderNotificationService,
} from '../../services/riderNotificationService';

export interface RiderNotificationsScreenProps {
  onSelectOrder: (orderId: string) => void;
  onUnreadCountChange?: (count: number) => void;
}

const PAGE_SIZE = 12;

export const RiderNotificationsScreen: React.FC<RiderNotificationsScreenProps> = ({
  onSelectOrder,
  onUnreadCountChange,
}) => {
  const [items, setItems] = useState<RiderNotificationItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [page, setPage] = useState<number>(1);
  const [hasMore, setHasMore] = useState<boolean>(false);
  const loadingMoreRef = useRef<boolean>(false);

  const loadNotifications = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    try {
      const res = await riderNotificationService.fetchNotifications(1, PAGE_SIZE);
      setItems(res.notifications);
      setPage(1);
      setHasMore(res.pagination.hasMore);
      onUnreadCountChange?.(res.unreadCount);
    } catch (err) {
      console.warn('[RiderNotificationsScreen] Load failed:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [onUnreadCountChange]);

  const loadMoreNotifications = useCallback(async () => {
    if (loading || refreshing || loadingMoreRef.current || !hasMore) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    try {
      const nextPage = page + 1;
      const res = await riderNotificationService.fetchNotifications(nextPage, PAGE_SIZE);
      setItems((prev) => {
        const seen = new Set(prev.map((n) => n._id));
        const incoming = res.notifications.filter((n) => !seen.has(n._id));
        return [...prev, ...incoming];
      });
      setPage(nextPage);
      setHasMore(res.pagination.hasMore);
      onUnreadCountChange?.(res.unreadCount);
    } catch (err) {
      console.warn('[RiderNotificationsScreen] Load more failed:', err);
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  }, [hasMore, loading, onUnreadCountChange, page, refreshing]);

  useEffect(() => {
    loadNotifications();
  }, [loadNotifications]);

  const handlePressItem = async (item: RiderNotificationItem) => {
    if (!item.isRead) {
      setItems((prev) =>
        prev.map((n) => (n._id === item._id ? { ...n, isRead: true } : n))
      );
      const nextUnread = items.filter((n) => !n.isRead && n._id !== item._id).length;
      onUnreadCountChange?.(nextUnread);
      riderNotificationService.markAsRead(item._id).catch(() => {});
    }
    if (item.data?.orderId) {
      onSelectOrder(String(item.data.orderId));
    }
  };

  const handleMarkAllRead = async () => {
    setItems((prev) => prev.map((n) => ({ ...n, isRead: true })));
    onUnreadCountChange?.(0);
    riderNotificationService.markAllAsRead().catch(() => {});
  };

  if (loading) {
    return (
      <View style={styles.centerBox}>
        <ActivityIndicator size="large" color={colors.primaryYellow} />
        <Text style={styles.loadingText}>Loading alerts...</Text>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      {items.some((n) => !n.isRead) && (
        <View style={styles.toolbar}>
          <TouchableOpacity onPress={handleMarkAllRead} style={styles.markAllBtn}>
            <Ionicons name="checkmark-done-outline" size={16} color={colors.charcoal} />
            <Text style={styles.markAllText}>Mark all as read</Text>
          </TouchableOpacity>
        </View>
      )}

      <FlatList
        data={items}
        keyExtractor={(item) => item._id}
        contentContainerStyle={styles.listContent}
        onEndReached={loadMoreNotifications}
        onEndReachedThreshold={0.3}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => loadNotifications(true)} />
        }
        ListFooterComponent={
          loadingMore ? (
            <View style={styles.footerLoader}>
              <ActivityIndicator size="small" color={colors.primaryYellow} />
              <Text style={styles.footerLoaderText}>Loading older notifications...</Text>
            </View>
          ) : !hasMore && items.length > 0 ? (
            <Text style={styles.footerEndText}>No more notifications</Text>
          ) : null
        }
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <Ionicons name="notifications-off-outline" size={44} color={colors.textSecondary} />
            <Text style={styles.emptyTitle}>No Notifications Yet</Text>
            <Text style={styles.emptySub}>
              Assigned deliveries and dispatch alerts will appear here.
            </Text>
          </View>
        }
        renderItem={({ item }) => (
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={() => handlePressItem(item)}
            style={[styles.card, !item.isRead && styles.cardUnread]}
          >
            <View style={styles.iconCircle}>
              <Ionicons
                name={item.data?.orderId ? 'bicycle-outline' : 'notifications-outline'}
                size={20}
                color={colors.charcoal}
              />
            </View>
            <View style={styles.textCol}>
              <View style={styles.titleRow}>
                <Text style={styles.title} numberOfLines={1}>
                  {item.title}
                </Text>
                {!item.isRead && <View style={styles.unreadDot} />}
              </View>
              <Text style={styles.message}>{item.message}</Text>
              <Text style={styles.time}>
                {item.createdAt
                  ? new Date(item.createdAt).toLocaleString('en-IN', {
                      day: 'numeric',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit',
                    })
                  : ''}
              </Text>
            </View>
          </TouchableOpacity>
        )}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.lightGrey,
  },
  centerBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  loadingText: {
    fontSize: typography.sizes.sm,
    color: colors.textSecondary,
    fontWeight: typography.weights.medium,
  },
  toolbar: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xs,
  },
  markAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: radii.md,
    backgroundColor: colors.white,
  },
  markAllText: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.bold,
    color: colors.charcoal,
  },
  listContent: {
    padding: spacing.lg,
    paddingBottom: 32,
  },
  footerLoader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.md,
  },
  footerLoaderText: {
    fontSize: typography.sizes.xs,
    color: colors.textSecondary,
    fontWeight: typography.weights.medium,
  },
  footerEndText: {
    textAlign: 'center',
    fontSize: typography.sizes.xs,
    color: colors.textSecondary,
    paddingVertical: spacing.md,
  },
  card: {
    flexDirection: 'row',
    backgroundColor: colors.white,
    borderRadius: radii.lg,
    padding: spacing.md,
    marginBottom: spacing.sm,
    alignItems: 'flex-start',
  },
  cardUnread: {
    backgroundColor: '#FFFDF0',
  },
  iconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.primaryYellow,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.md,
  },
  textCol: {
    flex: 1,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  title: {
    flex: 1,
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.bold,
    color: colors.charcoal,
  },
  unreadDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#E52222',
  },
  message: {
    fontSize: typography.sizes.xs,
    color: colors.textSecondary,
    marginTop: 3,
    lineHeight: 17,
  },
  time: {
    fontSize: 10,
    color: colors.textSecondary,
    marginTop: 6,
  },
  emptyBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 64,
    paddingHorizontal: spacing.xl,
  },
  emptyTitle: {
    fontSize: typography.sizes.md,
    fontWeight: typography.weights.bold,
    color: colors.charcoal,
    marginTop: spacing.md,
  },
  emptySub: {
    fontSize: typography.sizes.xs,
    color: colors.textSecondary,
    textAlign: 'center',
    marginTop: 4,
  },
});

export default RiderNotificationsScreen;
