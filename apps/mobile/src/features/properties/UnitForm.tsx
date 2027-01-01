import React, { useState, useEffect } from 'react';
import { View, Text, ScrollView, StyleSheet, TouchableOpacity } from 'react-native';
import { KeyboardSafeView } from '../../components/KeyboardSafeContainer';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Location from 'expo-location';
import { apiClient, parseApiError } from '../../api/client';
import { useTheme } from '../../theme/ThemeProvider';
import { Input } from '../../components/Input';
import { Button } from '../../components/Button';
import { showNotification, showApiErrorToast, NoticeType } from '../../utils/notify';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ResponsiveContainer } from '../../components/ResponsiveContainer';
import { useResponsiveLayout } from '../../hooks/useResponsiveLayout';

interface UnitFormProps {
  route: any;
  navigation: any;
}

export const UnitForm: React.FC<UnitFormProps> = ({ route, navigation }) => {
  const { propertyId, id } = route.params || {};
  const isEdit = !!id;

  const { colors, font, space } = useTheme();
  const { contentBottomPadding, horizontalGutter } = useResponsiveLayout();
  const queryClient = useQueryClient();

  // Form states
  const [unitNo, setUnitNo] = useState('');
  const [unitType, setUnitType] = useState('');
  const [building, setBuilding] = useState('');
  const [floor, setFloor] = useState('');
  const [rent, setRent] = useState('');
  const [deposit, setDeposit] = useState('');
  const [masterBedCapacity, setMasterBedCapacity] = useState('0');
  const [commonBedCapacity, setCommonBedCapacity] = useState('0');
  const [hallCapacity, setHallCapacity] = useState('0');
  const [notes, setNotes] = useState('');
  const [status, setStatus] = useState('vacant');
  const [latitude, setLatitude] = useState<number | null>(null);
  const [longitude, setLongitude] = useState<number | null>(null);
  const [isLocating, setIsLocating] = useState(false);

  const [errors, setErrors] = useState<{ [key: string]: string }>({});

  const showToast = (msg: string, type: NoticeType = 'success', title?: string) => {
    showNotification(msg, type, title);
  };

  // Fetch unit details if editing
  const { data: unit, isLoading: isFetching } = useQuery({
    queryKey: ['unit', id],
    queryFn: async () => {
      const res = await apiClient.get(`/units/${id}`);
      return res.data;
    },
    enabled: isEdit,
  });

  useEffect(() => {
    if (unit) {
      setUnitNo(unit.unit_no);
      setUnitType(unit.unit_type);
      setBuilding(unit.building || '');
      setFloor(unit.floor !== null && unit.floor !== undefined ? String(unit.floor) : '');
      setRent(String(unit.rent));
      setDeposit(String(unit.deposit));
      // Distribute legacy unit.capacity into masterBedCapacity for display.
      // commonBedCapacity + hallCapacity default 0; owner can redistribute on edit.
      setMasterBedCapacity(String(unit.capacity ?? 0));
      setCommonBedCapacity('0');
      setHallCapacity('0');
      setNotes(unit.notes || '');
      setStatus(unit.status);
      setLatitude(unit.latitude || null);
      setLongitude(unit.longitude || null);
    }
  }, [unit]);

  const handleDropPin = async () => {
    setIsLocating(true);
    try {
      const { status: permStatus } = await Location.requestForegroundPermissionsAsync();
      if (permStatus !== 'granted') {
        showToast('Location permission denied.', 'error');
        setIsLocating(false);
        return;
      }

      const loc = await Location.getCurrentPositionAsync({});
      setLatitude(loc.coords.latitude);
      setLongitude(loc.coords.longitude);
      showToast('Coordinates captured successfully!', 'success');
    } catch (err: any) {
      showToast('Error getting current location: ' + err.message, 'error');
    } finally {
      setIsLocating(false);
    }
  };

  const submitMutation = useMutation({
    mutationFn: async (payload: any) => {
      if (isEdit) {
        return (await apiClient.patch(`/units/${id}`, payload)).data;
      } else {
        return (await apiClient.post(`/properties/${propertyId}/units`, payload)).data;
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['property-units', propertyId] });
      queryClient.invalidateQueries({ queryKey: ['property-units'] }); // broad sweep for all unit list consumers
      if (isEdit) {
        queryClient.invalidateQueries({ queryKey: ['unit', id] });
      }
      // Sync bed-centric analytics and inventory counts across all portals
      queryClient.invalidateQueries({ queryKey: ['analytics'] });
      queryClient.invalidateQueries({ queryKey: ['owner-inventory-units'] });
      queryClient.invalidateQueries({ queryKey: ['owner-inventory-beds'] });
      showToast(isEdit ? 'Unit updated successfully.' : 'Unit created successfully.', 'success', 'Done Successfully');
      setTimeout(() => {
        navigation.goBack();
      }, 1000);
    },
    onError: (err: any) => {
      showApiErrorToast(parseApiError(err), 'Could Not Save Unit');
    },
  });

  const parseFloorInput = (raw: string): { value: number | null; valid: boolean } => {
    const trimmed = String(raw ?? '').trim();
    if (!trimmed) return { value: null, valid: true };
    const lower = trimmed.toLowerCase();
    if (lower === 'g' || lower === 'gf' || lower === 'ground' || lower === 'ground floor') {
      return { value: 0, valid: true };
    }
    if (lower === 'b' || lower === 'basement') {
      return { value: -1, valid: true };
    }
    const match = lower.match(/^(?:(-?\d+)(?:\s*(?:st|nd|rd|th))?(?:\s*floor)?|floor\s*(-?\d+))$/);
    if (!match) return { value: null, valid: false };
    const numStr = match[1] ?? match[2];
    const parsed = parseInt(numStr, 10);
    return Number.isNaN(parsed) ? { value: null, valid: false } : { value: parsed, valid: true };
  };

  const handleSubmit = () => {
    const newErrors: { [key: string]: string } = {};
    const trimmedUnitNo = unitNo.trim();
    const trimmedUnitType = unitType.trim();
    const parsedFloor = parseFloorInput(String(floor ?? ''));

    if (!trimmedUnitNo || trimmedUnitNo.length < 1 || trimmedUnitNo.length > 40) {
      newErrors.unitNo = 'Unit number is required (max 40 chars)';
    }
    if (!trimmedUnitType || trimmedUnitType.length < 2 || trimmedUnitType.length > 20) {
      newErrors.unitType = 'Unit type is required (2-20 chars)';
    }
    if (!parsedFloor.valid) {
      newErrors.floor = "Enter a floor number (e.g. 0, 1, 3 or 'Ground')";
    }

    const rentNum = parseFloat(String(rent).replace(/,/g, '').trim()) || 0;
    const depositNum = parseFloat(String(deposit).replace(/,/g, '').trim()) || 0;
    if (rentNum < 0) newErrors.rent = 'Rent cannot be negative';
    if (depositNum < 0) newErrors.deposit = 'Deposit cannot be negative';

    const mbNum = parseInt(masterBedCapacity, 10);
    const cbNum = parseInt(commonBedCapacity, 10);
    const hNum  = parseInt(hallCapacity, 10);

    if (isNaN(mbNum) || mbNum < 0) newErrors.masterBedCapacity = 'Master Bed must be 0 or more';
    if (isNaN(cbNum) || cbNum < 0) newErrors.commonBedCapacity = 'Common Bed must be 0 or more';
    if (isNaN(hNum)  || hNum  < 0) newErrors.hallCapacity       = 'Hall must be 0 or more';

    const totalCapacity = (isNaN(mbNum) ? 0 : mbNum) + (isNaN(cbNum) ? 0 : cbNum) + (isNaN(hNum) ? 0 : hNum);
    if (totalCapacity <= 0) {
      newErrors.masterBedCapacity = 'Total capacity must be at least 1 bed across all blocks';
    }

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      showToast(Object.values(newErrors)[0] || 'Please fill all required unit details.', 'warning', 'Unfilled / Invalid Details');
      return;
    }

    setErrors({});
    const payload: any = {
      unit_no: trimmedUnitNo,
      unit_type: trimmedUnitType,
      building: building.trim() || null,
      floor: parsedFloor.value,
      rent: rentNum,
      deposit: depositNum,
      master_bed_capacity: mbNum,
      common_bed_capacity: cbNum,
      hall_capacity: hNum,
      capacity: totalCapacity,
      notes: notes.trim() || null,
      latitude,
      longitude,
    };

    if (isEdit) {
      payload.status = status;
    }

    submitMutation.mutate(payload);
  };

  const unitTypeOptions = [
    { label: 'Room', value: 'room' },
    { label: '1BHK', value: '1bhk' },
    { label: '2BHK', value: '2bhk' },
    { label: '3BHK', value: '3bhk' },
    { label: 'Studio', value: 'studio' },
  ];

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={[styles.container, { backgroundColor: colors.bg }]}>
      <KeyboardSafeView>
        <ResponsiveContainer>
      <View style={styles.header}>
        <TouchableOpacity style={{ flexDirection: 'row', alignItems: 'center' }} onPress={() => navigation.goBack()}>
          <Ionicons name="arrow-back" size={20} color={colors.primary} />
          <Text style={{ color: colors.primary, marginLeft: space.xs, fontSize: font.body.fontSize }}>Cancel</Text>
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: colors.text, fontSize: font.h3.fontSize }]}>
          {isEdit ? 'Edit Unit' : 'Add Unit'}
        </Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView contentContainerStyle={{ paddingHorizontal: horizontalGutter, paddingBottom: contentBottomPadding + 40 }} keyboardShouldPersistTaps="handled">
        <View style={styles.row}>
          <Input
            label="Unit Number"
            value={unitNo}
            onChangeText={setUnitNo}
            placeholder="e.g. 302"
            style={{ width: '48%' }}
            error={errors.unitNo}
          />
          <Input
            label="Unit Type"
            value={unitType}
            onChangeText={setUnitType}
            type="select"
            options={unitTypeOptions}
            placeholder="Select type"
            style={{ width: '48%' }}
            error={errors.unitType}
          />
        </View>

        <View style={styles.row}>
          <Input
            label="Building/Block"
            value={building}
            onChangeText={setBuilding}
            placeholder="e.g. Block A"
            style={{ width: '48%' }}
          />
          <Input
            label="Floor"
            value={floor}
            onChangeText={setFloor}
            placeholder="e.g. 0, 1, 3 or Ground"
            style={{ width: '48%' }}
            error={errors.floor}
          />
        </View>


        {/* Bed Block Capacity Row */}
        <Text style={{ color: colors.textMuted, fontSize: font.caption.fontSize, marginBottom: 6, marginTop: 4, fontWeight: '600', letterSpacing: 0.5 }}>
          BED BLOCKS (0 = skip)
        </Text>
        <View style={[styles.row, { gap: 8 }]}>
          <Input
            label="Master Bed (MB)"
            value={masterBedCapacity}
            onChangeText={setMasterBedCapacity}
            placeholder="0"
            keyboardType="numeric"
            style={{ flex: 1 }}
            error={errors.masterBedCapacity}
          />
          <Input
            label="Common Bed (CB)"
            value={commonBedCapacity}
            onChangeText={setCommonBedCapacity}
            placeholder="0"
            keyboardType="numeric"
            style={{ flex: 1 }}
            error={errors.commonBedCapacity}
          />
          <Input
            label="Hall (H)"
            value={hallCapacity}
            onChangeText={setHallCapacity}
            placeholder="0"
            keyboardType="numeric"
            style={{ flex: 1 }}
            error={errors.hallCapacity}
          />
        </View>

        <TouchableOpacity
          onPress={handleDropPin}
          disabled={isLocating}
          style={[
            styles.dropPinBtn,
            {
              borderColor: colors.primary,
              backgroundColor: isLocating ? colors.border : 'transparent',
              marginBottom: space.md,
            },
          ]}
        >
          <Ionicons
            name={isLocating ? 'refresh-outline' : 'pin-outline'}
            size={18}
            color={colors.primary}
            style={{ marginRight: 6 }}
          />
          <Text style={{ color: colors.primary, fontWeight: 'bold', fontSize: font.caption.fontSize }}>
            {isLocating ? 'Acquiring GPS Pin...' : 'Drop Pin (Auto-fill Coordinates)'}
          </Text>
        </TouchableOpacity>

        {latitude && longitude ? (
          <Text style={{ color: colors.textMuted, fontSize: 11, marginTop: -space.xs, marginBottom: space.md }}>
            Coordinates: {latitude.toFixed(6)}, {longitude.toFixed(6)}
          </Text>
        ) : null}

        {isEdit ? (
          <Input
            label="Status"
            value={status}
            onChangeText={setStatus}
            type="select"
            options={[
              { label: 'Vacant', value: 'vacant' },
              { label: 'Occupied', value: 'occupied' },
            ]}
          />
        ) : null}

        <Input
          label="Unit Notes"
          value={notes}
          onChangeText={setNotes}
          placeholder="Optional notes or details"
        />

        <Button
          label={isEdit ? 'Save Changes' : 'Create Unit'}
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
  dropPinBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderStyle: 'dashed',
  },
});
