import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import {
  AlertCircle,
  Calendar,
  CalendarDays,
  Check,
  CheckCircle2,
  Clock,
  Filter,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  Sunrise,
  Sunset,
  User,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import type {
  CompanyHoliday,
  LeaveBalanceSummary,
  LeaveRequest,
  LeaveRosterItem,
  LeaveType,
  Session,
} from '@upasthiq/contracts';
import { api, messageOf } from './api';
import { Avatar, Drawer, Empty, ErrorNotice, Field, Loading, SectionTitle } from './components';
import { formatDate, humanize } from './format';

interface LeavesProps {
  session: Session;
  effectiveRole?: string;
}

export function Leaves({ session, effectiveRole }: LeavesProps) {
  const currentRole = effectiveRole ?? session.user.role;
  const isManager = ['owner', 'hr', 'manager', 'payroll_admin'].includes(currentRole);
  const isEmployee = Boolean(session.user.employeeId);

  // Core Data
  const [balances, setBalances] = useState<LeaveBalanceSummary[]>([]);
  const [leaveTypes, setLeaveTypes] = useState<LeaveType[]>([]);
  const [myRequests, setMyRequests] = useState<LeaveRequest[]>([]);
  const [teamRequests, setTeamRequests] = useState<LeaveRequest[]>([]);
  const [roster, setRoster] = useState<LeaveRosterItem[]>([]);
  const [holidays, setHolidays] = useState<CompanyHoliday[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [successNotice, setSuccessNotice] = useState('');

  // Active View Tabs
  // For managers: 'approvals' | 'roster' | 'my_leaves' | 'holidays'
  // For employees: 'my_leaves' | 'holidays'
  const [activeTab, setActiveTab] = useState<'approvals' | 'roster' | 'my_leaves' | 'holidays'>(
    isManager ? 'approvals' : 'my_leaves'
  );

  // Filters & Search
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'approved' | 'rejected' | 'cancelled'>('pending');
  const [searchQuery, setSearchQuery] = useState('');

  // Apply Leave Drawer State
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedTypeId, setSelectedTypeId] = useState('');
  const [dayType, setDayType] = useState<'full' | 'first_half' | 'second_half'>('full');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  // Decision Modal State (Approve / Reject)
  const [rejectModalData, setRejectModalData] = useState<{ id: string; employeeName: string; dates: string } | null>(null);
  const [rejectionReasonInput, setRejectionReasonInput] = useState('');
  const [actionBusy, setActionBusy] = useState<string | null>(null);

  // Balance Adjustment Drawer (Admin/Super Admin only)
  const [adjustDrawerOpen, setAdjustDrawerOpen] = useState(false);
  const [adjustTargetEmpId, setAdjustTargetEmpId] = useState('');
  const [adjustTypeId, setAdjustTypeId] = useState('');
  const [adjustDays, setAdjustDays] = useState(1);
  const [adjustType, setAdjustType] = useState<'credit' | 'debit'>('credit');
  const [adjustReason, setAdjustReason] = useState('');
  const [adjustSubmitting, setAdjustSubmitting] = useState(false);
  const [adjustError, setAdjustError] = useState('');

  async function loadData() {
    setLoading(true);
    setError('');
    try {
      const promises: Promise<unknown>[] = [
        api<{ items: LeaveType[] }>('/leaves/types')
          .then(res => setLeaveTypes(res.items))
          .catch(() => setLeaveTypes([])),
        api<{ items: CompanyHoliday[]; total: number }>('/holidays')
          .then(res => setHolidays(res.items))
          .catch(() => setHolidays([])),
      ];

      // If user has an employee account, fetch personal balances & requests
      if (isEmployee) {
        promises.push(
          api<{ balances: LeaveBalanceSummary[] }>('/leaves/balances')
            .then(res => setBalances(res.balances || []))
            .catch(() => setBalances([])),
          api<{ items: LeaveRequest[]; total: number }>('/leaves/requests')
            .then(res => setMyRequests(res.items || []))
            .catch(() => setMyRequests([]))
        );
      }

      // If manager or admin, fetch team requests & company roster
      if (isManager) {
        promises.push(
          api<{ items: LeaveRequest[]; total: number }>('/leaves/requests')
            .then(res => {
              if (isEmployee) {
                // Team requests are requests not submitted by self
                setTeamRequests(res.items.filter(r => r.employeeId !== session.user.employeeId));
              } else {
                setTeamRequests(res.items);
              }
            })
            .catch(() => setTeamRequests([])),
          api<{ roster: LeaveRosterItem[] }>('/leaves/balances?all=true')
            .then(res => setRoster(res.roster || []))
            .catch(() => setRoster([]))
        );
      }

      await Promise.all(promises);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
    const today = new Date().toISOString().slice(0, 10);
    setStartDate(today);
    setEndDate(today);
  }, [session.user.employeeId, effectiveRole]);

  useEffect(() => {
    if (leaveTypes.length > 0 && !selectedTypeId) {
      setSelectedTypeId(leaveTypes[0].id);
    }
    if (leaveTypes.length > 0 && !adjustTypeId) {
      setAdjustTypeId(leaveTypes[0].id);
    }
  }, [leaveTypes, selectedTypeId, adjustTypeId]);

  // Calculate requested days with half-day awareness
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

  const selectedBalance = balances.find(b => b.leaveTypeId === selectedTypeId);

  async function handleApply(e: FormEvent) {
    e.preventDefault();
    if (!selectedTypeId) {
      setFormError('Please select a leave category.');
      return;
    }
    if (!startDate || !endDate) {
      setFormError('Please provide both start and end dates.');
      return;
    }
    if (startDate > endDate) {
      setFormError('Start date must be before or equal to end date.');
      return;
    }
    if (dayType !== 'full' && startDate !== endDate) {
      setFormError('Half-day leaves can only be applied for a single calendar day.');
      return;
    }
    if (reason.trim().length < 3) {
      setFormError('Please provide a descriptive reason (at least 3 characters).');
      return;
    }

    setSubmitting(true);
    setFormError('');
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
      setDrawerOpen(false);
      setReason('');
      setDayType('full');
      setSuccessNotice(`Leave application for ${calculatedDays} day(s) submitted successfully.`);
      await loadData();
    } catch (err) {
      setFormError(messageOf(err));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCancelRequest(id: string) {
    if (!window.confirm('Are you sure you want to withdraw this leave application? Quota reserved will be immediately restored.')) return;
    setActionBusy(id);
    setError('');
    try {
      await api(`/leaves/requests/${id}/cancel`, { method: 'POST', body: {} });
      setSuccessNotice('Leave application cancelled and reserved quota has been refunded.');
      await loadData();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setActionBusy(null);
    }
  }

  async function handleApprove(req: LeaveRequest) {
    if (!window.confirm(`Approve leave request for ${req.employee?.firstName} ${req.employee?.lastName} (${req.requestedDays} days from ${formatDate(req.startDate)} to ${formatDate(req.endDate)})?`)) {
      return;
    }
    setActionBusy(req.id);
    setError('');
    try {
      await api(`/leaves/requests/${req.id}/decide`, {
        method: 'POST',
        body: { decision: 'approve', reason: 'Approved by Administration' },
      });
      setSuccessNotice(`Leave request for ${req.employee?.firstName} ${req.employee?.lastName} approved successfully.`);
      await loadData();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setActionBusy(null);
    }
  }

  async function handleConfirmReject(e: FormEvent) {
    e.preventDefault();
    if (!rejectModalData) return;
    setActionBusy(rejectModalData.id);
    setError('');
    try {
      await api(`/leaves/requests/${rejectModalData.id}/decide`, {
        method: 'POST',
        body: {
          decision: 'reject',
          reason: rejectionReasonInput.trim() || 'Declined by administration',
        },
      });
      setSuccessNotice(`Leave request for ${rejectModalData.employeeName} declined.`);
      setRejectModalData(null);
      setRejectionReasonInput('');
      await loadData();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setActionBusy(null);
    }
  }

  async function handleAdjustSubmit(e: FormEvent) {
    e.preventDefault();
    if (!adjustTargetEmpId || !adjustTypeId) {
      setAdjustError('Please select both an employee and a leave type.');
      return;
    }
    if (adjustDays <= 0) {
      setAdjustError('Days must be greater than 0.');
      return;
    }
    if (adjustReason.trim().length < 3) {
      setAdjustError('Please specify a reason for this quota adjustment.');
      return;
    }

    setAdjustSubmitting(true);
    setAdjustError('');
    try {
      await api('/leaves/adjust', {
        method: 'POST',
        body: {
          employeeId: adjustTargetEmpId,
          leaveTypeId: adjustTypeId,
          days: Number(adjustDays),
          type: adjustType,
          reason: adjustReason.trim(),
        },
      });
      setAdjustDrawerOpen(false);
      setAdjustReason('');
      setSuccessNotice(`Leave quota successfully ${adjustType === 'credit' ? 'credited' : 'debited'}.`);
      await loadData();
    } catch (err) {
      setAdjustError(messageOf(err));
    } finally {
      setAdjustSubmitting(false);
    }
  }

  // Pre-set reason chips for quick selection
  const reasonPresets = [
    '🏥 Doctor appointment / Health recovery',
    '🏠 Personal emergency / Family matter',
    '🎉 Attending family function / Wedding',
    '🏖️ Annual planned vacation / Out of town',
    '🤒 Viral illness / Rest advised',
  ];

  if (loading) {
    return <Loading label="Loading leave management dashboard…" />;
  }

  // Filtered requests lists
  const pendingCount = teamRequests.filter(r => r.status === 'pending').length;

  const filteredTeamRequests = teamRequests.filter(r => {
    const matchesStatus = statusFilter === 'all' || r.status === statusFilter;
    const empName = `${r.employee?.firstName || ''} ${r.employee?.lastName || ''} ${r.employee?.employeeCode || ''} ${r.employee?.department || ''}`.toLowerCase();
    const matchesSearch = !searchQuery.trim() || empName.includes(searchQuery.toLowerCase()) || r.reason.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesStatus && matchesSearch;
  });

  const filteredMyRequests = myRequests.filter(r => {
    const matchesStatus = statusFilter === 'all' || r.status === statusFilter;
    return matchesStatus;
  });

  const filteredRoster = roster.filter(item => {
    const empName = `${item.employee.firstName} ${item.employee.lastName} ${item.employee.employeeCode} ${item.employee.department}`.toLowerCase();
    return !searchQuery.trim() || empName.includes(searchQuery.toLowerCase());
  });

  // Today on leave count
  const todayStr = new Date().toISOString().slice(0, 10);
  const todayOnLeave = teamRequests.filter(r => r.status === 'approved' && r.startDate <= todayStr && r.endDate >= todayStr);

  return (
    <div className="leaves-page">
      <SectionTitle
        eyebrow="LEAVE & TIME-OFF HUB"
        title="Leave Management System"
        description="Statutory paid leave accounting, real-time balance tracking, and supervisor approval workflow."
        action={
          <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
            {isManager && (
              <button
                type="button"
                className="button button-secondary"
                onClick={() => {
                  setAdjustError('');
                  if (roster.length > 0 && !adjustTargetEmpId) {
                    setAdjustTargetEmpId(roster[0].employee.id);
                  }
                  setAdjustDrawerOpen(true);
                }}
              >
                <SlidersHorizontal size={15} />
                Adjust Quota
              </button>
            )}
            {isEmployee && (
              <button
                type="button"
                className="button button-primary"
                onClick={() => {
                  setFormError('');
                  setDrawerOpen(true);
                }}
              >
                <Plus size={16} />
                Apply for Leave
              </button>
            )}
          </div>
        }
      />

      {successNotice && (
        <div className="success-notice" role="status" style={{ marginBottom: '20px' }}>
          <CheckCircle2 size={18} />
          <span>{successNotice}</span>
          <button
            type="button"
            className="icon-button"
            aria-label="Dismiss notice"
            onClick={() => setSuccessNotice('')}
            style={{ marginLeft: 'auto' }}
          >
            <X size={16} />
          </button>
        </div>
      )}

      {error && <ErrorNotice message={error} retry={loadData} />}

      {/* ── TOP KPI METRICS FOR ADMINS / MANAGERS ── */}
      {isManager && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '16px', marginBottom: '24px' }}>
          <div className="panel" style={{ padding: '16px 20px', background: pendingCount > 0 ? '#fffbeb' : 'var(--surface)', borderColor: pendingCount > 0 ? '#fde68a' : 'var(--border)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '12px', fontWeight: 600, color: pendingCount > 0 ? '#92400e' : 'var(--text-muted)', textTransform: 'uppercase' }}>
                Pending Review
              </span>
              <Clock size={18} style={{ color: pendingCount > 0 ? '#b45309' : 'var(--text-muted)' }} />
            </div>
            <div style={{ fontSize: '28px', fontWeight: 800, marginTop: '6px', color: pendingCount > 0 ? '#b45309' : 'var(--ink)' }}>
              {pendingCount}
            </div>
            <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '4px' }}>
              Applications awaiting manager action
            </div>
          </div>

          <div className="panel" style={{ padding: '16px 20px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                On Leave Today
              </span>
              <CalendarDays size={18} style={{ color: 'var(--primary)' }} />
            </div>
            <div style={{ fontSize: '28px', fontWeight: 800, marginTop: '6px', color: 'var(--primary)' }}>
              {todayOnLeave.length}
            </div>
            <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '4px' }}>
              {todayOnLeave.length ? `${todayOnLeave.map(r => r.employee?.firstName).join(', ')}` : 'Full team attendance today'}
            </div>
          </div>

          <div className="panel" style={{ padding: '16px 20px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                Approved Cycle
              </span>
              <CheckCircle2 size={18} style={{ color: '#16a34a' }} />
            </div>
            <div style={{ fontSize: '28px', fontWeight: 800, marginTop: '6px', color: '#16a34a' }}>
              {teamRequests.filter(r => r.status === 'approved').length}
            </div>
            <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '4px' }}>
              Sanctioned time-off requests
            </div>
          </div>

          <div className="panel" style={{ padding: '16px 20px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                Active Quotas
              </span>
              <ShieldCheck size={18} style={{ color: 'var(--primary)' }} />
            </div>
            <div style={{ fontSize: '28px', fontWeight: 800, marginTop: '6px', color: 'var(--ink)' }}>
              {leaveTypes.length}
            </div>
            <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '4px' }}>
              Statutory categories configured
            </div>
          </div>
        </div>
      )}

      {/* ── EMPLOYEE LEAVE BALANCE CARDS ── */}
      {isEmployee && (
        <section style={{ marginBottom: '28px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
            <h3 style={{ margin: 0, fontSize: '14px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--text-muted)' }}>
              My Leave Balances & Annual Quotas
            </h3>
            <button
              type="button"
              className="text-button"
              onClick={loadData}
              style={{ fontSize: '13px', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
            >
              <RefreshCw size={13} /> Refresh
            </button>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: '16px' }}>
            {balances.map(b => {
              const consumedPct = Math.min(100, Math.round(((b.consumed + b.reserved) / (b.annualQuota || 1)) * 100));
              return (
                <div
                  key={b.leaveTypeId}
                  className="panel"
                  style={{
                    background: 'var(--surface)',
                    padding: '20px',
                    borderRadius: '12px',
                    border: '1px solid var(--border)',
                    boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                      <span style={{ fontWeight: 700, fontSize: '15px', color: 'var(--ink)' }}>{b.name}</span>
                      <span className="count-pill" style={{ fontWeight: 700 }}>{b.code}</span>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px' }}>
                      <span style={{ fontSize: '32px', fontWeight: 800, color: 'var(--primary)', lineHeight: 1 }}>
                        {b.available}
                      </span>
                      <span style={{ fontSize: '14px', fontWeight: 500, color: 'var(--text-muted)' }}>
                        days available
                      </span>
                    </div>

                    {/* Progress Bar */}
                    <div style={{ width: '100%', height: '6px', background: '#e2e8f0', borderRadius: '3px', margin: '14px 0 10px', overflow: 'hidden' }}>
                      <div
                        style={{
                          width: `${consumedPct}%`,
                          height: '100%',
                          background: consumedPct > 85 ? '#ef4444' : 'var(--primary)',
                          borderRadius: '3px',
                          transition: 'width 0.3s ease',
                        }}
                      />
                    </div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '6px', paddingTop: '10px', borderTop: '1px solid var(--border)', fontSize: '11px', color: 'var(--text-muted)' }}>
                    <div>
                      <span>Annual:</span> <strong style={{ color: 'var(--ink)' }}>{b.annualQuota}d</strong>
                    </div>
                    <div>
                      <span>Used:</span> <strong style={{ color: '#16a34a' }}>{b.consumed}d</strong>
                    </div>
                    <div>
                      <span>Pending:</span> <strong style={{ color: '#d97706' }}>{b.reserved}d</strong>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* ── SECTION NAV TABS ── */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border)', marginBottom: '20px', flexWrap: 'wrap', gap: '12px' }}>
        <div style={{ display: 'flex', gap: '8px' }}>
          {isManager && (
            <button
              type="button"
              className={`button ${activeTab === 'approvals' ? 'button-primary' : 'button-secondary'}`}
              onClick={() => setActiveTab('approvals')}
              style={{ padding: '8px 16px', fontSize: '13px' }}
            >
              <Users size={16} />
              Team Approvals Queue
              {pendingCount > 0 && (
                <span style={{ background: '#fee2e2', color: '#b91c1c', borderRadius: '10px', padding: '1px 7px', fontSize: '11px', fontWeight: 700, marginLeft: '4px' }}>
                  {pendingCount}
                </span>
              )}
            </button>
          )}

          {isManager && (
            <button
              type="button"
              className={`button ${activeTab === 'roster' ? 'button-primary' : 'button-secondary'}`}
              onClick={() => setActiveTab('roster')}
              style={{ padding: '8px 16px', fontSize: '13px' }}
            >
              <Users size={16} />
              Company Leave Roster
            </button>
          )}

          <button
            type="button"
            className={`button ${activeTab === 'my_leaves' ? 'button-primary' : 'button-secondary'}`}
            onClick={() => setActiveTab('my_leaves')}
            style={{ padding: '8px 16px', fontSize: '13px' }}
          >
            <User size={16} />
            {isManager ? 'My Personal Applications' : 'My Leave Requests'}
          </button>

          <button
            type="button"
            className={`button ${activeTab === 'holidays' ? 'button-primary' : 'button-secondary'}`}
            onClick={() => setActiveTab('holidays')}
            style={{ padding: '8px 16px', fontSize: '13px' }}
          >
            <Calendar size={16} />
            Public Holidays 2026
          </button>
        </div>

        {/* Global Search Bar */}
        {(activeTab === 'approvals' || activeTab === 'roster') && (
          <div style={{ position: 'relative', minWidth: '240px' }}>
            <Search size={15} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
            <input
              type="text"
              placeholder="Search employee or code…"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              style={{
                width: '100%',
                paddingLeft: '32px',
                height: '36px',
                fontSize: '13px',
                borderRadius: '8px',
                border: '1px solid var(--border)',
                background: 'var(--surface)',
              }}
            />
          </div>
        )}
      </div>

      {/* ── TAB 1: TEAM APPROVALS QUEUE (FOR ADMINS / MANAGERS) ── */}
      {isManager && activeTab === 'approvals' && (
        <section className="panel" style={{ padding: '0', overflow: 'hidden' }}>
          {/* Header with status filters */}
          <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
            <div>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700 }}>Team Leave Applications</h3>
              <p className="quiet-note" style={{ margin: '2px 0 0' }}>
                Approve or decline leave requests submitted by staff members. Approved leaves automatically sync with daily attendance.
              </p>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Filter size={15} style={{ color: 'var(--text-muted)' }} />
              {(['pending', 'approved', 'rejected', 'all'] as const).map(st => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`button ${statusFilter === st ? 'button-primary' : 'button-secondary'}`}
                  style={{
                    padding: '4px 10px',
                    fontSize: '12px',
                    textTransform: 'capitalize',
                    background: statusFilter === st ? undefined : '#f8fafc',
                  }}
                >
                  {st === 'all' ? 'All Requests' : st}
                </button>
              ))}
            </div>
          </div>

          {filteredTeamRequests.length > 0 ? (
            <div className="table-scroll">
              <table className="directory-table">
                <thead>
                  <tr>
                    <th>Employee</th>
                    <th>Leave Category</th>
                    <th>Dates & Duration</th>
                    <th>Reason Given</th>
                    <th>Applied On</th>
                    <th>Status</th>
                    <th style={{ textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredTeamRequests.map(req => {
                    const isPending = req.status === 'pending';
                    return (
                      <tr key={req.id}>
                        <td>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                            <Avatar name={`${req.employee?.firstName || ''} ${req.employee?.lastName || ''}`} />
                            <div>
                              <strong>{req.employee?.firstName} {req.employee?.lastName}</strong>
                              <div className="quiet-note" style={{ fontSize: '11px' }}>
                                {req.employee?.employeeCode} · {req.employee?.department}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td>
                          <span className="count-pill" style={{ fontWeight: 600 }}>
                            {req.leaveType?.name ?? 'Leave'} ({req.leaveType?.code})
                          </span>
                        </td>
                        <td>
                          <div style={{ fontWeight: 600, color: 'var(--ink)' }}>
                            {formatDate(req.startDate)} {req.startDate !== req.endDate ? `to ${formatDate(req.endDate)}` : ''}
                          </div>
                          <div className="quiet-note" style={{ fontSize: '11px' }}>
                            {req.requestedDays} {req.requestedDays === 1 ? 'day' : 'days'}
                            {req.dayType === 'first_half' && ' · Morning Half'}
                            {req.dayType === 'second_half' && ' · Afternoon Half'}
                          </div>
                        </td>
                        <td style={{ maxWidth: '240px' }}>
                          <span style={{ fontSize: '13px' }} title={req.reason}>{req.reason}</span>
                        </td>
                        <td className="date-cell">
                          {new Date(req.createdAt).toLocaleDateString('en-IN', {
                            day: '2-digit',
                            month: 'short',
                          })}
                        </td>
                        <td>
                          <span
                            className={`badge ${
                              req.status === 'approved'
                                ? 'badge-active'
                                : req.status === 'pending'
                                ? 'badge-invited'
                                : 'badge-inactive'
                            }`}
                            style={{ textTransform: 'uppercase', fontWeight: 700 }}
                          >
                            {req.status}
                          </span>
                          {req.decisionReason && (
                            <div className="quiet-note" style={{ fontSize: '11px', marginTop: '2px' }}>
                              {req.decisionReason}
                            </div>
                          )}
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          {isPending ? (
                            <div style={{ display: 'inline-flex', gap: '8px' }}>
                              <button
                                type="button"
                                className="button button-primary"
                                style={{ padding: '5px 12px', fontSize: '12px', background: '#16a34a', borderColor: '#15803d' }}
                                disabled={actionBusy === req.id}
                                onClick={() => handleApprove(req)}
                              >
                                <Check size={14} /> Approve
                              </button>
                              <button
                                type="button"
                                className="button button-secondary"
                                style={{ padding: '5px 12px', fontSize: '12px', color: '#dc2626', borderColor: '#fca5a5' }}
                                disabled={actionBusy === req.id}
                                onClick={() => setRejectModalData({
                                  id: req.id,
                                  employeeName: `${req.employee?.firstName || ''} ${req.employee?.lastName || ''}`,
                                  dates: `${formatDate(req.startDate)} to ${formatDate(req.endDate)}`,
                                })}
                              >
                                <X size={14} /> Decline
                              </button>
                            </div>
                          ) : (
                            <span className="quiet-note" style={{ fontSize: '12px' }}>
                              Processed
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div style={{ padding: '48px 24px', textAlign: 'center' }}>
              <Empty
                title={statusFilter === 'pending' ? 'No pending leave applications' : 'No leave records found'}
                description={
                  statusFilter === 'pending'
                    ? 'All employee leave requests have been reviewed and decided.'
                    : 'Try changing your status filter or search keywords.'
                }
              />
            </div>
          )}
        </section>
      )}

      {/* ── TAB 2: COMPANY LEAVE ROSTER (ADMINS / MANAGERS) ── */}
      {isManager && activeTab === 'roster' && (
        <section className="panel" style={{ padding: 0, overflow: 'hidden' }}>
          <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700 }}>Company Leave Balances Directory</h3>
              <p className="quiet-note" style={{ margin: '2px 0 0' }}>
                Full overview of active employee quotas and leave utilization across the organization.
              </p>
            </div>
          </div>

          {filteredRoster.length > 0 ? (
            <div className="table-scroll">
              <table className="directory-table">
                <thead>
                  <tr>
                    <th>Employee</th>
                    <th>Department</th>
                    <th>Casual Leave (CL)</th>
                    <th>Earned Leave (EL)</th>
                    <th>Sick Leave (SL)</th>
                    <th>Comp Off / Other</th>
                    <th style={{ textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRoster.map(item => {
                    const cl = item.balances.find(b => b.code === 'CL');
                    const el = item.balances.find(b => b.code === 'EL');
                    const sl = item.balances.find(b => b.code === 'SL');
                    const comp = item.balances.find(b => b.code === 'COMP');

                    return (
                      <tr key={item.employee.id}>
                        <td>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                            <Avatar name={`${item.employee.firstName} ${item.employee.lastName}`} />
                            <div>
                              <strong>{item.employee.firstName} {item.employee.lastName}</strong>
                              <div className="quiet-note">{item.employee.employeeCode} · {item.employee.designation || 'Staff'}</div>
                            </div>
                          </div>
                        </td>
                        <td>{item.employee.department}</td>
                        <td>
                          <span style={{ fontWeight: 700, color: 'var(--primary)' }}>
                            {cl?.available ?? 0}
                          </span>
                          <span className="quiet-note"> / {cl?.annualQuota ?? 12}d</span>
                        </td>
                        <td>
                          <span style={{ fontWeight: 700, color: 'var(--primary)' }}>
                            {el?.available ?? 0}
                          </span>
                          <span className="quiet-note"> / {el?.annualQuota ?? 15}d</span>
                        </td>
                        <td>
                          <span style={{ fontWeight: 700, color: 'var(--primary)' }}>
                            {sl?.available ?? 0}
                          </span>
                          <span className="quiet-note"> / {sl?.annualQuota ?? 10}d</span>
                        </td>
                        <td>
                          <span style={{ fontWeight: 700, color: 'var(--primary)' }}>
                            {comp?.available ?? 0}
                          </span>
                          <span className="quiet-note"> available</span>
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          <button
                            type="button"
                            className="button button-secondary"
                            style={{ fontSize: '12px', padding: '4px 10px' }}
                            onClick={() => {
                              setAdjustTargetEmpId(item.employee.id);
                              setAdjustError('');
                              setAdjustDrawerOpen(true);
                            }}
                          >
                            <SlidersHorizontal size={13} /> Adjust
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div style={{ padding: '48px 24px', textAlign: 'center' }}>
              <Empty
                title="No employees found"
                description="No active employees matched your search query."
              />
            </div>
          )}
        </section>
      )}

      {/* ── TAB 3: PERSONAL LEAVE APPLICATIONS (ESS VIEW) ── */}
      {activeTab === 'my_leaves' && (
        <section className="panel" style={{ padding: 0, overflow: 'hidden' }}>
          <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
            <div>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700 }}>
                {isManager ? 'My Personal Leave Applications' : 'My Leave Applications'}
              </h3>
              <p className="quiet-note" style={{ margin: '2px 0 0' }}>
                Track the status of your submitted time-off requests and manage cancellations.
              </p>
            </div>

            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <Filter size={15} style={{ color: 'var(--text-muted)' }} />
              {(['all', 'pending', 'approved', 'rejected'] as const).map(st => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`button ${statusFilter === st ? 'button-primary' : 'button-secondary'}`}
                  style={{
                    padding: '4px 10px',
                    fontSize: '12px',
                    textTransform: 'capitalize',
                    background: statusFilter === st ? undefined : '#f8fafc',
                  }}
                >
                  {st === 'all' ? 'All' : st}
                </button>
              ))}
            </div>
          </div>

          {filteredMyRequests.length > 0 ? (
            <div className="table-scroll">
              <table className="directory-table">
                <thead>
                  <tr>
                    <th>Category</th>
                    <th>Date Range</th>
                    <th>Total Days</th>
                    <th>Reason</th>
                    <th>Applied On</th>
                    <th>Status</th>
                    <th style={{ textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredMyRequests.map(req => {
                    const isPending = req.status === 'pending';
                    return (
                      <tr key={req.id}>
                        <td>
                          <strong>{req.leaveType?.name ?? 'Leave'}</strong>
                          <div className="quiet-note">{req.leaveType?.code}</div>
                        </td>
                        <td className="date-cell">
                          <div style={{ fontWeight: 600 }}>
                            {formatDate(req.startDate)} {req.startDate !== req.endDate ? `to ${formatDate(req.endDate)}` : ''}
                          </div>
                          {req.dayType !== 'full' && (
                            <span className="count-pill" style={{ fontSize: '10px' }}>
                              {req.dayType === 'first_half' ? 'First Half (0.5d)' : 'Second Half (0.5d)'}
                            </span>
                          )}
                        </td>
                        <td style={{ fontWeight: 700, color: 'var(--ink)' }}>
                          {req.requestedDays} {req.requestedDays === 1 ? 'day' : 'days'}
                        </td>
                        <td style={{ maxWidth: '220px' }}>
                          <span style={{ fontSize: '13px' }} title={req.reason}>{req.reason}</span>
                        </td>
                        <td className="date-cell">
                          {new Date(req.createdAt).toLocaleDateString('en-IN', {
                            day: '2-digit',
                            month: 'short',
                            year: 'numeric',
                          })}
                        </td>
                        <td>
                          <span
                            className={`badge ${
                              req.status === 'approved'
                                ? 'badge-active'
                                : req.status === 'pending'
                                ? 'badge-invited'
                                : 'badge-inactive'
                            }`}
                            style={{ textTransform: 'uppercase', fontWeight: 700 }}
                          >
                            {req.status}
                          </span>
                          {req.decisionReason && (
                            <div className="quiet-note" style={{ fontSize: '11px', marginTop: '2px' }}>
                              Note: {req.decisionReason}
                            </div>
                          )}
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          {isPending ? (
                            <button
                              type="button"
                              className="button button-secondary"
                              style={{ padding: '4px 10px', fontSize: '12px', color: '#b91c1c', borderColor: '#fca5a5' }}
                              disabled={actionBusy === req.id}
                              onClick={() => handleCancelRequest(req.id)}
                            >
                              Withdraw
                            </button>
                          ) : (
                            <span className="quiet-note" style={{ fontSize: '12px' }}>
                              {req.status === 'approved' ? 'Sanctioned' : 'Closed'}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div style={{ padding: '48px 24px', textAlign: 'center' }}>
              <Empty
                title="No leave applications found"
                description="You haven't submitted any leave requests matching the active filter."
                action={
                  <button
                    type="button"
                    className="button button-primary"
                    onClick={() => {
                      setFormError('');
                      setDrawerOpen(true);
                    }}
                  >
                    <Plus size={16} /> Apply for leave
                  </button>
                }
              />
            </div>
          )}
        </section>
      )}

      {/* ── TAB 4: PUBLIC & COMPANY HOLIDAYS ── */}
      {activeTab === 'holidays' && (
        <section className="panel" style={{ padding: 0, overflow: 'hidden' }}>
          <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--border)' }}>
            <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700 }}>Official Company & Public Holidays (2026)</h3>
            <p className="quiet-note" style={{ margin: '2px 0 0' }}>
              Public holidays do not count towards your annual paid leave quota deduction. Plan your leaves around long weekends.
            </p>
          </div>

          <div className="table-scroll">
            <table className="directory-table">
              <thead>
                <tr>
                  <th>Holiday Name</th>
                  <th>Date</th>
                  <th>Day of Week</th>
                  <th>Category</th>
                </tr>
              </thead>
              <tbody>
                {holidays.map(h => (
                  <tr key={h.id}>
                    <td>
                      <strong>{h.name}</strong>
                    </td>
                    <td className="date-cell" style={{ fontWeight: 600 }}>
                      {formatDate(h.date)}
                    </td>
                    <td>{h.dayOfWeek}</td>
                    <td>
                      <span className={`badge ${h.type === 'national' ? 'badge-active' : 'badge-invited'}`}>
                        {humanize(h.type)}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* ── MODAL: DECLINE / REJECT LEAVE WITH REASON ── */}
      {rejectModalData && (
        <div className="modal-backdrop" style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.6)', backdropFilter: 'blur(2px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1050 }}>
          <div className="panel" style={{ width: '100%', maxWidth: '480px', padding: '24px', boxShadow: 'var(--shadow-xl)', margin: '16px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#dc2626' }}>
                <XCircle size={20} />
                <h3 style={{ margin: 0, fontSize: '17px', color: 'var(--ink)' }}>Decline Leave Request</h3>
              </div>
              <button
                type="button"
                className="icon-button"
                onClick={() => setRejectModalData(null)}
              >
                <X size={18} />
              </button>
            </div>

            <p style={{ fontSize: '14px', lineHeight: 1.5, color: 'var(--text-muted)', marginBottom: '16px' }}>
              You are declining the leave request for <strong>{rejectModalData.employeeName}</strong> ({rejectModalData.dates}).
              Reserved leave quota will be returned to their balance.
            </p>

            <form onSubmit={handleConfirmReject}>
              <Field label="Reason for Decline" hint="This explanation will be shared with the employee.">
                <textarea
                  rows={3}
                  required
                  placeholder="e.g. Critical customer release milestone, insufficient team coverage..."
                  value={rejectionReasonInput}
                  onChange={e => setRejectionReasonInput(e.target.value)}
                  style={{ width: '100%', padding: '10px', borderRadius: '8px', border: '1px solid var(--border)' }}
                />
              </Field>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '20px' }}>
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => setRejectModalData(null)}
                  disabled={actionBusy !== null}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="button"
                  style={{ background: '#dc2626', color: '#fff', border: 'none' }}
                  disabled={actionBusy !== null}
                >
                  {actionBusy !== null ? 'Declining…' : 'Confirm Decline'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── DRAWER: APPLY FOR LEAVE (ESS) ── */}
      {drawerOpen && (
        <Drawer
          title="Apply for Leave"
          subtitle="Submit time-off request against your accrued annual quota."
          close={() => setDrawerOpen(false)}
        >
          <form onSubmit={handleApply} className="drawer-form">
            {formError && (
              <div className="error-notice" role="alert" style={{ marginBottom: '16px' }}>
                <AlertCircle size={18} />
                <span>{formError}</span>
              </div>
            )}

            <Field label="Leave Category">
              <select
                value={selectedTypeId}
                onChange={e => setSelectedTypeId(e.target.value)}
                required
              >
                {leaveTypes.map(lt => {
                  const b = balances.find(item => item.leaveTypeId === lt.id);
                  return (
                    <option key={lt.id} value={lt.id}>
                      {lt.name} ({lt.code}) — {b ? `${b.available} days left` : 'Active'}
                    </option>
                  );
                })}
              </select>
            </Field>

            {selectedBalance && (
              <div style={{ background: '#f8fafc', padding: '12px 14px', borderRadius: '8px', border: '1px solid var(--border)', fontSize: '13px', marginBottom: '16px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                  <span>Currently Available:</span>
                  <strong style={{ color: 'var(--primary)', fontSize: '14px' }}>{selectedBalance.available} days</strong>
                </div>
                <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                  Annual Quota: {selectedBalance.annualQuota}d · Consumed: {selectedBalance.consumed}d · On Hold: {selectedBalance.reserved}d
                </div>
              </div>
            )}

            {/* Day Type Toggle (Full Day vs Half Day) */}
            <div style={{ marginBottom: '16px' }}>
              <label style={{ fontSize: '13px', fontWeight: 600, display: 'block', marginBottom: '6px' }}>
                Duration Type
              </label>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px' }}>
                <button
                  type="button"
                  onClick={() => setDayType('full')}
                  className={`button ${dayType === 'full' ? 'button-primary' : 'button-secondary'}`}
                  style={{ fontSize: '12px', padding: '8px 6px', justifyContent: 'center' }}
                >
                  <Sun size={14} /> Full Day
                </button>
                <button
                  type="button"
                  onClick={() => setDayType('first_half')}
                  className={`button ${dayType === 'first_half' ? 'button-primary' : 'button-secondary'}`}
                  style={{ fontSize: '12px', padding: '8px 6px', justifyContent: 'center' }}
                >
                  <Sunrise size={14} /> First Half (0.5d)
                </button>
                <button
                  type="button"
                  onClick={() => setDayType('second_half')}
                  className={`button ${dayType === 'second_half' ? 'button-primary' : 'button-secondary'}`}
                  style={{ fontSize: '12px', padding: '8px 6px', justifyContent: 'center' }}
                >
                  <Sunset size={14} /> Second Half (0.5d)
                </button>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
              <Field label="Start Date">
                <input
                  type="date"
                  value={startDate}
                  onChange={e => {
                    setStartDate(e.target.value);
                    if (dayType !== 'full' || endDate < e.target.value) {
                      setEndDate(e.target.value);
                    }
                  }}
                  required
                />
              </Field>

              <Field label="End Date">
                <input
                  type="date"
                  value={endDate}
                  disabled={dayType !== 'full'}
                  onChange={e => setEndDate(e.target.value)}
                  required
                />
              </Field>
            </div>

            {calculatedDays > 0 && (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: '8px', padding: '10px 14px', marginBottom: '16px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#1e40af', fontSize: '13px' }}>
                  <Calendar size={16} />
                  <span>Total Leave Duration: <strong>{calculatedDays} {calculatedDays === 1 ? 'day' : 'days'}</strong></span>
                </div>
                {selectedBalance && calculatedDays > selectedBalance.available && (
                  <span style={{ color: '#b91c1c', fontSize: '11px', fontWeight: 700 }}>
                    Exceeds Available Balance!
                  </span>
                )}
              </div>
            )}

            {/* Quick Reason Suggestions */}
            <div style={{ marginBottom: '8px' }}>
              <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                Quick Presets:
              </span>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '6px' }}>
                {reasonPresets.map(preset => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setReason(preset)}
                    style={{
                      background: 'var(--surface-muted, #f1f5f9)',
                      border: '1px solid var(--border)',
                      padding: '3px 8px',
                      borderRadius: '6px',
                      fontSize: '11px',
                      cursor: 'pointer',
                    }}
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>

            <Field label="Reason for Leave" hint="Brief explanation for your manager and HR records.">
              <textarea
                rows={3}
                value={reason}
                onChange={e => setReason(e.target.value)}
                placeholder="Explain the reason for your time-off request…"
                required
              />
            </Field>

            <div className="drawer-actions" style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px', marginTop: '24px' }}>
              <button
                type="button"
                className="button button-secondary"
                onClick={() => setDrawerOpen(false)}
                disabled={submitting}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="button button-primary"
                disabled={submitting || (selectedBalance ? calculatedDays > selectedBalance.available : false)}
              >
                {submitting ? 'Submitting…' : 'Submit Leave Request'}
              </button>
            </div>
          </form>
        </Drawer>
      )}

      {/* ── DRAWER: ADJUST LEAVE BALANCE (ADMIN / SUPER ADMIN) ── */}
      {adjustDrawerOpen && isManager && (
        <Drawer
          title="Adjust Employee Leave Quota"
          subtitle="Credit compensatory offs or adjust annual leave allocations."
          close={() => setAdjustDrawerOpen(false)}
        >
          <form onSubmit={handleAdjustSubmit} className="drawer-form">
            {adjustError && (
              <div className="error-notice" role="alert" style={{ marginBottom: '16px' }}>
                <AlertCircle size={18} />
                <span>{adjustError}</span>
              </div>
            )}

            <Field label="Select Employee">
              <select
                value={adjustTargetEmpId}
                onChange={e => setAdjustTargetEmpId(e.target.value)}
                required
              >
                {roster.map(item => (
                  <option key={item.employee.id} value={item.employee.id}>
                    {item.employee.firstName} {item.employee.lastName} ({item.employee.employeeCode}) — {item.employee.department}
                  </option>
                ))}
              </select>
            </Field>

            <Field label="Leave Category">
              <select
                value={adjustTypeId}
                onChange={e => setAdjustTypeId(e.target.value)}
                required
              >
                {leaveTypes.map(lt => (
                  <option key={lt.id} value={lt.id}>
                    {lt.name} ({lt.code})
                  </option>
                ))}
              </select>
            </Field>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
              <Field label="Adjustment Action">
                <select
                  value={adjustType}
                  onChange={e => setAdjustType(e.target.value as 'credit' | 'debit')}
                  required
                >
                  <option value="credit">Credit (+) Add to balance</option>
                  <option value="debit">Debit (-) Deduct from balance</option>
                </select>
              </Field>

              <Field label="Number of Days">
                <input
                  type="number"
                  step="0.5"
                  min="0.5"
                  max="30"
                  value={adjustDays}
                  onChange={e => setAdjustDays(parseFloat(e.target.value) || 0)}
                  required
                />
              </Field>
            </div>

            <Field label="Reason for Adjustment" hint="Mandatory audit trail note explaining this manual balance adjustment.">
              <textarea
                rows={3}
                value={adjustReason}
                onChange={e => setAdjustReason(e.target.value)}
                placeholder="e.g. Compensatory off for weekend deployment, correction of opening balance..."
                required
              />
            </Field>

            <div className="drawer-actions" style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px', marginTop: '24px' }}>
              <button
                type="button"
                className="button button-secondary"
                onClick={() => setAdjustDrawerOpen(false)}
                disabled={adjustSubmitting}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="button button-primary"
                disabled={adjustSubmitting}
              >
                {adjustSubmitting ? 'Adjusting…' : 'Apply Adjustment'}
              </button>
            </div>
          </form>
        </Drawer>
      )}
    </div>
  );
}
