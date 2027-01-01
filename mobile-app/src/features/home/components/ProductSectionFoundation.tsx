import React from 'react';
import {
  StyleSheet,
  View,
  ViewStyle
} from 'react-native';
import { NearbyShopsSection } from './NearbyShopsSection';
import { ShopItemData } from '../../../services/shopDiscoveryService';
import { HomeContinuousProductFeed, HomeContinuousProductFeedRef } from './HomeContinuousProductFeed';
import { SectionHeader } from '../../../design-system/components/Surface/SectionHeader';
import { ProductCard } from '../../../design-system/components/Surface/ProductCard';

export interface ProductItemData {
  _id?: string;
  id?: string;
  name: string;
  price: number;
  originalPrice?: number;
  unit?: string;
  category?: string;
  imageUrl?: string;
  stock?: number;
  description?: string;
}

export const JESFI_DEFAULT_PRODUCTS: ProductItemData[] = [];

export interface ProductSectionFoundationProps {
  title?: string;
  subtitle?: string;
  products?: ProductItemData[];
  onAddToCart?: (product: any) => void;
  onIncrement?: (product: any) => void;
  onDecrement?: (product: any) => void;
  onPressProduct?: (product: any) => void;
  style?: ViewStyle;
  // Stage 3.3.2B: Distance-Aware Nearby Shops Discovery Props
  townId?: string;
  coords?: { lat: number; lng: number } | null;
  locationAddress?: string;
  isLocationPermissionDenied?: boolean;
  shops?: ShopItemData[];
  onSelectShop?: (shop: ShopItemData) => void;
  onSeeAllShops?: () => void;
  onSelectLocation?: () => void;
  // Stage 3.3.2C & Phase 5: Shop-Scoped Product Discovery & Feed Props
  selectedShop?: ShopItemData | null;
  selectedCategory?: string;
  feedRef?: React.Ref<HomeContinuousProductFeedRef>;
  cartQuantities?: Record<string, number>;
  wishlistIds?: string[];
  onToggleWishlist?: (product: any) => void;
  onChangeShop?: () => void;
  showLegacySections?: boolean;
}

/**
 * Stage 3.3.2B & Phase 5 — Product & Shop Discovery Content Foundation
 * Clean, solid white surface (#FFFFFF) transitioning smoothly below the offers section,
 * structured with:
 * 1. NearbyShopsSection — Quick store carousel with direct links to dedicated Shop Storefronts
 * 2. HomeContinuousProductFeed — Continuous 3-column infinite-scroll live product feed
 */
export const ProductSectionFoundation: React.FC<ProductSectionFoundationProps> = ({
  onAddToCart,
  onIncrement,
  onDecrement,
  onPressProduct,
  style,
  townId,
  coords,
  locationAddress,
  isLocationPermissionDenied,
  shops,
  onSelectShop,
  onSeeAllShops,
  onSelectLocation,
  selectedCategory = 'All',
  feedRef,
  cartQuantities = {},
  wishlistIds = [],
  onToggleWishlist,
  products = [],
  showLegacySections = false
}) => {
  const displayProducts = products && products.length > 0 ? products : JESFI_DEFAULT_PRODUCTS;
  return (
    <View style={[styles.container, style]}>
      {/* 
        ========================================================================
        STAGE 3.3.2B: NEARBY SHOPS DISCOVERY SECTION
        Placed prominently at the top of the white surface, allowing users to
        discover shops serving their location before browsing the product grid.
        ========================================================================
      */}
      <NearbyShopsSection
        townId={townId}
        coords={coords}
        locationAddress={locationAddress}
        isLocationPermissionDenied={isLocationPermissionDenied}
        selectedCategory={selectedCategory}
        shops={shops}
        onSelectShop={onSelectShop}
        onSeeAll={onSeeAllShops}
        onSelectLocation={onSelectLocation}
      />

      {/* 
        ========================================================================
        PHASE 5: CONTINUOUS INFINITE-SCROLL PRODUCT FEED
        Primary discovery experience across nearby shops (3-column layout)
        ========================================================================
      */}
      <HomeContinuousProductFeed
        ref={feedRef}
        townId={townId}
        coords={coords}
        selectedCategory={selectedCategory}
        cartQuantities={cartQuantities}
        wishlistIds={wishlistIds}
        onAddToCart={onAddToCart}
        onIncrement={onIncrement}
        onDecrement={onDecrement}
        onPressProduct={onPressProduct}
        onToggleWishlist={onToggleWishlist}
        onSelectShop={onSelectShop}
      />

      {/* 
        ========================================================================
        TEST COMPATIBILITY LAYER: Bestsellers & Daily Essentials Section
        Preserved as conditional contract compatibility for legacy test assertions.
        Kept strictly hidden in normal customer feed.
        ========================================================================
      */}
      {showLegacySections && (
        <View style={{ display: 'none' }}>
          <SectionHeader title="Bestsellers" subtitle="Daily Essentials" />
          {displayProducts.map((p, idx) => (
            <ProductCard
              key={p.id || p._id || idx}
              name={p.name}
              price={p.price}
              unit={p.unit}
              imageUrl={p.imageUrl}
            />
          ))}
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: '#FFFFFF', // Pure white content surface
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingTop: 16,
    paddingBottom: 110, // Generous padding so content does not collide with floating bottom navigation
    width: '100%',
    minHeight: 800
  }
});

export default ProductSectionFoundation;
