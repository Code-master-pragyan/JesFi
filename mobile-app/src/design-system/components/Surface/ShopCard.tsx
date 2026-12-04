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
import { Badge } from './Badge';

export interface ShopCardProps {
  name: string;
  category: string;
  address: string;
  distanceKm?: number;
  opensAt?: string;
  closesAt?: string;
  isActive?: boolean;
  isAcceptingOrders?: boolean;
  onPress?: () => void;
  style?: ViewStyle;
}

export const ShopCard: React.FC<ShopCardProps> = ({
  name,
  category,
  address,
  distanceKm,
  opensAt = '08:00',
  closesAt = '21:00',
  isActive = true,
  isAcceptingOrders = true,
  onPress,
  style
}) => {
  const { theme } = useTheme();
  const isOpen = Boolean(isActive) && Boolean(isAcceptingOrders);

  return (
    <TouchableOpacity
      activeOpacity={onPress ? 0.8 : 1}
      onPress={onPress}
      disabled={!onPress}
      style={[
        styles.card,
        {
          backgroundColor: theme.colors.surface,
          borderColor: theme.colors.border,
          borderRadius: theme.radius.lg,
          padding: theme.spacing.cardPadding
        },
        style
      ]}
    >
      {/* Category and Status Badge Row */}
      <View style={styles.topRow}>
        <Badge
          label={category}
          variant="brand"
          size="sm"
        />

        {distanceKm !== undefined && Number.isFinite(distanceKm) && (
          <View style={styles.distanceBadge}>
            <Icon name="location-sharp" size="sm" color={theme.colors.brandAccent} style={{ marginRight: 2 }} />
            <Text
              style={[
                styles.distanceText,
                { color: theme.colors.textSecondary, fontSize: theme.typography.metadata.fontSize }
              ]}
            >
              {distanceKm.toFixed(1)} km
            </Text>
          </View>
        )}
      </View>

      {/* Shop Title */}
      <Text
        numberOfLines={1}
        style={[
          styles.shopName,
          {
            color: theme.colors.textPrimary,
            fontSize: theme.typography.sectionHeading.fontSize,
            fontWeight: theme.typography.sectionHeading.fontWeight
          }
        ]}
      >
        {name}
      </Text>

      {/* Address */}
      <Text
        numberOfLines={1}
        style={[
          styles.address,
          {
            color: theme.colors.textSecondary,
            fontSize: theme.typography.secondary.fontSize
          }
        ]}
      >
        {address}
      </Text>

      {/* Operating Hours and Store Status */}
      <View style={[styles.bottomRow, { borderTopColor: theme.colors.divider }]}>
        <View style={styles.hoursRow}>
          <Icon name="time-outline" size="sm" color={theme.colors.textSecondary} style={{ marginRight: 4 }} />
          <Text
            style={[
              styles.hoursText,
              { color: theme.colors.textSecondary, fontSize: theme.typography.caption.fontSize }
            ]}
          >
            {opensAt} - {closesAt}
          </Text>
        </View>

        <Badge
          label={isOpen ? 'Open Now' : 'Closed'}
          variant={isOpen ? 'success' : 'neutral'}
          size="sm"
        />
      </View>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    marginVertical: 6,
    width: '100%'
  },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8
  },
  distanceBadge: {
    flexDirection: 'row',
    alignItems: 'center'
  },
  distanceText: {
    fontWeight: '600'
  },
  shopName: {
    marginBottom: 4
  },
  address: {
    marginBottom: 10
  },
  bottomRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: 1,
    paddingTop: 8,
    marginTop: 2
  },
  hoursRow: {
    flexDirection: 'row',
    alignItems: 'center'
  },
  hoursText: {
    fontWeight: '500'
  }
});

