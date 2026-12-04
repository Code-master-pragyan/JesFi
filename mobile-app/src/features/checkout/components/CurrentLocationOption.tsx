import React from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ViewStyle
} from 'react-native';
import { BRAND_COLORS } from '../../../design-system/theme/colors';
import { Icon } from '../../../design-system/components/Navigation/Icon';

export interface CurrentLocationOptionProps {
  onUseCurrentLocation: () => void;
  isLoading: boolean;
  activeCoords?: { lat: number; lng: number } | null;
  errorMessage?: string | null;
  style?: ViewStyle;
}

/**
 * Stage 3.3.3 — Current GPS Location Option
 * Offers instant hardware GPS acquisition with error guidance and status indicator.
 */
export const CurrentLocationOption: React.FC<CurrentLocationOptionProps> = ({
  onUseCurrentLocation,
  isLoading,
  activeCoords,
  errorMessage,
  style
}) => {
  return (
    <View style={[styles.container, style]}>
      <TouchableOpacity
        activeOpacity={0.8}
        onPress={onUseCurrentLocation}
        disabled={isLoading}
        style={[
          styles.actionBtn,
          isLoading && styles.actionBtnLoading
        ]}
        accessibilityRole="button"
        accessibilityLabel="Use current GPS location"
      >
        <View style={styles.iconCircle}>
          {isLoading ? (
            <ActivityIndicator size="small" color={BRAND_COLORS.charcoal} />
          ) : (
            <Icon name="locate" size={17} color={BRAND_COLORS.charcoal} />
          )}
        </View>

        <View style={styles.btnTextContent}>
          <Text style={styles.btnTitle}>Use Current Location</Text>
          <Text style={styles.btnSubtitle}>
            {isLoading
              ? 'Acquiring GPS coordinates from device...'
              : activeCoords
              ? 'Current GPS Location Detected'
              : 'Fast & accurate doorstep delivery via device GPS'}
          </Text>
        </View>

        {!isLoading && (
          <Icon name="chevron-forward" size={18} color="#9CA3AF" />
        )}
      </TouchableOpacity>

      {/* Error Notice */}
      {Boolean(errorMessage) && (
        <View style={styles.errorBox}>
          <Icon name="alert-circle-outline" size={14} color={BRAND_COLORS.red} style={{ marginRight: 6, marginTop: 1 }} />
          <Text style={styles.errorText}>{errorMessage}</Text>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginBottom: 12
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1.5,
    borderColor: '#E5E7EB',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 2,
    elevation: 1
  },
  actionBtnLoading: {
    borderColor: BRAND_COLORS.yellow,
    backgroundColor: '#FFFDF0'
  },
  iconCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: BRAND_COLORS.yellow,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12
  },
  btnTextContent: {
    flex: 1
  },
  btnTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: BRAND_COLORS.charcoal,
    marginBottom: 2
  },
  btnSubtitle: {
    fontSize: 12,
    color: '#6B7280',
    lineHeight: 16
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: '#FEE2E2',
    borderWidth: 1,
    borderColor: '#FCA5A5',
    borderRadius: 10,
    padding: 10,
    marginTop: 8
  },
  errorText: {
    fontSize: 12,
    color: '#991B1B',
    lineHeight: 16,
    flex: 1
  }
});

export default CurrentLocationOption;
