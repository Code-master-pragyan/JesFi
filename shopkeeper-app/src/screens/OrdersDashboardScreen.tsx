import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import {
  ShopkeeperOrder,
  ShopkeeperOrdersSummary,
  shopkeeperService,
  ShopkeeperShopInfo,
  ShopkeeperUserInfo
} from '../services/shopkeeperService';
import { shopkeeperSocketService } from '../services/shopkeeperSocketService';
import {
  requestShopkeeperNotificationPermission,
  startOrderSirenLoop,
  stopOrderSirenLoop,
  triggerLocalHeavyOrderBanner
} from '../services/shopkeeperNotificationService';

export interface OrdersDashboardScreenProps {
  token: string;
  user: ShopkeeperUserInfo;
  shop: ShopkeeperShopInfo;
  onOpenProfile: () => void;
  refreshSignal?: number;
}

const STATUS_COLORS: Record<string, { bg: string; text: string; label: string }> = {
  pending: { bg: '#FEF3C7', text: '#92400E', label: 'NEW ORDER' },
  confirmed: { bg: '#DCFCE7', text: '#166534', label: 'Accepted' },
  preparing: { bg: '#DBEAFE', text: '#1E40AF', label: 'Preparing' },
  ready_for_pickup: { bg: '#E0E7FF', text: '#3730A3', label: 'Ready' },
  out_for_delivery: { bg: '#F3E8FF', text: '#6B21A8', label: 'On the Way' },
  delivered: { bg: '#ECFDF5', text: '#047857', label: 'Delivered' },
  cancelled: { bg: '#FEE2E2', text: '#991B1B', label: 'Declined' }
};

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

function getTodayIsoIst(): string {
  const now = new Date();
  const istMs = now.getTime() + 5.5 * 60 * 60 * 1000;
  return new Date(istMs).toISOString().slice(0, 10);
}

function shiftIsoDate(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function formatReadableDate(isoDate: string, todayIso: string): string {
  if (isoDate === todayIso) {
    const [, m, d] = isoDate.split('-').map(Number);
    return `Today, ${d} ${MONTHS[m - 1].slice(0, 3)}`;
  }
  const yesterdayIso = shiftIsoDate(todayIso, -1);
  if (isoDate === yesterdayIso) {
    const [, m, d] = isoDate.split('-').map(Number);
    return `Yesterday, ${d} ${MONTHS[m - 1].slice(0, 3)}`;
  }
  const [y, m, d] = isoDate.split('-').map(Number);
  return `${d} ${MONTHS[m - 1].slice(0, 3)} ${y}`;
}

function formatTime(iso?: string): string {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return '';
  }
}

