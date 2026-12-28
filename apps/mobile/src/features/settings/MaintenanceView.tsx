import React, { useState } from 'react';
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  TextInput,
} from 'react-native';
import { KeyboardSafeModal } from '../../components/KeyboardSafeContainer';
import { notifyAlert } from '../../utils/dialogs';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiClient, parseApiError } from '../../api/client';
import { useTheme } from '../../theme/ThemeProvider';
import { Card } from '../../components/Card';
import { Badge } from '../../components/Badge';
import { Button } from '../../components/Button';
import { Input } from '../../components/Input';
import { LoadingSkeleton, ErrorState, EmptyState } from '../../components/States';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ResponsiveContainer } from '../../components/ResponsiveContainer';
import { useResponsiveLayout } from '../../hooks/useResponsiveLayout';

interface Ticket {
  id: number;
  tenant_id: number;
  unit_id: number;
  category: string;
  priority: 'low' | 'medium' | 'high' | 'urgent';
  status: 'open' | 'in_progress' | 'completed' | 'closed';
  description: string;
  assigned_to_id: number | null;
  cost: number | null;
  resolved_at: string | null;
  created_at: string;
}

export const MaintenanceView: React.FC<{ navigation: any }> = ({ navigation }) => {
  const { colors, font, space, radius } = useTheme();
  const queryClient = useQueryClient();
  const { contentBottomPadding, horizontalGutter } = useResponsiveLayout();

  const [activeFilter, setActiveFilter] = useState<'all' | 'open' | 'in_progress' | 'completed' | 'closed'>('all');
  const [selectedTicket, setSelectedTicket] = useState<Ticket | null>(null);
  
  // Update fields
  const [editStatus, setEditStatus] = useState('');
  const [editCost, setEditCost] = useState('');
  const [editAssignee, setEditAssignee] = useState('');

  // Raise Ticket fields
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [selectedPropertyId, setSelectedPropertyId] = useState<string>('');
  const [selectedUnitId, setSelectedUnitId] = useState<string>('');
  const [ticketCategory, setTicketCategory] = useState('Plumbing');
  const [ticketPriority, setTicketPriority] = useState<string>('medium');
  const [ticketDesc, setTicketDesc] = useState('');
  const [isSubmittingTicket, setIsSubmittingTicket] = useState(false);

  // Properties list for ticket creation
  const { data: properties = [] } = useQuery<any[]>({
    queryKey: ['properties-for-tickets'],
    queryFn: async () => {
      const res = await apiClient.get('/properties');
      return res.data;
    },
    enabled: isCreateModalOpen,
  });

  // Units for selected property
  const { data: units = [] } = useQuery<any[]>({
    queryKey: ['units-for-property', selectedPropertyId],
    queryFn: async () => {
      const res = await apiClient.get(`/properties/${selectedPropertyId}/units`);
      return res.data;
    },
    enabled: isCreateModalOpen && !!selectedPropertyId,
  });

  // Queries
  const {
    data: tickets = [],
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery<Ticket[]>({
    queryKey: ['maintenance-tickets'],
    queryFn: async () => {
      const res = await apiClient.get('/maintenance-tickets');
      return res.data;
    },
  });

  const updateMutation = useMutation({
    mutationFn: async (payload: any) => {
      const res = await apiClient.patch(`/maintenance-tickets/${selectedTicket?.id}`, payload);
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['maintenance-tickets'] });
      setSelectedTicket(null);
      notifyAlert('Done Successfully', 'Maintenance ticket updated.', { type: 'success' });
      refetch();
    },
    onError: (err: any) => {
      notifyAlert('Update Failed', parseApiError(err).message, { type: 'error' });
    },
  });

  if (isLoading) return <LoadingSkeleton variant="list" />;
  if (isError) return <ErrorState message={parseApiError(error).message} onRetry={refetch} />;

  // Filter list
  const filteredTickets = tickets.filter(
    (t) => activeFilter === 'all' || t.status === activeFilter
  );

  const getNextTransitions = (status: Ticket['status']) => {
    switch (status) {
      case 'open':
        return ['in_progress', 'closed'];
      case 'in_progress':
        return ['completed', 'open'];
      case 'completed':
        return ['closed', 'in_progress'];
      case 'closed':
      default:
        return [];
    }
  };

  const handleOpenTicketDetails = (ticket: Ticket) => {
    setSelectedTicket(ticket);
    setEditStatus(ticket.status);
    setEditCost(ticket.cost ? String(ticket.cost) : '');
    setEditAssignee(ticket.assigned_to_id ? String(ticket.assigned_to_id) : '');
  };

  const handleSaveDetails = () => {
    const costVal = parseFloat(editCost);
    const payload: any = {
      status: editStatus,
      cost: isNaN(costVal) ? null : costVal,
      assigned_to_id: editAssignee ? parseInt(editAssignee) : null,
    };
    updateMutation.mutate(payload);
  };

  const handleCreateTicket = async () => {
    if (!selectedPropertyId) {
      notifyAlert('Unfilled Details', 'Please select a property.', { type: 'warning' });
      return;
    }
    if (!selectedUnitId) {
      notifyAlert('Unfilled Details', 'Please select a unit.', { type: 'warning' });
      return;
    }
    if (!ticketDesc.trim()) {
      notifyAlert('Unfilled Details', 'Please enter a description of the issue.', { type: 'warning' });
      return;
    }
    setIsSubmittingTicket(true);
    try {
      await apiClient.post('/maintenance-tickets', {
        property_id: parseInt(selectedPropertyId),
        unit_id: parseInt(selectedUnitId),
        category: ticketCategory,
        priority: ticketPriority,
        description: ticketDesc.trim(),
      });
      queryClient.invalidateQueries({ queryKey: ['maintenance-tickets'] });
      setIsCreateModalOpen(false);
      setTicketDesc('');
      setSelectedUnitId('');
      notifyAlert('Done Successfully', 'Maintenance ticket has been logged successfully.', { type: 'success' });
      refetch();
    } catch (err: any) {
      notifyAlert('Failed to Raise Ticket', parseApiError(err).message, { type: 'error' });
    } finally {
      setIsSubmittingTicket(false);
    }
  };

  const renderTicketItem = ({ item }: { item: Ticket }) => (
    <TouchableOpacity
      activeOpacity={0.7}
      onPress={() => handleOpenTicketDetails(item)}
      style={{ marginBottom: space.sm }}
    >
      <Card style={styles.card}>
        <View style={styles.cardHeader}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: colors.text, fontWeight: 'bold', fontSize: font.bodyStrong.fontSize }}>
              {item.category} (Unit {item.unit_id})
            </Text>
            <Text style={{ color: colors.textMuted, fontSize: font.caption.fontSize, marginTop: 4 }} numberOfLines={1}>
              {item.description}
            </Text>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Badge status={item.status} />
            <Text style={{ color: '#EF4444', fontSize: 10, fontWeight: 'bold', marginTop: 4 }}>
              {item.priority.toUpperCase()}
            </Text>
          </View>
        </View>
      </Card>
    </TouchableOpacity>
  );

  const nextTransitions = selectedTicket ? getNextTransitions(selectedTicket.status) : [];
  const statusOptions = [
    { label: selectedTicket?.status || 'Current', value: selectedTicket?.status || '' },
    ...nextTransitions.map((status) => ({
      label: status.replace('_', ' ').toUpperCase(),
      value: status,
    })),
  ];

  const handleBack = () => navigation.goBack();

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={[styles.container, { backgroundColor: colors.bg }]}>
      <ResponsiveContainer>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity style={{ flexDirection: 'row', alignItems: 'center' }} onPress={handleBack}>
          <Ionicons name="arrow-back" size={20} color={colors.primary} />
          <Text style={{ color: colors.primary, marginLeft: space.xs, fontSize: font.body.fontSize }}>Back</Text>
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: colors.text, fontSize: font.h3.fontSize }]}>
          Maintenance Tickets
        </Text>
        <TouchableOpacity
          onPress={() => setIsCreateModalOpen(true)}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            backgroundColor: colors.primary + '15',
            paddingHorizontal: 10,
            paddingVertical: 6,
            borderRadius: 8,
          }}
        >
          <Ionicons name="add" size={16} color={colors.primary} />
          <Text style={{ color: colors.primary, fontWeight: '700', fontSize: 12, marginLeft: 2 }}>Raise</Text>
        </TouchableOpacity>
      </View>


      {/* Filter tabs scroll */}
      <View style={{ height: 48, flexGrow: 0, flexShrink: 0 }}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterBar}
        >
        {(['all', 'open', 'in_progress', 'completed', 'closed'] as const).map((filter) => (
          <TouchableOpacity
            key={filter}
            onPress={() => setActiveFilter(filter)}
            style={[
              styles.filterTab,
              {
                backgroundColor: activeFilter === filter ? colors.primary + '15' : 'transparent',
                borderColor: activeFilter === filter ? colors.primary : 'transparent',
              },
            ]}
          >
            <Text
              style={{
                color: activeFilter === filter ? colors.primary : colors.textMuted,
                fontWeight: '600',
                textTransform: 'capitalize',
                fontSize: 12,
              }}
            >
              {filter.replace('_', ' ')}
            </Text>
          </TouchableOpacity>
        ))}
        </ScrollView>
      </View>

      {/* Tickets List */}
      <FlatList
        data={filteredTickets}
        keyExtractor={(item) => String(item.id)}
        renderItem={renderTicketItem}
        contentContainerStyle={{ paddingHorizontal: horizontalGutter, paddingBottom: contentBottomPadding, flexGrow: 1 }}
        removeClippedSubviews
        initialNumToRender={10}
        ListEmptyComponent={
          <EmptyState
            title="Clean Slate!"
            body="No active maintenance complaints listed for this category."
          />
        }
        refreshing={isLoading}
        onRefresh={refetch}
      />

      {/* Details / Edit Modal */}
      {selectedTicket ? (
        <KeyboardSafeModal
          visible={!!selectedTicket}
          variant="sheet"
          maxWidth={560}
          animationType="slide"
          onRequestClose={() => setSelectedTicket(null)}
        >
          <View style={[styles.modalContent, { backgroundColor: colors.surface, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.text, fontSize: font.h3.fontSize }]}>
                Ticket Details
              </Text>
              <TouchableOpacity onPress={() => setSelectedTicket(null)}>
                <Ionicons name="close" size={24} color={colors.text} />
              </TouchableOpacity>
            </View>

            <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: 28 }} keyboardShouldPersistTaps="handled">
                <Card style={{ marginBottom: space.md, padding: space.md }}>
                  <Text style={{ color: colors.textMuted, fontSize: 11, fontWeight: 'bold' }}>CATEGORY & UNIT</Text>
                  <Text style={{ color: colors.text, fontWeight: 'bold', fontSize: font.bodyStrong.fontSize, marginTop: 2 }}>
                    {selectedTicket.category} (Unit #{selectedTicket.unit_id})
                  </Text>

                  <Text style={{ color: colors.textMuted, fontSize: 11, fontWeight: 'bold', marginTop: space.sm }}>DESCRIPTION</Text>
                  <Text style={{ color: colors.text, fontSize: font.body.fontSize, marginTop: 2 }}>
                    {selectedTicket.description}
                  </Text>

                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: space.sm }}>
                    <View>
                      <Text style={{ color: colors.textMuted, fontSize: 11, fontWeight: 'bold' }}>PRIORITY</Text>
                      <Text style={{ color: '#EF4444', fontWeight: 'bold', fontSize: font.caption.fontSize, marginTop: 2 }}>
                        {selectedTicket.priority.toUpperCase()}
                      </Text>
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                      <Text style={{ color: colors.textMuted, fontSize: 11, fontWeight: 'bold' }}>STATUS</Text>
                      <Badge status={selectedTicket.status} style={{ marginTop: 2 }} />
                    </View>
                  </View>
                </Card>

                {/* Edit Section */}
                {selectedTicket.status !== 'closed' ? (
                  <View>
                    <Input
                      label="Transition Ticket Status"
                      value={editStatus}
                      onChangeText={setEditStatus}
                      type="select"
                      options={statusOptions}
                    />

                    <Input
                      label="Assigned Contractor ID"
                      value={editAssignee}
                      onChangeText={setEditAssignee}
                      placeholder="e.g. 4"
                      keyboardType="numeric"
                    />

                    <Input
                      label="Resolution Cost (INR)"
                      value={editCost}
                      onChangeText={setEditCost}
                      placeholder="0.00"
                      keyboardType="decimal-pad"
                    />

                    <Button
                      label="Update Ticket"
                      onPress={handleSaveDetails}
                      loading={updateMutation.isPending}
                      style={{ marginTop: space.sm }}
                    />
                  </View>
                ) : (
                  <Card style={{ alignItems: 'center', padding: space.md }}>
                    <Text style={{ color: colors.textMuted, fontSize: font.caption.fontSize }}>
                      This ticket is closed and cannot be modified.
                    </Text>
                  </Card>
                )}
              </ScrollView>
          </View>
        </KeyboardSafeModal>
      ) : null}

      {/* Raise Ticket Modal */}
      <KeyboardSafeModal
        visible={isCreateModalOpen}
        variant="sheet"
        maxWidth={560}
        animationType="slide"
        onRequestClose={() => setIsCreateModalOpen(false)}
      >
        <View style={[styles.modalContent, { backgroundColor: colors.surface, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg }]}>
          <View style={styles.modalHeader}>
            <Text style={[styles.modalTitle, { color: colors.text, fontSize: font.h3.fontSize }]}>
              Raise Maintenance Ticket
            </Text>
            <TouchableOpacity onPress={() => setIsCreateModalOpen(false)}>
              <Ionicons name="close" size={24} color={colors.text} />
            </TouchableOpacity>
          </View>

          <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: 28 }} keyboardShouldPersistTaps="handled">
              <Input
                label="Property"
                value={selectedPropertyId}
                onChangeText={(val) => {
                  setSelectedPropertyId(val);
                  setSelectedUnitId('');
                }}
                type="select"
                options={[
                  { label: 'Select Property', value: '' },
                  ...properties.map((p) => ({ label: p.name, value: String(p.id) })),
                ]}
              />

              <Input
                label="Unit / Room"
                value={selectedUnitId}
                onChangeText={setSelectedUnitId}
                type="select"
                disabled={!selectedPropertyId}
                options={[
                  { label: selectedPropertyId ? 'Select Unit' : 'Select Property First', value: '' },
                  ...units.map((u) => ({
                    label: `Unit ${u.unit_no}${u.floor ? ` (${u.floor})` : ''}`,
                    value: String(u.id),
                  })),
                ]}
              />

              <Input
                label="Issue Category"
                value={ticketCategory}
                onChangeText={setTicketCategory}
                type="select"
                options={[
                  'Plumbing',
                  'Electrical',
                  'Carpentry',
                  'Cleaning',
                  'Appliance',
                  'WiFi / Internet',
                  'Other',
                ].map((cat) => ({ label: cat, value: cat }))}
              />

              <Input
                label="Priority Level"
                value={ticketPriority}
                onChangeText={setTicketPriority}
                type="select"
                options={[
                  { label: 'Low', value: 'low' },
                  { label: 'Medium', value: 'medium' },
                  { label: 'High', value: 'high' },
                  { label: 'Urgent', value: 'urgent' },
                ]}
              />

              <Text style={{ color: colors.textMuted, fontSize: 12, fontWeight: '600', marginBottom: 4, marginTop: space.xs }}>
                Issue Description
              </Text>
              <TextInput
                style={[
                  styles.descInput,
                  {
                    color: colors.text,
                    borderColor: colors.border,
                    backgroundColor: colors.bg,
                  },
                ]}
                placeholder="Describe the complaint in detail..."
                placeholderTextColor={colors.textMuted}
                multiline
                numberOfLines={3}
                value={ticketDesc}
                onChangeText={setTicketDesc}
              />

              <View style={{ flexDirection: 'row', marginTop: space.lg }}>
                <Button
                  label="Cancel"
                  onPress={() => setIsCreateModalOpen(false)}
                  variant="secondary"
                  style={{ flex: 1, marginRight: space.sm }}
                />
                <Button
                  label={isSubmittingTicket ? 'Submitting...' : 'Submit Ticket'}
                  onPress={handleCreateTicket}
                  disabled={isSubmittingTicket}
                  style={{ flex: 1 }}
                />
              </View>
            </ScrollView>
        </View>
      </KeyboardSafeModal>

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
  filterBar: {
    paddingHorizontal: 20,
    paddingBottom: 16,
    height: 48,
  },
  filterTab: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderWidth: 1,
    borderRadius: 6,
    marginRight: 8,
    height: 32,
    justifyContent: 'center',
  },
  card: {
    borderWidth: 1,
    padding: 14,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    maxHeight: '100%',
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    paddingBottom: 16,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(0, 0, 0, 0.1)',
  },
  modalTitle: {
    fontWeight: 'bold',
  },
  descInput: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    minHeight: 80,
    textAlignVertical: 'top',
  },
});
