import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  Modal,
  Platform,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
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
  const [cancelModalVisible, setCancelModalVisible] = useState<boolean>(false);
  const [cancelBanner, setCancelBanner] = useState<{
    type: 'success' | 'error';
    title: string;
    message: string;
  } | null>(null);
  const [ratingValue, setRatingValue] = useState<number>(initialOrderData?.customerRating || 0);
  const [reviewText, setReviewText] = useState<string>(initialOrderData?.customerReview || '');
  const [isSubmittingReview, setIsSubmittingReview] = useState<boolean>(false);
  const [reviewFeedback, setReviewFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [keyboardHeight, setKeyboardHeight] = useState<number>(0);
  const scrollViewRef = useRef<ScrollView>(null);
  const reviewFocusedRef = useRef<boolean>(false);

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvent, (e) => {
      const h = e?.endCoordinates?.height || 280;
      setKeyboardHeight(h);
      if (reviewFocusedRef.current) {
        setTimeout(() => {
          scrollViewRef.current?.scrollToEnd({ animated: true });
        }, 80);
      }
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      setKeyboardHeight(0);
    });
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const loadDetails = async () => {
    if (!orderId || !userToken) return;
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const data = await orderService.fetchOrderDetails(orderId, userToken);
      setOrder(data);
      setRatingValue(data.customerRating || 0);
      setReviewText(data.customerReview || '');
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
    if (!order || order.status !== 'pending' || isCancelling) return;
    setCancelBanner(null);
    setCancelModalVisible(true);
  };

  const handleSubmitReview = async () => {
    if (!order || order.status !== 'delivered' || isSubmittingReview) return;
    if (ratingValue < 1 || ratingValue > 5) {
      setReviewFeedback({ type: 'error', text: 'Please tap 1 to 5 stars to rate your order.' });
      return;
    }
    setIsSubmittingReview(true);
    setReviewFeedback(null);
    try {
      const res = await orderService.rateDeliveredOrder(
        order.id,
        { rating: ratingValue, comment: reviewText.trim() },
        userToken
      );
      if (res?.order) {
        setOrder(res.order);
      } else {
        setOrder((prev) =>
          prev ? { ...prev, customerRating: ratingValue, customerReview: reviewText.trim() } : prev
        );
      }
      setReviewFeedback({
        type: 'success',
        text: 'Thank you! Your rating and review have been saved.'
      });
    } catch (err: any) {
      setReviewFeedback({
        type: 'error',
        text: err?.message || 'Could not submit your review. Please try again.'
      });
    } finally {
      setIsSubmittingReview(false);
    }
  };

  const confirmCancelOrder = async () => {
    if (!order || order.status !== 'pending' || isCancelling) return;
    setIsCancelling(true);
    try {
      const updated = await orderService.cancelPendingOrder(
        order.id,
        'Cancelled by customer from app',
        userToken
      );
      setOrder(updated);
      setCancelModalVisible(false);
      setCancelBanner({
        type: 'success',
        title: 'Order Cancelled',
        message: 'Your order has been cancelled.'
      });
      if (onOrderCancelled) {
        onOrderCancelled(updated);
      }
    } catch (err: any) {
      setCancelModalVisible(false);
      setCancelBanner({
        type: 'error',
        title: 'Cancellation Error',
        message: err.message || 'Could not cancel order.'
      });
    } finally {
      setIsCancelling(false);
    }
  };

  const shortId = String(order?.id || orderId || '').slice(-6).toUpperCase();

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
          ref={scrollViewRef}
          style={styles.scrollList}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: Math.max(insets.bottom, 24) + 16 + (keyboardHeight > 0 ? keyboardHeight + 24 : 0) }
          ]}
          showsVerticalScrollIndicator={false}
        >
          {/* Custom In-App Cancellation Status Banner */}
          {cancelBanner && (
            <View
              style={[
                styles.statusFeedbackBanner,
                cancelBanner.type === 'success' ? styles.statusFeedbackSuccess : styles.statusFeedbackError
              ]}
            >
              <Icon
                name={cancelBanner.type === 'success' ? 'checkmark-circle' : 'alert-circle'}
                size={20}
                color={cancelBanner.type === 'success' ? '#047857' : '#B91C1C'}
                style={{ marginRight: 10, marginTop: 1 }}
              />
              <View style={{ flex: 1 }}>
                <Text
                  style={[
                    styles.statusFeedbackTitle,
                    { color: cancelBanner.type === 'success' ? '#065F46' : '#991B1B' }
                  ]}
                >
                  {cancelBanner.title}
                </Text>
                <Text
                  style={[
                    styles.statusFeedbackMessage,
                    { color: cancelBanner.type === 'success' ? '#047857' : '#B91C1C' }
                  ]}
                >
                  {cancelBanner.message}
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setCancelBanner(null)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Icon name="close" size={16} color="#6B7280" />
              </TouchableOpacity>
            </View>
          )}

          {/* Top Status & Store Card */}
          <View style={styles.topCard}>
            <View style={styles.topCardHeader}>
              <View style={styles.storeTextGroup}>
                <Text style={styles.storePretext}>Fulfilling Store</Text>
                <Text style={styles.storeName}>
                  {order.shops && order.shops.length > 0
                    ? order.shops.map((s: any) => s.name || s).filter(Boolean).join(', ')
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

              <View style={{ alignItems: 'flex-end', flexShrink: 1 }}>
                <Text style={styles.metaLabel}>Order Number</Text>
                <Text style={styles.metaValue} numberOfLines={1} adjustsFontSizeToFit>
                  #{shortId}
                </Text>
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
            totalBeforeCoins={order.totalBeforeCoins}
            coinDiscount={order.coinDiscount || order.coinsApplied || 0}
            couponCode={(order as any).couponCode || ''}
            couponDiscount={(order as any).couponDiscount || 0}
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

          {/* Post-Delivery Rating & Written Review Card */}
          {order.status === 'delivered' && (
            <View style={styles.reviewCard}>
              <View style={styles.reviewHeaderRow}>
                <Text style={styles.cardTitle}>Rate &amp; Review</Text>
                {ratingValue > 0 && (
                  <Text style={styles.reviewRatingWord}>
                    {({ 1: 'Very Bad', 2: 'Bad', 3: 'Okay', 4: 'Good', 5: 'Very Good' } as Record<number, string>)[ratingValue]}
                  </Text>
                )}
              </View>

              <View style={styles.reviewStarsRow}>
                {[1, 2, 3, 4, 5].map((starNum) => {
                  const selected = starNum <= ratingValue;
                  return (
                    <TouchableOpacity
                      key={starNum}
                      activeOpacity={0.7}
                      onPress={() => {
                        setRatingValue(starNum);
                        setReviewFeedback(null);
                      }}
                      style={styles.reviewStarBtn}
                      accessibilityRole="button"
                      accessibilityLabel={`Select ${starNum} star${starNum > 1 ? 's' : ''}`}
                    >
                      <Icon
                        name={selected ? 'star' : 'star-outline'}
                        size={30}
                        color={selected ? '#15803D' : '#9CA3AF'}
                      />
                    </TouchableOpacity>
                  );
                })}
              </View>

              <TextInput
                value={reviewText}
                onFocus={() => {
                  reviewFocusedRef.current = true;
                  setTimeout(() => {
                    scrollViewRef.current?.scrollToEnd({ animated: true });
                  }, 120);
                }}
                onBlur={() => {
                  reviewFocusedRef.current = false;
                }}
                onChangeText={(txt) => {
                  setReviewText(txt);
                  if (reviewFeedback) setReviewFeedback(null);
                }}
                placeholder="Write a review about product quality and delivery..."
                placeholderTextColor="#9CA3AF"
                multiline
                maxLength={1000}
                textAlignVertical="top"
                style={styles.reviewInput}
              />

              {reviewFeedback && (
                <View
                  style={[
                    styles.reviewFeedbackBanner,
                    reviewFeedback.type === 'success' ? styles.reviewFeedbackSuccess : styles.reviewFeedbackError
                  ]}
                >
                  <Icon
                    name={reviewFeedback.type === 'success' ? 'checkmark-circle' : 'alert-circle'}
                    size={16}
                    color={reviewFeedback.type === 'success' ? '#15803D' : '#DC2626'}
                    style={{ marginRight: 6 }}
                  />
                  <Text
                    style={[
                      styles.reviewFeedbackText,
                      { color: reviewFeedback.type === 'success' ? '#15803D' : '#991B1B' }
                    ]}
                  >
                    {reviewFeedback.text}
                  </Text>
                </View>
              )}

              <TouchableOpacity
                activeOpacity={0.85}
                onPress={handleSubmitReview}
                disabled={isSubmittingReview}
                style={[styles.reviewSubmitBtn, isSubmittingReview && { opacity: 0.7 }]}
                accessibilityRole="button"
                accessibilityLabel="Submit review"
              >
                {isSubmittingReview ? (
                  <ActivityIndicator size="small" color="#171717" />
                ) : (
                  <Text style={styles.reviewSubmitText}>
                    {order.customerRating ? 'Update Review' : 'Submit Review'}
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          )}
        </ScrollView>
      ) : null}

      {/* Custom Cancel Order Confirmation Modal */}
      <Modal
        visible={cancelModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!isCancelling) setCancelModalVisible(false);
        }}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalIconCircle}>
              <Icon name="close-circle-outline" size={28} color="#DC2626" />
            </View>
            <Text style={styles.modalTitle}>Cancel Order?</Text>
            <Text style={styles.modalSubtitle}>
              Since the store has not yet confirmed this order, cancellation is completely free.
            </Text>

            <View style={styles.modalActions}>
              <TouchableOpacity
                activeOpacity={0.85}
                disabled={isCancelling}
                onPress={() => setCancelModalVisible(false)}
                style={styles.modalKeepBtn}
              >
                <Text style={styles.modalKeepBtnText}>Keep Order</Text>
              </TouchableOpacity>

              <TouchableOpacity
                activeOpacity={0.85}
                disabled={isCancelling}
                onPress={confirmCancelOrder}
                style={styles.modalConfirmCancelBtn}
              >
                {isCancelling ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.modalConfirmCancelBtnText}>Yes, Cancel</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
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
    backgroundColor: '#FEF2F2',
    marginTop: 8
  },
  cancelBtnText: {
    fontSize: 14,
    fontWeight: '800',
    color: '#B91C1C'
  },
  statusFeedbackBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    borderRadius: 14,
    padding: 14,
    marginBottom: 14
  },
  statusFeedbackSuccess: {
    backgroundColor: '#ECFDF5'
  },
  statusFeedbackError: {
    backgroundColor: '#FEF2F2'
  },
  statusFeedbackTitle: {
    fontSize: 13.5,
    fontWeight: '800',
    marginBottom: 2
  },
  statusFeedbackMessage: {
    fontSize: 12.5,
    fontWeight: '600',
    lineHeight: 17
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(17, 24, 39, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 24
  },
  modalCard: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 22,
    alignItems: 'center'
  },
  modalIconCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: '#FEF2F2',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '900',
    color: BRAND_COLORS.charcoal,
    marginBottom: 6,
    textAlign: 'center'
  },
  modalSubtitle: {
    fontSize: 13,
    color: '#6B7280',
    textAlign: 'center',
    lineHeight: 19,
    marginBottom: 20
  },
  modalActions: {
    flexDirection: 'row',
    gap: 10,
    width: '100%'
  },
  modalKeepBtn: {
    flex: 1,
    paddingVertical: 13,
    borderRadius: 12,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center'
  },
  modalKeepBtnText: {
    fontSize: 14,
    fontWeight: '800',
    color: BRAND_COLORS.charcoal
  },
  modalConfirmCancelBtn: {
    flex: 1,
    paddingVertical: 13,
    borderRadius: 12,
    backgroundColor: '#DC2626',
    alignItems: 'center',
    justifyContent: 'center'
  },
  modalConfirmCancelBtnText: {
    fontSize: 14,
    fontWeight: '800',
    color: '#FFFFFF'
  },
  reviewCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    marginTop: 8,
    marginBottom: 16
  },
  reviewHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10
  },
  reviewRatingWord: {
    fontSize: 13,
    fontWeight: '800',
    color: '#15803D'
  },
  reviewStarsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 14
  },
  reviewStarBtn: {
    padding: 2
  },
  reviewInput: {
    minHeight: 88,
    backgroundColor: '#F9FAFB',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    color: '#171717',
    marginBottom: 12
  },
  reviewFeedbackBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginBottom: 12
  },
  reviewFeedbackSuccess: {
    backgroundColor: '#ECFDF5'
  },
  reviewFeedbackError: {
    backgroundColor: '#FEF2F2'
  },
  reviewFeedbackText: {
    fontSize: 12,
    fontWeight: '700',
    flex: 1
  },
  reviewSubmitBtn: {
    height: 46,
    borderRadius: 12,
    backgroundColor: BRAND_COLORS.yellow,
    alignItems: 'center',
    justifyContent: 'center'
  },
  reviewSubmitText: {
    fontSize: 14,
    fontWeight: '900',
    color: BRAND_COLORS.charcoal
  }
});

export default OrderDetailsScreen;
