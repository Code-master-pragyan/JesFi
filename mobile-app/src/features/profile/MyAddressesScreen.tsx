import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  FlatList,
  Modal,
  TextInput,
  ActivityIndicator,
  Alert,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StatusBar,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import { useTheme } from '../../design-system/theme/ThemeContext';
import { addressService, AddressPayload } from '../../services/addressService';
import { AddressItem } from '../../services/checkoutService';

interface MyAddressesScreenProps {
  token: string;
  onBack: () => void;
  onAddressUpdated?: () => void;
}

export const MyAddressesScreen: React.FC<MyAddressesScreenProps> = ({
  token,
  onBack,
  onAddressUpdated,
}) => {
  const { theme, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const topInset = Math.max(
    insets.top,
    Platform.OS === 'android' ? (StatusBar.currentHeight || 28) : 0
  );

  const [addresses, setAddresses] = useState<AddressItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [locating, setLocating] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Form Modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingAddress, setEditingAddress] = useState<AddressItem | null>(null);
  const [formLabel, setFormLabel] = useState('Home');
  const [formAddress, setFormAddress] = useState('');
  const [formLat, setFormLat] = useState<number>(26.1584); // Default Nagaon center
  const [formLng, setFormLng] = useState<number>(92.7473);
  const [formIsDefault, setFormIsDefault] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const loadAddresses = useCallback(async () => {
    try {
      setErrorMessage(null);
      const data = await addressService.fetchAddresses(token);
      setAddresses(data);
    } catch (err: any) {
      setErrorMessage(err.message || 'Failed to load addresses.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [token]);

  useEffect(() => {
    loadAddresses();
  }, [loadAddresses]);

  const [keyboardHeight, setKeyboardHeight] = useState(0);

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const showSub = Keyboard.addListener('keyboardDidShow', (e) => {
      setKeyboardHeight(e?.endCoordinates?.height || 0);
    });
    const hideSub = Keyboard.addListener('keyboardDidHide', () => {
      setKeyboardHeight(0);
    });
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const handleRefresh = () => {
    setRefreshing(true);
    loadAddresses();
  };

  const openAddModal = () => {
    setEditingAddress(null);
    setFormLabel('Home');
    setFormAddress('');
    setFormLat(26.1584);
    setFormLng(92.7473);
    setFormIsDefault(addresses.length === 0);
    setFormError(null);
    setIsModalOpen(true);
  };

  const openEditModal = (item: AddressItem) => {
    setEditingAddress(item);
    setFormLabel(item.label || 'Home');
    setFormAddress(item.address || '');
    setFormLat(Number(item.lat) || 26.1584);
    setFormLng(Number(item.lng) || 92.7473);
    setFormIsDefault(Boolean(item.isDefault));
    setFormError(null);
    setIsModalOpen(true);
  };

  const handleUseCurrentLocation = async () => {
    try {
      setLocating(true);
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert(
          'Location Permission',
          'Permission to access location was denied. Coordinates default to current center.'
        );
        return;
      }
      const loc = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      setFormLat(loc.coords.latitude);
      setFormLng(loc.coords.longitude);
      Alert.alert('Location Updated', 'GPS coordinates fetched from device.');
    } catch {
      Alert.alert('GPS Error', 'Could not retrieve GPS location.');
    } finally {
      setLocating(false);
    }
  };

  const handleSaveAddress = async () => {
    if (!formLabel.trim()) {
      setFormError('Please enter an address label (e.g. Home, Work).');
      return;
    }
    if (!formAddress.trim()) {
      setFormError('Please enter the full delivery address.');
      return;
    }
    if (!Number.isFinite(formLat) || !Number.isFinite(formLng)) {
      setFormError('Valid GPS coordinates are required.');
      return;
    }

    setSaving(true);
    setFormError(null);

    const payload: AddressPayload = {
      label: formLabel.trim(),
      address: formAddress.trim(),
      lat: formLat,
      lng: formLng,
      isDefault: formIsDefault,
    };

    try {
      if (editingAddress) {
        const id = editingAddress._id || editingAddress.id;
        if (!id) throw new Error('Missing address id.');
        await addressService.updateAddress(id, payload, token);
      } else {
        await addressService.createAddress(payload, token);
      }

      setIsModalOpen(false);
      await loadAddresses();
      onAddressUpdated?.();
    } catch (err: any) {
      setFormError(err.message || 'Failed to save address.');
    } finally {
      setSaving(false);
    }
  };

  const handleSetDefault = async (item: AddressItem) => {
    const id = item._id || item.id;
    if (!id) return;
    try {
      await addressService.setDefaultAddress(id, token);
      await loadAddresses();
      onAddressUpdated?.();
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Failed to set default address.');
    }
  };

  const handleDelete = (item: AddressItem) => {
    const id = item._id || item.id;
    if (!id) return;

    Alert.alert(
      'Delete Address',
      `Are you sure you want to delete "${item.label}"?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              await addressService.deleteAddress(id, token);
              await loadAddresses();
              onAddressUpdated?.();
            } catch (err: any) {
              Alert.alert('Error', err.message || 'Failed to delete address.');
            }
          },
        },
      ]
    );
  };

  const renderItem = ({ item }: { item: AddressItem }) => {
    const isDef = Boolean(item.isDefault);
    return (
      <View
        style={[
          styles.addressCard,
          {
            backgroundColor: isDark ? theme.colors.surface : '#FFFFFF',
            borderColor: isDef
              ? '#FFE500'
              : isDark
              ? theme.colors.border
              : '#E5E7EB',
          },
        ]}
      >
        <View style={styles.cardHeader}>
          <View style={styles.labelGroup}>
            <Ionicons
              name={
                item.label?.toLowerCase().includes('home')
                  ? 'home-outline'
                  : item.label?.toLowerCase().includes('work') ||
                    item.label?.toLowerCase().includes('office')
                  ? 'briefcase-outline'
                  : 'location-outline'
              }
              size={18}
              color={isDark ? theme.colors.textPrimary : '#171717'}
            />
            <Text
              style={[
                styles.labelTitle,
                { color: isDark ? theme.colors.textPrimary : '#171717' },
              ]}
            >
              {item.label}
            </Text>
            {isDef && (
              <View style={styles.defaultBadge}>
                <Text style={styles.defaultBadgeText}>DEFAULT</Text>
              </View>
            )}
          </View>

          {/* Quick Actions */}
          <View style={styles.headerActions}>
            <TouchableOpacity
              onPress={() => openEditModal(item)}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              style={styles.actionIconBtn}
              accessibilityLabel={`Edit ${item.label}`}
            >
              <Ionicons
                name="pencil-outline"
                size={16}
                color={isDark ? theme.colors.textSecondary : '#4B5563'}
              />
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => handleDelete(item)}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              style={styles.actionIconBtn}
              accessibilityLabel={`Delete ${item.label}`}
            >
              <Ionicons name="trash-outline" size={16} color="#E52222" />
            </TouchableOpacity>
          </View>
        </View>

        <Text
          style={[
            styles.addressText,
            { color: isDark ? theme.colors.textSecondary : '#4B5563' },
          ]}
        >
          {item.address}
        </Text>

        <View style={styles.cardFooter}>
          <Text
            style={[
              styles.coordsText,
              { color: isDark ? '#6B7280' : '#9CA3AF' },
            ]}
          >
            GPS: {Number(item.lat).toFixed(4)}, {Number(item.lng).toFixed(4)}
          </Text>

          {!isDef && (
            <TouchableOpacity
              onPress={() => handleSetDefault(item)}
              activeOpacity={0.7}
              style={styles.makeDefaultBtn}
            >
              <Text style={styles.makeDefaultText}>Set as default</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    );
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
      />
      {/* Header with notch clearance */}
      <View
        style={[
          styles.header,
          {
            paddingTop: topInset + 8,
            backgroundColor: isDark ? theme.colors.surface : '#FFFFFF',
            borderBottomColor: isDark ? theme.colors.border : '#F3F4F6',
          },
        ]}
      >
        <View style={styles.headerRow}>
          <TouchableOpacity
            style={[
              styles.backButton,
              { backgroundColor: isDark ? theme.colors.background : '#F3F4F6' },
            ]}
            onPress={onBack}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Go back to Profile"
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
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
              Your Addresses
            </Text>
          </View>

          <TouchableOpacity
            style={styles.addHeaderBtn}
            onPress={openAddModal}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Add new address"
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <Ionicons name="add" size={22} color="#171717" />
          </TouchableOpacity>
        </View>
      </View>

      {/* Main List */}
      {loading ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color="#FFE500" />
          <Text
            style={[
              styles.loadingText,
              { color: isDark ? theme.colors.textSecondary : '#6B7280' },
            ]}
          >
            Loading saved addresses...
          </Text>
        </View>
      ) : errorMessage ? (
        <View style={styles.centerContainer}>
          <Ionicons name="alert-circle-outline" size={42} color="#E52222" />
          <Text style={styles.errorBanner}>{errorMessage}</Text>
          <TouchableOpacity style={styles.retryBtn} onPress={loadAddresses}>
            <Text style={styles.retryBtnText}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : addresses.length === 0 ? (
        <View style={styles.centerContainer}>
          <View style={styles.emptyIconCircle}>
            <Ionicons name="location-outline" size={36} color="#6B7280" />
          </View>
          <Text
            style={[
              styles.emptyTitle,
              { color: isDark ? theme.colors.textPrimary : '#171717' },
            ]}
          >
            No Addresses Saved
          </Text>
          <Text
            style={[
              styles.emptySubtitle,
              { color: isDark ? theme.colors.textSecondary : '#6B7280' },
            ]}
          >
            Add your delivery location for fast, seamless grocery checkouts.
          </Text>
          <TouchableOpacity
            style={styles.emptyAddBtn}
            onPress={openAddModal}
            activeOpacity={0.8}
          >
            <Ionicons name="add" size={18} color="#171717" style={{ marginRight: 4 }} />
            <Text style={styles.emptyAddBtnText}>Add New Address</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <FlatList
          data={addresses}
          keyExtractor={(item, index) => item._id || item.id || String(index)}
          renderItem={renderItem}
          contentContainerStyle={styles.listContent}
          refreshing={refreshing}
          onRefresh={handleRefresh}
        />
      )}

      {/* Add / Edit Modal */}
      <Modal
        visible={isModalOpen}
        animationType="slide"
        transparent
        onRequestClose={() => setIsModalOpen(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={[
            styles.modalOverlay,
            Platform.OS === 'android' && keyboardHeight > 0
              ? { paddingBottom: keyboardHeight }
              : null,
          ]}
        >
          <View
            style={[
              styles.modalSheet,
              {
                backgroundColor: isDark ? theme.colors.surface : '#FFFFFF',
                borderColor: isDark ? theme.colors.border : '#E5E7EB',
              },
            ]}
          >
            <View style={styles.sheetHeader}>
              <Text
                style={[
                  styles.sheetTitle,
                  { color: isDark ? theme.colors.textPrimary : '#171717' },
                ]}
              >
                {editingAddress ? 'Edit Address' : 'Add New Address'}
              </Text>
              <TouchableOpacity
                onPress={() => setIsModalOpen(false)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Ionicons
                  name="close"
                  size={22}
                  color={isDark ? theme.colors.textPrimary : '#171717'}
                />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              {formError && (
                <View style={styles.modalErrorBox}>
                  <Ionicons name="warning-outline" size={16} color="#DC2626" />
                  <Text style={styles.modalErrorText}>{formError}</Text>
                </View>
              )}

              {/* Label quick selector */}
              <Text
                style={[
                  styles.inputLabel,
                  { color: isDark ? theme.colors.textSecondary : '#4B5563' },
                ]}
              >
                Address Label
              </Text>
              <View style={styles.labelChips}>
                {['Home', 'Work', 'Other'].map((lbl) => (
                  <TouchableOpacity
                    key={lbl}
                    style={[
                      styles.chip,
                      {
                        backgroundColor:
                          formLabel === lbl
                            ? '#FFE500'
                            : isDark
                            ? theme.colors.background
                            : '#F3F4F6',
                        borderColor:
                          formLabel === lbl
                            ? '#FFE500'
                            : isDark
                            ? theme.colors.border
                            : '#E5E7EB',
                      },
                    ]}
                    onPress={() => setFormLabel(lbl)}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        formLabel === lbl && styles.chipTextActive,
                      ]}
                    >
                      {lbl}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              {/* Address full text */}
              <Text
                style={[
                  styles.inputLabel,
                  { color: isDark ? theme.colors.textSecondary : '#4B5563' },
                ]}
              >
                Delivery Address Details
              </Text>
              <TextInput
                style={[
                  styles.textInputArea,
                  {
                    backgroundColor: isDark
                      ? theme.colors.background
                      : '#F9FAFB',
                    borderColor: isDark ? theme.colors.border : '#E5E7EB',
                    color: isDark ? theme.colors.textPrimary : '#171717',
                  },
                ]}
                placeholder="House/Flat No, Landmark, Area, Nagaon"
                placeholderTextColor={isDark ? '#6B7280' : '#9CA3AF'}
                value={formAddress}
                onChangeText={setFormAddress}
                multiline
                numberOfLines={3}
              />

              {/* GPS Coordinates & Current Location Fetch */}
              <View style={styles.gpsRow}>
                <View style={{ flex: 1 }}>
                  <Text
                    style={[
                      styles.inputLabel,
                      {
                        color: isDark ? theme.colors.textSecondary : '#4B5563',
                      },
                    ]}
                  >
                    GPS Location
                  </Text>
                  <Text
                    style={[
                      styles.gpsDisplay,
                      { color: isDark ? '#9CA3AF' : '#6B7280' },
                    ]}
                  >
                    {formLat.toFixed(4)}, {formLng.toFixed(4)}
                  </Text>
                </View>

                <TouchableOpacity
                  style={[
                    styles.useGpsBtn,
                    {
                      backgroundColor: isDark
                        ? theme.colors.background
                        : '#EFF6FF',
                      borderColor: '#93C5FD',
                    },
                  ]}
                  onPress={handleUseCurrentLocation}
                  disabled={locating}
                >
                  {locating ? (
                    <ActivityIndicator size="small" color="#2563EB" />
                  ) : (
                    <>
                      <Ionicons
                        name="navigate-outline"
                        size={14}
                        color="#2563EB"
                        style={{ marginRight: 4 }}
                      />
                      <Text style={styles.useGpsText}>Use GPS</Text>
                    </>
                  )}
                </TouchableOpacity>
              </View>

              {/* Make Default Toggle */}
              <TouchableOpacity
                style={styles.checkboxRow}
                onPress={() => setFormIsDefault(!formIsDefault)}
                activeOpacity={0.7}
              >
                <Ionicons
                  name={formIsDefault ? 'checkbox' : 'square-outline'}
                  size={20}
                  color={formIsDefault ? '#171717' : '#9CA3AF'}
                />
                <Text
                  style={[
                    styles.checkboxLabel,
                    { color: isDark ? theme.colors.textPrimary : '#171717' },
                  ]}
                >
                  Set as default delivery address
                </Text>
              </TouchableOpacity>

            </ScrollView>

            {/* Save Button pinned above keyboard */}
            <TouchableOpacity
              style={[styles.saveBtn, saving && { opacity: 0.7 }]}
              onPress={handleSaveAddress}
              disabled={saving}
              activeOpacity={0.8}
            >
              {saving ? (
                <ActivityIndicator color="#171717" />
              ) : (
                <Text style={styles.saveBtnText}>
                  {editingAddress ? 'Update Address' : 'Save Address'}
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  header: {
    paddingBottom: 10,
    borderBottomWidth: 1,
    zIndex: 10,
  },
  headerRow: {
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    position: 'relative',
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
  },
  addHeaderBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#FFE500',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
  listContent: {
    padding: 16,
    gap: 12,
  },
  centerContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  loadingText: {
    marginTop: 10,
    fontSize: 14,
  },
  errorBanner: {
    color: '#DC2626',
    fontSize: 14,
    textAlign: 'center',
    marginVertical: 12,
  },
  retryBtn: {
    backgroundColor: '#171717',
    paddingVertical: 10,
    paddingHorizontal: 20,
    borderRadius: 10,
  },
  retryBtnText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 14,
  },
  emptyIconCircle: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: '800',
    marginBottom: 6,
  },
  emptySubtitle: {
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 18,
    maxWidth: 280,
    marginBottom: 20,
  },
  emptyAddBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFE500',
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderRadius: 12,
  },
  emptyAddBtnText: {
    fontSize: 14,
    fontWeight: '800',
    color: '#171717',
  },
  addressCard: {
    borderRadius: 16,
    borderWidth: 1.5,
    padding: 16,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  labelGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  labelTitle: {
    fontSize: 16,
    fontWeight: '800',
  },
  defaultBadge: {
    backgroundColor: '#FEF08A',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  defaultBadgeText: {
    color: '#854D0E',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  actionIconBtn: {
    padding: 4,
  },
  addressText: {
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 10,
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(0,0,0,0.06)',
  },
  coordsText: {
    fontSize: 11,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
  },
  makeDefaultBtn: {
    paddingVertical: 2,
  },
  makeDefaultText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#2563EB',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    padding: 20,
    maxHeight: '85%',
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  sheetTitle: {
    fontSize: 18,
    fontWeight: '800',
  },
  modalErrorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEE2E2',
    padding: 10,
    borderRadius: 10,
    marginBottom: 12,
  },
  modalErrorText: {
    color: '#DC2626',
    fontSize: 12,
    marginLeft: 6,
    flex: 1,
  },
  inputLabel: {
    fontSize: 13,
    fontWeight: '700',
    marginBottom: 6,
  },
  labelChips: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 14,
  },
  chip: {
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: 10,
    borderWidth: 1,
  },
  chipText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#4B5563',
  },
  chipTextActive: {
    color: '#171717',
    fontWeight: '800',
  },
  textInputArea: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 12,
    fontSize: 14,
    textAlignVertical: 'top',
    minHeight: 70,
    marginBottom: 14,
  },
  gpsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  gpsDisplay: {
    fontSize: 12,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    marginTop: 2,
  },
  useGpsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
  },
  useGpsText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#2563EB',
  },
  checkboxRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 20,
    gap: 8,
  },
  checkboxLabel: {
    fontSize: 14,
    fontWeight: '600',
  },
  saveBtn: {
    backgroundColor: '#FFE500',
    paddingVertical: 14,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  saveBtnText: {
    color: '#171717',
    fontSize: 15,
    fontWeight: '800',
  },
});
