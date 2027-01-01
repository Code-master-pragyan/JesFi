import React from 'react';
import { Modal, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radii, shadows, spacing, typography } from '../design-system/tokens';
import { Button } from '../design-system/Button';

export const BACKGROUND_LOCATION_DISCLOSURE_TITLE = 'Background Location Access';
export const BACKGROUND_LOCATION_DISCLOSURE_BODY =
  'JesFi Rider collects location data to enable real-time delivery tracking, accurate route updates, and nearby order assignments even when the app is closed or not in use.';

export interface BackgroundLocationDisclosureModalProps {
  visible: boolean;
  onAllow: () => void;
  onDecline: () => void;
}

/**
 * Google Play Prominent Disclosure Modal for ACCESS_BACKGROUND_LOCATION.
 *
 * Non-dismissible via outside tap or hardware back button so riders explicitly
 * choose "Allow & Continue" or "Not now" before the Android OS background
 * permission dialog is ever invoked.
 */
export const BackgroundLocationDisclosureModal: React.FC<
  BackgroundLocationDisclosureModalProps
> = ({ visible, onAllow, onDecline }) => {
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={() => {}}
    >
      <View style={styles.backdrop}>
        <View style={styles.card} accessibilityViewIsModal>
          <View style={styles.iconCircle}>
            <Ionicons name="navigate" size={28} color={colors.charcoal} />
          </View>

          <Text style={styles.title}>{BACKGROUND_LOCATION_DISCLOSURE_TITLE}</Text>

          <Text style={styles.body}>{BACKGROUND_LOCATION_DISCLOSURE_BODY}</Text>

          <View style={styles.bulletBox}>
            <View style={styles.bulletRow}>
              <Ionicons name="radio-outline" size={16} color={colors.charcoal} />
              <Text style={styles.bulletText}>
                Keeps live customer tracking accurate while you ride
              </Text>
            </View>
            <View style={styles.bulletRow}>
              <Ionicons name="map-outline" size={16} color={colors.charcoal} />
              <Text style={styles.bulletText}>
                Updates delivery routes even when your screen is locked
              </Text>
            </View>
          </View>

          <View style={styles.actions}>
            <Button
              title="Not now"
              variant="secondary"
              size="md"
              onPress={onDecline}
              style={styles.buttonHalf}
            />
            <Button
              title="Allow & Continue"
              variant="primary"
              size="md"
              onPress={onAllow}
              style={styles.buttonHalf}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(23, 23, 23, 0.62)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: spacing.xl,
  },
  card: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: colors.white,
    borderRadius: radii.xl,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.xxl,
    paddingBottom: spacing.xl,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.borderGrey,
    ...shadows.card,
  },
  iconCircle: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: colors.primaryYellow,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.lg,
  },
  title: {
    fontSize: typography.sizes.xl,
    fontWeight: typography.weights.bold,
    color: colors.textPrimary,
    textAlign: 'center',
    marginBottom: spacing.md,
  },
  body: {
    fontSize: typography.sizes.sm,
    lineHeight: 21,
    color: colors.textSecondary,
    textAlign: 'center',
    marginBottom: spacing.lg,
  },
  bulletBox: {
    width: '100%',
    backgroundColor: colors.surfaceSubtle,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.borderGrey,
    padding: spacing.md,
    gap: spacing.sm,
    marginBottom: spacing.xl,
  },
  bulletRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  bulletText: {
    flex: 1,
    fontSize: typography.sizes.xs,
    lineHeight: 17,
    color: colors.textPrimary,
    fontWeight: typography.weights.medium,
  },
  actions: {
    flexDirection: 'row',
    width: '100%',
    gap: spacing.md,
  },
  buttonHalf: {
    flex: 1,
  },
});

export default BackgroundLocationDisclosureModal;
