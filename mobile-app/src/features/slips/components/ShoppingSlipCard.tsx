import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  Image,
  TouchableOpacity,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ShoppingSlipData, getSlipStatusMeta } from '../../../services/shoppingSlipService';
import { optimizeCloudinaryImageUrl } from '../../../utils/mediaUrl';

interface ShoppingSlipCardProps {
  slip: ShoppingSlipData;
  onPress: (slip: ShoppingSlipData) => void;
}

export function formatSlipDate(dateStr?: string): string {
  if (!dateStr) return '';
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return dateStr;
  }
}

export const ShoppingSlipCard: React.FC<ShoppingSlipCardProps> = ({ slip, onPress }) => {
  const statusMeta = getSlipStatusMeta(slip.status);
  const shortId = (slip._id || slip.id || '').slice(-6).toUpperCase();
  const dateFormatted = formatSlipDate(slip.createdAt);

  return (
    <TouchableOpacity
      style={styles.card}
      onPress={() => onPress(slip)}
      activeOpacity={0.8}
      accessibilityRole="button"
      accessibilityLabel={`Shopping slip from ${slip.shop?.name || 'Local Store'}`}
    >
      <View style={styles.topRow}>
        <View style={styles.headerLeft}>
          <Text style={styles.storeName} numberOfLines={1}>
            {slip.shop?.name || 'Local Store'}
          </Text>
          <Text style={styles.dateText}>{dateFormatted} • #{shortId}</Text>
        </View>

        <View
          style={[
            styles.statusBadge,
            { backgroundColor: statusMeta.bgColor, borderColor: statusMeta.borderColor },
          ]}
        >
          <Ionicons name={statusMeta.icon as any} size={13} color={statusMeta.textColor} style={{ marginRight: 4 }} />
          <Text style={[styles.statusText, { color: statusMeta.textColor }]}>
            {statusMeta.label}
          </Text>
        </View>
      </View>

      <View style={styles.divider} />

      <View style={styles.contentRow}>
        <View style={styles.thumbnailWrapper}>
          {slip.imageUrl ? (
            <Image
              source={{ uri: optimizeCloudinaryImageUrl(slip.imageUrl, 320) }}
              style={styles.thumbnail}
              resizeMode="cover"
            />
          ) : (
            <View style={styles.placeholderThumbnail}>
              <Ionicons name="document-text" size={24} color="#9CA3AF" />
            </View>
          )}
        </View>

        <View style={styles.infoCol}>
          {!!slip.notes && (
            <Text style={styles.notesText} numberOfLines={2}>
              "{slip.notes}"
            </Text>
          )}

          {slip.status === 'quoted' && slip.totalQuotedAmount ? (
            <View style={styles.quoteRow}>
              <Text style={styles.quoteLabel}>Quoted Amount:</Text>
              <Text style={styles.quoteAmount}>₹{slip.totalQuotedAmount}</Text>
            </View>
          ) : (
            <Text style={styles.statusDesc} numberOfLines={2}>
              {statusMeta.description}
            </Text>
          )}

          <View style={styles.viewRow}>
            <Text style={styles.viewText}>View Slip Details</Text>
            <Ionicons name="chevron-forward" size={14} color="#171717" />
          </View>
        </View>
      </View>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: '#E5E7EB',
    padding: 14,
    marginVertical: 6,
    shadowColor: '#000',
    shadowOpacity: 0.04,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  headerLeft: {
    flex: 1,
    marginRight: 8,
  },
  storeName: {
    fontSize: 15,
    fontWeight: '800',
    color: '#111827',
  },
  dateText: {
    fontSize: 11,
    color: '#6B7280',
    marginTop: 2,
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 10,
    borderWidth: 1,
  },
  statusText: {
    fontSize: 11,
    fontWeight: '700',
  },
  divider: {
    height: 1,
    backgroundColor: '#F3F4F6',
    marginVertical: 10,
  },
  contentRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  thumbnailWrapper: {
    width: 60,
    height: 60,
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: '#F3F4F6',
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  thumbnail: {
    width: '100%',
    height: '100%',
  },
  placeholderThumbnail: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  infoCol: {
    flex: 1,
    marginLeft: 12,
  },
  notesText: {
    fontSize: 12,
    fontStyle: 'italic',
    color: '#4B5563',
    marginBottom: 4,
  },
  quoteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  quoteLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: '#374151',
    marginRight: 6,
  },
  quoteAmount: {
    fontSize: 15,
    fontWeight: '800',
    color: '#15803D',
  },
  statusDesc: {
    fontSize: 12,
    color: '#6B7280',
    marginBottom: 4,
    lineHeight: 16,
  },
  viewRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  viewText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#171717',
    marginRight: 2,
  },
});
