import React, { useState } from 'react';
import {
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  ViewStyle
} from 'react-native';
import { BRAND_COLORS } from '../../../design-system/theme/colors';
import { Icon } from '../../../design-system/components/Navigation/Icon';
import { AddressItem } from '../../../services/checkoutService';
import { SavedAddressCard } from './SavedAddressCard';
import { CurrentLocationOption } from './CurrentLocationOption';

export interface DeliveryAddressSectionProps {
  addresses: AddressItem[];
  selectedAddressId: string | null;
  onSelectAddress: (address: AddressItem) => void;
  onUseCurrentLocation: () => void;
  isLocating: boolean;
  locationError?: string | null;
  activeCoords?: { lat: number; lng: number } | null;
  customAddressText: string;
  onChangeCustomAddress: (text: string) => void;
  serviceabilityWarning?: string | null;
  style?: ViewStyle;
}

/**
 * Stage 3.3.3 — Delivery Address Section
 * Manages saved address selection, current GPS location, and manual address refinements.
 */
export const DeliveryAddressSection: React.FC<DeliveryAddressSectionProps> = ({
  addresses = [],
  selectedAddressId,
  onSelectAddress,
  onUseCurrentLocation,
  isLocating,
  locationError,
  activeCoords,
  customAddressText,
  onChangeCustomAddress,
  serviceabilityWarning,
  style
}) => {
  return (
    <View style={[styles.container, style]}>
      {/* Section Title */}
      <View style={styles.sectionHeader}>
        <View style={styles.titleWithIcon}>
          <Icon name="location-outline" size={18} color={BRAND_COLORS.charcoal} style={{ marginRight: 6 }} />
          <Text style={styles.sectionTitle}>Delivery Destination</Text>
        </View>
      </View>

      {/* Auto-filled Delivery Address Card (clean unified card with GPS verification) */}
      <View style={[styles.customInputCard, Boolean(activeCoords && customAddressText) && styles.activeLocationCard]}>
        <View style={styles.inputHeaderRow}>
          <Text style={styles.inputLabel}>
            Selected Delivery Address
          </Text>
          {Boolean(activeCoords && customAddressText) && (
            <View style={styles.gpsVerifiedBadge}>
              <Text style={styles.gpsVerifiedBadgeText}>GPS Locked</Text>
            </View>
          )}
        </View>
        <TextInput
          value={customAddressText}
          onChangeText={onChangeCustomAddress}
          placeholder="e.g., Flat 302, Green Valley Apartments, Near Town Hall"
          placeholderTextColor="#9CA3AF"
          multiline
          numberOfLines={2}
          style={styles.textInput}
        />
        {activeCoords ? (
          <View style={styles.coordsBadge}>
            <Icon name="checkmark-circle" size={13} color="#16A34A" style={{ marginRight: 4 }} />
            <Text style={styles.coordsBadgeText}>
              GPS Location Attached
            </Text>
          </View>
        ) : (
          <Text style={styles.coordsPromptText}>
            * Select a saved address below or tap "Use Current Location" to attach GPS delivery location.
          </Text>
        )}
      </View>

      {/* GPS Location Option */}
      <CurrentLocationOption
        onUseCurrentLocation={onUseCurrentLocation}
        isLoading={isLocating}
        activeCoords={activeCoords}
        errorMessage={locationError}
      />

      {/* Serviceability Warning */}
      {Boolean(serviceabilityWarning) && (
        <View style={styles.warningBox}>
          <Icon name="warning-outline" size={15} color="#B45309" style={{ marginRight: 6, marginTop: 1 }} />
          <Text style={styles.warningText}>{serviceabilityWarning}</Text>
        </View>
      )}

      {/* Saved Addresses List */}
      {addresses.length > 0 && (
        <View style={styles.savedList}>
          {addresses.map(addr => {
            const addrId = addr.id || addr._id || '';
            const isSelected = selectedAddressId === addrId;
            return (
              <SavedAddressCard
                key={addrId}
                address={addr}
                isSelected={isSelected}
                onSelect={onSelectAddress}
              />
            );
          })}
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginBottom: 20
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12
  },
  titleWithIcon: {
    flexDirection: 'row',
    alignItems: 'center'
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: BRAND_COLORS.charcoal
  },
  toggleBtn: {
    paddingVertical: 2,
    paddingHorizontal: 4
  },
  toggleBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#2563EB'
  },
  warningBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 10,
    padding: 10,
    marginBottom: 12
  },
  warningText: {
    fontSize: 12,
    color: '#92400E',
    lineHeight: 16,
    flex: 1
  },
  savedList: {
    marginBottom: 6
  },
  customInputCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1.5,
    borderColor: '#E5E7EB',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 2,
    elevation: 1,
    marginTop: 4,
    marginBottom: 14
  },
  inputHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6
  },
  inputLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#374151',
    flex: 1
  },
  textInput: {
    backgroundColor: '#F9FAFB',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    padding: 10,
    fontSize: 13,
    color: BRAND_COLORS.charcoal,
    textAlignVertical: 'top',
    minHeight: 52
  },
  coordsBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 8
  },
  coordsBadgeText: {
    fontSize: 11,
    color: '#16A34A',
    fontWeight: '600'
  },
  coordsPromptText: {
    fontSize: 11,
    color: '#B45309',
    marginTop: 6,
    lineHeight: 15
  },
  activeLocationCard: {
    borderColor: '#86EFAC',
    backgroundColor: '#FAFAF9',
    marginBottom: 14
  },
  activeLocationHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  activeLocationIconCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#DCFCE7',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
    marginTop: 2,
    borderWidth: 1,
    borderColor: '#86EFAC',
  },
  activeLocationTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#14532D',
  },
  gpsVerifiedBadge: {
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 5,
    borderWidth: 0.8,
    borderColor: '#86EFAC',
  },
  gpsVerifiedBadgeText: {
    fontSize: 9,
    fontWeight: '800',
    color: '#15803D',
    textTransform: 'uppercase',
  },
  activeLocationAddress: {
    fontSize: 12,
    color: '#166534',
    marginTop: 2,
    lineHeight: 16,
    fontWeight: '500',
  },
  activeLocationCoords: {
    fontSize: 10,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    color: '#15803D',
    fontWeight: '700',
    marginTop: 4,
  }
});

export default DeliveryAddressSection;
