import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  Switch,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient, parseApiError } from '../../api/client';
import { useTheme } from '../../theme/ThemeProvider';
import { color as semanticColor } from '../../theme/tokens';
import { Input } from '../../components/Input';
import { Button } from '../../components/Button';
import { Ionicons } from '@expo/vector-icons';
import { ResponsiveContainer } from '../../components/ResponsiveContainer';
import { KeyboardSafeView } from '../../components/KeyboardSafeContainer';
import { useResponsiveLayout } from '../../hooks/useResponsiveLayout';
import { BiometricSettingToggle } from '../../components/BiometricSettingToggle';
import { showNotification, NoticeType } from '../../utils/notify';

interface SettingsData {
  late_fee_grace_days: number;
  late_fee_percent_per_day: number;
  brand_name: string;
  whatsapp_otp_template: string;
  whatsapp_payment_confirmation_template: string;
  whatsapp_generic_notice_template: string;
  otp_channel?: 'whatsapp' | 'email';
  whatsapp_otp_enabled?: boolean;
  email_otp_enabled?: boolean;
}

export const SettingsView: React.FC<{ navigation: any }> = ({ navigation }) => {
  const { colors, font, space } = useTheme();
  const { contentBottomPadding, horizontalGutter } = useResponsiveLayout();
  const queryClient = useQueryClient();

  // Form fields
  const [graceDays, setGraceDays] = useState('0');
  const [feePercent, setFeePercent] = useState('0');
  const [brandName, setBrandName] = useState('');
  const [otpTemplate, setOtpTemplate] = useState('');
  const [payConfTemplate, setPayConfTemplate] = useState('');
  const [noticeTemplate, setNoticeTemplate] = useState('');
  const [otpChannel, setOtpChannel] = useState<'whatsapp' | 'email'>('whatsapp');

  // UI States
  const [errors, setErrors] = useState<{ [key: string]: string }>({});

  const showToast = (msg: string, type: NoticeType = 'success', title?: string) => {
    showNotification(msg, type, title);
  };

  const { data: settings, isLoading } = useQuery<SettingsData>({
    queryKey: ['settings'],
    queryFn: async () => {
      const res = await apiClient.get('/settings');
      return res.data;
    },
    refetchOnMount: 'always',
  });

  useEffect(() => {
    if (settings) {
      setGraceDays(String(settings.late_fee_grace_days));
      setFeePercent(String(settings.late_fee_percent_per_day));
      setBrandName(settings.brand_name || '');
      setOtpTemplate(settings.whatsapp_otp_template || '');
      setPayConfTemplate(settings.whatsapp_payment_confirmation_template || '');
      setNoticeTemplate(settings.whatsapp_generic_notice_template || '');
      setOtpChannel(settings.otp_channel === 'email' ? 'email' : 'whatsapp');
    }
  }, [settings]);

  const otpChannelMutation = useMutation({
    mutationFn: async (nextChannel: 'whatsapp' | 'email') => {
      const res = await apiClient.patch('/settings', { otp_channel: nextChannel });
      return res.data as SettingsData;
    },
    onSuccess: (updated) => {
      const resolved = updated?.otp_channel === 'email' ? 'email' : 'whatsapp';
      setOtpChannel(resolved);
      queryClient.setQueryData(['settings'], updated);
      queryClient.invalidateQueries({ queryKey: ['settings'] });
      queryClient.invalidateQueries({ queryKey: ['otp-config'] });
      showToast(
        resolved === 'email'
          ? 'Email OTP enabled and saved! WhatsApp OTP is now OFF.'
          : 'WhatsApp OTP enabled and saved! Email OTP is now OFF.',
        'success',
        'Done Successfully'
      );
    },
    onError: (err: any) => {
      setOtpChannel(settings?.otp_channel === 'email' ? 'email' : 'whatsapp');
      showToast(parseApiError(err).message || 'Could not update OTP channel.', 'error', 'Update Failed');
    },
  });

  const updateSettingsMutation = useMutation({
    mutationFn: async (payload: any) => {
      const res = await apiClient.patch('/settings', payload);
      return res.data;
    },
    onSuccess: (updated) => {
      queryClient.setQueryData(['settings'], updated);
      queryClient.invalidateQueries({ queryKey: ['settings'] });
      queryClient.invalidateQueries({ queryKey: ['otp-config'] });
      showToast('Settings saved successfully!', 'success', 'Done Successfully');
      setTimeout(() => {
        navigation.goBack();
      }, 1200);
    },
    onError: (err: any) => {
      showToast(parseApiError(err).message || 'Save failed', 'error', 'Save Failed');
    },
  });

  const handleToggleOtpChannel = (channel: 'whatsapp' | 'email', enabled: boolean) => {
    if (otpChannelMutation.isPending) return;
    const nextChannel: 'whatsapp' | 'email' = enabled
      ? channel
      : channel === 'whatsapp'
      ? 'email'
      : 'whatsapp';
    setOtpChannel(nextChannel);
    otpChannelMutation.mutate(nextChannel);
  };

  const handleSubmit = () => {
    const newErrors: { [key: string]: string } = {};
    
    const gd = parseInt(graceDays);
    if (isNaN(gd) || gd < 0 || gd > 30) {
      newErrors.graceDays = 'Grace days must be between 0 and 30';
    }

    const fp = parseFloat(feePercent);
    if (isNaN(fp) || fp < 0 || fp > 10) {
      newErrors.feePercent = 'Late fee percent must be between 0 and 10%';
    }

    if (!brandName || brandName.trim().length === 0) {
      newErrors.brandName = 'Brand name is required';
    }

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      showToast(Object.values(newErrors)[0] || 'Please check highlighted settings fields.', 'warning', 'Unfilled / Invalid Details');
      return;
    }

    setErrors({});
    const payload = {
      late_fee_grace_days: gd,
      late_fee_percent_per_day: fp,
      brand_name: brandName.trim(),
      otp_channel: otpChannel,
      whatsapp_otp_template: otpTemplate.trim() || undefined,
      whatsapp_payment_confirmation_template: payConfTemplate.trim() || undefined,
      whatsapp_generic_notice_template: noticeTemplate.trim() || undefined,
    };

    updateSettingsMutation.mutate(payload);
  };

  const handleBack = () => navigation.goBack();

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={[styles.container, { backgroundColor: colors.bg }]}>
      <ResponsiveContainer>
        <View style={styles.header}>
          <TouchableOpacity style={{ flexDirection: 'row', alignItems: 'center' }} onPress={() => navigation.goBack()}>
            <Ionicons name="arrow-back" size={20} color={colors.primary} />
            <Text style={{ color: colors.primary, marginLeft: space.xs, fontSize: font.body.fontSize }}>Cancel</Text>
          </TouchableOpacity>
          <Text style={[styles.headerTitle, { color: colors.text, fontSize: font.h3.fontSize }]}>
            Operating Settings
          </Text>
          <View style={{ width: 40 }} />
        </View>

        <KeyboardSafeView>
        <ScrollView contentContainerStyle={{ paddingHorizontal: horizontalGutter, paddingBottom: contentBottomPadding + 24 }} keyboardShouldPersistTaps="handled">
          <Input
            label="Late Fee Grace Days"
            value={graceDays}
            onChangeText={setGraceDays}
            placeholder="0"
            keyboardType="numeric"
            error={errors.graceDays}
          />

          <Input
            label="Late Fee Percent Per Day (%)"
            value={feePercent}
            onChangeText={setFeePercent}
            placeholder="0.0"
            keyboardType="decimal-pad"
            error={errors.feePercent}
          />

          <Input
            label="Brand Name"
            value={brandName}
            onChangeText={setBrandName}
            placeholder="e.g. KaramStay Residences"
            error={errors.brandName}
          />

          <Text style={{ color: colors.text, fontWeight: 'bold', fontSize: 14, marginTop: space.md, marginBottom: space.xs }}>
            Tenant Login OTP Channel
          </Text>
          <View
            style={{
              backgroundColor: colors.surface,
              borderColor: colors.border,
              borderWidth: 1,
              borderRadius: 12,
              padding: space.md,
              marginBottom: space.md,
            }}
          >
            <Text style={{ color: colors.textMuted, fontSize: 12, lineHeight: 17, marginBottom: space.sm }}>
              Only one OTP delivery channel can be active at a time. WhatsApp rent alerts &amp; receipts remain permanently ON.
            </Text>

            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 8 }}>
              <View style={{ flex: 1, paddingRight: 12 }}>
                <Text style={{ color: colors.text, fontWeight: '700', fontSize: 14 }}>WhatsApp OTP</Text>
                <Text style={{ color: colors.textMuted, fontSize: 12 }}>Default ON · Sent via Meta WhatsApp</Text>
              </View>
              <Switch
                value={otpChannel === 'whatsapp'}
                disabled={otpChannelMutation.isPending || isLoading}
                onValueChange={(val) => handleToggleOtpChannel('whatsapp', val)}
                trackColor={{ false: colors.border, true: semanticColor.success.solid }}
              />
            </View>

            <View style={{ height: 1, backgroundColor: colors.border, marginVertical: 4 }} />

            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 8 }}>
              <View style={{ flex: 1, paddingRight: 12 }}>
                <Text style={{ color: colors.text, fontWeight: '700', fontSize: 14 }}>Email OTP</Text>
                <Text style={{ color: colors.textMuted, fontSize: 12 }}>Default OFF · Sent to tenant&apos;s registered email</Text>
              </View>
              <Switch
                value={otpChannel === 'email'}
                disabled={otpChannelMutation.isPending || isLoading}
                onValueChange={(val) => handleToggleOtpChannel('email', val)}
                trackColor={{ false: colors.border, true: colors.primary }}
              />
            </View>
          </View>

          <Text style={{ color: colors.text, fontWeight: 'bold', fontSize: 14, marginVertical: space.sm }}>
            WhatsApp Notice Templates
          </Text>

          <Input
            label="WhatsApp OTP Template"
            value={otpTemplate}
            onChangeText={setOtpTemplate}
            placeholder="otp_template_name"
          />

          <Input
            label="WhatsApp Payment Confirmation Template"
            value={payConfTemplate}
            onChangeText={setPayConfTemplate}
            placeholder="pay_confirm_template_name"
          />

          <Input
            label="WhatsApp Broadcast Notice Template"
            value={noticeTemplate}
            onChangeText={setNoticeTemplate}
            placeholder="notice_template_name"
          />

          <Text style={{ color: colors.text, fontWeight: 'bold', fontSize: 14, marginTop: space.lg, marginBottom: space.xs }}>
            Device Security
          </Text>
          <BiometricSettingToggle style={{ marginBottom: space.sm }} />

          <Button
            label="Save Settings"
            onPress={handleSubmit}
            loading={updateSettingsMutation.isPending || isLoading}
            style={{ marginTop: space.md }}
          />
        </ScrollView>
        </KeyboardSafeView>
      </ResponsiveContainer>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 8,
  },
  headerTitle: {
    fontWeight: 'bold',
  },
});
