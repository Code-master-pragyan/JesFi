import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Linking } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

export interface RiderInfo {
  id: string;
  name: string;
  phone?: string;
}

interface RiderInformationCardProps {
  rider?: RiderInfo | null;
  isOutForDelivery?: boolean;
}

export const RiderInformationCard: React.FC<RiderInformationCardProps> = ({
  rider,
  isOutForDelivery,
}) => {
  const handleCallRider = () => {
    if (rider?.phone) {
      Linking.openURL(`tel:${rider.phone}`).catch(() => {});
    }
  };

  if (!rider || !rider.name) {
    return (
      <View style={styles.container}>
        <View style={styles.unassignedWrap}>
          <View style={styles.unassignedIconNode}>
            <Ionicons name="person-outline" size={16} color="#6B7280" />
          </View>
          <View style={styles.unassignedTextWrap}>
            <Text style={styles.unassignedTitle}>Delivery Partner</Text>
            <Text style={styles.unassignedDesc}>
              A delivery partner will be assigned when your order is ready for pickup.
            </Text>
          </View>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.cardHeader}>
        <Text style={styles.sectionTitle}>Delivery Partner</Text>
        {isOutForDelivery && (
          <View style={styles.liveTag}>
            <Text style={styles.liveTagText}>On the Way</Text>
          </View>
        )}
      </View>

      <View style={styles.riderRow}>
        <View style={styles.avatarNode}>
          <Ionicons name="bicycle" size={18} color="#171717" />
        </View>

        <View style={styles.riderDetails}>
          <Text style={styles.riderName}>{rider.name}</Text>
          <Text style={styles.riderRole}>JesFi Delivery Partner</Text>
          {!!rider.phone && (
            <Text style={styles.riderPhone}>{rider.phone}</Text>
          )}
        </View>

        {!!rider.phone && (
          <TouchableOpacity
            style={styles.callButton}
            onPress={handleCallRider}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={`Call ${rider.name}`}
          >
            <Ionicons name="call" size={14} color="#171717" />
            <Text style={styles.callButtonText}>Call</Text>
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    marginBottom: 10,
    width: '100%',
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#111827',
  },
  liveTag: {
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  liveTagText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#B45309',
  },
  riderRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  avatarNode: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#FFE500',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  riderDetails: {
    flex: 1,
  },
  riderName: {
    fontSize: 13,
    fontWeight: '700',
    color: '#111827',
  },
  riderRole: {
    fontSize: 11,
    color: '#6B7280',
    marginTop: 1,
  },
  riderPhone: {
    fontSize: 11,
    color: '#4B5563',
    marginTop: 1,
    fontWeight: '500',
  },
  callButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFE500',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
  },
  callButtonText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#171717',
    marginLeft: 4,
  },
  unassignedWrap: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  unassignedIconNode: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  unassignedTextWrap: {
    flex: 1,
  },
  unassignedTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#374151',
  },
  unassignedDesc: {
    fontSize: 11,
    color: '#6B7280',
    lineHeight: 15,
    marginTop: 1,
  },
});
