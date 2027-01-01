import React from 'react';
import {
  Dimensions,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ViewStyle
} from 'react-native';
import { BRAND_COLORS } from '../../../design-system/theme/colors';
import { Icon, IconName } from '../../../design-system/components/Navigation/Icon';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const ITEM_WIDTH = Math.max(Math.round(SCREEN_WIDTH / 4.75), 80);

export interface CategoryItem {
  id: string;
  label: string;
  icon: IconName;
  badge?: string;
}

export const JESFI_DEFAULT_CATEGORIES: CategoryItem[] = [
  { id: 'All', label: 'All', icon: 'grid-outline' },
  { id: 'Food', label: 'Food', icon: 'restaurant-outline' },
  { id: 'Grocery', label: 'Grocery', icon: 'basket-outline' },
  { id: 'Vegetables', label: 'Vegetables', icon: 'leaf-outline' },
  { id: 'Fish And Meat', label: 'Fish & Meat', icon: 'fish-outline' },
  { id: 'Fruits', label: 'Fruits', icon: 'nutrition-outline' },
  { id: 'Pharmacy', label: 'Pharmacy', icon: 'medkit-outline' },
  { id: 'Beauty & Fashion', label: 'Beauty & Fashion', icon: 'sparkles-outline' },
  { id: 'Electronics', label: 'Electronics', icon: 'hardware-chip-outline', badge: 'New' },
  { id: 'Furniture', label: 'Furniture', icon: 'bed-outline' },
  { id: 'Gift & Cake', label: 'Gift & Cake', icon: 'gift-outline' },
  { id: 'Others', label: 'Others', icon: 'shapes-outline' }
];

export interface CategoryRailProps {
  selectedCategory?: string;
  onSelectCategory?: (category: string) => void;
  categories?: CategoryItem[];
  style?: ViewStyle;
}

/**
 * Stage 3.3.2A — Horizontal Category Navigation Rail
 * Clean, stylish category rail matching modern quick-commerce UI:
 * - Transparent background (no white circles)
 * - Sharp black/charcoal line icons and bold black active text
 * - Width of the first 5 visible items matches the search bar width exactly
 * - Solid black active indicator bar resting on a thin horizontal support line
 */
export const CategoryRail: React.FC<CategoryRailProps> = ({
  selectedCategory = 'All',
  onSelectCategory,
  categories = JESFI_DEFAULT_CATEGORIES,
  style
}) => {
  return (
    <View style={[styles.container, style]}>
      <ScrollView
        horizontal
        nestedScrollEnabled={true}
        keyboardShouldPersistTaps="handled"
        directionalLockEnabled={true}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
        bounces={true}
        overScrollMode="never"
        scrollEventThrottle={16}
      >
        {categories.map((cat) => {
          const current = (selectedCategory || '').trim().toLowerCase();
          const catId = cat.id.toLowerCase();
          const catLabel = cat.label.toLowerCase();
          const isActive = current === catId || current === catLabel ||
            (cat.id === 'Fish And Meat' && (current === 'meat' || current === 'fish' || current === 'meat & fish')) ||
            (cat.id === 'Vegetables' && (current === 'vegetables' || current === 'fruits & vegetables')) ||
            (cat.id === 'Pharmacy' && (current === 'medicine' || current === 'pharmacy')) ||
            (cat.id === 'Gift & Cake' && (current === 'gift & cake' || current === 'gifts' || current === 'cake'));

          return (
            <TouchableOpacity
              key={cat.id}
              activeOpacity={0.7}
              delayPressIn={50}
              onPress={() => onSelectCategory?.(cat.id)}
              style={styles.categoryItem}
              accessibilityRole="tab"
              accessibilityState={{ selected: isActive }}
              accessibilityLabel={`Category: ${cat.label}`}
            >
              {/* Optional Promotional Badge (e.g. 'New') */}
              {Boolean(cat.badge) && (
                <View style={styles.categoryBadge}>
                  <Text style={styles.categoryBadgeText}>{cat.badge}</Text>
                </View>
              )}

              {/* Clean Icon Container without white background circle */}
              <View
                style={[
                  styles.iconCircle,
                  isActive && styles.iconCircleActive
                ]}
              >
                <Icon
                  name={cat.icon}
                  size={18}
                  color={isActive ? '#111827' : '#374151'}
                />
              </View>

              {/* Category Label (strictly equal font size and single line across all items) */}
              <Text
                style={[
                  styles.categoryLabel,
                  isActive && styles.categoryLabelActive
                ]}
                numberOfLines={1}
              >
                {cat.label}
              </Text>

              {/* Active Indicator Underline Bar — solid black pill resting on support line */}
              <View
                style={[
                  styles.activeIndicator,
                  isActive && styles.activeIndicatorVisible
                ]}
              />
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {/* Thin horizontal support line aligned with search bar width */}
      <View style={styles.supportLine} pointerEvents="none" />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    paddingTop: 8,
    paddingBottom: 0,
    width: '100%',
    position: 'relative'
  },
  scrollContent: {
    alignItems: 'center',
    flexDirection: 'row'
  },
  categoryItem: {
    alignItems: 'center',
    width: ITEM_WIDTH,
    position: 'relative',
    paddingHorizontal: 1
  },
  categoryBadge: {
    position: 'absolute',
    top: -2,
    right: 6,
    backgroundColor: BRAND_COLORS.red,
    borderRadius: 7,
    paddingHorizontal: 3,
    paddingVertical: 0.5,
    zIndex: 5
  },
  categoryBadgeText: {
    color: '#FFFFFF',
    fontSize: 7.5,
    fontWeight: '800'
  },
  iconCircle: {
    width: 26,
    height: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'transparent',
    borderWidth: 0,
    marginBottom: 1
  },
  iconCircleActive: {
    backgroundColor: 'transparent',
    borderColor: 'transparent'
  },
  categoryLabel: {
    fontSize: 9.5,
    fontWeight: '600',
    color: '#4B5563',
    textAlign: 'center',
    marginTop: 0,
    lineHeight: 12,
    paddingHorizontal: 1
  },
  categoryLabelActive: {
    color: '#111827',
    fontWeight: '800'
  },
  activeIndicator: {
    height: 2.5,
    width: 24,
    borderRadius: 1.25,
    backgroundColor: 'transparent',
    marginTop: 3,
    zIndex: 2
  },
  activeIndicatorVisible: {
    backgroundColor: '#111827'
  },
  supportLine: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 1,
    backgroundColor: 'rgba(180, 170, 120, 0.35)',
    zIndex: 1
  }
});

export default CategoryRail;
