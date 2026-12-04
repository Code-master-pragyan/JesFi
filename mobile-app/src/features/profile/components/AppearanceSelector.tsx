import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Modal,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../../design-system/theme/ThemeContext';

export const AppearanceSelector: React.FC = () => {
  const { theme, isDark, themeMode, setThemeMode } = useTheme();
  const [modalVisible, setModalVisible] = useState(false);

  const getModeLabel = () => {
    switch (themeMode) {
      case 'dark':
        return 'Dark';
      case 'light':
        return 'Light';
      case 'system':
      default:
        return 'System';
    }
  };

  const handleSelect = (mode: 'light' | 'dark' | 'system') => {
    setThemeMode(mode);
    setModalVisible(false);
  };

  return (
    <View style={styles.outerContainer}>
      <TouchableOpacity
        style={[
          styles.container,
          {
            backgroundColor: isDark ? theme.colors.surface : '#FFFFFF',
            borderColor: isDark ? theme.colors.border : '#E5E7EB',
          },
        ]}
        onPress={() => setModalVisible(true)}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={`Appearance setting, currently ${getModeLabel()}`}
      >
        {/* Left: Icon inside soft circular background */}
        <View style={styles.leftGroup}>
          <View
            style={[
              styles.iconCircle,
              { backgroundColor: isDark ? '#2D3748' : '#F3F4F6' },
            ]}
          >
            <Ionicons
              name={isDark ? 'moon-outline' : 'sunny-outline'}
              size={18}
              color={isDark ? '#FBBF24' : '#F59E0B'}
            />
          </View>
          <Text
            style={[
              styles.label,
              { color: isDark ? theme.colors.textPrimary : '#171717' },
            ]}
          >
            Appearance
          </Text>
        </View>

        {/* Right: Current selection pill with chevron */}
        <View style={styles.rightGroup}>
          <View
            style={[
              styles.selectionBadge,
              {
                backgroundColor: isDark ? '#2D3748' : '#F3F4F6',
              },
            ]}
          >
            <Text
              style={[
                styles.selectionText,
                { color: isDark ? '#E5E7EB' : '#4B5563' },
              ]}
            >
              {getModeLabel()}
            </Text>
            <Ionicons
              name="chevron-down"
              size={14}
              color={isDark ? '#9CA3AF' : '#6B7280'}
              style={styles.chevron}
            />
          </View>
        </View>
      </TouchableOpacity>

      {/* Theme Choice Modal */}
      <Modal
        visible={modalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setModalVisible(false)}
      >
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={() => setModalVisible(false)}
        >
          <View
            style={[
              styles.modalContent,
              {
                backgroundColor: isDark ? theme.colors.surface : '#FFFFFF',
                borderColor: isDark ? theme.colors.border : '#E5E7EB',
              },
            ]}
            onStartShouldSetResponder={() => true}
          >
            <Text
              style={[
                styles.modalHeading,
                { color: isDark ? theme.colors.textPrimary : '#171717' },
              ]}
            >
              Select Appearance
            </Text>

            {/* Option: Light */}
            <TouchableOpacity
              style={[
                styles.optionRow,
                themeMode === 'light' && {
                  backgroundColor: isDark ? '#2D3748' : '#FEF3C7',
                },
              ]}
              onPress={() => handleSelect('light')}
            >
              <View style={styles.optionLeft}>
                <Ionicons name="sunny-outline" size={18} color="#F59E0B" />
                <Text
                  style={[
                    styles.optionLabel,
                    { color: isDark ? theme.colors.textPrimary : '#171717' },
                    themeMode === 'light' && styles.optionLabelActive,
                  ]}
                >
                  Light Mode
                </Text>
              </View>
              {themeMode === 'light' && (
                <Ionicons name="checkmark-sharp" size={18} color="#171717" />
              )}
            </TouchableOpacity>

            {/* Option: Dark */}
            <TouchableOpacity
              style={[
                styles.optionRow,
                themeMode === 'dark' && {
                  backgroundColor: isDark ? '#2D3748' : '#FEF3C7',
                },
              ]}
              onPress={() => handleSelect('dark')}
            >
              <View style={styles.optionLeft}>
                <Ionicons name="moon-outline" size={18} color="#818CF8" />
                <Text
                  style={[
                    styles.optionLabel,
                    { color: isDark ? theme.colors.textPrimary : '#171717' },
                    themeMode === 'dark' && styles.optionLabelActive,
                  ]}
                >
                  Dark Mode
                </Text>
              </View>
              {themeMode === 'dark' && (
                <Ionicons name="checkmark-sharp" size={18} color="#FBBF24" />
              )}
            </TouchableOpacity>

            {/* Option: System Default */}
            <TouchableOpacity
              style={[
                styles.optionRow,
                themeMode === 'system' && {
                  backgroundColor: isDark ? '#2D3748' : '#FEF3C7',
                },
              ]}
              onPress={() => handleSelect('system')}
            >
              <View style={styles.optionLeft}>
                <Ionicons
                  name="phone-portrait-outline"
                  size={18}
                  color="#10B981"
                />
                <Text
                  style={[
                    styles.optionLabel,
                    { color: isDark ? theme.colors.textPrimary : '#171717' },
                    themeMode === 'system' && styles.optionLabelActive,
                  ]}
                >
                  System Default
                </Text>
              </View>
              {themeMode === 'system' && (
                <Ionicons
                  name="checkmark-sharp"
                  size={18}
                  color={isDark ? '#FBBF24' : '#171717'}
                />
              )}
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  outerContainer: {
    paddingHorizontal: 20,
    marginBottom: 20,
  },
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 16,
    borderWidth: 1,
  },
  leftGroup: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  iconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  label: {
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: 0.1,
  },
  rightGroup: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  selectionBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: 8,
  },
  selectionText: {
    fontSize: 13,
    fontWeight: '600',
    marginRight: 4,
  },
  chevron: {
    marginTop: 1,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  modalContent: {
    width: '100%',
    maxWidth: 320,
    borderRadius: 20,
    padding: 18,
    borderWidth: 1,
  },
  modalHeading: {
    fontSize: 16,
    fontWeight: '800',
    marginBottom: 14,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: 10,
    marginBottom: 4,
  },
  optionLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  optionLabel: {
    fontSize: 14,
    fontWeight: '500',
    marginLeft: 10,
  },
  optionLabelActive: {
    fontWeight: '700',
  },
});
