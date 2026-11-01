import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import type { Employee, Role, Session, Shift } from '@upasthiq/contracts';
import { api, getCached } from '../api';
import { palette } from '../ui';

interface PeopleScreenProps {
  session: Session;
  onError: (e: unknown) => Promise<void>;
  onBack?: () => void;
}

export function PeopleScreen({ session, onError, onBack }: PeopleScreenProps) {
  const currentRole = session.user.role;
  const isAdmin = ['owner', 'hr'].includes(currentRole);
  const isSuperAdmin = currentRole === 'owner';

  const cachedEmployees = getCached<{ items: Employee[] }>('/employees')?.items;
  const cachedShifts = getCached<{ items: Shift[] }>('/employees/shifts')?.items;

  // Data State
  const [employees, setEmployees] = useState<Employee[]>(() => cachedEmployees ?? []);
  const [shifts, setShifts] = useState<Shift[]>(() => cachedShifts ?? []);
  const [loading, setLoading] = useState(!cachedEmployees);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [successNotice, setSuccessNotice] = useState('');

  // Search & Filter State
  const [search, setSearch] = useState('');
  const [selectedDept, setSelectedDept] = useState('all');
  const [selectedStatus, setSelectedStatus] = useState<'all' | 'active' | 'on_leave' | 'invited'>('all');

  // Selected Employee Detail Modal
  const [selectedEmp, setSelectedEmp] = useState<Employee | null>(null);

  // Add Employee Modal (Admin)
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [empCode, setEmpCode] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [workEmail, setWorkEmail] = useState('');
  const [dept, setDept] = useState('');
  const [designation, setDesignation] = useState('');
  const [office, setOffice] = useState('Headquarters');
  const [empType, setEmpType] = useState<'full_time' | 'part_time' | 'contract' | 'intern'>('full_time');
  const [joinDate, setJoinDate] = useState(new Date().toISOString().slice(0, 10));
  const [phone, setPhone] = useState('');
  const [empRole, setEmpRole] = useState<Role>('employee');
  const [initialPassword, setInitialPassword] = useState('');
  const [selectedShiftId, setSelectedShiftId] = useState('');
  const [addSubmitting, setAddSubmitting] = useState(false);
  const [addError, setAddError] = useState('');

  // Admin Action State
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);

  async function loadEmployees(isRefresh = false) {
    if (isRefresh) setRefreshing(true);
    else if (!cachedEmployees && employees.length === 0) setLoading(true);
    setError('');

    try {
      const [res, shiftsRes] = await Promise.all([
        api<{ items: Employee[]; total: number }>('/employees?limit=100'),
        api<{ items: Shift[]; total: number }>('/shifts').catch(() => ({ items: [], total: 0 })),
      ]);
      setEmployees(res.items || []);
      setShifts(shiftsRes.items || []);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load employee directory';
      setError(msg);
      await onError(err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  useEffect(() => {
    void loadEmployees();
  }, []);

  // Department List extraction
  const departments = Array.from(new Set(employees.map(e => e.department).filter(Boolean)));

  // Filtered List
  const filteredEmployees = employees.filter(emp => {
    const q = search.trim().toLowerCase();
    const fullName = `${emp.firstName} ${emp.lastName}`.toLowerCase();
    const matchSearch =
      !q ||
      fullName.includes(q) ||
      emp.employeeCode.toLowerCase().includes(q) ||
      emp.department.toLowerCase().includes(q) ||
      emp.designation.toLowerCase().includes(q) ||
      emp.email.toLowerCase().includes(q);

    const matchDept = selectedDept === 'all' || emp.department === selectedDept;
    const matchStatus = selectedStatus === 'all' || emp.status === selectedStatus;

    return matchSearch && matchDept && matchStatus;
  });

  // Handle Add Employee Submit
  async function handleAddEmployee() {
    setAddError('');
    if (!empCode.trim() || !firstName.trim() || !lastName.trim() || !workEmail.trim()) {
      setAddError('Please fill in Employee Code, First Name, Last Name, and Work Email.');
      return;
    }
    if (!dept.trim() || !designation.trim()) {
      setAddError('Please fill in Department and Designation.');
      return;
    }

    setAddSubmitting(true);
    try {
      await api('/employees', {
        method: 'POST',
        body: {
          employeeCode: empCode.trim().toUpperCase(),
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          email: workEmail.trim().toLowerCase(),
          department: dept.trim(),
          designation: designation.trim(),
          office: office.trim() || 'Headquarters',
          employmentType: empType,
          joinedOn: joinDate,
          status: 'active',
          role: empRole,
          phone: phone.trim() || undefined,
          shiftId: selectedShiftId || undefined,
          password: initialPassword.trim() || undefined,
        },
      });

      setAddModalOpen(false);
      // Reset form
      setEmpCode('');
      setFirstName('');
      setLastName('');
      setWorkEmail('');
      setDept('');
      setDesignation('');
      setPhone('');
      setInitialPassword('');
      setSelectedShiftId('');
      setSuccessNotice(`Employee ${firstName} ${lastName} created successfully.`);
      await loadEmployees(true);
    } catch (err) {
      setAddError(err instanceof Error ? err.message : 'Unable to create employee');
    } finally {
      setAddSubmitting(false);
    }
  }

  // Handle Send Invitation Email
  async function handleSendInvite(emp: Employee) {
    setActionBusyId(emp.id);
    setError('');
    try {
      const res = await api<{ activationUrl?: string; emailDelivery?: { success: boolean } }>('/invitations', {
        method: 'POST',
        body: { employeeId: emp.id, role: 'employee' },
      });
      const emailSent = res.emailDelivery?.success;
      setSuccessNotice(
        emailSent
          ? `Invitation email successfully sent to ${emp.email}!`
          : res.activationUrl
            ? `Invitation link generated! Email delivery not configured/failed. Link: ${res.activationUrl}`
            : `Invitation sent to ${emp.email}.`
      );
      await loadEmployees(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send invitation');
    } finally {
      setActionBusyId(null);
    }
  }

  // Handle Reset Password
  function handleResetPasswordPrompt(emp: Employee) {
    Alert.prompt
      ? Alert.prompt(
          'Reset Password',
          `Enter new temporary password for ${emp.firstName} (min 12 chars):`,
          [
            { text: 'Cancel', style: 'cancel' },
            {
              text: 'Reset',
              onPress: async (pwd?: string) => {
                if (!pwd || pwd.length < 12) {
                  Alert.alert('Error', 'Password must be at least 12 characters.');
                  return;
                }
                setActionBusyId(emp.id);
                try {
                  await api(`/employees/${emp.id}/reset-password`, {
                    method: 'POST',
                    body: { password: pwd },
                  });
                  setSuccessNotice(`Password reset successfully for ${emp.firstName}.`);
                } catch (err) {
                  setError(err instanceof Error ? err.message : 'Failed to reset password');
                } finally {
                  setActionBusyId(null);
                }
              },
            },
          ]
        )
      : Alert.alert('Reset Password', 'Please use Web console or provide password to reset.');
  }

  // Handle Delete Employee
  async function handleDeleteEmployee(emp: Employee) {
    Alert.alert(
      'Delete Employee Record',
      `Permanently remove ${emp.firstName} ${emp.lastName} (${emp.employeeCode}) and revoke account access?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            setActionBusyId(emp.id);
            try {
              await api(`/employees/${emp.id}`, { method: 'DELETE' });
              setSuccessNotice(`Employee ${emp.firstName} ${emp.lastName} deleted.`);
              setSelectedEmp(null);
              await loadEmployees(true);
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Failed to delete employee');
            } finally {
              setActionBusyId(null);
            }
          },
        },
      ]
    );
  }

  return (
    <ScrollView contentContainerStyle={localStyles.container}>
      {/* Header Bar */}
      <View style={localStyles.header}>
        {onBack && (
          <Pressable accessibilityRole="button" onPress={onBack} style={localStyles.backButton}>
            <Ionicons name="arrow-back" size={20} color={palette.primary} />
            <Text style={localStyles.backText}>Back</Text>
          </Pressable>
        )}
        <View style={{ flex: 1 }}>
          <Text style={localStyles.title}>People Directory</Text>
          <Text style={localStyles.subtitle}>
            {isAdmin
              ? 'Company directory, employee profiles, and team management.'
              : 'Find colleagues, connect with teams, and view company directory.'}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          onPress={() => void loadEmployees(true)}
          disabled={loading || refreshing}
          style={localStyles.refreshButton}
        >
          <Ionicons
            name="refresh-outline"
            size={20}
            color={refreshing ? palette.muted : palette.primary}
          />
        </Pressable>
      </View>

      {/* Notices */}
      {error ? (
        <View style={localStyles.errorCard}>
          <Ionicons name="alert-circle" size={18} color="#DC2626" />
          <Text style={localStyles.errorText}>{error}</Text>
        </View>
      ) : null}

      {successNotice ? (
        <View style={localStyles.successCard}>
          <Ionicons name="checkmark-circle" size={18} color="#16A34A" />
          <Text style={localStyles.successText}>{successNotice}</Text>
          <Pressable onPress={() => setSuccessNotice('')} style={{ marginLeft: 'auto' }}>
            <Ionicons name="close" size={16} color="#16A34A" />
          </Pressable>
        </View>
      ) : null}

      {/* Add Employee Button (Admin) */}
      {isAdmin && (
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            setAddError('');
            setAddModalOpen(true);
          }}
          style={localStyles.addEmpBtn}
        >
          <Ionicons name="person-add" size={18} color="#FFFFFF" />
          <Text style={localStyles.addEmpBtnText}>Add New Employee</Text>
        </Pressable>
      )}

      {/* Search Input */}
      <View style={localStyles.searchBox}>
        <Ionicons name="search-outline" size={18} color={palette.muted} />
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search name, code, department, email…"
          placeholderTextColor="#94A3B8"
          style={localStyles.searchInput}
        />
        {search ? (
          <Pressable onPress={() => setSearch('')}>
            <Ionicons name="close-circle" size={16} color={palette.muted} />
          </Pressable>
        ) : null}
      </View>

      {/* Department Filter Pills */}
      {departments.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={localStyles.deptScroll}>
          <Pressable
            accessibilityRole="button"
            onPress={() => setSelectedDept('all')}
            style={[localStyles.filterPill, selectedDept === 'all' && localStyles.activeFilterPill]}
          >
            <Text style={[localStyles.filterPillText, selectedDept === 'all' && localStyles.activeFilterPillText]}>
              All Teams ({employees.length})
            </Text>
          </Pressable>
          {departments.map(d => {
            const count = employees.filter(e => e.department === d).length;
            const isSel = selectedDept === d;
            return (
              <Pressable
                key={d}
                accessibilityRole="button"
                onPress={() => setSelectedDept(d)}
                style={[localStyles.filterPill, isSel && localStyles.activeFilterPill]}
              >
                <Text style={[localStyles.filterPillText, isSel && localStyles.activeFilterPillText]}>
                  {d} ({count})
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      )}

      {/* Loading Indicator */}
      {loading && !refreshing && employees.length === 0 ? (
        <View style={localStyles.loadingContainer}>
          <ActivityIndicator size="large" color={palette.primary} />
          <Text style={localStyles.loadingText}>Loading colleagues…</Text>
        </View>
      ) : null}

      {/* Employees Grid / Cards */}
      <View style={{ gap: 12 }}>
          {filteredEmployees.length === 0 ? (
            <View style={localStyles.emptyCard}>
              <Ionicons name="people-outline" size={32} color={palette.muted} />
              <Text style={localStyles.emptyText}>No colleagues found matching your filters.</Text>
            </View>
          ) : (
            filteredEmployees.map(emp => {
              const fullName = `${emp.firstName} ${emp.lastName}`;
              const initials = `${emp.firstName[0] || ''}${emp.lastName[0] || ''}`.toUpperCase();
              const isOnLeave = emp.status === 'on_leave';
              const isInvited = emp.status === 'invited';

              let statusBg = '#DCFCE7';
              let statusColor = '#166534';
              if (isOnLeave) {
                statusBg = '#FEF3C7';
                statusColor = '#92400E';
              } else if (isInvited) {
                statusBg = '#EFF6FF';
                statusColor = '#1E40AF';
              }

              return (
                <View key={emp.id} style={localStyles.empCard}>
                  <View style={localStyles.empHeaderRow}>
                    {/* Initials Circle */}
                    <View style={localStyles.avatarCircle}>
                      <Text style={localStyles.avatarText}>{initials}</Text>
                    </View>

                    {/* Name & Title */}
                    <View style={{ flex: 1 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <Text style={localStyles.empName}>{fullName}</Text>
                        {emp.role === 'owner' && (
                          <View style={localStyles.ownerBadge}>
                            <Text style={localStyles.ownerBadgeText}>OWNER</Text>
                          </View>
                        )}
                        {emp.role === 'hr' && (
                          <View style={[localStyles.ownerBadge, { backgroundColor: '#EDE9FE' }]}>
                            <Text style={[localStyles.ownerBadgeText, { color: '#6D28D9' }]}>HR</Text>
                          </View>
                        )}
                      </View>
                      <Text style={localStyles.empCode}>
                        {emp.employeeCode} · {emp.designation}
                      </Text>
                      <Text style={localStyles.empDeptOffice}>
                        {emp.department} · {emp.office}
                      </Text>
                    </View>

                    {/* Status Pill */}
                    <View style={[localStyles.statusPill, { backgroundColor: statusBg }]}>
                      <Text style={[localStyles.statusPillText, { color: statusColor }]}>
                        {emp.status.replace('_', ' ').toUpperCase()}
                      </Text>
                    </View>
                  </View>

                  {/* Actions / Contact Row */}
                  <View style={localStyles.empActionsRow}>
                    {emp.phone ? (
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => void Linking.openURL(`tel:${emp.phone}`)}
                        style={localStyles.iconActionBtn}
                      >
                        <Ionicons name="call-outline" size={15} color={palette.primary} />
                        <Text style={localStyles.iconActionText}>Call</Text>
                      </Pressable>
                    ) : null}

                    <Pressable
                      accessibilityRole="button"
                      onPress={() => void Linking.openURL(`mailto:${emp.email}`)}
                      style={localStyles.iconActionBtn}
                    >
                      <Ionicons name="mail-outline" size={15} color={palette.primary} />
                      <Text style={localStyles.iconActionText}>Email</Text>
                    </Pressable>

                    <Pressable
                      accessibilityRole="button"
                      onPress={() => setSelectedEmp(emp)}
                      style={[localStyles.iconActionBtn, { marginLeft: 'auto' }]}
                    >
                      <Ionicons name="information-circle-outline" size={16} color={palette.primary} />
                      <Text style={localStyles.iconActionText}>Profile Details</Text>
                    </Pressable>
                  </View>
                </View>
              );
            })
          )}
        </View>

      {/* Employee Details Modal */}
      <Modal
        visible={Boolean(selectedEmp)}
        animationType="slide"
        transparent
        onRequestClose={() => setSelectedEmp(null)}
      >
        <View style={localStyles.modalOverlay}>
          <View style={localStyles.modalContent}>
            {selectedEmp && (
              <>
                <View style={localStyles.modalHeader}>
                  <View>
                    <Text style={localStyles.modalTitle}>
                      {selectedEmp.firstName} {selectedEmp.lastName}
                    </Text>
                    <Text style={localStyles.modalSubtitle}>
                      {selectedEmp.employeeCode} · {selectedEmp.designation}
                    </Text>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setSelectedEmp(null)}
                    style={localStyles.closeModalBtn}
                  >
                    <Ionicons name="close" size={20} color={palette.muted} />
                  </Pressable>
                </View>

                <ScrollView contentContainerStyle={{ gap: 14 }}>
                  {/* Info Grid */}
                  <View style={localStyles.detailBox}>
                    <View style={localStyles.detailRow}>
                      <Text style={localStyles.detailLabel}>Department</Text>
                      <Text style={localStyles.detailValue}>{selectedEmp.department}</Text>
                    </View>
                    <View style={localStyles.detailRow}>
                      <Text style={localStyles.detailLabel}>Employment</Text>
                      <Text style={localStyles.detailValue}>
                        {selectedEmp.employmentType.replace('_', ' ').toUpperCase()}
                      </Text>
                    </View>
                    <View style={localStyles.detailRow}>
                      <Text style={localStyles.detailLabel}>Work Email</Text>
                      <Text style={localStyles.detailValue}>{selectedEmp.email}</Text>
                    </View>
                    <View style={localStyles.detailRow}>
                      <Text style={localStyles.detailLabel}>Phone</Text>
                      <Text style={localStyles.detailValue}>{selectedEmp.phone || 'Not provided'}</Text>
                    </View>
                    <View style={localStyles.detailRow}>
                      <Text style={localStyles.detailLabel}>Joined Date</Text>
                      <Text style={localStyles.detailValue}>{selectedEmp.joinedOn}</Text>
                    </View>
                    <View style={localStyles.detailRow}>
                      <Text style={localStyles.detailLabel}>Work Location</Text>
                      <Text style={localStyles.detailValue}>{selectedEmp.office}</Text>
                    </View>
                    <View style={localStyles.detailRow}>
                      <Text style={localStyles.detailLabel}>Assigned Shift</Text>
                      <Text style={localStyles.detailValue}>
                        {selectedEmp.shiftId
                          ? shifts.find(s => s.id === selectedEmp.shiftId)?.name || 'Custom Shift'
                          : 'Company Default Shift'}
                      </Text>
                    </View>
                    {selectedEmp.emergencyContactName ? (
                      <View style={localStyles.detailRow}>
                        <Text style={localStyles.detailLabel}>Emergency Contact</Text>
                        <Text style={localStyles.detailValue}>
                          {selectedEmp.emergencyContactName} ({selectedEmp.emergencyContactPhone || '—'})
                        </Text>
                      </View>
                    ) : null}
                  </View>

                  {/* Admin Actions if Privileged */}
                  {isAdmin && (
                    <View style={localStyles.adminSectionBox}>
                      <Text style={localStyles.adminSectionTitle}>Administrative Controls</Text>

                      {!selectedEmp.hasAccount && (
                        <Pressable
                          accessibilityRole="button"
                          onPress={() => void handleSendInvite(selectedEmp)}
                          disabled={actionBusyId === selectedEmp.id}
                          style={localStyles.adminBtn}
                        >
                          <Ionicons name="paper-plane-outline" size={16} color={palette.primary} />
                          <Text style={localStyles.adminBtnText}>Send / Resend Invitation Link</Text>
                        </Pressable>
                      )}

                      {selectedEmp.hasAccount && (
                        <Pressable
                          accessibilityRole="button"
                          onPress={() => handleResetPasswordPrompt(selectedEmp)}
                          disabled={actionBusyId === selectedEmp.id}
                          style={localStyles.adminBtn}
                        >
                          <Ionicons name="key-outline" size={16} color={palette.primary} />
                          <Text style={localStyles.adminBtnText}>Reset Account Password</Text>
                        </Pressable>
                      )}

                      {isSuperAdmin && (
                        <Pressable
                          accessibilityRole="button"
                          onPress={() => void handleDeleteEmployee(selectedEmp)}
                          disabled={actionBusyId === selectedEmp.id}
                          style={[localStyles.adminBtn, { borderColor: '#FECACA', backgroundColor: '#FEF2F2' }]}
                        >
                          <Ionicons name="trash-outline" size={16} color="#DC2626" />
                          <Text style={[localStyles.adminBtnText, { color: '#DC2626' }]}>
                            Delete Employee
                          </Text>
                        </Pressable>
                      )}
                    </View>
                  )}

                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setSelectedEmp(null)}
                    style={localStyles.closeBottomBtn}
                  >
                    <Text style={localStyles.closeBottomBtnText}>Close</Text>
                  </Pressable>
                </ScrollView>
              </>
            )}
          </View>
        </View>
      </Modal>

      {/* Add Employee Modal */}
      <Modal
        visible={addModalOpen}
        animationType="slide"
        transparent
        onRequestClose={() => setAddModalOpen(false)}
      >
        <View style={localStyles.modalOverlay}>
          <View style={localStyles.modalContent}>
            <View style={localStyles.modalHeader}>
              <Text style={localStyles.modalTitle}>Add New Employee</Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => setAddModalOpen(false)}
                style={localStyles.closeModalBtn}
              >
                <Ionicons name="close" size={20} color={palette.muted} />
              </Pressable>
            </View>

            {addError ? (
              <View style={localStyles.errorCard}>
                <Ionicons name="alert-circle" size={16} color="#DC2626" />
                <Text style={localStyles.errorText}>{addError}</Text>
              </View>
            ) : null}

            <ScrollView contentContainerStyle={{ gap: 12 }}>
              <View style={localStyles.formRow}>
                <View style={[localStyles.formGroup, { flex: 1 }]}>
                  <Text style={localStyles.formLabel}>Employee Code *</Text>
                  <TextInput
                    value={empCode}
                    onChangeText={setEmpCode}
                    placeholder="e.g. UP-005"
                    style={localStyles.textInput}
                  />
                </View>
                <View style={[localStyles.formGroup, { flex: 1 }]}>
                  <Text style={localStyles.formLabel}>Joining Date *</Text>
                  <TextInput
                    value={joinDate}
                    onChangeText={setJoinDate}
                    placeholder="YYYY-MM-DD"
                    style={localStyles.textInput}
                  />
                </View>
              </View>

              <View style={localStyles.formRow}>
                <View style={[localStyles.formGroup, { flex: 1 }]}>
                  <Text style={localStyles.formLabel}>First Name *</Text>
                  <TextInput
                    value={firstName}
                    onChangeText={setFirstName}
                    placeholder="First Name"
                    style={localStyles.textInput}
                  />
                </View>
                <View style={[localStyles.formGroup, { flex: 1 }]}>
                  <Text style={localStyles.formLabel}>Last Name *</Text>
                  <TextInput
                    value={lastName}
                    onChangeText={setLastName}
                    placeholder="Last Name"
                    style={localStyles.textInput}
                  />
                </View>
              </View>

              <View style={localStyles.formGroup}>
                <Text style={localStyles.formLabel}>Work Email *</Text>
                <TextInput
                  value={workEmail}
                  onChangeText={setWorkEmail}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  placeholder="colleague@company.com"
                  style={localStyles.textInput}
                />
              </View>

              <View style={localStyles.formRow}>
                <View style={[localStyles.formGroup, { flex: 1 }]}>
                  <Text style={localStyles.formLabel}>Department *</Text>
                  <TextInput
                    value={dept}
                    onChangeText={setDept}
                    placeholder="e.g. Engineering"
                    style={localStyles.textInput}
                  />
                </View>
                <View style={[localStyles.formGroup, { flex: 1 }]}>
                  <Text style={localStyles.formLabel}>Designation *</Text>
                  <TextInput
                    value={designation}
                    onChangeText={setDesignation}
                    placeholder="e.g. Lead Developer"
                    style={localStyles.textInput}
                  />
                </View>
              </View>

              <View style={localStyles.formRow}>
                <View style={[localStyles.formGroup, { flex: 1 }]}>
                  <Text style={localStyles.formLabel}>Office Location</Text>
                  <TextInput
                    value={office}
                    onChangeText={setOffice}
                    placeholder="Headquarters"
                    style={localStyles.textInput}
                  />
                </View>
                <View style={[localStyles.formGroup, { flex: 1 }]}>
                  <Text style={localStyles.formLabel}>Phone (Optional)</Text>
                  <TextInput
                    value={phone}
                    onChangeText={setPhone}
                    placeholder="+91 98765 43210"
                    style={localStyles.textInput}
                  />
                </View>
              </View>

              <View style={localStyles.formGroup}>
                <Text style={localStyles.formLabel}>Initial Password (Optional, min 12 chars)</Text>
                <TextInput
                  value={initialPassword}
                  onChangeText={setInitialPassword}
                  secureTextEntry
                  placeholder="Leave empty to send email invitation"
                  style={localStyles.textInput}
                />
              </View>

              <View style={localStyles.formGroup}>
                <Text style={localStyles.formLabel}>Assigned Shift (Optional)</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 4 }}>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setSelectedShiftId('')}
                    style={[
                      localStyles.shiftChip,
                      !selectedShiftId && localStyles.shiftChipActive,
                    ]}
                  >
                    <Text style={[localStyles.shiftChipText, !selectedShiftId && localStyles.shiftChipTextActive]}>
                      Default Company Shift
                    </Text>
                  </Pressable>
                  {shifts.map(s => (
                    <Pressable
                      key={s.id}
                      accessibilityRole="button"
                      onPress={() => setSelectedShiftId(s.id)}
                      style={[
                        localStyles.shiftChip,
                        selectedShiftId === s.id && localStyles.shiftChipActive,
                      ]}
                    >
                      <Text style={[localStyles.shiftChipText, selectedShiftId === s.id && localStyles.shiftChipTextActive]}>
                        {s.name} ({s.startTime}–{s.endTime})
                      </Text>
                    </Pressable>
                  ))}
                </ScrollView>
              </View>

              {/* Submit Buttons */}
              <View style={localStyles.modalActionsRow}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setAddModalOpen(false)}
                  style={localStyles.secondaryModalBtn}
                >
                  <Text style={localStyles.secondaryModalBtnText}>Cancel</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void handleAddEmployee()}
                  disabled={addSubmitting}
                  style={localStyles.primaryModalBtn}
                >
                  {addSubmitting ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <Text style={localStyles.primaryModalBtnText}>Save Employee</Text>
                  )}
                </Pressable>
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

const localStyles = StyleSheet.create({
  container: {
    padding: 16,
    gap: 16,
    paddingBottom: 40,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  backButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
    paddingHorizontal: 8,
    borderRadius: 8,
    backgroundColor: '#EEF2F6',
  },
  backText: {
    color: palette.primary,
    fontWeight: '600',
    fontSize: 13,
    marginLeft: 4,
  },
  title: {
    fontSize: 22,
    fontWeight: '800',
    color: palette.primary,
    letterSpacing: -0.5,
  },
  subtitle: {
    fontSize: 12,
    color: palette.muted,
    marginTop: 2,
    lineHeight: 16,
  },
  refreshButton: {
    padding: 8,
    borderRadius: 8,
    backgroundColor: '#EEF2F6',
  },
  errorCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 10,
    padding: 12,
  },
  errorText: {
    color: '#DC2626',
    fontSize: 13,
    flex: 1,
  },
  successCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#DCFCE7',
    borderWidth: 1,
    borderColor: '#BBF7D0',
    borderRadius: 10,
    padding: 12,
  },
  successText: {
    color: '#166534',
    fontSize: 13,
    flex: 1,
  },
  addEmpBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: palette.primary,
    borderRadius: 12,
    paddingVertical: 13,
    shadowColor: palette.primary,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 4,
    elevation: 3,
  },
  addEmpBtnText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 14,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    color: palette.ink,
  },
  deptScroll: {
    gap: 6,
    paddingVertical: 2,
  },
  filterPill: {
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 20,
    backgroundColor: '#EEF2F6',
  },
  activeFilterPill: {
    backgroundColor: palette.primary,
  },
  filterPillText: {
    fontSize: 12,
    fontWeight: '600',
    color: palette.muted,
  },
  activeFilterPillText: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  loadingContainer: {
    padding: 40,
    alignItems: 'center',
    gap: 12,
  },
  loadingText: {
    fontSize: 13,
    color: palette.muted,
  },
  emptyCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 24,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  emptyText: {
    fontSize: 13,
    color: palette.muted,
    textAlign: 'center',
  },
  empCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
    gap: 10,
  },
  empHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  avatarCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#102B55',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '800',
  },
  empName: {
    fontSize: 15,
    fontWeight: '800',
    color: palette.ink,
  },
  ownerBadge: {
    backgroundColor: '#FEF3C7',
    borderRadius: 4,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  ownerBadgeText: {
    color: '#92400E',
    fontSize: 9,
    fontWeight: '800',
  },
  empCode: {
    fontSize: 12,
    color: palette.muted,
    marginTop: 1,
  },
  empDeptOffice: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 1,
  },
  statusPill: {
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  statusPillText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  empActionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    borderTopWidth: 1,
    borderColor: '#F1F5F9',
    paddingTop: 8,
    gap: 12,
  },
  iconActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 4,
    paddingHorizontal: 6,
  },
  iconActionText: {
    fontSize: 12,
    fontWeight: '600',
    color: palette.primary,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    maxHeight: '90%',
    gap: 14,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: palette.primary,
  },
  modalSubtitle: {
    fontSize: 12,
    color: palette.muted,
    marginTop: 2,
  },
  closeModalBtn: {
    padding: 4,
  },
  detailBox: {
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    padding: 12,
    gap: 8,
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 3,
  },
  detailLabel: {
    fontSize: 12,
    color: palette.muted,
    fontWeight: '500',
  },
  detailValue: {
    fontSize: 12,
    color: palette.ink,
    fontWeight: '700',
  },
  adminSectionBox: {
    borderTopWidth: 1,
    borderColor: '#E2E8F0',
    paddingTop: 12,
    gap: 8,
  },
  adminSectionTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: palette.muted,
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },
  adminBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 8,
    backgroundColor: '#EEF2F6',
  },
  adminBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: palette.primary,
  },
  closeBottomBtn: {
    paddingVertical: 12,
    alignItems: 'center',
    borderRadius: 10,
    backgroundColor: '#EEF2F6',
    marginTop: 4,
  },
  closeBottomBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: palette.primary,
  },
  formRow: {
    flexDirection: 'row',
    gap: 10,
  },
  formGroup: {
    gap: 4,
  },
  formLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: palette.ink,
  },
  textInput: {
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13,
    color: palette.ink,
    backgroundColor: '#FFFFFF',
  },
  modalActionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginTop: 8,
    paddingBottom: 16,
  },
  secondaryModalBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 10,
    backgroundColor: '#EEF2F6',
    alignItems: 'center',
  },
  secondaryModalBtnText: {
    fontSize: 14,
    fontWeight: '600',
    color: palette.primary,
  },
  primaryModalBtn: {
    flex: 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    borderRadius: 10,
    backgroundColor: palette.primary,
  },
  primaryModalBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  shiftChip: {
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
  },
  shiftChipActive: {
    borderColor: palette.primary,
    backgroundColor: '#ECFDF5',
  },
  shiftChipText: {
    fontSize: 12,
    fontWeight: '500',
    color: palette.ink,
  },
  shiftChipTextActive: {
    color: palette.primary,
    fontWeight: '700',
  },
});
