import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Platform,
  ScrollView,
  TextInput,
  ActivityIndicator,
} from 'react-native';
import { useAuth } from './AuthContext';
import { useTheme } from '../../theme/ThemeProvider';
import { apiClient } from '../../api/client';
import { ResponsiveContainer } from '../../components/ResponsiveContainer';
import { KeyboardSafeView } from '../../components/KeyboardSafeContainer';
import { showNotification, NoticeType } from '../../utils/notify';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BiometricPromptCard } from '../../components/BiometricPromptCard';
import { VideoSplashIntro } from '../../components/VideoSplashIntro';
import { BrandLogo } from '../../components/BrandLogo';
import {
  checkBiometricSupport,
  getBiometricSession,
  clearBiometricSession,
  BiometricSupportStatus,
  BiometricSessionData,
} from '../../utils/biometrics';

interface LoginScreenProps {
  navigation: any;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({ navigation }) => {
  const { colors, font } = useTheme();
  const { login, requestOtp, loginWithBiometrics } = useAuth();

  // Biometric states
  const [biometricSupport, setBiometricSupport] = useState<BiometricSupportStatus>({
    hasHardware: false,
    isEnrolled: false,
    biometricType: 'none',
    biometricLabel: 'Biometrics',
    iconName: 'finger-print-outline',
  });
  const [biometricSession, setBiometricSession] = useState<BiometricSessionData | null>(null);
  const [biometricValid, setBiometricValid] = useState(false);
  const [biometricExpired, setBiometricExpired] = useState(false);
  const [remainingDays, setRemainingDays] = useState(0);
  const [remainingHours, setRemainingHours] = useState(0);
  const [isBiometricLoading, setIsBiometricLoading] = useState(false);

  useEffect(() => {
    loadBiometricState();
    apiClient
      .get('/auth/otp/config')
      .then((res) => {
        if (res.data?.otp_channel === 'email') setOtpChannel('email');
        else setOtpChannel('whatsapp');
      })
      .catch(() => {});
  }, []);

  const loadBiometricState = async () => {
    try {
      const support = await checkBiometricSupport();
      setBiometricSupport(support);
      if (support.hasHardware && support.isEnrolled) {
        const result = await getBiometricSession();
        setBiometricSession(result.session);
        setBiometricValid(result.isValid);
        setBiometricExpired(result.isExpired);
        setRemainingDays(result.remainingDays);
        setRemainingHours(result.remainingHours);
      } else {
        setBiometricSession(null);
        setBiometricValid(false);
        setBiometricExpired(false);
        setRemainingDays(0);
        setRemainingHours(0);
      }
    } catch (_e) {
      setBiometricSession(null);
      setBiometricValid(false);
      setBiometricExpired(false);
      setRemainingDays(0);
      setRemainingHours(0);
    }
  };

  const handleBiometricAuth = async () => {
    setIsBiometricLoading(true);
    try {
      const result = await loginWithBiometrics();
      if (!result.success && !result.isCanceled) {
        showToast(result.error || 'Biometric authentication failed. Please try again.', 'error', 'Biometric Sign-In');
        if (result.isFallback) {
          handleFallbackToManual();
        }
      }
    } catch (err: any) {
      showToast(err.message || 'Biometric login error. Please try again.', 'error', 'Biometric Sign-In');
    } finally {
      setIsBiometricLoading(false);
    }
  };

  const handleFallbackToManual = () => {
    if (biometricSession?.userIdentifier) {
      if (biometricSession.portalType === 'tenant') {
        setPhone(biometricSession.userIdentifier);
        setLoginMode('tenant');
      } else {
        setEmail(biometricSession.userIdentifier);
        setLoginMode('staff');
      }
    }
  };

  const handleClearBiometricProfile = async () => {
    await clearBiometricSession();
    await loadBiometricState();
    showToast('Biometric profile cleared on this device', 'success');
  };

  // Screen State
  const [showIntro, setShowIntro] = useState(true);
  const [loginMode, setLoginMode] = useState<'tenant' | 'staff'>('tenant');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isPhoneFocused, setIsPhoneFocused] = useState(false);
  const [otpChannel, setOtpChannel] = useState<'whatsapp' | 'email'>('whatsapp');

