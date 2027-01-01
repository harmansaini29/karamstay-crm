import React, { useState, useEffect } from 'react';
import { View, Text, ScrollView, StyleSheet, TouchableOpacity, Switch } from 'react-native';
import { KeyboardSafeView } from '../../components/KeyboardSafeContainer';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient, parseApiError } from '../../api/client';
import { useTheme } from '../../theme/ThemeProvider';
import { color as semanticColor } from '../../theme/tokens';
import { Input } from '../../components/Input';
import { Button } from '../../components/Button';
import { showNotification, showApiErrorToast, NoticeType } from '../../utils/notify';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ResponsiveContainer } from '../../components/ResponsiveContainer';
import { useResponsiveLayout } from '../../hooks/useResponsiveLayout';
import { useAuth } from '../auth/AuthContext';

interface Property {
  id: number;
  name: string;
}

interface Unit {
  id: number;
  unit_no: string;
  unit_type: string;
  rent: number;
  deposit: number;
  status: string;
  capacity?: number;
}

export const CheckInForm: React.FC<{ route: any; navigation: any }> = ({ route, navigation }) => {
  const {
    tenantId,
    propertyId: passedPropId,
    unitId: passedUnitId,
    bedIds: passedBedIds,
    rent: passedRent,
    deposit: passedDeposit,
  } = route.params || {};
  const { colors, font, space } = useTheme();
  const { contentBottomPadding, horizontalGutter } = useResponsiveLayout();
  const queryClient = useQueryClient();
  const { role } = useAuth();
  const isStaff = role === 'staff';

  const [selectedTenantId, setSelectedTenantId] = useState(tenantId ? String(tenantId) : '');
  const [selectedPropertyId, setSelectedPropertyId] = useState('');
  const [selectedUnitId, setSelectedUnitId] = useState('');
  const [startDate, setStartDate] = useState(new Date().toISOString().split('T')[0]);
  const [rent, setRent] = useState('');
  const [deposit, setDeposit] = useState('');
  const [paperworkFee, setPaperworkFee] = useState('0');
  const [tokenAmount, setTokenAmount] = useState('0');
  const [prorateFirstMonth, setProrateFirstMonth] = useState(false);
  const [billingDay, setBillingDay] = useState('1');
  const [installmentCount, setInstallmentCount] = useState('1');
  const [bedIds, setBedIds] = useState<number[]>(passedBedIds || []);
  // Agreement template selection: A=Standard, B=Enhanced, C=Short-Stay
  const [agreementTemplateId, setAgreementTemplateId] = useState<'A' | 'B' | 'C'>('A');

  const [errors, setErrors] = useState<{ [key: string]: string }>({});

  const showToast = (msg: string, type: NoticeType = 'success', title?: string) => {
    showNotification(msg, type, title);
  };

  // --- Queries ---

  const { data: tenants = [] } = useQuery<any[]>({
    queryKey: ['tenants'],
    queryFn: async () => {
      const res = await apiClient.get('/tenants');
      return res.data;
    },
    enabled: !tenantId,
  });

  const { data: properties = [] } = useQuery<Property[]>({
    queryKey: ['properties'],
    queryFn: async () => {
      const res = await apiClient.get('/properties');
      return res.data;
    },
  });

  const { data: units = [] } = useQuery<Unit[]>({
    queryKey: ['property-units', selectedPropertyId],
    queryFn: async () => {
      if (!selectedPropertyId) return [];
      const res = await apiClient.get(`/properties/${selectedPropertyId}/units`);
      return res.data;
    },
    enabled: !!selectedPropertyId,
  });

  // Derive selected unit metadata
  const selectedUnitData = units.find((u) => String(u.id) === selectedUnitId);
  const isMultiBedUnit = (selectedUnitData?.capacity ?? 1) > 1;

  // Fetch beds for the chosen unit only when it is multi-bed
  const { data: unitBeds = [] } = useQuery<any[]>({
    queryKey: ['unit-beds-checkin', selectedUnitId],
    queryFn: async () => {
      const res = await apiClient.get(`/units/${selectedUnitId}/beds`);
      return res.data;
    },
    enabled: !!selectedUnitId && isMultiBedUnit,
  });

  const vacantUnitBeds = unitBeds.filter((b) => b.status === 'vacant');
  const allBedsOccupied = isMultiBedUnit && unitBeds.length > 0 && vacantUnitBeds.length === 0;

  // For single-bed units show only vacant ones; for multi-bed, always include
  // (bed-picker will block selection of occupied beds)
  const availableUnits = units.filter(
    (u) =>
      u.status === 'vacant' ||
      (u.capacity != null && u.capacity > 1) ||
      String(u.id) === selectedUnitId
  );

  // --- Sync params on mount ---
  useEffect(() => {
    if (passedPropId) setSelectedPropertyId(String(passedPropId));
    if (passedUnitId) setSelectedUnitId(String(passedUnitId));
    if (passedRent !== undefined) setRent(String(passedRent));
    if (passedDeposit !== undefined) setDeposit(String(passedDeposit));
    if (passedBedIds && passedBedIds.length > 0) setBedIds(passedBedIds);
  }, [passedPropId, passedUnitId, passedRent, passedDeposit, passedBedIds]);

  // Sync pre-supplied params on initial load only
  useEffect(() => {
    if (selectedUnitId && selectedUnitId === String(passedUnitId)) {
      if (passedRent !== undefined) setRent(String(passedRent));
      if (passedDeposit !== undefined) setDeposit(String(passedDeposit));
    }
  }, [selectedUnitId, passedUnitId, passedRent, passedDeposit]);

  // Reset bed selection when the unit picker changes (unless coming from pre-selected params)
  const handleUnitChange = (val: string) => {
    setSelectedUnitId(val);
    if (val !== String(passedUnitId)) {
      setBedIds([]);
      const matched = units.find((u) => String(u.id) === val);
      if (matched) {
        setRent(String(matched.rent ?? 0));
        setDeposit(String(matched.deposit ?? 0));
      }
    }
  };

  // --- Live Calculation (Current Month Proration + Token Deduction + Next Month Rent) ---
  const parsedDateParts = /^\d{4}-\d{2}-\d{2}$/.test(startDate.trim())
    ? startDate.trim().split('-').map((n) => parseInt(n, 10))
    : null;
  const calcYear = parsedDateParts ? parsedDateParts[0] : new Date().getFullYear();
  const calcMonth = parsedDateParts ? parsedDateParts[1] : new Date().getMonth() + 1;
  const calcDay = parsedDateParts ? parsedDateParts[2] : new Date().getDate();
  const daysInMonth = Math.max(28, new Date(calcYear, calcMonth, 0).getDate());

  const parseAmount = (raw: string | number | undefined, fallback = 0): number => {
    if (typeof raw === 'number') {
      return Number.isFinite(raw) ? Math.round(raw * 100) / 100 : fallback;
    }
    const cleaned = String(raw ?? '').replace(/,/g, '').trim();
    if (!cleaned) return fallback;
    const num = parseFloat(cleaned);
    return Number.isFinite(num) ? Math.round(num * 100) / 100 : NaN;
  };

  const effectiveMonthlyRent = isStaff ? parseAmount(selectedUnitData?.rent, 0) : (parseAmount(rent, 0) || 0);
  const effectiveDeposit = isStaff ? parseAmount(selectedUnitData?.deposit, 0) : (parseAmount(deposit, 0) || 0);
  const effectivePaperwork = parseAmount(paperworkFee, 0) || 0;
  const effectiveToken = Math.max(0, parseAmount(tokenAmount, 0) || 0);

  const isProrationApplied = prorateFirstMonth && calcDay > 1;
  const billableDays = isProrationApplied ? Math.max(0, daysInMonth - calcDay) : daysInMonth;
  const currentMonthRent = isProrationApplied
    ? Math.round(((effectiveMonthlyRent * billableDays) / daysInMonth) * 100) / 100
    : effectiveMonthlyRent;
  const grossBookingTotal = currentMonthRent + effectiveDeposit + effectivePaperwork;
  const netBookingDue = Math.max(0, Math.round((grossBookingTotal - effectiveToken) * 100) / 100);

  // --- Mutation ---

  const checkinMutation = useMutation({
    mutationFn: async (payload: any) => {
      const res = await apiClient.post('/tenancies', payload);
      return res.data;
    },
    onSuccess: async (data) => {
      // Broad-invalidate all affected cache keys for zero stale-data
      queryClient.invalidateQueries({ queryKey: ['tenants'] });
      queryClient.invalidateQueries({ queryKey: ['tenancy-by-tenant', parseInt(selectedTenantId)] });
      if (selectedTenantId) {
        queryClient.invalidateQueries({ queryKey: ['tenant', parseInt(selectedTenantId)] });
      }
      queryClient.invalidateQueries({ queryKey: ['property-units'] });
      queryClient.invalidateQueries({ queryKey: ['unit-beds-checkin'] });
      queryClient.invalidateQueries({ queryKey: ['unit-beds', parseInt(selectedUnitId)] });
      queryClient.invalidateQueries({ queryKey: ['unit-tenancies', parseInt(selectedUnitId)] });
      queryClient.invalidateQueries({ queryKey: ['analytics'] });
      queryClient.invalidateQueries({ queryKey: ['owner-inventory-units'] });
      queryClient.invalidateQueries({ queryKey: ['owner-inventory-beds'] });
      queryClient.invalidateQueries({ queryKey: ['manager-units-dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['manager-beds-dashboard'] });

      // Also create the linked agreement record for this tenancy
      try {
        const templateNames: Record<string, string> = {
          A: 'Standard Agreement',
          B: 'Enhanced Agreement',
          C: 'Short-Stay Agreement',
        };
        await apiClient.post('/agreements', {
          tenancy_id: data.id,
          tenant_id: parseInt(selectedTenantId),
          template_id: agreementTemplateId,
          template_name: templateNames[agreementTemplateId],
        });
        queryClient.invalidateQueries({ queryKey: ['agreements', 'tenant', parseInt(selectedTenantId)] });
      } catch (_agErr) {
        // Non-fatal: agreement creation failure does not block check-in
      }

      showToast('Checked in successfully! Tenancy & agreement initialized.', 'success', 'Done Successfully');
      setTimeout(() => {
        navigation.goBack();
      }, 1200);
    },
    onError: (err: any) => {
      showApiErrorToast(parseApiError(err), 'Check-In Failed');
    },
  });

  // --- Validation & Submit ---

  const handleCheckIn = () => {
    const newErrors: { [key: string]: string } = {};
    if (!selectedTenantId) newErrors.tenant = 'Tenant is required';
    if (!selectedPropertyId) newErrors.property = 'Property is required';
    if (!selectedUnitId) newErrors.unit = 'Unit is required';
    if (!startDate) newErrors.startDate = 'Start date is required';

    const rentNum = isStaff ? parseAmount(selectedUnitData?.rent, 0) : parseAmount(rent, NaN);
    if (!isStaff && (isNaN(rentNum) || rentNum < 0)) newErrors.rent = 'Monthly rent must be 0 or a positive number';

    const depositNum = isStaff ? parseAmount(selectedUnitData?.deposit, 0) : parseAmount(deposit, NaN);
    if (!isStaff && (isNaN(depositNum) || depositNum < 0)) newErrors.deposit = 'Deposit must be 0 or a positive number';

    const paperworkNum = parseAmount(paperworkFee, 0);
    if (isNaN(paperworkNum) || paperworkNum < 0) newErrors.paperworkFee = 'Paperwork fee must be 0 or a positive number';

    const tokenNum = parseAmount(tokenAmount, 0);
    if (isNaN(tokenNum) || tokenNum < 0) newErrors.tokenAmount = 'Token amount must be 0 or a positive number';

    const billDayNum = parseInt(billingDay);
    if (isNaN(billDayNum) || billDayNum < 1 || billDayNum > 28)
      newErrors.billingDay = 'Billing day must be between 1 and 28';

    // Bed validation for multi-bed units
    if (isMultiBedUnit && bedIds.length === 0)
      newErrors.beds = 'Please select at least one bed for this shared unit';
    if (allBedsOccupied)
      newErrors.unit = 'All beds in this unit are occupied. Select a different unit.';

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      const firstErr = Object.values(newErrors)[0];
      showNotification(firstErr || 'Please check and fill all required check-in fields.', 'warning', 'Unfilled / Invalid Details');
      return;
    }

    setErrors({});
    checkinMutation.mutate({
      tenant_id: parseInt(selectedTenantId),
      unit_id: parseInt(selectedUnitId),
      // Send null for private units (whole-unit assignment); only send IDs for shared/PG beds
      bed_ids: isMultiBedUnit && bedIds.length > 0 ? bedIds : null,
      start_date: startDate,
      monthly_rent: rentNum,
      security_deposit: depositNum,
      paperwork_fee: paperworkNum,
      token_amount: tokenNum,
      prorate_first_month: prorateFirstMonth,
      billing_day: billDayNum,
      installment_count: isStaff ? 1 : parseInt(installmentCount),
    });
  };

  // --- Derived options ---

  const propertyOptions = properties.map((p) => ({ label: p.name, value: String(p.id) }));

  const unitOptions = availableUnits.map((u) => ({
    label: `Unit ${u.unit_no}${u.capacity && u.capacity > 1 ? ` (${u.capacity}-bed shared)` : ' (private)'}`,
    value: String(u.id),
  }));

  const billingDayOptions = Array.from({ length: 28 }, (_, i) => ({
    label: `Day ${i + 1}`,
    value: String(i + 1),
  }));

  const AGREEMENT_TEMPLATES = [
    { id: 'A' as const, label: 'Standard', desc: 'Identity, address, emergency contact' },
    { id: 'B' as const, label: 'Enhanced', desc: 'Standard + guardian, vehicle, workplace' },
    { id: 'C' as const, label: 'Short-Stay', desc: 'Standard + checkout date & purpose' },
  ];

  // --- Render ---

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
          Check-in Tenant
        </Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView contentContainerStyle={{ paddingHorizontal: horizontalGutter, paddingBottom: contentBottomPadding + 40 }} keyboardShouldPersistTaps="handled">

        {/* Tenant selector — hidden when tenantId is pre-supplied */}
        {!tenantId && (
          <Input
            label="Select Tenant"
            value={selectedTenantId}
            onChangeText={setSelectedTenantId}
            type="select"
            options={tenants.map((t) => ({ label: `${t.name} (${t.phone})`, value: String(t.id) }))}
            placeholder="Choose tenant..."
            error={errors.tenant}
          />
        )}

        <Input
          label="Select Property"
          value={selectedPropertyId}
          onChangeText={(val) => {
            setSelectedPropertyId(val);
            setSelectedUnitId('');
            setBedIds([]);
          }}
          type="select"
          options={propertyOptions}
          placeholder="Choose property..."
          error={errors.property}
        />

        <Input
          label="Select Unit"
          value={selectedUnitId}
          onChangeText={handleUnitChange}
          type="select"
          options={unitOptions}
          placeholder={selectedPropertyId ? 'Choose unit...' : 'Choose property first'}
          disabled={!selectedPropertyId}
          error={errors.unit}
        />

        {/* ── BED PICKER ── visible only for multi-bed units */}
        {isMultiBedUnit && !!selectedUnitId && (
          <View style={{ marginBottom: space.md }}>
            <Text style={{ color: colors.text, fontSize: font.caption.fontSize, fontWeight: '700', marginBottom: 6, letterSpacing: 0.5 }}>
              SELECT BED(S) FOR THIS UNIT
            </Text>

            {unitBeds.length === 0 ? (
              <Text style={{ color: colors.textMuted, fontSize: font.caption.fontSize }}>
                Loading beds…
              </Text>
            ) : (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
                {unitBeds.map((bed: any) => {
                  const isOccupied = bed.status === 'occupied';
                  const isSelected = bedIds.includes(bed.id);
                  return (
                    <TouchableOpacity
                      key={bed.id}
                      disabled={isOccupied}
                      activeOpacity={0.75}
                      onPress={() => {
                        setBedIds((prev) =>
                          prev.includes(bed.id)
                            ? prev.filter((id) => id !== bed.id)
                            : [...prev, bed.id]
                        );
                        // Clear bed error on selection
                        if (errors.beds) setErrors((e) => ({ ...e, beds: '' }));
                      }}
                      style={[
                        styles.bedChip,
                        {
                          borderColor: isOccupied
                            ? colors.border
                            : isSelected
                            ? colors.primary
                            : colors.border,
                          backgroundColor: isOccupied
                            ? colors.border + '30'
                            : isSelected
                            ? colors.primary + '18'
                            : 'transparent',
                          opacity: isOccupied ? 0.5 : 1,
                        },
                      ]}
                    >
                      <Ionicons
                        name={isOccupied ? 'lock-closed' : isSelected ? 'checkmark-circle' : 'bed-outline'}
                        size={14}
                        color={isOccupied ? colors.textMuted : isSelected ? colors.primary : colors.text}
                        style={{ marginRight: 5 }}
                      />
                      <Text
                        style={{
                          fontWeight: '600',
                          fontSize: font.caption.fontSize,
                          color: isOccupied ? colors.textMuted : isSelected ? colors.primary : colors.text,
                        }}
                      >
                        {bed.bed_no}
                        {isOccupied ? ' · Occupied' : ''}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}

            {allBedsOccupied ? (
              <Text style={{ color: semanticColor.error.solid, fontSize: font.caption.fontSize, marginTop: 6 }}>
                All beds in this unit are currently occupied. Please select a different unit.
              </Text>
            ) : null}

            {errors.beds ? (
              <Text style={{ color: semanticColor.error.solid, fontSize: font.caption.fontSize, marginTop: 4 }}>
                {errors.beds}
              </Text>
            ) : null}
          </View>
        )}

        <Input
          label="Start Date"
          value={startDate}
          onChangeText={setStartDate}
          type="date"
          placeholder="YYYY-MM-DD"
          error={errors.startDate}
        />

        {isStaff ? (
          <View
            style={{
              padding: 12,
              borderRadius: 8,
              backgroundColor: colors.surface,
              borderWidth: 1,
              borderColor: colors.border,
              marginBottom: space.md,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 4 }}>
              <Ionicons name="shield-checkmark" size={16} color={colors.primary} style={{ marginRight: 6 }} />
              <Text style={{ color: colors.text, fontWeight: '700', fontSize: 13 }}>
                Contract Rent & Deposit (Preconfigured)
              </Text>
            </View>
            <Text style={{ color: colors.textMuted, fontSize: 12, lineHeight: 16 }}>
              Monthly rent (₹{effectiveMonthlyRent.toLocaleString('en-IN')} from next month) & security deposit (₹{effectiveDeposit.toLocaleString('en-IN')}) are pre-set by administration. Adjust proration toggle, token paid, and paperwork fee below.
            </Text>
          </View>
        ) : (
          <View style={styles.row}>
            <Input
              label="Monthly Rent (From Next Month)"
              value={rent}
              onChangeText={setRent}
              placeholder="INR"
              keyboardType="decimal-pad"
              style={{ flex: 1, minWidth: 0 }}
              error={errors.rent}
            />
            <Input
              label="Contract Security Deposit"
              value={deposit}
              onChangeText={setDeposit}
              placeholder="INR"
              keyboardType="decimal-pad"
              style={{ flex: 1, minWidth: 0 }}
              error={errors.deposit}
            />
          </View>
        )}

        {/* Proration Toggle Switch */}
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: 12,
            borderRadius: 8,
            backgroundColor: colors.surface,
            borderWidth: 1,
            borderColor: prorateFirstMonth ? colors.primary : colors.border,
            marginBottom: space.md,
          }}
        >
          <View style={{ flex: 1, paddingRight: 12 }}>
            <Text style={{ color: colors.text, fontWeight: '700', fontSize: 13 }}>
              Prorate Current Month Rent
            </Text>
            <Text style={{ color: colors.textMuted, fontSize: 11.5, marginTop: 2, lineHeight: 16 }}>
              {prorateFirstMonth
                ? calcDay > 1
                  ? `ON: Deducts first ${calcDay} days — charges ${billableDays}/${daysInMonth} days for this month. Full ₹${effectiveMonthlyRent.toLocaleString('en-IN')} starts next month.`
                  : `ON: Day 1 check-in charges full ${daysInMonth}/${daysInMonth} days this month.`
                : `OFF: Full month rent (₹${effectiveMonthlyRent.toLocaleString('en-IN')}) charged this month and from next month onwards.`}
            </Text>
          </View>
          <Switch
            value={prorateFirstMonth}
            onValueChange={setProrateFirstMonth}
            trackColor={{ false: colors.border, true: colors.primary }}
            thumbColor={prorateFirstMonth ? '#FFFFFF' : colors.textMuted}
          />
        </View>

        <View style={styles.row}>
          <Input
            label="Token Amount (Deducted)"
            value={tokenAmount}
            onChangeText={setTokenAmount}
            placeholder="0"
            keyboardType="decimal-pad"
            style={{ flex: 1, minWidth: 0 }}
            error={errors.tokenAmount}
          />
          <Input
            label="Paperwork Fee (One-Time)"
            value={paperworkFee}
            onChangeText={setPaperworkFee}
            placeholder="0"
            keyboardType="decimal-pad"
            style={{ flex: 1, minWidth: 0 }}
            error={errors.paperworkFee}
          />
        </View>

        <View
          style={{
            padding: 14,
            borderRadius: 8,
            backgroundColor: colors.surface,
            borderWidth: 1,
            borderColor: colors.border,
            marginBottom: space.md,
          }}
        >
          <Text style={{ color: colors.textMuted, fontSize: 11, fontWeight: '700', textTransform: 'uppercase', marginBottom: 8 }}>
            Initial Booking Dues Breakdown
          </Text>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
            <Text style={{ color: colors.textMuted, fontSize: 12.5 }}>Monthly Rent (Next Month Onwards):</Text>
            <Text style={{ color: colors.textMuted, fontWeight: '600', fontSize: 12.5 }}>₹{effectiveMonthlyRent.toLocaleString('en-IN')}/mo</Text>
          </View>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
            <Text style={{ color: colors.text, fontSize: 13 }}>
              Current Month Rent ({isProrationApplied ? `${billableDays}/${daysInMonth} days` : 'Full Month'}):
            </Text>
            <Text style={{ color: colors.text, fontWeight: '600', fontSize: 13 }}>₹{currentMonthRent.toLocaleString('en-IN')}</Text>
          </View>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
            <Text style={{ color: colors.text, fontSize: 13 }}>Security Deposit:</Text>
            <Text style={{ color: colors.text, fontWeight: '600', fontSize: 13 }}>₹{effectiveDeposit.toLocaleString('en-IN')}</Text>
          </View>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
            <Text style={{ color: colors.text, fontSize: 13 }}>Paperwork / Onboarding Fee:</Text>
            <Text style={{ color: colors.text, fontWeight: '600', fontSize: 13 }}>₹{effectivePaperwork.toLocaleString('en-IN')}</Text>
          </View>
          {effectiveToken > 0 && (
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
              <Text style={{ color: '#10B981', fontWeight: '600', fontSize: 13 }}>Less: Token Amount Paid:</Text>
              <Text style={{ color: '#10B981', fontWeight: '700', fontSize: 13 }}>- ₹{effectiveToken.toLocaleString('en-IN')}</Text>
            </View>
          )}
          <View style={{ height: 1, backgroundColor: colors.border, marginVertical: 6 }} />
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text style={{ color: colors.text, fontWeight: '700', fontSize: 14 }}>Net Initial Booking Due:</Text>
            <Text style={{ color: colors.primary, fontWeight: '700', fontSize: 14 }}>
              ₹{netBookingDue.toLocaleString('en-IN')}
            </Text>
          </View>
        </View>

        <Input
          label="Monthly Billing Day"
          value={billingDay}
          onChangeText={setBillingDay}
          type="select"
          options={billingDayOptions}
          placeholder="Select billing day"
          error={errors.billingDay}
        />

        {!isStaff && (
          <Input
            label="Installment Count (Payment Split)"
            value={installmentCount}
            onChangeText={setInstallmentCount}
            type="select"
            options={[
              { label: 'Single Payment (No Split)', value: '1' },
              { label: '2 Monthly Installments', value: '2' },
              { label: '3 Monthly Installments', value: '3' },
              { label: '4 Monthly Installments', value: '4' },
              { label: '6 Monthly Installments', value: '6' },
            ]}
            placeholder="Select installment count"
          />
        )}

        {/* Agreement Template Selector */}
        <View style={{ marginTop: space.md, marginBottom: space.sm }}>
          <Text style={{ color: colors.textMuted, fontSize: 11, fontWeight: '700', textTransform: 'uppercase', marginBottom: 8, letterSpacing: 0.5 }}>
            Agreement Template
          </Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {AGREEMENT_TEMPLATES.map((t) => (
              <TouchableOpacity
                key={t.id}
                onPress={() => setAgreementTemplateId(t.id)}
                style={{
                  flex: 1,
                  borderWidth: 1.5,
                  borderColor: agreementTemplateId === t.id ? colors.primary : colors.border,
                  borderRadius: 8,
                  padding: 10,
                  backgroundColor: agreementTemplateId === t.id ? colors.primary + '12' : colors.surface,
                }}
              >
                <Text style={{ color: agreementTemplateId === t.id ? colors.primary : colors.text, fontWeight: '700', fontSize: 13 }}>
                  {t.label}
                </Text>
                <Text style={{ color: colors.textMuted, fontSize: 10, marginTop: 2, lineHeight: 13 }}>
                  {t.desc}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        <Button
          label="Execute Check-in"
          onPress={handleCheckIn}
          loading={checkinMutation.isPending}
          disabled={allBedsOccupied}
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
    gap: 12,
  },
  bedChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1.5,
    marginRight: 8,
    marginBottom: 8,
  },
});
