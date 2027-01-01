import React from 'react';
import {
  Image,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ViewStyle
} from 'react-native';
import { BRAND_COLORS } from '../../../design-system/theme/colors';
import { Icon } from '../../../design-system/components/Navigation/Icon';

const OFFICIAL_LOGO = require('../../../../assets/branding/jesfi-text.png');

export interface AddressHeaderProps {
  locationLabel?: string;
  locationAddress?: string;
  deliveryTimeEstimate?: string;
  deliveryDistance?: string;
  nearestTownName?: string;
  nearestTownDistanceKm?: number;
  walletBalance?: string | number;
  unreadNotificationCount?: number;
  onSelectAddress?: () => void;
  onWalletPress?: () => void;
  onNotificationPress?: () => void;
  onProfilePress?: () => void;
  style?: ViewStyle;
}

/**
 * Stage 3.3.2A — Location-Aware Home Header
 * Displays the authentic JesFi brand logo at the top (compact),
 * aligned delivery time estimate + KM badge with right-side action pills,
 * and selected delivery location selector below.
 */
export const AddressHeader: React.FC<AddressHeaderProps> = ({
  locationLabel = 'Your Location',
  locationAddress = 'Select delivery address',
  deliveryTimeEstimate = '15 minutes',
  deliveryDistance = 'Delivery estimate',
  nearestTownName = '',
  nearestTownDistanceKm,
  walletBalance = '0',
  unreadNotificationCount = 0,
  onSelectAddress,
  onWalletPress,
  onNotificationPress,
  onProfilePress,
  style
}) => {
  const safeDeliveryEstimate = typeof deliveryTimeEstimate === 'string' ? deliveryTimeEstimate : String(deliveryTimeEstimate || '15 minutes');
  const safeDeliveryDistance = typeof deliveryDistance === 'string' ? deliveryDistance : String(deliveryDistance || '');
  const isOutOfZone = safeDeliveryEstimate === 'Out of Zone' || safeDeliveryEstimate === 'Unavailable';

  // Extract or format town name and distance
  let resolvedTown = typeof nearestTownName === 'string' ? nearestTownName : '';
  if (!resolvedTown) {
    if (safeDeliveryDistance.includes('from ')) {
      resolvedTown = safeDeliveryDistance.split('from ')[1]?.trim() || '';
    } else if (safeDeliveryDistance.includes('·')) {
      resolvedTown = safeDeliveryDistance.split('·')[0]?.trim() || '';
    }
  }

  let distLabel = '';
  if (nearestTownDistanceKm !== undefined && nearestTownDistanceKm !== null && Number.isFinite(nearestTownDistanceKm)) {
    distLabel = `${nearestTownDistanceKm.toFixed(1)} km`;
  } else if (safeDeliveryDistance.includes('km')) {
    distLabel = safeDeliveryDistance.includes('·')
      ? (safeDeliveryDistance.split('·')[1]?.trim() || '')
      : (safeDeliveryDistance.split('from')[0]?.trim() || '');
  } else {
    distLabel = safeDeliveryDistance;
  }

  const pillText = isOutOfZone
    ? 'Out of Zone'
    : (resolvedTown ? `${resolvedTown} · ${distLabel}` : distLabel);

  return (
    <View style={[styles.container, style]}>
      {/* 1. JesFi Text Logo at the top with "in" next to it */}
      <View style={styles.topLogoRow}>
        <Image
          source={OFFICIAL_LOGO}
          style={styles.brandLogo}
          resizeMode="contain"
          accessibilityLabel="JesFi"
        />
        <Text style={styles.inText}>in</Text>
      </View>

      {/* 2 & 5. Main Aligned Row: [Minutes + KM Badge on Right of Time] ALIGNED WITH [Wallet, Profile] */}
      <View style={styles.mainAlignedRow}>
        {/* Left: Estimated Delivery Time + KM Badge on the right side of the time */}
        <View style={styles.estimateRow}>
          <Text style={[styles.estimateTime, isOutOfZone && styles.estimateTimeOutOfZone]}>
            {safeDeliveryEstimate}
          </Text>
          <View style={[styles.estimatePill, isOutOfZone && styles.estimatePillOutOfZone]}>
            <Icon
              name="business"
              size={10}
              color={isOutOfZone ? '#DC2626' : '#1E3A8A'}
              style={styles.pillIcon}
            />
            <Text
              style={[styles.estimatePillText, isOutOfZone && styles.estimatePillTextOutOfZone]}
              numberOfLines={1}
              ellipsizeMode="tail"
            >
              {pillText}
            </Text>
          </View>
        </View>

        {/* Right side: Wallet & Profile Actions (Notification icon removed as requested: notificationButton / notifications-outline) */}
        <View style={styles.rightActions}>
          {/* Wallet / Cashback Balance Pill */}
          <TouchableOpacity
            activeOpacity={0.8}
            onPress={onWalletPress}
            style={styles.actionPill}
            accessibilityRole="button"
            accessibilityLabel="Open Wallet and Cashback"
          >
            <Icon name="wallet-outline" size={15} color="#15803D" />
            <Text style={styles.walletText}>₹{walletBalance}</Text>
          </TouchableOpacity>

          {/* Customer Profile Avatar */}
          <TouchableOpacity
            activeOpacity={0.8}
            onPress={onProfilePress}
            style={styles.profileButton}
            accessibilityRole="button"
            accessibilityLabel="Open Customer Profile and Settings"
          >
            <Icon name="person" size={17} color={BRAND_COLORS.charcoal} />
          </TouchableOpacity>
        </View>
      </View>

      {/* Delivery Location Selector directly below */}
      <TouchableOpacity
        activeOpacity={0.7}
        onPress={onSelectAddress}
        hitSlop={{ top: 10, bottom: 12, left: 10, right: 14 }}
        style={styles.locationButton}
        accessibilityRole="button"
        accessibilityLabel={`Selected location: ${locationLabel}, ${locationAddress}. Tap to change.`}
      >
        <Icon name="location-sharp" size={12} color="#DC2626" style={{ marginRight: 3 }} />
        <Text style={styles.locationText} numberOfLines={1}>
          {locationAddress || locationLabel}
        </Text>
        <Icon
          name="chevron-down"
          size={13}
          color={BRAND_COLORS.charcoal}
          style={styles.chevronIcon}
        />
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: 16,
    paddingTop: 6,
    paddingBottom: 10,
    width: '100%'
  },
  topLogoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 2
  },
  brandLogo: {
    width: 50,
    height: 15
  },
  inText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#4B5563',
    marginLeft: 1,
    letterSpacing: -0.2
  },
  brandWordmarkContainer: {
    flexDirection: 'row',
    alignItems: 'center'
  },
  brandWordText: {
    fontSize: 24,
    fontWeight: '900',
    letterSpacing: -0.6
  },
  brandJes: {
    color: '#171717',
    fontWeight: '900'
  },
  brandFi: {
    color: '#E52222',
    fontWeight: '900'
  },
  brandFlashDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#E52222'
  },
  mainAlignedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    width: '100%',
    minHeight: 34
  },
  estimateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
    marginRight: 8
  },
  estimateTime: {
    fontSize: 24,
    fontWeight: '900',
    color: '#4a4d50ff',
    letterSpacing: -0.6,
    marginRight: 6
  },
  estimateTimeOutOfZone: {
    fontSize: 14,
    fontWeight: '800',
    color: '#DC2626',
    letterSpacing: -0.2
  },
  estimatePill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(219, 234, 254, 0.9)',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: 10,
    flexShrink: 1
  },
  estimatePillOutOfZone: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA'
  },
  pillIcon: {
    marginRight: 3
  },
  estimatePillText: {
    fontSize: 10,
    fontWeight: '400',
    color: '#1E3A8A',
    flexShrink: 1
  },
  estimatePillTextOutOfZone: {
    color: '#DC2626',
    fontWeight: '400'
  },
  locationButton: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 2,
    paddingVertical: 5,
    paddingRight: 8,
    maxWidth: '94%'
  },
  locationText: {
    fontSize: 12,
    fontWeight: '500',
    color: '#434343ff',
    flexShrink: 1,
    letterSpacing: 0.7
  },
  chevronIcon: {
    marginLeft: 3
  },
  rightActions: {
    flexDirection: 'row',
    alignItems: 'center'
  },
  notificationButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(255, 255, 255, 0.94)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.8)',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 6,
    position: 'relative',
    ...Platform.select({
      ios: {
        shadowColor: '#000000',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.08,
        shadowRadius: 3
      },
      android: {
        elevation: 2
      }
    })
  },
  notificationBadge: {
    position: 'absolute',
    top: -2,
    right: -2,
    backgroundColor: '#FFE500',
    minWidth: 15,
    height: 15,
    borderRadius: 7.5,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 2,
    borderWidth: 1,
    borderColor: '#FFFFFF'
  },
  notificationBadgeText: {
    fontSize: 9,
    fontWeight: '900',
    color: BRAND_COLORS.charcoal
  },
  actionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.94)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.8)',
    paddingHorizontal: 9,
    paddingVertical: 5.5,
    borderRadius: 17,
    marginRight: 6,
    ...Platform.select({
      ios: {
        shadowColor: '#000000',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.08,
        shadowRadius: 3
      },
      android: {
        elevation: 2
      }
    })
  },
  walletText: {
    fontSize: 12,
    fontWeight: '800',
    color: BRAND_COLORS.charcoal,
    marginLeft: 4
  },
  profileButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(255, 255, 255, 0.94)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.8)',
    alignItems: 'center',
    justifyContent: 'center',
    ...Platform.select({
      ios: {
        shadowColor: '#000000',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.08,
        shadowRadius: 3
      },
      android: {
        elevation: 2
      }
    })
  }
});

export default AddressHeader;
