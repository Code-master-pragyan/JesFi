import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  Image,
  Alert,
  Platform,
  StatusBar,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import {
  shoppingSlipService,
  ShoppingSlipData,
  getSlipStatusMeta,
} from '../../services/shoppingSlipService';
import { formatSlipDate } from './components/ShoppingSlipCard';
import { optimizeCloudinaryImageUrl } from '../../utils/mediaUrl';

export interface ShoppingSlipDetailsScreenProps {
  slipId: string;
  userToken: string;
  initialSlipData?: ShoppingSlipData | null;
  onBack: () => void;
  onViewOrder?: (orderId: string) => void;
  onSlipUpdated?: (updatedSlip: ShoppingSlipData) => void;
}

export const ShoppingSlipDetailsScreen: React.FC<ShoppingSlipDetailsScreenProps> = ({
  slipId,
  userToken,
  initialSlipData,
  onBack,
  onViewOrder,
  onSlipUpdated,
}) => {
  const insets = useSafeAreaInsets();
  const topInset = Math.max(
    insets.top,
    Platform.OS === 'android' ? (StatusBar.currentHeight || 28) : 0
  );
  const [slip, setSlip] = useState<ShoppingSlipData | null>(initialSlipData || null);
  const [isLoading, setIsLoading] = useState<boolean>(!initialSlipData);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [isProcessingAction, setIsProcessingAction] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const onSlipUpdatedRef = useRef(onSlipUpdated);
  onSlipUpdatedRef.current = onSlipUpdated;
  const hasSlipRef = useRef<boolean>(Boolean(initialSlipData));
  const isMountedRef = useRef<boolean>(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const loadDetails = useCallback(
    async (isPullToRefresh = false) => {
      if (!userToken || !slipId) {
        setIsLoading(false);
        return;
      }

      if (isPullToRefresh) {
        setIsRefreshing(true);
      } else if (!hasSlipRef.current) {
        setIsLoading(true);
      }
      setErrorMessage(null);

      try {
        const data = await shoppingSlipService.fetchSlipDetails(slipId, userToken);
        if (!isMountedRef.current) return;
        hasSlipRef.current = Boolean(data);
        setSlip(data);
        onSlipUpdatedRef.current?.(data);
      } catch (err: any) {
        if (!isMountedRef.current) return;
        setErrorMessage(err.message || 'Failed to load shopping slip details.');
      } finally {
        if (isMountedRef.current) {
          setIsLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    [slipId, userToken]
  );

  useEffect(() => {
    loadDetails();
  }, [loadDetails]);

  const handleAcceptQuotation = async () => {
    if (!slip || isProcessingAction) return;

    Alert.alert(
      'Accept Quotation',
      `Accept this quotation of ₹${slip.totalQuotedAmount} and place your Cash on Delivery order?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Accept & Order',
          onPress: async () => {
            setIsProcessingAction(true);
            try {
              const res = await shoppingSlipService.acceptQuotation(
                slip._id || slip.id || slipId,
                userToken,
                'Cash on Delivery'
              );
              Alert.alert('Order Placed!', 'Your order has been created successfully from this quotation.');
              loadDetails(true);
              if (res?.order?._id && onViewOrder) {
                onViewOrder(res.order._id);
              }
            } catch (err: any) {
              Alert.alert('Error', err.message || 'Failed to accept quotation.');
            } finally {
              setIsProcessingAction(false);
            }
          },
        },
      ]
    );
  };

  const handleRejectQuotation = async () => {
    if (!slip || isProcessingAction) return;

    Alert.alert(
      'Decline Quotation',
      'Are you sure you want to decline this store quotation?',
      [
        { text: 'Keep Quotation', style: 'cancel' },
        {
          text: 'Decline',
          style: 'destructive',
          onPress: async () => {
            setIsProcessingAction(true);
            try {
              await shoppingSlipService.rejectQuotation(
                slip._id || slip.id || slipId,
                userToken
              );
              Alert.alert('Quotation Declined', 'You have declined this quotation.');
              loadDetails(true);
            } catch (err: any) {
              Alert.alert('Error', err.message || 'Failed to decline quotation.');
            } finally {
              setIsProcessingAction(false);
            }
          },
        },
      ]
    );
  };

  const handleCancelActiveSlip = () => {
    if (!slip || isProcessingAction) return;
    Alert.alert(
      'Cancel Shopping Slip',
      'Are you sure you want to cancel this shopping slip?',
      [
        { text: 'No', style: 'cancel' },
        {
          text: 'Yes, Cancel',
          style: 'destructive',
          onPress: async () => {
            setIsProcessingAction(true);
            try {
              await shoppingSlipService.cancelSlip(
                slip._id || slip.id || slipId,
                'Cancelled by customer',
                userToken
              );
              Alert.alert('Cancelled', 'Your shopping slip has been cancelled.');
              loadDetails(true);
            } catch (err: any) {
              Alert.alert('Error', err.message || 'Failed to cancel shopping slip.');
            } finally {
              setIsProcessingAction(false);
            }
          },
        },
      ]
    );
  };

  const statusMeta = slip ? getSlipStatusMeta(slip.status) : null;
  const shortId = slip ? (slip._id || slip.id || '').slice(-6).toUpperCase() : '';
  const isQuoted = slip?.status === 'quoted';
  const isCancellable = slip?.status === 'submitted' || slip?.status === 'reviewing';
  const isConverted = slip?.status === 'converted' || slip?.status === 'accepted';

  return (
    <SafeAreaView style={styles.safeArea} edges={['bottom']}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />

      {/* Screen Header */}
      <View style={[styles.header, { paddingTop: topInset + 10 }]}>
        <TouchableOpacity
          style={styles.backBtn}
          onPress={onBack}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <Ionicons name="arrow-back" size={24} color="#171717" />
        </TouchableOpacity>

        <View style={styles.headerCenter}>
          <Text style={styles.headerTitle}>Slip Details</Text>
          {!!shortId && <Text style={styles.headerSubtitle}>#{shortId}</Text>}
        </View>

        {statusMeta && (
          <View
            style={[
              styles.statusPill,
              { backgroundColor: statusMeta.bgColor, borderColor: statusMeta.borderColor },
            ]}
          >
            <Text style={[styles.statusPillText, { color: statusMeta.textColor }]}>
              {statusMeta.label}
            </Text>
          </View>
        )}
      </View>

      {/* Body Content */}
      {isLoading ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color="#171717" />
          <Text style={styles.loadingText}>Loading slip details...</Text>
        </View>
      ) : errorMessage && !slip ? (
        <View style={styles.centerContainer}>
          <Ionicons name="alert-circle-outline" size={48} color="#DC2626" />
          <Text style={styles.errorTitle}>Failed to load slip</Text>
          <Text style={styles.errorBody}>{errorMessage}</Text>
          <TouchableOpacity
            style={styles.retryBtn}
            onPress={() => loadDetails(false)}
            activeOpacity={0.8}
          >
            <Text style={styles.retryBtnText}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : slip ? (
        <ScrollView
          style={styles.contentScroll}
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: Math.max(insets.bottom, 24) + (isQuoted ? 100 : 30) },
          ]}
          refreshControl={
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={() => loadDetails(true)}
              tintColor="#171717"
            />
          }
        >
          {/* Status Context Banner */}
          {statusMeta && (
            <View
              style={[
                styles.statusBanner,
                { backgroundColor: statusMeta.bgColor, borderColor: statusMeta.borderColor },
              ]}
            >
              <Ionicons
                name={statusMeta.icon as any}
                size={22}
                color={statusMeta.textColor}
                style={{ marginRight: 10, marginTop: 1 }}
              />
              <View style={{ flex: 1 }}>
                <Text style={[styles.statusBannerTitle, { color: statusMeta.textColor }]}>
                  {statusMeta.label}
                </Text>
                <Text style={[styles.statusBannerDesc, { color: statusMeta.textColor }]}>
                  {statusMeta.description}
                </Text>
              </View>
            </View>
          )}

          {/* Fulfilling Store Card */}
          <View style={styles.sectionCard}>
            <View style={styles.cardHeaderRow}>
              <Ionicons name="storefront" size={18} color="#171717" style={{ marginRight: 6 }} />
              <Text style={styles.cardSectionTitle}>Fulfilling Store</Text>
            </View>
            <Text style={styles.storeName}>{slip.shop?.name || 'Local Store'}</Text>
            {!!slip.shop?.address && (
              <Text style={styles.storeAddress}>{slip.shop.address}</Text>
            )}
            <Text style={styles.dateLabel}>Submitted on: {formatSlipDate(slip.createdAt)}</Text>
          </View>

          {/* Attached Slip Image */}
          <View style={styles.sectionCard}>
            <View style={styles.cardHeaderRow}>
              <Ionicons name="image-outline" size={18} color="#171717" style={{ marginRight: 6 }} />
              <Text style={styles.cardSectionTitle}>Attached Grocery List</Text>
            </View>

            {slip.imageUrl ? (
              <View style={styles.imageViewer}>
                <Image
                  source={{ uri: optimizeCloudinaryImageUrl(slip.imageUrl, 900) }}
                  style={styles.fullImage}
                  resizeMode="contain"
                />
              </View>
            ) : (
              <Text style={styles.noImageText}>No image preview available.</Text>
            )}

            {!!slip.notes && (
              <View style={styles.notesBox}>
                <Text style={styles.notesTitle}>Your Notes:</Text>
                <Text style={styles.notesText}>"{slip.notes}"</Text>
              </View>
            )}
          </View>

          {/* Quoted Items Section (when store sends quotation) */}
          {slip.quotedItems && slip.quotedItems.length > 0 && (
            <View style={styles.sectionCard}>
              <View style={styles.cardHeaderRow}>
                <Ionicons name="receipt" size={18} color="#15803D" style={{ marginRight: 6 }} />
                <Text style={styles.cardSectionTitle}>Store Itemized Quotation</Text>
              </View>

              {slip.quotedItems.map((item, index) => (
                <View key={index} style={styles.quoteItemRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.quoteItemName}>{item.name}</Text>
                    <Text style={styles.quoteItemMeta}>
                      Qty: {item.quantity} {item.unit ? `• ${item.unit}` : ''}
                    </Text>
                  </View>
                  <Text style={styles.quoteItemPrice}>
                    ₹{item.price * (item.quantity || 1)}
                  </Text>
                </View>
              ))}

              <View style={styles.divider} />

              {/* Price Breakdown */}
              <View style={styles.summaryLine}>
                <Text style={styles.summaryLabel}>Subtotal</Text>
                <Text style={styles.summaryValue}>₹{slip.subtotal || 0}</Text>
              </View>

              <View style={styles.summaryLine}>
                <Text style={styles.summaryLabel}>Delivery Fee</Text>
                <Text style={styles.summaryValue}>
                  {slip.deliveryFee === 0 ? 'FREE' : `₹${slip.deliveryFee || 0}`}
                </Text>
              </View>

              <View style={styles.totalLine}>
                <Text style={styles.totalLabel}>Total Quoted Amount</Text>
                <Text style={styles.totalAmount}>₹{slip.totalQuotedAmount || 0}</Text>
              </View>

              {!!slip.operatorNotes && (
                <View style={styles.operatorNotesBox}>
                  <Text style={styles.operatorNotesTitle}>Store Message:</Text>
                  <Text style={styles.operatorNotesBody}>"{slip.operatorNotes}"</Text>
                </View>
              )}
            </View>
          )}

          {/* Converted Order Action */}
          {isConverted && slip.orderId && onViewOrder && (
            <TouchableOpacity
              style={styles.viewOrderCta}
              onPress={() => onViewOrder(slip.orderId?._id || slip.orderId)}
              activeOpacity={0.85}
            >
              <Ionicons name="bag-check" size={20} color="#171717" style={{ marginRight: 8 }} />
              <View style={{ flex: 1 }}>
                <Text style={styles.viewOrderCtaTitle}>Active Order Created</Text>
                <Text style={styles.viewOrderCtaSub}>Tap to track delivery & order details</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color="#171717" />
            </TouchableOpacity>
          )}

          {/* Delivery Destination */}
          <View style={styles.sectionCard}>
            <View style={styles.cardHeaderRow}>
              <Ionicons name="location-outline" size={18} color="#E52222" style={{ marginRight: 6 }} />
              <Text style={styles.cardSectionTitle}>Delivery Destination</Text>
            </View>
            <Text style={styles.destAddress}>
              {slip.deliveryAddress?.address || 'Your saved delivery address'}
            </Text>
          </View>

          {isCancellable && (
            <TouchableOpacity
              onPress={handleCancelActiveSlip}
              disabled={isProcessingAction}
              activeOpacity={0.8}
              style={{
                marginTop: 10,
                paddingVertical: 13,
                borderRadius: 12,
                borderWidth: 1,
                borderColor: '#FECACA',
                backgroundColor: '#FEF2F2',
                alignItems: 'center',
              }}
            >
              <Text style={{ color: '#DC2626', fontSize: 14, fontWeight: '800' }}>
                {isProcessingAction ? 'Cancelling...' : 'Cancel Shopping Slip'}
              </Text>
            </TouchableOpacity>
          )}
        </ScrollView>
      ) : null}

      {/* Quoted Action Buttons (Accept / Decline) */}
      {isQuoted && (
        <View
          style={[
            styles.bottomActionContainer,
            { paddingBottom: Math.max(insets.bottom, 16) },
          ]}
        >
          <TouchableOpacity
            style={styles.acceptBtn}
            onPress={handleAcceptQuotation}
            activeOpacity={0.85}
            disabled={isProcessingAction}
            accessibilityRole="button"
            accessibilityLabel="Accept Quotation"
          >
            {isProcessingAction ? (
              <ActivityIndicator size="small" color="#171717" />
            ) : (
              <>
                <Text style={styles.acceptBtnText}>
                  Accept Quotation • ₹{slip?.totalQuotedAmount}
                </Text>
                <Ionicons name="checkmark-circle" size={18} color="#171717" style={{ marginLeft: 6 }} />
              </>
            )}
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.declineBtn}
            onPress={handleRejectQuotation}
            activeOpacity={0.7}
            disabled={isProcessingAction}
            accessibilityRole="button"
            accessibilityLabel="Decline Quotation"
          >
            <Text style={styles.declineBtnText}>Decline</Text>
          </TouchableOpacity>
        </View>
      )}
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
    backgroundColor: '#FFFFFF',
  },
  backBtn: {
    padding: 6,
    marginRight: 8,
  },
  headerCenter: {
    flex: 1,
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#111827',
  },
  headerSubtitle: {
    fontSize: 12,
    color: '#6B7280',
    fontWeight: '500',
  },
  statusPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    borderWidth: 1,
  },
  statusPillText: {
    fontSize: 11,
    fontWeight: '700',
  },
  contentScroll: {
    flex: 1,
    backgroundColor: '#F9FAFB',
  },
  scrollContent: {
    padding: 16,
  },
  centerContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    backgroundColor: '#FFFFFF',
  },
  loadingText: {
    marginTop: 12,
    fontSize: 14,
    color: '#6B7280',
  },
  errorTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#111827',
    marginTop: 12,
  },
  errorBody: {
    fontSize: 13,
    color: '#6B7280',
    textAlign: 'center',
    marginTop: 6,
    lineHeight: 18,
  },
  retryBtn: {
    backgroundColor: '#FFE500',
    paddingHorizontal: 22,
    paddingVertical: 10,
    borderRadius: 12,
    marginTop: 16,
  },
  retryBtnText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#171717',
  },
  statusBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    marginBottom: 14,
  },
  statusBannerTitle: {
    fontSize: 14,
    fontWeight: '800',
    marginBottom: 2,
  },
  statusBannerDesc: {
    fontSize: 12,
    lineHeight: 16,
    opacity: 0.9,
  },
  sectionCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1.5,
    borderColor: '#E5E7EB',
    marginBottom: 14,
    shadowColor: '#000',
    shadowOpacity: 0.03,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
  },
  cardSectionTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#374151',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  storeName: {
    fontSize: 16,
    fontWeight: '800',
    color: '#111827',
  },
  storeAddress: {
    fontSize: 12,
    color: '#6B7280',
    marginTop: 2,
  },
  dateLabel: {
    fontSize: 11,
    color: '#9CA3AF',
    marginTop: 6,
  },
  imageViewer: {
    width: '100%',
    height: 220,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: '#171717',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fullImage: {
    width: '100%',
    height: '100%',
  },
  noImageText: {
    fontSize: 13,
    color: '#9CA3AF',
    fontStyle: 'italic',
    paddingVertical: 12,
  },
  notesBox: {
    backgroundColor: '#FFFDF0',
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: '#FDE68A',
    marginTop: 10,
  },
  notesTitle: {
    fontSize: 11,
    fontWeight: '700',
    color: '#B45309',
    marginBottom: 2,
  },
  notesText: {
    fontSize: 12,
    fontStyle: 'italic',
    color: '#374151',
  },
  quoteItemRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
  },
  quoteItemName: {
    fontSize: 13,
    fontWeight: '700',
    color: '#111827',
  },
  quoteItemMeta: {
    fontSize: 11,
    color: '#6B7280',
    marginTop: 1,
  },
  quoteItemPrice: {
    fontSize: 14,
    fontWeight: '800',
    color: '#111827',
  },
  divider: {
    height: 1,
    backgroundColor: '#E5E7EB',
    marginVertical: 10,
  },
  summaryLine: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  summaryLabel: {
    fontSize: 13,
    color: '#6B7280',
  },
  summaryValue: {
    fontSize: 13,
    fontWeight: '700',
    color: '#111827',
  },
  totalLine: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 6,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#F3F4F6',
  },
  totalLabel: {
    fontSize: 14,
    fontWeight: '800',
    color: '#111827',
  },
  totalAmount: {
    fontSize: 18,
    fontWeight: '900',
    color: '#15803D',
  },
  operatorNotesBox: {
    backgroundColor: '#EFF6FF',
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: '#BFDBFE',
    marginTop: 12,
  },
  operatorNotesTitle: {
    fontSize: 11,
    fontWeight: '800',
    color: '#1E40AF',
    marginBottom: 2,
  },
  operatorNotesBody: {
    fontSize: 12,
    color: '#1D4ED8',
    fontStyle: 'italic',
  },
  destAddress: {
    fontSize: 13,
    color: '#111827',
    lineHeight: 18,
  },
  viewOrderCta: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFE500',
    borderRadius: 16,
    padding: 14,
    marginBottom: 14,
  },
  viewOrderCtaTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: '#171717',
  },
  viewOrderCtaSub: {
    fontSize: 11,
    color: '#374151',
    marginTop: 1,
  },
  bottomActionContainer: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 16,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#F3F4F6',
    flexDirection: 'row',
    gap: 10,
  },
  acceptBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFE500',
    borderRadius: 14,
    paddingVertical: 13,
  },
  acceptBtnText: {
    fontSize: 14,
    fontWeight: '800',
    color: '#171717',
  },
  declineBtn: {
    paddingHorizontal: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FEF2F2',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#FEE2E2',
  },
  declineBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#DC2626',
  },
});
