import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Modal,
  StatusBar,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { colors, spacing, typography, radii } from '../../design-system/tokens';
import { Button } from '../../design-system/Button';
import { useAuth } from '../../context/AuthContext';
import authService from '../../services/authService';

export const LoginScreen: React.FC = () => {
  const { login } = useAuth();
  const passwordInputRef = useRef<TextInput | null>(null);
  const scrollViewRef = useRef<ScrollView | null>(null);

  const [isKeyboardVisible, setIsKeyboardVisible] = useState(false);

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const showSub = Keyboard.addListener(showEvent, () => {
      setIsKeyboardVisible(true);
      setTimeout(() => {
        scrollViewRef.current?.scrollTo({ y: 40, animated: true });
      }, 60);
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      setIsKeyboardVisible(false);
    });

    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [emailFocused, setEmailFocused] = useState(false);
  const [passwordFocused, setPasswordFocused] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({});

  // Forgot Password Modal state
  const [resetModalVisible, setResetModalVisible] = useState(false);
  const [resetStep, setResetStep] = useState<'request' | 'confirm'>('request');
  const [resetEmail, setResetEmail] = useState('');
  const [resetOtp, setResetOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [resetLoading, setResetLoading] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const [resetInfo, setResetInfo] = useState<string | null>(null);

  const validate = (): boolean => {
    const errors: { email?: string; password?: string } = {};
    const trimmedEmail = email.trim();

    if (!trimmedEmail) {
      errors.email = 'Email address is required.';
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      errors.email = 'Please enter a valid email address.';
    }

    if (!password) {
      errors.password = 'Password is required.';
    } else if (password.length < 6) {
      errors.password = 'Password must be at least 6 characters.';
    }

    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleLogin = async () => {
    if (loading) return;
    setErrorMessage(null);
    setSuccessMessage(null);

    if (!validate()) {
      return;
    }

    try {
      setLoading(true);
      await login({ email: email.trim().toLowerCase(), password });
    } catch (err: any) {
      setErrorMessage(
        err?.message || 'Sign in failed. Please check your credentials and internet connection.'
      );
    } finally {
      setLoading(false);
    }
  };

  const openResetModal = () => {
    setResetEmail(email.trim().toLowerCase());
    setResetOtp('');
    setNewPassword('');
    setConfirmPassword('');
    setResetError(null);
    setResetInfo(null);
    setResetStep('request');
    setResetModalVisible(true);
  };

  const handleRequestResetOtp = async () => {
    const trimmed = resetEmail.trim().toLowerCase();
    if (!trimmed || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setResetError('Please enter a valid registered email address.');
      return;
    }

    setResetLoading(true);
    setResetError(null);
    setResetInfo(null);
    try {
      const res = await authService.requestPasswordReset(trimmed);
      setResetInfo(res?.message || `Verification code sent to ${trimmed}.`);
      setResetStep('confirm');
    } catch (err: any) {
      setResetError(err?.message || 'Unable to send reset code right now.');
    } finally {
      setResetLoading(false);
    }
  };

  const handleConfirmReset = async () => {
    if (resetOtp.trim().length !== 6) {
      setResetError('Please enter the 6-digit verification code.');
      return;
    }
    if (newPassword.length < 8) {
      setResetError('New password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setResetError('Passwords do not match.');
      return;
    }

    setResetLoading(true);
    setResetError(null);
    try {
      const res = await authService.resetPassword({
        email: resetEmail.trim().toLowerCase(),
        otp: resetOtp.trim(),
        newPassword,
        confirmPassword,
      });
      setEmail(resetEmail.trim().toLowerCase());
      setPassword('');
      setFieldErrors({});
      setErrorMessage(null);
      setSuccessMessage(res?.message || 'Password updated. You can now sign in.');
      setResetModalVisible(false);
    } catch (err: any) {
      setResetError(err?.message || 'Failed to reset password. Please check the code and try again.');
    } finally {
      setResetLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="dark-content" backgroundColor={colors.surfaceSubtle} />

      <KeyboardAvoidingView
        style={styles.keyboardView}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          ref={scrollViewRef}
          contentContainerStyle={[
            styles.scrollContent,
            isKeyboardVisible && styles.scrollContentKeyboard,
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Top Brand Header */}
          <View style={styles.heroSection}>
            <View style={styles.logoRow}>
              <Image
                source={require('../../../assets/branding/new-logo.png')}
                style={styles.logo}
                resizeMode="contain"
              />
            </View>

            <View style={styles.roleBadge}>
              <Ionicons name="bicycle" size={13} color={colors.primaryYellow} />
              <Text style={styles.roleBadgeText}>DELIVERY PARTNER</Text>
            </View>

            <Text style={styles.appTitle}>JesFi Rider</Text>
            <Text style={styles.appSubtitle}>
              Sign in with your dispatch credentials to begin your shift
            </Text>
          </View>

          {/* Elevated Authentication Card */}
          <View style={styles.authCard}>
            <Text style={styles.cardTitle}>Partner Sign In</Text>

            {successMessage ? (
              <View style={styles.successBanner}>
                <Ionicons name="checkmark-circle" size={18} color={colors.successGreen} />
                <Text style={styles.successBannerText}>{successMessage}</Text>
              </View>
            ) : null}

            {errorMessage ? (
              <View style={styles.errorBanner}>
                <Ionicons name="alert-circle" size={18} color={colors.primaryRed} />
                <Text style={styles.errorBannerText}>{errorMessage}</Text>
              </View>
            ) : null}

            {/* Email Input */}
            <View style={styles.inputGroup}>
              <Text style={styles.label}>Email Address</Text>
              <View
                style={[
                  styles.inputContainer,
                  emailFocused && styles.inputFocused,
                  Boolean(fieldErrors.email) && styles.inputError,
                ]}
              >
                <Ionicons
                  name="mail-outline"
                  size={18}
                  color={emailFocused ? colors.charcoal : colors.textSecondary}
                  style={styles.inputIcon}
                />
                <TextInput
                  style={styles.input}
                  placeholder="partner@jesfi.in"
                  placeholderTextColor={colors.textMuted}
                  value={email}
                  onChangeText={(text) => {
                    setEmail(text);
                    if (fieldErrors.email) {
                      setFieldErrors((prev) => ({ ...prev, email: undefined }));
                    }
                  }}
                  onFocus={() => setEmailFocused(true)}
                  onBlur={() => setEmailFocused(false)}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="email-address"
                  returnKeyType="next"
                  onSubmitEditing={() => passwordInputRef.current?.focus()}
                  editable={!loading}
                  accessibilityLabel="Rider Email Input"
                />
                {email.length > 0 && !loading ? (
                  <TouchableOpacity
                    onPress={() => setEmail('')}
                    style={styles.clearBtn}
                    accessibilityLabel="Clear email"
                  >
                    <Ionicons name="close-circle" size={18} color={colors.textMuted} />
                  </TouchableOpacity>
                ) : null}
              </View>
              {fieldErrors.email ? (
                <Text style={styles.fieldErrorText}>{fieldErrors.email}</Text>
              ) : null}
            </View>

            {/* Password Input */}
            <View style={styles.inputGroup}>
              <Text style={styles.label}>Password</Text>
              <View
                style={[
                  styles.inputContainer,
                  passwordFocused && styles.inputFocused,
                  Boolean(fieldErrors.password) && styles.inputError,
                ]}
              >
                <Ionicons
                  name="lock-closed-outline"
                  size={18}
                  color={passwordFocused ? colors.charcoal : colors.textSecondary}
                  style={styles.inputIcon}
                />
                <TextInput
                  ref={passwordInputRef}
                  style={styles.input}
                  placeholder="Enter your password"
                  placeholderTextColor={colors.textMuted}
                  value={password}
                  onChangeText={(text) => {
                    setPassword(text);
                    if (fieldErrors.password) {
                      setFieldErrors((prev) => ({ ...prev, password: undefined }));
                    }
                  }}
                  onFocus={() => setPasswordFocused(true)}
                  onBlur={() => setPasswordFocused(false)}
                  secureTextEntry={!showPassword}
                  autoCapitalize="none"
                  autoCorrect={false}
                  returnKeyType="go"
                  onSubmitEditing={handleLogin}
                  editable={!loading}
                  accessibilityLabel="Rider Password Input"
                />
                <TouchableOpacity
                  onPress={() => setShowPassword(!showPassword)}
                  style={styles.eyeButton}
                  accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
                  accessibilityRole="button"
                >
                  <Ionicons
                    name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                    size={20}
                    color={colors.textSecondary}
                  />
                </TouchableOpacity>
              </View>
              {fieldErrors.password ? (
                <Text style={styles.fieldErrorText}>{fieldErrors.password}</Text>
              ) : null}
              <TouchableOpacity
                onPress={openResetModal}
                activeOpacity={0.7}
                style={styles.forgotBtnRow}
              >
                <Text style={styles.forgotLink}>Forgot password?</Text>
              </TouchableOpacity>
            </View>

            {/* Submit Button */}
            <Button
              title="Sign In"
              onPress={handleLogin}
              loading={loading}
              disabled={loading}
              variant="primary"
              style={styles.loginButton}
            />
          </View>

          {/* Operational Notice Footer (hidden while typing to keep form unobstructed) */}
          {!isKeyboardVisible && (
            <View style={styles.footerNotice}>
              <Ionicons name="shield-checkmark-outline" size={16} color={colors.textSecondary} />
              <Text style={styles.footerNoticeText}>
                Rider accounts are created and managed by JesFi Admin. Contact your hub supervisor for onboarding or town reassignment.
              </Text>
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>

      {/* Forgot Password Modal */}
      <Modal
        visible={resetModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setResetModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Reset Password</Text>
              <TouchableOpacity
                onPress={() => setResetModalVisible(false)}
                style={styles.modalCloseBtn}
                accessibilityLabel="Close reset modal"
              >
                <Ionicons name="close" size={20} color={colors.charcoal} />
              </TouchableOpacity>
            </View>

            {resetError ? (
              <View style={styles.errorBanner}>
                <Ionicons name="alert-circle" size={16} color={colors.primaryRed} />
                <Text style={styles.errorBannerText}>{resetError}</Text>
              </View>
            ) : null}

            {resetInfo ? (
              <View style={styles.infoBanner}>
                <Ionicons name="mail" size={16} color="#1D4ED8" />
                <Text style={styles.infoBannerText}>{resetInfo}</Text>
              </View>
            ) : null}

            {resetStep === 'request' ? (
              <>
                <Text style={styles.modalSubtitle}>
                  Enter your registered rider email address to receive a 6-digit password reset code.
                </Text>
                <View style={[styles.inputContainer, { marginBottom: spacing.md }]}>
                  <Ionicons name="mail-outline" size={18} color={colors.textSecondary} style={styles.inputIcon} />
                  <TextInput
                    style={styles.input}
                    placeholder="partner@jesfi.in"
                    placeholderTextColor={colors.textMuted}
                    value={resetEmail}
                    onChangeText={setResetEmail}
                    autoCapitalize="none"
                    keyboardType="email-address"
                    editable={!resetLoading}
                  />
                </View>
                <TouchableOpacity
                  style={[styles.modalPrimaryBtn, resetLoading && styles.modalBtnDisabled]}
                  onPress={handleRequestResetOtp}
                  disabled={resetLoading}
                >
                  {resetLoading ? (
                    <ActivityIndicator size="small" color={colors.charcoal} />
                  ) : (
                    <Text style={styles.modalPrimaryBtnText}>Send Reset Code</Text>
                  )}
                </TouchableOpacity>
              </>
            ) : (
              <>
                <Text style={styles.modalSubtitle}>
                  Enter the 6-digit code sent to {resetEmail} and choose a new password (min 8 characters with letters & numbers).
                </Text>
                <View style={[styles.inputContainer, { marginBottom: spacing.sm }]}>
                  <Ionicons name="keypad-outline" size={18} color={colors.textSecondary} style={styles.inputIcon} />
                  <TextInput
                    style={styles.input}
                    placeholder="6-digit OTP code"
                    placeholderTextColor={colors.textMuted}
                    value={resetOtp}
                    onChangeText={(t) => setResetOtp(t.replace(/\D/g, '').slice(0, 6))}
                    keyboardType="number-pad"
                    maxLength={6}
                    editable={!resetLoading}
                  />
                </View>
                <View style={[styles.inputContainer, { marginBottom: spacing.sm }]}>
                  <Ionicons name="lock-closed-outline" size={18} color={colors.textSecondary} style={styles.inputIcon} />
                  <TextInput
                    style={styles.input}
                    placeholder="New password"
                    placeholderTextColor={colors.textMuted}
                    value={newPassword}
                    onChangeText={setNewPassword}
                    secureTextEntry
                    autoCapitalize="none"
                    editable={!resetLoading}
                  />
                </View>
                <View style={[styles.inputContainer, { marginBottom: spacing.md }]}>
                  <Ionicons name="lock-closed-outline" size={18} color={colors.textSecondary} style={styles.inputIcon} />
                  <TextInput
                    style={styles.input}
                    placeholder="Confirm new password"
                    placeholderTextColor={colors.textMuted}
                    value={confirmPassword}
                    onChangeText={setConfirmPassword}
                    secureTextEntry
                    autoCapitalize="none"
                    editable={!resetLoading}
                  />
                </View>
                <TouchableOpacity
                  style={[styles.modalPrimaryBtn, resetLoading && styles.modalBtnDisabled]}
                  onPress={handleConfirmReset}
                  disabled={resetLoading}
                >
                  {resetLoading ? (
                    <ActivityIndicator size="small" color={colors.charcoal} />
                  ) : (
                    <Text style={styles.modalPrimaryBtnText}>Update Password</Text>
                  )}
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => setResetStep('request')}
                  style={styles.modalSecondaryLink}
                >
                  <Text style={styles.modalSecondaryLinkText}>Change email or resend code</Text>
                </TouchableOpacity>
              </>
            )}
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.surfaceSubtle,
  },
  keyboardView: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.lg,
  },
  scrollContentKeyboard: {
    justifyContent: 'flex-start',
    paddingTop: spacing.md,
    paddingBottom: spacing.xl,
  },
  heroSection: {
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  logoRow: {
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  logo: {
    width: 44,
    height: 44,
  },
  roleBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.charcoal,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radii.pill,
    marginBottom: 6,
  },
  roleBadgeText: {
    color: colors.white,
    fontSize: 10,
    fontWeight: typography.weights.bold,
    letterSpacing: 0.7,
  },
  appTitle: {
    fontSize: 22,
    fontWeight: typography.weights.heavy,
    color: colors.charcoal,
    letterSpacing: -0.4,
  },
  appSubtitle: {
    fontSize: 12.5,
    color: colors.textSecondary,
    textAlign: 'center',
    marginTop: 2,
    maxWidth: 260,
    lineHeight: 17,
  },
  authCard: {
    backgroundColor: colors.white,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.charcoal,
    padding: spacing.xl,
  },
  cardTitle: {
    fontSize: typography.sizes.lg,
    fontWeight: typography.weights.bold,
    color: colors.charcoal,
    marginBottom: spacing.lg,
  },
  successBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.successBackground,
    borderWidth: 1,
    borderColor: '#BBF7D0',
    borderRadius: radii.md,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  successBannerText: {
    flex: 1,
    fontSize: typography.sizes.xs,
    color: '#166534',
    fontWeight: typography.weights.semibold,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: radii.md,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  errorBannerText: {
    flex: 1,
    fontSize: typography.sizes.xs,
    color: colors.primaryRed,
    fontWeight: typography.weights.semibold,
  },
  infoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: radii.md,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  infoBannerText: {
    flex: 1,
    fontSize: typography.sizes.xs,
    color: '#1E40AF',
    fontWeight: typography.weights.semibold,
  },
  inputGroup: {
    marginBottom: spacing.md,
  },
  label: {
    fontSize: 13,
    fontWeight: typography.weights.semibold,
    color: colors.charcoal,
    marginBottom: 6,
  },
  forgotBtnRow: {
    alignSelf: 'flex-end',
    marginTop: 8,
    paddingVertical: 2,
  },
  forgotLink: {
    fontSize: 12,
    fontWeight: typography.weights.bold,
    color: colors.charcoal,
    textDecorationLine: 'underline',
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1.2,
    borderColor: colors.borderGrey,
    borderRadius: radii.lg,
    paddingHorizontal: spacing.md,
    height: 50,
  },
  inputFocused: {
    borderColor: colors.charcoal,
    backgroundColor: colors.white,
  },
  inputError: {
    borderColor: colors.primaryRed,
    backgroundColor: '#FEF2F2',
  },
  inputIcon: {
    marginRight: spacing.sm,
  },
  input: {
    flex: 1,
    fontSize: typography.sizes.sm,
    color: colors.charcoal,
    fontWeight: typography.weights.medium,
    height: '100%',
  },
  clearBtn: {
    padding: 4,
  },
  eyeButton: {
    padding: 6,
  },
  fieldErrorText: {
    color: colors.primaryRed,
    fontSize: 12,
    fontWeight: typography.weights.semibold,
    marginTop: 5,
    marginLeft: 2,
  },
  loginButton: {
    marginTop: spacing.sm,
    height: 52,
    borderRadius: radii.lg,
  },
  footerNotice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    marginTop: spacing.xl,
    paddingHorizontal: spacing.sm,
  },
  footerNoticeText: {
    flex: 1,
    fontSize: 12,
    color: colors.textSecondary,
    lineHeight: 18,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
  },
  modalCard: {
    backgroundColor: colors.white,
    borderRadius: 20,
    padding: spacing.xl,
    elevation: 6,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  modalTitle: {
    fontSize: typography.sizes.lg,
    fontWeight: typography.weights.bold,
    color: colors.charcoal,
  },
  modalCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.lightGrey,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalSubtitle: {
    fontSize: typography.sizes.xs,
    color: colors.textSecondary,
    lineHeight: 18,
    marginBottom: spacing.md,
  },
  modalPrimaryBtn: {
    backgroundColor: colors.primaryYellow,
    height: 48,
    borderRadius: radii.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBtnDisabled: {
    opacity: 0.6,
  },
  modalPrimaryBtnText: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.bold,
    color: colors.charcoal,
  },
  modalSecondaryLink: {
    alignSelf: 'center',
    marginTop: spacing.md,
    paddingVertical: 4,
  },
  modalSecondaryLinkText: {
    fontSize: 12,
    fontWeight: typography.weights.semibold,
    color: colors.textSecondary,
    textDecorationLine: 'underline',
  },
});

export default LoginScreen;
