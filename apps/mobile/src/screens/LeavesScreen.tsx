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
import type {
  CompanyHoliday,
  LeaveBalanceSummary,
  LeaveRequest,
  LeaveRosterItem,
  LeaveType,
  Session,
} from '@upasthiq/contracts';
import { api, getCached } from '../api';
import { palette } from '../ui';

interface LeavesScreenProps {
  session: Session;
  onError: (e: unknown) => Promise<void>;
  onBack?: () => void;
}

export function LeavesScreen({ session, onError, onBack }: LeavesScreenProps) {
  const currentRole = session.user.role;
  const isAdmin = ['owner', 'hr'].includes(currentRole);
  const isApprover = ['owner', 'hr', 'manager'].includes(currentRole);
  const isEmployee = Boolean(session.user.employeeId);

  // Active Segment Tab
  const [tab, setTab] = useState<'my_leaves' | 'approvals' | 'roster' | 'holidays'>(
    isEmployee ? 'my_leaves' : isApprover ? 'approvals' : isAdmin ? 'roster' : 'holidays'
  );

  const cachedBalances = getCached<{ items: LeaveBalanceSummary[] }>('/leaves/balances')?.items;
  const cachedTypes = getCached<{ items: LeaveType[] }>('/leaves/types')?.items;
  const cachedMyRequests = getCached<{ items: LeaveRequest[] }>('/leaves/requests/mine')?.items;
  const cachedTeamRequests = getCached<{ items: LeaveRequest[] }>('/leaves/requests')?.items;
  const cachedRoster = getCached<{ items: LeaveRosterItem[] }>('/leaves/roster')?.items;
  const cachedHolidays = getCached<{ items: CompanyHoliday[] }>('/holidays')?.items;

  const hasCachedLeaves = Boolean(cachedBalances || cachedTypes || cachedMyRequests || cachedTeamRequests);

  // Core Data
  const [balances, setBalances] = useState<LeaveBalanceSummary[]>(() => cachedBalances ?? []);
  const [leaveTypes, setLeaveTypes] = useState<LeaveType[]>(() => cachedTypes ?? []);
  const [myRequests, setMyRequests] = useState<LeaveRequest[]>(() => cachedMyRequests ?? []);
  const [teamRequests, setTeamRequests] = useState<LeaveRequest[]>(() => cachedTeamRequests ?? []);
  const [roster, setRoster] = useState<LeaveRosterItem[]>(() => cachedRoster ?? []);
  const [rosterSearch, setRosterSearch] = useState('');
  const [holidays, setHolidays] = useState<CompanyHoliday[]>(() => cachedHolidays ?? []);
  const [loading, setLoading] = useState(!hasCachedLeaves);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [successNotice, setSuccessNotice] = useState('');

  // Balance Adjustment Modal State
  const [adjustTarget, setAdjustTarget] = useState<LeaveRosterItem | null>(null);
  const [adjustTypeId, setAdjustTypeId] = useState('');
  const [adjustDays, setAdjustDays] = useState('1');
  const [adjustType, setAdjustType] = useState<'credit' | 'debit'>('credit');
  const [adjustReason, setAdjustReason] = useState('');
  const [adjustSubmitting, setAdjustSubmitting] = useState(false);
  const [adjustError, setAdjustError] = useState('');

  // Apply Leave Modal State
  const [applyModalOpen, setApplyModalOpen] = useState(false);
  const [selectedTypeId, setSelectedTypeId] = useState(() => cachedTypes?.[0]?.id ?? '');
  const [dayType, setDayType] = useState<'full' | 'first_half' | 'second_half'>('full');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [applyError, setApplyError] = useState('');

  // Rejection Modal State
  const [declineTarget, setDeclineTarget] = useState<LeaveRequest | null>(null);
  const [declineReason, setDeclineReason] = useState('');
  const [declineSubmitting, setDeclineSubmitting] = useState(false);
  const [declineError, setDeclineError] = useState('');

  // Approvals filter
  const [approvalFilter, setApprovalFilter] = useState<'pending' | 'all'>('pending');
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);

  async function loadData(isRefresh = false) {
    if (isRefresh) setRefreshing(true);
    else if (!hasCachedLeaves && balances.length === 0 && myRequests.length === 0) setLoading(true);
    setError('');

    const todayStr = new Date().toISOString().slice(0, 10);
    if (!startDate) setStartDate(todayStr);
    if (!endDate) setEndDate(todayStr);

    try {
      const promises: Promise<unknown>[] = [
        api<{ items: LeaveType[] }>('/leaves/types')
          .then(res => {
            const types = res.items || [];
            setLeaveTypes(types);
            if (types.length > 0 && !selectedTypeId) {
              setSelectedTypeId(types[0].id);
            }
          })
          .catch(() => setLeaveTypes([])),

        api<{ items: CompanyHoliday[] }>('/holidays')
          .then(res => setHolidays(res.items || []))
          .catch(() => setHolidays([])),
      ];

      if (isEmployee) {
        promises.push(
          api<{ balances: LeaveBalanceSummary[] }>('/leaves/balances')
            .then(res => setBalances(res.balances || []))
            .catch(() => setBalances([])),

          api<{ items: LeaveRequest[] }>('/leaves/requests')
            .then(res => setMyRequests(res.items || []))
            .catch(() => setMyRequests([]))
        );
      }

      if (isApprover) {
        promises.push(
          api<{ items: LeaveRequest[] }>('/leaves/requests')
            .then(res => {
              const allReqs = res.items || [];
              if (isEmployee) {
                // For managers, team requests are from other employees
                setTeamRequests(allReqs.filter(r => r.employeeId !== session.user.employeeId));
              } else {
                setTeamRequests(allReqs);
              }
            })
            .catch(() => setTeamRequests([]))
        );
      }

      if (isAdmin) {
        promises.push(
          api<{ roster: LeaveRosterItem[] }>('/leaves/balances?all=true')
            .then(res => setRoster(res.roster || []))
            .catch(() => setRoster([]))
        );
      }

      await Promise.all(promises);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load leave data';
      setError(msg);
      await onError(err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  // Handle Admin Balance Adjustment Submit
  async function handleAdjustSubmit() {
    if (!adjustTarget) return;
    if (!adjustTypeId) {
      setAdjustError('Please select a leave type to adjust.');
      return;
    }
    const daysNum = parseFloat(adjustDays);
    if (isNaN(daysNum) || daysNum <= 0) {
      setAdjustError('Please enter a valid number of days (> 0).');
      return;
    }
    if (!adjustReason.trim()) {
      setAdjustError('Please provide a reason for adjusting leave balance.');
      return;
    }

    setAdjustSubmitting(true);
    setAdjustError('');
    try {
      const finalDelta = adjustType === 'credit' ? Math.abs(daysNum) : -Math.abs(daysNum);
      await api('/leaves/adjust', {
        method: 'POST',
        body: {
          employeeId: adjustTarget.employee.id,
          leaveTypeId: adjustTypeId,
          adjustment: finalDelta,
          reason: adjustReason.trim(),
        },
      });
      setSuccessNotice(`Leave balance adjusted for ${adjustTarget.employee.firstName} ${adjustTarget.employee.lastName}.`);
      setAdjustTarget(null);
      setAdjustReason('');
      setAdjustDays('1');
      await loadData(true);
    } catch (err) {
      setAdjustError(err instanceof Error ? err.message : 'Failed to adjust balance');
    } finally {
      setAdjustSubmitting(false);
    }
  }

  useEffect(() => {
    void loadData();
  }, [session.user.employeeId, session.user.role]);

  // Calculated Days
  let calculatedDays = 0;
  if (startDate && endDate && startDate <= endDate) {
    if (dayType !== 'full' && startDate === endDate) {
      calculatedDays = 0.5;
    } else {
      const s = Date.parse(`${startDate}T00:00:00.000Z`);
      const e = Date.parse(`${endDate}T00:00:00.000Z`);
      calculatedDays = Math.round((e - s) / (24 * 3600 * 1000)) + 1;
    }
  }

  // Handle Apply Leave Submit
  async function handleApplyLeave() {
    setApplyError('');
    if (!selectedTypeId) {
      setApplyError('Please select a leave category.');
      return;
    }
    if (!startDate || !endDate) {
      setApplyError('Please enter both start and end dates.');
      return;
    }
    if (startDate > endDate) {
      setApplyError('End date must be on or after start date.');
      return;
    }
    if (dayType !== 'full' && startDate !== endDate) {
      setApplyError('Half-day leaves can only be applied for a single day.');
      return;
    }
    if (reason.trim().length < 3) {
      setApplyError('Please provide a reason (at least 3 characters).');
      return;
    }

    setSubmitting(true);
    try {
      await api('/leaves/apply', {
        method: 'POST',
        body: {
          leaveTypeId: selectedTypeId,
          startDate,
          endDate,
          dayType,
          reason: reason.trim(),
        },
      });

      setApplyModalOpen(false);
      setReason('');
      setDayType('full');
      setSuccessNotice(`Leave application for ${calculatedDays} day(s) submitted successfully.`);
      await loadData(true);
    } catch (err) {
      setApplyError(err instanceof Error ? err.message : 'Unable to apply for leave');
    } finally {
      setSubmitting(false);
    }
  }

  // Handle Cancel Leave
  async function handleCancelLeave(req: LeaveRequest) {
    Alert.alert(
      'Cancel Leave Request',
      `Are you sure you want to withdraw your ${req.requestedDays} day(s) leave request? Reserved days will be refunded.`,
      [
        { text: 'No', style: 'cancel' },
        {
          text: 'Yes, Cancel',
          style: 'destructive',
          onPress: async () => {
            setActionBusyId(req.id);
            setError('');
            try {
              await api(`/leaves/requests/${req.id}/cancel`, { method: 'POST', body: {} });
              setSuccessNotice('Leave request withdrawn. Reserved quota refunded.');
              await loadData(true);
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Unable to cancel leave');
            } finally {
              setActionBusyId(null);
            }
          },
        },
      ]
    );
  }

  // Handle Approve Leave
  async function handleApproveLeave(req: LeaveRequest) {
    const empName = req.employee ? `${req.employee.firstName} ${req.employee.lastName}` : 'Employee';
    Alert.alert(
      'Approve Leave Request',
      `Approve ${req.requestedDays} day(s) leave for ${empName} (${req.startDate} to ${req.endDate})?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Approve',
          style: 'default',
          onPress: async () => {
            setActionBusyId(req.id);
            setError('');
            try {
              await api(`/leaves/requests/${req.id}/decide`, {
                method: 'POST',
                body: { decision: 'approve', reason: 'Approved by Administrator' },
              });
              setSuccessNotice(`Leave request for ${empName} approved.`);
              await loadData(true);
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Unable to approve leave');
            } finally {
              setActionBusyId(null);
            }
          },
        },
      ]
    );
  }

  // Handle Decline Leave Submit
  async function handleDeclineSubmit() {
    if (!declineTarget) return;
    if (!declineReason.trim()) {
      setDeclineError('Please enter a reason for declining.');
      return;
    }

    setDeclineSubmitting(true);
    setDeclineError('');
    try {
      await api(`/leaves/requests/${declineTarget.id}/decide`, {
        method: 'POST',
        body: { decision: 'reject', reason: declineReason.trim() },
      });
      const empName = declineTarget.employee
        ? `${declineTarget.employee.firstName} ${declineTarget.employee.lastName}`
        : 'Employee';
      setSuccessNotice(`Leave request for ${empName} declined.`);
      setDeclineTarget(null);
      setDeclineReason('');
      await loadData(true);
    } catch (err) {
      setDeclineError(err instanceof Error ? err.message : 'Failed to decline leave');
    } finally {
      setDeclineSubmitting(false);
    }
  }

  const pendingApprovalsCount = teamRequests.filter(r => r.status === 'pending').length;
  const displayedApprovals =
    approvalFilter === 'pending'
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
          <Text style={localStyles.title}>Leave Management</Text>
          <Text style={localStyles.subtitle}>
            {isApprover
              ? 'Apply for leaves, track balances, and review team requests.'
              : 'Apply for leaves, track balances, and view company holidays.'}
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
            onPress={() => setTab('my_leaves')}
            style={[localStyles.tabItem, tab === 'my_leaves' && localStyles.activeTabItem]}
          >
            <Ionicons
              name={tab === 'my_leaves' ? 'calendar' : 'calendar-outline'}
              size={18}
              color={tab === 'my_leaves' ? palette.primary : palette.muted}
            />
            <Text style={[localStyles.tabItemText, tab === 'my_leaves' && localStyles.activeTabItemText]}>
              My Leaves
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
              name={tab === 'approvals' ? 'checkmark-done-circle' : 'checkmark-done-circle-outline'}
              size={18}
              color={tab === 'approvals' ? palette.primary : palette.muted}
            />
            <Text style={[localStyles.tabItemText, tab === 'approvals' && localStyles.activeTabItemText]}>
              Team Approvals
            </Text>
            {pendingApprovalsCount > 0 && (
              <View style={localStyles.badge}>
                <Text style={localStyles.badgeText}>{pendingApprovalsCount}</Text>
              </View>
            )}
          </Pressable>
        )}

        {isAdmin && (
          <Pressable
            accessibilityRole="tab"
            onPress={() => setTab('roster')}
            style={[localStyles.tabItem, tab === 'roster' && localStyles.activeTabItem]}
          >
            <Ionicons
              name={tab === 'roster' ? 'people' : 'people-outline'}
              size={18}
              color={tab === 'roster' ? palette.primary : palette.muted}
            />
            <Text style={[localStyles.tabItemText, tab === 'roster' && localStyles.activeTabItemText]}>
              Balance Roster
            </Text>
          </Pressable>
        )}

        <Pressable
          accessibilityRole="tab"
          onPress={() => setTab('holidays')}
          style={[localStyles.tabItem, tab === 'holidays' && localStyles.activeTabItem]}
        >
          <Ionicons
            name={tab === 'holidays' ? 'sunny' : 'sunny-outline'}
            size={18}
            color={tab === 'holidays' ? palette.primary : palette.muted}
          />
          <Text style={[localStyles.tabItemText, tab === 'holidays' && localStyles.activeTabItemText]}>
            Holidays
          </Text>
        </Pressable>
      </View>

      {/* Loading Indicator */}
      {loading && !refreshing && balances.length === 0 && myRequests.length === 0 && teamRequests.length === 0 && roster.length === 0 ? (
        <View style={localStyles.loadingContainer}>
          <ActivityIndicator size="large" color={palette.primary} />
          <Text style={localStyles.loadingText}>Loading leave records…</Text>
        </View>
      ) : null}

      {/* Tab 1: My Leaves */}
      {tab === 'my_leaves' && (
        <View style={{ gap: 18 }}>
          {/* Quick Apply Button */}
          {isEmployee && (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setApplyError('');
                setApplyModalOpen(true);
              }}
              style={localStyles.applyButton}
            >
              <Ionicons name="add-circle" size={20} color="#FFFFFF" />
              <Text style={localStyles.applyButtonText}>Apply for Leave</Text>
            </Pressable>
          )}

          {/* Balances Section */}
          <View style={{ gap: 10 }}>
            <Text style={localStyles.sectionHeading}>Leave Balances</Text>
            {balances.length === 0 ? (
              <View style={localStyles.emptyCard}>
                <Text style={localStyles.emptyText}>No leave balances available for this year.</Text>
              </View>
            ) : (
              <View style={localStyles.balanceGrid}>
                {balances.map(b => (
                  <View key={b.leaveTypeId} style={localStyles.balanceCard}>
                    <View style={localStyles.balanceHeader}>
                      <View style={localStyles.balanceCodePill}>
                        <Text style={localStyles.balanceCodeText}>{b.code}</Text>
                      </View>
                      <Text style={localStyles.balanceTitle} numberOfLines={1}>
                        {b.name}
                      </Text>
                    </View>
                    <View style={localStyles.balanceMainNumber}>
                      <Text style={localStyles.balanceNumber}>{b.available}</Text>
                      <Text style={localStyles.balanceUnit}>days available</Text>
                    </View>
                    <View style={localStyles.balanceStatsRow}>
                      <View style={localStyles.balanceStat}>
                        <Text style={localStyles.balanceStatLabel}>Quota</Text>
                        <Text style={localStyles.balanceStatVal}>{b.annualQuota}</Text>
                      </View>
                      <View style={localStyles.balanceStat}>
                        <Text style={localStyles.balanceStatLabel}>Used</Text>
                        <Text style={localStyles.balanceStatVal}>{b.consumed}</Text>
                      </View>
                      <View style={localStyles.balanceStat}>
                        <Text style={localStyles.balanceStatLabel}>Reserved</Text>
                        <Text style={localStyles.balanceStatVal}>{b.reserved}</Text>
                      </View>
                    </View>
                  </View>
                ))}
              </View>
            )}
          </View>

          {/* My Requests Section */}
          <View style={{ gap: 10 }}>
            <Text style={localStyles.sectionHeading}>My Leave Applications</Text>
            {myRequests.length === 0 ? (
              <View style={localStyles.emptyCard}>
                <Ionicons name="file-tray-outline" size={32} color={palette.muted} />
                <Text style={localStyles.emptyText}>You have not submitted any leave applications yet.</Text>
              </View>
            ) : (
              myRequests.map(req => {
                const isPending = req.status === 'pending';
                const isApproved = req.status === 'approved';
                const isRejected = req.status === 'rejected';

                let statusBadgeBg = '#F1F5F9';
                let statusBadgeColor = '#475569';
                if (isPending) {
                  statusBadgeBg = '#FEF3C7';
                  statusBadgeColor = '#92400E';
                } else if (isApproved) {
                  statusBadgeBg = '#DCFCE7';
                  statusBadgeColor = '#166534';
                } else if (isRejected) {
                  statusBadgeBg = '#FEE2E2';
                  statusBadgeColor = '#991B1B';
                }

                const dayTypeLabel =
                  req.dayType === 'first_half'
                    ? 'First Half (Morning)'
                    : req.dayType === 'second_half'
                    ? 'Second Half (Afternoon)'
                    : 'Full Day';

                return (
                  <View key={req.id} style={localStyles.requestCard}>
                    <View style={localStyles.requestHeaderRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={localStyles.requestTypeTitle}>
                          {req.leaveType?.name || 'Leave'}
                        </Text>
                        <Text style={localStyles.requestDates}>
                          {req.startDate === req.endDate
                            ? `${req.startDate} (${req.requestedDays} day · ${dayTypeLabel})`
                            : `${req.startDate} to ${req.endDate} (${req.requestedDays} days)`}
                        </Text>
                      </View>
                      <View style={[localStyles.statusBadge, { backgroundColor: statusBadgeBg }]}>
                        <Text style={[localStyles.statusBadgeText, { color: statusBadgeColor }]}>
                          {req.status.toUpperCase()}
                        </Text>
                      </View>
                    </View>

                    <Text style={localStyles.requestReason}>"{req.reason}"</Text>

                    {req.decisionReason ? (
                      <View style={localStyles.decisionNoteBox}>
                        <Text style={localStyles.decisionNoteLabel}>Admin Note:</Text>
                        <Text style={localStyles.decisionNoteText}>{req.decisionReason}</Text>
                      </View>
                    ) : null}

                    {isPending && (
                      <View style={localStyles.requestActionRow}>
                        <Pressable
                          accessibilityRole="button"
                          onPress={() => void handleCancelLeave(req)}
                          disabled={actionBusyId === req.id}
                          style={localStyles.cancelReqButton}
                        >
                          {actionBusyId === req.id ? (
                            <ActivityIndicator size="small" color="#DC2626" />
                          ) : (
                            <>
                              <Ionicons name="close-circle-outline" size={16} color="#DC2626" />
                              <Text style={localStyles.cancelReqButtonText}>Withdraw Request</Text>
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

      {/* Tab 2: Team Approvals (Managers & Super Admin) */}
      {tab === 'approvals' && isApprover && (
        <View style={{ gap: 14 }}>
          {/* Subfilter (Pending vs All) */}
          <View style={localStyles.subFilterRow}>
            <Pressable
              accessibilityRole="button"
              onPress={() => setApprovalFilter('pending')}
              style={[
                localStyles.subFilterPill,
                approvalFilter === 'pending' && localStyles.activeSubFilterPill,
              ]}
            >
              <Text
                style={[
                  localStyles.subFilterText,
                  approvalFilter === 'pending' && localStyles.activeSubFilterText,
                ]}
              >
                Pending Review ({pendingApprovalsCount})
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => setApprovalFilter('all')}
              style={[
                localStyles.subFilterPill,
                approvalFilter === 'all' && localStyles.activeSubFilterPill,
              ]}
            >
              <Text
                style={[
                  localStyles.subFilterText,
                  approvalFilter === 'all' && localStyles.activeSubFilterText,
                ]}
              >
                All Records ({teamRequests.length})
              </Text>
            </Pressable>
          </View>

          {/* List of Team Requests */}
          {displayedApprovals.length === 0 ? (
            <View style={localStyles.emptyCard}>
              <Ionicons name="checkmark-done" size={32} color="#16A34A" />
              <Text style={localStyles.emptyText}>
                {approvalFilter === 'pending'
                  ? 'All leave requests have been reviewed!'
                  : 'No leave applications found.'}
              </Text>
            </View>
          ) : (
            displayedApprovals.map(req => {
              const isPending = req.status === 'pending';
              const empName = req.employee
                ? `${req.employee.firstName} ${req.employee.lastName}`
                : 'Employee';
              const empCode = req.employee?.employeeCode ?? '';
              const dayTypeLabel =
                req.dayType === 'first_half'
                  ? 'First Half'
                  : req.dayType === 'second_half'
                  ? 'Second Half'
                  : 'Full Day';

              let statusBadgeBg = '#F1F5F9';
              let statusBadgeColor = '#475569';
              if (req.status === 'pending') {
                statusBadgeBg = '#FEF3C7';
                statusBadgeColor = '#92400E';
              } else if (req.status === 'approved') {
                statusBadgeBg = '#DCFCE7';
                statusBadgeColor = '#166534';
              } else if (req.status === 'rejected') {
                statusBadgeBg = '#FEE2E2';
                statusBadgeColor = '#991B1B';
              }

              return (
                <View key={req.id} style={localStyles.approvalCard}>
                  {/* Top info */}
                  <View style={localStyles.approvalHeaderRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={localStyles.approvalEmpName}>{empName}</Text>
                      <Text style={localStyles.approvalEmpSub}>
                        {empCode ? `${empCode} · ` : ''}
                        {req.employee?.department ?? ''}
                      </Text>
                    </View>
                    <View style={[localStyles.statusBadge, { backgroundColor: statusBadgeBg }]}>
                      <Text style={[localStyles.statusBadgeText, { color: statusBadgeColor }]}>
                        {req.status.toUpperCase()}
                      </Text>
                    </View>
                  </View>

                  {/* Leave details */}
                  <View style={localStyles.approvalDetailsBox}>
                    <Text style={localStyles.approvalDetailItem}>
                      <Text style={{ fontWeight: '700' }}>Type: </Text>
                      {req.leaveType?.name || 'Leave'}
                    </Text>
                    <Text style={localStyles.approvalDetailItem}>
                      <Text style={{ fontWeight: '700' }}>Duration: </Text>
                      {req.requestedDays} day(s) · {dayTypeLabel}
                    </Text>
                    <Text style={localStyles.approvalDetailItem}>
                      <Text style={{ fontWeight: '700' }}>Dates: </Text>
                      {req.startDate === req.endDate
                        ? req.startDate
                        : `${req.startDate} to ${req.endDate}`}
                    </Text>
                    <Text style={localStyles.approvalDetailItem}>
                      <Text style={{ fontWeight: '700' }}>Reason: </Text>
                      "{req.reason}"
                    </Text>
                    {req.decisionReason ? (
                      <Text style={[localStyles.approvalDetailItem, { color: '#64748B' }]}>
                        <Text style={{ fontWeight: '700' }}>Decision note: </Text>
                        {req.decisionReason}
                      </Text>
                    ) : null}
                  </View>

                  {/* Actions for Pending Requests */}
                  {isPending && (
                    <View style={localStyles.approvalButtonRow}>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => void handleApproveLeave(req)}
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
                          setDeclineTarget(req);
                          setDeclineReason('');
                          setDeclineError('');
                        }}
                        disabled={actionBusyId === req.id}
                        style={[localStyles.actionBtn, localStyles.declineBtn]}
                      >
                        <Ionicons name="close" size={16} color="#DC2626" />
                        <Text style={localStyles.declineBtnText}>Decline</Text>
                      </Pressable>
                    </View>
                  )}
                </View>
              );
            })
          )}
        </View>
      )}

      {/* Tab 2.5: Company Balance Roster (Admins) */}
      {tab === 'roster' && isAdmin && (
        <View style={{ gap: 14 }}>
          {/* Search box */}
          <View style={localStyles.searchBar}>
            <Ionicons name="search" size={18} color={palette.muted} />
            <TextInput
              value={rosterSearch}
              onChangeText={setRosterSearch}
              placeholder="Search employee by name, code, dept…"
              style={localStyles.searchInput}
            />
            {rosterSearch ? (
              <Pressable onPress={() => setRosterSearch('')}>
                <Ionicons name="close-circle" size={16} color={palette.muted} />
              </Pressable>
            ) : null}
          </View>

          {/* Roster list */}
          {roster.filter(item => {
            if (!rosterSearch.trim()) return true;
            const q = rosterSearch.toLowerCase();
            return (
              item.employee.firstName.toLowerCase().includes(q) ||
              item.employee.lastName.toLowerCase().includes(q) ||
              item.employee.employeeCode.toLowerCase().includes(q) ||
              item.employee.department.toLowerCase().includes(q)
            );
          }).length === 0 ? (
            <View style={localStyles.emptyCard}>
              <Ionicons name="people-outline" size={32} color={palette.muted} />
              <Text style={localStyles.emptyText}>No matching employee leave balances found.</Text>
            </View>
          ) : (
            roster
              .filter(item => {
                if (!rosterSearch.trim()) return true;
                const q = rosterSearch.toLowerCase();
                return (
                  item.employee.firstName.toLowerCase().includes(q) ||
                  item.employee.lastName.toLowerCase().includes(q) ||
                  item.employee.employeeCode.toLowerCase().includes(q) ||
                  item.employee.department.toLowerCase().includes(q)
                );
              })
              .map(item => (
                <View key={item.employee.id} style={localStyles.approvalCard}>
                  <View style={localStyles.approvalHeaderRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={localStyles.approvalEmpName}>
                        {item.employee.firstName} {item.employee.lastName}
                      </Text>
                      <Text style={localStyles.approvalEmpSub}>
                        {item.employee.employeeCode} · {item.employee.department}
                      </Text>
                    </View>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => {
                        setAdjustTarget(item);
                        setAdjustTypeId(leaveTypes[0]?.id || '');
                        setAdjustDays('1');
                        setAdjustType('credit');
                        setAdjustReason('');
                        setAdjustError('');
                      }}
                      style={localStyles.adjustBalanceBtn}
                    >
                      <Ionicons name="options-outline" size={14} color={palette.primary} />
                      <Text style={localStyles.adjustBalanceBtnText}>Adjust Balance</Text>
                    </Pressable>
                  </View>

                  {/* Balance pills row */}
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
                    {item.balances.map(b => (
                      <View key={b.leaveTypeId} style={localStyles.rosterBalPill}>
                        <Text style={localStyles.rosterBalCode}>{b.code}</Text>
                        <Text style={localStyles.rosterBalDays}>
                          <Text style={{ fontWeight: '700', color: palette.primary }}>{b.available}</Text>
                          /{b.accrued}d
                        </Text>
                      </View>
                    ))}
                  </View>
                </View>
              ))
          )}
        </View>
      )}

      {/* Tab 3: Holidays */}
      {tab === 'holidays' && (
        <View style={{ gap: 12 }}>
          <Text style={localStyles.sectionHeading}>Upcoming Holidays</Text>
          {holidays.length === 0 ? (
            <View style={localStyles.emptyCard}>
              <Text style={localStyles.emptyText}>No company holidays scheduled.</Text>
            </View>
          ) : (
            holidays.map((h, i) => (
              <View key={h.id || i} style={localStyles.holidayCard}>
                <View style={localStyles.holidayDateBadge}>
                  <Text style={localStyles.holidayDateText}>{h.date.slice(5)}</Text>
                  <Text style={localStyles.holidayYearText}>{h.date.slice(0, 4)}</Text>
                </View>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={localStyles.holidayName}>{h.name}</Text>
                  <Text style={localStyles.holidayType}>
                    {h.type.toUpperCase()} HOLIDAY · {h.dayOfWeek}
                  </Text>
                  {h.isFloating ? (
                    <Text style={localStyles.holidayDesc}>Optional / Floating holiday</Text>
                  ) : null}
                </View>
              </View>
            ))
          )}
        </View>
      )}

      {/* Apply Leave Modal */}
      <Modal
        visible={applyModalOpen}
        animationType="slide"
        transparent
        onRequestClose={() => setApplyModalOpen(false)}
      >
        <View style={localStyles.modalOverlay}>
          <View style={localStyles.modalContent}>
            <View style={localStyles.modalHeader}>
              <Text style={localStyles.modalTitle}>Apply for Leave</Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => setApplyModalOpen(false)}
                style={localStyles.closeModalBtn}
              >
                <Ionicons name="close" size={20} color={palette.muted} />
              </Pressable>
            </View>

            {applyError ? (
              <View style={localStyles.errorCard}>
                <Ionicons name="alert-circle" size={16} color="#DC2626" />
                <Text style={localStyles.errorText}>{applyError}</Text>
              </View>
            ) : null}

            <ScrollView contentContainerStyle={{ gap: 16 }}>
              {/* Category Selection */}
              <View style={localStyles.formGroup}>
                <Text style={localStyles.formLabel}>Select Leave Category *</Text>
                <View style={localStyles.categoryPillContainer}>
                  {leaveTypes.map(lt => {
                    const matchedBal = balances.find(b => b.leaveTypeId === lt.id);
                    const isSelected = selectedTypeId === lt.id;
                    return (
                      <Pressable
                        key={lt.id}
                        accessibilityRole="button"
                        onPress={() => setSelectedTypeId(lt.id)}
                        style={[
                          localStyles.categoryPill,
                          isSelected && localStyles.activeCategoryPill,
                        ]}
                      >
                        <Text
                          style={[
                            localStyles.categoryPillText,
                            isSelected && localStyles.activeCategoryPillText,
                          ]}
                        >
                          {lt.name}
                        </Text>
                        {matchedBal && (
                          <Text
                            style={[
                              localStyles.categoryBalText,
                              isSelected && localStyles.activeCategoryBalText,
                            ]}
                          >
                            ({matchedBal.available} left)
                          </Text>
                        )}
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              {/* Duration / Day Type */}
              <View style={localStyles.formGroup}>
                <Text style={localStyles.formLabel}>Duration *</Text>
                <View style={localStyles.dayTypeRow}>
                  {(
                    [
                      { id: 'full', label: 'Full Day' },
                      { id: 'first_half', label: 'First Half' },
                      { id: 'second_half', label: 'Second Half' },
                    ] as const
                  ).map(d => {
                    const isSelected = dayType === d.id;
                    return (
                      <Pressable
                        key={d.id}
                        accessibilityRole="button"
                        onPress={() => {
                          setDayType(d.id);
                          if (d.id !== 'full') {
                            setEndDate(startDate);
                          }
                        }}
                        style={[
                          localStyles.dayTypeOption,
                          isSelected && localStyles.activeDayTypeOption,
                        ]}
                      >
                        <Text
                          style={[
                            localStyles.dayTypeOptionText,
                            isSelected && localStyles.activeDayTypeOptionText,
                          ]}
                        >
                          {d.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              {/* Date Inputs */}
              <View style={localStyles.dateInputsRow}>
                <View style={[localStyles.formGroup, { flex: 1 }]}>
                  <Text style={localStyles.formLabel}>Start Date (YYYY-MM-DD) *</Text>
                  <TextInput
                    value={startDate}
                    onChangeText={txt => {
                      setStartDate(txt);
                      if (dayType !== 'full') setEndDate(txt);
                    }}
                    placeholder="YYYY-MM-DD"
                    style={localStyles.textInput}
                  />
                </View>
                <View style={[localStyles.formGroup, { flex: 1 }]}>
                  <Text style={localStyles.formLabel}>End Date (YYYY-MM-DD) *</Text>
                  <TextInput
                    value={endDate}
                    onChangeText={setEndDate}
                    editable={dayType === 'full'}
                    placeholder="YYYY-MM-DD"
                    style={[
                      localStyles.textInput,
                      dayType !== 'full' && { backgroundColor: '#F1F5F9' },
                    ]}
                  />
                </View>
              </View>

              {/* Calculated Summary Badge */}
              <View style={localStyles.calcSummaryBadge}>
                <Ionicons name="time-outline" size={16} color={palette.primary} />
                <Text style={localStyles.calcSummaryText}>
                  Total requested: <Text style={{ fontWeight: '700' }}>{calculatedDays} day(s)</Text>
                  {dayType !== 'full' ? ' (Half-day session)' : ''}
                </Text>
              </View>

              {/* Reason Input */}
              <View style={localStyles.formGroup}>
                <Text style={localStyles.formLabel}>Reason for Leave *</Text>
                <TextInput
                  value={reason}
                  onChangeText={setReason}
                  multiline
                  numberOfLines={3}
                  placeholder="Explain the reason for taking leave (minimum 3 characters)"
                  style={[localStyles.textInput, { height: 80, textAlignVertical: 'top' }]}
                />
              </View>

              {/* Submit Button */}
              <View style={localStyles.modalActionsRow}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setApplyModalOpen(false)}
                  style={localStyles.secondaryModalBtn}
                >
                  <Text style={localStyles.secondaryModalBtnText}>Cancel</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void handleApplyLeave()}
                  disabled={submitting}
                  style={localStyles.primaryModalBtn}
                >
                  {submitting ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <Text style={localStyles.primaryModalBtnText}>Submit Application</Text>
                  )}
                </Pressable>
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Decline Reason Modal */}
      <Modal
        visible={Boolean(declineTarget)}
        animationType="fade"
        transparent
        onRequestClose={() => setDeclineTarget(null)}
      >
        <View style={localStyles.modalOverlay}>
          <View style={localStyles.modalContent}>
            <View style={localStyles.modalHeader}>
              <Text style={localStyles.modalTitle}>Decline Leave Request</Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => setDeclineTarget(null)}
                style={localStyles.closeModalBtn}
              >
                <Ionicons name="close" size={20} color={palette.muted} />
              </Pressable>
            </View>

            {declineError ? (
              <View style={localStyles.errorCard}>
                <Ionicons name="alert-circle" size={16} color="#DC2626" />
                <Text style={localStyles.errorText}>{declineError}</Text>
              </View>
            ) : null}

            <Text style={localStyles.modalInstruction}>
              Please provide a clear justification for declining this leave request. The employee
              will be informed.
            </Text>

            <TextInput
              value={declineReason}
              onChangeText={setDeclineReason}
              multiline
              numberOfLines={3}
              placeholder="e.g. Critical release deliverables scheduled on this day"
              style={[localStyles.textInput, { height: 85, textAlignVertical: 'top' }]}
            />

            <View style={localStyles.modalActionsRow}>
              <Pressable
                accessibilityRole="button"
                onPress={() => setDeclineTarget(null)}
                style={localStyles.secondaryModalBtn}
              >
                <Text style={localStyles.secondaryModalBtnText}>Cancel</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => void handleDeclineSubmit()}
                disabled={declineSubmitting}
                style={[localStyles.primaryModalBtn, { backgroundColor: '#DC2626' }]}
              >
                {declineSubmitting ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={localStyles.primaryModalBtnText}>Confirm Decline</Text>
                )}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Admin Balance Adjustment Modal */}
      <Modal
        visible={Boolean(adjustTarget)}
        animationType="slide"
        transparent
        onRequestClose={() => setAdjustTarget(null)}
      >
        <View style={localStyles.modalOverlay}>
          <View style={localStyles.modalContent}>
            <View style={localStyles.modalHeader}>
              <View style={{ flex: 1 }}>
                <Text style={localStyles.modalTitle}>Adjust Leave Quota</Text>
                <Text style={localStyles.modalInstruction}>
                  {adjustTarget?.employee.firstName} {adjustTarget?.employee.lastName} ({adjustTarget?.employee.employeeCode})
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                onPress={() => setAdjustTarget(null)}
                style={localStyles.closeModalBtn}
              >
                <Ionicons name="close" size={20} color={palette.muted} />
              </Pressable>
            </View>

            {adjustError ? (
              <View style={localStyles.errorCard}>
                <Ionicons name="alert-circle" size={16} color="#DC2626" />
                <Text style={localStyles.errorText}>{adjustError}</Text>
              </View>
            ) : null}

            <ScrollView contentContainerStyle={{ gap: 14 }}>
              {/* Leave Type Picker */}
              <View style={localStyles.formGroup}>
                <Text style={localStyles.formLabel}>Leave Type *</Text>
                <View style={localStyles.categoryPillContainer}>
                  {leaveTypes.map(lt => {
                    const isSelected = adjustTypeId === lt.id;
                    return (
                      <Pressable
                        key={lt.id}
                        accessibilityRole="button"
                        onPress={() => setAdjustTypeId(lt.id)}
                        style={[
                          localStyles.categoryPill,
                          isSelected && localStyles.activeCategoryPill,
                        ]}
                      >
                        <Text
                          style={[
                            localStyles.categoryPillText,
                            isSelected && localStyles.activeCategoryPillText,
                          ]}
                        >
                          {lt.name} ({lt.code})
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              {/* Adjustment Mode (Credit vs Debit) */}
              <View style={localStyles.formGroup}>
                <Text style={localStyles.formLabel}>Adjustment Type *</Text>
                <View style={localStyles.dayTypeRow}>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setAdjustType('credit')}
                    style={[
                      localStyles.dayTypeOption,
                      adjustType === 'credit' && localStyles.activeDayTypeOption,
                    ]}
                  >
                    <Ionicons
                      name="add-circle"
                      size={16}
                      color={adjustType === 'credit' ? '#FFFFFF' : palette.muted}
                    />
                    <Text
                      style={[
                        localStyles.dayTypeOptionText,
                        adjustType === 'credit' && localStyles.activeDayTypeOptionText,
                      ]}
                    >
                      Credit (+ Increase)
                    </Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setAdjustType('debit')}
                    style={[
                      localStyles.dayTypeOption,
                      adjustType === 'debit' && localStyles.activeDayTypeOption,
                    ]}
                  >
                    <Ionicons
                      name="remove-circle"
                      size={16}
                      color={adjustType === 'debit' ? '#FFFFFF' : palette.muted}
                    />
                    <Text
                      style={[
                        localStyles.dayTypeOptionText,
                        adjustType === 'debit' && localStyles.activeDayTypeOptionText,
                      ]}
                    >
                      Debit (- Deduct)
                    </Text>
                  </Pressable>
                </View>
              </View>

              {/* Number of Days */}
              <View style={localStyles.formGroup}>
                <Text style={localStyles.formLabel}>Number of Days *</Text>
                <TextInput
                  value={adjustDays}
                  onChangeText={setAdjustDays}
                  keyboardType="numeric"
                  placeholder="e.g. 1 or 2"
                  style={localStyles.textInput}
                />
              </View>

              {/* Reason */}
              <View style={localStyles.formGroup}>
                <Text style={localStyles.formLabel}>Mandatory Reason *</Text>
                <TextInput
                  value={adjustReason}
                  onChangeText={setAdjustReason}
                  placeholder="Reason for adjusting employee's balance"
                  multiline
                  numberOfLines={3}
                  style={[localStyles.textInput, { height: 75, textAlignVertical: 'top' }]}
                />
              </View>

              {/* Submit Buttons */}
              <View style={localStyles.modalActionsRow}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setAdjustTarget(null)}
                  style={localStyles.secondaryModalBtn}
                >
                  <Text style={localStyles.secondaryModalBtnText}>Cancel</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void handleAdjustSubmit()}
                  disabled={adjustSubmitting}
                  style={localStyles.primaryModalBtn}
                >
                  {adjustSubmitting ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <Text style={localStyles.primaryModalBtnText}>Apply Adjustment</Text>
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
    backgroundColor: '#102B55',
    borderRadius: 12,
    paddingVertical: 14,
    shadowColor: '#102B55',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.15,
    shadowRadius: 4,
    elevation: 3,
  },
  applyButtonText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 15,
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
  balanceGrid: {
    gap: 12,
  },
  balanceCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 16,
    gap: 12,
  },
  balanceHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  balanceCodePill: {
    backgroundColor: '#DCFCE7',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  balanceCodeText: {
    color: '#166534',
    fontSize: 11,
    fontWeight: '800',
  },
  balanceTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: palette.ink,
    flex: 1,
  },
  balanceMainNumber: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 6,
  },
  balanceNumber: {
    fontSize: 32,
    fontWeight: '900',
    color: '#16A34A',
    lineHeight: 36,
  },
  balanceUnit: {
    fontSize: 13,
    color: palette.muted,
    fontWeight: '500',
  },
  balanceStatsRow: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderColor: '#F1F5F9',
    paddingTop: 10,
    justifyContent: 'space-between',
  },
  balanceStat: {
    alignItems: 'center',
  },
  balanceStatLabel: {
    fontSize: 11,
    color: palette.muted,
    fontWeight: '600',
  },
  balanceStatVal: {
    fontSize: 13,
    fontWeight: '700',
    color: palette.ink,
    marginTop: 2,
  },
  requestCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
    gap: 8,
  },
  requestHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  requestTypeTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: palette.ink,
  },
  requestDates: {
    fontSize: 12,
    color: palette.muted,
    marginTop: 2,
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
  requestReason: {
    fontSize: 12,
    color: '#334155',
    fontStyle: 'italic',
    backgroundColor: '#F8FAFC',
    borderRadius: 6,
    padding: 8,
  },
  decisionNoteBox: {
    backgroundColor: '#EFF6FF',
    borderRadius: 6,
    padding: 8,
    borderLeftWidth: 3,
    borderColor: '#3B82F6',
  },
  decisionNoteLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: '#1E40AF',
  },
  decisionNoteText: {
    fontSize: 12,
    color: '#1E3A8A',
    marginTop: 2,
  },
  requestActionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    borderTopWidth: 1,
    borderColor: '#F1F5F9',
    paddingTop: 8,
  },
  cancelReqButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 5,
    paddingHorizontal: 8,
  },
  cancelReqButtonText: {
    fontSize: 12,
    color: '#DC2626',
    fontWeight: '600',
  },
  subFilterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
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
  approvalCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
    gap: 10,
  },
  approvalHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  approvalEmpName: {
    fontSize: 15,
    fontWeight: '700',
    color: palette.ink,
  },
  approvalEmpSub: {
    fontSize: 12,
    color: palette.muted,
    marginTop: 1,
  },
  approvalDetailsBox: {
    backgroundColor: '#F8FAFC',
    borderRadius: 8,
    padding: 10,
    gap: 4,
  },
  approvalDetailItem: {
    fontSize: 12,
    color: '#1E293B',
    lineHeight: 18,
  },
  approvalButtonRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginTop: 2,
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
  holidayCard: {
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 12,
    alignItems: 'center',
    gap: 12,
  },
  holidayDateBadge: {
    backgroundColor: '#FEF3C7',
    borderRadius: 8,
    paddingVertical: 6,
    paddingHorizontal: 10,
    alignItems: 'center',
  },
  holidayDateText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#92400E',
  },
  holidayYearText: {
    fontSize: 10,
    color: '#B45309',
    fontWeight: '600',
  },
  holidayName: {
    fontSize: 14,
    fontWeight: '700',
    color: palette.ink,
  },
  holidayType: {
    fontSize: 10,
    fontWeight: '700',
    color: palette.muted,
    letterSpacing: 0.5,
  },
  holidayDesc: {
    fontSize: 11,
    color: palette.muted,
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
  categoryPillContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  categoryPill: {
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  activeCategoryPill: {
    backgroundColor: '#DCFCE7',
    borderColor: '#16A34A',
  },
  categoryPillText: {
    fontSize: 12,
    fontWeight: '600',
    color: palette.ink,
  },
  activeCategoryPillText: {
    color: '#166534',
    fontWeight: '700',
  },
  categoryBalText: {
    fontSize: 11,
    color: palette.muted,
  },
  activeCategoryBalText: {
    color: '#166534',
  },
  dayTypeRow: {
    flexDirection: 'row',
    gap: 8,
  },
  dayTypeOption: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
    alignItems: 'center',
  },
  activeDayTypeOption: {
    backgroundColor: palette.primary,
    borderColor: palette.primary,
  },
  dayTypeOptionText: {
    fontSize: 12,
    fontWeight: '600',
    color: palette.muted,
  },
  activeDayTypeOptionText: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  dateInputsRow: {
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
  calcSummaryBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#EFF6FF',
    borderRadius: 8,
    padding: 10,
  },
  calcSummaryText: {
    fontSize: 12,
    color: '#1E40AF',
  },
  modalActionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginTop: 6,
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
    paddingVertical: 12,
    borderRadius: 10,
    backgroundColor: palette.primary,
    alignItems: 'center',
  },
  primaryModalBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    color: palette.ink,
    padding: 0,
  },
  adjustBalanceBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  adjustBalanceBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: palette.primary,
  },
  rosterBalPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  rosterBalCode: {
    fontSize: 10,
    fontWeight: '800',
    color: palette.primary,
  },
  rosterBalDays: {
    fontSize: 11,
    color: palette.muted,
  },
  modalSubtitle: {
    fontSize: 12,
    color: palette.muted,
    marginTop: 2,
  },
  categoryWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
});
