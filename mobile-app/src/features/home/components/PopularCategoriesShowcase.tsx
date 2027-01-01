import React from 'react';
import {
  Image,
  ImageSourcePropType,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ViewStyle
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

export interface PopularCategoryCardItem {
  id: string;
  label: string;
  image: ImageSourcePropType;
  cardBgColor: string;
  accessibilityLabel: string;
}

export const JESFI_POPULAR_CATEGORIES: PopularCategoryCardItem[] = [
  {
    id: 'Vegetables',
    label: 'Vegetables',
    image: require('../../../../assets/products/popular/vegetables.png'),
    cardBgColor: '#FFFFFF',
    accessibilityLabel: 'Browse Vegetables category'
  },
  {
    id: 'Pharmacy',
    label: 'Pharmacy',
    image: require('../../../../assets/products/popular/pharmacy.png'),
    cardBgColor: '#FFFFFF',
    accessibilityLabel: 'Browse Pharmacy category'
  },
  {
    id: 'Grocery',
    label: 'Grocery',
    image: require('../../../../assets/products/popular/grocery.png'),
    cardBgColor: '#FFFFFF',
    accessibilityLabel: 'Browse Grocery category'
  },
  {
    id: 'Electronics',
    label: 'Electronics',
    image: require('../../../../assets/products/popular/electronics.png'),
    cardBgColor: '#FFFFFF',
    accessibilityLabel: 'Browse Electronics category'
  }
];

export interface PopularCategoriesShowcaseProps {
  onSelectCategory?: (categoryId: string) => void;
  hasBannerAbove?: boolean;
  categories?: PopularCategoryCardItem[];
  style?: ViewStyle;
}

/**
 * Connected Popular Categories Showcase Block
 *
 * Connects straight below HomepageShowcaseBanner with a brand yellow (#FFE600)
 * to crisp white (#FFFFFF) gradient. Displays 4 clean white borderless category
 * cards (Vegetables, Pharmacy, Grocery, Electronics) with background-free artwork
 * sitting naturally inside the white containers.
 */
export const PopularCategoriesShowcase: React.FC<PopularCategoriesShowcaseProps> = ({
  onSelectCategory,
  categories = JESFI_POPULAR_CATEGORIES,
  style
}) => {
  const rows: PopularCategoryCardItem[][] = [];
  for (let i = 0; i < categories.length; i += 2) {
    rows.push(categories.slice(i, i + 2));
  }

  return (
    <View style={[styles.wrapper, style]}>
      <LinearGradient
        colors={['#FFE600', '#FFEE58', '#FFF59D', '#FFF9C4', '#FFFFFF']}
        locations={[0, 0.28, 0.64, 0.88, 1.0]}
        style={styles.gradientBody}
      >
        <Text style={styles.sectionTitle}>Popular Categories</Text>

        <View style={styles.gridContainer}>
          {rows.map((row, rowIdx) => (
            <View
              key={`popular-cat-row-${rowIdx}`}
              style={[
                styles.gridRow,
                rowIdx < rows.length - 1 && styles.gridRowSpacing
              ]}
            >
              {row.map((item) => (
                <TouchableOpacity
                  key={item.id}
                  style={[
                    styles.categoryCard,
                    { backgroundColor: item.cardBgColor }
                  ]}
                  activeOpacity={0.85}
                  onPress={() => onSelectCategory?.(item.id)}
                  accessibilityRole="button"
                  accessibilityLabel={item.accessibilityLabel}
                >
                  <View style={styles.labelWrap}>
                    <Text style={styles.cardLabel} numberOfLines={1}>
                      {item.label}
                    </Text>
                  </View>

                  <View style={styles.mediaContainer}>
                    <Image
                      source={item.image}
                      style={styles.cardImage}
                      resizeMode="contain"
                    />
                  </View>
                </TouchableOpacity>
              ))}
              {row.length === 1 && <View style={styles.cardSpacer} />}
            </View>
          ))}
        </View>
      </LinearGradient>
    </View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    width: '100%',
    backgroundColor: '#FFFFFF'
  },
  gradientBody: {
    paddingTop: 12,
    paddingHorizontal: 16,
    paddingBottom: 10
  },
  sectionTitle: {
    fontSize: 14.5,
    fontWeight: '800',
    color: '#171717',
    textAlign: 'center',
    letterSpacing: 0.2,
    marginBottom: 10
  },
  gridContainer: {
    width: '100%'
  },
  gridRow: {
    flexDirection: 'row',
    gap: 10
  },
  gridRowSpacing: {
    marginBottom: 10
  },
  categoryCard: {
    flex: 1,
    height: 120,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 0,
    overflow: 'hidden',
    paddingTop: 8,
    paddingHorizontal: 10,
    paddingBottom: 6
  },
  cardSpacer: {
    flex: 1
  },
  labelWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4
  },
  cardLabel: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#171717',
    letterSpacing: 0.1
  },
  mediaContainer: {
    flex: 1,
    backgroundColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 1
  },
  cardImage: {
    width: '90%',
    height: '95%'
  }
});

export default PopularCategoriesShowcase;
