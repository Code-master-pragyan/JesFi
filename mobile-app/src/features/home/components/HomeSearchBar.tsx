import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  ViewStyle
} from 'react-native';
import { BRAND_COLORS } from '../../../design-system/theme/colors';
import { Icon } from '../../../design-system/components/Navigation/Icon';

/** Rotating category words for the typing animation */
const ROTATING_CATEGORIES = [
  'Groceries',
  'Fruits & Vegetables',
  'Milk & Bread',
  'Rice & Atta',
  'Snacks',
  'Cold Drinks',
  'Chicken & Meat',
  'Personal Care',
  'Electronics',
  'Home Essentials'
];

const TYPING_SPEED = 70;      // ms per character when typing
const ERASING_SPEED = 40;     // ms per character when erasing
const PAUSE_AFTER_TYPE = 1800; // ms to hold the fully typed word
const PAUSE_AFTER_ERASE = 350; // ms pause before typing next word

export interface HomeSearchBarProps {
  value?: string;
  onChangeText?: (text: string) => void;
  onSubmit?: () => void;
  onPress?: () => void;
  placeholder?: string;
  isVisible?: boolean;
  style?: ViewStyle;
}

/**
 * Stage 3.3.2A — Prominent Rounded Pill Search Bar
 * Clean transparent glassmorphic pill with an animated typing placeholder
 * that cycles: Search "Groceries" → Search "Fruits & Vegetables" → ...
 */
export const HomeSearchBar: React.FC<HomeSearchBarProps> = ({
  value = '',
  onChangeText,
  onSubmit,
  onPress,
  placeholder = 'Search groceries',
  isVisible = true,
  style
}) => {
  const [displayedText, setDisplayedText] = useState('');
  const wordIndexRef = useRef(0);
  const charIndexRef = useRef(0);
  const isTypingRef = useRef(true);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isFocusedRef = useRef(false);

  const tick = useCallback(() => {
    // Stop animating if user has typed something or the input is focused
    if (!isVisible || isFocusedRef.current || (value && value.length > 0)) return;

    const currentWord = ROTATING_CATEGORIES[wordIndexRef.current];

    if (isTypingRef.current) {
      // Typing forward
      charIndexRef.current += 1;
      const partial = currentWord.slice(0, charIndexRef.current);
      setDisplayedText(partial);

      if (charIndexRef.current >= currentWord.length) {
        // Finished typing — pause, then start erasing
        isTypingRef.current = false;
        timerRef.current = setTimeout(tick, PAUSE_AFTER_TYPE);
      } else {
        timerRef.current = setTimeout(tick, TYPING_SPEED);
      }
    } else {
      // Erasing backward
      charIndexRef.current -= 1;
      const partial = currentWord.slice(0, charIndexRef.current);
      setDisplayedText(partial);

      if (charIndexRef.current <= 0) {
        // Finished erasing — move to next word, then start typing
        isTypingRef.current = true;
        wordIndexRef.current = (wordIndexRef.current + 1) % ROTATING_CATEGORIES.length;
        timerRef.current = setTimeout(tick, PAUSE_AFTER_ERASE);
      } else {
        timerRef.current = setTimeout(tick, ERASING_SPEED);
      }
    }
  }, [isVisible, value]);

  useEffect(() => {
    if (!isVisible) {
      if (timerRef.current) clearTimeout(timerRef.current);
      return;
    }
    // Start the animation loop when visible
    timerRef.current = setTimeout(tick, 600);
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [isVisible, tick]);

  // When user clears input and blurs, restart animation
  const handleFocus = () => {
    isFocusedRef.current = true;
  };

  const handleBlur = () => {
    isFocusedRef.current = false;
    if (!value || value.length === 0) {
      // Restart animation
      wordIndexRef.current = 0;
      charIndexRef.current = 0;
      isTypingRef.current = true;
      setDisplayedText('');
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(tick, 400);
    }
  };

  // Show animated placeholder only when no user value
  const showAnimatedPlaceholder = !value || value.length === 0;

  return (
    <View style={[styles.wrapper, style]}>
      <TouchableOpacity
        activeOpacity={onPress ? 0.85 : 1}
        onPress={onPress}
        style={styles.container}
        accessibilityRole="search"
      >
        {/* Left Search Icon */}
        <Icon
          name="search-outline"
          size={18}
          color="#6B7280"
          style={styles.searchIcon}
        />

        {/* Animated Placeholder Overlay (visible only when input is empty) */}
        {showAnimatedPlaceholder && !isFocusedRef.current && (
          <View style={styles.animatedPlaceholderContainer} pointerEvents="none">
            <Text style={styles.placeholderFixed}>Search </Text>
            <Text style={styles.placeholderQuote}>"</Text>
            <Text style={styles.placeholderAnimated}>{displayedText}</Text>
            <Text style={styles.placeholderCursor}>|</Text>
            <Text style={styles.placeholderQuote}>"</Text>
          </View>
        )}

        {/* Actual Search Input Field (transparent text when animated placeholder is visible) */}
        <TextInput
          value={value}
          onChangeText={onChangeText}
          onSubmitEditing={onSubmit}
          onFocus={handleFocus}
          onBlur={handleBlur}
          placeholder=""
          editable={!onPress}
          pointerEvents={onPress ? 'none' : 'auto'}
          returnKeyType="search"
          selectionColor={BRAND_COLORS.charcoal}
          style={[
            styles.input,
            showAnimatedPlaceholder && styles.inputTransparent
          ]}
        />

        {/* Right Action: Voice Search / Mic Icon */}
        <View style={styles.micButton}>
          <Icon name="mic-outline" size={17} color="#6B7280" />
        </View>
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    paddingHorizontal: 16,
    paddingVertical: 6,
    width: '100%'
  },
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.22)',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: 'rgba(180, 170, 120, 0.35)',
    height: 44,
    paddingHorizontal: 14,
    position: 'relative'
  },
  searchIcon: {
    marginRight: 8
  },
  animatedPlaceholderContainer: {
    position: 'absolute',
    left: 40,
    right: 46,
    flexDirection: 'row',
    alignItems: 'center'
  },
  placeholderFixed: {
    fontSize: 13.5,
    fontWeight: '400',
    color: '#606062ff'
  },
  placeholderQuote: {
    fontSize: 13.5,
    fontWeight: '500',
    color: '#8E8E93'
  },
  placeholderAnimated: {
    fontSize: 13.5,
    fontWeight: '400',
    color: '#666769ff'
  },
  placeholderCursor: {
    fontSize: 13.5,
    fontWeight: '300',
    color: '#9CA3AF',
    marginLeft: -1
  },
  input: {
    flex: 1,
    fontSize: 13.5,
    fontWeight: '500',
    color: BRAND_COLORS.charcoal,
    paddingVertical: 0
  },
  inputTransparent: {
    color: 'transparent'
  },
  micButton: {
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 4
  }
});

export default HomeSearchBar;
