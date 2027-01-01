import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  FlatList,
  ActivityIndicator,
  SafeAreaView,
  RefreshControl,
  Platform,
  Alert,
  Modal,
  Switch
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../design-system/theme/ThemeContext';
import {
  notificationService,
  CustomerNotification,
  NotificationResponse,
  NotificationPreferences
} from '../../services/notificationService';

export interface NotificationsScreenProps {
  token?: string | null;
  onBack: () => void;
  onNavigateToOrderDetails?: (orderId: string) => void;
  onNavigateToTracking?: (orderId: string) => void;
  onNavigateToSlipDetails?: (slipId: string) => void;
  onUnreadCountChange?: (count: number) => void;
}

function formatRelativeTime(dateString: string): string {
  try {
    const now = new Date();
    const date = new Date(dateString);
    const diffSeconds = Math.floor((now.getTime() - date.getTime()) / 1000);
    if (diffSeconds < 60) return 'Just now';
    const diffMinutes = Math.floor(diffSeconds / 60);
    if (diffMinutes < 60) return `${diffMinutes}m ago`;
    const diffHours = Math.floor(diffMinutes / 60);
    if (diffHours < 24) return `${diffHours}h ago`;
    const diffDays = Math.floor(diffHours / 24);
    if (diffDays === 1) return 'Yesterday';
    if (diffDays < 7) return `${diffDays}d ago`;
    return date.toLocaleDateString('en-IN', { month: 'short', day: 'numeric' });
  } catch {
    return '';
  }
}

