import React from 'react';
import { View, Text, StyleSheet, ScrollView, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, spacing, typography, radii } from '../../design-system/tokens';
import { Button } from '../../design-system/Button';
import { Card } from '../../design-system/Card';
import { Badge } from '../../design-system/Badge';
import { config } from '../../config/env';

export interface RiderHomePlaceholderProps {
  onExploreDeliveries?: () => void;
  onViewProfile?: () => void;
}

export const RiderHomePlaceholder: React.FC<RiderHomePlaceholderProps> = ({
  onExploreDeliveries,
  onViewProfile,
}) => {
  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      {/* 1. Header Banner */}
      <View style={styles.header}>
        <View style={styles.brandingRow}>
          <View style={styles.logoBadge}>
            <Ionicons name="bicycle" size={24} color={colors.charcoal} />
          </View>
          <View>
            <Text style={styles.title}>{config.appName}</Text>
            <Text style={styles.subtitle}>Delivery Partner Mobile Suite</Text>
          </View>
        </View>

        <Badge label="Stage 4.2 Foundation Active" variant="ready" />
      </View>

      {/* 2. System Status Card */}
      <Card variant="outlined" style={styles.card}>
        <Text style={styles.sectionHeading}>ENVIRONMENT CONFIGURATION</Text>

        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>Application Bundle:</Text>
          <Text style={styles.infoValue}>{config.bundleId}</Text>
        </View>

        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>Application Version:</Text>
          <Text style={styles.infoValue}>{config.appVersion}</Text>
        </View>

        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>Backend API Target:</Text>
          <Text style={styles.infoValue} numberOfLines={1}>
            {config.apiBaseUrl}
          </Text>
        </View>

        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>Socket.IO Gateway:</Text>
          <Text style={styles.infoValue} numberOfLines={1}>
            {config.socketUrl}
          </Text>
        </View>

        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>Host Platform:</Text>
          <Text style={styles.infoValue}>{Platform.OS.toUpperCase()}</Text>
        </View>
      </Card>

      {/* 3. Operational Roadmap & Design Primitives Showcase */}
      <Card variant="subtle" style={styles.card}>
        <Text style={styles.sectionHeading}>STAGE 4 MILESTONE ARCHITECTURE</Text>

        <View style={styles.roadmapItem}>
          <Ionicons name="checkmark-circle" size={18} color={colors.statusDelivered} />
          <Text style={styles.roadmapText}>Stage 4.1: Backend Readiness Audit (Complete)</Text>
        </View>

        <View style={styles.roadmapItem}>
          <Ionicons name="radio-button-on" size={18} color={colors.charcoal} />
          <Text style={[styles.roadmapText, { fontWeight: '700' }]}>
            Stage 4.2: Standalone Rider App Foundation (Current)
          </Text>
        </View>

        <View style={styles.roadmapItem}>
          <Ionicons name="ellipse-outline" size={18} color={colors.textMuted} />
          <Text style={styles.roadmapTextMuted}>
            Stage 4.3: Rider Auth & Task Board Navigation (Upcoming)
          </Text>
        </View>

        <View style={styles.roadmapItem}>
          <Ionicons name="ellipse-outline" size={18} color={colors.textMuted} />
          <Text style={styles.roadmapTextMuted}>
            Stage 4.4: Active Delivery & COD Collection (Upcoming)
          </Text>
        </View>

        <View style={styles.roadmapItem}>
          <Ionicons name="ellipse-outline" size={18} color={colors.textMuted} />
          <Text style={styles.roadmapTextMuted}>
            Stage 4.5: Live GPS Streaming & Turn-by-Turn Map (Upcoming)
          </Text>
        </View>
      </Card>

      {/* 4. Action Buttons Preview */}
      <View style={styles.actionGroup}>
        {onExploreDeliveries ? (
          <Button
            title="View Deliveries Tab"
            onPress={onExploreDeliveries}
            variant="primary"
            icon={<Ionicons name="list" size={18} color={colors.charcoal} />}
          />
        ) : null}

        {onViewProfile ? (
          <Button
            title="View Rider Profile"
            onPress={onViewProfile}
            variant="secondary"
            icon={<Ionicons name="person-outline" size={18} color={colors.charcoal} />}
          />
        ) : null}
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.white,
  },
  content: {
    padding: spacing.lg,
    paddingBottom: 40,
    gap: spacing.lg,
  },
  header: {
    paddingTop: spacing.md,
    gap: spacing.md,
  },
  brandingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  logoBadge: {
    width: 48,
    height: 48,
    borderRadius: radii.md,
    backgroundColor: colors.primaryYellow,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: typography.sizes.xxl,
    fontWeight: typography.weights.heavy,
    color: colors.charcoal,
    letterSpacing: -0.5,
  },
  subtitle: {
    fontSize: typography.sizes.sm,
    color: colors.textSecondary,
    fontWeight: typography.weights.medium,
  },
  card: {
    gap: spacing.sm,
  },
  sectionHeading: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.bold,
    color: colors.textSecondary,
    letterSpacing: 0.8,
    marginBottom: spacing.xs,
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: spacing.xs,
    borderBottomWidth: 1,
    borderBottomColor: colors.lightGrey,
  },
  infoLabel: {
    fontSize: typography.sizes.sm,
    color: colors.textSecondary,
    fontWeight: typography.weights.medium,
  },
  infoValue: {
    fontSize: typography.sizes.sm,
    color: colors.charcoal,
    fontWeight: typography.weights.semibold,
    maxWidth: '55%',
    textAlign: 'right',
  },
  roadmapItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: 3,
  },
  roadmapText: {
    fontSize: typography.sizes.sm,
    color: colors.charcoal,
  },
  roadmapTextMuted: {
    fontSize: typography.sizes.sm,
    color: colors.textMuted,
  },
  actionGroup: {
    gap: spacing.md,
    marginTop: spacing.sm,
  },
});
