import React, { useState, useEffect, useRef } from 'react';
import {
  Platform,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  View
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AddressHeader } from './components/AddressHeader';
import { HomeSearchBar } from './components/HomeSearchBar';
import { CategoryRail, JESFI_DEFAULT_CATEGORIES } from './components/CategoryRail';
import { WelcomeHeading } from './components/WelcomeHeading';
import { HomepageShowcaseBanner } from './components/HomepageShowcaseBanner';
import { PopularCategoriesShowcase } from './components/PopularCategoriesShowcase';
import { HomePullRefreshLoader } from './components/HomePullRefreshLoader';
import { HomeScreenSlipBanner } from './components/HomeScreenSlipBanner';
import { ProductSectionFoundation, ProductItemData } from './components/ProductSectionFoundation';
import { HomeContinuousProductFeedRef } from './components/HomeContinuousProductFeed';
import { HomeBottomNavigation, HomeNavTab } from './components/HomeBottomNavigation';
import { LocationPickerModal } from './components/LocationPickerModal';
import { ShopItemData } from '../../services/shopDiscoveryService';
import { AddressItem } from '../../services/checkoutService';
import { FloatingCartBar } from '../cart/components/FloatingCartBar';
import { CartShopContext } from '../../services/cartStorageService';
import { showcaseBannerService, ShowcaseBannerData } from '../../services/showcaseBannerService';

// Authoritative Background Color (pale yellow #FFF5B8)
export const FIXED_BACKGROUND_COLOR = '#FFF5B8';

export interface HomeScreenProps {
  locationLabel?: string;
  locationAddress?: string;
  deliveryEstimate?: string;
  deliveryDistance?: string;
  nearestTownName?: string;
  nearestTownDistanceKm?: number;
  walletBalance?: string | number;
  selectedCategory?: string;
  onSelectCategory?: (category: string) => void;
  products?: ProductItemData[];
  cartCount?: number;
  unreadNotificationCount?: number;
  onNotificationPress?: () => void;
  activeTab?: HomeNavTab;
  onTabChange?: (tab: HomeNavTab) => void;
  onSelectAddress?: () => void;
  savedAddresses?: AddressItem[];
  selectedAddressId?: string | null;
  onSelectSavedAddress?: (address: AddressItem) => void;
  onUseCurrentLocation?: () => Promise<void> | void;
  isLocating?: boolean;
  onManageAddresses?: () => void;
  onWalletPress?: () => void;
  onProfilePress?: () => void;
  onSearchPress?: () => void;
  onSearchChange?: (query: string) => void;
  onAddToCart?: (product: ProductItemData) => void;
  onProductPress?: (product: ProductItemData) => void;
  onSelectOffer?: (offerId: string) => void;
  // Stage 3.3.2B: Distance-Aware Nearby Shops Discovery Props
  coords?: { lat: number; lng: number } | null;
  townId?: string;
  isLocationPermissionDenied?: boolean;
  shops?: ShopItemData[];
  onSelectShop?: (shop: ShopItemData) => void;
  onSeeAllShops?: () => void;
  onSelectLocation?: () => void;
  // Stage 3.3.2C & 3.3.2D: Shop-Scoped Product Discovery & Cart Props
  selectedShop?: ShopItemData | null;
  cartQuantities?: Record<string, number>;
  cartSubtotal?: number;
  cartShop?: CartShopContext | null;
  cartItems?: any[];
  onIncrement?: (product: any) => void;
  onDecrement?: (product: any) => void;
  onChangeShop?: () => void;
  onViewCart?: () => void;
  onOpenShoppingSlip?: () => void;
  onViewMySlips?: () => void;
  showSlipBanner?: boolean;
  wishlistIds?: string[];
  onToggleWishlist?: (product: any) => void;
  // Dynamic Homepage Showcase Banner Props
  showcaseBanner?: ShowcaseBannerData | null;
  onShowcaseBannerPress?: (banner: ShowcaseBannerData) => void;
  onOpenPopularCategory?: (categoryId: string) => void;
  // Stage 3.3.2A: Pull-to-Refresh Indicator & Action
  onRefresh?: () => void | Promise<void>;
  isVisible?: boolean;
}

