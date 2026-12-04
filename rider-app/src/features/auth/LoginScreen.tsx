import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Image,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { colors, spacing, typography, radii } from '../../design-system/tokens';
import { Button } from '../../design-system/Button';
import { Card } from '../../design-system/Card';
import { useAuth } from '../../context/AuthContext';

export interface DemoRiderPreset {
  name: string;
  town: string;
  email: string;
  password: string;
}

export const DEMO_RIDERS: DemoRiderPreset[] = [
  {
    name: 'Arun Kumar',
    town: 'Central Town',
    email: 'rider1.central@jesfi.local',
    password: 'JesFiSeedPass_123!',
  },
  {
    name: 'Deepak Raj',
    town: 'South Town',
    email: 'rider1.south@jesfi.local',
    password: 'JesFiSeedPass_123!',
  },
  {
    name: 'Suhail Khan',
    town: 'North Town',
    email: 'rider1.north@jesfi.local',
    password: 'JesFiSeedPass_123!',
  },
  {
    name: 'Rahul Varma',
    town: 'East Town',
    email: 'rider1.east@jesfi.local',
    password: 'JesFiSeedPass_123!',
  },
];

export const LoginScreen: React.FC = () => {
  const { login } = useAuth();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({});
  const [selectedDemoIndex, setSelectedDemoIndex] = useState<number>(0);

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

  const handleLogin = async (overrideEmail?: string, overridePassword?: string) => {
    if (loading) return; // Prevent repeated submissions
    setErrorMessage(null);

    const loginEmail = overrideEmail || email;
    const loginPassword = overridePassword || password;

    if (!overrideEmail && !validate()) {
      return;
    }

    try {
      setLoading(true);
      await login({ email: loginEmail, password: loginPassword });
    } catch (err: any) {
      setErrorMessage(
        err.message || 'Login failed. Please verify your credentials and network connection.'
      );
    } finally {
      setLoading(false);
    }
  };

  const selectDemoRider = (index: number) => {
    setSelectedDemoIndex(index);
    const rider = DEMO_RIDERS[index];
    setEmail(rider.email);
    setPassword(rider.password);
    setFieldErrors({});
    setErrorMessage(null);
  };

  const handleQuickDemoLogin = (index: number) => {
    setSelectedDemoIndex(index);
    const rider = DEMO_RIDERS[index];
    setEmail(rider.email);
    setPassword(rider.password);
    setFieldErrors({});
    handleLogin(rider.email, rider.password);
  };

  const isDevMode = typeof __DEV__ !== 'undefined' ? __DEV__ : process.env.NODE_ENV !== 'production';

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView
        style={styles.keyboardView}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Header Branding */}
          <View style={styles.brandingSection}>
            <Image
              source={require('../../../assets/branding/jesfi-logo.png')}
              style={styles.logo}
              resizeMode="contain"
            />
            <Text style={styles.appTitle}>JesFi Rider</Text>
            <Text style={styles.appSubtitle}>Delivery Partner Portal</Text>
          </View>

          {/* Quick Demo Access Card — Strictly gated to development environment */}
          {isDevMode && (
            <Card variant="outlined" style={styles.demoCard}>
              <View style={styles.demoHeader}>
                <View style={styles.demoTitleGroup}>
                  <Ionicons name="flash" size={18} color="#854D0E" />
                  <Text style={styles.demoTitle}>Quick Demo Sign-In</Text>
                </View>
                <View style={styles.demoBadge}>
                  <Text style={styles.demoBadgeText}>DEV MODE</Text>
                </View>
              </View>

              <Text style={styles.demoDescription}>
                Select a demo delivery partner stationed at your desired town to test order deliveries:
              </Text>

              {/* Demo Rider Chips */}
              <View style={styles.demoChipsRow}>
                {DEMO_RIDERS.map((rider, idx) => {
                  const isSelected = selectedDemoIndex === idx;
                  return (
                    <TouchableOpacity
                      key={rider.email}
                      style={[styles.demoChip, isSelected && styles.demoChipSelected]}
                      onPress={() => selectDemoRider(idx)}
                      activeOpacity={0.7}
                    >
                      <Text style={[styles.demoChipName, isSelected && styles.demoChipNameSelected]}>
                        {rider.name}
                      </Text>
                      <Text style={[styles.demoChipTown, isSelected && styles.demoChipTownSelected]}>
                        {rider.town}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* 1-Tap Quick Login Button */}
              <TouchableOpacity
                style={styles.quickLoginButton}
                onPress={() => handleQuickDemoLogin(selectedDemoIndex)}
                disabled={loading}
                activeOpacity={0.8}
              >
                {loading ? (
                  <ActivityIndicator size="small" color={colors.charcoal} />
                ) : (
                  <>
                    <Ionicons name="log-in-outline" size={18} color={colors.charcoal} />
                    <Text style={styles.quickLoginText}>
                      1-Tap Sign In as {DEMO_RIDERS[selectedDemoIndex].name}
                    </Text>
                  </>
                )}
              </TouchableOpacity>

              <Text style={styles.demoNote}>
                * Development tool only. Real rider accounts are provisioned by JesFi Super Admin.
              </Text>
            </Card>
          )}

          {/* Manual Form Card */}
          <Card variant="outlined" style={styles.formCard}>
            <Text style={styles.loginHeading}>Or sign in with credentials</Text>

            {/* Error Banner */}
            {errorMessage ? (
              <View style={styles.errorBanner}>
                <Ionicons name="alert-circle" size={18} color={colors.primaryRed} />
                <Text style={styles.errorBannerText}>{errorMessage}</Text>
              </View>
            ) : null}

            {/* Email Field */}
            <View style={styles.inputGroup}>
              <Text style={styles.label}>Email Address</Text>
              <View
                style={[
                  styles.inputContainer,
                  Boolean(fieldErrors.email) && styles.inputError,
                ]}
              >
                <Ionicons
                  name="mail-outline"
                  size={18}
                  color={colors.textSecondary}
                  style={styles.inputIcon}
                />
                <TextInput
                  style={styles.input}
                  placeholder="rider1.central@jesfi.local"
                  placeholderTextColor={colors.textMuted}
                  value={email}
                  onChangeText={(text) => {
                    setEmail(text);
                    if (fieldErrors.email) {
                      setFieldErrors((prev) => ({ ...prev, email: undefined }));
                    }
                  }}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="email-address"
                  editable={!loading}
                  accessibilityLabel="Rider Email Input"
                />
              </View>
              {fieldErrors.email ? (
                <Text style={styles.fieldErrorText}>{fieldErrors.email}</Text>
              ) : null}
            </View>

            {/* Password Field */}
            <View style={styles.inputGroup}>
              <Text style={styles.label}>Password</Text>
              <View
                style={[
                  styles.inputContainer,
                  Boolean(fieldErrors.password) && styles.inputError,
                ]}
              >
                <Ionicons
                  name="lock-closed-outline"
                  size={18}
                  color={colors.textSecondary}
                  style={styles.inputIcon}
                />
                <TextInput
                  style={styles.input}
                  placeholder="Enter password"
                  placeholderTextColor={colors.textMuted}
                  value={password}
                  onChangeText={(text) => {
                    setPassword(text);
                    if (fieldErrors.password) {
                      setFieldErrors((prev) => ({ ...prev, password: undefined }));
                    }
                  }}
                  secureTextEntry={!showPassword}
                  autoCapitalize="none"
                  autoCorrect={false}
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
            </View>

            {/* Submit Button */}
            <Button
              title="Sign In as Delivery Partner"
              onPress={() => handleLogin()}
              loading={loading}
              disabled={loading}
              variant="primary"
              style={styles.loginButton}
            />

            {/* Operational Notice */}
            <View style={styles.noticeBox}>
              <Ionicons name="shield-checkmark-outline" size={16} color={colors.textSecondary} />
              <Text style={styles.noticeText}>
                Production Rider accounts are securely managed by JesFi Super Admin. Contact dispatch for credentials or station transfers.
              </Text>
            </View>
          </Card>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.white,
  },
  keyboardView: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    padding: spacing.lg,
    paddingBottom: 40,
    justifyContent: 'center',
    gap: spacing.lg,
  },
  brandingSection: {
    alignItems: 'center',
    gap: 2,
    marginTop: spacing.md,
  },
  logo: {
    width: 130,
    height: 52,
    marginBottom: spacing.xs,
  },
  appTitle: {
    fontSize: typography.sizes.hero,
    fontWeight: typography.weights.heavy,
    color: colors.charcoal,
    letterSpacing: -0.5,
  },
  appSubtitle: {
    fontSize: typography.sizes.xs,
    color: colors.textSecondary,
    fontWeight: typography.weights.semibold,
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },

  // Demo Card
  demoCard: {
    backgroundColor: '#FFFDF0',
    borderColor: '#FDE68A',
    padding: spacing.md,
    gap: spacing.sm,
  },
  demoHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  demoTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  demoTitle: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.bold,
    color: '#854D0E',
  },
  demoBadge: {
    backgroundColor: '#FEF08A',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radii.pill,
  },
  demoBadgeText: {
    fontSize: 9,
    fontWeight: typography.weights.bold,
    color: '#854D0E',
    letterSpacing: 0.5,
  },
  demoDescription: {
    fontSize: typography.sizes.xs,
    color: '#92400E',
    lineHeight: 16,
  },
  demoChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginTop: 2,
  },
  demoChip: {
    backgroundColor: colors.white,
    borderColor: '#FDE68A',
    borderWidth: 1,
    borderRadius: radii.sm,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  demoChipSelected: {
    backgroundColor: colors.primaryYellow,
    borderColor: colors.charcoal,
  },
  demoChipName: {
    fontSize: 11,
    fontWeight: typography.weights.bold,
    color: colors.charcoal,
  },
  demoChipNameSelected: {
    color: colors.charcoal,
  },
  demoChipTown: {
    fontSize: 10,
    color: colors.textSecondary,
    marginTop: 1,
  },
  demoChipTownSelected: {
    color: colors.charcoal,
    fontWeight: typography.weights.medium,
  },
  quickLoginButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    backgroundColor: colors.primaryYellow,
    paddingVertical: 11,
    paddingHorizontal: spacing.md,
    borderRadius: radii.md,
    marginTop: spacing.xs,
    borderWidth: 1.5,
    borderColor: colors.charcoal,
  },
  quickLoginText: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.bold,
    color: colors.charcoal,
  },
  demoNote: {
    fontSize: 10,
    color: '#B45309',
    fontStyle: 'italic',
    textAlign: 'center',
    marginTop: 2,
  },

  // Manual Form Card
  formCard: {
    gap: spacing.md,
  },
  loginHeading: {
    fontSize: typography.sizes.md,
    fontWeight: typography.weights.bold,
    color: colors.charcoal,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: '#FEE2E2',
    borderWidth: 1,
    borderColor: '#FCA5A5',
    padding: spacing.sm,
    borderRadius: radii.sm,
  },
  errorBannerText: {
    fontSize: typography.sizes.xs,
    color: colors.primaryRed,
    fontWeight: typography.weights.semibold,
    flex: 1,
  },
  inputGroup: {
    gap: 4,
  },
  label: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.semibold,
    color: colors.charcoal,
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.borderGrey,
    borderRadius: radii.md,
    backgroundColor: colors.white,
    paddingHorizontal: spacing.md,
    minHeight: 46,
  },
  inputError: {
    borderColor: colors.primaryRed,
  },
  inputIcon: {
    marginRight: spacing.sm,
  },
  input: {
    flex: 1,
    fontSize: typography.sizes.sm,
    color: colors.charcoal,
    paddingVertical: spacing.xs,
  },
  eyeButton: {
    padding: spacing.xs,
  },
  fieldErrorText: {
    fontSize: typography.sizes.xs,
    color: colors.primaryRed,
    marginTop: 2,
  },
  loginButton: {
    marginTop: spacing.xs,
  },
  noticeBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.xs,
    backgroundColor: colors.lightGrey,
    padding: spacing.sm,
    borderRadius: radii.sm,
    marginTop: 2,
  },
  noticeText: {
    fontSize: 11,
    color: colors.textSecondary,
    flex: 1,
    lineHeight: 16,
  },
});

export default LoginScreen;