  // Status
  const [isLoading, setIsLoading] = useState(false);
  const [errors, setErrors] = useState<{ [key: string]: string }>({});

  const getAuthErrorTitle = (err: any) => {
    switch (err?.code) {
      case 'MAINTENANCE':
        return 'App Under Maintenance';
      case 'RATE_LIMITED':
        return 'Wait For Some Time';
      case 'UNAUTHORIZED':
        return 'Wrong Credentials';
      case 'CORS_OR_NETWORK_ERROR':
      case 'NETWORK_ERROR':
      case 'TIMEOUT_ERROR':
        return 'Connection Issue';
      case 'UNDER_CONSTRUCTION':
        return 'Under Construction';
      default:
        return 'Unable to Sign In';
    }
  };

  const showToast = (msg: string, type: NoticeType = 'success', title?: string) => {
    showNotification(msg, type, title);
  };

  const handleTenantRequestOtp = async () => {
    const newErrors: { [key: string]: string } = {};
    const trimmed = phone.trim();
    const isEmailInput = trimmed.includes('@');
    const cleanPhone = trimmed.replace(/\D/g, '');
    if (!trimmed) {
      newErrors.phone = otpChannel === 'email' ? 'Phone number or email box cannot be empty' : 'Phone number box cannot be empty';
    } else if (isEmailInput) {
      if (!/\S+@\S+\.\S+/.test(trimmed)) newErrors.phone = 'Please enter a valid registered email address';
    } else if (cleanPhone.length < 8) {
      newErrors.phone = 'Please enter a valid 10-digit mobile number';
    }

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      showToast(
        newErrors.phone || 'Please fill in your registered mobile number to continue.',
        'warning',
        'Check Required Details'
      );
      return;
    }

