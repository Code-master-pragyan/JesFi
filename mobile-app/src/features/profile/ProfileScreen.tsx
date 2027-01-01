import React, { useState, useEffect, useCallback } from 'react';
import {
  Alert,
  View,
  Text,
  StyleSheet,
  ScrollView,
  RefreshControl,
  StatusBar,
} from 'react-native';
import { request } from '../../services/api';
import { useTheme } from '../../design-system/theme/ThemeContext';
import { ProfileHeader } from './components/ProfileHeader';
import { AccountInformation } from './components/AccountInformation';
import { JesfiCoinsCard } from './components/JesfiCoinsCard';
import { SupportCard } from './components/SupportCard';
import { AppearanceSelector } from './components/AppearanceSelector';
import { ShoppingSlipProfileCard } from './components/ShoppingSlipProfileCard';
import { ProfileMenuItem } from './components/ProfileMenuItem';
import { LogoutConfirmationModal } from './components/LogoutConfirmationModal';
import { coinService } from '../../services/coinService';

export interface ProfileScreenProps {
  user?: {
    id?: string;
    _id?: string;
    phone?: string;
    name?: string;
    coins?: number;
    email?: string;
  } | null;
  token?: string | null;
  onBack: () => void;
  onNavigateToOrders: () => void;
  onNavigateToWishlist: () => void;
  onNavigateToAddresses: () => void;
  onNavigateToCoins?: () => void;
  onNavigateToShoppingSlips?: () => void;
  onUploadShoppingSlip?: () => void;
  onLogout: () => void;
  onDeleteAccount?: () => Promise<void> | void;
}

