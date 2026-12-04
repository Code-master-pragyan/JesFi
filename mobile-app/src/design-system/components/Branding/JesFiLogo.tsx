import React from 'react';
import {
  Image,
  ImageSourcePropType,
  StyleSheet,
  Text,
  View,
  ViewStyle
} from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { Icon } from '../Navigation/Icon';

export interface JesFiLogoProps {
  size?: 'sm' | 'md' | 'lg' | number;
  source?: ImageSourcePropType;
  showProvisionalNotice?: boolean;
  style?: ViewStyle;
}

export const OFFICIAL_JESFI_LOGO = require('../../../../assets/branding/jesfi-logo.png');

/**
 * Reusable JesFi Logo Presentation Component
 * Uses the official brand logo asset with responsive scaling and containment.
 */
export const JesFiLogo: React.FC<JesFiLogoProps> = ({
  size = 'md',
  source = OFFICIAL_JESFI_LOGO,
  showProvisionalNotice = false,
  style
}) => {
  const { theme } = useTheme();

  let dimension: number;
  if (typeof size === 'number') {
    dimension = size;
  } else {
    switch (size) {
      case 'sm':
        dimension = 32;
        break;
      case 'md':
        dimension = 48;
        break;
      case 'lg':
        dimension = 72;
        break;
    }
  }

  return (
    <View style={[styles.container, style]}>
      {source ? (
        <Image
          source={source}
          style={{ width: dimension, height: dimension }}
          resizeMode="contain"
        />
      ) : (
        /* Provisional Brand Logo Emblem */
        <View
          style={[
            styles.emblem,
            {
              width: dimension,
              height: dimension,
              borderRadius: dimension * 0.28,
              backgroundColor: theme.colors.brandCharcoal,
              borderWidth: 2,
              borderColor: theme.colors.brandPrimary
            }
          ]}
        >
          {/* Brand Lightning Flash */}
          <Icon
            name="flash"
            size={dimension * 0.58}
            color={theme.colors.brandPrimary}
          />
          {/* Red Accent Dot */}
          <View
            style={[
              styles.redAccentDot,
              {
                width: dimension * 0.2,
                height: dimension * 0.2,
                borderRadius: (dimension * 0.2) / 2,
                backgroundColor: theme.colors.brandAccent,
                bottom: dimension * 0.12,
                right: dimension * 0.12
              }
            ]}
          />
        </View>
      )}

      {showProvisionalNotice && (
        <Text style={[styles.noticeText, { color: theme.colors.textDisabled }]}>
          (Provisional Logo Asset)
        </Text>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center'
  },
  emblem: {
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative'
  },
  redAccentDot: {
    position: 'absolute'
  },
  noticeText: {
    fontSize: 9,
    marginTop: 4,
    fontStyle: 'italic'
  }
});

