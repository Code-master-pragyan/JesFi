import React from 'react';
import {
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ViewStyle
} from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { Icon } from '../Navigation/Icon';
import { Wordmark } from './Wordmark';

export interface BrandHeaderProps {
  locationLabel?: string;
  onLocationPress?: () => void;
  cartItemCount?: number;
  onCartPress?: () => void;
  onNotificationPress?: () => void;
  style?: ViewStyle;
}

/**
 * Reusable JesFi Branded Header
 * Displays the distinctive Wordmark alongside town/location selector pill and quick action icons.
 */
export const BrandHeader: React.FC<BrandHeaderProps> = ({
  locationLabel = 'Central Town',
  onLocationPress,
  cartItemCount = 0,
  onCartPress,
  onNotificationPress,
  style
}) => {
  const { theme } = useTheme();

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: theme.colors.surface,
          borderBottomColor: theme.colors.border,
          paddingHorizontal: theme.spacing.screenHorizontal
        },
        style
      ]}
    >
      {/* Left: JesFi Wordmark & Tagline */}
      <View style={styles.left}>
        <Wordmark size="md" showTagline />
      </View>

      {/* Center/Right: Location Selector Pill */}
      {locationLabel && (
        <TouchableOpacity
          activeOpacity={0.7}
          onPress={onLocationPress}
          disabled={!onLocationPress}
          style={[
            styles.locationPill,
            {
              backgroundColor: theme.colors.surfaceSecondary,
              borderColor: theme.colors.border,
              borderRadius: theme.radius.full
            }
          ]}
        >
          <Icon name="location-sharp" size="sm" color={theme.colors.brandAccent} style={{ marginRight: 4 }} />
          <Text
            numberOfLines={1}
            style={[
              styles.locationText,
              {
                color: theme.colors.textPrimary,
                fontSize: theme.typography.caption.fontSize
              }
            ]}
          >
            {locationLabel}
          </Text>
          {onLocationPress && (
            <Icon name="chevron-down" size="sm" color={theme.colors.textSecondary} style={{ marginLeft: 2 }} />
          )}
        </TouchableOpacity>
      )}

      {/* Right Action Icons: Cart & Alerts */}
      <View style={styles.actionsRow}>
        {onNotificationPress && (
          <TouchableOpacity
            onPress={onNotificationPress}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            style={styles.iconBtn}
          >
            <Icon name="notifications-outline" size="lg" color={theme.colors.textPrimary} />
          </TouchableOpacity>
        )}

        {onCartPress && (
          <TouchableOpacity
            onPress={onCartPress}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            style={styles.iconBtn}
          >
            <Icon name="cart-outline" size="lg" color={theme.colors.textPrimary} />
            {cartItemCount > 0 && (
              <View
                style={[
                  styles.cartBadge,
                  { backgroundColor: theme.colors.brandAccent }
                ]}
              >
                <Text style={styles.cartBadgeText}>
                  {cartItemCount > 99 ? '99+' : cartItemCount}
                </Text>
              </View>
            )}
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    height: 64,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    width: '100%'
  },
  left: {
    justifyContent: 'center'
  },
  locationPill: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 5,
    maxWidth: 140
  },
  locationText: {
    fontWeight: '700'
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12
  },
  iconBtn: {
    position: 'relative',
    padding: 2
  },
  cartBadge: {
    position: 'absolute',
    top: -4,
    right: -6,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3
  },
  cartBadgeText: {
    color: '#FFFFFF',
    fontSize: 9,
    fontWeight: '800'
  }
});

