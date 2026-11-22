import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Animated,
  Dimensions,
  StatusBar,
} from 'react-native';
import { useAuth } from './AuthContext';
import { useTheme } from '../../theme/ThemeProvider';
import { Card } from '../../components/Card';
import { Input } from '../../components/Input';
import { Button } from '../../components/Button';
import { Toast } from '../../components/States';
import { ResponsiveContainer } from '../../components/ResponsiveContainer';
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

const { height: SCREEN_HEIGHT } = Dimensions.get('window');

// ─── Login Screen ─────────────────────────────────────────────────────────────

interface LoginScreenProps {
  navigation: any;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({ navigation }) => {
  const { colors, font, space, radius, shadows, isDark } = useTheme();
  const { login, requestOtp, loginWithBiometrics } = useAuth();

  // Biometric 7-day session states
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
      const res = await loginWithBiometrics();
      if (res.success) {
        showToast(`Signed in with ${biometricSupport.biometricLabel}`, 'success');
      } else if (res.isFallback) {
        // Native biometric dialog fallback button tapped ("Use Password or OTP")
        handleFallbackToManual();
      } else if (res.error && !res.isCanceled) {
        showToast(res.error, 'error');
        await loadBiometricState();
      }
    } catch (err: any) {
      showToast(err?.message || 'Biometric authentication failed', 'error');
    } finally {
      setIsBiometricLoading(false);
    }
  };

  const handleFallbackToManual = () => {
    if (biometricSession?.portalType === 'tenant') {
      if (biometricSession.userIdentifier) {
        setPhone(biometricSession.userIdentifier);
      }
      setLoginMode('tenant');
    } else {
      if (biometricSession?.userIdentifier) {
        setEmail(biometricSession.userIdentifier);
      }
      setLoginMode('staff');
    }
  };

  const handleClearBiometricProfile = async () => {
    await clearBiometricSession();
    await loadBiometricState();
    showToast('Biometric profile cleared on this device', 'success');
  };

  // Controls whether intro overlay is visible
  const [showIntro, setShowIntro] = useState(true);

  // Mode: chooser, staff, tenant
  const [loginMode, setLoginMode] = useState<'chooser' | 'staff' | 'tenant'>('chooser');

  // Staff fields
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  // Tenant fields
  const [phone, setPhone] = useState('');

  // UI States
  const [isLoading, setIsLoading] = useState(false);
  const [toastMsg, setToastMsg] = useState('');
  const [toastVisible, setToastVisible] = useState(false);
  const [toastType, setToastType] = useState<'success' | 'error'>('success');
  const [errors, setErrors] = useState<{ [key: string]: string }>({});

  const handleIntroComplete = () => {
    setShowIntro(false);
  };

  const showToast = (msg: string, type: 'success' | 'error' = 'success') => {
    setToastMsg(msg);
    setToastType(type);
    setToastVisible(true);
  };

  // ── Original auth handlers — 100% unchanged ────────────────────────────────
  const handleStaffSubmit = async () => {
    const newErrors: { [key: string]: string } = {};
    if (!email) newErrors.email = 'Email is required';
    else if (!/\S+@\S+\.\S+/.test(email)) newErrors.email = 'Invalid email address';
    if (!password) newErrors.password = 'Password is required';
    else if (password.length < 8) newErrors.password = 'Password must be at least 8 characters';

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return;
    }

    setErrors({});
    setIsLoading(true);
    try {
      await login(email.trim(), password);
      showToast('Logged in successfully', 'success');
    } catch (err: any) {
      showToast(err.message || 'Login failed', 'error');
    } finally {
      setIsLoading(false);
    }
  };

  const handleTenantRequestOtp = async () => {
    const newErrors: { [key: string]: string } = {};
    if (!phone) newErrors.phone = 'Phone number is required';
    else if (phone.length < 8) newErrors.phone = 'Phone number is too short';

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return;
    }

    setErrors({});
    setIsLoading(true);
    try {
      const devOtp = await requestOtp(phone.trim());
      navigation.navigate('Otp', { phone: phone.trim(), devOtp });
    } catch (err: any) {
      showToast(err.message || 'Request failed', 'error');
    } finally {
      setIsLoading(false);
    }
  };
  // ── End original auth handlers ─────────────────────────────────────────────

  const elevatedCard: object = {
    padding: 24,
    borderRadius: 20,
    borderWidth: 1,
    // Elevated shadow matching Airbnb design tokens
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: isDark ? 0.25 : 0.08,
    shadowRadius: 16,
    elevation: 6,
  };

  const activePortalShadow = isDark
    ? { ...shadows.sm, shadowColor: '#000000', shadowOpacity: 0.15 }
    : shadows.sm;

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      {/* ── Video Splash Intro Overlay ─────────────────────────────────────── */}
      {showIntro && <VideoSplashIntro onComplete={handleIntroComplete} />}

      {/* ── Login Form (animates in after intro exits) ─────────────────────── */}
      <SafeAreaView style={[styles.container, { backgroundColor: colors.bg }]}>
        <ResponsiveContainer maxWidth={500}>
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            style={{ flex: 1 }}
          >
            <ScrollView
              contentContainerStyle={styles.scrollContent}
              keyboardShouldPersistTaps="handled"
            >
              <Toast
                message={toastMsg}
                visible={toastVisible}
                type={toastType}
                onDismiss={() => setToastVisible(false)}
              />

              <View>
                {/* Logo / Header */}
                <View style={styles.header}>
                  <BrandLogo
                    variant="badge"
                    size={84}
                    badgeShape="squircle"
                    showTagline={false}
                    style={{ marginBottom: 16 }}
                  />
                  <Text style={[styles.title, { color: colors.text, fontSize: font.h1.fontSize }]}>
                    KaramStay
                  </Text>
                  <Text style={[styles.sloganSmall, { color: colors.primary }]}>
                    WHERE EVERY BED HAS A STORY
                  </Text>
                  <Text style={[styles.subtitle, { color: colors.textMuted, fontSize: font.body.fontSize }]}>
                    Enterprise rental management platform
                  </Text>
                </View>

                {/* Chooser Screen */}
                {loginMode === 'chooser' ? (
                  <>
                    {(biometricValid || biometricExpired) && biometricSession ? (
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
                    ) : null}

                    <Card style={[styles.cardContainer, elevatedCard, { borderColor: colors.border }]}>
                      <Text style={[styles.cardTitle, { color: colors.text, fontSize: font.h2.fontSize }]}>
                        Welcome back
                      </Text>
                      <Text style={[styles.cardDesc, { color: colors.textMuted, fontSize: font.caption.fontSize }]}>
                        Choose your login portal to continue
                      </Text>

                      <TouchableOpacity
                        activeOpacity={0.8}
                        style={[
                          styles.portalButton,
                          {
                            backgroundColor: colors.surface,
                            borderColor: colors.border,
                            borderRadius: radius.md,
                            ...activePortalShadow,
                          },
                        ]}
                        onPress={() => setLoginMode('staff')}
                      >
                        <View style={[styles.portalIconWrap, { backgroundColor: colors.primary + '15' }]}>
                          <Ionicons name="people" size={20} color={colors.primary} />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.portalTitle, { color: colors.text, fontSize: font.bodyStrong.fontSize }]}>
                            Staff Portal
                          </Text>
                          <Text style={{ color: colors.textMuted, fontSize: font.caption.fontSize }}>
                            Owner · Manager · Accountant
                          </Text>
                        </View>
                        <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
                      </TouchableOpacity>

                      <TouchableOpacity
                        activeOpacity={0.8}
                        style={[
                          styles.portalButton,
                          {
                            backgroundColor: colors.surface,
                            borderColor: colors.border,
                            borderRadius: radius.md,
                            ...activePortalShadow,
                            marginBottom: 0,
                          },
                        ]}
                        onPress={() => setLoginMode('tenant')}
                      >
                        <View style={[styles.portalIconWrap, { backgroundColor: colors.primary + '15' }]}>
                          <Ionicons name="person" size={20} color={colors.primary} />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.portalTitle, { color: colors.text, fontSize: font.bodyStrong.fontSize }]}>
                            Tenant Portal
                          </Text>
                          <Text style={{ color: colors.textMuted, fontSize: font.caption.fontSize }}>
                            Rent · Invoices · Complaints
                          </Text>
                        </View>
                        <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
                      </TouchableOpacity>
                    </Card>
                  </>
                ) : null}

                {/* Staff Login */}
                {loginMode === 'staff' ? (
                  <Card style={[styles.cardContainer, elevatedCard, { borderColor: colors.border }]}>
                    <TouchableOpacity
                      style={{ flexDirection: 'row', alignItems: 'center', marginBottom: space.md }}
                      onPress={() => setLoginMode('chooser')}
                    >
                      <Ionicons name="arrow-back" size={20} color={colors.primary} />
                      <Text style={{ color: colors.primary, marginLeft: space.xs, fontSize: font.body.fontSize }}>
                        Back
                      </Text>
                    </TouchableOpacity>

                    <Text style={[styles.cardTitle, { color: colors.text, fontSize: font.h2.fontSize }]}>
                      Staff Login
                    </Text>
                    <Text
                      style={[
                        styles.cardDesc,
                        { color: colors.textMuted, fontSize: font.caption.fontSize, marginBottom: space.md },
                      ]}
                    >
                      Enter email & password to access your dashboard
                    </Text>

                    {biometricValid && biometricSession && biometricSession.portalType === 'staff' && (
                      <TouchableOpacity
                        activeOpacity={0.8}
                        onPress={handleBiometricAuth}
                        disabled={isBiometricLoading}
                        style={[
                          styles.portalButton,
                          {
                            backgroundColor: colors.primary + '12',
                            borderColor: colors.primary + '35',
                            borderRadius: radius.md,
                            marginBottom: space.lg,
                          },
                        ]}
                      >
                        <View style={[styles.portalIconWrap, { backgroundColor: colors.primary + '20' }]}>
                          <Ionicons name={biometricSupport.iconName} size={20} color={colors.primary} />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.portalTitle, { color: colors.primary, fontSize: font.bodyStrong.fontSize }]}>
                            Fast Unlock as {biometricSession.userName}
                          </Text>
                          <Text style={{ color: colors.textMuted, fontSize: font.caption.fontSize }}>
                            {biometricSupport.biometricLabel} • {remainingDays}d session active
                          </Text>
                        </View>
                        <Ionicons name="chevron-forward" size={18} color={colors.primary} />
                      </TouchableOpacity>
                    )}

                    <Input
                      label="Email Address"
                      value={email}
                      onChangeText={setEmail}
                      placeholder="email@example.com"
                      keyboardType="email-address"
                      error={errors.email}
                    />

                    <Input
                      label="Password"
                      value={password}
                      onChangeText={setPassword}
                      placeholder="••••••••"
                      secureTextEntry
                      error={errors.password}
                    />

                    <Button
                      label="Login"
                      onPress={handleStaffSubmit}
                      loading={isLoading}
                      style={{ marginTop: space.sm }}
                    />
                  </Card>
                ) : null}

                {/* Tenant OTP Login */}
                {loginMode === 'tenant' ? (
                  <Card style={[styles.cardContainer, elevatedCard, { borderColor: colors.border }]}>
                    <TouchableOpacity
                      style={{ flexDirection: 'row', alignItems: 'center', marginBottom: space.md }}
                      onPress={() => setLoginMode('chooser')}
                    >
                      <Ionicons name="arrow-back" size={20} color={colors.primary} />
                      <Text style={{ color: colors.primary, marginLeft: space.xs, fontSize: font.body.fontSize }}>
                        Back
                      </Text>
                    </TouchableOpacity>

                    <Text style={[styles.cardTitle, { color: colors.text, fontSize: font.h2.fontSize }]}>
                      Tenant Login
                    </Text>
                    <Text
                      style={[
                        styles.cardDesc,
                        { color: colors.textMuted, fontSize: font.caption.fontSize, marginBottom: space.md },
                      ]}
                    >
                      Enter your registered phone number to receive a secure OTP
                    </Text>

                    {biometricValid && biometricSession && biometricSession.portalType === 'tenant' && (
                      <TouchableOpacity
                        activeOpacity={0.8}
                        onPress={handleBiometricAuth}
                        disabled={isBiometricLoading}
                        style={[
                          styles.portalButton,
                          {
                            backgroundColor: colors.primary + '12',
                            borderColor: colors.primary + '35',
                            borderRadius: radius.md,
                            marginBottom: space.lg,
                          },
                        ]}
                      >
                        <View style={[styles.portalIconWrap, { backgroundColor: colors.primary + '20' }]}>
                          <Ionicons name={biometricSupport.iconName} size={20} color={colors.primary} />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.portalTitle, { color: colors.primary, fontSize: font.bodyStrong.fontSize }]}>
                            Fast Unlock as {biometricSession.userName}
                          </Text>
                          <Text style={{ color: colors.textMuted, fontSize: font.caption.fontSize }}>
                            {biometricSupport.biometricLabel} • {remainingDays}d session active
                          </Text>
                        </View>
                        <Ionicons name="chevron-forward" size={18} color={colors.primary} />
                      </TouchableOpacity>
                    )}

                    <Input
                      label="Phone Number"
                      value={phone}
                      onChangeText={setPhone}
                      placeholder="+91 XXXXX XXXXX"
                      keyboardType="phone-pad"
                      error={errors.phone}
                    />

                    <Button
                      label="Request OTP"
                      onPress={handleTenantRequestOtp}
                      loading={isLoading}
                      style={{ marginTop: space.sm }}
                    />
                  </Card>
                ) : null}
              </View>
            </ScrollView>
          </KeyboardAvoidingView>
        </ResponsiveContainer>
      </SafeAreaView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: 24,
  },
  header: {
    alignItems: 'center',
    marginBottom: 28,
  },
  iconCircle: {
    width: 80,
    height: 80,
    borderRadius: 40,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  title: {
    fontWeight: 'bold',
    marginBottom: 6,
  },
  // Persistent micro-slogan under the wordmark (visible after intro exits)
  sloganSmall: {
    fontSize: 9,
    letterSpacing: 2.5,
    fontWeight: '600',
    textTransform: 'uppercase',
    marginBottom: 6,
    opacity: 0.8,
  },
  subtitle: {
    textAlign: 'center',
    opacity: 0.7,
  },
  cardContainer: {
    // base; elevated card overrides applied inline
  },
  cardTitle: {
    fontWeight: 'bold',
    marginBottom: 4,
  },
  cardDesc: {
    marginBottom: 20,
  },
  portalButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 16,
    borderWidth: 1,
    marginBottom: 14,
  },
  portalIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 14,
  },
  portalTitle: {
    fontWeight: 'bold',
    marginBottom: 2,
  },
});
