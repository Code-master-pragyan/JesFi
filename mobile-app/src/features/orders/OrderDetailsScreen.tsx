import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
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
import { CustomerOrderData, orderService } from '../../services/orderService';
import { OrderStatusBadge } from './components/OrderStatusBadge';
import { OrderItemsList } from './components/OrderItemsList';
import { OrderPriceSummary } from './components/OrderPriceSummary';
import { formatOrderDateTime } from './components/OrderCard';

export interface OrderDetailsScreenProps {
  orderId: string;
  userToken: string;
  initialOrderData?: CustomerOrderData | null;
  onBack: () => void;
  onOrderCancelled?: (updatedOrder: CustomerOrderData) => void;
  onTrackOrder?: (orderId: string) => void;
  style?: ViewStyle;
}

/**
 * Stage 3.3.4 — Customer Order Details Screen
 * Displays full historical snapshot: store info, canonical status, product lines,
 * delivery details, assigned rider (if present), and COD bill breakdown.
 */
export const OrderDetailsScreen: React.FC<OrderDetailsScreenProps> = ({
  orderId,
  userToken,
  initialOrderData,
  onBack,
  onOrderCancelled,
  onTrackOrder,
  style
}) => {
  const insets = useSafeAreaInsets();
  const [order, setOrder] = useState<CustomerOrderData | null>(initialOrderData || null);
  const [isLoading, setIsLoading] = useState<boolean>(!initialOrderData);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isCancelling, setIsCancelling] = useState<boolean>(false);

  const loadDetails = async () => {
    if (!orderId || !userToken) return;
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const data = await orderService.fetchOrderDetails(orderId, userToken);
      setOrder(data);
    } catch (err: any) {
      setErrorMessage(err.message || 'Could not load order details.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (!initialOrderData) {
      loadDetails();
    }
  }, [orderId, userToken]);

  const handleCancelOrder = () => {
    if (!order || order.status !== 'pending') return;

    Alert.alert(
      'Cancel Order',
      'Are you sure you want to cancel this order? Since the store has not yet confirmed it, cancellation is free.',
      [
        { text: 'Keep Order', style: 'cancel' },
        {
          text: 'Cancel Order',
          style: 'destructive',
          onPress: async () => {
            setIsCancelling(true);
            try {
              const updated = await orderService.cancelPendingOrder(
                order.id,
                'Cancelled by customer from app',
                userToken
              );
              setOrder(updated);
              Alert.alert('Order Cancelled', 'Your order has been cancelled.');
              if (onOrderCancelled) {
                onOrderCancelled(updated);
              }
            } catch (err: any) {
              Alert.alert('Cancellation Error', err.message || 'Could not cancel order.');
            } finally {
              setIsCancelling(false);
            }
          }
        }
      ]
    );
  };

  const shortId = String(order?.id || orderId || '').slice(-8).toUpperCase();

  return (
    <SafeAreaView style={[styles.root, style]}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />

      {/* Screen Header */}
      <View style={[styles.navHeader, { paddingTop: Platform.OS === 'android' ? Math.max(insets.top, 8) : 4 }]}>
        <TouchableOpacity
          onPress={onBack}
          style={styles.backBtn}
          accessibilityRole="button"
          accessibilityLabel="Back to orders"
        >
          <Icon name="arrow-back" size={20} color={BRAND_COLORS.charcoal} />
        </TouchableOpacity>

        <View style={styles.headerTitleGroup}>
          <Text style={styles.headerTitle}>Order Details</Text>
          <Text style={styles.headerSubtitle}>#{shortId}</Text>
        </View>

        <View style={styles.headerRightPlaceholder} />
      </View>

      {/* Loading State */}
      {isLoading ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color={BRAND_COLORS.charcoal} />
          <Text style={styles.loadingText}>Loading order details...</Text>
        </View>
      ) : errorMessage ? (
        <View style={styles.centerContainer}>
          <Icon name="alert-circle-outline" size={42} color={BRAND_COLORS.red} style={{ marginBottom: 12 }} />
          <Text style={styles.errorTitle}>Failed to load order</Text>
          <Text style={styles.errorMessage}>{errorMessage}</Text>
          <TouchableOpacity onPress={loadDetails} style={styles.retryBtn}>
            <Text style={styles.retryText}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : order ? (
        <ScrollView
          style={styles.scrollList}
          contentContainerStyle={[styles.scrollContent, { paddingBottom: Math.max(insets.bottom, 24) + 16 }]}
          showsVerticalScrollIndicator={false}
        >
          {/* Top Status & Store Card */}
          <View style={styles.topCard}>
            <View style={styles.topCardHeader}>
              <View style={styles.storeTextGroup}>
                <Text style={styles.storePretext}>
                  {order.shops && order.shops.length > 1
                    ? `${order.shops.length} Fulfilling Stores (Same Town)`
                    : 'Fulfilling Store'}
                </Text>
                <Text style={styles.storeName}>
                  {order.shops && order.shops.length > 1
                    ? order.shops.map((s: any) => s.name || s).join(', ')
                    : (order.shop?.name || 'Local Store')}
                </Text>
                {Boolean(order.shop?.address) && (!order.shops || order.shops.length <= 1) && (
                  <Text style={styles.storeAddress}>{order.shop.address}</Text>
                )}
              </View>

              <OrderStatusBadge status={order.status} size="medium" />
            </View>

            <View style={styles.divider} />

            <View style={styles.metaRow}>
              <View>
                <Text style={styles.metaLabel}>Order Placed</Text>
                <Text style={styles.metaValue}>{formatOrderDateTime(order.createdAt)}</Text>
              </View>

              <View style={{ alignItems: 'flex-end' }}>
                <Text style={styles.metaLabel}>Order Number</Text>
                <Text style={styles.metaValue}>#{order.id}</Text>
              </View>
            </View>

            {Boolean(order.cancellationReason) && (
              <View style={styles.cancellationBanner}>
                <Icon name="information-circle-outline" size={14} color="#991B1B" style={{ marginRight: 6, marginTop: 1 }} />
                <Text style={styles.cancellationText}>
                  Reason: {order.cancellationReason}
                </Text>
              </View>
            )}
          </View>

          {/* Live Order Tracking CTA */}
          {Boolean(onTrackOrder) && (
            <TouchableOpacity
              style={styles.trackOrderBtn}
              activeOpacity={0.85}
              onPress={() => onTrackOrder && onTrackOrder(order.id)}
              accessibilityRole="button"
              accessibilityLabel="Track Live Order"
            >
              <View style={styles.trackOrderContent}>
                <View style={styles.trackIconWrap}>
                  <Icon name="navigate-circle-outline" size={24} color={BRAND_COLORS.charcoal} />
                </View>
                <View style={styles.trackTextWrap}>
                  <Text style={styles.trackOrderTitle}>Track Live Order</Text>
                  <Text style={styles.trackOrderSubtitle}>
                    {order.status === 'out_for_delivery'
                      ? 'Rider is on the way • Live GPS updates'
                      : 'Follow live progress & delivery journey'}
                  </Text>
                </View>
              </View>
              <Icon name="arrow-forward" size={18} color={BRAND_COLORS.charcoal} />
            </TouchableOpacity>
          )}

          {/* Delivery Destination Card */}
          <View style={styles.deliveryCard}>
            <View style={styles.cardHeader}>
              <Icon name="location-outline" size={17} color={BRAND_COLORS.charcoal} style={{ marginRight: 6 }} />
              <Text style={styles.cardTitle}>Delivery Destination</Text>
            </View>

            <Text style={styles.destinationAddress}>{order.address}</Text>

            <View style={styles.contactDetailsRow}>
              <Text style={styles.contactText}>
                Recipient: <Text style={styles.contactBold}>{order.customerName}</Text>
              </Text>
              {Boolean(order.phone) && (
                <Text style={styles.contactText}> · Phone: <Text style={styles.contactBold}>{order.phone}</Text></Text>
              )}
            </View>

            {/* Assigned Rider Info (ONLY rendered if provided by backend) */}
            {Boolean(order.rider?.name) && (
              <View style={styles.riderBox}>
                <Icon name="bicycle-outline" size={18} color="#059669" style={{ marginRight: 8 }} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.riderLabel}>Assigned Delivery Partner</Text>
                  <Text style={styles.riderName}>{order.rider?.name}</Text>
                  {Boolean(order.rider?.phone) && (
                    <Text style={styles.riderPhone}>{order.rider?.phone}</Text>
                  )}
                </View>
              </View>
            )}
          </View>

          {/* Ordered Products List (Historical Snapshots) */}
          <OrderItemsList items={order.items || []} />

          {/* Bill & Payment Details */}
          <OrderPriceSummary
            subtotal={order.subtotal}
            deliveryFee={order.deliveryFee}
            totalAmount={order.totalAmount}
            paymentMethod={order.payment?.method || 'COD'}
            paymentStatus={order.payment?.status || 'pending'}
          />

          {/* Customer Cancel Order Action (Only for pending status) */}
          {order.status === 'pending' && (
            <TouchableOpacity
              activeOpacity={0.8}
              onPress={handleCancelOrder}
              disabled={isCancelling}
              style={styles.cancelBtn}
            >
              {isCancelling ? (
                <ActivityIndicator size="small" color="#B91C1C" />
              ) : (
                <Text style={styles.cancelBtnText}>Cancel This Order</Text>
              )}
            </TouchableOpacity>
          )}
        </ScrollView>
      ) : null}
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#F9FAFB'
  },
  navHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 16,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
    zIndex: 10
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center'
  },
  headerTitleGroup: {
    alignItems: 'center'
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '900',
    color: BRAND_COLORS.charcoal
  },
  headerSubtitle: {
    fontSize: 11,
    color: '#6B7280',
    fontWeight: '600',
    marginTop: 1
  },
  headerRightPlaceholder: {
    width: 36
  },
  scrollList: {
    flex: 1
  },
  scrollContent: {
    padding: 16
  },
  centerContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24
  },
  loadingText: {
    marginTop: 12,
    fontSize: 14,
    color: '#6B7280',
    fontWeight: '500'
  },
  errorTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: BRAND_COLORS.charcoal,
    marginBottom: 6
  },
  errorMessage: {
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
  retryText: {
    fontSize: 13,
    fontWeight: '800',
    color: BRAND_COLORS.charcoal
  },
  topCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1.5,
    borderColor: '#E5E7EB',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 2,
    elevation: 1,
    marginBottom: 16
  },
  topCardHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between'
  },
  storeTextGroup: {
    flex: 1,
    marginRight: 10
  },
  storePretext: {
    fontSize: 10,
    fontWeight: '700',
    color: '#6B7280',
    textTransform: 'uppercase',
    letterSpacing: 0.5
  },
  storeName: {
    fontSize: 16,
    fontWeight: '800',
    color: BRAND_COLORS.charcoal,
    marginTop: 2
  },
  storeAddress: {
    fontSize: 11,
    color: '#6B7280',
    marginTop: 2
  },
  divider: {
    height: 1,
    backgroundColor: '#F3F4F6',
    marginVertical: 12
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between'
  },
  metaLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: '#9CA3AF'
  },
  metaValue: {
    fontSize: 12,
    fontWeight: '700',
    color: BRAND_COLORS.charcoal,
    marginTop: 2
  },
  cancellationBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: '#FEE2E2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 8,
    padding: 8,
    marginTop: 10
  },
  cancellationText: {
    fontSize: 11,
    color: '#991B1B',
    lineHeight: 15,
    flex: 1
  },
  trackOrderBtn: {
    backgroundColor: BRAND_COLORS.yellow,
    borderRadius: 16,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 4,
    elevation: 2,
  },
  trackOrderContent: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  trackIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  trackTextWrap: {
    flex: 1,
  },
  trackOrderTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: BRAND_COLORS.charcoal,
  },
  trackOrderSubtitle: {
    fontSize: 12,
    color: '#374151',
    marginTop: 1,
  },
  deliveryCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1.5,
    borderColor: '#E5E7EB',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 2,
    elevation: 1,
    marginBottom: 16
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: BRAND_COLORS.charcoal
  },
  destinationAddress: {
    fontSize: 13,
    color: '#374151',
    lineHeight: 18,
    marginBottom: 8
  },
  contactDetailsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap'
  },
  contactText: {
    fontSize: 12,
    color: '#6B7280'
  },
  contactBold: {
    fontWeight: '700',
    color: BRAND_COLORS.charcoal
  },
  riderBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    borderRadius: 10,
    padding: 10,
    marginTop: 12
  },
  riderLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: '#065F46',
    textTransform: 'uppercase',
    letterSpacing: 0.4
  },
  riderName: {
    fontSize: 13,
    fontWeight: '800',
    color: '#047857',
    marginTop: 1
  },
  riderPhone: {
    fontSize: 11,
    color: '#065F46',
    marginTop: 1
  },
  cancelBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: '#FCA5A5',
    backgroundColor: '#FEF2F2',
    marginTop: 8
  },
  cancelBtnText: {
    fontSize: 14,
    fontWeight: '800',
    color: '#B91C1C'
  }
});

export default OrderDetailsScreen;
