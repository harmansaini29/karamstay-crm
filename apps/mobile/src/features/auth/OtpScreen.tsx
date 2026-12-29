import React, { useState, useEffect, useRef } from 'react';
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
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ResponsiveContainer } from '../../components/ResponsiveContainer';
import { KeyboardSafeView } from '../../components/KeyboardSafeContainer';
import { BrandLogo } from '../../components/BrandLogo';
import { showNotification, NoticeType } from '../../utils/notify';

interface OtpScreenProps {
  route: any;
  navigation: any;
}

export const OtpScreen: React.FC<OtpScreenProps> = ({ route, navigation }) => {
  const {
    phone,
    devOtp,
    channel: initialChannel,
    destinationHint: initialHint,
  } = route.params || { phone: '', devOtp: undefined, channel: 'whatsapp', destinationHint: null };
  const { verifyOtp, requestOtp } = useAuth();

  const [otpChannel, setOtpChannel] = useState<'whatsapp' | 'email'>(
    initialChannel === 'email' ? 'email' : 'whatsapp'
  );
  const [destinationHint, setDestinationHint] = useState<string | null>(initialHint || null);
  const [code, setCode] = useState(devOtp || '');
  const [isLoading, setIsLoading] = useState(false);
  const [cooldown, setCooldown] = useState(30);
  const [error, setError] = useState('');
  const [isFocused, setIsFocused] = useState(false);

  const inputRef = useRef<TextInput>(null);

  useEffect(() => {
    if (devOtp) {
      showNotification(`Testing OTP: ${devOtp}`, 'info', 'OTP Ready');
    }
  }, [devOtp]);

  // Handle cooldown countdown
  useEffect(() => {
    let timer: any;
    if (cooldown > 0) {
      timer = setTimeout(() => setCooldown(cooldown - 1), 1000);
    }
    return () => clearTimeout(timer);
  }, [cooldown]);

  const showToast = (msg: string, type: NoticeType = 'success', title?: string) => {
    showNotification(msg, type, title);
  };

  const handleVerify = async () => {
    if (!code) {
      const msg = 'Please enter the 6-digit verification code.';
      setError(msg);
      showToast(msg, 'warning', 'Unfilled OTP Box');
      return;
    }
    if (code.length < 4) {
      const msg = 'Please enter the complete verification code.';
      setError(msg);
      showToast(msg, 'warning', 'Incomplete OTP');
      return;
    }

    setError('');
    setIsLoading(true);
    const submittedCode = code.trim();
    try {
      await verifyOtp(phone, submittedCode);
      showToast('Verified! Securing your 30-day session...', 'success', 'Done Successfully');
    } catch (err: any) {
      const errMsg = err?.message || 'Verification failed. Please check the code and try again.';
      const title =
        err?.code === 'MAINTENANCE'
          ? 'App Under Maintenance'
          : err?.code === 'RATE_LIMITED'
          ? 'Wait For Some Time'
          : err?.code === 'UNAUTHORIZED'
          ? 'Wrong OTP Code'
          : 'Verification Failed';
      showToast(errMsg, 'error', title);
    } finally {
      setIsLoading(false);
    }
  };

  const handleResend = async () => {
    if (cooldown > 0) return;
    setIsLoading(true);
    try {
      const otpRes = await requestOtp(phone);
      setOtpChannel(otpRes.channel);
      setDestinationHint(otpRes.destinationHint || null);
      if (otpRes.devOtp) {
        setCode(otpRes.devOtp);
        showToast(`Testing OTP: ${otpRes.devOtp}`, 'success', 'New OTP Ready');
      } else if (otpRes.channel === 'email') {
        showToast(
          otpRes.destinationHint
            ? `New verification code sent to ${otpRes.destinationHint}.`
            : 'New verification code sent to your registered email.',
          'success',
          'Email OTP Sent'
        );
      } else {
        showToast('New verification code sent to your WhatsApp.', 'success', 'WhatsApp OTP Sent');
      }
      setCooldown(30);
    } catch (err: any) {
      const title = err?.code === 'RATE_LIMITED' ? 'Wait For Some Time' : 'Unable to Resend OTP';
      showToast(err?.message || 'Failed to resend OTP. Please try again later.', 'error', title);
    } finally {
      setIsLoading(false);
    }
  };

  // Render individual PIN boxes
  const renderPinBoxes = () => {
    const pinLength = 6;
    const boxes = [];
    for (let i = 0; i < pinLength; i++) {
      const digit = code[i] || '';
      const isCurrent = i === code.length && isFocused;
      boxes.push(
        <View
          key={i}
          style={[
            styles.pinBox,
            digit ? styles.pinBoxFilled : null,
            isCurrent ? styles.pinBoxActive : null,
            error ? styles.pinBoxError : null,
          ]}
        >
          <Text style={styles.pinDigit}>{digit}</Text>
        </View>
      );
    }
    return boxes;
  };

  return (
    <View style={styles.rootContainer}>
      {/* Ambient background glows */}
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
              {/* Back to Login Button */}
              <TouchableOpacity
                style={styles.backButton}
                onPress={() => navigation.goBack()}
                activeOpacity={0.7}
              >
                <Ionicons name="arrow-back" size={18} color="#FF385C" />
                <Text style={styles.backButtonText}>Back</Text>
              </TouchableOpacity>

              {/* Brand Header */}
              <View style={styles.header}>
                <BrandLogo
                  variant="badge"
                  size={76}
                  badgeShape="squircle"
                  animateWindow={true}
                  showTagline={false}
                  style={{ marginBottom: 12 }}
                />

                <Text style={styles.brandTitle}>
                  Karam<Text style={{ color: '#FF385C' }}>Stay</Text>
                </Text>

                <Text style={styles.brandTagline}>WHERE EVERY BED HAS A STORY</Text>
              </View>

              {/* Main Card */}
              <View style={styles.mainCard}>
                <View style={styles.cardHeaderRow}>
                  <Text style={styles.cardTitle}>
                    {otpChannel === 'email' ? 'Verify Email OTP' : 'Verify Number'}
                  </Text>
                  <View style={styles.badgePill}>
                    <View style={styles.greenPulseDot} />
                    <Text style={styles.badgeText}>
                      {otpChannel === 'email' ? 'Email OTP' : 'WhatsApp OTP'}
                    </Text>
                  </View>
                </View>

                <Text style={styles.cardDesc}>
                  {otpChannel === 'email' ? (
                    <>
                      Enter the verification code sent to{' '}
                      <Text style={styles.phoneHighlight}>{destinationHint || phone || 'your email'}</Text>
                    </>
                  ) : (
                    <>
                      Enter the verification code sent via WhatsApp to{' '}
                      <Text style={styles.phoneHighlight}>{phone || 'your phone'}</Text>
                    </>
                  )}
                </Text>

                {/* Hidden Text Input with Segmented Visual Boxes */}
                <TouchableOpacity
                  activeOpacity={1}
                  onPress={() => inputRef.current?.focus()}
                  style={styles.pinContainer}
                >
                  <View style={styles.pinBoxesRow}>{renderPinBoxes()}</View>

                  <TextInput
                    ref={inputRef}
                    value={code}
                    onChangeText={(val) => {
                      if (val.length <= 6) setCode(val);
                      if (error) setError('');
                    }}
                    onFocus={() => setIsFocused(true)}
                    onBlur={() => setIsFocused(false)}
                    keyboardType="number-pad"
                    maxLength={6}
                    style={styles.hiddenInput}
                    autoFocus={true}
                  />
                </TouchableOpacity>

                {error ? <Text style={styles.errorText}>{error}</Text> : null}

                {/* Resend Cooldown */}
                <View style={styles.resendRow}>
                  {cooldown > 0 ? (
                    <Text style={styles.resendCooldownText}>
                      Resend code in <Text style={{ fontWeight: '700', color: '#FF385C' }}>{cooldown}s</Text>
                    </Text>
                  ) : (
                    <TouchableOpacity onPress={handleResend} disabled={isLoading}>
                      <Text style={styles.resendActiveText}>
                        {otpChannel === 'email' ? 'Resend Code via Email' : 'Resend Code via WhatsApp'}
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>

                {/* CTA Button */}
                <TouchableOpacity
                  style={styles.ctaButton}
                  onPress={handleVerify}
                  disabled={isLoading}
                  activeOpacity={0.88}
                >
                  {isLoading ? (
                    <ActivityIndicator color="#FFFFFF" size="small" />
                  ) : (
                    <View style={styles.ctaContentRow}>
                      <Text style={styles.ctaText}>Verify & Proceed</Text>
                      <Ionicons name="arrow-forward" size={17} color="#FFFFFF" style={{ marginLeft: 6 }} />
                    </View>
                  )}
                </TouchableOpacity>

                {/* Security Microcopy */}
                <View style={styles.securityBox}>
                  <View style={styles.securityTitleRow}>
                    <Ionicons name="shield-checkmark" size={15} color="#059669" />
                    <Text style={styles.securityTitleText}>
                      256-Bit Bank-Grade TLS Encryption
                    </Text>
                  </View>
                  <Text style={styles.securitySubtext}>
                    Your session is end-to-end encrypted and protected by ISO 27001 standard protocols.
                  </Text>
                </View>
              </View>

              {/* Bottom Feature Badges */}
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
      web: { filter: 'blur(60px)' },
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
      web: { filter: 'blur(70px)' },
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
    paddingTop: 10,
    paddingBottom: 40,
    alignItems: 'center',
  },
  backButton: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 18,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#F1F5F9',
    marginBottom: 10,
    ...Platform.select({
      web: { boxShadow: '0 2px 8px rgba(0,0,0,0.04)' },
    }),
  },
  backButtonText: {
    color: '#FF385C',
    fontWeight: '700',
    fontSize: 13,
    marginLeft: 4,
  },
  header: {
    alignItems: 'center',
    marginBottom: 20,
  },
  brandTitle: {
    fontSize: 25,
    fontWeight: '800',
    color: '#0F172A',
    letterSpacing: -0.4,
    marginBottom: 3,
  },
  brandTagline: {
    fontSize: 9,
    fontWeight: '800',
    color: '#FF385C',
    letterSpacing: 2.2,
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
      android: { elevation: 8 },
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
  badgePill: {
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
  badgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#059669',
    letterSpacing: 0.3,
  },
  cardDesc: {
    fontSize: 13,
    lineHeight: 18,
    color: '#64748B',
    marginBottom: 24,
  },
  phoneHighlight: {
    fontWeight: '700',
    color: '#0F172A',
  },
  pinContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
    position: 'relative',
  },
  pinBoxesRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
    width: '100%',
  },
  pinBox: {
    flex: 1,
    maxWidth: 46,
    height: 52,
    borderRadius: 14,
    backgroundColor: '#F8FAFC',
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pinBoxFilled: {
    backgroundColor: '#FFFFFF',
    borderColor: '#CBD5E1',
  },
  pinBoxActive: {
    borderColor: '#FF385C',
    backgroundColor: '#FFFFFF',
    ...Platform.select({
      web: { boxShadow: '0 0 0 3px rgba(255, 56, 92, 0.12)' },
    }),
  },
  pinBoxError: {
    borderColor: '#EF4444',
  },
  pinDigit: {
    fontSize: 22,
    fontWeight: '800',
    color: '#0F172A',
  },
  hiddenInput: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    opacity: 0.01,
    color: 'transparent',
    fontSize: 16,
  },
  errorText: {
    color: '#EF4444',
    fontSize: 11.5,
    fontWeight: '600',
    textAlign: 'center',
    marginBottom: 10,
  },
  resendRow: {
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 12,
  },
  resendCooldownText: {
    fontSize: 12.5,
    color: '#64748B',
  },
  resendActiveText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#FF385C',
  },
  ctaButton: {
    height: 52,
    borderRadius: 26,
    backgroundColor: '#FF385C',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
    marginBottom: 18,
    ...Platform.select({
      ios: {
        shadowColor: '#FF385C',
        shadowOffset: { width: 0, height: 8 },
        shadowOpacity: 0.38,
        shadowRadius: 16,
      },
      android: { elevation: 8 },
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
  },
  securitySubtext: {
    fontSize: 10.5,
    lineHeight: 14.5,
    color: '#94A3B8',
    textAlign: 'center',
    paddingHorizontal: 8,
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
});
