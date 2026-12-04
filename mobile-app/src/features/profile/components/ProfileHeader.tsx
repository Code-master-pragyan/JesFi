import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Platform,
  StatusBar,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../../design-system/theme/ThemeContext';

interface ProfileHeaderProps {
  onBack: () => void;
}

export const ProfileHeader: React.FC<ProfileHeaderProps> = ({ onBack }) => {
  const { theme, isDark } = useTheme();
  const insets = useSafeAreaInsets();

  // Ensure ample clearance below Android front-facing camera punch-hole notch and status bar
  const topInset = Math.max(
    insets.top,
    Platform.OS === 'android' ? (StatusBar.currentHeight || 28) : 0
  );

  return (
    <View
      style={[
        styles.header,
        {
          paddingTop: topInset + 8,
          backgroundColor: isDark ? theme.colors.surface : '#FFFFFF',
          borderBottomColor: isDark ? theme.colors.border : '#F3F4F6',
        },
      ]}
    >
      <View style={styles.headerRow}>
        {/* Back button on left */}
        <TouchableOpacity
          style={[
            styles.backButton,
            {
              backgroundColor: isDark ? theme.colors.background : '#F3F4F6',
            },
          ]}
          onPress={onBack}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel="Go back"
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <Ionicons
            name="chevron-back"
            size={20}
            color={isDark ? theme.colors.textPrimary : '#171717'}
          />
        </TouchableOpacity>

        {/* Title strictly horizontally centered */}
        <View style={styles.titleContainer} pointerEvents="none">
          <Text
            style={[
              styles.titleText,
              { color: isDark ? theme.colors.textPrimary : '#171717' },
            ]}
          >
            Profile
          </Text>
        </View>

        {/* Spacer to balance back button */}
        <View style={styles.rightSpacer} />
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  header: {
    paddingBottom: 10,
    borderBottomWidth: 1,
    zIndex: 10,
  },
  headerRow: {
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    position: 'relative',
  },
  backButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
  titleContainer: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1,
  },
  titleText: {
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  rightSpacer: {
    width: 38,
    height: 38,
  },
});
