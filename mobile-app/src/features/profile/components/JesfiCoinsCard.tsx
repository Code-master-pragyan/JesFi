import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Modal,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../../design-system/theme/ThemeContext';

interface JesfiCoinsCardProps {
  coins: number;
  isLoading?: boolean;
  onRefresh?: () => void;
  onPress?: () => void;
}

export const JesfiCoinsCard: React.FC<JesfiCoinsCardProps> = ({
  coins,
  isLoading = false,
  onRefresh,
  onPress,
}) => {
  const { theme, isDark } = useTheme();
  const [modalVisible, setModalVisible] = useState(false);

  const handleAction = () => {
    if (onPress) {
      onPress();
    } else {
      setModalVisible(true);
    }
  };

  return (
    <View style={styles.outerContainer}>
      <TouchableOpacity
        activeOpacity={onPress ? 0.85 : 1}
        onPress={onPress ? handleAction : undefined}
        style={[
          styles.card,
          {
            backgroundColor: isDark ? '#232015' : '#FFFDF0',
            borderColor: isDark ? '#4D441E' : '#FFE866',
          },
        ]}
      >
        <View style={styles.topRow}>
          {/* Coin Icon & Label */}
          <View style={styles.titleGroup}>
            <View
              style={[
                styles.iconBadge,
                { backgroundColor: '#FFE500' },
              ]}
            >
              <Ionicons name="sparkles" size={16} color="#171717" />
            </View>
            <Text
              style={[
                styles.cardTitle,
                { color: isDark ? '#FFFBEB' : '#171717' },
              ]}
            >
              JesFi Coins
            </Text>
          </View>

          {/* Balance */}
          <View style={styles.balanceContainer}>
            {isLoading ? (
              <ActivityIndicator size="small" color="#D97706" />
            ) : (
              <View style={styles.balanceRow}>
                <Text
                  style={[
                    styles.balanceNumber,
                    { color: isDark ? '#FBBF24' : '#B45309' },
                  ]}
                >
                  {coins.toLocaleString()}
                </Text>
                <Text
                  style={[
                    styles.balanceUnit,
                    { color: isDark ? '#FCD34D' : '#D97706' },
                  ]}
                >
                  {' '}coins
                </Text>
              </View>
            )}
          </View>
        </View>

        {/* Description */}
        <Text
          style={[
            styles.description,
            { color: isDark ? '#E5E7EB' : '#4B5563' },
          ]}
        >
          Earn coins on your orders and use them to get rewards.
        </Text>

        {/* Footer Link / Info Action */}
        <View style={styles.footerRow}>
          <TouchableOpacity
            style={styles.learnMoreBtn}
            onPress={handleAction}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="How JesFi Coins work"
          >
            <Text
              style={[
                styles.learnMoreText,
                { color: isDark ? '#FBBF24' : '#B45309' },
              ]}
            >
              How it works
            </Text>
            <Ionicons
              name="chevron-forward"
              size={15}
              color={isDark ? '#FBBF24' : '#B45309'}
              style={styles.infoIcon}
            />
          </TouchableOpacity>

          {onRefresh && (
            <TouchableOpacity
              onPress={onRefresh}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              accessibilityRole="button"
              accessibilityLabel="Refresh coin balance"
            >
              <Ionicons
                name="refresh"
                size={16}
                color={isDark ? '#9CA3AF' : '#6B7280'}
              />
            </TouchableOpacity>
          )}
        </View>
      </TouchableOpacity>

      {/* Honest Explainer Modal */}
      <Modal
        visible={modalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View
            style={[
              styles.modalContent,
              {
                backgroundColor: isDark ? theme.colors.surface : '#FFFFFF',
                borderColor: isDark ? theme.colors.border : '#E5E7EB',
              },
            ]}
          >
            <View style={styles.modalHeader}>
              <View
                style={[
                  styles.modalIconBadge,
                  { backgroundColor: '#FFE500' },
                ]}
              >
                <Ionicons name="sparkles" size={20} color="#171717" />
              </View>
              <Text
                style={[
                  styles.modalTitle,
                  { color: isDark ? theme.colors.textPrimary : '#171717' },
                ]}
              >
                About JesFi Coins
              </Text>
            </View>

            <View style={styles.modalBody}>
              <View style={styles.infoPoint}>
                <Ionicons
                  name="checkmark-circle"
                  size={18}
                  color="#10B981"
                  style={styles.bulletIcon}
                />
                <Text
                  style={[
                    styles.infoPointText,
                    { color: isDark ? theme.colors.textPrimary : '#374151' },
                  ]}
                >
                  <Text style={{ fontWeight: '700' }}>Earn on Orders:</Text> Every
                  eligible completed grocery order automatically credits coins to
                  your verified account.
                </Text>
              </View>

              <View style={styles.infoPoint}>
                <Ionicons
                  name="shield-checkmark-outline"
                  size={18}
                  color="#3B82F6"
                  style={styles.bulletIcon}
                />
                <Text
                  style={[
                    styles.infoPointText,
                    { color: isDark ? theme.colors.textPrimary : '#374151' },
                  ]}
                >
                  <Text style={{ fontWeight: '700' }}>Server-Authoritative:</Text> Your
                  balance is securely synced with your JesFi account in real time.
                </Text>
              </View>

              <View style={styles.infoPoint}>
                <Ionicons
                  name="gift-outline"
                  size={18}
                  color="#F59E0B"
                  style={styles.bulletIcon}
                />
                <Text
                  style={[
                    styles.infoPointText,
                    { color: isDark ? theme.colors.textPrimary : '#374151' },
                  ]}
                >
                  <Text style={{ fontWeight: '700' }}>Rewards & Redemption:</Text> Direct
                  store discounts and coin rewards are currently in staging and will unlock
                  in an upcoming milestone. Keep stacking your coins!
                </Text>
              </View>
            </View>

            <TouchableOpacity
              style={[styles.modalCloseButton, { backgroundColor: '#171717' }]}
              onPress={() => setModalVisible(false)}
              activeOpacity={0.8}
            >
              <Text style={styles.modalCloseText}>Got it</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  outerContainer: {
    paddingHorizontal: 20,
    marginBottom: 14,
  },
  card: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  titleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  iconBadge: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 8,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  balanceContainer: {
    alignItems: 'flex-end',
  },
  balanceRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
  },
  balanceNumber: {
    fontSize: 20,
    fontWeight: '900',
    letterSpacing: -0.5,
  },
  balanceUnit: {
    fontSize: 13,
    fontWeight: '700',
  },
  description: {
    fontSize: 13,
    lineHeight: 18,
    marginBottom: 12,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(0,0,0,0.06)',
  },
  learnMoreBtn: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  learnMoreText: {
    fontSize: 13,
    fontWeight: '700',
    marginRight: 4,
  },
  infoIcon: {
    marginTop: 1,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  modalContent: {
    width: '100%',
    maxWidth: 360,
    borderRadius: 20,
    padding: 20,
    borderWidth: 1,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
  },
  modalIconBadge: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '800',
  },
  modalBody: {
    marginBottom: 20,
    gap: 12,
  },
  infoPoint: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  bulletIcon: {
    marginRight: 8,
    marginTop: 2,
  },
  infoPointText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
  },
  modalCloseButton: {
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalCloseText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
});
