import React from 'react';
import {
  StyleSheet,
  Text,
  View,
  ViewStyle
} from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { Icon } from '../Navigation/Icon';

export interface WordmarkProps {
  size?: 'sm' | 'md' | 'lg';
  variant?: 'dark' | 'light' | 'auto';
  showTagline?: boolean;
  style?: ViewStyle;
}

export const Wordmark: React.FC<WordmarkProps> = ({
  size = 'md',
  variant = 'auto',
  showTagline = false,
  style
}) => {
  const { theme } = useTheme();

  let textColor: string;
  if (variant === 'dark') {
    textColor = '#171717';
  } else if (variant === 'light') {
    textColor = '#FFFFFF';
  } else {
    textColor = theme.colors.textPrimary;
  }

  let fontSize: number;
  let flashSize: number;
  switch (size) {
    case 'sm':
      fontSize = 18;
      flashSize = 14;
      break;
    case 'md':
      fontSize = 24;
      flashSize = 18;
      break;
    case 'lg':
      fontSize = 32;
      flashSize = 24;
      break;
  }

  return (
    <View style={[styles.container, style]}>
      <View style={styles.brandRow}>
        <Text style={[styles.text, { fontSize, color: textColor }]}>
          Jes<Text style={{ color: theme.colors.brandPrimary }}>Fi</Text>
        </Text>
        <Icon
          name="flash"
          size={flashSize}
          color={theme.colors.brandAccent}
          style={styles.flashIcon}
        />
      </View>
      {showTagline && (
        <Text
          style={[
            styles.tagline,
            {
              color: variant === 'light' ? '#B7B7B7' : theme.colors.textSecondary,
              fontSize: size === 'lg' ? 12 : 10
            }
          ]}
        >
          Hyperlocal Grocery Delivery
        </Text>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    alignItems: 'flex-start'
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center'
  },
  text: {
    fontWeight: '900',
    letterSpacing: -0.5
  },
  flashIcon: {
    marginLeft: 2
  },
  tagline: {
    fontWeight: '600',
    marginTop: 1,
    letterSpacing: 0.3
  }
});

