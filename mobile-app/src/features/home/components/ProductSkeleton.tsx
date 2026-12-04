import React from 'react';
import {
  Platform,
  StyleSheet,
  View,
  ViewStyle
} from 'react-native';

export interface ProductSkeletonProps {
  cardCount?: number;
  style?: ViewStyle;
}

/**
 * Stage 3.3.2C — Product Discovery Skeleton Loader
 * Non-blocking 2-column grid placeholders while products are being retrieved.
 */
export const ProductSkeleton: React.FC<ProductSkeletonProps> = ({
  cardCount = 4,
  style
}) => {
  const cards = Array.from({ length: cardCount });

  return (
    <View style={[styles.gridContainer, style]}>
      {cards.map((_, idx) => (
        <View key={`product-skeleton-${idx}`} style={styles.card}>
          {/* Image Placeholder */}
          <View style={styles.imagePlaceholder} />

          {/* Details Body */}
          <View style={styles.body}>
            <View style={styles.titleLine1} />
            <View style={styles.titleLine2} />
            <View style={styles.unitLine} />

            {/* Price and Action Row */}
            <View style={styles.footerRow}>
              <View style={styles.pricePlaceholder} />
              <View style={styles.buttonPlaceholder} />
            </View>
          </View>
        </View>
      ))}
    </View>
  );
};

const styles = StyleSheet.create({
  gridContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 16,
    justifyContent: 'space-between',
    width: '100%'
  },
  card: {
    width: '48%',
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#F3F4F6',
    marginBottom: 14,
    overflow: 'hidden',
    ...Platform.select({
      ios: {
        shadowColor: '#000000',
        shadowOffset: { width: 0, height: 1.5 },
        shadowOpacity: 0.04,
        shadowRadius: 4
      },
      android: {
        elevation: 1
      }
    })
  },
  imagePlaceholder: {
    width: '100%',
    height: 120,
    backgroundColor: '#F3F4F6'
  },
  body: {
    padding: 10
  },
  titleLine1: {
    width: '85%',
    height: 12,
    borderRadius: 6,
    backgroundColor: '#E5E7EB',
    marginBottom: 6
  },
  titleLine2: {
    width: '60%',
    height: 12,
    borderRadius: 6,
    backgroundColor: '#F3F4F6',
    marginBottom: 8
  },
  unitLine: {
    width: '40%',
    height: 10,
    borderRadius: 5,
    backgroundColor: '#F3F4F6',
    marginBottom: 12
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between'
  },
  pricePlaceholder: {
    width: 45,
    height: 16,
    borderRadius: 8,
    backgroundColor: '#E5E7EB'
  },
  buttonPlaceholder: {
    width: 55,
    height: 28,
    borderRadius: 8,
    backgroundColor: '#F3F4F6'
  }
});

export default ProductSkeleton;
