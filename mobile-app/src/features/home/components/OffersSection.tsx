import React from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  View,
  ViewStyle
} from 'react-native';
import { BRAND_COLORS } from '../../../design-system/theme/colors';
import { OfferCard, OfferCardProps } from './OfferCard';

export const JESFI_DEFAULT_OFFERS: Omit<OfferCardProps, 'onPress'>[] = [
  {
    id: 'first-order',
    badgeText: 'FIRST ORDER',
    title: 'Enjoy FLAT ₹50 OFF',
    subtitle: 'On first grocery order above ₹199',
    iconName: 'pricetag'
  },
  {
    id: 'free-delivery',
    badgeText: 'FREE SHIPPING',
    title: 'Enjoy FREE Delivery',
    subtitle: 'On all neighbourhood store orders',
    iconName: 'bicycle'
  },
  {
    id: 'town-special',
    badgeText: 'TOWN SPECIAL',
    title: 'Up to 20% OFF Staples',
    subtitle: 'Fresh dairy, rice & cooking oil',
    iconName: 'sparkles'
  },
  {
    id: 'jesfi-pay',
    badgeText: 'CASHBACK',
    title: 'Extra 10% JesFi Cashback',
    subtitle: 'Instant credit to wallet on all orders',
    iconName: 'wallet'
  },
  {
    id: 'instant-munch',
    badgeText: 'INSTANT MUNCH',
    title: 'Flat ₹30 OFF Evening Snacks',
    subtitle: 'Biscuits, chips & cold beverages',
    iconName: 'fast-food'
  }
];

export interface OffersSectionProps {
  offers?: Omit<OfferCardProps, 'onPress'>[];
  onSelectOffer?: (id: string) => void;
  style?: ViewStyle;
}

/**
 * Stage 3.3.2A — Distinctive JesFi Red Promotional Section
 * Implements a compact JesFi Red (#E52222) banner container with "OFFERS FOR YOU" header badge
 * and horizontal scrolling pure white offer cards (nestedScrollEnabled on Android).
 */
export const OffersSection: React.FC<OffersSectionProps> = ({
  offers = JESFI_DEFAULT_OFFERS,
  onSelectOffer,
  style
}) => {
  return (
    <View style={[styles.container, style]}>
      {/* Centered "OFFERS FOR YOU" Pill Badge */}
      <View style={styles.badgeContainer}>
        <View style={styles.titlePill}>
          <Text style={styles.titlePillText}>OFFERS FOR YOU</Text>
        </View>
      </View>

      {/* Horizontal Scrolling Promotional Cards */}
      <ScrollView
        horizontal
        nestedScrollEnabled={true}
        keyboardShouldPersistTaps="handled"
        directionalLockEnabled={true}
        showsHorizontalScrollIndicator={false}
        overScrollMode="never"
        scrollEventThrottle={16}
        contentContainerStyle={styles.scrollContent}
      >
        {offers.map((item) => (
          <OfferCard
            key={item.id}
            id={item.id}
            badgeText={item.badgeText}
            title={item.title}
            subtitle={item.subtitle}
            iconName={item.iconName}
            onPress={() => onSelectOffer?.(item.id)}
          />
        ))}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: BRAND_COLORS.red, // Authoritative JesFi Red #E52222
    paddingTop: 20,
    paddingBottom: 10,
    width: '100%'
  },
  badgeContainer: {
    alignItems: 'center',
    marginBottom: 6
  },
  titlePill: {
    backgroundColor: '#FFE500', // JesFi Yellow accent badge on Red
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 3
  },
  titlePillText: {
    fontSize: 10.5,
    fontWeight: '900',
    color: '#171717',
    letterSpacing: 0.6
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingVertical: 2,
    flexDirection: 'row'
  }
});

export default OffersSection;