/**
 * Stage 3.3.2A — JesFi Customer Home Screen Visual Foundation
 * 
 * Implements a strict two-layer architecture:
 * - Layer 1: Fixed, stationary pale-yellow background layer (#FFF5B8) that does not scroll
 *   and does not intercept gestures (pointerEvents="none").
 * - Layer 2: Foreground scrollable content containing the Header, Search Bar, Category Rail,
 *   Welcome Heading, Red Offers for You section, and White Product Content Area.
 * - Layer 3: Safe-area-aware Bottom Navigation Foundation.
 */
export const HomeScreen: React.FC<HomeScreenProps> = ({
  locationLabel = 'Your Location',
  locationAddress = 'Select delivery address',
  deliveryEstimate = '15 minutes',
  deliveryDistance = 'Delivery estimate',
  nearestTownName = '',
  nearestTownDistanceKm,
  walletBalance = '0',
  selectedCategory = 'All',
  onSelectCategory,
  products = [],
  cartCount = 0,
  unreadNotificationCount = 0,
  onNotificationPress,
  activeTab = 'home',
  onTabChange,
  onSelectAddress,
  savedAddresses = [],
  selectedAddressId,
  onSelectSavedAddress,
  onUseCurrentLocation,
  isLocating = false,
  onManageAddresses,
  onWalletPress,
  onProfilePress,
  onSearchPress,
  onSearchChange,
  onAddToCart,
  onProductPress,
  onSelectOffer,
  coords,
  townId,
  isLocationPermissionDenied,
  shops,
  onSelectShop,
  onSeeAllShops,
  onSelectLocation,
  selectedShop,
  cartQuantities = {},
  cartSubtotal = 0,
  cartShop,
  cartItems = [],
  onIncrement,
  onDecrement,
  onChangeShop,
  onViewCart,
  onOpenShoppingSlip,
  onViewMySlips,
  showSlipBanner = false,
  wishlistIds = [],
  onToggleWishlist,
  showcaseBanner,
  onShowcaseBannerPress,
  onOpenPopularCategory,
  onRefresh,
  isVisible = true
}) => {
  const insets = useSafeAreaInsets();
  const topInset = Math.max(insets.top, Platform.OS === 'android' ? (StatusBar.currentHeight || 24) : 0);
  const [internalCategory, setInternalCategory] = useState(selectedCategory);
  const [internalSelectedShop, setInternalSelectedShop] = useState<ShopItemData | null>(selectedShop || null);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeShowcaseBanners, setActiveShowcaseBanners] = useState<ShowcaseBannerData[]>(
    showcaseBanner ? [showcaseBanner] : []
  );

  // Dynamic measurement of header and sticky categories for exact category line offset
  const [headerHeight, setHeaderHeight] = useState(94);
  const [stickyHeight, setStickyHeight] = useState(124);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isLocationModalVisible, setIsLocationModalVisible] = useState(false);
  const feedRef = useRef<HomeContinuousProductFeedRef>(null);
  const scrollRef = useRef<ScrollView>(null);
  const lastScrollYRef = useRef<number>(0);
  const wasVisibleRef = useRef<boolean>(isVisible);

  useEffect(() => {
    if (isVisible && !wasVisibleRef.current && lastScrollYRef.current > 0) {
      const targetY = lastScrollYRef.current;
      requestAnimationFrame(() => {
        scrollRef.current?.scrollTo({ y: targetY, animated: false });
      });
    }
    wasVisibleRef.current = isVisible;
  }, [isVisible]);

  // Position the Android pull-to-refresh spinner strictly below the category line
  const categoryLineOffset = headerHeight + stickyHeight - 30;

  const triggerRefresh = async () => {
    if (isRefreshing) return;
    setIsRefreshing(true);
    try {
      const [freshBanners] = await Promise.all([
        showcaseBannerService.fetchActiveBanners(true),
        feedRef.current?.refreshFeed(),
        onRefresh ? Promise.resolve(onRefresh()) : Promise.resolve()
      ]);
      setActiveShowcaseBanners(freshBanners);
    } catch (error) {
      console.warn('Failed to refresh home screen content:', error);
    } finally {
      setTimeout(() => {
        setIsRefreshing(false);
      }, 500);
    }
  };

  useEffect(() => {
    if (showcaseBanner !== undefined) {
      setActiveShowcaseBanners(showcaseBanner ? [showcaseBanner] : []);
      return;
    }
    let isMounted = true;
    showcaseBannerService.fetchActiveBanners()
      .then((list) => {
        if (isMounted) setActiveShowcaseBanners(list);
      })
      .catch(() => {});
    return () => {
      isMounted = false;
    };
  }, [showcaseBanner]);

  useEffect(() => {
    if (selectedShop !== undefined) {
      setInternalSelectedShop(selectedShop);
    }
  }, [selectedShop]);

  const currentCategory = onSelectCategory ? selectedCategory : internalCategory;
  const currentSelectedShop = selectedShop !== undefined ? selectedShop : internalSelectedShop;

  const handleCategorySelect = (catId: string) => {
    setInternalCategory(catId);
    onSelectCategory?.(catId);
  };

  const handleSelectShop = (shop: ShopItemData) => {
    setInternalSelectedShop(shop);
    onSelectShop?.(shop);
  };

  const handleSearchTextChange = (text: string) => {
    setSearchQuery(text);
    onSearchChange?.(text);
  };

  return (
    <View style={styles.rootContainer}>
      <StatusBar
        barStyle="dark-content"
        backgroundColor="transparent"
        translucent
      />

      {/* 
        ========================================================================
        LAYER 1: CLEAN FIXED BACKGROUND LAYER (PURE WHITE)
        Zero clutter, seamless, solid white base.
        ========================================================================
      */}
      <View
        style={[
          styles.fixedBackgroundLayer,
          { backgroundColor: FIXED_BACKGROUND_COLOR }
        ]}
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      />

      {/* 
        ========================================================================
        TOP YELLOW UNDERLAY (BEHIND SCROLLVIEW)
        Ensures the entire top region is always authoritative vibrant yellow
        #FFE600. Completely eliminates any white gap or horizontal line artifact
        at the top-most edge of the display when scrolling down and up.
        ========================================================================
      */}
      <View
        style={styles.topYellowUnderlay}
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      />

      {/* 
        ========================================================================
        TOP STATUS BAR SHIELD (VIBRANT YELLOW)
        Protects the status bar icons and selfie camera cutout.
        Provides a seamless, continuous yellow surface matching the header below,
        while ensuring the sticky search bar docks naturally below the camera!
        ========================================================================
      */}
      <View
        style={[
          styles.statusBarShield,
          { height: topInset }
        ]}
        pointerEvents="none"
      />

      {/* 
        ========================================================================
        LAYER 2: FOREGROUND SCROLLABLE CONTENT
        Flows smoothly as a single connected layer from right below the status bar.
        Search bar and Categories stick cleanly below the selfie camera when scrolling down!
        ========================================================================
      */}
      <ScrollView
        ref={scrollRef}
        style={styles.foregroundScrollView}
        contentContainerStyle={styles.scrollContent}
        stickyHeaderIndices={[1]}
        nestedScrollEnabled={true}
        keyboardShouldPersistTaps="handled"
        directionalLockEnabled={true}
        showsVerticalScrollIndicator={false}
        onScroll={({ nativeEvent }) => {
          const { layoutMeasurement, contentOffset, contentSize } = nativeEvent;
          if (isVisible && contentOffset && Number.isFinite(contentOffset.y)) {
            lastScrollYRef.current = contentOffset.y;
          }
          const isCloseToEnd = layoutMeasurement.height + contentOffset.y >= contentSize.height - 350;
          if (isCloseToEnd) {
            feedRef.current?.loadNextPage();
          }
        }}
        scrollEventThrottle={32}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={triggerRefresh}
            colors={['#171717']}
            progressBackgroundColor="#FFFFFF"
            progressViewOffset={Platform.OS === 'android' ? Math.max(160, categoryLineOffset) : undefined}
            tintColor="#171717"
          />
        }
      >
        {/* Child 0: Seamless Location-Aware Home Header in vibrant yellow */}
        <View
          style={styles.headerTopWrapper}
          onLayout={(e) => {
            const h = Math.round(e.nativeEvent.layout.height);
            if (h > 40 && h !== headerHeight) {
              setHeaderHeight(h);
            }
          }}
        >
          <LinearGradient
            colors={['#FFE600', '#FFE600', '#FFE600', '#FFE600']}
            style={StyleSheet.absoluteFillObject}
            pointerEvents="none"
          />
          <AddressHeader
            locationLabel={locationLabel}
            locationAddress={locationAddress}
            deliveryTimeEstimate={deliveryEstimate}
            deliveryDistance={deliveryDistance}
            nearestTownName={nearestTownName}
            nearestTownDistanceKm={nearestTownDistanceKm}
            walletBalance={walletBalance}
            unreadNotificationCount={unreadNotificationCount}
            onSelectAddress={() => {
              if (onSelectAddress) {
                onSelectAddress();
              } else {
                setIsLocationModalVisible(true);
              }
            }}
            onWalletPress={onWalletPress}
            onNotificationPress={onNotificationPress}
            onProfilePress={onProfilePress}
          />
        </View>

        {/* Child 1: Sticky Search Bar & Category Navigation Rail */}
        <View
          style={styles.stickyHeaderContainer}
          onLayout={(e) => {
            const h = Math.round(e.nativeEvent.layout.height);
            if (h > 40 && h !== stickyHeight) {
              setStickyHeight(h);
            }
          }}
        >
          {/* Beautiful smooth yellow-to-white gradient:
              - Starts vibrant yellow #FFE600 at the top of the search bar (seamless with header)
              - Transitions smoothly from the top of the search bar down across the search bar and categories
              - Reaches pure white #FFFFFF exactly at the category horizontal line */}
          <LinearGradient
            colors={[
              '#ffe600ff', // Vibrant yellow at top of search bar, seamless with header
              '#FFEB3B', // Soft bright yellow across upper search bar
              '#FFF176', // Light sunny yellow across lower search bar
              '#FFF9A6', // Soft warm cream yellow transitioning into categories
              '#FFFDE4', // Delicate near-white cream behind categories
              '#FFFFFF'  // Pure crisp white at category horizontal line
            ]}
            locations={[0, 0.18, 0.37, 0.55, 0.70, 1.0]}
            style={StyleSheet.absoluteFillObject}
            pointerEvents="none"
          />

          <HomeSearchBar
            value={searchQuery}
            onChangeText={handleSearchTextChange}
            onPress={onSearchPress}
            placeholder="Search groceries"
            isVisible={isVisible}
          />

          <CategoryRail
            selectedCategory={currentCategory}
            onSelectCategory={handleCategorySelect}
            categories={JESFI_DEFAULT_CATEGORIES}
          />

          {/* Premium Blurry Gradient Feathering Edge — softens the boundary when content scrolls underneath */}
          <LinearGradient
            colors={[
              '#FFFFFF',
              'rgba(255, 255, 255, 0.95)',
              'rgba(255, 255, 255, 0.75)',
              'rgba(255, 255, 255, 0.45)',
              'rgba(255, 255, 255, 0.15)',
              'rgba(255, 255, 255, 0)'
            ]}
            locations={[0, 0.18, 0.40, 0.60, 0.80, 1]}
            style={styles.stickyBlurEdge}
            pointerEvents="none"
          />
        </View>

        {/* Dynamic Pull-to-Refresh Indicator (held immediately below the category rail horizontal line and above the banner) */}
        <HomePullRefreshLoader
          isRefreshing={isRefreshing}
        />

        {/* Dynamic Full-Width Homepage Showcase Carousel */}
        <HomepageShowcaseBanner
          banners={activeShowcaseBanners}
          onPress={onShowcaseBannerPress}
          isVisible={isVisible}
        />

        {/* Connected Popular Categories Showcase Block (Top Yellow Curve -> Bottom White Gradient) */}
        <PopularCategoriesShowcase
          hasBannerAbove={activeShowcaseBanners.length > 0}
          onSelectCategory={(catId) => {
            if (onOpenPopularCategory) {
              onOpenPopularCategory(catId);
            } else {
              handleCategorySelect(catId);
            }
          }}
        />

        {/* Child 3.5: Handwritten Shopping Slip Entry Banner (moved to Profile screen per user request; non-rendered on Home by default) */}
        {showSlipBanner && (
          <HomeScreenSlipBanner
            onPressUpload={() => onOpenShoppingSlip?.()}
            onPressMySlips={onViewMySlips}
          />
        )}

        {/* Child 4: Professional White Product Discovery Content Area */}
        <ProductSectionFoundation
          style={styles.productFoundationSeamless}
          onAddToCart={onAddToCart}
          onIncrement={onIncrement}
          onDecrement={onDecrement}
          onPressProduct={onProductPress}
          townId={townId}
          coords={coords}
          locationAddress={locationAddress}
          isLocationPermissionDenied={isLocationPermissionDenied}
          shops={shops}
          selectedShop={currentSelectedShop}
          selectedCategory={currentCategory}
          feedRef={feedRef}
          cartQuantities={cartQuantities}
          wishlistIds={wishlistIds}
          onToggleWishlist={onToggleWishlist}
          onSelectShop={handleSelectShop}
          onSeeAllShops={onSeeAllShops}
          onSelectLocation={onSelectLocation || onSelectAddress}
          onChangeShop={onChangeShop}
        />
      </ScrollView>

      {/* 
        ========================================================================
        FLOATING CART BAR
        Renders above the bottom navigation when cartCount > 0.
        ========================================================================
      */}
      {cartCount > 0 && (
        <FloatingCartBar
          cartCount={cartCount}
          subtotal={cartSubtotal}
          shop={cartShop || (currentSelectedShop ? { id: currentSelectedShop.id, name: currentSelectedShop.name, category: currentSelectedShop.category } : null)}
          cartItems={cartItems}
          onViewCart={onViewCart || (() => onTabChange?.('cart'))}
          style={{ bottom: Math.max(insets.bottom, 10) + 78 }}
        />
      )}

      {/* 
        ========================================================================
        LAYER 3: BOTTOM NAVIGATION FOUNDATION
        Docked at bottom respecting device safe area insets.
        ========================================================================
      */}
      <HomeBottomNavigation
        activeTab={activeTab}
        onTabChange={onTabChange}
        cartCount={cartCount}
      />

      {/* Dynamic Delivery Location Dropdown & GPS Picker Modal */}
      <LocationPickerModal
        visible={isLocationModalVisible}
        onClose={() => setIsLocationModalVisible(false)}
        savedAddresses={savedAddresses}
        selectedAddressId={selectedAddressId}
        currentAddressText={locationAddress}
        currentCoords={coords}
        onSelectSavedAddress={(addr) => {
          setIsLocationModalVisible(false);
          onSelectSavedAddress?.(addr);
        }}
        onUseCurrentLocation={async () => {
          if (onUseCurrentLocation) {
            await onUseCurrentLocation();
          }
          setIsLocationModalVisible(false);
        }}
        isLocating={isLocating}
        onManageAddresses={() => {
          setIsLocationModalVisible(false);
          onManageAddresses?.();
        }}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  rootContainer: {
    flex: 1,
    backgroundColor: FIXED_BACKGROUND_COLOR,
    position: 'relative'
  },
  fixedBackgroundLayer: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 0
  },
  topYellowUnderlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 180,
    backgroundColor: '#FFE600',
    zIndex: 0
  },
  statusBarShield: {
    width: '100%',
    backgroundColor: '#FFE600',
    zIndex: 20
  },
  foregroundScrollView: {
    flex: 1,
    zIndex: 1
  },
  headerTopWrapper: {
    width: '100%',
    position: 'relative',
    paddingTop: 4
  },
  stickyHeaderContainer: {
    width: '100%',
    zIndex: 10,
    position: 'relative'
  },
  stickyBlurEdge: {
    position: 'absolute',
    bottom: -22,
    left: 0,
    right: 0,
    height: 22,
    zIndex: 15
  },
  scrollContent: {
    flexGrow: 1
  },
  productFoundationSeamless: {
    borderTopLeftRadius: 0,
    borderTopRightRadius: 0,
    paddingTop: 4
  }
});

export default HomeScreen;
