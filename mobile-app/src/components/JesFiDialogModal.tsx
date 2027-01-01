import React from 'react';
import {
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View
} from 'react-native';
import { BRAND_COLORS } from '../design-system/theme/colors';
import { Icon, IconName } from '../design-system/components/Navigation/Icon';

export interface JesFiDialogModalProps {
  visible: boolean;
  title: string;
  message: string;
  icon?: IconName;
  confirmText?: string;
  cancelText?: string;
  onConfirm?: () => void;
  onClose: () => void;
}

export const JesFiDialogModal: React.FC<JesFiDialogModalProps> = ({
  visible,
  title,
  message,
  icon = 'cart-outline',
  confirmText = 'OK',
  cancelText,
  onConfirm,
  onClose
}) => {
  if (!visible) return null;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <TouchableWithoutFeedback onPress={onClose}>
        <View style={styles.backdrop}>
          <TouchableWithoutFeedback>
            <View style={styles.card}>
              <View style={styles.iconCircle}>
                <Icon name={icon} size={26} color={BRAND_COLORS.charcoal} />
              </View>

              <Text style={styles.title}>{title}</Text>
              <Text style={styles.message}>{message}</Text>

              <View style={styles.actions}>
                {Boolean(cancelText) && (
                  <TouchableOpacity
                    activeOpacity={0.85}
                    onPress={onClose}
                    style={[styles.btn, styles.cancelBtn]}
                  >
                    <Text style={styles.cancelBtnText}>{cancelText}</Text>
                  </TouchableOpacity>
                )}

                <TouchableOpacity
                  activeOpacity={0.85}
                  onPress={() => {
                    onClose();
                    if (onConfirm) onConfirm();
                  }}
                  style={[styles.btn, styles.confirmBtn, !cancelText && styles.singleBtn]}
                >
                  <Text style={styles.confirmBtnText}>{confirmText}</Text>
                </TouchableOpacity>
              </View>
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
    backgroundColor: 'rgba(15, 23, 42, 0.48)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 24
  },
  card: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    paddingHorizontal: 22,
    paddingTop: 24,
    paddingBottom: 20,
    alignItems: 'center',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.16,
    shadowRadius: 24,
    elevation: 12
  },
  iconCircle: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: '#FFF5B8',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14
  },
  title: {
    fontSize: 18,
    fontWeight: '800',
    color: BRAND_COLORS.charcoal,
    textAlign: 'center',
    marginBottom: 8
  },
  message: {
    fontSize: 13.5,
    lineHeight: 20,
    color: '#4B5563',
    textAlign: 'center',
    marginBottom: 20
  },
  actions: {
    flexDirection: 'row',
    width: '100%',
    gap: 10
  },
  btn: {
    flex: 1,
    height: 46,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12
  },
  singleBtn: {
    flex: 1
  },
  cancelBtn: {
    backgroundColor: '#F3F4F6'
  },
  cancelBtnText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#374151',
    textAlign: 'center'
  },
  confirmBtn: {
    backgroundColor: BRAND_COLORS.yellow
  },
  confirmBtnText: {
    fontSize: 13.5,
    fontWeight: '800',
    color: BRAND_COLORS.charcoal,
    textAlign: 'center'
  }
});

export default JesFiDialogModal;
