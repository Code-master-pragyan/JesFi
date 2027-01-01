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
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BRAND_COLORS } from '../../design-system/theme/colors';
import { INITIAL_AUTH_MODE } from '../../config/authConfig';
import { Icon } from '../../design-system/components/Navigation/Icon';
import { authService, CustomerUser } from './authService';

const OFFICIAL_LOGO = require('../../../assets/branding/new-logo.png');

export interface OtpVerificationScreenProps {
  authType?: 'phone' | 'email';
  identifier?: string;
  phoneNumber: string;
  deliveryChannel?: 'whatsapp' | 'email';
  onBack: () => void;
  onVerificationSuccess: (user: CustomerUser, token: string) => void;
}

export const OtpVerificationScreen: React.FC<OtpVerificationScreenProps> = ({
  authType = INITIAL_AUTH_MODE,
  identifier,
  phoneNumber,
  deliveryChannel,
  onBack,
  onVerificationSuccess
}) => {
  const resolvedIdentifier = identifier || phoneNumber;
  const insets = useSafeAreaInsets();
  const [activeChannel, setActiveChannel] = useState<'whatsapp' | 'email'>(
    deliveryChannel || (authType === 'email' ? 'email' : 'whatsapp')
  );
  const [otp, setOtp] = useState<string[]>(['', '', '', '', '', '']);
  const [activeIdx, setActiveIdx] = useState<number>(0);
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [isVerifying, setIsVerifying] = useState<boolean>(false);
  const [isResending, setIsResending] = useState<boolean>(false);
  const [countdown, setCountdown] = useState<number>(30);
  const [canResend, setCanResend] = useState<boolean>(false);
  const [isSuccess, setIsSuccess] = useState<boolean>(false);

  useEffect(() => {
    setActiveChannel(deliveryChannel || (authType === 'email' ? 'email' : 'whatsapp'));
  }, [deliveryChannel, authType]);

  // References to 6 input fields for auto-advancing
  const inputRefs = useRef<Array<TextInput | null>>([]);
  const verifyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (verifyTimerRef.current) {
        clearTimeout(verifyTimerRef.current);
        verifyTimerRef.current = null;
      }
    };
  }, []);

  // Animated value for smooth hardware-accelerated keyboard tracking
  const keyboardShiftAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const handleKeyboardShow = (e: KeyboardEvent) => {
      const height = e?.endCoordinates?.height || 280;
      // Smoothly shifts components up so resendRow sits cleanly above the soft keyboard
      const shiftDistance = Math.min(Math.max(height - 200, 50), 75);

      Animated.timing(keyboardShiftAnim, {
        toValue: shiftDistance,
        duration: e?.duration ? Math.min(e.duration, 280) : 220,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true
      }).start();
    };

    const handleKeyboardHide = (e: KeyboardEvent) => {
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

  // Countdown timer for resending OTP
  useEffect(() => {
    if (countdown > 0) {
      const timer = setTimeout(() => setCountdown(c => c - 1), 1000);
      return () => clearTimeout(timer);
    } else {
      setCanResend(true);
    }
  }, [countdown]);

  // Handle single digit input
  const handleDigitChange = (value: string, index: number) => {
    const cleaned = value.replace(/\D/g, '');
    const newOtp = [...otp];

    if (!cleaned) {
      newOtp[index] = '';
      setOtp(newOtp);
      return;
    }

    // Handle single digit
    newOtp[index] = cleaned[cleaned.length - 1];
    setOtp(newOtp);
    if (errorMessage) setErrorMessage('');

    // Auto advance to next box
    if (index < 5) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  // Handle backspace key press
  const handleKeyPress = (e: any, index: number) => {
    if (e.nativeEvent.key === 'Backspace') {
      if (!otp[index] && index > 0) {
        inputRefs.current[index - 1]?.focus();
      }
    }
  };

  // Resend OTP action (respects 30s cooldown & prevents double-tap while in-flight)
  const handleResend = async (overrideChannel?: 'whatsapp' | 'email') => {
    if (!canResend || isResending) return;
    const requestedChannel = overrideChannel || (authType === 'email' ? 'email' : activeChannel);
    setIsResending(true);
    setCanResend(false);
    setCountdown(30);
    setErrorMessage('');
    try {
      const res = await authService.requestOtp({
        type: authType,
        identifier: resolvedIdentifier,
        phone: phoneNumber,
        channel: requestedChannel
      });
      if (res.success) {
        const usedChannel = res.channel || requestedChannel;
        setActiveChannel(usedChannel);
        const formattedPhone = phoneNumber.length === 10
          ? `+91 ${phoneNumber.slice(0, 5)} ${phoneNumber.slice(5)}`
          : `+91 ${phoneNumber}`;
        Alert.alert(
          'Code Resent',
          usedChannel === 'whatsapp'
            ? `OTP sent to your WhatsApp (${formattedPhone})`
            : authType === 'phone'
            ? 'WhatsApp unavailable — OTP sent to your email'
            : `OTP sent to your email (${resolvedIdentifier})`
        );
      } else {
        if (typeof res.remainingSeconds === 'number' && res.remainingSeconds > 0) {
          setCountdown(res.remainingSeconds);
          setCanResend(false);
        } else {
          setCanResend(true);
          setCountdown(0);
        }
        setErrorMessage(res.error || 'Failed to resend code.');
      }
    } catch {
      setCanResend(true);
      setCountdown(0);
      setErrorMessage('Failed to resend code.');
    } finally {
      setIsResending(false);
    }
  };

  // Verify entered OTP via real backend
  const handleVerify = async () => {
    const fullOtp = otp.join('');
    if (fullOtp.length !== 6) {
      setErrorMessage('Please enter the complete 6-digit verification code.');
      return;
    }

    setIsVerifying(true);
    setErrorMessage('');

    try {
      const result = await authService.verifyOtp({
        type: authType,
        identifier: resolvedIdentifier,
        phone: phoneNumber,
        code: fullOtp
      });
      if (result.success && result.user && result.token) {
        setIsSuccess(true);
        if (verifyTimerRef.current) clearTimeout(verifyTimerRef.current);
        verifyTimerRef.current = setTimeout(() => {
          verifyTimerRef.current = null;
          onVerificationSuccess(result.user!, result.token!);
        }, 600);
      } else {
        setErrorMessage(result.error || 'Invalid verification code.');
      }
    } catch {
      setErrorMessage('An unexpected error occurred during verification.');
    } finally {
      setIsVerifying(false);
    }
  };

  const isComplete = otp.every(d => d.length === 1);

  return (
    <View style={styles.root}>
      <StatusBar
        barStyle="dark-content"
        backgroundColor="#FFFFFF"
        translucent={Platform.OS === 'android'}
      />

      <KeyboardAvoidingView
        style={styles.keyboardView}
        enabled={false}
      >
        <ScrollView
          contentContainerStyle={[
            styles.scrollContent,
            { paddingTop: Math.max(insets.top + 8, 24), paddingBottom: Math.max(insets.bottom, 24) }
          ]}
          keyboardShouldPersistTaps="handled"
          bounces={false}
          showsVerticalScrollIndicator={false}
        >
          {/* Top Bar with Fixed Back Button (brought down slightly) */}
          <View style={styles.header}>
            <TouchableOpacity
              onPress={onBack}
              style={styles.backButton}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={
                authType === 'email'
                  ? 'Go back to email and phone input'
                  : 'Go back to phone input'
              }
            >
              <Icon name="arrow-back" size={22} color={BRAND_COLORS.charcoal} />
            </TouchableOpacity>
          </View>

          {/* Verification Titles & Form: Smoothly translates up above soft keyboard */}
          <Animated.View
            style={[
              styles.content,
              {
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
            {/* Centered JesFi Brand Logo (identical to Enter number screen, moves up with keyboard) */}
            <View style={styles.logoRow}>
              <Image
                source={OFFICIAL_LOGO}
                style={styles.logoImage}
                resizeMode="contain"
              />
            </View>

            <Text style={styles.heading}>
              {authType === 'email' ? 'Verify Email Address' : 'Verify Phone Number'}
            </Text>
            <Text style={styles.instruction}>
              {activeChannel === 'email'
                ? authType === 'phone'
                  ? 'WhatsApp unavailable — OTP sent to your email'
                  : 'OTP sent to your email'
                : `OTP sent to your WhatsApp (+91 ${phoneNumber.length === 10 ? `${phoneNumber.slice(0, 5)} ${phoneNumber.slice(5)}` : phoneNumber})`}
            </Text>

            {/* Destination Identifier & Edit Action */}
            <View style={styles.phoneBadgeRow}>
              <Text style={styles.phoneBadgeText}>
                {authType === 'email' ? resolvedIdentifier : `+91 ${phoneNumber}`}
              </Text>
              <TouchableOpacity onPress={onBack} style={styles.editPhoneBtn} activeOpacity={0.7}>
                <Text style={styles.editPhoneText}>Edit</Text>
              </TouchableOpacity>
            </View>

            {authType === 'email' && phoneNumber.length === 10 && (
              <View style={styles.demoPill}>
                <Text style={styles.demoPillText}>
                  Delivery Phone: <Text style={styles.demoPillBold}>+91 {phoneNumber}</Text>
                </Text>
              </View>
            )}

            {/* 6-Digit Segmented OTP Input */}
            <View style={styles.otpInputRow}>
              {otp.map((digit, index) => {
                const isCurrent = activeIdx === index;
                const isFilled = digit.length > 0;
                return (
                  <View
                    key={index}
                    style={[
                      styles.otpBox,
                      isCurrent && styles.otpBoxFocused,
                      isFilled && styles.otpBoxFilled,
                      !!errorMessage && styles.otpBoxError,
                      isSuccess && styles.otpBoxSuccess
                    ]}
                  >
                    <TextInput
                      ref={el => {
                        inputRefs.current[index] = el;
                      }}
                      value={digit}
                      onChangeText={val => handleDigitChange(val, index)}
                      onKeyPress={e => handleKeyPress(e, index)}
                      onFocus={() => setActiveIdx(index)}
                      keyboardType="number-pad"
                      maxLength={1}
                      selectTextOnFocus
                      style={styles.otpDigitText}
                      selectionColor={BRAND_COLORS.charcoal}
                    />
                  </View>
                );
              })}
            </View>

            {/* Error Message Display */}
            {!!errorMessage && <Text style={styles.errorText}>{errorMessage}</Text>}

            {/* Success Message Display */}
            {isSuccess && (
              <View style={styles.successBanner}>
                <Icon name="checkmark-circle" size={18} color="#22ae66ff" />
                <Text style={styles.successText}>Verification Successful! Entering JesFi...</Text>
              </View>
            )}

            {/* Verify Button */}
            <TouchableOpacity
              onPress={handleVerify}
              disabled={!isComplete || isVerifying || isSuccess}
              activeOpacity={0.85}
              style={[
                styles.verifyButton,
                (!isComplete || isVerifying) && styles.verifyButtonDisabled,
                isSuccess && styles.verifyButtonSuccess
              ]}
            >
              {isVerifying ? (
                <ActivityIndicator color={BRAND_COLORS.charcoal} />
              ) : isSuccess ? (
                <Text style={[styles.verifyButtonText, styles.verifyButtonTextSuccess]}>
                  Verified ✓
                </Text>
              ) : (
                <Text
                  style={[
                    styles.verifyButtonText,
                    !isComplete && styles.verifyButtonTextDisabled
                  ]}
                >
                  Verify & Proceed
                </Text>
              )}
            </TouchableOpacity>

            {/* Resend OTP Section */}
            <View style={styles.resendRow}>
              {canResend && !isResending ? (
                <View style={{ alignItems: 'center', gap: 8 }}>
                  <TouchableOpacity onPress={() => handleResend()} activeOpacity={0.7}>
                    <Text style={styles.resendActiveText}>Resend Code</Text>
                  </TouchableOpacity>
                  {activeChannel === 'whatsapp' && (
                    <TouchableOpacity onPress={() => handleResend('email')} activeOpacity={0.7}>
                      <Text style={styles.editPhoneText}>Send via Email instead</Text>
                    </TouchableOpacity>
                  )}
                </View>
              ) : (
                <Text style={styles.resendTimerText}>
                  Resend code in <Text style={styles.timerNumber}>{countdown}s</Text>
                </Text>
              )}
            </View>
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
    flexGrow: 1,
    paddingHorizontal: 22
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-start',
    marginTop: 8,
    marginBottom: 12
  },
  backButton: {
    width: 42,
    height: 42,
    borderRadius: 12,
    backgroundColor: '#F5F5F5',
    alignItems: 'center',
    justifyContent: 'center'
  },
  content: {
    alignItems: 'center',
    marginTop: 20
  },
  logoRow: {
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14
  },
  logoImage: {
    width: 52,
    height: 52
  },
  heading: {
    fontSize: 22,
    fontWeight: '700',
    color: '#333333',
    letterSpacing: -0.3,
    marginBottom: 6
  },
  instruction: {
    fontSize: 14,
    color: '#666666',
    textAlign: 'center'
  },
  phoneBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 6,
    marginBottom: 16
  },
  phoneBadgeText: {
    fontSize: 15,
    fontWeight: '800',
    color: BRAND_COLORS.charcoal
  },
  editPhoneBtn: {
    marginLeft: 10,
    backgroundColor: '#F3F4F6',
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 8
  },
  editPhoneText: {
    fontSize: 12,
    fontWeight: '700',
    color: BRAND_COLORS.charcoal
  },
  demoPill: {
    backgroundColor: '#FFFBEA',
    borderWidth: 1,
    borderColor: '#FDE68A',
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 10,
    marginBottom: 22
  },
  demoPillText: {
    fontSize: 12,
    color: '#92400E',
    fontWeight: '600'
  },
  demoPillBold: {
    fontWeight: '800',
    color: '#78350F'
  },
  otpInputRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    width: '100%',
    maxWidth: 340,
    marginBottom: 12
  },
  otpBox: {
    width: 48,
    height: 56,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: '#E5E5E5',
    backgroundColor: '#F9F9F9',
    alignItems: 'center',
    justifyContent: 'center'
  },
  otpBoxFocused: {
    borderColor: '#222222',
    backgroundColor: '#FFFFFF',
    borderWidth: 1.8
  },
  otpBoxFilled: {
    borderColor: '#B0B0B0',
    backgroundColor: '#FFFFFF'
  },
  otpBoxError: {
    borderColor: BRAND_COLORS.red,
    backgroundColor: '#FFF5F5'
  },
  otpBoxSuccess: {
    borderColor: '#16834A',
    backgroundColor: '#F0FDF4'
  },
  otpDigitText: {
    fontSize: 22,
    fontWeight: '600',
    color: '#383838',
    textAlign: 'center',
    width: '100%',
    height: '100%',
    includeFontPadding: false,
    textAlignVertical: 'center'
  },
  errorText: {
    color: BRAND_COLORS.red,
    fontSize: 13,
    fontWeight: '600',
    marginTop: 4,
    marginBottom: 10,
    textAlign: 'center'
  },
  successBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ECFDF5',
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 10,
    marginBottom: 12
  },
  successText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#16834A',
    marginLeft: 6
  },
  verifyButton: {
    backgroundColor: BRAND_COLORS.yellow,
    width: '100%',
    maxWidth: 340,
    height: 50,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 12,
    marginBottom: 18,
    ...Platform.select({
      ios: {
        shadowColor: BRAND_COLORS.yellow,
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.35,
        shadowRadius: 8
      },
      android: {
        elevation: 3
      }
    })
  },
  verifyButtonDisabled: {
    backgroundColor: '#EBEBEB',
    elevation: 0,
    shadowOpacity: 0
  },
  verifyButtonSuccess: {
    backgroundColor: '#00994aff'
  },
  verifyButtonText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#4d4d4dff',
    letterSpacing: 0.2
  },
  verifyButtonTextDisabled: {
    color: '#A8A8A8'
  },
  verifyButtonTextSuccess: {
    color: '#FFFFFF',
    fontWeight: '700'
  },
  resendRow: {
    marginTop: 8,
    paddingBottom: 14
  },
  resendTimerText: {
    fontSize: 13,
    color: '#a0a0a0ff'
  },
  timerNumber: {
    fontWeight: '600',
    color: BRAND_COLORS.charcoal
  },
  resendActiveText: {
    fontSize: 14,
    fontWeight: '800',
    color: BRAND_COLORS.charcoal,
    textDecorationLine: 'underline'
  }
});

export default OtpVerificationScreen;
