import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, spacing, typography, radii } from '../../design-system/tokens';
import { Card } from '../../design-system/Card';

export const ProfilePlaceholder: React.FC = () => {
  return (
    <View style={styles.container}>
      <Card variant="outlined" style={styles.card}>
        <View style={styles.avatar}>
          <Ionicons name="person" size={32} color={colors.charcoal} />
        </View>

        <Text style={styles.heading}>Delivery Partner Profile</Text>
        <Text style={styles.subtext}>
          Station town, vehicle classification, and shift performance metrics will activate in Stage 4.3.
        </Text>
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
  avatar: {
    width: 64,
    height: 64,
    borderRadius: radii.pill,
    backgroundColor: colors.primaryYellow,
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
});
