import React from 'react';
import {
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ViewStyle
} from 'react-native';
import { BRAND_COLORS } from '../../../design-system/theme/colors';
import { Icon, IconName } from '../../../design-system/components/Navigation/Icon';

export interface OfferCardProps {
  id: string;
  badgeText?: string;
  title: string;
  subtitle: string;
  iconName?: IconName;
  onPress?: () => void;
  style?: ViewStyle;
}

/**
 * Stage 3.3.2A — Compact Promotional Offer Card
 * Sleek, low-height white card surface (#FFFFFF) with dark readable text,
 * subtle shadow, and JesFi red accent details.
 */
export const OfferCard: React.FC<OfferCardProps> = ({
  badgeText,
  title,
  subtitle,
  iconName = 'pricetag',
  onPress,
  style
}) => {
  return (
    <TouchableOpacity
      activeOpacity={0.85}
      delayPressIn={50}
      onPress={onPress}
      style={[styles.card, style]}
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${subtitle}`}
    >
      {/* Icon Badge Slot */}
      <View style={styles.iconContainer}>
        <Icon name={iconName} size={16} color={BRAND_COLORS.red} />
      </View>

      {/* Copy Content */}
      <View style={styles.content}>
        {Boolean(badgeText) && (
          <View style={styles.badgePill}>
            <Text style={styles.badgeText}>{badgeText}</Text>
          </View>
        )}
        <Text style={styles.title} numberOfLines={1}>
          {title}
        </Text>
        <Text style={styles.subtitle} numberOfLines={1}>
          {subtitle}
        </Text>
      </View>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#FFFFFF', // Pure white card surface
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 7, // Compact height
    paddingHorizontal: 12,
    marginRight: 10,
    width: 220,
    ...Platform.select({
      ios: {
        shadowColor: '#000000',
        shadowOffset: { width: 0, height: 1.5 },
        shadowOpacity: 0.1,
        shadowRadius: 4
      },
      android: {
        elevation: 2.5
      }
    })
  },
  iconContainer: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#FEE2E2',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10
  },
  content: {
    flex: 1
  },
  badgePill: {
    alignSelf: 'flex-start',
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 4,
    paddingHorizontal: 4,
    paddingVertical: 1,
    marginBottom: 1
  },
  badgeText: {
    fontSize: 8.5,
    fontWeight: '800',
    color: BRAND_COLORS.red,
    letterSpacing: 0.2
  },
  title: {
    fontSize: 13,
    fontWeight: '800',
    color: '#111827',
    letterSpacing: -0.2
  },
  subtitle: {
    fontSize: 10.5,
    fontWeight: '500',
    color: '#4B5563',
    marginTop: 1
  }
});

export default OfferCard;
