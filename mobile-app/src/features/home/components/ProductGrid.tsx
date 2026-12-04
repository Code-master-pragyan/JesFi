import React from 'react';
import {
  StyleSheet,
  View,
  ViewStyle
} from 'react-native';
import { ShopProductItem } from '../../../services/productDiscoveryService';
import { ShopProductCard } from './ShopProductCard';

export interface ProductGridProps {
  products: ShopProductItem[];
  cartQuantities?: Record<string, number>;
  wishlistIds?: string[];
  onAddToCart?: (product: ShopProductItem) => void;
  onIncrement?: (product: ShopProductItem) => void;
  onDecrement?: (product: ShopProductItem) => void;
  onPressProduct?: (product: ShopProductItem) => void;
  onToggleWishlist?: (product: ShopProductItem) => void;
  style?: ViewStyle;
}

/**
 * Stage 3.3.2C — Product Grid
 * Responsive 2-column grid layout presenting shop-scoped product cards.
 */
export const ProductGrid: React.FC<ProductGridProps> = ({
  products = [],
  cartQuantities = {},
  wishlistIds = [],
  onAddToCart,
  onIncrement,
  onDecrement,
  onPressProduct,
  onToggleWishlist,
  style
}) => {
  return (
    <View style={[styles.gridContainer, style]}>
      {products.map((product, idx) => {
        const pId = product.id || product._id || `product-${idx}`;
        const qty = cartQuantities[pId] || 0;
        const isWishlisted = wishlistIds.includes(String(pId));

        return (
          <View key={pId} style={styles.gridItem}>
            <ShopProductCard
              product={product}
              quantityInCart={qty}
              isWishlisted={isWishlisted}
              onAddToCart={onAddToCart}
              onIncrement={onIncrement}
              onDecrement={onDecrement}
              onPress={onPressProduct}
              onToggleWishlist={onToggleWishlist}
            />
          </View>
        );
      })}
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
  gridItem: {
    width: '48%'
  }
});

export default ProductGrid;
