import React, { useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
} from 'react-native';
import { KeyboardSafeView } from '../../components/KeyboardSafeContainer';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useMutation, useQuery } from '@tanstack/react-query';
import { apiClient, parseApiError } from '../../api/client';
import { useTheme } from '../../theme/ThemeProvider';
import { Input } from '../../components/Input';
import { Button } from '../../components/Button';
import { notifyAlert } from '../../utils/dialogs';
import { showNotification, showApiErrorToast } from '../../utils/notify';
import { Ionicons } from '@expo/vector-icons';
import { ResponsiveContainer } from '../../components/ResponsiveContainer';
import { useResponsiveLayout } from '../../hooks/useResponsiveLayout';

interface Property {
  id: number;
  name: string;
}

export const BroadcastNotice: React.FC<{ navigation: any }> = ({ navigation }) => {
  const { colors, font, space } = useTheme();
  const { contentBottomPadding, horizontalGutter } = useResponsiveLayout();

  // Form fields
  const [selectedPropertyId, setSelectedPropertyId] = useState('');
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');

  // UI States
  const [errors, setErrors] = useState<{ [key: string]: string }>({});

  const showToast = (msg: string, type: 'success' | 'error' = 'success') => {
    showNotification(msg, type, type === 'error' ? 'Broadcast Error' : 'Done Successfully');
  };

  // Query properties
  const { data: properties = [], isLoading: isPropsLoading } = useQuery<Property[]>({
    queryKey: ['properties'],
    queryFn: async () => {
      const res = await apiClient.get('/properties');
      return res.data;
    },
  });

  const broadcastMutation = useMutation({
    mutationFn: async (payload: any) => {
      const res = await apiClient.post('/notices', payload);
      return res.data;
    },
    onSuccess: (data) => {
      notifyAlert(
        'Done Successfully',
        `Notice broadcast sent to ${data.recipients_notified} recipient(s).`,
        {
          type: 'success',
          onOk: () => {
            setTitle('');
            setMessage('');
            setSelectedPropertyId('');
            navigation.goBack();
          },
          delayMs: 1200,
        }
      );
    },
    onError: (err: any) => {
      showApiErrorToast(parseApiError(err), 'Broadcast Failed');
    },
  });

  const handleSubmit = () => {
    const newErrors: { [key: string]: string } = {};
    if (!title || title.length < 2 || title.length > 160) {
      newErrors.title = 'Title must be between 2 and 160 characters';
    }
    if (!message || message.length < 2 || message.length > 1000) {
      newErrors.message = 'Message must be between 2 and 1000 characters';
    }

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      showNotification('Please fill all required notice fields before sending.', 'warning', 'Unfilled Details');
      return;
    }

    setErrors({});
    const payload = {
      title: title.trim(),
      message: message.trim(),
      property_id: selectedPropertyId ? parseInt(selectedPropertyId) : null,
    };

    broadcastMutation.mutate(payload);
  };

  const propertyOptions = [
    { label: 'All Portfolios (Global Notice)', value: '' },
    ...properties.map((p) => ({
      label: p.name,
      value: String(p.id),
    })),
  ];

  const handleBack = () => navigation.goBack();

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={[styles.container, { backgroundColor: colors.bg }]}>
      <KeyboardSafeView>
        <ResponsiveContainer>
        <View style={styles.header}>
          <TouchableOpacity style={{ flexDirection: 'row', alignItems: 'center' }} onPress={handleBack}>
            <Ionicons name="arrow-back" size={20} color={colors.primary} />

            <Text style={{ color: colors.primary, marginLeft: space.xs, fontSize: font.body.fontSize }}>Cancel</Text>
          </TouchableOpacity>
          <Text style={[styles.headerTitle, { color: colors.text, fontSize: font.h3.fontSize }]}>
            Broadcast Notice
          </Text>
          <View style={{ width: 40 }} />
        </View>

        <ScrollView contentContainerStyle={{ paddingHorizontal: horizontalGutter, paddingBottom: contentBottomPadding + 40 }} keyboardShouldPersistTaps="handled">
          <Input
            label="Scope to Property"
            value={selectedPropertyId}
            onChangeText={setSelectedPropertyId}
            type="select"
            options={propertyOptions}
            placeholder={isPropsLoading ? 'Loading properties...' : 'Select property scope...'}
          />

          <Input
            label="Notice Title"
            value={title}
            onChangeText={setTitle}
            placeholder="e.g. Water Line Maintenance Interruption"
            error={errors.title}
          />

          <Input
            label="Detailed Message"
            value={message}
            onChangeText={setMessage}
            placeholder="Write detailed announcements context here..."
            error={errors.message}
            style={{ height: 120 }}
          />

          <Button
            label="Broadcast Now"
            onPress={handleSubmit}
            loading={broadcastMutation.isPending}
            style={{ marginTop: space.md }}
          />
        </ScrollView>
        </ResponsiveContainer>
      </KeyboardSafeView>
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
