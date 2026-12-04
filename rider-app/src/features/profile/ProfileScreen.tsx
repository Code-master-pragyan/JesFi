import React, { useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Alert, Modal } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, spacing, typography, radii } from '../../design-system/tokens';
import { Card } from '../../design-system/Card';
import { Badge } from '../../design-system/Badge';
import { Button } from '../../design-system/Button';
import { useAuth } from '../../context/AuthContext';

export const ProfileScreen: React.FC = () => {
  const { user, logout } = useAuth();
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  const townName =
    user?.town && typeof user.town === 'object'
      ? user.town.name
      : typeof user?.town === 'string'
      ? user.town
      : 'Designated Town';

  const handleConfirmLogout = async () => {
    try {
      setIsLoggingOut(true);
      await logout();
    } catch (err) {
      console.error('[ProfileScreen] Logout failed:', err);
    } finally {
      setIsLoggingOut(false);
      setShowLogoutConfirm(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.container} showsVerticalScrollIndicator={false}>
      {/* 1. Account Identity Card */}
      <Card variant="outlined" style={styles.identityCard}>
        <View style={styles.avatar}>
          <Ionicons name="person" size={36} color={colors.charcoal} />
        </View>

        <View style={styles.identityTextGroup}>
          <Text style={styles.riderName}>{user?.name || 'JesFi Delivery Partner'}</Text>
          <Text style={styles.riderEmail}>{user?.email || 'rider@jesfi.local'}</Text>
          <View style={styles.badgeRow}>
            <Badge label="Delivery Partner" variant="ready" />
            <Badge label={user?.isActive ? 'Active' : 'Inactive'} variant={user?.isActive ? 'delivered' : 'cancelled'} />
          </View>
        </View>
      </Card>

      {/* 2. Station Details Card */}
      <Card variant="outlined" style={styles.detailsCard}>
        <Text style={styles.sectionHeader}>STATION & FLEET ASSIGNMENT</Text>

        <View style={styles.infoRow}>
          <View style={styles.iconBox}>
            <Ionicons name="business-outline" size={18} color={colors.charcoal} />
          </View>
          <View style={styles.infoCol}>
            <Text style={styles.infoLabel}>Station Town</Text>
            <Text style={styles.infoValue}>{townName}</Text>
          </View>
        </View>

        <View style={styles.infoRow}>
          <View style={styles.iconBox}>
            <Ionicons name="call-outline" size={18} color={colors.charcoal} />
          </View>
          <View style={styles.infoCol}>
            <Text style={styles.infoLabel}>Contact Number</Text>
            <Text style={styles.infoValue}>{user?.phone || 'Not recorded'}</Text>
          </View>
        </View>

        <View style={styles.infoRow}>
          <View style={styles.iconBox}>
            <Ionicons name="shield-checkmark-outline" size={18} color={colors.charcoal} />
          </View>
          <View style={styles.infoCol}>
            <Text style={styles.infoLabel}>Authorization Role</Text>
            <Text style={styles.infoValue}>Authorized Delivery Partner (rider)</Text>
          </View>
        </View>
      </Card>

      {/* 3. Operational Governance Note */}
      <View style={styles.governanceNotice}>
        <Ionicons name="information-circle-outline" size={16} color={colors.textSecondary} />
        <Text style={styles.governanceText}>
          Delivery partner station assignment, vehicle records, and shift schedules are managed centrally by JesFi Super Admin.
        </Text>
      </View>

      {/* 4. Logout Action Button */}
      <Button
        title="Log Out of Rider App"
        onPress={() => setShowLogoutConfirm(true)}
        variant="destructive"
        icon={<Ionicons name="log-out-outline" size={18} color={colors.white} />}
        style={styles.logoutButton}
      />

      {/* Logout Confirmation Modal */}
      <Modal
        visible={showLogoutConfirm}
        transparent
        animationType="fade"
        onRequestClose={() => setShowLogoutConfirm(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Ionicons name="log-out-outline" size={32} color={colors.primaryRed} />
            <Text style={styles.modalTitle}>Confirm Logout</Text>
            <Text style={styles.modalText}>
              Are you sure you want to end your active session on this device? You will need your login credentials to sign in again.
            </Text>

            <View style={styles.modalButtonRow}>
              <Button
                title="Cancel"
                onPress={() => setShowLogoutConfirm(false)}
                variant="secondary"
                size="md"
                style={styles.modalCancelButton}
              />
              <Button
                title="Log Out"
                onPress={handleConfirmLogout}
                loading={isLoggingOut}
                disabled={isLoggingOut}
                variant="destructive"
                size="md"
                style={styles.modalConfirmButton}
              />
            </View>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: {
    padding: spacing.lg,
    paddingBottom: 40,
    backgroundColor: colors.white,
    gap: spacing.lg,
  },
  identityCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.lg,
  },
  avatar: {
    width: 68,
    height: 68,
    borderRadius: radii.pill,
    backgroundColor: colors.primaryYellow,
    alignItems: 'center',
    justifyContent: 'center',
  },
  identityTextGroup: {
    flex: 1,
    gap: 4,
  },
  riderName: {
    fontSize: typography.sizes.lg,
    fontWeight: typography.weights.heavy,
    color: colors.charcoal,
  },
  riderEmail: {
    fontSize: typography.sizes.xs,
    color: colors.textSecondary,
  },
  badgeRow: {
    flexDirection: 'row',
    gap: spacing.xs,
    marginTop: 4,
  },
  detailsCard: {
    padding: spacing.lg,
    gap: spacing.md,
  },
  sectionHeader: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.bold,
    color: colors.textSecondary,
    letterSpacing: 0.8,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.xs,
    borderBottomWidth: 1,
    borderBottomColor: colors.lightGrey,
  },
  iconBox: {
    width: 36,
    height: 36,
    borderRadius: radii.sm,
    backgroundColor: colors.lightGrey,
    alignItems: 'center',
    justifyContent: 'center',
  },
  infoCol: {
    flex: 1,
  },
  infoLabel: {
    fontSize: typography.sizes.xs,
    color: colors.textSecondary,
  },
  infoValue: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.semibold,
    color: colors.charcoal,
    marginTop: 1,
  },
  governanceNotice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.xs,
    backgroundColor: colors.lightGrey,
    padding: spacing.md,
    borderRadius: radii.md,
  },
  governanceText: {
    fontSize: typography.sizes.xs,
    color: colors.textSecondary,
    flex: 1,
    lineHeight: 18,
  },
  logoutButton: {
    marginTop: spacing.xs,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.xl,
  },
  modalCard: {
    width: '100%',
    maxWidth: 340,
    backgroundColor: colors.white,
    borderRadius: radii.lg,
    padding: spacing.xl,
    alignItems: 'center',
    gap: spacing.md,
  },
  modalTitle: {
    fontSize: typography.sizes.lg,
    fontWeight: typography.weights.bold,
    color: colors.charcoal,
  },
  modalText: {
    fontSize: typography.sizes.sm,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 20,
  },
  modalButtonRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    width: '100%',
    marginTop: spacing.xs,
  },
  modalCancelButton: {
    flex: 1,
  },
  modalConfirmButton: {
    flex: 1,
  },
});

export default ProfileScreen;
