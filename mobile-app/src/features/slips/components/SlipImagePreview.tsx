import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Image,
  TouchableOpacity,
  Modal,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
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
  const [isFullPreviewOpen, setIsFullPreviewOpen] = useState(false);
  const insets = useSafeAreaInsets();
  const formattedSize = image.fileSize
    ? `${(image.fileSize / 1024).toFixed(0)} KB`
    : null;

  return (
    <View style={styles.container}>
      <View style={styles.previewCard}>
        <TouchableOpacity
          style={styles.imageContainer}
          onPress={() => setIsFullPreviewOpen(true)}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel="View uploaded slip photo"
        >
          <Image
            source={{ uri: image.uri }}
            style={styles.image}
            resizeMode="cover"
          />
          <View style={styles.imageBadge}>
            <Ionicons name="checkmark-circle" size={14} color="#15803D" />
            <Text style={styles.imageBadgeText}>Done</Text>
          </View>
        </TouchableOpacity>

        <View style={styles.detailsContainer}>
          <Text style={styles.fileName} numberOfLines={1}>
            {image.fileName || 'shopping_slip.jpg'}
          </Text>
          <Text style={styles.fileSize}>
            {formattedSize ? `${formattedSize} • Tap photo to view` : 'Tap photo to view'}
          </Text>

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

      <Modal
        visible={isFullPreviewOpen}
        animationType="fade"
        transparent={false}
        onRequestClose={() => setIsFullPreviewOpen(false)}
      >
        <View style={styles.modalRoot}>
          <View style={[styles.modalHeader, { paddingTop: Math.max(insets.top, 20) + 12 }]}>
            <TouchableOpacity
              style={styles.modalActionBtn}
              onPress={() => {
                setIsFullPreviewOpen(false);
                if (!disabled) onChangeImage();
              }}
              activeOpacity={0.75}
              disabled={disabled}
            >
              <Ionicons name="refresh" size={16} color="#FFFFFF" style={{ marginRight: 6 }} />
              <Text style={styles.modalActionText}>Retake</Text>
            </TouchableOpacity>

            <Text style={styles.modalTitle}>Slip Preview</Text>

            <TouchableOpacity
              style={styles.modalDoneBtn}
              onPress={() => setIsFullPreviewOpen(false)}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel="Done"
            >
              <Text style={styles.modalDoneText}>Done</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.modalImageWrap}>
            <Image
              source={{ uri: image.uri }}
              style={styles.modalImage}
              resizeMode="contain"
            />
          </View>
        </View>
      </Modal>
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
  modalRoot: {
    flex: 1,
    backgroundColor: '#111827',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 14,
    backgroundColor: '#111827',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.1)',
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  modalActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: 'rgba(255,255,255,0.14)',
  },
  modalActionText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  modalDoneBtn: {
    backgroundColor: '#FFE500',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 8,
  },
  modalDoneText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#171717',
  },
  modalImageWrap: {
    flex: 1,
    padding: 16,
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalImage: {
    width: '100%',
    height: '100%',
  },
});
