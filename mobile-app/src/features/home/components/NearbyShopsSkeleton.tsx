import React from 'react';
import {
  Platform,
  ScrollView,
  StyleSheet,
  View,
  ViewStyle
} from 'react-native';

export interface NearbyShopsSkeletonProps {
  cardCount?: number;
  style?: ViewStyle;
}

/**
 * Stage 3.3.2B — Nearby Shops Skeleton Loader
 * Non-blocking horizontal placeholders for shops being fetched from the backend.
 */
export const NearbyShopsSkeleton: React.FC<NearbyShopsSkeletonProps> = ({
  cardCount = 3,
  style
}) => {
  const cards = Array.from({ length: cardCount });

  return (
    <View style={[styles.container, style]}>
      <ScrollView
        horizontal={true}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
        scrollEnabled={false}
      >
        {cards.map((_, idx) => (
          <View key={`shop-skeleton-${idx}`} style={styles.card}>
            {/* Top Media & Badge Skeleton */}
            <View style={styles.topRow}>
              <View style={styles.avatarSkeleton} />
              <View style={styles.badgeColumn}>
                <View style={styles.categoryBadgeSkeleton} />
                <View style={styles.statusPillSkeleton} />
              </View>
            </View>

            {/* Name & Address Skeleton */}
            <View style={styles.nameSkeleton} />
            <View style={styles.addressSkeleton} />

            {/* Bottom Footer Skeleton */}
            <View style={styles.bottomRow}>
              <View style={styles.distanceSkeleton} />
              <View style={styles.actionSkeleton} />
            </View>
          </View>
        ))}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    paddingVertical: 4
  },
  scrollContent: {
    paddingHorizontal: 16,
    flexDirection: 'row'
  },
  card: {
    backgroundColor: '#FFFFFF',
    width: 236,
    borderRadius: 16,
    padding: 13,
    marginRight: 12,
    borderWidth: 1,
    borderColor: '#F3F4F6',
    ...Platform.select({
      ios: {
        shadowColor: '#000000',
        shadowOffset: { width: 0, height: 1.5 },
        shadowOpacity: 0.04,
        shadowRadius: 3
      },
      android: {
        elevation: 1.5
      }
    })
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10
  },
  avatarSkeleton: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: '#F3F4F6'
  },
  badgeColumn: {
    flex: 1,
    marginLeft: 10
  },
  categoryBadgeSkeleton: {
    width: 70,
    height: 14,
    borderRadius: 4,
    backgroundColor: '#E5E7EB',
    marginBottom: 6
  },
  statusPillSkeleton: {
    width: 48,
    height: 12,
    borderRadius: 6,
    backgroundColor: '#F3F4F6'
  },
  nameSkeleton: {
    width: '78%',
    height: 16,
    borderRadius: 4,
    backgroundColor: '#E5E7EB',
    marginBottom: 6
  },
  addressSkeleton: {
    width: '55%',
    height: 12,
    borderRadius: 4,
    backgroundColor: '#F3F4F6',
    marginBottom: 12
  },
  bottomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#F3F4F6'
  },
  distanceSkeleton: {
    width: 50,
    height: 14,
    borderRadius: 4,
    backgroundColor: '#F3F4F6'
  },
  actionSkeleton: {
    width: 54,
    height: 18,
    borderRadius: 10,
    backgroundColor: '#FEF3C7'
  }
});
