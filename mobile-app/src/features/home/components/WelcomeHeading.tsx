import React from 'react';
import {
  StyleSheet,
  Text,
  View,
  ViewStyle
} from 'react-native';
import { BRAND_COLORS } from '../../../design-system/theme/colors';

export interface WelcomeHeadingProps {
  title?: string;
  style?: ViewStyle;
}

/**
 * Stage 3.3.2A — Welcome / Promotional Transitional Heading
 * Provides a balanced, restrained brand transition between the upper pale-yellow zone
 * and the vibrant red promotional offers section.
 */
export const WelcomeHeading: React.FC<WelcomeHeadingProps> = ({
  title = 'WELCOME',
  style
}) => {
  return (
    <View style={[styles.container, style]}>
      <View style={styles.line} />
      <Text style={styles.star}>✦</Text>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.star}>✦</Text>
      <View style={styles.line} />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    paddingTop: 16,
    paddingBottom: 10
  },
  line: {
    flex: 1,
    height: 1,
    backgroundColor: 'rgba(23, 23, 23, 0.12)'
  },
  star: {
    fontSize: 10,
    color: '#854D0E',
    marginHorizontal: 6
  },
  title: {
    fontSize: 16,
    fontWeight: '900',
    color: '#78350F',
    letterSpacing: 3,
    marginHorizontal: 4
  }
});

export default WelcomeHeading;
