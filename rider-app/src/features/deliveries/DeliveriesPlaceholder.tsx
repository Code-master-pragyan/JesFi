import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, spacing, typography, radii } from '../../design-system/tokens';
import { Card } from '../../design-system/Card';
import { Badge } from '../../design-system/Badge';

export const DeliveriesPlaceholder: React.FC = () => {
  return (
    <View style={styles.container}>
      <Card variant="outlined" style={styles.card}>
        <View style={styles.iconCircle}>
          <Ionicons name="bicycle-outline" size={32} color={colors.charcoal} />
        </View>

        <Text style={styles.heading}>Assigned Deliveries</Text>
        <Text style={styles.subtext}>
          Delivery task board will connect to GET /api/orders/rider/tasks in Stage 4.3.
        </Text>

        <View style={styles.badgeRow}>
          <Badge label="Ready for Pickup" variant="ready" />
          <Badge label="Out for Delivery" variant="out_for_delivery" />
          <Badge label="Delivered" variant="delivered" />
        </View>
      </Card>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: spacing.lg,
    backgroundColor: colors.white,
    justifyContent: 'center',
  },
  card: {
    alignItems: 'center',
    paddingVertical: spacing.xxl,
    gap: spacing.md,
  },
  iconCircle: {
    width: 64,
    height: 64,
    borderRadius: radii.pill,
    backgroundColor: colors.lightGrey,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heading: {
    fontSize: typography.sizes.xl,
    fontWeight: typography.weights.bold,
    color: colors.charcoal,
  },
  subtext: {
    fontSize: typography.sizes.sm,
    color: colors.textSecondary,
    textAlign: 'center',
    paddingHorizontal: spacing.lg,
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    justifyContent: 'center',
    marginTop: spacing.sm,
  },
});
