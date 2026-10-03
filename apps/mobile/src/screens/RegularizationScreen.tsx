import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import type { AttendanceRegularization, RegularizationType, Session } from '@upasthiq/contracts';
import { api } from '../api';
import { palette } from '../ui';

interface RegularizationScreenProps {
  session: Session;
  onError: (e: unknown) => Promise<void>;
  onBack?: () => void;
}

const REG_TYPES: { id: RegularizationType; label: string; icon: string }[] = [
  { id: 'missed_punch_in', label: 'Missed Punch In', icon: 'log-in-outline' },
  { id: 'missed_punch_out', label: 'Missed Punch Out', icon: 'log-out-outline' },
  { id: 'geofence_exception', label: 'GPS / Geofence Exception', icon: 'location-outline' },
  { id: 'on_duty', label: 'Outdoor / Field Duty', icon: 'briefcase-outline' },
];

export function RegularizationScreen({ session, onError, onBack }: RegularizationScreenProps) {
  const currentRole = session.user.role;
  const isApprover = ['owner', 'hr', 'manager'].includes(currentRole);
  const isEmployee = Boolean(session.user.employeeId);

  // Active Tab: 'my_requests' | 'approvals'
  const [tab, setTab] = useState<'my_requests' | 'approvals'>(
    isEmployee ? 'my_requests' : 'approvals'
  );

  // Data
  const [myRequests, setMyRequests] = useState<AttendanceRegularization[]>([]);
  const [teamRequests, setTeamRequests] = useState<AttendanceRegularization[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [successNotice, setSuccessNotice] = useState('');

  // Approvals filter
  const [filter, setFilter] = useState<'pending' | 'all'>('pending');

  // Request Modal State
  const [modalOpen, setModalOpen] = useState(false);
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [type, setType] = useState<RegularizationType>('missed_punch_in');
  const [requestedIn, setRequestedIn] = useState('09:00');
  const [requestedOut, setRequestedOut] = useState('18:00');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  // Reject Modal State
  const [rejectTarget, setRejectTarget] = useState<AttendanceRegularization | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [rejectSubmitting, setRejectSubmitting] = useState(false);
  const [rejectError, setRejectError] = useState('');

  // Action busy state
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);

  async function loadData(isRefresh = false) {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError('');

    try {
      const promises: Promise<unknown>[] = [];

      // Fetch my requests if employee
      if (isEmployee) {
        promises.push(
          api<{ items: AttendanceRegularization[] }>('/attendance/regularize')
            .then(res => setMyRequests(res.items || []))
            .catch(() => setMyRequests([]))
        );
      }

      // Fetch team requests if manager/approver
      if (isApprover) {
        promises.push(
          api<{ items: AttendanceRegularization[] }>('/attendance/regularize')
            .then(res => {
              const allReqs = res.items || [];
              if (isEmployee) {
                // Team requests are requests not from self
                setTeamRequests(allReqs.filter(r => r.employeeId !== session.user.employeeId));
              } else {
                setTeamRequests(allReqs);
              }
            })
            .catch(() => setTeamRequests([]))
        );
      }

      await Promise.all(promises);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load regularization requests';
      setError(msg);
      await onError(err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  useEffect(() => {
    void loadData();
  }, [session.user.employeeId, session.user.role]);

  // Handle Submit New Request
  async function handleSubmitRequest() {
    setFormError('');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      setFormError('Please enter a valid date in YYYY-MM-DD format.');
      return;
    }
    if (type === 'missed_punch_in' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(requestedIn)) {
      setFormError('Please enter punch in time as HH:mm (e.g. 09:15).');
      return;
    }
    if (type === 'missed_punch_out' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(requestedOut)) {
      setFormError('Please enter punch out time as HH:mm (e.g. 18:30).');
      return;
    }
    if (reason.trim().length < 3) {
      setFormError('Please provide a reason (at least 3 characters).');
      return;
    }

    setSubmitting(true);
    try {
      await api('/attendance/regularize', {
        method: 'POST',
        body: {
          date,
          type,
          requestedIn: type === 'missed_punch_out' ? undefined : requestedIn,
          requestedOut: type === 'missed_punch_in' ? undefined : requestedOut,
          reason: reason.trim(),
        },
      });

      setModalOpen(false);
      setReason('');
      setSuccessNotice(`Attendance correction request submitted for ${date}.`);
      await loadData(true);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to submit request');
    } finally {
      setSubmitting(false);
    }
  }

  // Handle Cancel Request
  async function handleCancelRequest(req: AttendanceRegularization) {
    Alert.alert(
      'Cancel Correction Request',
      `Withdraw your attendance correction request for ${req.date}?`,
      [
        { text: 'No', style: 'cancel' },
        {
          text: 'Yes, Cancel',
          style: 'destructive',
          onPress: async () => {
            setActionBusyId(req.id);
            setError('');
            try {
              await api(`/attendance/regularize/${req.id}/cancel`, { method: 'POST', body: {} });
              setSuccessNotice(`Correction request for ${req.date} cancelled.`);
              await loadData(true);
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Failed to cancel request');
            } finally {
              setActionBusyId(null);
            }
          },
        },
      ]
    );
  }

  // Handle Approve Request
  async function handleApproveRequest(req: AttendanceRegularization) {
    const empName = req.employee ? `${req.employee.firstName} ${req.employee.lastName}` : 'Employee';
    Alert.alert(
      'Approve Correction',
      `Approve attendance correction for ${empName} on ${req.date}? Attendance hours will be automatically recalculated.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Approve',
          style: 'default',
          onPress: async () => {
            setActionBusyId(req.id);
            setError('');
            try {
              await api(`/attendance/regularize/${req.id}/decide`, {
                method: 'POST',
                body: { decision: 'approve', reason: 'Approved by Manager' },
              });
              setSuccessNotice(`Attendance correction for ${empName} approved.`);
              await loadData(true);
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Failed to approve request');
            } finally {
              setActionBusyId(null);
            }
          },
        },
      ]
    );
  }

  // Handle Reject Submit
  async function handleRejectSubmit() {
    if (!rejectTarget) return;
    if (!rejectReason.trim()) {
      setRejectError('Please enter a justification for rejection.');
      return;
    }

    setRejectSubmitting(true);
    setRejectError('');
    try {
      await api(`/attendance/regularize/${rejectTarget.id}/decide`, {
        method: 'POST',
        body: { decision: 'reject', reason: rejectReason.trim() },
      });
      const empName = rejectTarget.employee
        ? `${rejectTarget.employee.firstName} ${rejectTarget.employee.lastName}`
        : 'Employee';
      setSuccessNotice(`Attendance correction for ${empName} rejected.`);
      setRejectTarget(null);
      setRejectReason('');
      await loadData(true);
    } catch (err) {
      setRejectError(err instanceof Error ? err.message : 'Failed to reject request');
    } finally {
      setRejectSubmitting(false);
    }
  }

  const pendingApprovalsCount = teamRequests.filter(r => r.status === 'pending').length;
  const displayedApprovals =
    filter === 'pending'
      ? teamRequests.filter(r => r.status === 'pending')
      : teamRequests;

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
          <Text style={localStyles.title}>Attendance Requests</Text>
          <Text style={localStyles.subtitle}>
            {isApprover
              ? 'Request punch corrections and review team regularization requests.'
              : 'Request corrections for missed punches, geofence, or outdoor duties.'}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          onPress={() => void loadData(true)}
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

      {/* Tabs */}
      <View style={localStyles.tabBar}>
        {isEmployee && (
          <Pressable
            accessibilityRole="tab"
            onPress={() => setTab('my_requests')}
            style={[localStyles.tabItem, tab === 'my_requests' && localStyles.activeTabItem]}
          >
            <Ionicons
              name={tab === 'my_requests' ? 'document-text' : 'document-text-outline'}
              size={18}
              color={tab === 'my_requests' ? palette.primary : palette.muted}
            />
            <Text style={[localStyles.tabItemText, tab === 'my_requests' && localStyles.activeTabItemText]}>
              My Requests
            </Text>
          </Pressable>
        )}

        {isApprover && (
          <Pressable
            accessibilityRole="tab"
            onPress={() => setTab('approvals')}
            style={[localStyles.tabItem, tab === 'approvals' && localStyles.activeTabItem]}
          >
            <Ionicons
              name={tab === 'approvals' ? 'checkbox' : 'checkbox-outline'}
              size={18}
              color={tab === 'approvals' ? palette.primary : palette.muted}
            />
            <Text style={[localStyles.tabItemText, tab === 'approvals' && localStyles.activeTabItemText]}>
              Review Queue
            </Text>
            {pendingApprovalsCount > 0 && (
              <View style={localStyles.badge}>
                <Text style={localStyles.badgeText}>{pendingApprovalsCount}</Text>
              </View>
            )}
          </Pressable>
        )}
      </View>

      {/* Loading Indicator */}
      {loading && !refreshing ? (
        <View style={localStyles.loadingContainer}>
          <ActivityIndicator size="large" color={palette.primary} />
          <Text style={localStyles.loadingText}>Loading attendance requests…</Text>
        </View>
      ) : null}

      {/* Tab 1: My Requests */}
      {!loading && tab === 'my_requests' && (
        <View style={{ gap: 16 }}>
          {/* Quick Apply Button */}
          {isEmployee && (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setFormError('');
                setModalOpen(true);
              }}
              style={localStyles.applyButton}
            >
              <Ionicons name="add-circle" size={20} color="#FFFFFF" />
              <Text style={localStyles.applyButtonText}>Request Attendance Correction</Text>
            </Pressable>
          )}

          {/* List of My Requests */}
          <View style={{ gap: 10 }}>
            <Text style={localStyles.sectionHeading}>My Regularization History</Text>
            {myRequests.length === 0 ? (
              <View style={localStyles.emptyCard}>
                <Ionicons name="document-text-outline" size={32} color={palette.muted} />
                <Text style={localStyles.emptyText}>
                  You have not submitted any attendance correction requests.
                </Text>
              </View>
            ) : (
              myRequests.map(req => {
                const isPending = req.status === 'pending';
                const isApproved = req.status === 'approved';
                const isRejected = req.status === 'rejected';

                let statusBg = '#F1F5F9';
                let statusColor = '#475569';
                if (isPending) {
                  statusBg = '#FEF3C7';
                  statusColor = '#92400E';
                } else if (isApproved) {
                  statusBg = '#DCFCE7';
                  statusColor = '#166534';
                } else if (isRejected) {
                  statusBg = '#FEE2E2';
                  statusColor = '#991B1B';
                }

                const typeLabel = REG_TYPES.find(t => t.id === req.type)?.label || req.type;

                return (
                  <View key={req.id} style={localStyles.card}>
                    <View style={localStyles.cardHeaderRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={localStyles.cardDate}>{req.date}</Text>
                        <Text style={localStyles.cardType}>{typeLabel}</Text>
                      </View>
                      <View style={[localStyles.statusBadge, { backgroundColor: statusBg }]}>
                        <Text style={[localStyles.statusBadgeText, { color: statusColor }]}>
                          {req.status.toUpperCase()}
                        </Text>
                      </View>
                    </View>

                    {/* Times info */}
                    <View style={localStyles.timesBox}>
                      {req.requestedIn ? (
                        <Text style={localStyles.timeItem}>
                          <Text style={{ fontWeight: '700' }}>In Time: </Text>
                          {req.requestedIn}
                        </Text>
                      ) : null}
                      {req.requestedOut ? (
                        <Text style={localStyles.timeItem}>
                          <Text style={{ fontWeight: '700' }}>Out Time: </Text>
                          {req.requestedOut}
                        </Text>
                      ) : null}
                    </View>

                    <Text style={localStyles.cardReason}>"{req.reason}"</Text>

                    {req.decisionReason ? (
                      <View style={localStyles.decisionBox}>
                        <Text style={localStyles.decisionLabel}>Manager Note:</Text>
                        <Text style={localStyles.decisionText}>{req.decisionReason}</Text>
                      </View>
                    ) : null}

                    {isPending && (
                      <View style={localStyles.cardFooterRow}>
                        <Pressable
                          accessibilityRole="button"
                          onPress={() => void handleCancelRequest(req)}
                          disabled={actionBusyId === req.id}
                          style={localStyles.cancelBtn}
                        >
                          {actionBusyId === req.id ? (
                            <ActivityIndicator size="small" color="#DC2626" />
                          ) : (
                            <>
                              <Ionicons name="close-circle-outline" size={16} color="#DC2626" />
                              <Text style={localStyles.cancelBtnText}>Withdraw Request</Text>
                            </>
                          )}
                        </Pressable>
                      </View>
                    )}
                  </View>
                );
              })
            )}
          </View>
        </View>
      )}

      {/* Tab 2: Team Approvals */}
      {!loading && tab === 'approvals' && isApprover && (
        <View style={{ gap: 14 }}>
          {/* Subfilter */}
          <View style={localStyles.subFilterRow}>
            <Pressable
              accessibilityRole="button"
              onPress={() => setFilter('pending')}
              style={[localStyles.subFilterPill, filter === 'pending' && localStyles.activeSubFilterPill]}
            >
              <Text
                style={[
                  localStyles.subFilterText,
                  filter === 'pending' && localStyles.activeSubFilterText,
                ]}
              >
                Pending Review ({pendingApprovalsCount})
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => setFilter('all')}
              style={[localStyles.subFilterPill, filter === 'all' && localStyles.activeSubFilterPill]}
            >
              <Text
                style={[
                  localStyles.subFilterText,
                  filter === 'all' && localStyles.activeSubFilterText,
                ]}
              >
                All Records ({teamRequests.length})
              </Text>
            </Pressable>
          </View>

          {/* List of Requests */}
          {displayedApprovals.length === 0 ? (
            <View style={localStyles.emptyCard}>
              <Ionicons name="checkmark-done-circle-outline" size={32} color="#16A34A" />
              <Text style={localStyles.emptyText}>
                {filter === 'pending'
                  ? 'All regularization requests have been reviewed!'
                  : 'No regularization records found.'}
              </Text>
            </View>
          ) : (
            displayedApprovals.map(req => {
              const isPending = req.status === 'pending';
              const empName = req.employee
                ? `${req.employee.firstName} ${req.employee.lastName}`
                : 'Employee';
              const typeLabel = REG_TYPES.find(t => t.id === req.type)?.label || req.type;

              let statusBg = '#F1F5F9';
              let statusColor = '#475569';
              if (req.status === 'pending') {
                statusBg = '#FEF3C7';
                statusColor = '#92400E';
              } else if (req.status === 'approved') {
                statusBg = '#DCFCE7';
                statusColor = '#166534';
              } else if (req.status === 'rejected') {
                statusBg = '#FEE2E2';
                statusColor = '#991B1B';
              }

              return (
                <View key={req.id} style={localStyles.card}>
                  <View style={localStyles.cardHeaderRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={localStyles.empNameTitle}>{empName}</Text>
                      <Text style={localStyles.empSubTitle}>
                        {req.employee?.employeeCode ? `${req.employee.employeeCode} · ` : ''}
                        {req.employee?.department ?? ''}
                      </Text>
                    </View>
                    <View style={[localStyles.statusBadge, { backgroundColor: statusBg }]}>
                      <Text style={[localStyles.statusBadgeText, { color: statusColor }]}>
                        {req.status.toUpperCase()}
                      </Text>
                    </View>
                  </View>

                  <View style={localStyles.timesBox}>
                    <Text style={localStyles.timeItem}>
                      <Text style={{ fontWeight: '700' }}>Date: </Text>
                      {req.date} ({typeLabel})
                    </Text>
                    {req.requestedIn && (
                      <Text style={localStyles.timeItem}>
                        <Text style={{ fontWeight: '700' }}>Requested In: </Text>
                        {req.requestedIn}
                      </Text>
                    )}
                    {req.requestedOut && (
                      <Text style={localStyles.timeItem}>
                        <Text style={{ fontWeight: '700' }}>Requested Out: </Text>
                        {req.requestedOut}
                      </Text>
                    )}
                    <Text style={localStyles.timeItem}>
                      <Text style={{ fontWeight: '700' }}>Reason: </Text>
                      "{req.reason}"
                    </Text>
                  </View>

                  {/* Actions for Pending */}
                  {isPending && (
                    <View style={localStyles.actionBtnRow}>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => void handleApproveRequest(req)}
                        disabled={actionBusyId === req.id}
                        style={[localStyles.actionBtn, localStyles.approveBtn]}
                      >
                        {actionBusyId === req.id ? (
                          <ActivityIndicator size="small" color="#FFFFFF" />
                        ) : (
                          <>
                            <Ionicons name="checkmark" size={16} color="#FFFFFF" />
                            <Text style={localStyles.approveBtnText}>Approve</Text>
                          </>
                        )}
                      </Pressable>

                      <Pressable
                        accessibilityRole="button"
                        onPress={() => {
                          setRejectTarget(req);
                          setRejectReason('');
                          setRejectError('');
                        }}
                        disabled={actionBusyId === req.id}
                        style={[localStyles.actionBtn, localStyles.declineBtn]}
                      >
                        <Ionicons name="close" size={16} color="#DC2626" />
                        <Text style={localStyles.declineBtnText}>Reject</Text>
                      </Pressable>
                    </View>
                  )}
                </View>
              );
            })
          )}
        </View>
      )}

      {/* Request Correction Modal */}
      <Modal
        visible={modalOpen}
        animationType="slide"
        transparent
        onRequestClose={() => setModalOpen(false)}
      >
        <View style={localStyles.modalOverlay}>
          <View style={localStyles.modalContent}>
            <View style={localStyles.modalHeader}>
              <Text style={localStyles.modalTitle}>Request Attendance Correction</Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => setModalOpen(false)}
                style={localStyles.closeModalBtn}
              >
                <Ionicons name="close" size={20} color={palette.muted} />
              </Pressable>
            </View>

            {formError ? (
              <View style={localStyles.errorCard}>
                <Ionicons name="alert-circle" size={16} color="#DC2626" />
                <Text style={localStyles.errorText}>{formError}</Text>
              </View>
            ) : null}

            <ScrollView contentContainerStyle={{ gap: 14 }}>
              {/* Date Input */}
              <View style={localStyles.formGroup}>
                <Text style={localStyles.formLabel}>Date (YYYY-MM-DD) *</Text>
                <TextInput
                  value={date}
                  onChangeText={setDate}
                  placeholder="YYYY-MM-DD"
                  style={localStyles.textInput}
                />
              </View>

              {/* Correction Type Picker */}
              <View style={localStyles.formGroup}>
                <Text style={localStyles.formLabel}>Correction Type *</Text>
                <View style={localStyles.typeGrid}>
                  {REG_TYPES.map(t => {
                    const isSelected = type === t.id;
                    return (
                      <Pressable
                        key={t.id}
                        accessibilityRole="button"
                        onPress={() => setType(t.id)}
                        style={[localStyles.typeChip, isSelected && localStyles.activeTypeChip]}
                      >
                        <Text
                          style={[
                            localStyles.typeChipText,
                            isSelected && localStyles.activeTypeChipText,
                          ]}
                        >
                          {t.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              {/* Time Inputs */}
              <View style={localStyles.timeInputsRow}>
                {type !== 'missed_punch_out' && (
                  <View style={[localStyles.formGroup, { flex: 1 }]}>
                    <Text style={localStyles.formLabel}>Requested Punch In (HH:mm)</Text>
                    <TextInput
                      value={requestedIn}
                      onChangeText={setRequestedIn}
                      placeholder="09:00"
                      style={localStyles.textInput}
                    />
                  </View>
                )}
                {type !== 'missed_punch_in' && (
                  <View style={[localStyles.formGroup, { flex: 1 }]}>
                    <Text style={localStyles.formLabel}>Requested Punch Out (HH:mm)</Text>
                    <TextInput
                      value={requestedOut}
                      onChangeText={setRequestedOut}
                      placeholder="18:00"
                      style={localStyles.textInput}
                    />
                  </View>
                )}
              </View>

              {/* Reason */}
              <View style={localStyles.formGroup}>
                <Text style={localStyles.formLabel}>Reason / Justification *</Text>
                <TextInput
                  value={reason}
                  onChangeText={setReason}
                  multiline
                  numberOfLines={3}
                  placeholder="Explain why punch was missed or exception occurred"
                  style={[localStyles.textInput, { height: 75, textAlignVertical: 'top' }]}
                />
              </View>

              {/* Submit Button */}
              <View style={localStyles.modalActionsRow}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setModalOpen(false)}
                  style={localStyles.secondaryModalBtn}
                >
                  <Text style={localStyles.secondaryModalBtnText}>Cancel</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void handleSubmitRequest()}
                  disabled={submitting}
                  style={localStyles.primaryModalBtn}
                >
                  {submitting ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <Text style={localStyles.primaryModalBtnText}>Submit Request</Text>
                  )}
                </Pressable>
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Reject Modal */}
      <Modal
        visible={Boolean(rejectTarget)}
        animationType="fade"
        transparent
        onRequestClose={() => setRejectTarget(null)}
      >
        <View style={localStyles.modalOverlay}>
          <View style={localStyles.modalContent}>
            <View style={localStyles.modalHeader}>
              <Text style={localStyles.modalTitle}>Reject Attendance Correction</Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => setRejectTarget(null)}
                style={localStyles.closeModalBtn}
              >
                <Ionicons name="close" size={20} color={palette.muted} />
              </Pressable>
            </View>

            {rejectError ? (
              <View style={localStyles.errorCard}>
                <Ionicons name="alert-circle" size={16} color="#DC2626" />
                <Text style={localStyles.errorText}>{rejectError}</Text>
              </View>
            ) : null}

            <Text style={localStyles.modalInstruction}>
              Please enter the reason for rejecting this correction request.
            </Text>

            <TextInput
              value={rejectReason}
              onChangeText={setRejectReason}
              multiline
              numberOfLines={3}
              placeholder="e.g. Discrepancy with access log verification"
              style={[localStyles.textInput, { height: 80, textAlignVertical: 'top' }]}
            />

            <View style={localStyles.modalActionsRow}>
              <Pressable
                accessibilityRole="button"
                onPress={() => setRejectTarget(null)}
                style={localStyles.secondaryModalBtn}
              >
                <Text style={localStyles.secondaryModalBtnText}>Cancel</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => void handleRejectSubmit()}
                disabled={rejectSubmitting}
                style={[localStyles.primaryModalBtn, { backgroundColor: '#DC2626' }]}
              >
                {rejectSubmitting ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={localStyles.primaryModalBtnText}>Confirm Rejection</Text>
                )}
              </Pressable>
            </View>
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
  tabBar: {
    flexDirection: 'row',
    backgroundColor: '#EEF2F6',
    borderRadius: 12,
    padding: 4,
    gap: 4,
  },
  tabItem: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 9,
    paddingHorizontal: 6,
    borderRadius: 9,
    gap: 6,
  },
  activeTabItem: {
    backgroundColor: '#FFFFFF',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 2,
    elevation: 2,
  },
  tabItemText: {
    fontSize: 12,
    fontWeight: '600',
    color: palette.muted,
  },
  activeTabItemText: {
    color: palette.primary,
    fontWeight: '700',
  },
  badge: {
    backgroundColor: '#DC2626',
    borderRadius: 10,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  badgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '800',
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
  applyButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: palette.primary,
    borderRadius: 12,
    paddingVertical: 14,
    shadowColor: palette.primary,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 4,
    elevation: 3,
  },
  applyButtonText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 14,
  },
  sectionHeading: {
    fontSize: 16,
    fontWeight: '700',
    color: palette.ink,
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
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
    gap: 10,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  cardDate: {
    fontSize: 15,
    fontWeight: '800',
    color: palette.ink,
  },
  cardType: {
    fontSize: 12,
    color: palette.muted,
    marginTop: 1,
  },
  empNameTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: palette.ink,
  },
  empSubTitle: {
    fontSize: 12,
    color: palette.muted,
    marginTop: 1,
  },
  statusBadge: {
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  statusBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  timesBox: {
    backgroundColor: '#F8FAFC',
    borderRadius: 8,
    padding: 10,
    gap: 4,
  },
  timeItem: {
    fontSize: 12,
    color: '#1E293B',
    lineHeight: 18,
  },
  cardReason: {
    fontSize: 12,
    color: '#334155',
    fontStyle: 'italic',
  },
  decisionBox: {
    backgroundColor: '#EFF6FF',
    borderRadius: 8,
    padding: 8,
    borderLeftWidth: 3,
    borderColor: '#3B82F6',
  },
  decisionLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#1E40AF',
  },
  decisionText: {
    fontSize: 12,
    color: '#1E3A8A',
    marginTop: 2,
  },
  cardFooterRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    borderTopWidth: 1,
    borderColor: '#F1F5F9',
    paddingTop: 8,
  },
  cancelBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 4,
    paddingHorizontal: 8,
  },
  cancelBtnText: {
    fontSize: 12,
    color: '#DC2626',
    fontWeight: '600',
  },
  subFilterRow: {
    flexDirection: 'row',
    gap: 8,
  },
  subFilterPill: {
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 20,
    backgroundColor: '#EEF2F6',
  },
  activeSubFilterPill: {
    backgroundColor: palette.primary,
  },
  subFilterText: {
    fontSize: 12,
    color: palette.muted,
    fontWeight: '600',
  },
  activeSubFilterText: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  actionBtnRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  actionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: 8,
    paddingVertical: 10,
  },
  approveBtn: {
    backgroundColor: '#16A34A',
  },
  approveBtnText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 13,
  },
  declineBtn: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  declineBtnText: {
    color: '#DC2626',
    fontWeight: '700',
    fontSize: 13,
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
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: palette.primary,
  },
  closeModalBtn: {
    padding: 4,
  },
  modalInstruction: {
    fontSize: 13,
    color: palette.muted,
    lineHeight: 18,
  },
  formGroup: {
    gap: 6,
  },
  formLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: palette.ink,
  },
  typeGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  typeChip: {
    paddingVertical: 7,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
  },
  activeTypeChip: {
    backgroundColor: '#DCFCE7',
    borderColor: '#16A34A',
  },
  typeChipText: {
    fontSize: 11,
    fontWeight: '600',
    color: palette.muted,
  },
  activeTypeChipText: {
    color: '#166534',
    fontWeight: '700',
  },
  timeInputsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  textInput: {
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    color: palette.ink,
    backgroundColor: '#FFFFFF',
  },
  modalActionsRow: {
    flexDirection: 'row',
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
});
