import React from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ViewStyle
} from 'react-native';
import { BRAND_COLORS } from '../../../design-system/theme/colors';

export interface ProductCategoryRailProps {
  categories: string[];
  selectedCategory: string;
  onSelectCategory: (category: string) => void;
  style?: ViewStyle;
}

/**
 * Stage 3.3.2C — Product Category Filter Rail
 * Displays distinct shop categories with horizontal scrolling and smooth selection.
 */
export const ProductCategoryRail: React.FC<ProductCategoryRailProps> = ({
  categories = ['All'],
  selectedCategory = 'All',
  onSelectCategory,
  style
}) => {
  return (
    <View style={[styles.container, style]}>
      <ScrollView
        horizontal={true}
        nestedScrollEnabled={true}
        directionalLockEnabled={true}
        keyboardShouldPersistTaps="handled"
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
      >
        {categories.map((category) => {
          const isSelected = category.toLowerCase() === selectedCategory.toLowerCase();

          return (
            <TouchableOpacity
              key={`cat-filter-${category}`}
              activeOpacity={0.75}
              onPress={() => onSelectCategory(category)}
              style={[
                styles.categoryChip,
                isSelected ? styles.categoryChipSelected : styles.categoryChipUnselected
              ]}
              accessibilityRole="button"
              accessibilityState={{ selected: isSelected }}
              accessibilityLabel={`Filter by ${category}`}
            >
              <Text
                style={[
                  styles.categoryText,
                  isSelected ? styles.categoryTextSelected : styles.categoryTextUnselected
                ]}
                numberOfLines={1}
              >
                {category}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginVertical: 8,
    width: '100%'
  },
  scrollContent: {
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center'
  },
  categoryChip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 20,
    marginRight: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center'
  },
  categoryChipSelected: {
    backgroundColor: BRAND_COLORS.charcoal,
    borderColor: BRAND_COLORS.charcoal
  },
  categoryChipUnselected: {
    backgroundColor: '#F9FAFB',
    borderColor: '#E5E7EB'
  },
  categoryText: {
    fontSize: 12,
    fontWeight: '700'
  },
  categoryTextSelected: {
    color: BRAND_COLORS.yellow
  },
  categoryTextUnselected: {
    color: '#4B5563'
  }
});

export default ProductCategoryRail;