    setErrors({});
    setIsLoading(true);
    try {
      const otpRes = await requestOtp(trimmed);
      const sentVia = otpRes.channel === 'email' ? 'Email' : 'WhatsApp';
      showToast(
        otpRes.destinationHint
          ? `Verification code sent via ${sentVia} to ${otpRes.destinationHint}.`
          : `Verification code sent via ${sentVia}! Enter the 6-digit OTP to continue.`,
        'success',
        'OTP Sent'
      );
      navigation.navigate('Otp', {
        phone: trimmed,
        devOtp: otpRes.devOtp,
        channel: otpRes.channel,
        destinationHint: otpRes.destinationHint,
      });
    } catch (err: any) {
      showToast(
        err?.message || 'Unable to send OTP right now. Please try again.',
        'error',
        getAuthErrorTitle(err)
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleStaffSubmit = async () => {
    const newErrors: { [key: string]: string } = {};
    if (!email.trim()) newErrors.email = 'Work email box cannot be empty';
    else if (!/\S+@\S+\.\S+/.test(email.trim())) newErrors.email = 'Please enter a valid email address';
    if (!password) newErrors.password = 'Password box cannot be empty';
    else if (password.length < 8) newErrors.password = 'Password must be at least 8 characters';

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      showToast(
        'Please check and fill all required login boxes properly before continuing.',
        'warning',
        'Check Required Details'
      );
      return;
    }

    setErrors({});
    setIsLoading(true);
    try {
      await login(email.trim(), password);
      showToast('Signed in successfully! Securing your session...', 'success', 'Done Successfully');
    } catch (err: any) {
      showToast(
        err?.message || 'Unable to sign in right now. Please try again.',
        'error',
        getAuthErrorTitle(err)
      );
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <View style={styles.rootContainer}>
      {/* ── Video Splash Intro Overlay ─────────────────────────────────────── */}
      {showIntro && <VideoSplashIntro onComplete={() => setShowIntro(false)} />}

      {/* ── Soft Luxury Ambient Background Lights ─────────────────────────── */}
      <View style={styles.ambientGlowTop} />
      <View style={styles.ambientGlowBottom} />

      <SafeAreaView style={styles.safeArea}>
        <ResponsiveContainer maxWidth={440}>
          <KeyboardSafeView>
            <ScrollView
              contentContainerStyle={styles.scrollContent}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              {/* ── Brand Header with Animated Window Glowing Logo ──────────── */}
              <View style={styles.header}>
                <BrandLogo
                  variant="badge"
                  size={84}
                  badgeShape="squircle"
                  animateWindow={true}
                  showTagline={false}
                  style={{ marginBottom: 14 }}
                />

                <Text style={styles.brandTitle}>
                  Karam<Text style={styles.brandTitleStay}>Stay</Text>
                </Text>

                <Text style={styles.brandTagline}>WHERE EVERY BED HAS A STORY</Text>

                <Text style={styles.brandSubtitle}>
                  Enterprise rental management platform
                </Text>
              </View>

              {/* ── Biometric Card (if available & enrolled) ──────────────────── */}
              {(biometricValid || biometricExpired) && biometricSession ? (
                <View style={{ marginBottom: 18 }}>
                  <BiometricPromptCard
                    supportStatus={biometricSupport}
                    sessionData={biometricSession}
                    remainingDays={remainingDays}
                    remainingHours={remainingHours}
                    isExpired={biometricExpired}
                    isLoading={isBiometricLoading}
                    onAuthenticate={handleBiometricAuth}
                    onFallbackToManual={handleFallbackToManual}
                    onClearAccount={handleClearBiometricProfile}
                  />
                </View>
              ) : null}

              {/* ── Floating Luxury Card ──────────────────────────────────────── */}
              <View style={styles.mainCard}>
                {loginMode === 'tenant' ? (
                  /* ─── Tenant Login View (Exact reference style) ─── */
                  <>
                    <View style={styles.cardHeaderRow}>
                      <Text style={styles.cardTitle}>Tenant Login</Text>
                      <View style={styles.fastOtpBadge}>
                        <View style={styles.greenPulseDot} />
                        <Text style={styles.fastOtpText}>
                          {otpChannel === 'email' ? 'Email OTP' : 'WhatsApp OTP'}
                        </Text>
                      </View>
                    </View>

                    <Text style={styles.cardDesc}>
                      {otpChannel === 'email'
                        ? 'Enter your registered phone number or email to receive a secure OTP on your registered email.'
                        : 'Enter your registered phone number to receive a secure OTP on WhatsApp.'}
                    </Text>

                    {/* Phone Number / Email Field */}
                    <Text style={styles.fieldLabel}>
                      {otpChannel === 'email' ? 'PHONE NUMBER OR EMAIL' : 'PHONE NUMBER'}
                    </Text>
                    <View
                      style={[
                        styles.phoneInputContainer,
                        isPhoneFocused && styles.phoneInputFocused,
                        errors.phone && styles.phoneInputError,
                      ]}
                    >
                      {otpChannel === 'email' && phone.includes('@') ? (
                        <View style={styles.countryCodePill}>
                          <Ionicons name="mail-outline" size={16} color="#FF385C" />
                        </View>
                      ) : (
                        <View style={styles.countryCodePill}>
                          <Text style={styles.countryFlag}>🇮🇳</Text>
                          <Text style={styles.countryCodeText}>+91</Text>
                          <Ionicons name="chevron-down" size={13} color="#64748B" style={{ marginLeft: 3 }} />
                        </View>
                      )}

                      <TextInput
                        style={styles.phoneTextInput}
                        placeholder={otpChannel === 'email' ? '+91 XXXXX XXXXX or email' : '+91 XXXXX XXXXX'}
                        placeholderTextColor="#94A3B8"
                        keyboardType={otpChannel === 'email' ? 'email-address' : 'phone-pad'}
                        autoCapitalize="none"
                        value={phone}
                        onChangeText={(val) => {
                          setPhone(val);
                          if (errors.phone) setErrors({});
                        }}
                        onFocus={() => setIsPhoneFocused(true)}
                        onBlur={() => setIsPhoneFocused(false)}
                      />

                      <Ionicons
                        name="shield-checkmark"
                        size={18}
                        color={phone.length >= 10 ? '#10B981' : '#CBD5E1'}
                        style={{ marginRight: 14 }}
                      />
                    </View>
                    {errors.phone ? <Text style={styles.errorText}>{errors.phone}</Text> : null}

                    {/* CTA Button */}
                    <TouchableOpacity
                      style={styles.ctaButton}
                      onPress={handleTenantRequestOtp}
                      disabled={isLoading}
                      activeOpacity={0.88}
                    >
                      {isLoading ? (
                        <ActivityIndicator color="#FFFFFF" size="small" />
                      ) : (
                        <View style={styles.ctaContentRow}>
                          <Text style={styles.ctaText}>Request OTP</Text>
                          <Ionicons name="arrow-forward" size={17} color="#FFFFFF" style={{ marginLeft: 6 }} />
                        </View>
                      )}
                    </TouchableOpacity>

                    {/* Security Microcopy */}
                    <View style={styles.securityBox}>
                      <View style={styles.securityTitleRow}>
                        <Ionicons name="checkmark-circle" size={15} color="#059669" />
                        <Text style={styles.securityTitleText}>
                          End-to-End Encrypted • SIM-Bound OTP
                        </Text>
                      </View>
                      <Text style={styles.securitySubtext}>
                        Protected by 256-bit bank-grade encryption & automated fraud detection. No spam guarantee.
                      </Text>
                    </View>
                  </>
                ) : (
                  /* ─── Staff Portal Mode ─── */
                  <>
                    <View style={styles.cardHeaderRow}>
                      <Text style={styles.cardTitle}>Staff Login</Text>
                      <View style={[styles.fastOtpBadge, { backgroundColor: '#EEF2FF', borderColor: '#C7D2FE' }]}>
                        <View style={[styles.greenPulseDot, { backgroundColor: '#4F46E5' }]} />
                        <Text style={[styles.fastOtpText, { color: '#4F46E5' }]}>Staff Access</Text>
                      </View>
                    </View>

                    <Text style={styles.cardDesc}>
                      Enter your corporate credentials to access properties and operations.
                    </Text>

                    {/* Work Email */}
                    <Text style={styles.fieldLabel}>WORK EMAIL</Text>
                    <View style={[styles.standardInputPill, errors.email && styles.phoneInputError]}>
                      <Ionicons name="mail-outline" size={18} color="#64748B" style={{ marginLeft: 14 }} />
                      <TextInput
                        style={styles.standardTextInput}
                        placeholder="jasmeetsaini32@gmail.com"
                        placeholderTextColor="#94A3B8"
                        keyboardType="email-address"
                        autoCapitalize="none"
                        value={email}
                        onChangeText={(val) => {
                          setEmail(val);
                          if (errors.email) setErrors({});
                        }}
                      />
                    </View>
                    {errors.email ? <Text style={styles.errorText}>{errors.email}</Text> : null}

                    {/* Password */}
                    <Text style={[styles.fieldLabel, { marginTop: 14 }]}>PASSWORD</Text>
                    <View style={[styles.standardInputPill, errors.password && styles.phoneInputError]}>
                      <Ionicons name="lock-closed-outline" size={18} color="#64748B" style={{ marginLeft: 14 }} />
                      <TextInput
                        style={styles.standardTextInput}
                        placeholder="••••••••••••"
                        placeholderTextColor="#94A3B8"
                        secureTextEntry={!showPassword}
                        value={password}
                        onChangeText={(val) => {
                          setPassword(val);
                          if (errors.password) setErrors({});
                        }}
                      />
                      <TouchableOpacity
                        onPress={() => setShowPassword(!showPassword)}
                        style={{ padding: 12 }}
                      >
                        <Ionicons
                          name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                          size={18}
                          color="#64748B"
                        />
                      </TouchableOpacity>
                    </View>
                    {errors.password ? <Text style={styles.errorText}>{errors.password}</Text> : null}

                    {/* CTA Button */}
                    <TouchableOpacity
                      style={styles.ctaButton}
                      onPress={handleStaffSubmit}
                      disabled={isLoading}
                      activeOpacity={0.88}
                    >
                      {isLoading ? (
                        <ActivityIndicator color="#FFFFFF" size="small" />
                      ) : (
                        <View style={styles.ctaContentRow}>
                          <Text style={styles.ctaText}>Sign In to Portal</Text>
                          <Ionicons name="arrow-forward" size={17} color="#FFFFFF" style={{ marginLeft: 6 }} />
                        </View>
                      )}
                    </TouchableOpacity>

                    {/* Switch back to tenant */}
                    <TouchableOpacity
                      style={styles.switchModeButton}
                      onPress={() => setLoginMode('tenant')}
                    >
                      <Ionicons name="arrow-back" size={14} color="#FF385C" />
                      <Text style={styles.switchModeText}>Back to Tenant OTP Login</Text>
                    </TouchableOpacity>
                  </>
                )}
              </View>

              {/* ── Feature Bullets ───────────────────────────────────────────── */}
              <View style={styles.featureRow}>
                <View style={styles.featureItem}>
                  <Text style={styles.featureDot}>●</Text>
                  <Text style={styles.featureText}>Digital Keys</Text>
                </View>
                <Text style={styles.featureDivider}>•</Text>
                <View style={styles.featureItem}>
                  <Text style={styles.featureDot}>●</Text>
                  <Text style={styles.featureText}>Zero-Fee Rent</Text>
                </View>
                <Text style={styles.featureDivider}>•</Text>
                <View style={styles.featureItem}>
                  <Text style={styles.featureDot}>●</Text>
                  <Text style={styles.featureText}>24/7 Concierge</Text>
                </View>
              </View>

              {/* ── Security Seal ─────────────────────────────────────────────── */}
              <View style={styles.securitySealRow}>
                <Ionicons name="lock-closed" size={12} color="#64748B" />
                <Text style={styles.securitySealText}>
                  256-Bit Bank-Grade TLS Encryption • ISO 27001
                </Text>
              </View>

              {/* ── Footer Navigation Links ────────────────────────────────────── */}
              <View style={styles.footerLinksRow}>
                <TouchableOpacity onPress={() => navigation.navigate('TermsOfService')}>
                  <Text style={styles.footerLink}>Terms of Service</Text>
                </TouchableOpacity>
                <Text style={styles.footerDivider}>•</Text>
                <TouchableOpacity onPress={() => navigation.navigate('PrivacyPolicy')}>
                  <Text style={styles.footerLink}>Privacy Policy</Text>
                </TouchableOpacity>
                <Text style={styles.footerDivider}>•</Text>
                <TouchableOpacity
                  onPress={() => setLoginMode(loginMode === 'tenant' ? 'staff' : 'tenant')}
                >
                  <Text style={[styles.footerLink, { color: '#FF385C', fontWeight: '700' }]}>
                    {loginMode === 'tenant' ? 'Property Staff' : 'Tenant Login'}
                  </Text>
                </TouchableOpacity>
              </View>
            </ScrollView>
          </KeyboardSafeView>
        </ResponsiveContainer>
      </SafeAreaView>
    </View>
  );
};

const styles = StyleSheet.create({
  rootContainer: {
    flex: 1,
    backgroundColor: '#FAFAF9',
    position: 'relative',
  },
  ambientGlowTop: {
    position: 'absolute',
    top: -40,
    left: '10%',
    right: '10%',
    height: 280,
    borderRadius: 140,
    backgroundColor: '#FF385C',
    opacity: 0.08,
    ...Platform.select({
      web: {
        filter: 'blur(60px)',
      },
    }),
  },
  ambientGlowBottom: {
    position: 'absolute',
    bottom: -60,
    left: '15%',
    right: '15%',
    height: 240,
    borderRadius: 120,
    backgroundColor: '#FB7185',
    opacity: 0.06,
    ...Platform.select({
      web: {
        filter: 'blur(70px)',
      },
    }),
  },
  safeArea: {
    flex: 1,
    zIndex: 2,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 40,
    alignItems: 'center',
  },
  header: {
    alignItems: 'center',
    marginBottom: 22,
  },
  brandTitle: {
    fontSize: 27,
    fontWeight: '800',
    color: '#0F172A',
    letterSpacing: -0.4,
    marginBottom: 4,
  },
  brandTitleStay: {
    color: '#FF385C',
  },
  brandTagline: {
    fontSize: 9.5,
    fontWeight: '800',
    color: '#FF385C',
    letterSpacing: 2.2,
    marginBottom: 5,
    textAlign: 'center',
  },
  brandSubtitle: {
    fontSize: 12.5,
    color: '#64748B',
    textAlign: 'center',
  },
  mainCard: {
    width: '100%',
    backgroundColor: '#FFFFFF',
    borderRadius: 28,
    padding: 24,
    borderWidth: 1,
    borderColor: 'rgba(0, 0, 0, 0.04)',
    marginBottom: 24,
    ...Platform.select({
      ios: {
        shadowColor: '#FF385C',
        shadowOffset: { width: 0, height: 12 },
        shadowOpacity: 0.09,
        shadowRadius: 26,
      },
      android: {
        elevation: 8,
      },
      web: {
        boxShadow: '0 20px 48px -12px rgba(255, 56, 92, 0.12), 0 8px 24px rgba(0, 0, 0, 0.04)',
      },
    }),
  },
  cardHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  cardTitle: {
    fontSize: 22,
    fontWeight: '800',
    color: '#0F172A',
    letterSpacing: -0.3,
  },
  fastOtpBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 4.5,
    borderRadius: 16,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
  },
  greenPulseDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#059669',
    marginRight: 6,
  },
  fastOtpText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#059669',
    letterSpacing: 0.3,
  },
  cardDesc: {
    fontSize: 13,
    lineHeight: 18,
    color: '#64748B',
    marginBottom: 20,
  },
  fieldLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: '#475569',
    letterSpacing: 1.2,
    marginBottom: 8,
  },
  phoneInputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
    borderRadius: 16,
    height: 52,
    marginBottom: 8,
  },
  phoneInputFocused: {
    borderColor: '#FF385C',
    backgroundColor: '#FFFFFF',
  },
  phoneInputError: {
    borderColor: '#EF4444',
  },
  countryCodePill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    height: '100%',
    borderRightWidth: 1,
    borderRightColor: '#E2E8F0',
  },
  countryFlag: {
    fontSize: 15,
    marginRight: 4,
  },
  countryCodeText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0F172A',
  },
  phoneTextInput: {
    flex: 1,
    minWidth: 0,
    height: '100%',
    paddingHorizontal: 14,
    fontSize: 15,
    fontWeight: '600',
    color: '#0F172A',
  },
  standardInputPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
    borderRadius: 16,
    height: 52,
    marginBottom: 8,
  },
  standardTextInput: {
    flex: 1,
    minWidth: 0,
    height: '100%',
    paddingHorizontal: 12,
    fontSize: 14.5,
    fontWeight: '600',
    color: '#0F172A',
  },
  errorText: {
    color: '#EF4444',
    fontSize: 11.5,
    fontWeight: '600',
    marginTop: 2,
    marginBottom: 10,
    marginLeft: 4,
  },
  ctaButton: {
    height: 52,
    borderRadius: 26,
    backgroundColor: '#FF385C',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 14,
    marginBottom: 18,
    ...Platform.select({
      ios: {
        shadowColor: '#FF385C',
        shadowOffset: { width: 0, height: 8 },
        shadowOpacity: 0.38,
        shadowRadius: 16,
      },
      android: {
        elevation: 8,
      },
      web: {
        boxShadow: '0 8px 24px rgba(255, 56, 92, 0.42)',
      },
    }),
  },
  ctaContentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctaText: {
    color: '#FFFFFF',
    fontSize: 15.5,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  securityBox: {
    alignItems: 'center',
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  securityTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  securityTitleText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#059669',
    marginLeft: 5,
    letterSpacing: 0.2,
  },
  securitySubtext: {
    fontSize: 10.5,
    lineHeight: 14.5,
    color: '#94A3B8',
    textAlign: 'center',
    paddingHorizontal: 8,
  },
  switchModeButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
  },
  switchModeText: {
    color: '#FF385C',
    fontSize: 13,
    fontWeight: '700',
    marginLeft: 6,
  },
  featureRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    rowGap: 4,
    marginBottom: 10,
  },
  featureItem: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  featureDot: {
    color: '#FF385C',
    fontSize: 8,
    marginRight: 4,
  },
  featureText: {
    color: '#475569',
    fontSize: 11.5,
    fontWeight: '600',
  },
  featureDivider: {
    color: '#CBD5E1',
    marginHorizontal: 8,
    fontSize: 11,
  },
  securitySealRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  securitySealText: {
    color: '#64748B',
    fontSize: 11,
    fontWeight: '500',
    marginLeft: 5,
  },
  footerLinksRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    rowGap: 6,
  },
  footerLink: {
    color: '#64748B',
    fontSize: 11.5,
    fontWeight: '500',
  },
  footerDivider: {
    color: '#CBD5E1',
    marginHorizontal: 8,
    fontSize: 11,
  },
});
