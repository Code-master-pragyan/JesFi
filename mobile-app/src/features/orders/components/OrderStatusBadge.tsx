import React from 'react';
import {
  StyleSheet,
  Text,
  View,
  ViewStyle
} from 'react-native';
import { Icon, IconName } from '../../../design-system/components/Navigation/Icon';
import { getOrderStatusMeta, OrderStatus } from '../../../services/orderService';

export interface OrderStatusBadgeProps {
  status: OrderStatus;
  size?: 'small' | 'medium';
  showIcon?: boolean;
  style?: ViewStyle;
}

/**
 * Stage 3.3.4 — Order Status Badge
 * Displays canonical JesFi status with customer-friendly labels and distinct colors.
 */
export const OrderStatusBadge: React.FC<OrderStatusBadgeProps> = ({
  status,
  size = 'medium',
  showIcon = true,
  style
}) => {
  const meta = getOrderStatusMeta(status);
  const isSmall = size === 'small';

  return (
    <View
      style={[
        styles.badge,
        {
          backgroundColor: meta.bgColor,
          borderColor: meta.borderColor
        },
        isSmall && styles.badgeSmall,
        style
      ]}
      accessibilityRole="text"
      accessibilityLabel={`Order status: ${meta.label}`}
    >
      {showIcon && (
        <Icon
          name={meta.icon as IconName}
          size={isSmall ? 11 : 13}
          color={meta.textColor}
          style={{ marginRight: 4 }}
        />
      )}
      <Text
        style={[
          styles.text,
          { color: meta.textColor },
          isSmall && styles.textSmall
        ]}
        numberOfLines={1}
      >
        {meta.label}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    alignSelf: 'flex-start'
  },
  badgeSmall: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6
  },
  text: {
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.3
  },
  textSmall: {
    fontSize: 10,
    fontWeight: '700'
  }
});

export default OrderStatusBadge;
