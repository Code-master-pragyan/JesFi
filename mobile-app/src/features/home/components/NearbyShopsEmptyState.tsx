import React from 'react';
import {
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ViewStyle
} from 'react-native';
import { BRAND_COLORS } from '../../../design-system/theme/colors';
import { Icon, IconName } from '../../../design-system/components/Navigation/Icon';

export type NearbyShopsEmptyStateType =
  | 'no_location'
  | 'permission_denied'
  | 'no_shops'
  | 'error';

export interface NearbyShopsEmptyStateProps {
  state: NearbyShopsEmptyStateType;
  errorMessage?: string;
  onAction?: () => void;
  onRetry?: () => void;
  style?: ViewStyle;
}

interface StateContent {
  icon: IconName;
  iconBg: string;
  iconColor: string;
  title: string;
  subtitle: string;
  actionText?: string;
}

const STATE_CONFIG: Record<NearbyShopsEmptyStateType, StateContent> = {
  no_location: {
    icon: 'location-outline',
    iconBg: '#FEF3C7', // Brand yellow tint
    iconColor: '#92400E',
    title: 'Select Delivery Location',
    subtitle: 'Select your delivery location to find nearby shops.',
    actionText: 'Choose Location'
  },
  permission_denied: {
    icon: 'navigate-outline',
    iconBg: '#F3F4F6',
    iconColor: '#4B5563',
    title: 'Location Permission Needed',
    subtitle: 'Select an address from your address book to view nearby stores.',
    actionText: 'Select Saved Address'
  },
  no_shops: {
    icon: 'storefront-outline',
    iconBg: '#F3F4F6',
    iconColor: '#4B5563',
    title: 'No Shops Found Nearby',
    subtitle: 'No shops are currently available in this area.',
    actionText: 'Retry'
  },
  error: {
    icon: 'alert-circle-outline',
    iconBg: '#FEE2E2',
    iconColor: '#DC2626',
    title: 'Unable to Load Stores',
    subtitle: 'Could not connect to JesFi store services. Please try again.',
    actionText: 'Retry'
  }
};

/**
 * Stage 3.3.2B — Nearby Shops Empty & Error State Presentation
 * Handles missing location, permission denied, empty town catalog, and network failure states.
 */
export const NearbyShopsEmptyState: React.FC<NearbyShopsEmptyStateProps> = ({
  state,
  errorMessage,
  onAction,
  onRetry,
  style
}) => {
  const content = STATE_CONFIG[state] || STATE_CONFIG.no_shops;
  const subtitle = errorMessage || content.subtitle;
  const handleAction = onRetry || onAction;

  return (
    <View style={[styles.container, style]}>
      <View style={[styles.iconCircle, { backgroundColor: content.iconBg }]}>
        <Icon name={content.icon} size={24} color={content.iconColor} />
      </View>

      <Text style={styles.title}>{content.title}</Text>
      <Text style={styles.subtitle}>{subtitle}</Text>

      {Boolean(content.actionText && handleAction) && (
        <TouchableOpacity
          activeOpacity={0.8}
          onPress={handleAction}
          style={styles.actionButton}
          accessibilityRole="button"
          accessibilityLabel={content.actionText}
        >
          <Text style={styles.actionButtonText}>{content.actionText}</Text>
          <Icon name="arrow-forward" size={13} color={BRAND_COLORS.charcoal} style={{ marginLeft: 4 }} />
        </TouchableOpacity>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginHorizontal: 16,
    paddingVertical: 20,
    paddingHorizontal: 16,
    backgroundColor: '#F9FAFB',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 4
  },
  iconCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8
  },
  title: {
    fontSize: 14,
    fontWeight: '800',
    color: BRAND_COLORS.charcoal,
    textAlign: 'center',
    marginBottom: 3
  },
  subtitle: {
    fontSize: 12,
    color: '#6B7280',
    textAlign: 'center',
    lineHeight: 16,
    maxWidth: 280,
    marginBottom: 10
  },
  actionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFE500', // JesFi Primary Yellow
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 20
  },
  actionButtonText: {
    fontSize: 12,
    fontWeight: '800',
    color: BRAND_COLORS.charcoal
  }
});
