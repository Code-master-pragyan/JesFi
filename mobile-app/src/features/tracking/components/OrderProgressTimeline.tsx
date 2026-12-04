import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { OrderStatus } from '../../../services/orderService';

export interface TimelineStep {
  key: OrderStatus;
  title: string;
  description: string;
  iconName: keyof typeof Ionicons.glyphMap;
}

const CANONICAL_STEPS: TimelineStep[] = [
  {
    key: 'pending',
    title: 'Order Placed',
    description: 'Waiting for store to confirm your order',
    iconName: 'receipt-outline',
  },
  {
    key: 'confirmed',
    title: 'Order Confirmed',
    description: 'Store accepted and validated your order',
    iconName: 'checkmark-circle-outline',
  },
  {
    key: 'preparing',
    title: 'Preparing Order',
    description: 'Store is packing your fresh items',
    iconName: 'bag-handle-outline',
  },
  {
    key: 'ready_for_pickup',
    title: 'Ready for Pickup',
    description: 'Items packed and awaiting delivery partner',
    iconName: 'cube-outline',
  },
  {
    key: 'out_for_delivery',
    title: 'Out for Delivery',
    description: 'Rider is on the way to your address',
    iconName: 'bicycle-outline',
  },
  {
    key: 'delivered',
    title: 'Delivered',
    description: 'Order successfully delivered to your hands',
    iconName: 'home-outline',
  },
];

const STAGE_ORDER: Record<string, number> = {
  pending: 0,
  confirmed: 1,
  preparing: 2,
  ready_for_pickup: 3,
  out_for_delivery: 4,
  delivered: 5,
};

interface OrderProgressTimelineProps {
  currentStatus: OrderStatus;
  statusHistory?: { status: string; at: string; actor?: string }[];
  cancellationReason?: string;
}

function formatTimelineDate(dateStr?: string): string {
  if (!dateStr) return '';
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return '';
    const hours = d.getHours();
    const minutes = d.getMinutes().toString().padStart(2, '0');
    const ampm = hours >= 12 ? 'PM' : 'AM';
    const formattedHours = hours % 12 || 12;
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return `${formattedHours}:${minutes} ${ampm}, ${d.getDate()} ${months[d.getMonth()]}`;
  } catch {
    return '';
  }
}

