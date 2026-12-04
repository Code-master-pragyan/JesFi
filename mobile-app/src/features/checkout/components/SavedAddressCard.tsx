import React from 'react';
import {
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ViewStyle
} from 'react-native';
import { BRAND_COLORS } from '../../../design-system/theme/colors';
import { Icon } from '../../../design-system/components/Navigation/Icon';
import { AddressItem } from '../../../services/checkoutService';

export interface SavedAddressCardProps {
  address: AddressItem;
  isSelected: boolean;
  onSelect: (address: AddressItem) => void;
  onEdit?: (address: AddressItem) => void;
  style?: ViewStyle;
}

/**
 * Stage 3.3.3 — Saved Address Card
 * Displays delivery address with label, full address text, default pill, and radio indicator.
 */
export const SavedAddressCard: React.FC<SavedAddressCardProps> = ({
  address,
  isSelected,
  onSelect,
  onEdit,
  style
}) => {
  const getIconForLabel = (label: string) => {
    const l = label.toLowerCase();
    if (l.includes('home')) return 'home-outline';
    if (l.includes('work') || l.includes('office')) return 'briefcase-outline';
    return 'location-outline';
  };

  return (
    <TouchableOpacity
      activeOpacity={0.75}
      onPress={() => onSelect(address)}
      style={[
        styles.card,
        isSelected && styles.cardSelected,
        style
      ]}
      accessibilityRole="radio"
      accessibilityState={{ selected: isSelected }}
      accessibilityLabel={`${address.label} address: ${address.address}`}
    >
      <View style={styles.headerRow}>
        <View style={styles.labelContainer}>
          <View style={[styles.iconBox, isSelected && styles.iconBoxSelected]}>
            <Icon
              name={getIconForLabel(address.label)}
              size={16}
              color={isSelected ? BRAND_COLORS.charcoal : '#6B7280'}
            />
          </View>
          <Text style={[styles.labelText, isSelected && styles.labelTextSelected]}>
            {address.label}
          </Text>
          {address.isDefault && (
            <View style={styles.defaultBadge}>
              <Text style={styles.defaultBadgeText}>DEFAULT</Text>
            </View>
          )}
        </View>

        {/* Radio Indicator */}
        <View style={[styles.radioCircle, isSelected && styles.radioCircleSelected]}>
          {isSelected && <View style={styles.radioInnerDot} />}
        </View>
      </View>

      {/* Address Details */}
      <Text style={styles.addressText} numberOfLines={3}>
        {address.address}
      </Text>

      {/* Footer Info & Edit Action */}
      <View style={styles.footerRow}>
        <View style={styles.gpsChip}>
          <Icon name="checkmark-circle" size={11} color="#15803D" style={{ marginRight: 3 }} />
          <Text style={styles.gpsText}>
            {address.lat && address.lng ? 'GPS Verified' : 'Location Saved'}
          </Text>
        </View>

        {onEdit && (
          <TouchableOpacity
            onPress={() => onEdit(address)}
            style={styles.editBtn}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Text style={styles.editText}>Edit</Text>
          </TouchableOpacity>
        )}
      </View>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1.5,
    borderColor: '#E5E7EB',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 2,
    elevation: 1
  },
  cardSelected: {
    borderColor: BRAND_COLORS.charcoal,
    backgroundColor: '#FFFDF0'
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6
  },
  labelContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1
  },
  iconBox: {
    width: 28,
    height: 28,
    borderRadius: 8,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 8
  },
  iconBoxSelected: {
    backgroundColor: BRAND_COLORS.yellow
  },
  labelText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#374151',
    marginRight: 6
  },
  labelTextSelected: {
    color: BRAND_COLORS.charcoal
  },
  defaultBadge: {
    backgroundColor: '#E5E7EB',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6
  },
  defaultBadgeText: {
    fontSize: 9,
    fontWeight: '800',
    color: '#4B5563',
    letterSpacing: 0.5
  },
  radioCircle: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.8,
    borderColor: '#D1D5DB',
    alignItems: 'center',
    justifyContent: 'center'
  },
  radioCircleSelected: {
    borderColor: BRAND_COLORS.charcoal
  },
  radioInnerDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: BRAND_COLORS.charcoal
  },
  addressText: {
    fontSize: 13,
    color: '#4B5563',
    lineHeight: 18,
    marginBottom: 8
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between'
  },
  gpsChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F9FAFB',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#F3F4F6'
  },
  gpsText: {
    fontSize: 11,
    color: '#6B7280',
    fontWeight: '500'
  },
  editBtn: {
    paddingHorizontal: 8,
    paddingVertical: 2
  },
  editText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#2563EB'
  }
});

export default SavedAddressCard;
