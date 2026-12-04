import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  Image,
  TouchableOpacity,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { PickedImageResult } from './SlipImagePicker';

interface SlipImagePreviewProps {
  image: PickedImageResult;
  onChangeImage: () => void;
  onRemoveImage: () => void;
  disabled?: boolean;
}

export const SlipImagePreview: React.FC<SlipImagePreviewProps> = ({
  image,
  onChangeImage,
  onRemoveImage,
  disabled = false,
}) => {
  const formattedSize = image.fileSize
    ? `${(image.fileSize / 1024).toFixed(0)} KB`
    : null;

  return (
    <View style={styles.container}>
      <View style={styles.previewCard}>
        <View style={styles.imageContainer}>
          <Image
            source={{ uri: image.uri }}
            style={styles.image}
            resizeMode="cover"
          />
          <View style={styles.imageBadge}>
            <Ionicons name="checkmark-circle" size={14} color="#15803D" />
            <Text style={styles.imageBadgeText}>Ready to Upload</Text>
          </View>
        </View>

        <View style={styles.detailsContainer}>
          <Text style={styles.fileName} numberOfLines={1}>
            {image.fileName || 'shopping_slip.jpg'}
          </Text>
          {!!formattedSize && (
            <Text style={styles.fileSize}>{formattedSize}</Text>
          )}

          <View style={styles.actionsRow}>
            <TouchableOpacity
              style={styles.changeBtn}
              onPress={onChangeImage}
              activeOpacity={0.7}
              disabled={disabled}
              accessibilityRole="button"
              accessibilityLabel="Change Image"
            >
              <Ionicons name="refresh" size={14} color="#171717" style={{ marginRight: 4 }} />
              <Text style={styles.changeBtnText}>Change</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.removeBtn}
              onPress={onRemoveImage}
              activeOpacity={0.7}
              disabled={disabled}
              accessibilityRole="button"
              accessibilityLabel="Remove Image"
            >
              <Ionicons name="trash-outline" size={14} color="#DC2626" style={{ marginRight: 4 }} />
              <Text style={styles.removeBtnText}>Remove</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginVertical: 10,
  },
  previewCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: '#E5E7EB',
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.04,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  imageContainer: {
    position: 'relative',
    width: 90,
    height: 110,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: '#F3F4F6',
  },
  image: {
    width: '100%',
    height: '100%',
  },
  imageBadge: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 3,
  },
  imageBadgeText: {
    fontSize: 9,
    fontWeight: '700',
    color: '#15803D',
    marginLeft: 3,
  },
  detailsContainer: {
    flex: 1,
    paddingLeft: 14,
  },
  fileName: {
    fontSize: 14,
    fontWeight: '700',
    color: '#111827',
    marginBottom: 2,
  },
  fileSize: {
    fontSize: 12,
    color: '#6B7280',
    marginBottom: 10,
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  changeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F3F4F6',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  changeBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#171717',
  },
  removeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEF2F2',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  removeBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#DC2626',
  },
});
