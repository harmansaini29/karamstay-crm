import React, { useState, useEffect } from 'react';
import { View, Text, ScrollView, StyleSheet, TouchableOpacity, Platform } from 'react-native';
import { KeyboardSafeView } from '../../components/KeyboardSafeContainer';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Location from 'expo-location';
import { apiClient, parseApiError } from '../../api/client';
import { useTheme } from '../../theme/ThemeProvider';
import { Input } from '../../components/Input';
import { Button } from '../../components/Button';
import { showNotification, showApiErrorToast, NoticeType } from '../../utils/notify';
import { MapPinPicker, MapPinResult } from '../../components/MapPinPicker';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ResponsiveContainer } from '../../components/ResponsiveContainer';
import { useResponsiveLayout } from '../../hooks/useResponsiveLayout';

interface PropertyFormProps {
  route: any;
  navigation: any;
}

export const PropertyForm: React.FC<PropertyFormProps> = ({ route, navigation }) => {
  const { id } = route.params || {};
  const isEdit = !!id;

  const { colors, font, space } = useTheme();
  const { contentBottomPadding, horizontalGutter } = useResponsiveLayout();
  const queryClient = useQueryClient();

  // Form states
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [propertyType, setPropertyType] = useState('');
  const [city, setCity] = useState('');
  const [state, setState] = useState('');
  const [pincode, setPincode] = useState('');
  const [paymentUpiId, setPaymentUpiId] = useState('');
  const [bankAccountKey, setBankAccountKey] = useState('hdfc_1');
  const [isActive, setIsActive] = useState('true');
  const [latitude, setLatitude] = useState<number | null>(null);
  const [longitude, setLongitude] = useState<number | null>(null);
  const [isLocating, setIsLocating] = useState(false);
  const [showMapPicker, setShowMapPicker] = useState(false);

  const [errors, setErrors] = useState<{ [key: string]: string }>({});

  const showToast = (msg: string, type: NoticeType = 'success', title?: string) => {
    showNotification(msg, type, title);
  };

  // Fetch active bank accounts for linked settlement selection
  const { data: bankAccountsData } = useQuery({
    queryKey: ['property-bank-accounts'],
    queryFn: async () => {
      try {
        const res = await apiClient.get('/properties/bank-accounts');
        return res.data;
      } catch {
        return null;
      }
    },
  });

  const bankAccountOptions =
    bankAccountsData && Array.isArray(bankAccountsData) && bankAccountsData.length > 0
      ? bankAccountsData.map((b: any) => ({
          label: `${b.name} (${b.van_prefix})`,
          value: b.key,
        }))
      : [
          { label: 'Nest Living - HDFC Payment Gateway (KARMH1)', value: 'hdfc_1' },
          { label: 'Nest CoLiving - HDFC Payment Gateway (KARMH2)', value: 'hdfc_2' },
        ];

  // Fetch properties details if in edit mode
  const { data: property, isLoading: isFetching } = useQuery({
    queryKey: ['property', id],
    queryFn: async () => {
      const res = await apiClient.get(`/properties/${id}`);
      return res.data;
    },
    enabled: isEdit,
  });

  useEffect(() => {
    if (property) {
      setName(property.name);
      setAddress(property.address);
      setPropertyType(property.property_type);
      setCity(property.city || '');
      setState(property.state || '');
      setPincode(property.pincode || '');
      setPaymentUpiId(property.payment_upi_id || '');
      setBankAccountKey(property.bank_account_key || 'hdfc_1');
      setIsActive(String(property.is_active));
      setLatitude(property.latitude || null);
      setLongitude(property.longitude || null);
    }
  }, [property]);

  // GPS quick-fill — gets device location + reverse-geocodes via expo-location
  const handleDropPin = async () => {
    setIsLocating(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        showToast('Location permission denied. Please allow location access to drop pin.', 'error');
        setIsLocating(false);
        return;
      }

      const loc = await Location.getCurrentPositionAsync({});
      const lat = loc.coords.latitude;
      const lon = loc.coords.longitude;
      setLatitude(lat);
      setLongitude(lon);

      // Perform reverse geocoding
      try {
        const addressResponse = await Location.reverseGeocodeAsync({
          latitude: lat,
          longitude: lon,
        });

        if (addressResponse && addressResponse.length > 0) {
          const addr = addressResponse[0];
          const formattedAddress = [
            addr.streetNumber,
            addr.street,
            addr.district,
            addr.subregion,
          ].filter(Boolean).join(', ');

          setAddress(formattedAddress || `Dropped Pin: Lat ${lat.toFixed(4)}, Lon ${lon.toFixed(4)}`);
          if (addr.city) setCity(addr.city);
          if (addr.region) setState(addr.region);
          if (addr.postalCode) setPincode(addr.postalCode);
          showToast('Location mapped successfully!', 'success');
        } else {
          setAddress(`Dropped Pin (Lat: ${lat.toFixed(4)}, Lon: ${lon.toFixed(4)})`);
          showToast('GPS coordinates captured! Fill city/address if needed.', 'success');
        }
      } catch (geocodeErr) {
        setAddress(`Dropped Pin (Lat: ${lat.toFixed(4)}, Lon: ${lon.toFixed(4)})`);
        showToast('GPS coordinates captured!', 'success');
      }
    } catch (err: any) {
      showToast('Error getting current location: ' + err.message, 'error');
    } finally {
      setIsLocating(false);
    }
  };

  // Map picker confirm handler — receives fully resolved result from Nominatim
  const handleMapPickerConfirm = (result: MapPinResult) => {
    setLatitude(result.latitude);
    setLongitude(result.longitude);
    if (result.address) setAddress(result.address);
    if (result.city) setCity(result.city);
    if (result.state) setState(result.state);
    if (result.pincode) setPincode(result.pincode);
    setShowMapPicker(false);
    showToast('Location picked from map!', 'success');
  };

  const submitMutation = useMutation({
    mutationFn: async (payload: any) => {
      if (isEdit) {
        return (await apiClient.patch(`/properties/${id}`, payload)).data;
      } else {
        return (await apiClient.post('/properties', payload)).data;
      }
    },
    onSuccess: async () => {
      // On Android (Hermes) invalidateQueries is fire-and-forget and the list
      // can re-mount before the refetch resolves. Awaiting refetchQueries ensures
      // the cache is fresh before navigating back, on both iOS and Android.
      await queryClient.refetchQueries({ queryKey: ['properties'] });
      if (isEdit) {
        await queryClient.refetchQueries({ queryKey: ['property', id] });
      }
      showToast(isEdit ? 'Property updated successfully.' : 'Property created successfully.', 'success', 'Done Successfully');
      setTimeout(() => {
        navigation.goBack();
      }, Platform.OS === 'android' ? 600 : 1000);
    },
    onError: (err: any) => {
      showApiErrorToast(parseApiError(err), 'Could Not Save Property');
    },
  });

  const handleSubmit = () => {
    // Client-side validations matching API constraints
    const newErrors: { [key: string]: string } = {};
    const trimmedName = name.trim();
    const trimmedAddress = address.trim();
    const trimmedType = propertyType.trim();
    const trimmedPincode = pincode.trim();

    if (!trimmedName || trimmedName.length < 2 || trimmedName.length > 120) {
      newErrors.name = 'Name must be between 2 and 120 characters';
    }
    if (!trimmedAddress || trimmedAddress.length < 5) {
      newErrors.address = 'Address must be at least 5 characters';
    }
    if (!trimmedType || trimmedType.length < 2 || trimmedType.length > 40) {
      newErrors.propertyType = 'Property type must be between 2 and 40 characters';
    }
    if (trimmedPincode.length > 16) {
      newErrors.pincode = 'Pincode must be 16 characters or fewer';
    }

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      showToast(Object.values(newErrors)[0] || 'Please fill all required property boxes.', 'warning', 'Unfilled / Invalid Details');
      return;
    }

    setErrors({});
    const payload: any = {
      name: trimmedName,
      address: trimmedAddress,
      property_type: trimmedType,
      city: city.trim() || null,
      state: state.trim() || null,
      pincode: trimmedPincode || null,
      bank_account_key: bankAccountKey,
      // Explicitly coerce to number or null — Android Hermes can pass state
      // variables as string "null" if they were initialised from route.params
      latitude: typeof latitude === 'number' ? latitude : null,
      longitude: typeof longitude === 'number' ? longitude : null,
    };

    if (paymentUpiId.trim()) {
      payload.payment_upi_id = paymentUpiId.trim();
    } else {
      payload.payment_upi_id = null;
    }

    if (isEdit) {
      payload.is_active = isActive === 'true';
    }

    submitMutation.mutate(payload);
  };

  const propertyTypeOptions = [
    { label: 'Apartment', value: 'apartment' },
    { label: 'Hostel', value: 'hostel' },
    { label: 'Co-Living', value: 'co-living' },
    { label: 'Villa', value: 'villa' },
    { label: 'Commercial', value: 'commercial' },
  ];

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={[styles.container, { backgroundColor: colors.bg }]}>
      <KeyboardSafeView>
        <ResponsiveContainer>
        {/* Full-screen interactive map picker modal */}
        <MapPinPicker
          visible={showMapPicker}
          initialLatitude={latitude ?? undefined}
          initialLongitude={longitude ?? undefined}
          onConfirm={handleMapPickerConfirm}
          onCancel={() => setShowMapPicker(false)}
        />

        <View style={styles.header}>
          <TouchableOpacity style={{ flexDirection: 'row', alignItems: 'center' }} onPress={() => navigation.goBack()}>
            <Ionicons name="arrow-back" size={20} color={colors.primary} />
            <Text style={{ color: colors.primary, marginLeft: space.xs, fontSize: font.body.fontSize, fontFamily: font.body.fontFamily }}>Cancel</Text>
          </TouchableOpacity>
          <Text style={[styles.headerTitle, { color: colors.text, fontSize: font.h3.fontSize, fontFamily: font.h3.fontFamily }]}>
            {isEdit ? 'Edit Property' : 'Add Property'}
          </Text>
          <View style={{ width: 40 }} />
        </View>

        <ScrollView contentContainerStyle={{ paddingHorizontal: horizontalGutter, paddingBottom: contentBottomPadding + 40 }} keyboardShouldPersistTaps="handled">
          <Input
            label="Property Name"
            value={name}
            onChangeText={setName}
            placeholder="e.g. Karam Residency"
            error={errors.name}
          />

          <Input
            label="Address"
            value={address}
            onChangeText={setAddress}
            placeholder="Street name, landmark"
            error={errors.address}
          />

          {/* GPS quick-fill — gets device location instantly */}
          <TouchableOpacity
            onPress={handleDropPin}
            disabled={isLocating}
            style={[
              styles.locationBtn,
              {
                borderColor: colors.primary,
                backgroundColor: isLocating ? colors.border : 'transparent',
                marginBottom: space.xs,
              },
            ]}
          >
            <Ionicons
              name={isLocating ? 'refresh-outline' : 'pin-outline'}
              size={18}
              color={colors.primary}
              style={{ marginRight: 6 }}
            />
            <Text style={{ color: colors.primary, fontWeight: 'bold', fontSize: font.caption.fontSize, fontFamily: font.caption.fontFamily }}>
              {isLocating ? 'Acquiring GPS Pin...' : 'Drop Pin (GPS Auto-fill)'}
            </Text>
          </TouchableOpacity>

          {/* Interactive map picker — drag to precise location */}
          <TouchableOpacity
            onPress={() => setShowMapPicker(true)}
            style={[
              styles.locationBtn,
              {
                borderColor: colors.primary,
                backgroundColor: 'transparent',
                marginBottom: space.md,
              },
            ]}
          >
            <Ionicons name="map-outline" size={18} color={colors.primary} style={{ marginRight: 6 }} />
            <Text style={{ color: colors.primary, fontWeight: 'bold', fontSize: font.caption.fontSize, fontFamily: font.caption.fontFamily }}>
              Pick on Map
            </Text>
          </TouchableOpacity>

          {latitude && longitude ? (
            <Text style={{ color: colors.textMuted, fontSize: 11, marginTop: -space.xs, marginBottom: space.md }}>
              Coordinates: {latitude.toFixed(6)}, {longitude.toFixed(6)}
            </Text>
          ) : null}

          <Input
            label="Property Type"
            value={propertyType}
            onChangeText={setPropertyType}
            type="select"
            options={propertyTypeOptions}
            placeholder="Select type"
            error={errors.propertyType}
          />

          <View style={styles.row}>
            <Input
              label="City"
              value={city}
              onChangeText={setCity}
              placeholder="e.g. Mumbai"
              style={{ width: '48%' }}
            />
            <Input
              label="State"
              value={state}
              onChangeText={setState}
              placeholder="e.g. Maharashtra"
              style={{ width: '48%' }}
            />
          </View>

          <Input
            label="Pincode"
            value={pincode}
            onChangeText={setPincode}
            placeholder="e.g. 400072"
            keyboardType="numeric"
          />

          <Input
            label="Linked Bank Account (Rent Settlement)"
            value={bankAccountKey}
            onChangeText={setBankAccountKey}
            type="select"
            options={bankAccountOptions}
            placeholder="Select bank account"
          />
          <Text style={{ color: colors.textMuted, fontSize: 11, marginTop: -space.xs, marginBottom: space.md, lineHeight: 16 }}>
            All virtual accounts and UPI collections for flats in this property will route into this designated bank account.
          </Text>

          <Input
            label="Property Payment GPay / UPI ID"
            value={paymentUpiId}
            onChangeText={setPaymentUpiId}
            placeholder="e.g. karamstay.dlf@okhdfcbank"
            autoCapitalize="none"
          />
          <Text style={{ color: colors.textMuted, fontSize: 11, marginTop: -space.xs, marginBottom: space.md, lineHeight: 16 }}>
            Direct UPI ID for tenant rent payments for this property. If left blank, defaults to standard system UPI ID.
          </Text>

          {isEdit ? (
            <Input
              label="Status"
              value={isActive}
              onChangeText={setIsActive}
              type="select"
              options={[
                { label: 'Active', value: 'true' },
                { label: 'Inactive', value: 'false' },
              ]}
            />
          ) : null}

          <Button
            label={isEdit ? 'Save Changes' : 'Create Property'}
            onPress={handleSubmit}
            loading={submitMutation.isPending || isFetching}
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
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  locationBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderStyle: 'dashed',
  },
});