export const ProfileScreen: React.FC<ProfileScreenProps> = ({
  user,
  token,
  onBack,
  onNavigateToOrders,
  onNavigateToWishlist,
  onNavigateToAddresses,
  onNavigateToCoins,
  onNavigateToShoppingSlips,
  onUploadShoppingSlip,
  onLogout,
  onDeleteAccount,
}) => {
  const { theme, isDark } = useTheme();

  const [coins, setCoins] = useState<number>(user?.coins || 0);
  const [loadingCoins, setLoadingCoins] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [showLogoutModal, setShowLogoutModal] = useState(false);
  const [isDeletingAccount, setIsDeletingAccount] = useState(false);

  const handleDeleteAccountPress = () => {
    if (!token) {
      Alert.alert('Sign In Required', 'Please sign in to delete your account.');
      return;
    }

    Alert.alert(
      'Delete Account?',
      'This will permanently delete your personal profile, saved addresses, and push notification settings. Order invoices are anonymized for legal compliance.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Continue',
          style: 'destructive',
          onPress: () => {
            Alert.alert(
              'Confirm Permanent Deletion',
              'Are you absolutely sure? This action cannot be undone.',
              [
                { text: 'Keep Account', style: 'cancel' },
                {
                  text: 'Permanently Delete',
                  style: 'destructive',
                  onPress: async () => {
                    if (isDeletingAccount) return;
                    setIsDeletingAccount(true);
                    try {
                      if (onDeleteAccount) {
                        await onDeleteAccount();
                      } else {
                        await request('/auth/me', { method: 'DELETE' }, token);
                        onLogout();
                      }
                    } catch (err: any) {
                      Alert.alert(
                        'Unable to Delete Account',
                        err?.message || 'Please complete any active orders and try again.'
                      );
                    } finally {
                      setIsDeletingAccount(false);
                    }
                  },
                },
              ]
            );
          },
        },
      ]
    );
  };

  const refreshCoinBalance = useCallback(async () => {
    if (!token) return;
    try {
      setLoadingCoins(true);
      const balance = await coinService.fetchCoins(token);
      setCoins(balance);
    } catch {
      // Fallback to user.coins if network error
      if (typeof user?.coins === 'number') {
        setCoins(user.coins);
      }
    } finally {
      setLoadingCoins(false);
      setRefreshing(false);
    }
  }, [token, user?.coins]);

  useEffect(() => {
    if (token) {
      refreshCoinBalance();
    } else if (typeof user?.coins === 'number') {
      setCoins(user.coins);
    }
  }, [token, user?.coins, refreshCoinBalance]);

  const onPullRefresh = () => {
    setRefreshing(true);
    refreshCoinBalance();
  };

  const handleConfirmLogout = () => {
    setShowLogoutModal(false);
    onLogout();
  };

  return (
    <View
      style={[
        styles.safeArea,
        { backgroundColor: isDark ? theme.colors.background : '#FFFFFF' },
      ]}
    >
      <StatusBar
        barStyle={isDark ? 'light-content' : 'dark-content'}
        backgroundColor={isDark ? theme.colors.surface : '#FFFFFF'}
      />
      {/* Section A: Header */}
      <ProfileHeader onBack={onBack} />

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onPullRefresh}
            tintColor="#FFE500"
            colors={['#FFE500']}
          />
        }
      >
        {/* Section B: Account Information */}
        <AccountInformation phone={user?.phone} name={user?.name} />

        {/* Section C: JesFi Coins */}
        <JesfiCoinsCard
          coins={coins}
          isLoading={loadingCoins}
          onRefresh={refreshCoinBalance}
          onPress={onNavigateToCoins}
        />

        {/* Section D: Support */}
        <SupportCard />

        {/* Section E: Appearance */}
        <AppearanceSelector />

        {/* Section E.2: Quick Shopping Slip Feature Card */}
        <ShoppingSlipProfileCard
          onPressUpload={() => {
            if (onUploadShoppingSlip) {
              onUploadShoppingSlip();
            } else if (onNavigateToShoppingSlips) {
              onNavigateToShoppingSlips();
            }
          }}
          onPressMySlips={onNavigateToShoppingSlips}
        />

        {/* Section F: YOUR INFORMATION */}
        <View style={styles.sectionHeadingContainer}>
          <Text
            style={[
              styles.sectionHeading,
              { color: isDark ? theme.colors.textSecondary : '#6B7280' },
            ]}
          >
            YOUR INFORMATION
          </Text>
        </View>

        {/* Exactly 4 menu entries */}
        <View style={styles.menuContainer}>
          {/* 1. Your orders */}
          <ProfileMenuItem
            iconName="receipt-outline"
            label="Your orders"
            onPress={onNavigateToOrders}
            testID="menu-your-orders"
          />

          {/* 2. Your wish list */}
          <ProfileMenuItem
            iconName="heart-outline"
            label="Your wish list"
            onPress={onNavigateToWishlist}
            testID="menu-your-wishlist"
          />

          {/* 3. Your address */}
          <ProfileMenuItem
            iconName="location-outline"
            label="Your address"
            onPress={onNavigateToAddresses}
            testID="menu-your-address"
          />

          {/* 4. Delete Account (Play Store Compliance) */}
          {Boolean(token) && (
            <ProfileMenuItem
              iconName="trash-outline"
              label={isDeletingAccount ? 'Deleting Account...' : 'Delete Account'}
              onPress={handleDeleteAccountPress}
              isDestructive
              showChevron={false}
              testID="menu-delete-account"
            />
          )}

          {/* 5. Log out */}
          <ProfileMenuItem
            iconName="log-out-outline"
            label="Log out"
            onPress={() => setShowLogoutModal(true)}
            isDestructive
            showChevron={false}
            testID="menu-logout"
          />
        </View>
      </ScrollView>

      {/* Logout confirmation dialog */}
      <LogoutConfirmationModal
        visible={showLogoutModal}
        onCancel={() => setShowLogoutModal(false)}
        onConfirm={handleConfirmLogout}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 40,
  },
  sectionHeadingContainer: {
    paddingHorizontal: 20,
    marginTop: 6,
    marginBottom: 6,
  },
  sectionHeading: {
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  menuContainer: {
    marginTop: 2,
  },
});
