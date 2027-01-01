import React from 'react';
import {
  Image,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ViewStyle
} from 'react-native';
import { BRAND_COLORS } from '../../../design-system/theme/colors';
import { Icon } from '../../../design-system/components/Navigation/Icon';
import { CustomerOrderData, isOrderActive } from '../../../services/orderService';
import { OrderStatusBadge } from './OrderStatusBadge';
import { optimizeCloudinaryImageUrl } from '../../../utils/mediaUrl';

export interface OrderCardProps {
  order: CustomerOrderData;
  onPress: (order: CustomerOrderData) => void;
  onTrack?: (order: CustomerOrderData) => void;
  onRateOrder?: (order: CustomerOrderData, rating: number) => void;
  style?: ViewStyle;
}

const RATING_LABELS: Record<number, string> = {
  1: 'Very Bad',
  2: 'Bad',
  3: 'Okay',
  4: 'Good',
  5: 'Very Good'
};

/**
 * Formats ISO date string to readable Indian date/time.
 */
export function formatOrderDateTime(isoString?: string): string {
  if (!isoString) return '';
  try {
    const d = new Date(isoString);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return isoString;
  }
}

function formatShortOrderDate(isoString?: string): string {
  if (!isoString) return '';
  try {
    const d = new Date(isoString);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleDateString('en-IN', {
      month: 'short',
      day: '2-digit'
    });
  } catch {
    return '';
  }
}

/**
 * Customer Order Card
 * - Active Orders: Clean borderless/subtle card with product thumbnail, status, amount, and Track Live CTA.
 * - Past / Delivered Orders: Flipkart-style layout with product thumbnail, status date, chevron,
 *   and interactive 5-star green rating bar (+ Write review button once rated).
 */
