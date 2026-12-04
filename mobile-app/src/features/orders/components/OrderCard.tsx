import React from 'react';
import {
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

export interface OrderCardProps {
  order: CustomerOrderData;
  onPress: (order: CustomerOrderData) => void;
  onTrack?: (order: CustomerOrderData) => void;
  style?: ViewStyle;
}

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

/**
 * Stage 3.3.4 — Customer Order Card
 * Displays shop name, order ID, formatted date, items preview, total amount, and status badge.
 */
export const OrderCard: React.FC<OrderCardProps> = ({
  order,
  onPress,
  onTrack,
  style
}) => {
  const shortId = String(order.id || '').slice(-8).toUpperCase();
  const dateStr = formatOrderDateTime(order.createdAt);
  const itemCount = (order.items || []).reduce((sum, x) => sum + (x.quantity || 1), 0);
  const itemsPreview = (order.items || [])
    .map(i => `${i.name}${i.quantity > 1 ? ` (×${i.quantity})` : ''}`)
    .slice(0, 3)
    .join(', ');
  const moreItemsCount = (order.items || []).length > 3 ? (order.items || []).length - 3 : 0;

  return (
    <TouchableOpacity
      activeOpacity={0.78}
      onPress={() => onPress(order)}
      style={[styles.card, style]}
      accessibilityRole="button"
      accessibilityLabel={`Order #${shortId} from ${order.shop?.name || 'Store'}, status: ${order.status}`}
    >
      {/* Top Header: Shop Name & Status Badge */}
      <View style={styles.headerRow}>
        <View style={styles.shopInfo}>
          <Text style={styles.shopName} numberOfLines={1}>
            {order.shops && order.shops.length > 1
              ? `${order.shops.length} Stores (${order.shops.map((s: any) => s.name || s).join(', ')})`
              : (order.shop?.name || 'Local Store')}
          </Text>
          {Boolean(dateStr) && (
            <Text style={styles.dateText}>{dateStr}</Text>
          )}
        </View>

        <OrderStatusBadge status={order.status} size="small" />
      </View>

      {/* Divider */}
      <View style={styles.divider} />

      {/* Middle: Items summary */}
      <View style={styles.bodyContent}>
        <Text style={styles.itemsPreview} numberOfLines={2}>
          {itemsPreview || 'Groceries'}
          {moreItemsCount > 0 ? ` +${moreItemsCount} more` : ''}
        </Text>

        {Boolean(order.address) && (
          <View style={styles.addressRow}>
            <Icon name="location-outline" size={13} color="#6B7280" style={{ marginRight: 4, marginTop: 1 }} />
            <Text style={styles.addressText} numberOfLines={1}>
              {order.address}
            </Text>
          </View>
        )}
      </View>

      {/* Divider */}
      <View style={styles.divider} />

      {/* Bottom Footer: Amount, COD Badge, and View Details Chevron */}
      <View style={styles.footerRow}>
        <View style={styles.amountGroup}>
          <Text style={styles.amountLabel}>
            {itemCount} {itemCount === 1 ? 'item' : 'items'} · <Text style={styles.codLabel}>COD</Text>
          </Text>
          <Text style={styles.totalAmount}>₹{Math.round(order.totalAmount || 0)}</Text>
        </View>

        <View style={styles.actionGroup}>
          {isOrderActive(order.status) && Boolean(onTrack) && (
            <TouchableOpacity
              onPress={(e) => {
                if (e && typeof e.stopPropagation === 'function') {
                  e.stopPropagation();
                }
                onTrack && onTrack(order);
              }}
              style={styles.trackPill}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel="Track live order"
            >
              <Icon name="navigate-circle-outline" size={13} color="#171717" style={{ marginRight: 4 }} />
              <Text style={styles.trackPillText}>Track</Text>
            </TouchableOpacity>
          )}

          <View style={styles.viewDetailsRow}>
            <Text style={styles.viewDetailsText}>View Details</Text>
            <Icon name="chevron-forward" size={16} color={BRAND_COLORS.charcoal} />
          </View>
        </View>
      </View>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    marginBottom: 14,
    borderWidth: 1.5,
    borderColor: '#E5E7EB',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
    elevation: 2
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between'
  },
  shopInfo: {
    flex: 1,
    marginRight: 12
  },
  shopName: {
    fontSize: 16,
    fontWeight: '800',
    color: BRAND_COLORS.charcoal,
    lineHeight: 20
  },
  dateText: {
    fontSize: 12,
    color: '#6B7280',
    marginTop: 2
  },
  divider: {
    height: 1,
    backgroundColor: '#F3F4F6',
    marginVertical: 12
  },
  bodyContent: {
    marginBottom: 2
  },
  itemsPreview: {
    fontSize: 13,
    color: '#374151',
    fontWeight: '500',
    lineHeight: 18,
    marginBottom: 6
  },
  addressRow: {
    flexDirection: 'row',
    alignItems: 'center'
  },
  addressText: {
    fontSize: 12,
    color: '#6B7280',
    flex: 1
  },
  footerRow: {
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
    letterSpacing: 0.4
  },
  codLabel: {
    color: '#059669',
    fontWeight: '800'
  },
  totalAmount: {
    fontSize: 17,
    fontWeight: '900',
    color: BRAND_COLORS.charcoal,
    marginTop: 2
  },
  actionGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  trackPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: BRAND_COLORS.yellow,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 8,
  },
  trackPillText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#171717',
  },
  viewDetailsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFDF0',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#FDE68A'
  },
  viewDetailsText: {
    fontSize: 12,
    fontWeight: '800',
    color: BRAND_COLORS.charcoal,
    marginRight: 2
  }
});

export default OrderCard;
