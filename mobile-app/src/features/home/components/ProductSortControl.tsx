import React from 'react';
import {
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ViewStyle
} from 'react-native';
import { BRAND_COLORS } from '../../../design-system/theme/colors';
import { Icon } from '../../../design-system/components/Navigation/Icon';
import { ProductSortOption } from '../../../services/productDiscoveryService';

export interface ProductSortControlProps {
  currentSort: ProductSortOption;
  onSelectSort: (sort: ProductSortOption) => void;
  style?: ViewStyle;
}

const SORT_OPTIONS: { id: ProductSortOption; label: string; icon: string }[] = [
  { id: 'name_asc', label: 'Recommended', icon: 'sparkles-outline' },
  { id: 'price_asc', label: 'Price: Low to High', icon: 'trending-up-outline' },
  { id: 'price_desc', label: 'Price: High to Low', icon: 'trending-down-outline' }
];

/**
 * Stage 3.3.2C — Product Sort Control
 * Provides quick sorting chips preserving the selected shop boundary.
 */
export const ProductSortControl: React.FC<ProductSortControlProps> = ({
  currentSort = 'name_asc',
  onSelectSort,
  style
}) => {
  return (
    <View style={[styles.container, style]}>
      {SORT_OPTIONS.map(opt => {
        const isSelected = opt.id === currentSort;

        return (
          <TouchableOpacity
            key={`sort-${opt.id}`}
            activeOpacity={0.75}
            onPress={() => onSelectSort(opt.id)}
            style={[
              styles.sortChip,
              isSelected ? styles.sortChipActive : styles.sortChipInactive
            ]}
            accessibilityRole="button"
            accessibilityState={{ selected: isSelected }}
            accessibilityLabel={`Sort by ${opt.label}`}
          >
            <Icon
              name={opt.icon as any}
              size={12}
              color={isSelected ? BRAND_COLORS.charcoal : '#6B7280'}
              style={{ marginRight: 4 }}
            />
            <Text
              style={[
                styles.sortText,
                isSelected ? styles.sortTextActive : styles.sortTextInactive
              ]}
            >
              {opt.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 16,
    marginBottom: 10,
    gap: 6
  },
  sortChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1
  },
  sortChipActive: {
    backgroundColor: '#FFFBEA', // Soft yellow brand tint
    borderColor: '#FDE68A'
  },
  sortChipInactive: {
    backgroundColor: '#FFFFFF',
    borderColor: '#E5E7EB'
  },
  sortText: {
    fontSize: 11,
    fontWeight: '600'
  },
  sortTextActive: {
    color: BRAND_COLORS.charcoal,
    fontWeight: '700'
  },
  sortTextInactive: {
    color: '#6B7280'
  }
});

export default ProductSortControl;