export const OrderCard: React.FC<OrderCardProps> = ({
  order,
  onPress,
  onTrack,
  onRateOrder,
  style
}) => {
  const active = isOrderActive(order.status);
  const shortId = String(order.id || '').slice(-8).toUpperCase();
  const dateStr = formatOrderDateTime(order.createdAt);
  const shortDate = formatShortOrderDate(order.updatedAt || order.createdAt);
  const itemCount = (order.items || []).reduce((sum, x) => sum + (x.quantity || 1), 0);
  const firstItem = (order.items || [])[0];
  const firstImage = firstItem?.image;
  const itemsPreview = (order.items || [])
    .map(i => `${i.name}${i.quantity > 1 ? ` (×${i.quantity})` : ''}`)
    .slice(0, 2)
    .join(', ');
  const moreItemsCount = (order.items || []).length > 2 ? (order.items || []).length - 2 : 0;
  const currentRating = Number(order.customerRating || 0);
  const hasWrittenReview = Boolean(order.customerReview && order.customerReview.trim().length > 0);

  if (active) {
    return (
      <TouchableOpacity
        activeOpacity={0.82}
        onPress={() => onPress(order)}
        style={[styles.activeCard, style]}
        accessibilityRole="button"
        accessibilityLabel={`Active Order #${shortId}, status: ${order.status}`}
      >
        <View style={styles.activeTopRow}>
          <View style={styles.shopInfo}>
            <Text style={styles.shopName} numberOfLines={1}>
              {order.shops && order.shops.length > 1
                ? `${order.shops.length} Stores (${order.shops.map((s: any) => s.name || s).join(', ')})`
                : (order.shop?.name || 'Local Store')}
            </Text>
            {Boolean(dateStr) && <Text style={styles.dateText}>{dateStr}</Text>}
          </View>
          <OrderStatusBadge status={order.status} size="small" />
        </View>

        <View style={styles.activeBodyRow}>
          <View style={styles.activeThumbBox}>
            {firstImage ? (
              <Image source={{ uri: optimizeCloudinaryImageUrl(firstImage, 320) }} style={styles.thumbImage} resizeMode="contain" />
            ) : (
              <Icon name="basket-outline" size={24} color="#9CA3AF" />
            )}
          </View>
          <View style={styles.activeInfoCol}>
            <Text style={styles.itemsPreview} numberOfLines={2}>
              {itemsPreview || 'Groceries'}
              {moreItemsCount > 0 ? ` +${moreItemsCount} more` : ''}
            </Text>
            {Boolean(order.address) && (
              <View style={styles.addressRow}>
                <Icon name="location-outline" size={12} color="#6B7280" style={{ marginRight: 4 }} />
                <Text style={styles.addressText} numberOfLines={1}>
                  {order.address}
                </Text>
              </View>
            )}
          </View>
        </View>

        <View style={styles.activeFooter}>
          <View style={styles.amountGroup}>
            <Text style={styles.amountLabel}>
              {itemCount} {itemCount === 1 ? 'unit' : 'units'} ·{' '}
              <Text style={styles.codLabel}>{order.payment?.method || 'COD'}</Text>
            </Text>
            <Text style={styles.totalAmount}>₹{Math.round(order.totalAmount || 0)}</Text>
          </View>

          <View style={styles.actionGroup}>
            {Boolean(onTrack) && (
              <TouchableOpacity
                onPress={(e) => {
                  e?.stopPropagation?.();
                  onTrack?.(order);
                }}
                style={styles.trackPill}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityLabel="Track live order"
              >
                <Icon name="navigate-circle-outline" size={15} color="#171717" style={{ marginRight: 4 }} />
                <Text style={styles.trackPillText}>Track Live</Text>
              </TouchableOpacity>
            )}
            <Icon name="chevron-forward" size={18} color="#6B7280" />
          </View>
        </View>
      </TouchableOpacity>
    );
  }

  const statusHeadline =
    order.status === 'delivered'
      ? `Delivered${shortDate ? ` on ${shortDate}` : ''}`
      : `Cancelled${shortDate ? ` on ${shortDate}` : ''}`;

  return (
    <View style={[styles.pastCard, style]}>
      <TouchableOpacity
        activeOpacity={0.78}
        onPress={() => onPress(order)}
        style={styles.pastTopRow}
        accessibilityRole="button"
        accessibilityLabel={`${statusHeadline}, ${firstItem?.name || 'Order'}`}
      >
        <View style={styles.pastThumbBox}>
          {firstImage ? (
            <Image source={{ uri: optimizeCloudinaryImageUrl(firstImage, 320) }} style={styles.thumbImage} resizeMode="contain" />
          ) : (
            <Icon name="basket-outline" size={26} color="#9CA3AF" />
          )}
        </View>

        <View style={styles.pastTextCol}>
          <Text style={styles.pastStatusHeading} numberOfLines={1}>
            {statusHeadline}
          </Text>
          <Text style={styles.pastProductName} numberOfLines={1}>
            {itemsPreview || 'JesFi Order'}
            {moreItemsCount > 0 ? ` +${moreItemsCount} more` : ''}
          </Text>
          <Text style={styles.pastMetaLine} numberOfLines={1}>
            {itemCount} {itemCount === 1 ? 'unit' : 'units'} · ₹{Math.round(order.totalAmount || 0)}
          </Text>
        </View>

        <Icon name="chevron-forward" size={18} color="#4B5563" />
      </TouchableOpacity>

      {order.status === 'delivered' && (
        <View style={styles.rateStrip}>
          <Text style={styles.rateLabel} numberOfLines={1}>
            {currentRating > 0 ? (RATING_LABELS[currentRating] || 'Rated') : 'Rate & Review'}
          </Text>

          <View style={styles.starsRow}>
            {[1, 2, 3, 4, 5].map((starNum) => {
              const isSelected = starNum <= currentRating;
              return (
                <TouchableOpacity
                  key={starNum}
                  activeOpacity={0.7}
                  onPress={() => onRateOrder?.(order, starNum)}
                  style={styles.starBtn}
                  hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
                  accessibilityRole="button"
                  accessibilityLabel={`Rate ${starNum} star${starNum > 1 ? 's' : ''}`}
                >
                  <Icon
                    name={isSelected ? 'star' : 'star-outline'}
                    size={22}
                    color={isSelected ? '#15803D' : '#6B7280'}
                  />
                </TouchableOpacity>
              );
            })}
          </View>

          {currentRating > 0 && !hasWrittenReview && (
            <TouchableOpacity
              activeOpacity={0.8}
              onPress={() => onPress(order)}
              style={styles.writeReviewBtn}
              accessibilityRole="button"
              accessibilityLabel="Write review"
            >
              <Icon name="create-outline" size={13} color="#2563EB" style={{ marginRight: 4 }} />
              <Text style={styles.writeReviewText}>Write review</Text>
            </TouchableOpacity>
          )}
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  activeCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#E5E7EB'
  },
  activeTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 10
  },
  shopInfo: {
    flex: 1,
    marginRight: 10
  },
  shopName: {
    fontSize: 15,
    fontWeight: '800',
    color: BRAND_COLORS.charcoal,
    lineHeight: 20
  },
  dateText: {
    fontSize: 11.5,
    color: '#6B7280',
    marginTop: 2
  },
  activeBodyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F9FAFB',
    borderRadius: 12,
    padding: 10,
    marginBottom: 12
  },
  activeThumbBox: {
    width: 52,
    height: 52,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
    overflow: 'hidden'
  },
  activeInfoCol: {
    flex: 1
  },
  itemsPreview: {
    fontSize: 13,
    color: '#1F2937',
    fontWeight: '600',
    lineHeight: 18,
    marginBottom: 3
  },
  addressRow: {
    flexDirection: 'row',
    alignItems: 'center'
  },
  addressText: {
    fontSize: 11.5,
    color: '#6B7280',
    flex: 1
  },
  activeFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between'
  },
  amountGroup: {
    flex: 1
  },
  amountLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: '#6B7280',
    textTransform: 'uppercase',
    letterSpacing: 0.3
  },
  codLabel: {
    color: '#059669',
    fontWeight: '800'
  },
  totalAmount: {
    fontSize: 16.5,
    fontWeight: '900',
    color: BRAND_COLORS.charcoal,
    marginTop: 1
  },
  actionGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8
  },
  trackPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: BRAND_COLORS.yellow,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10
  },
  trackPillText: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#171717'
  },
  pastCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 14,
    marginBottom: 10
  },
  pastTopRow: {
    flexDirection: 'row',
    alignItems: 'center'
  },
  pastThumbBox: {
    width: 64,
    height: 64,
    borderRadius: 10,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
    overflow: 'hidden'
  },
  thumbImage: {
    width: '100%',
    height: '100%'
  },
  pastTextCol: {
    flex: 1,
    marginRight: 8
  },
  pastStatusHeading: {
    fontSize: 14.5,
    fontWeight: '800',
    color: '#171717',
    marginBottom: 3
  },
  pastProductName: {
    fontSize: 13,
    color: '#4B5563',
    fontWeight: '500',
    marginBottom: 2
  },
  pastMetaLine: {
    fontSize: 11.5,
    color: '#6B7280',
    fontWeight: '600'
  },
  rateStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F9FAFB',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    marginTop: 12,
    gap: 8
  },
  rateLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: '#171717',
    flexShrink: 1
  },
  starsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4
  },
  starBtn: {
    paddingHorizontal: 2
  },
  writeReviewBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#2563EB',
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 5,
    backgroundColor: '#FFFFFF'
  },
  writeReviewText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#2563EB'
  }
});

export default OrderCard;
