import React from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View,
} from 'react-native';
import { BRAND_COLORS } from '../../../design-system/theme/colors';
import { Icon } from '../../../design-system/components/Navigation/Icon';
import { AddressItem } from '../../../services/checkoutService';

export interface LocationPickerModalProps {
  visible: boolean;
  onClose: () => void;
  savedAddresses: AddressItem[];
  selectedAddressId?: string | null;
  currentAddressText?: string;
  currentCoords?: { lat: number; lng: number } | null;
  onSelectSavedAddress: (address: AddressItem) => void;
  onUseCurrentLocation: () => Promise<void> | void;
  isLocating?: boolean;
  onManageAddresses?: () => void;
}

export const LocationPickerModal: React.FC<LocationPickerModalProps> = ({
  visible,
  onClose,
  savedAddresses = [],
  selectedAddressId,
  currentAddressText,
  currentCoords,
  onSelectSavedAddress,
  onUseCurrentLocation,
  isLocating = false,
  onManageAddresses,
}) => {
  const getAddressIcon = (label: string) => {
    const l = (label || '').toLowerCase();
    if (l.includes('home')) return 'home-outline';
    if (l.includes('work') || l.includes('office')) return 'briefcase-outline';
    return 'location-outline';
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <TouchableWithoutFeedback onPress={onClose}>
        <View style={styles.backdrop}>
          <TouchableWithoutFeedback onPress={(e) => e.stopPropagation()}>
            <View style={styles.sheetContainer}>
              {/* Grab Handle */}
              <View style={styles.handleContainer}>
                <View style={styles.handleBar} />
              </View>

              {/* Sheet Header */}
              <View style={styles.headerRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.headerTitle}>Delivery Location</Text>
                  <Text style={styles.headerSubtitle}>
                    Select your delivery destination in Darrang District
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={onClose}
                  style={styles.closeButton}
                  accessibilityRole="button"
                  accessibilityLabel="Close location picker"
                >
                  <Icon name="close" size={20} color="#4B5563" />
                </TouchableOpacity>
              </View>

              <ScrollView
                style={styles.scrollContent}
                contentContainerStyle={styles.scrollContentContainer}
                showsVerticalScrollIndicator={false}
              >
                {/* 1. Primary Action: Use Current Location (GPS) */}
                <TouchableOpacity
                  activeOpacity={0.8}
                  onPress={onUseCurrentLocation}
                  disabled={isLocating}
                  style={[
                    styles.currentLocationCard,
                    isLocating && styles.currentLocationCardDisabled,
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel="Use Current GPS Location"
                >
                  <View style={styles.currentLocationLeft}>
                    <View style={styles.gpsIconCircle}>
                      {isLocating ? (
                        <ActivityIndicator size="small" color="#166534" />
                      ) : (
                        <Icon name="navigate" size={18} color="#166534" />
                      )}
                    </View>
                    <View style={styles.gpsTextColumn}>
                      <View style={styles.gpsTitleRow}>
                        <Text style={styles.gpsTitleText}>Use Current Location</Text>
                        <View style={styles.autoSavedBadge}>
                          <Text style={styles.autoSavedBadgeText}>Auto-Save Profile</Text>
                        </View>
                      </View>
                      <Text style={styles.gpsSubtitleText}>
                        {isLocating
                          ? 'Detecting high-accuracy GPS coordinates...'
                          : 'Pinpoints your exact location for fastest doorstep delivery'}
                      </Text>
                    </View>
                  </View>
                  <Icon name="chevron-forward" size={16} color="#15803D" />
                </TouchableOpacity>

                {/* Section Separator */}
                <View style={styles.dividerRow}>
                  <View style={styles.dividerLine} />
                  <Text style={styles.dividerText}>OR SELECT SAVED ADDRESS</Text>
                  <View style={styles.dividerLine} />
                </View>

                {/* 2. Saved Addresses List */}
                {savedAddresses.length > 0 ? (
                  <View style={styles.addressList}>
                    {savedAddresses.map((addr) => {
                      const addrId = addr.id || addr._id || '';
                      const isSelected = selectedAddressId === addrId;
                      const hasGps = addr.lat && addr.lng;

                      return (
                        <TouchableOpacity
                          key={addrId}
                          activeOpacity={0.7}
                          onPress={() => onSelectSavedAddress(addr)}
                          style={[
                            styles.addressCard,
                            isSelected && styles.addressCardSelected,
                          ]}
                          accessibilityRole="button"
                          accessibilityLabel={`Select ${addr.label} address: ${addr.address}`}
                        >
                          <View style={styles.addressCardLeft}>
                            <View
                              style={[
                                styles.addressIconBox,
                                isSelected && styles.addressIconBoxSelected,
                              ]}
                            >
                              <Icon
                                name={getAddressIcon(addr.label)}
                                size={18}
                                color={isSelected ? '#171717' : '#4B5563'}
                              />
                            </View>
                            <View style={styles.addressInfoCol}>
                              <View style={styles.addressLabelRow}>
                                <Text style={styles.addressLabelText}>
                                  {addr.label}
                                </Text>
                                {addr.isDefault && (
                                  <View style={styles.defaultPill}>
                                    <Text style={styles.defaultPillText}>
                                      DEFAULT
                                    </Text>
                                  </View>
                                )}
                              </View>
                              <Text
                                style={styles.addressDetailText}
                                numberOfLines={2}
                              >
                                {addr.address}
                              </Text>
                              {hasGps && (
                                <Text style={styles.gpsCoordsText}>
                                  📍 GPS: {Number(addr.lat).toFixed(4)}° N,{' '}
                                  {Number(addr.lng).toFixed(4)}° E
                                </Text>
                              )}
                            </View>
                          </View>

                          <View
                            style={[
                              styles.radioCircle,
                              isSelected && styles.radioCircleSelected,
                            ]}
                          >
                            {isSelected && (
                              <View style={styles.radioInnerDot} />
                            )}
                          </View>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                ) : (
                  <View style={styles.emptySavedBox}>
                    <Icon name="location-outline" size={24} color="#9CA3AF" />
                    <Text style={styles.emptySavedTitle}>No saved addresses yet</Text>
                    <Text style={styles.emptySavedText}>
                      Tap "Use Current Location" above to detect and automatically save your delivery address.
                    </Text>
                  </View>
                )}

                {/* 3. Manage Addresses Button */}
                {onManageAddresses && (
                  <TouchableOpacity
                    activeOpacity={0.7}
                    onPress={onManageAddresses}
                    style={styles.manageButton}
                  >
                    <Icon name="add-circle-outline" size={17} color="#171717" style={{ marginRight: 6 }} />
                    <Text style={styles.manageButtonText}>Manage or Add New Address</Text>
                  </TouchableOpacity>
                )}
              </ScrollView>
            </View>
          </TouchableWithoutFeedback>
        </View>
      </TouchableWithoutFeedback>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    justifyContent: 'flex-end',
  },
  sheetContainer: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '85%',
    minHeight: 380,
    paddingBottom: Platform.OS === 'ios' ? 36 : 24,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
    elevation: 20,
  },
  handleContainer: {
    alignItems: 'center',
    paddingTop: 10,
    paddingBottom: 6,
  },
  handleBar: {
    width: 40,
    height: 4.5,
    borderRadius: 3,
    backgroundColor: '#D1D5DB',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 4,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '900',
    color: '#171717',
    letterSpacing: -0.4,
  },
  headerSubtitle: {
    fontSize: 12,
    color: '#6B7280',
    marginTop: 2,
    fontWeight: '500',
  },
  closeButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 12,
  },
  scrollContent: {
    flexGrow: 1,
  },
  scrollContentContainer: {
    paddingHorizontal: 18,
    paddingTop: 14,
    paddingBottom: 20,
  },
  currentLocationCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F0FDF4',
    borderWidth: 1.5,
    borderColor: '#BBF7D0',
    borderRadius: 16,
    padding: 14,
    marginBottom: 16,
  },
  currentLocationCardDisabled: {
    opacity: 0.7,
  },
  currentLocationLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 10,
  },
  gpsIconCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#DCFCE7',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
    borderWidth: 1,
    borderColor: '#86EFAC',
  },
  gpsTextColumn: {
    flex: 1,
  },
  gpsTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  gpsTitleText: {
    fontSize: 14,
    fontWeight: '800',
    color: '#14532D',
  },
  autoSavedBadge: {
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 6,
    borderWidth: 0.8,
    borderColor: '#86EFAC',
  },
  autoSavedBadgeText: {
    fontSize: 9,
    fontWeight: '800',
    color: '#166534',
    textTransform: 'uppercase',
  },
  gpsSubtitleText: {
    fontSize: 11,
    color: '#15803D',
    marginTop: 2,
    lineHeight: 15,
    fontWeight: '500',
  },
  dividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 12,
  },
  dividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: '#E5E7EB',
  },
  dividerText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#9CA3AF',
    paddingHorizontal: 10,
    letterSpacing: 0.5,
  },
  addressList: {
    gap: 10,
  },
  addressCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F9FAFB',
    borderWidth: 1.2,
    borderColor: '#E5E7EB',
    borderRadius: 14,
    padding: 13,
  },
  addressCardSelected: {
    backgroundColor: '#FFFDF0',
    borderColor: '#FFE500',
    borderWidth: 1.5,
  },
  addressCardLeft: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    flex: 1,
    marginRight: 10,
  },
  addressIconBox: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#E5E7EB',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
    marginTop: 1,
  },
  addressIconBoxSelected: {
    backgroundColor: '#FFE500',
  },
  addressInfoCol: {
    flex: 1,
  },
  addressLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  addressLabelText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#171717',
  },
  defaultPill: {
    backgroundColor: '#E0E7FF',
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
  },
  defaultPillText: {
    fontSize: 8.5,
    fontWeight: '800',
    color: '#3730A3',
  },
  addressDetailText: {
    fontSize: 11.5,
    color: '#4B5563',
    marginTop: 2,
    lineHeight: 16,
  },
  gpsCoordsText: {
    fontSize: 10,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    color: '#16A34A',
    fontWeight: '600',
    marginTop: 3,
  },
  radioCircle: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: '#D1D5DB',
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioCircleSelected: {
    borderColor: '#171717',
    backgroundColor: '#FFE500',
  },
  radioInnerDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#171717',
  },
  emptySavedBox: {
    alignItems: 'center',
    paddingVertical: 24,
    paddingHorizontal: 16,
    backgroundColor: '#F9FAFB',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  emptySavedTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#4B5563',
    marginTop: 6,
  },
  emptySavedText: {
    fontSize: 11,
    color: '#9CA3AF',
    textAlign: 'center',
    marginTop: 4,
    lineHeight: 16,
  },
  manageButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F3F4F6',
    borderRadius: 12,
    paddingVertical: 12,
    marginTop: 16,
  },
  manageButtonText: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#171717',
  },
});
