import React, { useState } from 'react';
import {
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  Badge,
  BottomNavItem,
  BrandHeader,
  Button,
  Card,
  Divider,
  EmptyState,
  ErrorState,
  Header,
  Icon,
  JesFiLogo,
  LoadingIndicator,
  OtpInput,
  PhoneInput,
  ProductCard,
  SearchInput,
  SectionHeader,
  ShopCard,
  StatusIndicator,
  SuccessState,
  TextInput,
  useTheme,
  Wordmark
} from '../index';

export const DesignSystemShowcase: React.FC = () => {
  const { theme, mode, toggleTheme } = useTheme();

  // Interactive component states
  const [textVal, setTextVal] = useState('Organic Farm Fresh Tomatoes');
  const [searchVal, setSearchVal] = useState('');
  const [phoneVal, setPhoneVal] = useState('9876543210');
  const [otpVal, setOtpVal] = useState('4829');
  const [cartCount, setCartCount] = useState(2);
  const [activeTab, setActiveTab] = useState<'home' | 'categories' | 'orders' | 'profile'>('home');

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: theme.colors.background }]}>
      <StatusBar
        barStyle={theme.isDark ? 'light-content' : 'dark-content'}
        backgroundColor={theme.colors.surface}
      />

      {/* Branded Header */}
      <BrandHeader
        locationLabel="Central Town"
        cartItemCount={cartCount}
        onCartPress={() => {}}
        onNotificationPress={() => {}}
      />

      <ScrollView
        contentContainerStyle={[styles.scrollContent, { padding: theme.spacing.screenHorizontal }]}
        showsVerticalScrollIndicator={false}
      >
        {/* Theme Switcher Bar */}
        <Card variant="elevated" style={styles.themeToggleCard}>
          <View style={styles.themeToggleRow}>
            <View>
              <Text style={[styles.heading, { color: theme.colors.textPrimary }]}>
                JesFi Design System
              </Text>
              <Text style={[styles.subheading, { color: theme.colors.textSecondary }]}>
                Current Mode: <Text style={{ fontWeight: '800', color: theme.colors.brandAccent }}>{mode.toUpperCase()}</Text>
              </Text>
            </View>

            <Button
              label={theme.isDark ? 'Switch to Light' : 'Switch to Dark'}
              size="sm"
              variant={theme.isDark ? 'primary' : 'secondary'}
              leftIcon={theme.isDark ? 'sunny' : 'moon'}
              onPress={toggleTheme}
            />
          </View>
        </Card>

        {/* 1. BRANDING & LOGO */}
        <SectionHeader title="1. Brand Identity" subtitle="Vibrant Yellow, Red & Charcoal Foundation" />
        <Card variant="outlined">
          <View style={styles.brandingRow}>
            <JesFiLogo size="md" showProvisionalNotice />
            <View style={{ marginLeft: 16 }}>
              <Wordmark size="md" showTagline />
              <View style={styles.badgeRow}>
                <Badge label="Primary Yellow #FFE500" variant="brand" size="sm" />
                <Badge label="Accent Red #E52222" variant="error" size="sm" />
              </View>
            </View>
          </View>
        </Card>

        {/* 2. BUTTONS */}
        <SectionHeader title="2. Buttons" subtitle="Primary, Secondary, Outline, Destructive & States" />
        <Card variant="outlined">
          <View style={styles.buttonsWrap}>
            <Button label="Primary Button" variant="primary" onPress={() => {}} />
            <Button label="Secondary Button" variant="secondary" onPress={() => {}} />
            <Button label="Outline Button" variant="outline" onPress={() => {}} />
            <Button label="Destructive Action" variant="destructive" onPress={() => {}} />
            <Button label="With Icon" variant="primary" leftIcon="cart" onPress={() => {}} />
            <Button label="Loading State" variant="primary" loading onPress={() => {}} />
            <Button label="Disabled State" variant="primary" disabled onPress={() => {}} />
          </View>
        </Card>

        {/* 3. INPUTS */}
        <SectionHeader title="3. Form & Search Inputs" subtitle="Text, Search, Phone & OTP presentations" />
        <Card variant="outlined">
          <TextInput
            label="Product Title"
            value={textVal}
            onChangeText={setTextVal}
            helperText="Enter a descriptive grocery item title."
          />

          <TextInput
            label="Required Input (Error State)"
            value=""
            placeholder="e.g. delivery instructions"
            errorMessage="This field cannot be left blank."
          />

          <SearchInput
            value={searchVal}
            onChangeText={setSearchVal}
            placeholder="Search groceries in Central Town..."
          />

          <PhoneInput
            value={phoneVal}
            onChangeText={setPhoneVal}
          />

          <Text style={[styles.inputLabel, { color: theme.colors.textPrimary }]}>
            Verification Code (OTP)
          </Text>
          <OtpInput
            value={otpVal}
            onChangeOtp={setOtpVal}
          />
        </Card>

        {/* 4. SURFACES & CARDS */}
        <SectionHeader title="4. Reusable Surfaces" subtitle="Product & Shop Foundations" />

        {/* Product Card Foundation */}
        <ProductCard
          name="Fresh Farm Tomatoes"
          category="Fruits & Vegetables"
          unit="1 kg"
          price={38}
          originalPrice={50}
          quantityInCart={cartCount}
          onIncrement={() => setCartCount(c => c + 1)}
          onDecrement={() => setCartCount(c => Math.max(0, c - 1))}
          onAddToCart={() => setCartCount(1)}
        />

        {/* Shop Card Foundation */}
        <ShopCard
          name="Central Supermarket"
          category="Grocery"
          address="Commercial Complex, Central Town"
          distanceKm={1.2}
          opensAt="08:00"
          closesAt="21:00"
          isActive={true}
        />

        {/* Badges & Status Indicators */}
        <Card variant="flat" style={{ marginTop: 10 }}>
          <Text style={[styles.subheading, { color: theme.colors.textPrimary, marginBottom: 8 }]}>
            Badges & Status Indicators:
          </Text>
          <View style={styles.badgeRow}>
            <Badge label="Brand" variant="brand" />
            <Badge label="Success" variant="success" />
            <Badge label="Warning" variant="warning" />
            <Badge label="Error" variant="error" />
            <Badge label="Info" variant="info" />
            <Badge label="Neutral" variant="neutral" />
          </View>
          <Divider spacing={12} />
          <View style={styles.statusRow}>
            <StatusIndicator status="active" label="Store Open" />
            <StatusIndicator status="pending" label="Preparing" />
            <StatusIndicator status="inactive" label="Offline" />
          </View>
        </Card>

        {/* 5. FEEDBACK */}
        <SectionHeader title="5. Feedback & States" subtitle="Loading, Empty, Error & Success" />
        <Card variant="outlined">
          <LoadingIndicator label="Locating nearest hyper-local shops..." />
          <Divider spacing={12} />
          <EmptyState
            icon="basket-outline"
            title="Your Basket is Empty"
            description="Explore our partner shops across Central Town to add fresh groceries."
            actionLabel="Start Shopping"
            onActionPress={() => {}}
          />
          <Divider spacing={12} />
          <ErrorState
            title="Connection Interrupted"
            message="Could not connect to the JesFi dispatch server. Check your connection."
            onRetry={() => {}}
          />
          <Divider spacing={12} />
          <SuccessState
            title="Order Placed Successfully"
            message="Your order #82941 was sent to Central Supermarket."
            actionLabel="Track Order"
            onActionPress={() => {}}
          />
        </Card>

        {/* 6. NAVIGATION FOUNDATIONS */}
        <SectionHeader title="6. Navigation Components" subtitle="Headers, Back buttons & Bottom Tab items" />
        <Card variant="outlined">
          <Header
            title="Order #84291"
            subtitle="Central Supermarket · ₹375"
            showBack
            onBackPress={() => {}}
            rightAction={
              <Icon name="ellipsis-vertical" size="md" color={theme.colors.textPrimary} />
            }
          />

          <Divider spacing={16} />

          {/* Bottom Nav Simulation */}
          <View style={[styles.bottomBarRow, { backgroundColor: theme.colors.surfaceSecondary, borderRadius: theme.radius.md }]}>
            <BottomNavItem
              label="Shop"
              icon="storefront-outline"
              activeIcon="storefront"
              isActive={activeTab === 'home'}
              onPress={() => setActiveTab('home')}
            />
            <BottomNavItem
              label="Categories"
              icon="grid-outline"
              activeIcon="grid"
              isActive={activeTab === 'categories'}
              onPress={() => setActiveTab('categories')}
            />
            <BottomNavItem
              label="Orders"
              icon="receipt-outline"
              activeIcon="receipt"
              badgeCount={1}
              isActive={activeTab === 'orders'}
              onPress={() => setActiveTab('orders')}
            />
            <BottomNavItem
              label="Profile"
              icon="person-outline"
              activeIcon="person"
              isActive={activeTab === 'profile'}
              onPress={() => setActiveTab('profile')}
            />
          </View>
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1
  },
  scrollContent: {
    paddingBottom: 40
  },
  themeToggleCard: {
    marginBottom: 10
  },
  themeToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between'
  },
  heading: {
    fontSize: 18,
    fontWeight: '800'
  },
  subheading: {
    fontSize: 13,
    marginTop: 2
  },
  brandingRow: {
    flexDirection: 'row',
    alignItems: 'center'
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 8
  },
  buttonsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8
  },
  inputLabel: {
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
    marginTop: 8,
    marginBottom: 2
  },
  statusRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    marginTop: 4
  },
  bottomBarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 4
  }
});

