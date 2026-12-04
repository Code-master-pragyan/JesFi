import React, { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Dimensions,
  Easing,
  Image,
  Platform,
  StyleSheet,
  View
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

// Pure white cube background as requested
export const CUBE_BG_COLOR = '#FFFFFF';

/**
 * Authoritative user-supplied product imagery for onboarding login cubes
 * Stored locally at mobile-app/assets/products/onboarding/
 */
export const ONBOARDING_PRODUCT_ASSETS = {
  onion: require('../../../../assets/products/onboarding/onion.jpg'),
  mustardOil: require('../../../../assets/products/onboarding/276756_16-fortune-fortune-premium-kachi-ghani-pure-mustard-oil.png'),
  mustardOilJpg: require('../../../../assets/products/onboarding/276756_16-fortune-fortune-premium-kachi-ghani-pure-mustard-oil.jpg'),
  rice: require('../../../../assets/products/onboarding/images.jpg'),
  dragonFruit: require('../../../../assets/products/onboarding/images (1).jpg'),
  potato: require('../../../../assets/products/onboarding/22641-3-potato.png'),
  meat: require('../../../../assets/products/onboarding/meat-weight-skinless-with-parts-_1_-_1_.webp'),
  apple: require('../../../../assets/products/onboarding/apple.png'),
  surfExcel: require('../../../../assets/products/onboarding/surf-excel.jpg'),
  goodDay: require('../../../../assets/products/onboarding/good-day-cookies.jpg'),
  smartTv: require('../../../../assets/products/onboarding/smart-tv.jpg'),
  airConditioner: require('../../../../assets/products/onboarding/air-conditioner.jpg'),
  capsules: require('../../../../assets/products/onboarding/capsules.jpg'),
  armchair: require('../../../../assets/products/onboarding/armchair.jpg')
};

interface ProductItem {
  id: string;
  source: any;
  imgStyle: any;
  label: string;
}

// Responsive scale factor based on standard mobile width 390
const scale = Math.min(Math.max(SCREEN_WIDTH / 390, 0.9), 1.15);

// ============================================================================
// ADJUSTABLE CUBE SHAPE & TILT CONTROLS
// ============================================================================
export const CUBE_SIZE = Math.round(102 * scale);
export const GAP = Math.round(14 * scale);
export const ROW_GAP = Math.round(12 * scale);

// Controls how rounded/curved the 4 sides are
export const CUBE_RADIUS = Math.round(22 * scale);

// Perfectly straight cubes (0deg)
export const CUBE_TILT = '0deg';

/**
 * Single horizontally-scrolling carousel row moving smoothly from right to left
 */
const CarouselRow: React.FC<{
  products: ProductItem[];
  duration: number;
  reduceMotion: boolean;
}> = ({ products, duration, reduceMotion }) => {
  const animatedValue = useRef(new Animated.Value(0)).current;
  const cycleWidth = (CUBE_SIZE + GAP) * products.length;

  useEffect(() => {
    if (reduceMotion) {
      animatedValue.setValue(0);
      return;
    }

    const animation = Animated.loop(
      Animated.timing(animatedValue, {
        toValue: -cycleWidth,
        duration,
        easing: Easing.linear,
        useNativeDriver: true
      })
    );

    animation.start();

    return () => animation.stop();
  }, [animatedValue, cycleWidth, duration, reduceMotion]);

  // Repeat items 3 times for a seamless, continuous right-to-left marquee loop
  const displayItems = [...products, ...products, ...products];

  return (
    <View style={[styles.rowWrapper, { marginBottom: ROW_GAP }]}>
      <Animated.View
        style={[
          styles.rowContent,
          {
            transform: [{ translateX: reduceMotion ? 0 : animatedValue }]
          }
        ]}
      >
        {displayItems.map((item, idx) => (
          <View
            key={`${item.id}-${idx}`}
            style={[
              styles.cube,
              {
                width: CUBE_SIZE,
                height: CUBE_SIZE,
                borderRadius: CUBE_RADIUS,
                marginRight: GAP
              }
            ]}
          >
            <Image
              source={item.source}
              style={item.imgStyle}
              resizeMode="contain"
              accessibilityLabel={item.label}
            />
          </View>
        ))}
      </Animated.View>
    </View>
  );
};

export const GroceryCollage: React.FC = () => {
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then(enabled => {
        if (mounted) setReduceMotion(enabled);
      })
      .catch(() => { });

    const sub = AccessibilityInfo.addEventListener(
      'reduceMotionChanged',
      enabled => {
        if (mounted) setReduceMotion(enabled);
      }
    );

    return () => {
      mounted = false;
      sub?.remove?.();
    };
  }, []);

  const allProducts: Record<string, ProductItem> = {
    onion: { id: 'onion', source: ONBOARDING_PRODUCT_ASSETS.onion, imgStyle: styles.imgOnion, label: 'Fresh Onions' },
    mustard: { id: 'mustard', source: ONBOARDING_PRODUCT_ASSETS.mustardOil, imgStyle: styles.imgMustard, label: 'Pure Mustard Oil' },
    rice: { id: 'rice', source: ONBOARDING_PRODUCT_ASSETS.rice, imgStyle: styles.imgRice, label: 'Basmati Rice' },
    dragon: { id: 'dragon', source: ONBOARDING_PRODUCT_ASSETS.dragonFruit, imgStyle: styles.imgDragon, label: 'Dragon Fruit' },
    potato: { id: 'potato', source: ONBOARDING_PRODUCT_ASSETS.potato, imgStyle: styles.imgPotato, label: 'Fresh Potatoes' },
    meat: { id: 'meat', source: ONBOARDING_PRODUCT_ASSETS.meat, imgStyle: styles.imgMeat, label: 'Fresh Meat' },
    apple: { id: 'apple', source: ONBOARDING_PRODUCT_ASSETS.apple, imgStyle: styles.imgApple, label: 'Fresh Red Apple' },
    surfExcel: { id: 'surfExcel', source: ONBOARDING_PRODUCT_ASSETS.surfExcel, imgStyle: styles.imgSurfExcel, label: 'Surf Excel Detergent' },
    goodDay: { id: 'goodDay', source: ONBOARDING_PRODUCT_ASSETS.goodDay, imgStyle: styles.imgGoodDay, label: 'Good Day Cookies' },
    smartTv: { id: 'smartTv', source: ONBOARDING_PRODUCT_ASSETS.smartTv, imgStyle: styles.imgSmartTv, label: 'Smart TV' },
    airConditioner: { id: 'airConditioner', source: ONBOARDING_PRODUCT_ASSETS.airConditioner, imgStyle: styles.imgAirConditioner, label: 'Air Conditioner' },
    capsules: { id: 'capsules', source: ONBOARDING_PRODUCT_ASSETS.capsules, imgStyle: styles.imgCapsules, label: 'Medicine Capsules' },
    armchair: { id: 'armchair', source: ONBOARDING_PRODUCT_ASSETS.armchair, imgStyle: styles.imgArmchair, label: 'Living Room Armchair' }
  };

  // 4 rows combining original groceries + new categories with reduced duplicates across each row
  const row1 = [
    allProducts.apple,
    allProducts.mustard,
    allProducts.goodDay,
    allProducts.dragon,
    allProducts.airConditioner,
    allProducts.onion,
    allProducts.smartTv
  ];

  const row2 = [
    allProducts.surfExcel,
    allProducts.potato,
    allProducts.capsules,
    allProducts.meat,
    allProducts.apple,
    allProducts.rice,
    allProducts.armchair
  ];

  const row3 = [
    allProducts.smartTv,
    allProducts.rice,
    allProducts.armchair,
    allProducts.goodDay,
    allProducts.onion,
    allProducts.capsules,
    allProducts.potato
  ];

  const row4 = [
    allProducts.airConditioner,
    allProducts.dragon,
    allProducts.surfExcel,
    allProducts.meat,
    allProducts.mustard,
    allProducts.apple,
    allProducts.rice
  ];

  const containerHeight = CUBE_SIZE * 4 + ROW_GAP * 3 + Math.round(36 * scale);

  return (
    <View style={[styles.container, { height: containerHeight }]}>
      {/* Row 1 */}
      <CarouselRow products={row1} duration={24000} reduceMotion={reduceMotion} />

      {/* Row 2 */}
      <CarouselRow products={row2} duration={28000} reduceMotion={reduceMotion} />

      {/* Row 3 */}
      <CarouselRow products={row3} duration={22000} reduceMotion={reduceMotion} />

      {/* Row 4 (Enters the bottom section and fades into white) */}
      <CarouselRow products={row4} duration={26000} reduceMotion={reduceMotion} />

      {/* 
        Smooth upward frosted white gradient overlay covering Row 4.
        Gives the authentic glassmorphism / blurred transition feel where
        cubes enter and smoothly dive beneath the bottom white section.
      */}
      <LinearGradient
        colors={[
          'rgba(255, 255, 255, 0)',
          'rgba(255, 255, 255, 0.08)',
          'rgba(255, 255, 255, 0.28)',
          'rgba(255, 255, 255, 0.58)',
          'rgba(255, 255, 255, 0.85)',
          'rgba(255, 255, 255, 0.97)',
          '#FFFFFF'
        ]}
        locations={[0, 0.18, 0.38, 0.58, 0.78, 0.92, 1.0]}
        style={[styles.bottomFadeOverlay, { height: Math.round(155 * scale) }]}
        pointerEvents="none"
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    width: '100%',
    overflow: 'hidden',
    position: 'relative'
  },
  rowWrapper: {
    width: '100%',
    overflow: 'hidden'
  },
  rowContent: {
    flexDirection: 'row',
    alignItems: 'center'
  },
  cube: {
    backgroundColor: CUBE_BG_COLOR, // Pure white
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(0, 0, 0, 0.04)',
    overflow: 'hidden',
    ...Platform.select({
      ios: {
        shadowColor: '#000000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.07,
        shadowRadius: 5
      },
      android: {
        elevation: 2
      }
    })
  },
  bottomFadeOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 10
  },
  // Normalized image sizes inside cubes giving each product bold visual presence
  imgOnion: {
    width: '86%',
    height: '86%'
  },
  imgMustard: {
    width: '74%',
    height: '92%'
  },
  imgRice: {
    width: '90%',
    height: '90%'
  },
  imgDragon: {
    width: '86%',
    height: '86%'
  },
  imgPotato: {
    width: '88%',
    height: '86%'
  },
  imgMeat: {
    width: '88%',
    height: '86%'
  },
  imgApple: {
    width: '86%',
    height: '86%'
  },
  imgSurfExcel: {
    width: '78%',
    height: '88%'
  },
  imgGoodDay: {
    width: '92%',
    height: '70%'
  },
  imgSmartTv: {
    width: '92%',
    height: '76%'
  },
  imgAirConditioner: {
    width: '94%',
    height: '66%'
  },
  imgCapsules: {
    width: '68%',
    height: '90%'
  },
  imgArmchair: {
    width: '86%',
    height: '88%'
  }
});

export default GroceryCollage;
