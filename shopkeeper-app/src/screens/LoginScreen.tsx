import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Keyboard,
  KeyboardAvoidingView,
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
import { Ionicons } from '@expo/vector-icons';
import {
  shopkeeperService,
  ShopkeeperShopInfo,
  ShopkeeperUserInfo
} from '../services/shopkeeperService';

export interface LoginScreenProps {
  onLoginSuccess: (session: {
    token: string;
    user: ShopkeeperUserInfo;
    shop: ShopkeeperShopInfo;
  }) => void;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({ onLoginSuccess }) => {
  const insets = useSafeAreaInsets();
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [phoneFocused, setPhoneFocused] = useState(false);
  const [emailFocused, setEmailFocused] = useState(false);
  const [isKeyboardVisible, setIsKeyboardVisible] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const emailInputRef = useRef<TextInput>(null);
  const scrollViewRef = useRef<ScrollView>(null);

  useEffect(() => {
    const showEv = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEv = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const s1 = Keyboard.addListener(showEv, () => {
      setIsKeyboardVisible(true);
      setTimeout(() => scrollViewRef.current?.scrollTo({ y: 40, animated: true }), 60);
    });
    const s2 = Keyboard.addListener(hideEv, () => setIsKeyboardVisible(false));
    return () => {
      s1.remove();
      s2.remove();
    };
  }, []);

  const handleLogin = async () => {
    const digits = phone.replace(/\D/g, '');
    if (digits.length < 10) {
      setError('Please enter your 10-digit registered shopkeeper phone number.');
      return;
    }

    setError(null);
    setLoading(true);
    try {
      const session = await shopkeeperService.login(digits.slice(-10), email.trim() || undefined);
      onLoginSuccess(session);
    } catch (err: any) {
      setError(err?.message || 'Unable to sign in. Please check your phone number.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={[styles.root, { paddingTop: Math.max(insets.top, 14) }]}>
      <StatusBar barStyle="dark-content" backgroundColor="#F8FAFC" />

      <KeyboardAvoidingView
        style={styles.keyboardView}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          ref={scrollViewRef}
          contentContainerStyle={[
            styles.scrollContent,
            isKeyboardVisible && styles.scrollContentKeyboard,
            { paddingBottom: Math.max(insets.bottom, 20) }
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Top Brand Header (No white box below logo) */}
          <View style={[styles.heroSection, isKeyboardVisible && styles.heroSectionCompact]}>
            <Image
              source={require('../../assets/branding/new-logo.png')}
              style={[styles.logo, isKeyboardVisible && styles.logoCompact]}
              resizeMode="contain"
            />

            <View style={styles.roleBadge}>
              <Ionicons name="storefront" size={12} color="#FFE500" />
              <Text style={styles.roleBadgeText}>STORE PARTNER</Text>
            </View>

            <Text style={[styles.appTitle, isKeyboardVisible && { fontSize: 20 }]}>
              JesFi Shopkeeper
            </Text>
            {!isKeyboardVisible && (
              <Text style={styles.appSubtitle}>
                Sign in with your registered store number to manage live orders
              </Text>
            )}
          </View>

          {/* Clean Bordered Auth Card (Zero box shadow) */}
          <View style={styles.authCard}>
            <Text style={styles.cardTitle}>Partner Sign In</Text>

            {error ? (
              <View style={styles.errorBanner}>
                <Ionicons name="alert-circle" size={17} color="#DC2626" />
                <Text style={styles.errorBannerText}>{error}</Text>
              </View>
            ) : null}

            {/* Phone Number */}
            <View style={styles.inputGroup}>
              <Text style={styles.label}>Registered Phone Number *</Text>
              <View
                style={[
                  styles.inputContainer,
                  phoneFocused && styles.inputFocused
                ]}
              >
                <View style={styles.prefixChip}>
                  <Text style={styles.prefixText}>+91</Text>
                </View>
                <TextInput
                  style={styles.input}
                  placeholder="10-digit mobile number"
                  placeholderTextColor="#9CA3AF"
                  value={phone}
                  onChangeText={(txt) => {
                    setPhone(txt.replace(/[^0-9]/g, '').slice(0, 10));
                    if (error) setError(null);
                  }}
                  onFocus={() => setPhoneFocused(true)}
                  onBlur={() => setPhoneFocused(false)}
                  keyboardType="phone-pad"
                  maxLength={10}
                  returnKeyType="next"
                  onSubmitEditing={() => emailInputRef.current?.focus()}
                  editable={!loading}
                />
                {phone.length > 0 && !loading ? (
                  <TouchableOpacity onPress={() => setPhone('')} style={styles.clearBtn}>
                    <Ionicons name="close-circle" size={18} color="#9CA3AF" />
                  </TouchableOpacity>
                ) : null}
              </View>
            </View>

            {/* Optional Email */}
            <View style={styles.inputGroup}>
              <Text style={styles.label}>Email Address (Optional)</Text>
              <View
                style={[
                  styles.inputContainer,
                  emailFocused && styles.inputFocused
                ]}
              >
                <Ionicons
                  name="mail-outline"
                  size={18}
                  color={emailFocused ? '#171717' : '#6B7280'}
                  style={styles.inputIcon}
                />
                <TextInput
                  ref={emailInputRef}
                  style={styles.input}
                  placeholder="shopkeeper@jesfi.in"
                  placeholderTextColor="#9CA3AF"
                  value={email}
                  onChangeText={(txt) => {
                    setEmail(txt);
                    if (error) setError(null);
                  }}
                  onFocus={() => setEmailFocused(true)}
                  onBlur={() => setEmailFocused(false)}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="email-address"
                  returnKeyType="done"
                  onSubmitEditing={handleLogin}
                  editable={!loading}
                />
                {email.length > 0 && !loading ? (
                  <TouchableOpacity onPress={() => setEmail('')} style={styles.clearBtn}>
                    <Ionicons name="close-circle" size={18} color="#9CA3AF" />
                  </TouchableOpacity>
                ) : null}
              </View>
            </View>

            <TouchableOpacity
              activeOpacity={0.86}
              onPress={handleLogin}
              disabled={loading}
              style={[styles.primaryBtn, loading && { opacity: 0.7 }]}
            >
              {loading ? (
                <ActivityIndicator size="small" color="#171717" />
              ) : (
                <>
                  <Text style={styles.primaryBtnText}>Sign In to Store</Text>
                  <Ionicons name="arrow-forward" size={18} color="#171717" />
                </>
              )}
            </TouchableOpacity>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#F8FAFC'
  },
  keyboardView: {
    flex: 1
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 20,
    paddingVertical: 16
  },
  scrollContentKeyboard: {
    justifyContent: 'flex-start',
    paddingTop: 10
  },
  heroSection: {
    alignItems: 'center',
    marginBottom: 18
  },
  heroSectionCompact: {
    marginBottom: 12
  },
  logo: {
    width: 64,
    height: 64,
    marginBottom: 8
  },
  logoCompact: {
    width: 44,
    height: 44,
    marginBottom: 6
  },
  roleBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#171717',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    marginBottom: 6
  },
  roleBadgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.7
  },
  appTitle: {
    fontSize: 23,
    fontWeight: '900',
    color: '#171717'
  },
  appSubtitle: {
    fontSize: 13,
    color: '#4B5563',
    textAlign: 'center',
    marginTop: 4,
    paddingHorizontal: 14,
    lineHeight: 18
  },
  authCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 20,
    borderWidth: 1,
    borderColor: '#171717'
  },
  cardTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#171717',
    marginBottom: 14
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FEF2F2',
    borderRadius: 10,
    padding: 10,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: '#FECACA'
  },
  errorBannerText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '600',
    color: '#B91C1C'
  },
  inputGroup: {
    marginBottom: 14
  },
  label: {
    fontSize: 12,
    fontWeight: '700',
    color: '#374151',
    marginBottom: 6
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 48,
    borderRadius: 12,
    backgroundColor: '#F9FAFB',
    borderWidth: 1,
    borderColor: '#D1D5DB',
    paddingHorizontal: 10
  },
  inputFocused: {
    borderColor: '#171717',
    backgroundColor: '#FFFFFF'
  },
  prefixChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: '#E5E7EB',
    marginRight: 8
  },
  prefixText: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#171717'
  },
  inputIcon: {
    marginRight: 8,
    marginLeft: 2
  },
  input: {
    flex: 1,
    fontSize: 14.5,
    fontWeight: '600',
    color: '#171717',
    paddingVertical: 8
  },
  clearBtn: {
    padding: 4
  },
  primaryBtn: {
    height: 50,
    borderRadius: 12,
    backgroundColor: '#FFE500',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 6
  },
  primaryBtnText: {
    fontSize: 15,
    fontWeight: '900',
    color: '#171717'
  }
});
