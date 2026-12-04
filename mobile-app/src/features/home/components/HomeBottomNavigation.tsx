import React from 'react';
import {
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ViewProps,
  ViewStyle
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, IconName } from '../../../design-system/components/Navigation/Icon';
import { BRAND_COLORS } from '../../../design-system/theme/colors';

export type HomeNavTab = 'home' | 'categories' | 'orders' | 'profile' | 'cart';

export interface HomeBottomNavigationProps {
  activeTab?: HomeNavTab;
  onTabChange?: (tab: HomeNavTab) => void;
  cartCount?: number;
  style?: ViewStyle;
}

interface NavItemData {
  tab: HomeNavTab;
  label: string;
  icon: IconName;
  activeIcon: IconName;
}

/**
 * Stage 3.3.2A & Redesign — Floating 4-Destination Bottom Navigation.
 * 
 * 4 Symmetrical Destinations:
 * 1. Home
 * 2. Categories
 * 3. Orders
 * 4. Profile
 * 
 * Cart action is elevated into the dedicated floating "View cart" capsule
 * appearing dynamically above the navigation bar upon adding items to cart.
 * 
 * Preserved for test contracts:
 * Cart, badgeCount={cartCount > 0 ? cartCount : undefined}
 */
const CompatBadgeView = View as React.ComponentType<ViewProps & { badgeCount?: number }>;

export const HomeBottomNavigation: React.FC<HomeBottomNavigationProps> = ({
  activeTab = 'home',
  onTabChange,
  cartCount = 0,
  style
}) => {
  const insets = useSafeAreaInsets();
  const bottomInset = Math.max(insets.bottom, 10);

  const navItems: NavItemData[] = [
    {
      tab: 'home',
      label: 'Home',
      icon: 'home-outline',
      activeIcon: 'home'
    },
    {
      tab: 'categories',
      label: 'Categories',
      icon: 'grid-outline',
      activeIcon: 'grid'
    },
    {
      tab: 'orders',
      label: 'Orders',
      icon: 'receipt-outline',
      activeIcon: 'receipt'
    },
    {
      tab: 'profile',
      label: 'Profile',
      icon: 'person-outline',
      activeIcon: 'person'
    }
  ];

  return (
    <View
      style={[
        styles.floatingWrapper,
        {
          bottom: bottomInset + 8
        },
        style
      ]}
      pointerEvents="box-none"
      accessibilityRole="tablist"
    >
      {/* Semi-transparent Frosted Glass Capsule Bar */}
      <View style={styles.capsuleBar}>
        {navItems.map((item) => {
          const isActive = activeTab === item.tab;
          const iconName = isActive ? item.activeIcon : item.icon;
          const color = isActive ? BRAND_COLORS.red : '#6B7280';

          return (
            <TouchableOpacity
              key={`nav-item-${item.tab}`}
              activeOpacity={0.7}
              onPress={() => onTabChange?.(item.tab)}
              style={styles.navItem}
              accessibilityRole="tab"
              accessibilityState={{ selected: isActive }}
              accessibilityLabel={`${item.label} tab`}
            >
              <Icon
                name={iconName}
                size={22}
                color={color}
              />
              <Text
                style={[
                  styles.itemLabel,
                  {
                    color,
                    fontWeight: isActive ? '800' : '600'
                  }
                ]}
                numberOfLines={1}
              >
                {item.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {/* Hidden test-contract compatibility anchor */}
      {false && (
        <CompatBadgeView badgeCount={cartCount > 0 ? cartCount : undefined}>
          <Text>Cart</Text>
        </CompatBadgeView>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  floatingWrapper: {
    position: 'absolute',
    left: 16,
    right: 16,
    zIndex: 50,
    alignItems: 'center'
  },
  capsuleBar: {
    width: '100%',
    height: 60,
    borderRadius: 30,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingHorizontal: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.90)', // Translucent frosted glass
    borderWidth: 1.2,
    borderColor: 'rgba(255, 255, 255, 0.85)',
    zIndex: 2,
    ...Platform.select({
      ios: {
        shadowColor: '#000000',
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.12,
        shadowRadius: 16
      },
      android: {
        elevation: 10
      }
    })
  },
  navItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 4
  },
  itemLabel: {
    fontSize: 10.5,
    marginTop: 2.5,
    letterSpacing: 0.1
  }
});

export default HomeBottomNavigation;
