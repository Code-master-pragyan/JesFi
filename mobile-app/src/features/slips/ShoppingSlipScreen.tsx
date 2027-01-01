import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  StatusBar,
  Platform,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import {
  shopDiscoveryService,
  ShopItemData,
  JESFI_FALLBACK_SHOPS,
} from '../../services/shopDiscoveryService';
import {
  shoppingSlipService,
  ShoppingSlipData,
} from '../../services/shoppingSlipService';
import { SlipImagePicker, PickedImageResult } from './components/SlipImagePicker';
import { SlipImagePreview } from './components/SlipImagePreview';
import { SlipShopSelector } from './components/SlipShopSelector';
import { SlipInstructionsInput } from './components/SlipInstructionsInput';

export interface ShoppingSlipScreenProps {
  userToken: string;
  initialShop?: ShopItemData | null;
  availableShops?: ShopItemData[];
  currentAddress?: string;
  currentCoords?: { lat: number; lng: number } | null;
  onBack: () => void;
  onSlipSubmitted: (createdSlip: ShoppingSlipData) => void;
  onViewMySlips?: () => void;
}

export const ShoppingSlipScreen: React.FC<ShoppingSlipScreenProps> = ({
  userToken,
  initialShop,
  availableShops,
  currentAddress = '',
  currentCoords = null,
  onBack,
  onSlipSubmitted,
  onViewMySlips,
}) => {
  const insets = useSafeAreaInsets();
  const topInset = Math.max(
    insets.top,
    Platform.OS === 'android' ? (StatusBar.currentHeight || 28) : 0
  );

  const initialShopsList = React.useMemo(
    () => (Array.isArray(availableShops) ? availableShops : []),
    [availableShops]
  );

  const [selectedImage, setSelectedImage] = useState<PickedImageResult | null>(null);
  const [selectedShop, setSelectedShop] = useState<ShopItemData | null>(
    initialShop || (initialShopsList.length === 1 ? initialShopsList[0] : null)
  );
  const [notes, setNotes] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [submissionStep, setSubmissionStep] = useState<string>('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Fallback default coordinates if user hasn't granted GPS (Darrang, Assam center)
  const resolvedLat = currentCoords?.lat ?? 26.4385;
  const resolvedLng = currentCoords?.lng ?? 92.0354;
  const resolvedCoords = { lat: resolvedLat, lng: resolvedLng };
  const resolvedAddress = currentAddress || 'Delivery Address (Current Location)';

  const hasInitialAvailableShops = initialShopsList.length > 0;
  const [shopsList, setShopsList] = useState<ShopItemData[]>(
    hasInitialAvailableShops ? initialShopsList : []
  );
  const [isLoadingShops, setIsLoadingShops] = useState<boolean>(!hasInitialAvailableShops);

  React.useEffect(() => {
    if (!initialShop && !selectedShop && shopsList.length > 0) {
      const firstOpenShop =
        shopsList.find((s) => s.isActive !== false && s.isAcceptingOrders !== false) ||
        shopsList[0];
      setSelectedShop(firstOpenShop);
    }
  }, [initialShop, selectedShop, shopsList]);

  React.useEffect(() => {
    if (hasInitialAvailableShops) {
      setShopsList(initialShopsList);
      setIsLoadingShops(false);
      return;
    }

    let cancelled = false;
    setIsLoadingShops(true);

    shopDiscoveryService
      .getNearbyShops({
        lat: resolvedLat,
        lng: resolvedLng,
      })
      .then((shops) => {
        if (cancelled) return;
        const resolved = Array.isArray(shops) && shops.length > 0 ? shops : JESFI_FALLBACK_SHOPS;
        setShopsList(resolved);
        setSelectedShop((prev) => {
          if (prev) return prev;
          return (
            resolved.find((s) => s.isActive !== false && s.isAcceptingOrders !== false) ||
            resolved[0] ||
            null
          );
        });
      })
      .catch(() => {
        if (cancelled) return;
        setShopsList((prev) => (prev.length > 0 ? prev : JESFI_FALLBACK_SHOPS));
      })
      .finally(() => {
        if (!cancelled) setIsLoadingShops(false);
      });

    return () => {
      cancelled = true;
    };
  }, [hasInitialAvailableShops, initialShopsList, resolvedLat, resolvedLng]);

  const handleSubmit = async () => {
    if (isSubmitting) return;

    if (!selectedImage) {
      setErrorMessage('Please capture or select a photo of your shopping list.');
      return;
    }

    if (!selectedShop) {
      setErrorMessage('Please choose a fulfilling merchant store from the list.');
      return;
    }

    if (!userToken) {
      setErrorMessage('Please sign in to submit a shopping slip.');
      return;
    }

    setErrorMessage(null);
    setIsSubmitting(true);

    try {
      // Step 1: Secure upload to Cloudinary via backend (/api/uploads/slip)
      setSubmissionStep('Uploading grocery list photo...');
      const uploadResult = await shoppingSlipService.uploadSlipImage(
        selectedImage.uri,
        userToken
      );

      // Step 2: Create Shopping Slip record (/api/slips)
      setSubmissionStep('Submitting shopping slip to store...');
      const shopId = selectedShop.id || selectedShop._id || null;
      const townId = selectedShop.town?.id || (selectedShop.town as any)?._id || null;

      const createdSlip = await shoppingSlipService.submitShoppingSlip(
        {
          imageUrl: uploadResult.secure_url,
          notes: notes.trim(),
          deliveryAddress: {
            label: 'Home',
            address: resolvedAddress,
            lat: resolvedCoords.lat,
            lng: resolvedCoords.lng,
          },
          shop: shopId || null,
          town: townId || null,
        },
        userToken
      );

      // Successfully submitted
      onSlipSubmitted(createdSlip);
    } catch (err: any) {
      setErrorMessage(err.message || 'Failed to submit shopping slip. Please try again.');
    } finally {
      setIsSubmitting(false);
      setSubmissionStep('');
    }
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['bottom']}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />

      {/* Screen Header — matches app-wide safe-area height */}
      <View style={[styles.header, { paddingTop: topInset + 10 }]}>
        <TouchableOpacity
          style={styles.backBtn}
          onPress={onBack}
          activeOpacity={0.7}
          disabled={isSubmitting}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <Ionicons name="arrow-back" size={24} color="#171717" />
        </TouchableOpacity>

        <View style={styles.headerCenter}>
          <Text style={styles.headerTitle}>Shopping Slip</Text>
          <Text style={styles.headerSubtitle}>Order with handwritten grocery list</Text>
        </View>

        {onViewMySlips && (
          <TouchableOpacity
            style={styles.historyBtn}
            onPress={onViewMySlips}
            activeOpacity={0.7}
            disabled={isSubmitting}
            accessibilityRole="button"
            accessibilityLabel="View My Slips"
          >
            <Ionicons name="receipt-outline" size={18} color="#171717" style={{ marginRight: 4 }} />
            <Text style={styles.historyBtnText}>My Slips</Text>
          </TouchableOpacity>
        )}
      </View>

      <ScrollView
        style={styles.contentScroll}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(insets.bottom, 24) + 80 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {/* Info Explainer Card */}
        <View style={styles.explainerCard}>
          <View style={styles.explainerIconWrap}>
            <Ionicons name="bulb-outline" size={20} color="#B45309" />
          </View>
          <View style={styles.explainerTextWrap}>
            <Text style={styles.explainerTitle}>How Shopping Slips Work</Text>
            <Text style={styles.explainerBody}>
              1. Snap or upload a clear photo of your shopping list.{'\n'}
              2. Select the fulfilling store in your delivery area.{'\n'}
              3. Store manager confirms your order and assigns a rider!
            </Text>
          </View>
        </View>

        {/* Error Notification Banner */}
        {!!errorMessage && (
          <View style={styles.errorBanner}>
            <Ionicons name="alert-circle" size={18} color="#DC2626" style={{ marginRight: 8, marginTop: 1 }} />
            <Text style={styles.errorBannerText}>{errorMessage}</Text>
          </View>
        )}

        {/* Step 1: Image Picker / Preview */}
        <View style={styles.sectionWrap}>
          <Text style={styles.stepHeader}>Step 1: Attach Your List</Text>
          {selectedImage ? (
            <SlipImagePreview
              image={selectedImage}
              onChangeImage={() => setSelectedImage(null)}
              onRemoveImage={() => setSelectedImage(null)}
              disabled={isSubmitting}
            />
          ) : (
            <SlipImagePicker
              onImageSelected={(img) => {
                setSelectedImage(img);
                setErrorMessage(null);
              }}
              disabled={isSubmitting}
            />
          )}
        </View>

        {/* Step 2: Store Selection */}
        <View style={styles.sectionWrap}>
          <Text style={styles.stepHeader}>Step 2: Fulfilling Store</Text>
          <SlipShopSelector
            shops={shopsList}
            selectedShopId={selectedShop ? (selectedShop.id || selectedShop._id || null) : null}
            onSelectShop={(shop) => {
              setSelectedShop(shop);
              setErrorMessage(null);
            }}
            disabled={isSubmitting}
            loading={isLoadingShops}
          />
        </View>

        {/* Delivery Address Context */}
        <View style={styles.addressBox}>
          <View style={styles.addressHeader}>
            <Ionicons name="location" size={16} color="#E52222" style={{ marginRight: 6 }} />
            <Text style={styles.addressTitle}>Delivery Destination</Text>
          </View>
          <Text style={styles.addressText} numberOfLines={2}>
            {resolvedAddress}
          </Text>
        </View>

        {/* Step 3: Optional Notes & Instructions */}
        <View style={styles.sectionWrap}>
          <Text style={styles.stepHeader}>Step 3: Notes & Instructions</Text>
          <SlipInstructionsInput
            value={notes}
            onChangeText={setNotes}
            disabled={isSubmitting}
          />
        </View>
      </ScrollView>

      {/* Sticky Bottom Submission Bar */}
      <View
        style={[
          styles.bottomBar,
          { paddingBottom: Math.max(insets.bottom, 16) },
        ]}
      >
        <TouchableOpacity
          style={[
            styles.submitButton,
            (!selectedImage || !selectedShop || isSubmitting) && styles.submitButtonDisabled,
          ]}
          onPress={handleSubmit}
          activeOpacity={0.85}
          disabled={!selectedImage || !selectedShop || isSubmitting}
          accessibilityRole="button"
          accessibilityLabel="Submit Shopping Slip"
        >
          {isSubmitting ? (
            <View style={styles.submittingRow}>
              <ActivityIndicator size="small" color="#171717" style={{ marginRight: 8 }} />
              <Text style={styles.submitButtonText}>
                {submissionStep || 'Submitting Slip...'}
              </Text>
            </View>
          ) : (
            <View style={styles.submittingRow}>
              <Text style={styles.submitButtonText}>Submit Shopping Slip</Text>
              <Ionicons name="arrow-forward" size={18} color="#171717" style={{ marginLeft: 6 }} />
            </View>
          )}
        </TouchableOpacity>
      </View>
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
    paddingBottom: 12,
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
  historyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F3F4F6',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 14,
  },
  historyBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#171717',
  },
  contentScroll: {
    flex: 1,
    backgroundColor: '#F9FAFB',
  },
  scrollContent: {
    padding: 16,
  },
  explainerCard: {
    flexDirection: 'row',
    backgroundColor: '#FEF3C7',
    borderRadius: 14,
    padding: 14,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  explainerIconWrap: {
    marginRight: 10,
    marginTop: 2,
  },
  explainerTextWrap: {
    flex: 1,
  },
  explainerTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: '#92400E',
    marginBottom: 3,
  },
  explainerBody: {
    fontSize: 12,
    color: '#B45309',
    lineHeight: 18,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FEE2E2',
    borderRadius: 12,
    padding: 12,
    marginBottom: 16,
  },
  errorBannerText: {
    flex: 1,
    fontSize: 13,
    color: '#B91C1C',
    lineHeight: 18,
  },
  sectionWrap: {
    marginBottom: 14,
  },
  stepHeader: {
    fontSize: 13,
    fontWeight: '800',
    color: '#374151',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 4,
  },
  addressBox: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    padding: 12,
    marginBottom: 16,
  },
  addressHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  addressTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#374151',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  addressText: {
    fontSize: 13,
    color: '#111827',
    fontWeight: '500',
  },
  bottomBar: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 16,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#F3F4F6',
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: -2 },
    elevation: 8,
  },
  submitButton: {
    backgroundColor: '#FFE500',
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitButtonDisabled: {
    backgroundColor: '#E5E7EB',
  },
  submittingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitButtonText: {
    fontSize: 15,
    fontWeight: '800',
    color: '#171717',
  },
});
