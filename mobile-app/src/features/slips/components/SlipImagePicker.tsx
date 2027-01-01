import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Alert,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { validateSlipImage } from '../../../services/shoppingSlipService';

export interface PickedImageResult {
  uri: string;
  fileSize?: number;
  mimeType?: string;
  fileName?: string;
  width?: number;
  height?: number;
}

interface SlipImagePickerProps {
  onImageSelected: (image: PickedImageResult) => void;
  disabled?: boolean;
}

export const SlipImagePicker: React.FC<SlipImagePickerProps> = ({
  onImageSelected,
  disabled = false,
}) => {
  const [isProcessing, setIsProcessing] = useState<boolean>(false);

  const handleLaunchCamera = async () => {
    if (disabled || isProcessing) return;

    try {
      setIsProcessing(true);
      const permission = await ImagePicker.requestCameraPermissionsAsync();

      if (!permission.granted) {
        Alert.alert(
          'Camera Access Required',
          'Please allow camera access in your device settings to photograph your shopping slip.',
          [{ text: 'OK' }]
        );
        return;
      }

      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 0.85,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        const asset = result.assets[0];
        const validation = validateSlipImage({
          uri: asset.uri,
          fileSize: asset.fileSize,
          mimeType: asset.mimeType,
          fileName: asset.fileName || 'slip_camera.jpg',
        });

        if (!validation.valid) {
          Alert.alert('Invalid Image', validation.error || 'Please select a valid image.');
          return;
        }

        onImageSelected({
          uri: asset.uri,
          fileSize: asset.fileSize,
          mimeType: asset.mimeType || 'image/jpeg',
          fileName: asset.fileName || `slip_${Date.now()}.jpg`,
          width: asset.width,
          height: asset.height,
        });
      }
    } catch (err: any) {
      Alert.alert('Camera Error', err.message || 'Unable to open camera.');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleLaunchGallery = async () => {
    if (disabled || isProcessing) return;

    try {
      setIsProcessing(true);
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();

      if (!permission.granted) {
        Alert.alert(
          'Photo Library Access Required',
          'Please allow photo library access in your device settings to upload a saved shopping list.',
          [{ text: 'OK' }]
        );
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 0.85,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        const asset = result.assets[0];
        const validation = validateSlipImage({
          uri: asset.uri,
          fileSize: asset.fileSize,
          mimeType: asset.mimeType,
          fileName: asset.fileName || 'slip_gallery.jpg',
        });

        if (!validation.valid) {
          Alert.alert('Invalid Image', validation.error || 'Please select a valid image.');
          return;
        }

        onImageSelected({
          uri: asset.uri,
          fileSize: asset.fileSize,
          mimeType: asset.mimeType || 'image/jpeg',
          fileName: asset.fileName || `slip_${Date.now()}.jpg`,
          width: asset.width,
          height: asset.height,
        });
      }
    } catch (err: any) {
      Alert.alert('Gallery Error', err.message || 'Unable to access photo library.');
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <View style={styles.container}>
      <View style={styles.uploadBox}>
        <View style={styles.iconCircle}>
          <Ionicons name="document-text-outline" size={32} color="#171717" />
        </View>

        <Text style={styles.boxTitle}>Upload Handwritten List</Text>
        <Text style={styles.boxSubtitle}>
          Take a clear photo of your handwritten grocery list or pick an existing photo from your gallery.
        </Text>

        {isProcessing ? (
          <View style={styles.loadingRow}>
            <ActivityIndicator size="small" color="#171717" />
            <Text style={styles.loadingText}>Loading image...</Text>
          </View>
        ) : (
          <View style={styles.buttonRow}>
            <TouchableOpacity
              style={styles.actionBtnCamera}
              onPress={handleLaunchCamera}
              activeOpacity={0.8}
              disabled={disabled}
              accessibilityRole="button"
              accessibilityLabel="Take Photo with Camera"
            >
              <Ionicons name="camera" size={18} color="#171717" style={{ marginRight: 6 }} />
              <Text style={styles.actionBtnCameraText}>Take Photo</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.actionBtnGallery}
              onPress={handleLaunchGallery}
              activeOpacity={0.8}
              disabled={disabled}
              accessibilityRole="button"
              accessibilityLabel="Choose from Gallery"
            >
              <Ionicons name="images-outline" size={18} color="#171717" style={{ marginRight: 6 }} />
              <Text style={styles.actionBtnGalleryText}>From Gallery</Text>
            </TouchableOpacity>
          </View>
        )}

        <Text style={styles.hintText}>Supported formats: JPEG, PNG, WebP (Max 5 MB)</Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginVertical: 10,
  },
  uploadBox: {
    backgroundColor: '#FFFDF0',
    borderRadius: 16,
    borderWidth: 2,
    borderColor: '#FFE500',
    borderStyle: 'dashed',
    padding: 20,
    alignItems: 'center',
  },
  iconCircle: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: '#FFE500',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  boxTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#171717',
    marginBottom: 6,
    textAlign: 'center',
  },
  boxSubtitle: {
    fontSize: 13,
    color: '#6B7280',
    textAlign: 'center',
    lineHeight: 18,
    marginBottom: 16,
    paddingHorizontal: 8,
  },
  buttonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 12,
  },
  actionBtnCamera: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFE500',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 12,
    shadowColor: '#000',
    shadowOpacity: 0.06,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
    elevation: 2,
  },
  actionBtnCameraText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#171717',
  },
  actionBtnGallery: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  actionBtnGalleryText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#171717',
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
  },
  loadingText: {
    fontSize: 13,
    color: '#6B7280',
    marginLeft: 8,
  },
  hintText: {
    fontSize: 11,
    color: '#9CA3AF',
    marginTop: 4,
  },
});
