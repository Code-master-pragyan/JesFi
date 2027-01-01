import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Dimensions,
  Easing,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  KeyboardEvent,
  Platform,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BRAND_COLORS } from '../../design-system/theme/colors';
import { ENABLE_WHATSAPP_AUTH, INITIAL_AUTH_MODE } from '../../config/authConfig';
import { authService } from './authService';
import { GroceryCollage } from './components/GroceryCollage';

const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get('window');
const OFFICIAL_LOGO = require('../../../assets/branding/new-logo.png');

export interface WelcomeAuthParams {
  authType: 'phone' | 'email';
  identifier: string;
  phone: string;
  channel?: 'whatsapp' | 'email';
}

export interface WelcomeScreenProps {
  initialAuth?: Partial<WelcomeAuthParams>;
  onContinueToOtp: (params: WelcomeAuthParams) => void;
  onSkipLogin: () => void;
  onStaffLogin?: () => void;
}

export const WelcomeScreen: React.FC<WelcomeScreenProps> = ({
  initialAuth,
  onContinueToOtp,
  onSkipLogin,
  onStaffLogin
}) => {
  const insets = useSafeAreaInsets();
  const [authMode, setAuthMode] = useState<'phone' | 'email'>(
    initialAuth?.authType === 'phone' && ENABLE_WHATSAPP_AUTH
      ? 'phone'
      : initialAuth?.authType === 'email'
      ? 'email'
      : INITIAL_AUTH_MODE
  );
  const [phoneNumber, setPhoneNumber] = useState(initialAuth?.phone || '');
  const [emailAddress, setEmailAddress] = useState(
    initialAuth?.authType === 'email' ? initialAuth?.identifier || '' : ''
  );
  const [isFocused, setIsFocused] = useState(false);
  const [isEmailFocused, setIsEmailFocused] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isKeyboardVisible, setIsKeyboardVisible] = useState(false);

  // Animated value for smooth hardware-accelerated keyboard tracking
  const keyboardShiftAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const handleKeyboardShow = (e: KeyboardEvent) => {
      const height = e?.endCoordinates?.height || 280;
      setIsKeyboardVisible(true);
      const shiftDistance = Math.max(height - (insets.bottom || 0) - 36, 0);

      Animated.timing(keyboardShiftAnim, {
        toValue: shiftDistance,
        duration: e?.duration ? Math.min(e.duration, 280) : 220,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true
      }).start();
    };

    const handleKeyboardHide = (e: KeyboardEvent) => {
      setIsKeyboardVisible(false);

      Animated.timing(keyboardShiftAnim, {
        toValue: 0,
        duration: e?.duration ? Math.min(e.duration, 240) : 200,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true
      }).start();
    };

    const willShowSub = Keyboard.addListener('keyboardWillShow', handleKeyboardShow);
    const didShowSub = Keyboard.addListener('keyboardDidShow', handleKeyboardShow);
    const willHideSub = Keyboard.addListener('keyboardWillHide', handleKeyboardHide);
    const didHideSub = Keyboard.addListener('keyboardDidHide', handleKeyboardHide);

    return () => {
      willShowSub.remove();
      didShowSub.remove();
      willHideSub.remove();
      didHideSub.remove();
    };
  }, [insets.bottom, keyboardShiftAnim]);

  // Handle phone input formatting (strictly 10 digits)
  const handlePhoneChange = (text: string) => {
    const cleaned = text.replace(/\D/g, '').slice(0, 10);
    setPhoneNumber(cleaned);
    if (errorMessage) setErrorMessage('');
  };

  const handleEmailChange = (text: string) => {
    setEmailAddress(text);
    if (errorMessage) setErrorMessage('');
  };

  const toggleAuthMode = () => {
    setAuthMode((prev) => (prev === 'phone' ? 'email' : 'phone'));
    setErrorMessage('');
  };

  // Submit WhatsApp phone OR Email + Delivery Phone to proceed to OTP verification
  const handleContinue = async () => {
    if (authMode === 'phone') {
      if (phoneNumber.length !== 10) {
        setErrorMessage('Please enter a valid 10-digit mobile number.');
        return;
      }
    } else {
      const trimmedEmail = emailAddress.trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
        setErrorMessage('Please enter a valid email address.');
        return;
      }
      if (phoneNumber.length !== 10) {
        setErrorMessage('Please enter a valid 10-digit delivery phone number.');
        return;
      }
    }

    setIsLoading(true);
    setErrorMessage('');

    try {
      if (authMode === 'phone') {
        const res = await authService.requestOtp({
          type: 'phone',
          identifier: phoneNumber,
          phone: phoneNumber,
          channel: 'whatsapp'
        });
        if (res.success) {
          onContinueToOtp({
            authType: 'phone',
            identifier: phoneNumber,
            phone: phoneNumber,
            channel: res.channel || 'whatsapp'
          });
        } else if (res.requiresEmailBackup) {
          setAuthMode('email');
          setErrorMessage(res.error || 'WhatsApp unavailable — enter your email for backup OTP.');
        } else {
          setErrorMessage(res.error || 'Failed to request code. Please try again.');
        }
      } else {
        const trimmedEmail = emailAddress.trim().toLowerCase();
        const res = await authService.requestOtp({
          type: 'email',
          identifier: trimmedEmail,
          phone: phoneNumber,
          channel: 'email'
        });
        if (res.success) {
          onContinueToOtp({
            authType: 'email',
            identifier: trimmedEmail,
            phone: phoneNumber,
            channel: res.channel || 'email'
          });
        } else {
          setErrorMessage(res.error || 'Failed to send email verification code. Please try again.');
        }
      }
    } catch {
      setErrorMessage('A network error occurred. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  const showTerms = () => {
    Alert.alert(
      'JesFi Terms of Service',
      'By using JesFi, you agree to our multi-store marketplace terms, doorstep grocery delivery policies, and cash-on-delivery handling guidelines.'
    );
  };

  const showPrivacy = () => {
    Alert.alert(
      'JesFi Privacy Policy',
      'JesFi collects your delivery address and location solely to route grocery orders from nearby neighborhood stores to your doorstep.'
    );
  };

  const isEmailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailAddress.trim().toLowerCase());
  const isContinueEnabled =
    authMode === 'phone'
      ? phoneNumber.length === 10 && !isLoading
      : isEmailValid && phoneNumber.length === 10 && !isLoading;

  // Small overlap into the faded white bottom of GroceryCollage (Row 4) on shorter screens
  // so both inputs, Continue CTA, and Terms of Service fit on one screen without scrolling.
  const emailBottomOverlap =
    authMode === 'email'
      ? Math.min(Math.max(Math.round(840 - SCREEN_HEIGHT), 20), 85)
      : 0;

  return (
    <View style={styles.root}>
      {/* Seamless full-screen vibrant yellow-to-white gradient (no hard dividing line) */}
      <LinearGradient
        colors={[
          '#FFF258', // Vibrant sunny JesFi yellow at top
          '#FFF258', // Solid yellow behind upper rows
          '#FFF682', // Soft transition yellow
          '#FFFCDB', // Light cream fade
          '#FFFFFF', // Seamless pure white
          '#FFFFFF'  // Solid white bottom
        ]}
        locations={[0, 0.35, 0.45, 0.53, 0.60, 1.0]}
        style={StyleSheet.absoluteFillObject}
      />

      <StatusBar
        barStyle="dark-content"
        backgroundColor="transparent"
        translucent
      />

      {/* Top Header Navigation with Skip Login (Floating over Row 1) */}
      <View style={[styles.topNav, { top: Math.max(insets.top + 6, 20) }]}>
        <TouchableOpacity
          onPress={onSkipLogin}
          style={styles.skipButton}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel="Skip Login and browse as guest"
        >
          <Text style={styles.skipButtonText}>Skip Login</Text>
        </TouchableOpacity>
      </View>

      <KeyboardAvoidingView
        style={styles.keyboardView}
        enabled={false}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          bounces={false}
          showsVerticalScrollIndicator={false}
        >
          {/* Upper Section: Grocery Showcase Collage (Occupies majority of upper screen) */}
          <View style={styles.upperSection}>
            <GroceryCollage />
          </View>

          {/* Lower Section: Seamless Authentication Area directly on the white base */}
          <Animated.View
            style={[
              styles.bottomSection,
              {
                marginTop: emailBottomOverlap > 0 ? -emailBottomOverlap : -1,
                paddingBottom: Math.max(insets.bottom, 10),
                transform: [
                  {
                    translateY: keyboardShiftAnim.interpolate({
                      inputRange: [0, 1000],
                      outputRange: [0, -1000]
                    })
                  }
                ]
              }
            ]}
          >
            {/* Smooth upward frosted fade moving WITH the bottom section to eliminate hard edge cuts */}
            <LinearGradient
              colors={[
                'rgba(255, 255, 255, 0)',
                'rgba(255, 255, 255, 0.08)',
                'rgba(255, 255, 255, 0.28)',
                'rgba(255, 255, 255, 0.58)',
                'rgba(255, 255, 255, 0.85)',
                'rgba(255, 255, 255, 0.97)',
                '#FFFFFF'
              ]}
              locations={[0, 0.18, 0.38, 0.58, 0.78, 0.92, 1.0]}
              style={styles.travelingGradientOverlay}
              pointerEvents="none"
            />
            <View style={styles.formContainer}>
              {/* Centered JesFi Brand Logo */}
              <View style={styles.logoRow}>
                <Image
                  source={OFFICIAL_LOGO}
                  style={styles.logoImage}
                  resizeMode="contain"
                />
              </View>

              {/* Brand Tagline: "Your World, Delivered." (Larger, prominent) */}
              <Text style={styles.tagline}>Your World, Delivered.</Text>

              {/* Action Heading: "Log in or Sign up" (Slightly smaller, refined) */}
              <Text style={styles.heading}>
                {authMode === 'phone'
                  ? 'Log in or Sign up'
                  : ENABLE_WHATSAPP_AUTH
                  ? 'Sign in with Email'
                  : 'Log in or Sign up'}
              </Text>

              {authMode === 'email' && (
                /* Email Address Input (Primary or Fallback Mode) */
                <>
                  <Text style={styles.inputLabel}>Email Address</Text>
                  <View
                    style={[
                      styles.phoneInputContainer,
                      isEmailFocused && styles.phoneInputFocused,
                      !!errorMessage && !isEmailValid && styles.phoneInputError
                    ]}
                  >
                    <TextInput
                      value={emailAddress}
                      onChangeText={handleEmailChange}
                      placeholder="Enter email for 6-digit login OTP"
                      placeholderTextColor="#A0A0A0"
                      keyboardType="email-address"
                      autoCapitalize="none"
                      autoCorrect={false}
                      onFocus={() => setIsEmailFocused(true)}
                      onBlur={() => setIsEmailFocused(false)}
                      style={styles.textInput}
                      selectionColor={BRAND_COLORS.charcoal}
                    />
                    {emailAddress.length > 0 && (
                      <TouchableOpacity
                        onPress={() => setEmailAddress('')}
                        style={styles.clearButton}
                      >
                        <Text style={styles.clearButtonText}>✕</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </>
              )}

              {authMode === 'email' && (
                <Text style={styles.inputLabel}>Mobile Number (+91)</Text>
              )}

              {/* Phone Number Input (Primary WhatsApp or Delivery Phone in Email Mode) */}
              <View
                style={[
                  styles.phoneInputContainer,
                  isFocused && styles.phoneInputFocused,
                  !!errorMessage && (authMode === 'phone' || phoneNumber.length !== 10) && styles.phoneInputError
                ]}
              >
                {/* Country Code Block with Indian Flag */}
                <View style={styles.countryCodeBox}>
                  <Text style={styles.flagEmoji}>🇮🇳</Text>
                  <Text style={styles.countryCodeText}>+91</Text>
                  <View style={styles.codeDivider} />
                </View>

                {/* Number Input Field */}
                <TextInput
                  value={phoneNumber}
                  onChangeText={handlePhoneChange}
                  placeholder={authMode === 'phone' ? 'Enter 10-digit number' : 'Enter 10-digit mobile number'}
                  placeholderTextColor="#A0A0A0"
                  keyboardType="phone-pad"
                  maxLength={10}
                  onFocus={() => setIsFocused(true)}
                  onBlur={() => setIsFocused(false)}
                  style={styles.textInput}
                  autoFocus={false}
                  selectionColor={BRAND_COLORS.charcoal}
                />

                {phoneNumber.length > 0 && (
                  <TouchableOpacity
                    onPress={() => setPhoneNumber('')}
                    style={styles.clearButton}
                  >
                    <Text style={styles.clearButtonText}>✕</Text>
                  </TouchableOpacity>
                )}
              </View>

              {authMode === 'email' && (
                <Text style={styles.helperCaption}>
                  Used by our delivery partner for order updates & doorstep coordination
                </Text>
              )}

              {/* Validation Error Message */}
              {!!errorMessage && (
                <Text style={styles.errorText}>{errorMessage}</Text>
              )}

              {/* Primary Continue Button */}
              <TouchableOpacity
                onPress={handleContinue}
                disabled={!isContinueEnabled}
                activeOpacity={0.85}
                style={[
                  styles.continueButton,
                  !isContinueEnabled && styles.continueButtonDisabled
                ]}
              >
                {isLoading ? (
                  <ActivityIndicator color={BRAND_COLORS.charcoal} />
                ) : (
                  <Text
                    style={[
                      styles.continueButtonText,
                      !isContinueEnabled && styles.continueButtonTextDisabled
                    ]}
                  >
                    Continue
                  </Text>
                )}
              </TouchableOpacity>

              {/* Secondary Toggle between WhatsApp & Email OTP (only shown when WhatsApp Auth is enabled) */}
              {ENABLE_WHATSAPP_AUTH && (
                <TouchableOpacity
                  onPress={toggleAuthMode}
                  activeOpacity={0.7}
                  style={styles.modeToggleBtn}
                >
                  <Text style={styles.modeToggleText}>
                    {authMode === 'phone'
                      ? 'Not receiving WhatsApp OTP? Send via Email'
                      : 'Back to WhatsApp Login'}
                  </Text>
                </TouchableOpacity>
              )}
            </View>

            {/* Legal Information Footer: Hidden when keyboard is active */}
            {!isKeyboardVisible && (
              <View style={styles.legalContainer}>
                <Text style={styles.legalText}>
                  By continuing, you agree to our{' '}
                  <Text onPress={showTerms} style={styles.legalLink}>
                    Terms of Service
                  </Text>{' '}
                  &{' '}
                  <Text onPress={showPrivacy} style={styles.legalLink}>
                    Privacy Policy
                  </Text>
                  .
                </Text>
              </View>
            )}
          </Animated.View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#FFFFFF'
  },
  keyboardView: {
    flex: 1
  },
  scrollContent: {
    flexGrow: 1
  },
  topNav: {
    position: 'absolute',
    right: 18,
    zIndex: 25
  },
  skipButton: {
    backgroundColor: 'rgba(255, 255, 255, 0.85)',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'rgba(0, 0, 0, 0.08)',
    ...Platform.select({
      ios: {
        shadowColor: '#000000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.08,
        shadowRadius: 4
      },
      android: {
        elevation: 2
      }
    })
  },
  skipButtonText: {
    color: BRAND_COLORS.charcoal,
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 0.2
  },
  upperSection: {
    width: '100%',
    paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight || 0) : 0,
    zIndex: 2
  },
  bottomSection: {
    flex: 1,
    width: '100%',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 22,
    paddingTop: 4,
    marginTop: -1,
    zIndex: 15,
    justifyContent: 'flex-end'
  },
  travelingGradientOverlay: {
    position: 'absolute',
    top: -90,
    left: 0,
    right: 0,
    height: 90,
    zIndex: 10
  },
  formContainer: {
    width: '100%',
    paddingTop: 2
  },
  logoRow: {
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
    marginBottom: 4
  },
  logoImage: {
    width: 46,
    height: 46
  },
  tagline: {
    textAlign: 'center',
    fontSize: 20,
    fontWeight: '900',
    color: '#494949ff',
    letterSpacing: 0.6,
    marginBottom: 2
  },
  heading: {
    textAlign: 'center',
    fontSize: 12.5,
    fontWeight: '800',
    color: '#7c7c7cff',
    letterSpacing: 0.3,
    marginBottom: 6
  },
  demoPill: {
    backgroundColor: '#FFFBEA',
    borderWidth: 1,
    borderColor: '#FDE68A',
    paddingVertical: 4,
    paddingHorizontal: 12,
    borderRadius: 8,
    alignSelf: 'center',
    marginBottom: 8
  },
  demoPillText: {
    fontSize: 11.5,
    color: '#92400E',
    fontWeight: '600'
  },
  demoPillBold: {
    fontWeight: '800',
    color: '#78350F'
  },
  inputLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    color: BRAND_COLORS.charcoal,
    marginBottom: 3,
    marginLeft: 2
  },
  phoneInputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#a4a4a4ff',
    borderRadius: 14,
    paddingHorizontal: 12,
    height: 46,
    marginBottom: 6
  },
  phoneInputFocused: {
    borderColor: '#000000',
    borderWidth: 1.2,
    backgroundColor: '#FFFFFF'
  },
  phoneInputError: {
    borderColor: BRAND_COLORS.red,
    backgroundColor: '#FFF5F5'
  },
  countryCodeBox: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingRight: 10
  },
  flagEmoji: {
    fontSize: 18,
    marginRight: 6
  },
  countryCodeText: {
    fontSize: 15,
    fontWeight: '600',
    color: BRAND_COLORS.charcoal
  },
  codeDivider: {
    width: 1,
    height: 22,
    backgroundColor: '#D4D4D4',
    marginLeft: 13
  },
  textInput: {
    flex: 1,
    fontSize: 16,
    fontWeight: '400',
    color: BRAND_COLORS.charcoal,
    paddingHorizontal: 8,
    height: '100%'
  },
  clearButton: {
    padding: 6
  },
  clearButtonText: {
    fontSize: 14,
    color: '#888888',
    fontWeight: '700'
  },
  errorText: {
    color: BRAND_COLORS.red,
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 8,
    marginLeft: 4
  },
  continueButton: {
    backgroundColor: BRAND_COLORS.yellow,
    height: 48,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 4,
    marginBottom: 6,
    ...Platform.select({
      ios: {
        shadowColor: BRAND_COLORS.yellow,
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.35,
        shadowRadius: 8
      },
      android: {
        elevation: 2
      }
    })
  },
  continueButtonDisabled: {
    backgroundColor: '#EBEBEB',
    elevation: 0,
    shadowOpacity: 0
  },
  continueButtonText: {
    color: BRAND_COLORS.charcoal,
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: 0.3
  },
  continueButtonTextDisabled: {
    color: '#A8A8A8'
  },
  helperCaption: {
    fontSize: 11.5,
    color: '#6B7280',
    fontWeight: '500',
    marginTop: -2,
    marginBottom: 8,
    paddingHorizontal: 4
  },
  modeToggleBtn: {
    alignSelf: 'center',
    paddingVertical: 10,
    paddingHorizontal: 12,
    marginTop: 2
  },
  modeToggleText: {
    fontSize: 13,
    fontWeight: '700',
    color: BRAND_COLORS.charcoal,
    textDecorationLine: 'underline'
  },
  legalContainer: {
    paddingHorizontal: 8,
    alignItems: 'center',
    marginTop: 6,
    paddingTop: 2,
    paddingBottom: 4
  },
  legalText: {
    textAlign: 'center',
    fontSize: 9.5,
    color: '#888888',
    lineHeight: 14
  },
  legalLink: {
    color: BRAND_COLORS.charcoal,
    fontWeight: '700',
    textDecorationLine: 'underline'
  }
});

export default WelcomeScreen;