export const OrdersDashboardScreen: React.FC<OrdersDashboardScreenProps> = ({
  token,
  user,
  shop,
  onOpenProfile,
  refreshSignal = 0
}) => {
  const insets = useSafeAreaInsets();
  const todayIso = useMemo(() => getTodayIsoIst(), []);
  const [selectedDate, setSelectedDate] = useState<string>(() => getTodayIsoIst());
  const [viewMode, setViewMode] = useState<'date' | 'all'>('date');
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [calendarMonth, setCalendarMonth] = useState<{ year: number; month: number }>(() => {
    const [y, m] = getTodayIsoIst().split('-').map(Number);
    return { year: y, month: m - 1 };
  });

  const [orders, setOrders] = useState<ShopkeeperOrder[]>([]);
  const [summary, setSummary] = useState<ShopkeeperOrdersSummary>({
    todayCount: 0,
    todayRevenue: 0,
    selectedCount: 0,
    selectedRevenue: 0,
    pendingCount: 0,
    previousCount: 0
  });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [actionState, setActionState] = useState<{
    orderId: string;
    type: 'accept' | 'decline';
  } | null>(null);
  const [socketConnected, setSocketConnected] = useState(false);
  const [incomingOrderAlert, setIncomingOrderAlert] = useState<ShopkeeperOrder | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [expandedOrderIds, setExpandedOrderIds] = useState<Record<string, boolean>>({});

  const toggleOrderExpand = (orderId: string) => {
    setExpandedOrderIds((prev) => ({ ...prev, [orderId]: !prev[orderId] }));
  };

  const seenPendingIdsRef = useRef<Set<string>>(new Set());
  const initialLoadDoneRef = useRef(false);
  const loadOrdersRef = useRef<(showSpinner?: boolean, isBackgroundPoll?: boolean) => Promise<void>>(
    async () => {}
  );

  useEffect(() => {
    requestShopkeeperNotificationPermission();
    return () => {
      stopOrderSirenLoop();
    };
  }, []);

  const loadOrders = useCallback(
    async (showSpinner = false, isBackgroundPoll = false) => {
      if (showSpinner) setLoading(true);
      try {
        const res = await shopkeeperService.getOrders(
          viewMode === 'all'
            ? { range: 'all', page: 1, limit: 50 }
            : { date: selectedDate, page: 1, limit: 50 },
          token
        );
        setOrders(res.orders);
        setSummary(res.summary);
        // Clear any stale network/timeout error banner as soon as a fetch succeeds
        setFeedback((prev) => (prev?.type === 'error' ? null : prev));

        const pendingOrders = res.orders.filter((o) => o.status === 'pending');
        if (!initialLoadDoneRef.current) {
          pendingOrders.forEach((o) => seenPendingIdsRef.current.add(o.id));
          initialLoadDoneRef.current = true;
          if (pendingOrders.length > 0 && selectedDate === todayIso) {
            setIncomingOrderAlert(pendingOrders[0]);
            startOrderSirenLoop();
          }
        } else {
          const brandNew = pendingOrders.find((o) => !seenPendingIdsRef.current.has(o.id));
          pendingOrders.forEach((o) => seenPendingIdsRef.current.add(o.id));
          if (brandNew) {
            setIncomingOrderAlert(brandNew);
            startOrderSirenLoop();
            const firstItem = brandNew.items?.[0]?.name || 'New customer order';
            triggerLocalHeavyOrderBanner({
              orderId: brandNew.id,
              title: `🔔 New Order ${brandNew.orderNumber} · ₹${Math.round(brandNew.shopSubtotal)}`,
              body: `${firstItem} — Tap Accept or Decline`
            });
          } else if (pendingOrders.length === 0) {
            stopOrderSirenLoop();
            setIncomingOrderAlert(null);
          }
        }
      } catch (err: any) {
        if (!isBackgroundPoll || showSpinner) {
          setFeedback({
            type: 'error',
            text: err?.message || 'Unable to reach server. Please check your connection.'
          });
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [selectedDate, viewMode, token, todayIso]
  );

  useEffect(() => {
    loadOrdersRef.current = loadOrders;
  }, [loadOrders]);

  useEffect(() => {
    loadOrders(true, false);
  }, [loadOrders, refreshSignal]);

  // 12-second silent background polling backup in addition to Socket.IO
  useEffect(() => {
    if (!token) return;
    const interval = setInterval(() => {
      loadOrdersRef.current(false, true);
    }, 12000);
    return () => clearInterval(interval);
  }, [token]);

  // Refresh orders & ensure Socket.IO is connected when returning to foreground
  useEffect(() => {
    if (!token) return;
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        shopkeeperSocketService.connect(token);
        loadOrdersRef.current(false, true);
      }
    });
    return () => sub.remove();
  }, [token]);

  // Connect Socket.IO once per token (never disconnect/reconnect when changing dates)
  useEffect(() => {
    if (!token) return;
    shopkeeperSocketService.connect(token);
    const unsubStatus = shopkeeperSocketService.subscribeStatus(setSocketConnected);

    const handleNewOrder = (payload: any) => {
      const orderId = String(payload?.orderId || '');
      const price = Math.round(Number(payload?.totalAmount || payload?.subtotal || 0));
      const firstItem = payload?.items?.[0]?.name || 'New customer order';
      if (orderId && !seenPendingIdsRef.current.has(orderId)) {
        seenPendingIdsRef.current.add(orderId);
        startOrderSirenLoop();
        triggerLocalHeavyOrderBanner({
          orderId,
          title: `🔔 New Order #${orderId.slice(-6).toUpperCase()} · ₹${price}`,
          body: `${firstItem} — Tap Accept or Decline`
        });
      }
      loadOrdersRef.current(false, true);
    };

    const handleOrderUpdate = () => loadOrdersRef.current(false, true);

    const unsubNew = shopkeeperSocketService.on('shop:new_order', handleNewOrder);
    const unsubCreated = shopkeeperSocketService.on('order:created', handleNewOrder);
    const unsubConfirmed = shopkeeperSocketService.on('order:confirmed', handleOrderUpdate);
    const unsubCancelled = shopkeeperSocketService.on('order:cancelled', handleOrderUpdate);
    const unsubDelivered = shopkeeperSocketService.on('order:delivered', handleOrderUpdate);

    return () => {
      unsubStatus();
      unsubNew();
      unsubCreated();
      unsubConfirmed();
      unsubCancelled();
      unsubDelivered();
    };
  }, [token]);

  const handleAccept = async (orderId: string) => {
    if (actionState) return;
    stopOrderSirenLoop();
    setActionState({ orderId, type: 'accept' });
    setFeedback(null);
    try {
      const updated = await shopkeeperService.acceptOrder(orderId, token);
      setOrders((prev) => prev.map((o) => (o.id === orderId ? updated : o)));
      setIncomingOrderAlert((prev) => (prev?.id === orderId ? null : prev));
      setFeedback({ type: 'success', text: `Order ${updated.orderNumber} accepted!` });
      loadOrders(false, true);
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Could not accept order.' });
    } finally {
      setActionState(null);
    }
  };

  const handleDecline = async (orderId: string) => {
    if (actionState) return;
    stopOrderSirenLoop();
    setActionState({ orderId, type: 'decline' });
    setFeedback(null);
    try {
      const updated = await shopkeeperService.declineOrder(orderId, 'Declined by shopkeeper', token);
      setOrders((prev) => prev.map((o) => (o.id === orderId ? updated : o)));
      setIncomingOrderAlert((prev) => (prev?.id === orderId ? null : prev));
      setFeedback({ type: 'success', text: `Order ${updated.orderNumber} declined.` });
      loadOrders(false, true);
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Could not decline order.' });
    } finally {
      setActionState(null);
    }
  };

  const handleTestBellAndBanner = async () => {
    await triggerLocalHeavyOrderBanner({
      orderId: `test-${Date.now()}`,
      title: '🔔 Test Order #DEMO01 · ₹240',
      body: '2× Fresh Milk — Tap Accept or Decline'
    });
    await startOrderSirenLoop();
    setTimeout(() => {
      stopOrderSirenLoop();
    }, 3000);
  };

  const calendarCells = useMemo(() => {
    const firstDay = new Date(Date.UTC(calendarMonth.year, calendarMonth.month, 1)).getUTCDay();
    const daysInMonth = new Date(Date.UTC(calendarMonth.year, calendarMonth.month + 1, 0)).getUTCDate();
    const cells: Array<{ day: number; iso: string } | null> = [];
    for (let i = 0; i < firstDay; i += 1) cells.push(null);
    for (let d = 1; d <= daysInMonth; d += 1) {
      const mm = String(calendarMonth.month + 1).padStart(2, '0');
      const dd = String(d).padStart(2, '0');
      cells.push({ day: d, iso: `${calendarMonth.year}-${mm}-${dd}` });
    }
    return cells;
  }, [calendarMonth]);

  const shiftCalendarMonth = (delta: number) => {
    setCalendarMonth((prev) => {
      const dt = new Date(Date.UTC(prev.year, prev.month + delta, 1));
      return { year: dt.getUTCFullYear(), month: dt.getUTCMonth() };
    });
  };

  const topPad = Math.max(insets.top, Platform.OS === 'android' ? 12 : 8);
  const grandTotal = summary.selectedRevenue !== undefined ? summary.selectedRevenue : summary.todayRevenue;
  const orderCountForView = summary.selectedCount !== undefined ? summary.selectedCount : orders.length;

  return (
    <View style={styles.root}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFE500" />

      {/* Header */}
      <View style={[styles.header, { paddingTop: topPad + 8 }]}>
        <View style={styles.headerLeft}>
          <Text style={styles.shopTitle} numberOfLines={1}>
            {shop?.name || 'My Shop'}
          </Text>
          <View style={styles.headerSubRow}>
            <View style={[styles.liveDot, { backgroundColor: socketConnected ? '#15803D' : '#D97706' }]} />
            <Text style={styles.shopkeeperSub} numberOfLines={1}>
              {shop?.shopkeeperName || user?.name} · {socketConnected ? 'Live Connected' : 'Connecting...'}
            </Text>
          </View>
        </View>
        <View style={styles.headerRightBtns}>
          <TouchableOpacity
            onPress={onOpenProfile}
            activeOpacity={0.85}
            style={{
              paddingHorizontal: 10,
              paddingVertical: 5,
              borderRadius: 999,
              backgroundColor: shop?.isAcceptingOrders !== false ? '#DCFCE7' : '#FEE2E2',
              borderWidth: 1,
              borderColor: shop?.isAcceptingOrders !== false ? '#86EFAC' : '#FCA5A5',
              flexDirection: 'row',
              alignItems: 'center',
              gap: 5
            }}
          >
            <View
              style={{
                width: 7,
                height: 7,
                borderRadius: 4,
                backgroundColor: shop?.isAcceptingOrders !== false ? '#16A34A' : '#DC2626'
              }}
            />
            <Text
              style={{
                fontSize: 11,
                fontWeight: '900',
                color: shop?.isAcceptingOrders !== false ? '#166534' : '#991B1B'
              }}
            >
              {shop?.isAcceptingOrders !== false ? 'OPEN' : 'CLOSED'}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={onOpenProfile} style={styles.headerIconBtn} activeOpacity={0.85}>
            <Ionicons name="person-circle-outline" size={24} color="#171717" />
          </TouchableOpacity>
        </View>
      </View>

      {/* Calendar Date Bar */}
      <View style={styles.calendarBar}>
        <View style={styles.dateStepperGroup}>
          <TouchableOpacity
            onPress={() => {
              setViewMode('date');
              setSelectedDate((d) => shiftIsoDate(d, -1));
            }}
            style={styles.stepArrowBtn}
          >
            <Ionicons name="chevron-back" size={18} color="#171717" />
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => {
              const [y, m] = selectedDate.split('-').map(Number);
              setCalendarMonth({ year: y, month: m - 1 });
              setCalendarOpen(true);
            }}
            style={[styles.dateSelectorPill, viewMode === 'date' && styles.dateSelectorPillActive]}
          >
            <Ionicons name="calendar-outline" size={15} color="#171717" />
            <Text style={styles.dateSelectorText}>
              {viewMode === 'all' ? 'Pick Date' : formatReadableDate(selectedDate, todayIso)}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            disabled={viewMode === 'date' && selectedDate >= todayIso}
            onPress={() => {
              setViewMode('date');
              setSelectedDate((d) => {
                const next = shiftIsoDate(d, 1);
                return next > todayIso ? todayIso : next;
              });
            }}
            style={[
              styles.stepArrowBtn,
              viewMode === 'date' && selectedDate >= todayIso && { opacity: 0.35 }
            ]}
          >
            <Ionicons name="chevron-forward" size={18} color="#171717" />
          </TouchableOpacity>
        </View>

        <TouchableOpacity
          onPress={() => setViewMode((m) => (m === 'all' ? 'date' : 'all'))}
          style={[styles.allModeBtn, viewMode === 'all' && styles.allModeBtnActive]}
        >
          <Text style={[styles.allModeText, viewMode === 'all' && styles.allModeTextActive]}>
            {viewMode === 'all' ? 'All Orders ✓' : 'All'}
          </Text>
        </TouchableOpacity>
      </View>

      {/* Grand Total + Summary Row */}
      <View style={styles.summaryRow}>
        <View style={[styles.summaryCard, styles.grandTotalCard]}>
          <Text style={styles.grandTotalLabel}>
            {viewMode === 'all' ? 'All-Time Grand Total' : 'Day Grand Total'}
          </Text>
          <Text style={styles.grandTotalValue}>₹{Math.round(grandTotal)}</Text>
        </View>
        <View style={styles.summaryCard}>
          <Text style={styles.summaryLabel}>Orders</Text>
          <Text style={styles.summaryValue}>{orderCountForView}</Text>
        </View>
        <View style={[styles.summaryCard, summary.pendingCount > 0 && styles.summaryCardAlert]}>
          <Text style={styles.summaryLabel}>Pending</Text>
          <Text style={[styles.summaryValue, summary.pendingCount > 0 && { color: '#B45309' }]}>
            {summary.pendingCount}
          </Text>
        </View>
      </View>

      {feedback && (
        <View
          style={[
            styles.feedbackBanner,
            feedback.type === 'success' ? styles.feedbackSuccess : styles.feedbackError
          ]}
        >
          <Text
            style={[
              styles.feedbackText,
              { color: feedback.type === 'success' ? '#166534' : '#991B1B' }
            ]}
          >
            {feedback.text}
          </Text>
          {feedback.type === 'error' && (
            <TouchableOpacity onPress={() => loadOrders(true, false)} style={styles.retryChip}>
              <Text style={styles.retryChipText}>Retry</Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      {/* Orders List */}
      {loading ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color="#171717" />
          <Text style={styles.loadingText}>Loading orders...</Text>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={[
            styles.listContent,
            { paddingBottom: Math.max(insets.bottom, 20) + 20 }
          ]}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                loadOrders(false, false);
              }}
            />
          }
        >
          {orders.length === 0 ? (
            <View style={styles.emptyBox}>
              <Ionicons name="receipt-outline" size={44} color="#9CA3AF" />
              <Text style={styles.emptyTitle}>
                {viewMode === 'all'
                  ? 'No orders found'
                  : `No orders on ${formatReadableDate(selectedDate, todayIso)}`}
              </Text>
              <Text style={styles.emptySub}>
                New orders will ring with a bell and show Accept &amp; Decline buttons.
              </Text>
            </View>
          ) : (
            orders.map((ord) => {
              const badge = STATUS_COLORS[ord.status] || {
                bg: '#F3F4F6',
                text: '#374151',
                label: ord.status
              };
              const safeItems = Array.isArray(ord.items) ? ord.items : [];
              const isPending = ord.status === 'pending';
              const isOrderBusy = actionState?.orderId === ord.id;
              const isAcceptLoading = isOrderBusy && actionState?.type === 'accept';
              const isDeclineLoading = isOrderBusy && actionState?.type === 'decline';
              const itemsSum = safeItems.reduce((s, it) => s + Number(it.lineTotal || 0), 0);

              return (
                <View key={ord.id} style={styles.orderCard}>
                  {/* Top Row: #OrderID + Time on left, Status on right */}
                  <View style={styles.orderTopRow}>
                    <View>
                      <Text style={styles.orderNumber}>{ord.orderNumber}</Text>
                      <Text style={styles.orderTime}>{formatTime(ord.createdAt)}</Text>
                    </View>
                    <View style={[styles.statusBadge, { backgroundColor: badge.bg }]}>
                      <Text style={[styles.statusBadgeText, { color: badge.text }]}>{badge.label}</Text>
                    </View>
                  </View>

                  {/* Customer Row */}
                  <View style={styles.customerRow}>
                    <Ionicons name="person-outline" size={14} color="#4B5563" />
                    <Text style={styles.customerName} numberOfLines={1}>
                      {ord.customerName}
                      {ord.phone ? ` · ${ord.phone}` : ''}
                    </Text>
                  </View>

                  {/* Products Dropdown (Consistent Card Height) */}
                  <View style={styles.itemsBox}>
                    <TouchableOpacity
                      activeOpacity={0.8}
                      onPress={() => toggleOrderExpand(ord.id)}
                      style={styles.itemsDropdownHeader}
                    >
                      <View style={styles.itemsDropdownLeft}>
                        <Ionicons name="cube-outline" size={15} color="#171717" />
                        <Text style={styles.itemsDropdownTitle}>
                          {safeItems.length} {safeItems.length === 1 ? 'Product' : 'Products'} · ₹{Math.round(itemsSum)}
                        </Text>
                      </View>
                      <View style={styles.itemsDropdownRight}>
                        <Text style={styles.itemsDropdownHint}>
                          {expandedOrderIds[ord.id] ? 'Hide' : 'View'}
                        </Text>
                        <Ionicons
                          name={expandedOrderIds[ord.id] ? 'chevron-up' : 'chevron-down'}
                          size={16}
                          color="#4B5563"
                        />
                      </View>
                    </TouchableOpacity>

                    {expandedOrderIds[ord.id] && (
                      <View style={styles.itemsExpandedWrap}>
                        <View style={styles.itemsHeaderRow}>
                          <Text style={styles.itemsHeaderLabel}>Products</Text>
                          <Text style={styles.itemsHeaderLabel}>₹</Text>
                        </View>

                        {safeItems.map((it, idx) => {
                          const unitLabel = it.variantLabel || it.unit;
                          return (
                            <View key={`${ord.id}-item-${idx}`} style={styles.itemLine}>
                              <View style={styles.qtyBadge}>
                                <Text style={styles.qtyText}>{it.quantity}×</Text>
                              </View>
                              <Text style={styles.itemName} numberOfLines={2}>
                                {it.name}
                                {unitLabel && !it.name.includes(`(${unitLabel})`) ? ` (${unitLabel})` : ''}
                              </Text>
                              <Text style={styles.itemPrice}>₹{Math.round(it.lineTotal)}</Text>
                            </View>
                          );
                        })}

                        <View style={styles.itemsTotalDivider} />
                        <View style={styles.itemsTotalRow}>
                          <Text style={styles.itemsTotalLabel}>Total</Text>
                          <Text style={styles.itemsTotalValue}>₹{Math.round(itemsSum)}</Text>
                        </View>
                      </View>
                    )}
                  </View>

                  {/* Bottom Shop Total + Actions */}
                  <View style={styles.orderFooter}>
                    <View>
                      <Text style={styles.footerLabel}>
                        Shop Total ({ord.payment?.method || 'COD'})
                      </Text>
                      <Text style={styles.footerAmount}>₹{Math.round(ord.shopSubtotal)}</Text>
                    </View>

                    {isPending && (
                      <View style={styles.actionRow}>
                        <TouchableOpacity
                          activeOpacity={0.85}
                          disabled={isOrderBusy}
                          onPress={() => handleDecline(ord.id)}
                          style={[styles.declineBtn, isOrderBusy && !isDeclineLoading && { opacity: 0.6 }]}
                        >
                          {isDeclineLoading ? (
                            <ActivityIndicator size="small" color="#FFFFFF" />
                          ) : (
                            <Text style={styles.actionBtnText}>Decline</Text>
                          )}
                        </TouchableOpacity>
                        <TouchableOpacity
                          activeOpacity={0.85}
                          disabled={isOrderBusy}
                          onPress={() => handleAccept(ord.id)}
                          style={[styles.acceptBtn, isOrderBusy && !isAcceptLoading && { opacity: 0.6 }]}
                        >
                          {isAcceptLoading ? (
                            <ActivityIndicator size="small" color="#FFFFFF" />
                          ) : (
                            <Text style={styles.actionBtnText}>Accept</Text>
                          )}
                        </TouchableOpacity>
                      </View>
                    )}
                  </View>
                </View>
              );
            })
          )}
        </ScrollView>
      )}

      {/* Calendar Picker Modal */}
      <Modal
        visible={calendarOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setCalendarOpen(false)}
      >
        <View style={styles.calBackdrop}>
          <View style={styles.calCard}>
            <View style={styles.calHeader}>
              <TouchableOpacity onPress={() => shiftCalendarMonth(-1)} style={styles.calNavBtn}>
                <Ionicons name="chevron-back" size={20} color="#171717" />
              </TouchableOpacity>
              <Text style={styles.calMonthTitle}>
                {MONTHS[calendarMonth.month]} {calendarMonth.year}
              </Text>
              <TouchableOpacity onPress={() => shiftCalendarMonth(1)} style={styles.calNavBtn}>
                <Ionicons name="chevron-forward" size={20} color="#171717" />
              </TouchableOpacity>
            </View>

            <View style={styles.calWeekRow}>
              {WEEKDAYS.map((w) => (
                <Text key={w} style={styles.calWeekText}>{w}</Text>
              ))}
            </View>

            <View style={styles.calGrid}>
              {calendarCells.map((cell, idx) => {
                if (!cell) {
                  return <View key={`empty-${idx}`} style={styles.calDayCell} />;
                }
                const isFuture = cell.iso > todayIso;
                const isSelected = viewMode === 'date' && cell.iso === selectedDate;
                const isToday = cell.iso === todayIso;
                return (
                  <TouchableOpacity
                    key={cell.iso}
                    disabled={isFuture}
                    onPress={() => {
                      setSelectedDate(cell.iso);
                      setViewMode('date');
                      setCalendarOpen(false);
                    }}
                    style={[
                      styles.calDayCell,
                      isToday && !isSelected && styles.calDayToday,
                      isSelected && styles.calDaySelected,
                      isFuture && { opacity: 0.3 }
                    ]}
                  >
                    <Text
                      style={[
                        styles.calDayText,
                        isSelected && styles.calDayTextSelected
                      ]}
                    >
                      {cell.day}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={styles.calFooter}>
              <TouchableOpacity
                onPress={() => {
                  setSelectedDate(todayIso);
                  setViewMode('date');
                  setCalendarOpen(false);
                }}
                style={styles.calTodayBtn}
              >
                <Text style={styles.calTodayBtnText}>Jump to Today</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => setCalendarOpen(false)} style={styles.calCloseBtn}>
                <Text style={styles.calCloseBtnText}>Close</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Incoming Order Alert Banner Modal */}
      <Modal
        visible={Boolean(incomingOrderAlert)}
        transparent
        animationType="slide"
        onRequestClose={() => {
          stopOrderSirenLoop();
          setIncomingOrderAlert(null);
        }}
      >
        <View style={styles.alertBackdrop}>
          <View style={[styles.alertCard, { paddingBottom: Math.max(insets.bottom, 20) }]}>
            <View style={styles.alertHeader}>
              <View style={styles.alertPill}>
                <Text style={styles.alertPillText}>NEW INCOMING ORDER</Text>
              </View>
              <TouchableOpacity
                onPress={() => {
                  stopOrderSirenLoop();
                  setIncomingOrderAlert(null);
                }}
              >
                <Ionicons name="close" size={22} color="#4B5563" />
              </TouchableOpacity>
            </View>

            {incomingOrderAlert && (
              <>
                <Text style={styles.alertTitle}>
                  {incomingOrderAlert.orderNumber} · ₹{Math.round(incomingOrderAlert.shopSubtotal)}
                </Text>
                <Text style={styles.alertSub}>
                  Customer: {incomingOrderAlert.customerName}
                </Text>

                <View style={styles.alertItems}>
                  {(Array.isArray(incomingOrderAlert.items) ? incomingOrderAlert.items : []).map((it, idx) => (
                    <View key={`alert-it-${idx}`} style={styles.itemLine}>
                      <View style={styles.qtyBadge}>
                        <Text style={styles.qtyText}>{it.quantity}×</Text>
                      </View>
                      <Text style={styles.itemName}>{it.name}</Text>
                      <Text style={styles.itemPrice}>₹{Math.round(it.lineTotal)}</Text>
                    </View>
                  ))}
                </View>

                <View style={styles.alertBtnRow}>
                  <TouchableOpacity
                    activeOpacity={0.85}
                    disabled={actionState?.orderId === incomingOrderAlert.id}
                    onPress={() => handleDecline(incomingOrderAlert.id)}
                    style={styles.alertDeclineBtn}
                  >
                    {actionState?.orderId === incomingOrderAlert.id && actionState?.type === 'decline' ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                      <Text style={styles.alertActionText}>Decline</Text>
                    )}
                  </TouchableOpacity>
                  <TouchableOpacity
                    activeOpacity={0.85}
                    disabled={actionState?.orderId === incomingOrderAlert.id}
                    onPress={() => handleAccept(incomingOrderAlert.id)}
                    style={styles.alertAcceptBtn}
                  >
                    {actionState?.orderId === incomingOrderAlert.id && actionState?.type === 'accept' ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                      <Text style={styles.alertActionText}>Accept Order</Text>
                    )}
                  </TouchableOpacity>
                </View>
              </>
            )}
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#F3F4F6' },
  header: {
    backgroundColor: '#FFE500',
    paddingHorizontal: 16,
    paddingBottom: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between'
  },
  headerLeft: { flex: 1, marginRight: 10 },
  shopTitle: { fontSize: 19, fontWeight: '900', color: '#171717' },
  headerSubRow: { flexDirection: 'row', alignItems: 'center', marginTop: 2, gap: 6 },
  liveDot: { width: 8, height: 8, borderRadius: 4 },
  shopkeeperSub: { fontSize: 12, fontWeight: '700', color: '#374151' },
  headerRightBtns: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  headerIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255,255,255,0.8)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  calendarBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingTop: 12,
    gap: 8
  },
  dateStepperGroup: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6
  },
  stepArrowBtn: {
    width: 34,
    height: 36,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center'
  },
  dateSelectorPill: {
    flex: 1,
    height: 36,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 10
  },
  dateSelectorPillActive: {
    borderWidth: 1.5,
    borderColor: '#FFE500'
  },
  dateSelectorText: { fontSize: 13, fontWeight: '800', color: '#171717' },
  allModeBtn: {
    height: 36,
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center'
  },
  allModeBtnActive: { backgroundColor: '#171717' },
  allModeText: { fontSize: 12.5, fontWeight: '800', color: '#374151' },
  allModeTextActive: { color: '#FFE500' },
  summaryRow: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 10
  },
  summaryCard: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 8,
    alignItems: 'center',
    justifyContent: 'center'
  },
  grandTotalCard: {
    flex: 1.45,
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: '#FFE500'
  },
  grandTotalLabel: { fontSize: 10.5, fontWeight: '700', color: '#6B7280' },
  grandTotalValue: { fontSize: 19, fontWeight: '900', color: '#171717', marginTop: 2 },
  summaryCardAlert: { backgroundColor: '#FEF3C7' },
  summaryLabel: { fontSize: 11, fontWeight: '700', color: '#6B7280' },
  summaryValue: { fontSize: 18, fontWeight: '900', color: '#171717', marginTop: 2 },
  feedbackBanner: {
    marginHorizontal: 14,
    marginBottom: 8,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8
  },
  feedbackSuccess: { backgroundColor: '#DCFCE7' },
  feedbackError: { backgroundColor: '#FEE2E2' },
  feedbackText: { flex: 1, fontSize: 12.5, fontWeight: '700' },
  retryChip: {
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6
  },
  retryChipText: { fontSize: 11.5, fontWeight: '800', color: '#991B1B' },
  centerBox: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  loadingText: { marginTop: 8, fontSize: 13, color: '#6B7280', fontWeight: '600' },
  listContent: { paddingHorizontal: 14 },
  emptyBox: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 28,
    alignItems: 'center',
    marginTop: 8
  },
  emptyTitle: { fontSize: 15, fontWeight: '800', color: '#171717', marginTop: 10, textAlign: 'center' },
  emptySub: { fontSize: 12.5, color: '#6B7280', textAlign: 'center', marginTop: 4 },
  orderCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 14,
    marginBottom: 12
  },
  orderTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 6
  },
  orderNumber: { fontSize: 15.5, fontWeight: '900', color: '#171717' },
  orderTime: { fontSize: 11.5, color: '#6B7280', marginTop: 1 },
  statusBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
  statusBadgeText: { fontSize: 11, fontWeight: '800' },
  customerRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 10 },
  customerName: { flex: 1, fontSize: 12.5, fontWeight: '700', color: '#374151' },
  itemsBox: {
    backgroundColor: '#F9FAFB',
    borderRadius: 12,
    padding: 10,
    marginBottom: 12
  },
  itemsDropdownHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between'
  },
  itemsDropdownLeft: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  itemsDropdownTitle: { fontSize: 13, fontWeight: '800', color: '#171717' },
  itemsDropdownRight: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  itemsDropdownHint: { fontSize: 11.5, fontWeight: '700', color: '#4B5563' },
  itemsExpandedWrap: {
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#E5E7EB',
    gap: 6
  },
  itemsHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingBottom: 4,
    borderBottomWidth: 1,
    borderBottomColor: '#E5E7EB'
  },
  itemsHeaderLabel: { fontSize: 11, fontWeight: '800', color: '#6B7280', textTransform: 'uppercase' },
  itemLine: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  qtyBadge: {
    backgroundColor: '#FFE500',
    borderRadius: 5,
    paddingHorizontal: 6,
    paddingVertical: 2
  },
  qtyText: { fontSize: 11.5, fontWeight: '900', color: '#171717' },
  itemName: { flex: 1, fontSize: 13, fontWeight: '600', color: '#171717' },
  itemPrice: { fontSize: 13, fontWeight: '800', color: '#171717' },
  itemsTotalDivider: { height: 1, backgroundColor: '#E5E7EB', marginTop: 2 },
  itemsTotalRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  itemsTotalLabel: { fontSize: 12.5, fontWeight: '800', color: '#374151' },
  itemsTotalValue: { fontSize: 13.5, fontWeight: '900', color: '#171717' },
  orderFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 4,
    borderTopWidth: 1,
    borderTopColor: '#F3F4F6'
  },
  footerLabel: { fontSize: 11.5, fontWeight: '700', color: '#6B7280' },
  footerAmount: { fontSize: 18, fontWeight: '900', color: '#171717', marginTop: 1 },
  actionRow: { flexDirection: 'row', gap: 8 },
  declineBtn: {
    backgroundColor: '#DC2626',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 10,
    minWidth: 84,
    alignItems: 'center',
    justifyContent: 'center'
  },
  acceptBtn: {
    backgroundColor: '#15803D',
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 10,
    minWidth: 88,
    alignItems: 'center',
    justifyContent: 'center'
  },
  actionBtnText: { fontSize: 13, fontWeight: '900', color: '#FFFFFF' },
  calBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 20
  },
  calCard: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 16
  },
  calHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12
  },
  calNavBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center'
  },
  calMonthTitle: { fontSize: 15.5, fontWeight: '900', color: '#171717' },
  calWeekRow: { flexDirection: 'row', marginBottom: 6 },
  calWeekText: {
    flex: 1,
    textAlign: 'center',
    fontSize: 11,
    fontWeight: '700',
    color: '#6B7280'
  },
  calGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  calDayCell: {
    width: '14.2857%',
    aspectRatio: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10
  },
  calDayToday: {
    borderWidth: 1.5,
    borderColor: '#171717'
  },
  calDaySelected: {
    backgroundColor: '#FFE500'
  },
  calDayText: { fontSize: 13.5, fontWeight: '700', color: '#171717' },
  calDayTextSelected: { fontWeight: '900', color: '#171717' },
  calFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 12,
    gap: 10
  },
  calTodayBtn: {
    flex: 1,
    backgroundColor: '#FFE500',
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: 'center'
  },
  calTodayBtnText: { fontSize: 13, fontWeight: '800', color: '#171717' },
  calCloseBtn: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: '#F3F4F6',
    alignItems: 'center'
  },
  calCloseBtnText: { fontSize: 13, fontWeight: '700', color: '#374151' },
  alertBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'flex-end'
  },
  alertCard: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    padding: 18
  },
  alertHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10
  },
  alertPill: {
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6
  },
  alertPillText: { fontSize: 11, fontWeight: '900', color: '#92400E' },
  alertTitle: { fontSize: 20, fontWeight: '900', color: '#171717' },
  alertSub: { fontSize: 13, fontWeight: '600', color: '#4B5563', marginTop: 2, marginBottom: 12 },
  alertItems: {
    backgroundColor: '#F9FAFB',
    borderRadius: 12,
    padding: 12,
    gap: 8,
    marginBottom: 16
  },
  alertBtnRow: { flexDirection: 'row', gap: 10 },
  alertDeclineBtn: {
    flex: 1,
    height: 48,
    borderRadius: 12,
    backgroundColor: '#DC2626',
    alignItems: 'center',
    justifyContent: 'center'
  },
  alertAcceptBtn: {
    flex: 1.4,
    height: 48,
    borderRadius: 12,
    backgroundColor: '#15803D',
    alignItems: 'center',
    justifyContent: 'center'
  },
  alertActionText: { fontSize: 15, fontWeight: '900', color: '#FFFFFF' }
});
