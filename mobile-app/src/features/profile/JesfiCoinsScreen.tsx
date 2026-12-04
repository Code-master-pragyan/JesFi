import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  RefreshControl,
  Platform,
  StatusBar,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../design-system/theme/ThemeContext';
import { coinService, CoinBalanceResponse } from '../../services/coinService';

export interface JesfiCoinsScreenProps {
  token?: string | null;
  userCoins?: number;
  onBack: () => void;
  onBrowseGroceries?: () => void;
}

export const JesfiCoinsScreen: React.FC<JesfiCoinsScreenProps> = ({
  token,
  userCoins = 0,
  onBack,
  onBrowseGroceries,
}) => {
  const { theme, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const topInset = Math.max(
    insets.top,
    Platform.OS === 'android' ? StatusBar.currentHeight || 24 : 0
  );

  const [coinData, setCoinData] = useState<CoinBalanceResponse>({
    balance: userCoins,
    currency: 'JesFi Coins',
    description: 'Earn coins on your eligible orders and use them to get rewards.',
  });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadCoins = useCallback(async () => {
    if (!token) {
      setLoading(false);
      setRefreshing(false);
      return;
    }

    try {
      setErrorMessage(null);
      const data = await coinService.fetchCoinBalance(token);
      setCoinData(data);
    } catch (err: any) {
      setErrorMessage(err.message || 'Could not refresh coin balance.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [token]);

  useEffect(() => {
    loadCoins();
  }, [loadCoins]);

  const handleRefresh = () => {
    setRefreshing(true);
    loadCoins();
  };

  return (
    <View
      style={[
        styles.safeArea,
        { backgroundColor: isDark ? theme.colors.background : '#F9FAFB' },
      ]}
    >
      <StatusBar
        barStyle={isDark ? 'light-content' : 'dark-content'}
        backgroundColor={isDark ? theme.colors.surface : '#FFFFFF'}
        translucent
      />
      {/* Header */}
      <View
        style={[
          styles.headerWrapper,
          {
            paddingTop: topInset + 4,
            backgroundColor: isDark ? theme.colors.surface : '#FFFFFF',
            borderBottomColor: isDark ? theme.colors.border : '#F3F4F6',
          },
        ]}
      >
        <View style={styles.header}>
        <TouchableOpacity
          style={[
            styles.backButton,
            { backgroundColor: isDark ? theme.colors.background : '#F3F4F6' },
          ]}
          onPress={onBack}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel="Go back to Profile"
        >
          <Ionicons
            name="chevron-back"
            size={20}
            color={isDark ? theme.colors.textPrimary : '#171717'}
          />
        </TouchableOpacity>

        <View style={styles.titleContainer} pointerEvents="none">
          <Text
            style={[
              styles.titleText,
              { color: isDark ? theme.colors.textPrimary : '#171717' },
            ]}
          >
            JesFi Coins
          </Text>
        </View>

        <TouchableOpacity
          style={[
            styles.refreshHeaderBtn,
            { backgroundColor: isDark ? theme.colors.background : '#F3F4F6' },
          ]}
          onPress={handleRefresh}
          activeOpacity={0.7}
          accessibilityLabel="Refresh coin balance"
        >
            <Ionicons
              name="refresh"
              size={18}
              color={isDark ? theme.colors.textPrimary : '#171717'}
            />
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            tintColor="#FFE500"
            colors={['#FFE500']}
          />
        }
      >
        {/* Error notice if refresh fails */}
        {errorMessage && (
          <View style={styles.errorBox}>
            <Ionicons name="alert-circle-outline" size={16} color="#DC2626" />
            <Text style={styles.errorText}>{errorMessage}</Text>
          </View>
        )}

        {/* Hero Card: Current Coin Balance */}
        <View
          style={[
            styles.heroCard,
            {
              backgroundColor: isDark ? '#232015' : '#FFFDF0',
              borderColor: isDark ? '#4D441E' : '#FFE866',
            },
          ]}
        >
          <View style={styles.heroTop}>
            <View style={styles.heroBadge}>
              <Ionicons name="sparkles" size={20} color="#171717" />
            </View>
            <Text
              style={[
                styles.heroCurrencyLabel,
                { color: isDark ? '#FDE68A' : '#92400E' },
              ]}
            >
              AVAILABLE BALANCE
            </Text>
          </View>

          {loading ? (
            <ActivityIndicator
              size="large"
              color="#D97706"
              style={{ marginVertical: 14 }}
            />
          ) : (
            <View style={styles.balanceRow}>
              <Text
                style={[
                  styles.balanceNumber,
                  { color: isDark ? '#FBBF24' : '#B45309' },
                ]}
              >
                {coinData.balance.toLocaleString()}
              </Text>
              <Text
                style={[
                  styles.balanceSuffix,
                  { color: isDark ? '#FCD34D' : '#D97706' },
                ]}
              >
                {' '}Coins
              </Text>
            </View>
          )}

          <Text
            style={[
              styles.heroDescription,
              { color: isDark ? '#E5E7EB' : '#4B5563' },
            ]}
          >
            {coinData.description}
          </Text>
        </View>

        {/* How It Works Section */}
        <Text
          style={[
            styles.sectionTitle,
            { color: isDark ? theme.colors.textPrimary : '#171717' },
          ]}
        >
          How JesFi Coins Work
        </Text>

        <View
          style={[
            styles.infoCard,
            {
              backgroundColor: isDark ? theme.colors.surface : '#FFFFFF',
              borderColor: isDark ? theme.colors.border : '#E5E7EB',
            },
          ]}
        >
          {/* Step 1 */}
          <View style={styles.stepRow}>
            <View style={[styles.stepIconBadge, { backgroundColor: '#FEF3C7' }]}>
              <Ionicons name="cart-outline" size={18} color="#D97706" />
            </View>
            <View style={styles.stepContent}>
              <Text
                style={[
                  styles.stepHeading,
                  { color: isDark ? theme.colors.textPrimary : '#171717' },
                ]}
              >
                1. Order Fresh Groceries
              </Text>
              <Text
                style={[
                  styles.stepBody,
                  { color: isDark ? theme.colors.textSecondary : '#6B7280' },
                ]}
              >
                Place doorstep delivery orders from registered local shops in your town.
              </Text>
            </View>
          </View>

          <View style={styles.stepDivider} />

          {/* Step 2 */}
          <View style={styles.stepRow}>
            <View style={[styles.stepIconBadge, { backgroundColor: '#D1FAE5' }]}>
              <Ionicons name="sparkles-outline" size={18} color="#059669" />
            </View>
            <View style={styles.stepContent}>
              <Text
                style={[
                  styles.stepHeading,
                  { color: isDark ? theme.colors.textPrimary : '#171717' },
                ]}
              >
                2. Automatic Server Credit
              </Text>
              <Text
                style={[
                  styles.stepBody,
                  { color: isDark ? theme.colors.textSecondary : '#6B7280' },
                ]}
              >
                Coins are securely calculated and credited to your verified customer account.
              </Text>
            </View>
          </View>

          <View style={styles.stepDivider} />

          {/* Step 3 */}
          <View style={styles.stepRow}>
            <View style={[styles.stepIconBadge, { backgroundColor: '#EFF6FF' }]}>
              <Ionicons name="gift-outline" size={18} color="#2563EB" />
            </View>
            <View style={styles.stepContent}>
              <Text
                style={[
                  styles.stepHeading,
                  { color: isDark ? theme.colors.textPrimary : '#171717' },
                ]}
              >
                3. Redeem for Rewards
              </Text>
              <Text
                style={[
                  styles.stepBody,
                  { color: isDark ? theme.colors.textSecondary : '#6B7280' },
                ]}
              >
                Direct checkout discounts and rewards store integration are scheduled
                for an upcoming milestone release.
              </Text>
            </View>
          </View>
        </View>

        {/* Recent Activity Section */}
        <Text
          style={[
            styles.sectionTitle,
            { color: isDark ? theme.colors.textPrimary : '#171717' },
          ]}
        >
          Recent Activity
        </Text>

        <View
          style={[
            styles.activityCard,
            {
              backgroundColor: isDark ? theme.colors.surface : '#FFFFFF',
              borderColor: isDark ? theme.colors.border : '#E5E7EB',
            },
          ]}
        >
          <View style={styles.activityEmptyIcon}>
            <Ionicons name="reader-outline" size={28} color="#9CA3AF" />
          </View>
          <Text
            style={[
              styles.activityEmptyTitle,
              { color: isDark ? theme.colors.textPrimary : '#171717' },
            ]}
          >
            No Transactions Recorded Yet
          </Text>
          <Text
            style={[
              styles.activityEmptyBody,
              { color: isDark ? theme.colors.textSecondary : '#6B7280' },
            ]}
          >
            Your completed order coin credits and redemption deductions will be listed
            chronologically here once the backend transaction ledger is activated.
          </Text>
        </View>

        {/* Upcoming Rewards Catalogue Preview */}
        <Text
          style={[
            styles.sectionTitle,
            { color: isDark ? theme.colors.textPrimary : '#171717' },
          ]}
        >
          Upcoming Rewards
        </Text>

        <View style={styles.rewardsGrid}>
          {/* Reward Tier 1 */}
          <View
            style={[
              styles.rewardCard,
              {
                backgroundColor: isDark ? theme.colors.surface : '#FFFFFF',
                borderColor: isDark ? theme.colors.border : '#E5E7EB',
              },
            ]}
          >
            <View style={styles.rewardHeader}>
              <View style={[styles.rewardIconBadge, { backgroundColor: '#EFF6FF' }]}>
                <Ionicons name="bicycle-outline" size={20} color="#2563EB" />
              </View>
              <View style={styles.comingSoonBadge}>
                <Text style={styles.comingSoonText}>COMING SOON</Text>
              </View>
            </View>
            <Text
              style={[
                styles.rewardTitle,
                { color: isDark ? theme.colors.textPrimary : '#171717' },
              ]}
            >
              Free Delivery Voucher
            </Text>
            <Text
              style={[
                styles.rewardDesc,
                { color: isDark ? theme.colors.textSecondary : '#6B7280' },
              ]}
            >
              Waives delivery fee on your next town grocery order.
            </Text>
            <View style={styles.rewardCostRow}>
              <Ionicons name="sparkles" size={14} color="#D97706" />
              <Text style={styles.rewardCostText}>50 Coins</Text>
            </View>
          </View>

          {/* Reward Tier 2 */}
          <View
            style={[
              styles.rewardCard,
              {
                backgroundColor: isDark ? theme.colors.surface : '#FFFFFF',
                borderColor: isDark ? theme.colors.border : '#E5E7EB',
              },
            ]}
          >
            <View style={styles.rewardHeader}>
              <View style={[styles.rewardIconBadge, { backgroundColor: '#FEF3C7' }]}>
                <Ionicons name="pricetag-outline" size={20} color="#D97706" />
              </View>
              <View style={styles.comingSoonBadge}>
                <Text style={styles.comingSoonText}>COMING SOON</Text>
              </View>
            </View>
            <Text
              style={[
                styles.rewardTitle,
                { color: isDark ? theme.colors.textPrimary : '#171717' },
              ]}
            >
              Flat ₹50 Off Cart
            </Text>
            <Text
              style={[
                styles.rewardDesc,
                { color: isDark ? theme.colors.textSecondary : '#6B7280' },
              ]}
            >
              Instant discount on qualifying grocery orders.
            </Text>
            <View style={styles.rewardCostRow}>
              <Ionicons name="sparkles" size={14} color="#D97706" />
              <Text style={styles.rewardCostText}>100 Coins</Text>
            </View>
          </View>
        </View>

        {/* Bottom CTA to shop */}
        {onBrowseGroceries && (
          <TouchableOpacity
            style={styles.shopCTA}
            onPress={onBrowseGroceries}
            activeOpacity={0.8}
          >
            <Text style={styles.shopCTAText}>Browse Shops to Earn Coins</Text>
            <Ionicons name="arrow-forward" size={16} color="#171717" />
          </TouchableOpacity>
        )}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  headerWrapper: {
    borderBottomWidth: 1,
  },
  header: {
    height: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
  },
  backButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
  titleContainer: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1,
  },
  titleText: {
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  refreshHeaderBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 40,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEE2E2',
    padding: 10,
    borderRadius: 10,
    marginBottom: 12,
  },
  errorText: {
    color: '#DC2626',
    fontSize: 12,
    marginLeft: 6,
    flex: 1,
  },
  heroCard: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 20,
    marginBottom: 20,
  },
  heroTop: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
  },
  heroBadge: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#FFE500',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  heroCurrencyLabel: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  balanceRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    marginBottom: 8,
  },
  balanceNumber: {
    fontSize: 36,
    fontWeight: '900',
    letterSpacing: -1,
  },
  balanceSuffix: {
    fontSize: 18,
    fontWeight: '800',
  },
  heroDescription: {
    fontSize: 13,
    lineHeight: 19,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '800',
    marginBottom: 10,
    marginLeft: 4,
  },
  infoCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    marginBottom: 20,
  },
  stepRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  stepIconBadge: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
    marginTop: 2,
  },
  stepContent: {
    flex: 1,
  },
  stepHeading: {
    fontSize: 14,
    fontWeight: '800',
    marginBottom: 3,
  },
  stepBody: {
    fontSize: 12,
    lineHeight: 17,
  },
  stepDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: 'rgba(0,0,0,0.06)',
    marginVertical: 12,
    marginLeft: 48,
  },
  activityCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 20,
    alignItems: 'center',
    marginBottom: 20,
  },
  activityEmptyIcon: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  activityEmptyTitle: {
    fontSize: 14,
    fontWeight: '800',
    marginBottom: 4,
  },
  activityEmptyBody: {
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 17,
  },
  rewardsGrid: {
    gap: 12,
    marginBottom: 24,
  },
  rewardCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
  },
  rewardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  rewardIconBadge: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  comingSoonBadge: {
    backgroundColor: '#F3F4F6',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  comingSoonText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#6B7280',
    letterSpacing: 0.5,
  },
  rewardTitle: {
    fontSize: 15,
    fontWeight: '800',
    marginBottom: 4,
  },
  rewardDesc: {
    fontSize: 12,
    lineHeight: 17,
    marginBottom: 10,
  },
  rewardCostRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  rewardCostText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#D97706',
  },
  shopCTA: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFE500',
    paddingVertical: 14,
    borderRadius: 14,
    gap: 6,
  },
  shopCTAText: {
    fontSize: 14,
    fontWeight: '800',
    color: '#171717',
  },
});