export const OrderProgressTimeline: React.FC<OrderProgressTimelineProps> = ({
  currentStatus,
  statusHistory = [],
  cancellationReason,
}) => {
  const normStatus = String(currentStatus || '').toLowerCase().trim();
  const isCancelled = normStatus === 'cancelled';
  const currentIndex = STAGE_ORDER[normStatus] !== undefined ? STAGE_ORDER[normStatus] : -1;

  // Map history timestamps by status
  const timestampMap: Record<string, string> = {};
  statusHistory.forEach((h) => {
    if (h && h.status) {
      timestampMap[h.status.toLowerCase().trim()] = h.at;
    }
  });

  if (isCancelled) {
    const cancelTime = timestampMap['cancelled'];
    return (
      <View style={styles.container}>
        <Text style={styles.sectionHeader}>Order Status</Text>
        <View style={styles.cancelledBox}>
          <View style={styles.cancelledIconWrap}>
            <Ionicons name="close-circle" size={20} color="#DC2626" />
          </View>
          <View style={styles.cancelledContent}>
            <Text style={styles.cancelledTitle}>Order Cancelled</Text>
            <Text style={styles.cancelledReason}>
              {cancellationReason || 'This order was cancelled.'}
            </Text>
            {!!cancelTime && (
              <Text style={styles.cancelledTime}>{formatTimelineDate(cancelTime)}</Text>
            )}
          </View>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <Text style={styles.sectionHeader}>Delivery Journey</Text>
      <View style={styles.timelineList}>
        {CANONICAL_STEPS.map((step, index) => {
          const isCompleted = currentIndex > index || (currentIndex === index && normStatus === 'delivered');
          const isCurrent = currentIndex === index && normStatus !== 'delivered';
          const isPending = currentIndex < index;
          const isLast = index === CANONICAL_STEPS.length - 1;
          const stepTime = timestampMap[step.key];

          return (
            <View key={step.key} style={styles.stepRow}>
              {/* Left Column: Icon node & connector line */}
              <View style={styles.indicatorCol}>
                <View
                  style={[
                    styles.node,
                    isCompleted && styles.nodeCompleted,
                    isCurrent && styles.nodeCurrent,
                    isPending && styles.nodePending,
                  ]}
                >
                  <Ionicons
                    name={isCompleted ? 'checkmark' : step.iconName}
                    size={isCompleted ? 12 : 12}
                    color={
                      isCompleted
                        ? '#FFFFFF'
                        : isCurrent
                        ? '#171717'
                        : '#9CA3AF'
                    }
                  />
                </View>
                {!isLast && (
                  <View
                    style={[
                      styles.connectorLine,
                      isCompleted && styles.connectorCompleted,
                    ]}
                  />
                )}
              </View>

              {/* Right Column: Step details & timestamp */}
              <View style={[styles.contentCol, !isLast && styles.contentColSpacing]}>
                <View style={styles.titleRow}>
                  <Text
                    style={[
                      styles.stepTitle,
                      isCurrent && styles.stepTitleCurrent,
                      isCompleted && styles.stepTitleCompleted,
                      isPending && styles.stepTitlePending,
                    ]}
                  >
                    {step.title}
                  </Text>
                  {isCurrent && (
                    <View style={styles.currentBadge}>
                      <Text style={styles.currentBadgeText}>In Progress</Text>
                    </View>
                  )}
                </View>

                <Text style={styles.stepDescription}>{step.description}</Text>

                {!!stepTime && (
                  <Text style={styles.stepTimestamp}>{formatTimelineDate(stepTime)}</Text>
                )}
              </View>
            </View>
          );
        })}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    marginBottom: 10,
    width: '100%',
  },
  sectionHeader: {
    fontSize: 13,
    fontWeight: '700',
    color: '#111827',
    marginBottom: 12,
    letterSpacing: 0.1,
  },
  timelineList: {
    paddingLeft: 2,
  },
  stepRow: {
    flexDirection: 'row',
  },
  indicatorCol: {
    alignItems: 'center',
    width: 22,
    marginRight: 10,
  },
  node: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1,
  },
  nodeCompleted: {
    backgroundColor: '#059669',
  },
  nodeCurrent: {
    backgroundColor: '#FFE500',
    borderWidth: 1.5,
    borderColor: '#171717',
  },
  nodePending: {
    backgroundColor: '#F3F4F6',
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  connectorLine: {
    width: 2,
    flex: 1,
    backgroundColor: '#E5E7EB',
    marginVertical: 2,
  },
  connectorCompleted: {
    backgroundColor: '#059669',
  },
  contentCol: {
    flex: 1,
    paddingBottom: 2,
  },
  contentColSpacing: {
    paddingBottom: 14,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 1,
  },
  stepTitle: {
    fontSize: 12,
    fontWeight: '600',
    color: '#374151',
  },
  stepTitleCurrent: {
    color: '#111827',
    fontWeight: '700',
  },
  stepTitleCompleted: {
    color: '#111827',
  },
  stepTitlePending: {
    color: '#9CA3AF',
  },
  currentBadge: {
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  currentBadgeText: {
    fontSize: 9,
    fontWeight: '700',
    color: '#B45309',
  },
  stepDescription: {
    fontSize: 11,
    color: '#6B7280',
    lineHeight: 14,
    marginTop: 1,
  },
  stepTimestamp: {
    fontSize: 10,
    color: '#9CA3AF',
    marginTop: 2,
    fontWeight: '500',
  },
  cancelledBox: {
    flexDirection: 'row',
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FEE2E2',
    borderRadius: 10,
    padding: 12,
    alignItems: 'flex-start',
  },
  cancelledIconWrap: {
    marginRight: 10,
    marginTop: 1,
  },
  cancelledContent: {
    flex: 1,
  },
  cancelledTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#991B1B',
    marginBottom: 2,
  },
  cancelledReason: {
    fontSize: 11,
    color: '#B91C1C',
    lineHeight: 15,
    marginBottom: 4,
  },
  cancelledTime: {
    fontSize: 10,
    color: '#DC2626',
    fontWeight: '500',
  },
});
