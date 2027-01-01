import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  Platform,
  StatusBar,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import {
  shoppingSlipService,
  ShoppingSlipData,
} from '../../services/shoppingSlipService';
import { ShoppingSlipCard } from './components/ShoppingSlipCard';

export interface MyShoppingSlipsScreenProps {
  userToken: string;
  onBack: () => void;
  onSelectSlip: (slip: ShoppingSlipData) => void;
  onUploadNewSlip: () => void;
}

export const MyShoppingSlipsScreen: React.FC<MyShoppingSlipsScreenProps> = ({
  userToken,
  onBack,
  onSelectSlip,
  onUploadNewSlip,
}) => {
  const insets = useSafeAreaInsets();
  const topInset = Math.max(
    insets.top,
    Platform.OS === 'android' ? (StatusBar.currentHeight || 28) : 0
  );
  const [slips, setSlips] = useState<ShoppingSlipData[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadSlips = useCallback(
    async (isPullToRefresh = false) => {
      if (!userToken) {
        setErrorMessage('Authentication required to view your shopping slips.');
        setIsLoading(false);
        return;
      }

      if (isPullToRefresh) {
        setIsRefreshing(true);
      } else {
        setIsLoading(true);
      }
      setErrorMessage(null);

      try {
        const data = await shoppingSlipService.fetchMySlips(userToken);
        setSlips(data);
      } catch (err: any) {
        setErrorMessage(err.message || 'Failed to load your shopping slips.');
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [userToken]
  );

  useEffect(() => {
    loadSlips();
  }, [loadSlips]);

  return (
    <SafeAreaView style={styles.safeArea} edges={['bottom']}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />

      {/* Screen Header */}
      <View style={[styles.header, { paddingTop: topInset + 10 }]}>
        <TouchableOpacity
          style={styles.backBtn}
          onPress={onBack}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <Ionicons name="arrow-back" size={24} color="#171717" />
        </TouchableOpacity>

        <View style={styles.headerCenter}>
          <Text style={styles.headerTitle}>My Shopping Slips</Text>
          <Text style={styles.headerSubtitle}>
            {slips.length} {slips.length === 1 ? 'slip submitted' : 'slips submitted'}
          </Text>
        </View>

        <TouchableOpacity
          style={styles.newSlipBtn}
          onPress={onUploadNewSlip}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel="Upload New Slip"
        >
          <Ionicons name="add" size={18} color="#171717" />
          <Text style={styles.newSlipBtnText}>New</Text>
        </TouchableOpacity>
      </View>

      {/* Body Content */}
      {isLoading ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color="#171717" />
          <Text style={styles.loadingText}>Loading your shopping slips...</Text>
        </View>
      ) : errorMessage && slips.length === 0 ? (
        <View style={styles.centerContainer}>
          <Ionicons name="alert-circle-outline" size={48} color="#DC2626" />
          <Text style={styles.errorTitle}>Unable to load slips</Text>
          <Text style={styles.errorBody}>{errorMessage}</Text>
          <TouchableOpacity
            style={styles.retryBtn}
            onPress={() => loadSlips(false)}
            activeOpacity={0.8}
          >
            <Text style={styles.retryBtnText}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <ScrollView
          style={styles.contentScroll}
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: Math.max(insets.bottom, 24) + 20 },
          ]}
          refreshControl={
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={() => loadSlips(true)}
              tintColor="#171717"
            />
          }
        >
          {slips.length === 0 ? (
            <View style={styles.emptyContainer}>
              <View style={styles.emptyIconCircle}>
                <Ionicons name="document-text-outline" size={38} color="#171717" />
              </View>
              <Text style={styles.emptyTitle}>No Shopping Slips Yet</Text>
              <Text style={styles.emptyBody}>
                You haven't submitted any handwritten grocery lists. Take a photo of your paper list and let your local store pack it for you!
              </Text>
              <TouchableOpacity
                style={styles.emptyActionBtn}
                onPress={onUploadNewSlip}
                activeOpacity={0.85}
              >
                <Ionicons name="camera" size={16} color="#171717" style={{ marginRight: 6 }} />
                <Text style={styles.emptyActionBtnText}>Upload Handwritten Slip</Text>
              </TouchableOpacity>
            </View>
          ) : (
            slips.map((slip) => (
              <ShoppingSlipCard
                key={slip._id || slip.id}
                slip={slip}
                onPress={onSelectSlip}
              />
            ))
          )}
        </ScrollView>
      )}
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
    backgroundColor: '#FFFFFF',
  },
  backBtn: {
    padding: 6,
    marginRight: 8,
  },
  headerCenter: {
    flex: 1,
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#111827',
  },
  headerSubtitle: {
    fontSize: 12,
    color: '#6B7280',
    fontWeight: '500',
  },
  newSlipBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFE500',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 14,
  },
  newSlipBtnText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#171717',
    marginLeft: 2,
  },
  contentScroll: {
    flex: 1,
    backgroundColor: '#F9FAFB',
  },
  scrollContent: {
    padding: 16,
  },
  centerContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    backgroundColor: '#FFFFFF',
  },
  loadingText: {
    marginTop: 12,
    fontSize: 14,
    color: '#6B7280',
  },
  errorTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#111827',
    marginTop: 12,
  },
  errorBody: {
    fontSize: 13,
    color: '#6B7280',
    textAlign: 'center',
    marginTop: 6,
    lineHeight: 18,
  },
  retryBtn: {
    backgroundColor: '#FFE500',
    paddingHorizontal: 22,
    paddingVertical: 10,
    borderRadius: 12,
    marginTop: 16,
  },
  retryBtnText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#171717',
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 48,
    paddingHorizontal: 20,
  },
  emptyIconCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: '#FFFDF0',
    borderWidth: 1.5,
    borderColor: '#FFE500',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#111827',
    marginBottom: 8,
    textAlign: 'center',
  },
  emptyBody: {
    fontSize: 13,
    color: '#6B7280',
    textAlign: 'center',
    lineHeight: 19,
    marginBottom: 20,
  },
  emptyActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFE500',
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 14,
  },
  emptyActionBtnText: {
    fontSize: 14,
    fontWeight: '800',
    color: '#171717',
  },
});