export const NotificationsScreen: React.FC<NotificationsScreenProps> = ({
  token,
  onBack,
  onNavigateToOrderDetails,
  onNavigateToTracking,
  onNavigateToSlipDetails,
  onUnreadCountChange
}) => {
  const { theme, isDark } = useTheme();

  const [notifications, setNotifications] = useState<CustomerNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [page, setPage] = useState<number>(1);
  const [hasMore, setHasMore] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [markingAllRead, setMarkingAllRead] = useState<boolean>(false);
  const [showPreferencesModal, setShowPreferencesModal] = useState<boolean>(false);
  const [preferences, setPreferences] = useState<NotificationPreferences>({
    orderUpdates: true,
    slipUpdates: true,
    deliveryUpdates: true
  });
  const [updatingPrefs, setUpdatingPrefs] = useState<boolean>(false);

  // Load preferences when modal opened
  useEffect(() => {
    if (token && showPreferencesModal) {
      notificationService.fetchPreferences(token).then(setPreferences).catch(() => {});
    }
  }, [token, showPreferencesModal]);

  const handleTogglePreference = async (key: keyof NotificationPreferences, value: boolean) => {
    const updated = { ...preferences, [key]: value };
    setPreferences(updated);
    if (!token) return;
    try {
      setUpdatingPrefs(true);
      await notificationService.updatePreferences(token, { [key]: value });
    } catch {
      Alert.alert('Notice', 'Failed to update preferences. Please try again.');
    } finally {
      setUpdatingPrefs(false);
    }
  };

  const loadNotifications = useCallback(
    async (targetPage: number = 1, isRefresh: boolean = false) => {
      if (!token) {
        setLoading(false);
        setRefreshing(false);
        return;
      }

      try {
        setErrorMessage(null);
        const res: NotificationResponse = await notificationService.fetchNotifications(
          token,
          targetPage,
          20
        );

        if (targetPage === 1) {
          setNotifications(Array.isArray(res.notifications) ? res.notifications : []);
        } else {
          setNotifications(prev => {
            const incoming = Array.isArray(res.notifications) ? res.notifications : [];
            const seen = new Set(prev.map(n => n._id));
            return [...prev, ...incoming.filter(n => n && n._id && !seen.has(n._id))];
          });
        }

        setPage(targetPage);
        setHasMore(res.pagination.hasMore);
        setUnreadCount(res.unreadCount);
        if (onUnreadCountChange) {
          onUnreadCountChange(res.unreadCount);
        }
      } catch (err: any) {
        setErrorMessage(err.message || 'Failed to load notifications.');
      } finally {
        setLoading(false);
        setRefreshing(false);
        setLoadingMore(false);
      }
    },
    [token, onUnreadCountChange]
  );

  useEffect(() => {
    loadNotifications(1);
  }, [loadNotifications]);

  const handleRefresh = () => {
    setRefreshing(true);
    loadNotifications(1, true);
  };

  const handleLoadMore = () => {
    if (!hasMore || loadingMore || loading) return;
    setLoadingMore(true);
    loadNotifications(page + 1);
  };

  const handleMarkAllRead = async () => {
    if (!token || unreadCount === 0 || markingAllRead) return;
    setMarkingAllRead(true);
    try {
      await notificationService.markAllAsRead(token);
      setNotifications(prev => prev.map(n => ({ ...n, isRead: true })));
      setUnreadCount(0);
      if (onUnreadCountChange) onUnreadCountChange(0);
    } catch (err: any) {
      Alert.alert('Notice', 'Could not mark all as read. Please try again.');
    } finally {
      setMarkingAllRead(false);
    }
  };

  const handleItemPress = async (item: CustomerNotification) => {
    if (!item.isRead) {
      // Optimistic update
      setNotifications(prev =>
        prev.map(n => (n._id === item._id ? { ...n, isRead: true } : n))
      );
      const newCount = Math.max(0, unreadCount - 1);
      setUnreadCount(newCount);
      if (onUnreadCountChange) onUnreadCountChange(newCount);

      if (token) {
        notificationService.markAsRead(item._id, token).catch(() => {});
      }
    }

    // Deep-link routing based on event and payload
    if (item.data?.orderId) {
      if (item.type === 'delivery' && onNavigateToTracking) {
        onNavigateToTracking(item.data.orderId);
      } else if (onNavigateToOrderDetails) {
        onNavigateToOrderDetails(item.data.orderId);
      }
    } else if (item.data?.slipId && onNavigateToSlipDetails) {
      onNavigateToSlipDetails(item.data.slipId);
    }
  };

  const handleDeleteItem = async (notificationId: string) => {
    if (!token) return;
    const target = notifications.find(n => n._id === notificationId);
    setNotifications(prev => prev.filter(n => n._id !== notificationId));
    if (target && !target.isRead) {
      const newCount = Math.max(0, unreadCount - 1);
      setUnreadCount(newCount);
      if (onUnreadCountChange) onUnreadCountChange(newCount);
    }
    notificationService.deleteNotification(notificationId, token).catch(() => {});
  };

  const getCategoryTheme = (type: CustomerNotification['type']) => {
    switch (type) {
      case 'order':
        return {
          icon: 'receipt-outline' as const,
          color: '#2563EB',
          bg: '#EFF6FF',
          badgeText: 'Order'
        };
      case 'delivery':
        return {
          icon: 'bicycle-outline' as const,
          color: '#059669',
          bg: '#ECFDF5',
          badgeText: 'Delivery'
        };
      case 'slip':
        return {
          icon: 'document-text-outline' as const,
          color: '#D97706',
          bg: '#FFFBEB',
          badgeText: 'Shopping Slip'
        };
      case 'general':
      default:
        return {
          icon: 'notifications-outline' as const,
          color: '#4B5563',
          bg: '#F3F4F6',
          badgeText: 'Update'
        };
    }
  };

  const renderNotificationItem = ({ item }: { item: CustomerNotification }) => {
    const category = getCategoryTheme(item.type);
    const timeFormatted = formatRelativeTime(item.createdAt);

    return (
      <TouchableOpacity
        activeOpacity={0.7}
        onPress={() => handleItemPress(item)}
        style={[
          styles.itemCard,
          {
            backgroundColor: !item.isRead
              ? isDark
                ? '#1E293B'
                : '#FEFCE8'
              : isDark
              ? theme.colors.surface
              : '#FFFFFF',
            borderColor: !item.isRead
              ? '#FDE047'
              : isDark
              ? theme.colors.border
              : '#E5E7EB'
          }
        ]}
        testID={`notification-item-${item._id}`}
      >
        {/* Unread Accent Indicator */}
        {!item.isRead && <View style={styles.unreadDot} />}

        {/* Left: Category Icon */}
        <View
          style={[
            styles.iconWrapper,
            { backgroundColor: isDark ? '#334155' : category.bg }
          ]}
        >
          <Ionicons name={category.icon} size={22} color={category.color} />
        </View>

        {/* Center: Content */}
        <View style={styles.contentCol}>
          <View style={styles.topRow}>
            <View style={[styles.categoryBadge, { backgroundColor: category.bg }]}>
              <Text style={[styles.categoryBadgeText, { color: category.color }]}>
                {category.badgeText}
              </Text>
            </View>
            <Text style={styles.timeText}>{timeFormatted}</Text>
          </View>

          <Text
            style={[
              styles.itemTitle,
              { color: isDark ? theme.colors.textPrimary : '#171717' },
              !item.isRead && styles.itemTitleUnread
            ]}
            numberOfLines={2}
          >
            {item.title}
          </Text>

          <Text
            style={[
              styles.itemMessage,
              { color: isDark ? theme.colors.textSecondary : '#4B5563' }
            ]}
            numberOfLines={3}
          >
            {item.message}
          </Text>
        </View>

        {/* Right: Delete Action Button */}
        <TouchableOpacity
          style={styles.deleteBtn}
          onPress={() => handleDeleteItem(item._id)}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          accessibilityLabel="Remove notification"
        >
          <Ionicons name="close" size={16} color="#9CA3AF" />
        </TouchableOpacity>
      </TouchableOpacity>
    );
  };

  return (
    <SafeAreaView
      style={[
        styles.safeArea,
        { backgroundColor: isDark ? theme.colors.background : '#F9FAFB' }
      ]}
    >
      {/* Header: Centered title with Back and Mark All Read actions */}
      <View
        style={[
          styles.header,
          {
            backgroundColor: isDark ? theme.colors.surface : '#FFFFFF',
            borderBottomColor: isDark ? theme.colors.border : '#F3F4F6'
          }
        ]}
      >
        <TouchableOpacity
          style={[
            styles.backButton,
            { backgroundColor: isDark ? theme.colors.background : '#F3F4F6' }
          ]}
          onPress={onBack}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel="Go back"
          testID="notification-back-button"
        >
          <Ionicons
            name="chevron-back"
            size={20}
            color={isDark ? theme.colors.textPrimary : '#171717'}
          />
        </TouchableOpacity>

        <View style={styles.titleContainer} pointerEvents="none">
          <View style={styles.titleRow}>
            <Text
              style={[
                styles.titleText,
                { color: isDark ? theme.colors.textPrimary : '#171717' }
              ]}
            >
              Notifications
            </Text>
            {unreadCount > 0 && (
              <View style={styles.unreadHeaderBadge}>
                <Text style={styles.unreadHeaderBadgeText}>{unreadCount}</Text>
              </View>
            )}
          </View>
        </View>

        {/* Right Header Actions */}
        <View style={styles.headerRightActions}>
          {unreadCount > 0 && (
            <TouchableOpacity
              style={styles.markAllBtn}
              onPress={handleMarkAllRead}
              disabled={markingAllRead}
              testID="mark-all-read-btn"
            >
              {markingAllRead ? (
                <ActivityIndicator size="small" color="#171717" />
              ) : (
                <Text style={styles.markAllBtnText}>Read all</Text>
              )}
            </TouchableOpacity>
          )}

          <TouchableOpacity
            style={[
              styles.settingsIconBtn,
              { backgroundColor: isDark ? theme.colors.background : '#F3F4F6' }
            ]}
            onPress={() => setShowPreferencesModal(true)}
            accessibilityRole="button"
            accessibilityLabel="Notification Preferences"
            testID="notification-settings-btn"
          >
            <Ionicons
              name="options-outline"
              size={18}
              color={isDark ? theme.colors.textPrimary : '#171717'}
            />
          </TouchableOpacity>
        </View>
      </View>

      {/* Main Content Area */}
      {loading ? (
        <View style={styles.centerState}>
          <ActivityIndicator size="large" color="#FFE500" />
          <Text style={[styles.stateText, { color: theme.colors.textSecondary }]}>
            Loading your updates...
          </Text>
        </View>
      ) : errorMessage ? (
        <View style={styles.centerState}>
          <Ionicons name="alert-circle-outline" size={48} color="#EF4444" />
          <Text style={styles.errorTitle}>Something went wrong</Text>
          <Text style={styles.errorSubtitle}>{errorMessage}</Text>
          <TouchableOpacity
            style={styles.retryButton}
            onPress={() => loadNotifications(1)}
          >
            <Text style={styles.retryButtonText}>Try Again</Text>
          </TouchableOpacity>
        </View>
      ) : notifications.length === 0 ? (
        /* Empty State */
        <View style={styles.centerState} testID="notifications-empty-state">
          <View style={styles.emptyIconCircle}>
            <Ionicons name="notifications-off-outline" size={44} color="#9CA3AF" />
          </View>
          <Text
            style={[
              styles.emptyTitle,
              { color: isDark ? theme.colors.textPrimary : '#171717' }
            ]}
          >
            You're all caught up!
          </Text>
          <Text style={styles.emptySubtitle}>
            Important updates about your orders and shopping slips will appear here.
          </Text>
        </View>
      ) : (
        /* Populated Notification List */
        <FlatList
          data={notifications}
          keyExtractor={item => item._id}
          renderItem={renderNotificationItem}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={handleRefresh}
              tintColor="#FFE500"
              colors={['#FFE500']}
            />
          }
          onEndReached={handleLoadMore}
          onEndReachedThreshold={0.3}
          ListFooterComponent={
            loadingMore ? (
              <View style={styles.footerLoader}>
                <ActivityIndicator size="small" color="#FFE500" />
              </View>
            ) : null
          }
          testID="notifications-flatlist"
        />
      )}

      {/* Notification Preferences Modal */}
      <Modal
        visible={showPreferencesModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowPreferencesModal(false)}
        testID="preferences-modal"
      >
        <View style={styles.modalOverlay}>
          <View
            style={[
              styles.modalContainer,
              { backgroundColor: isDark ? theme.colors.surface : '#FFFFFF' }
            ]}
          >
            <View style={styles.modalHeader}>
              <Text
                style={[
                  styles.modalTitle,
                  { color: isDark ? theme.colors.textPrimary : '#171717' }
                ]}
              >
                Notification Preferences
              </Text>
              <TouchableOpacity
                onPress={() => setShowPreferencesModal(false)}
                style={styles.modalCloseBtn}
                accessibilityLabel="Close preferences"
              >
                <Ionicons name="close" size={20} color="#6B7280" />
              </TouchableOpacity>
            </View>

            <Text style={styles.modalDescription}>
              Customize which notifications you receive. Preferences are synchronized to your account and enforced server-side.
            </Text>

            <View style={styles.preferenceRow}>
              <View style={styles.preferenceTextCol}>
                <Text
                  style={[
                    styles.preferenceLabel,
                    { color: isDark ? theme.colors.textPrimary : '#171717' }
                  ]}
                >
                  Order Updates
                </Text>
                <Text style={styles.preferenceSubtext}>
                  Status changes for placement, confirmation, packing, and completion.
                </Text>
              </View>
              <Switch
                value={preferences.orderUpdates}
                onValueChange={val => handleTogglePreference('orderUpdates', val)}
                trackColor={{ false: '#D1D5DB', true: '#FFE500' }}
                thumbColor="#FFFFFF"
                disabled={updatingPrefs}
                testID="pref-order-switch"
              />
            </View>

            <View style={styles.preferenceRow}>
              <View style={styles.preferenceTextCol}>
                <Text
                  style={[
                    styles.preferenceLabel,
                    { color: isDark ? theme.colors.textPrimary : '#171717' }
                  ]}
                >
                  Delivery Updates
                </Text>
                <Text style={styles.preferenceSubtext}>
                  Live rider assignment and out-for-delivery dispatches.
                </Text>
              </View>
              <Switch
                value={preferences.deliveryUpdates}
                onValueChange={val => handleTogglePreference('deliveryUpdates', val)}
                trackColor={{ false: '#D1D5DB', true: '#FFE500' }}
                thumbColor="#FFFFFF"
                disabled={updatingPrefs}
                testID="pref-delivery-switch"
              />
            </View>

            <View style={styles.preferenceRow}>
              <View style={styles.preferenceTextCol}>
                <Text
                  style={[
                    styles.preferenceLabel,
                    { color: isDark ? theme.colors.textPrimary : '#171717' }
                  ]}
                >
                  Shopping Slip Updates
                </Text>
                <Text style={styles.preferenceSubtext}>
                  Price quotation alerts and approval confirmations for grocery slips.
                </Text>
              </View>
              <Switch
                value={preferences.slipUpdates}
                onValueChange={val => handleTogglePreference('slipUpdates', val)}
                trackColor={{ false: '#D1D5DB', true: '#FFE500' }}
                thumbColor="#FFFFFF"
                disabled={updatingPrefs}
                testID="pref-slip-switch"
              />
            </View>

            <TouchableOpacity
              style={styles.doneBtn}
              onPress={() => setShowPreferencesModal(false)}
            >
              <Text style={styles.doneBtnText}>Done</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1
  },
  header: {
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    position: 'relative',
    zIndex: 10
  },
  backButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2
  },
  titleContainer: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6
  },
  titleText: {
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: -0.3
  },
  unreadHeaderBadge: {
    backgroundColor: '#FFE500',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 10
  },
  unreadHeaderBadgeText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#171717'
  },
  headerRightActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    zIndex: 2
  },
  settingsIconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center'
  },
  markAllBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 14,
    backgroundColor: '#F3F4F6'
  },
  markAllBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#171717'
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    justifyContent: 'flex-end'
  },
  modalContainer: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 20,
    paddingBottom: Platform.OS === 'ios' ? 36 : 24
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '800'
  },
  modalCloseBtn: {
    padding: 4
  },
  modalDescription: {
    fontSize: 13,
    color: '#6B7280',
    lineHeight: 18,
    marginBottom: 16
  },
  preferenceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6'
  },
  preferenceTextCol: {
    flex: 1,
    paddingRight: 16
  },
  preferenceLabel: {
    fontSize: 14,
    fontWeight: '700',
    marginBottom: 2
  },
  preferenceSubtext: {
    fontSize: 12,
    color: '#6B7280',
    lineHeight: 16
  },
  doneBtn: {
    backgroundColor: '#FFE500',
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 20
  },
  doneBtnText: {
    fontSize: 14,
    fontWeight: '800',
    color: '#171717'
  },
  listContent: {
    padding: 16,
    gap: 12
  },
  itemCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    position: 'relative',
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.05,
        shadowRadius: 2
      },
      android: {
        elevation: 1
      }
    })
  },
  unreadDot: {
    position: 'absolute',
    top: 14,
    right: 14,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#EAB308'
  },
  iconWrapper: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12
  },
  contentCol: {
    flex: 1,
    paddingRight: 16
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4
  },
  categoryBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6
  },
  categoryBadgeText: {
    fontSize: 11,
    fontWeight: '700'
  },
  timeText: {
    fontSize: 11,
    color: '#9CA3AF'
  },
  itemTitle: {
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 2
  },
  itemTitleUnread: {
    fontWeight: '800'
  },
  itemMessage: {
    fontSize: 12,
    lineHeight: 17
  },
  deleteBtn: {
    padding: 4
  },
  centerState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32
  },
  stateText: {
    marginTop: 12,
    fontSize: 14
  },
  emptyIconCircle: {
    width: 88,
    height: 88,
    borderRadius: 44,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: '800',
    marginBottom: 8,
    textAlign: 'center'
  },
  emptySubtitle: {
    fontSize: 13,
    color: '#6B7280',
    textAlign: 'center',
    lineHeight: 19
  },
  errorTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: '#171717',
    marginTop: 12,
    marginBottom: 4
  },
  errorSubtitle: {
    fontSize: 13,
    color: '#6B7280',
    textAlign: 'center',
    marginBottom: 16
  },
  retryButton: {
    backgroundColor: '#FFE500',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 10
  },
  retryButtonText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#171717'
  },
  footerLoader: {
    paddingVertical: 16,
    alignItems: 'center'
  }
});
