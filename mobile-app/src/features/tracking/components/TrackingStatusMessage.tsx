import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { OrderStatus } from '../../../services/orderService';

interface TrackingStatusMessageProps {
  status: OrderStatus;
  estimatedDeliveryMinutes?: number | null;
  estimatedDeliveryAt?: string | null;
}

export const TrackingStatusMessage: React.FC<TrackingStatusMessageProps> = ({
  status,
  estimatedDeliveryMinutes,
  estimatedDeliveryAt,
}) => {
  const norm = String(status || '').toLowerCase().trim();

  const getStatusContent = () => {
    switch (norm) {
      case 'pending':
        return {
          headline: 'Order Placed',
          subtext: 'We have notified the store. You will receive a confirmation shortly.',
          icon: 'time-outline' as const,
          bgColor: '#F8FAFC',
          textColor: '#1E293B',
          iconColor: '#F59E0B',
          borderColor: '#E2E8F0',
        };
      case 'confirmed':
        return {
          headline: 'Order Confirmed',
          subtext: 'The store has accepted your order and is getting items ready.',
          icon: 'checkmark-circle-outline' as const,
          bgColor: '#F0FDF4',
          textColor: '#065F46',
          iconColor: '#059669',
          borderColor: '#DCFCE7',
        };
      case 'preparing':
        return {
          headline: 'Store is Preparing Items',
          subtext: 'Your fresh products are being hand-picked and safely packed.',
          icon: 'bag-handle-outline' as const,
          bgColor: '#FEFCE8',
          textColor: '#854D0E',
          iconColor: '#D97706',
          borderColor: '#FEF08A',
        };
      case 'ready_for_pickup':
        return {
          headline: 'Ready for Pickup',
          subtext: 'Packaging complete! Waiting for your JesFi rider to collect.',
          icon: 'cube-outline' as const,
          bgColor: '#F5F3FF',
          textColor: '#4C1D95',
          iconColor: '#7C3AED',
          borderColor: '#DDD6FE',
        };
      case 'out_for_delivery':
        return {
          headline: 'Out for Delivery',
          subtext: 'Your delivery partner is en route to your delivery address.',
          icon: 'bicycle-outline' as const,
          bgColor: '#FFF7ED',
          textColor: '#9A3412',
          iconColor: '#EA580C',
          borderColor: '#FED7AA',
        };
      case 'delivered':
        return {
          headline: 'Order Delivered!',
          subtext: 'Enjoy your items. Thank you for choosing JesFi delivery.',
          icon: 'checkmark-done-circle-outline' as const,
          bgColor: '#F0FDF4',
          textColor: '#166534',
          iconColor: '#16A34A',
          borderColor: '#BBF7D0',
        };
      case 'cancelled':
        return {
          headline: 'Order Cancelled',
          subtext: 'This order has been cancelled.',
          icon: 'close-circle-outline' as const,
          bgColor: '#FEF2F2',
          textColor: '#991B1B',
          iconColor: '#DC2626',
          borderColor: '#FECACA',
        };
      default:
        return {
          headline: 'Order Update',
          subtext: 'Your order status is being updated live.',
          icon: 'information-circle-outline' as const,
          bgColor: '#F9FAFB',
          textColor: '#374151',
          iconColor: '#6B7280',
          borderColor: '#E5E7EB',
        };
    }
  };

  const content = getStatusContent();

  // Format ETA if present
  let etaText = '';
  if (norm !== 'delivered' && norm !== 'cancelled') {
    if (estimatedDeliveryMinutes) {
      etaText = `Estimated delivery: ~${estimatedDeliveryMinutes} mins`;
    } else if (estimatedDeliveryAt) {
      try {
        const d = new Date(estimatedDeliveryAt);
        if (!isNaN(d.getTime())) {
          etaText = `Arriving by ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
        }
      } catch {
        // Ignore parsing error
      }
    }
  }

  return (
    <View style={[styles.container, { backgroundColor: content.bgColor, borderColor: content.borderColor }]}>
      <View style={styles.iconCol}>
        <Ionicons name={content.icon} size={16} color={content.iconColor} />
      </View>
      <View style={styles.textCol}>
        <Text style={[styles.headline, { color: content.textColor }]}>
          {content.headline}
        </Text>
        <Text style={[styles.subtext, { color: content.textColor }]}>
          {content.subtext}
        </Text>
        {!!etaText && (
          <View style={styles.etaBadge}>
            <Ionicons name="time" size={11} color="#171717" style={{ marginRight: 4 }} />
            <Text style={styles.etaBadgeText}>{etaText}</Text>
          </View>
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    borderRadius: 12,
    padding: 12,
    marginBottom: 10,
    borderWidth: 1,
    alignItems: 'flex-start',
    width: '100%',
  },
  iconCol: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  textCol: {
    flex: 1,
  },
  headline: {
    fontSize: 13,
    fontWeight: '700',
    marginBottom: 2,
    letterSpacing: 0.1,
  },
  subtext: {
    fontSize: 11,
    lineHeight: 15,
    opacity: 0.9,
  },
  etaBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFE500',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    alignSelf: 'flex-start',
    marginTop: 6,
  },
  etaBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#171717',
  },
});
