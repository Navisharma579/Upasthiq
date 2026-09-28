import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import {
  AlertCircle,
  Calendar,
  Check,
  CheckCircle2,
  Plus,
  RefreshCw,
  X,
} from 'lucide-react';
import type {
  LeaveBalanceSummary,
  LeaveRequest,
  LeaveType,
  Session,
} from '@upasthiq/contracts';
import { api, messageOf } from './api';
import { Drawer, Empty, ErrorNotice, Field, Loading, SectionTitle } from './components';
import { formatDate } from './format';

interface LeavesProps {
  session: Session;
}

export function Leaves({ session }: LeavesProps) {
  const [balances, setBalances] = useState<LeaveBalanceSummary[]>([]);
  const [leaveTypes, setLeaveTypes] = useState<LeaveType[]>([]);
  const [myRequests, setMyRequests] = useState<LeaveRequest[]>([]);
  const [teamRequests, setTeamRequests] = useState<LeaveRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [successNotice, setSuccessNotice] = useState('');

  // Apply Leave Drawer State
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedTypeId, setSelectedTypeId] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  // Decision State
  const [actionBusy, setActionBusy] = useState<string | null>(null);

  const role = session.user.role;
  const isManager = ['owner', 'hr', 'manager', 'payroll_admin'].includes(role);
  const isEmployee = Boolean(session.user.employeeId);

  async function loadData() {
    setLoading(true);
    setError('');
    try {
      const promises: Promise<unknown>[] = [
        api<{ items: LeaveType[] }>('/leaves/types').then(res => setLeaveTypes(res.items)),
      ];

      if (isEmployee) {
        promises.push(
          api<{ balances: LeaveBalanceSummary[] }>('/leaves/balances').then(res => setBalances(res.balances)),
          api<{ items: LeaveRequest[]; total: number }>('/leaves/requests').then(res => setMyRequests(res.items))
        );
      }

      if (isManager) {
        promises.push(
          api<{ items: LeaveRequest[]; total: number }>('/leaves/requests').then(res => {
            if (isEmployee) {
              setTeamRequests(res.items.filter(r => r.employeeId !== session.user.employeeId));
            } else {
              setTeamRequests(res.items);
            }
          })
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
    const tomorrow = new Date(Date.now() + 24 * 3600 * 1000).toISOString().slice(0, 10);
    setStartDate(tomorrow);
    setEndDate(tomorrow);
  }, [session.user.employeeId]);

  useEffect(() => {
    if (leaveTypes.length > 0 && !selectedTypeId) {
      setSelectedTypeId(leaveTypes[0].id);
    }
  }, [leaveTypes, selectedTypeId]);

  let calculatedDays = 0;
  if (startDate && endDate && startDate <= endDate) {
    const s = Date.parse(`${startDate}T00:00:00.000Z`);
    const e = Date.parse(`${endDate}T00:00:00.000Z`);
    calculatedDays = Math.round((e - s) / (24 * 3600 * 1000)) + 1;
  }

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
    if (reason.trim().length < 3) {
      setFormError('Please provide a reason with at least 3 characters.');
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
          reason: reason.trim(),
        },
      });
      setDrawerOpen(false);
      setReason('');
      setSuccessNotice('Leave application submitted successfully for review.');
      await loadData();
    } catch (err) {
      setFormError(messageOf(err));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCancelRequest(id: string) {
    if (!window.confirm('Are you sure you want to cancel this leave application?')) return;
    setActionBusy(id);
    setError('');
    try {
      await api(`/leaves/requests/${id}/cancel`, { method: 'POST', body: {} });
      setSuccessNotice('Leave request cancelled and quota reserved has been restored.');
      await loadData();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setActionBusy(null);
    }
  }

  async function handleDecideRequest(id: string, decision: 'approve' | 'reject') {
    const actionLabel = decision === 'approve' ? 'approve' : 'reject';
    let decisionReason: string | undefined;
    if (decision === 'reject') {
      const input = window.prompt('Please provide a reason for rejection:');
      if (input === null) return;
      decisionReason = input.trim();
    } else {
      if (!window.confirm(`Are you sure you want to ${actionLabel} this leave request?`)) return;
    }

    setActionBusy(id);
    setError('');
    try {
      await api(`/leaves/requests/${id}/decide`, {
        method: 'POST',
        body: { decision, reason: decisionReason },
      });
      setSuccessNotice(`Leave request successfully ${decision === 'approve' ? 'approved' : 'rejected'}.`);
      await loadData();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setActionBusy(null);
    }
  }

  if (loading) {
    return <Loading label="Loading leave balances and requests…" />;
  }

  const selectedBalance = balances.find(b => b.leaveTypeId === selectedTypeId);

  return (
    <div className="leaves-page">
      <SectionTitle
        eyebrow="TIME OFF & ABSENCE"
        title="Leave Management."
        description="Double-entry leave ledger, automated quota accounting, accruals and manager approvals."
        action={
          isEmployee && (
            <button
              type="button"
              className="button button-primary"
              onClick={() => {
                setFormError('');
                setDrawerOpen(true);
              }}
            >
              <Plus size={17} />
              Apply Leave
            </button>
          )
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
          >
            <X size={16} />
          </button>
        </div>
      )}

      {error && <ErrorNotice message={error} retry={loadData} />}

      {/* Leave Balances Cards */}
      {isEmployee && balances.length > 0 && (
        <section style={{ marginBottom: '28px' }}>
          <h2 style={{ fontSize: '15px', fontWeight: 600, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: '12px' }}>
            Your Available Leave Balances
          </h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '16px' }}>
            {balances.map(b => (
              <div
                key={b.leaveTypeId}
                className="panel"
                style={{
                  background: 'var(--surface)',
                  padding: '20px',
                  borderRadius: '12px',
                  border: '1px solid var(--border)',
                  boxShadow: 'var(--shadow-sm)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                  <span style={{ fontWeight: 600, fontSize: '15px', color: 'var(--ink)' }}>{b.name}</span>
                  <span className="count-pill">{b.code}</span>
                </div>
                <div style={{ fontSize: '32px', fontWeight: 700, color: 'var(--primary)', lineHeight: 1.2 }}>
                  {b.available} <span style={{ fontSize: '14px', fontWeight: 500, color: 'var(--muted)' }}>days left</span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px', marginTop: '16px', paddingTop: '12px', borderTop: '1px solid var(--border)', fontSize: '12px' }}>
                  <div>
                    <span style={{ color: 'var(--muted)' }}>Annual:</span> <strong>{b.annualQuota}</strong>
                  </div>
                  <div>
                    <span style={{ color: 'var(--muted)' }}>Used:</span> <strong>{b.consumed}</strong>
                  </div>
                  <div>
                    <span style={{ color: 'var(--muted)' }}>On Hold:</span> <strong>{b.reserved}</strong>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Team Approval Queue for Managers/HR */}
      {isManager && (
        <section className="panel" style={{ marginBottom: '28px' }}>
          <div className="directory-header">
            <div>
              <h2>Team Leave Requests <span className="count-pill">{teamRequests.length}</span></h2>
              <p>Review, approve, or decline leave applications from your team members.</p>
            </div>
            <button
              type="button"
              className="icon-button"
              title="Refresh queue"
              onClick={loadData}
            >
              <RefreshCw size={16} />
            </button>
          </div>

          {teamRequests.length > 0 ? (
            <div className="table-scroll">
              <table className="directory-table">
                <thead>
                  <tr>
                    <th>Employee</th>
                    <th>Leave Type</th>
                    <th>Dates</th>
                    <th>Days</th>
                    <th>Reason</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {teamRequests.map(req => (
                    <tr key={req.id}>
                      <td>
                        <strong>{req.employee?.firstName} {req.employee?.lastName}</strong>
                        <div className="quiet-note">{req.employee?.employeeCode} · {req.employee?.department}</div>
                      </td>
                      <td>
                        <span className="count-pill">{req.leaveType?.name ?? 'Leave'}</span>
                      </td>
                      <td className="date-cell">
                        {formatDate(req.startDate)} to {formatDate(req.endDate)}
                      </td>
                      <td style={{ fontWeight: 600 }}>{req.requestedDays} d</td>
                      <td style={{ maxWidth: '240px' }} title={req.reason}>
                        {req.reason}
                      </td>
                      <td>
                        <span className={`badge badge-${req.status === 'approved' ? 'active' : req.status === 'pending' ? 'invited' : 'exited'}`}>
                          <i></i>{req.status.toUpperCase()}
                        </span>
                      </td>
                      <td>
                        {req.status === 'pending' ? (
                          <div style={{ display: 'flex', gap: '8px' }}>
                            <button
                              type="button"
                              className="button button-primary"
                              style={{ padding: '4px 10px', fontSize: '12px' }}
                              disabled={actionBusy === req.id}
                              onClick={() => handleDecideRequest(req.id, 'approve')}
                            >
                              <Check size={14} /> Approve
                            </button>
                            <button
                              type="button"
                              className="button button-secondary"
                              style={{ padding: '4px 10px', fontSize: '12px', color: '#dc2626', borderColor: '#fca5a5' }}
                              disabled={actionBusy === req.id}
                              onClick={() => handleDecideRequest(req.id, 'reject')}
                            >
                              <X size={14} /> Reject
                            </button>
                          </div>
                        ) : (
                          <span className="quiet-note">{req.decisionReason || 'Processed'}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="quiet-note" style={{ textAlign: 'center', padding: '24px' }}>
              No pending leave applications from your team.
            </p>
          )}
        </section>
      )}

      {/* Employee Personal Leave History */}
      {isEmployee && (
        <section className="panel">
          <div className="directory-header">
            <div>
              <h2>Your Leave Applications <span className="count-pill">{myRequests.length}</span></h2>
              <p>Chronological record of your applied time off and approval statuses.</p>
            </div>
          </div>

          {myRequests.length > 0 ? (
            <div className="table-scroll">
              <table className="directory-table">
                <thead>
                  <tr>
                    <th>Type</th>
                    <th>Date Range</th>
                    <th>Days</th>
                    <th>Reason</th>
                    <th>Applied On</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {myRequests.map(req => (
                    <tr key={req.id}>
                      <td>
                        <strong>{req.leaveType?.name ?? 'Leave'}</strong>
                      </td>
                      <td className="date-cell">
                        {formatDate(req.startDate)} to {formatDate(req.endDate)}
                      </td>
                      <td style={{ fontWeight: 600 }}>{req.requestedDays} d</td>
                      <td style={{ maxWidth: '240px' }} title={req.reason}>
                        {req.reason}
                      </td>
                      <td className="date-cell">
                        {new Date(req.createdAt).toLocaleDateString('en-IN', {
                          day: '2-digit',
                          month: 'short',
                          year: 'numeric',
                        })}
                      </td>
                      <td>
                        <span className={`badge badge-${req.status === 'approved' ? 'active' : req.status === 'pending' ? 'invited' : 'exited'}`}>
                          <i></i>{req.status.toUpperCase()}
                        </span>
                      </td>
                      <td>
                        {req.status === 'pending' && (
                          <button
                            type="button"
                            className="button button-secondary"
                            style={{ padding: '4px 10px', fontSize: '12px', color: '#b91c1c' }}
                            disabled={actionBusy === req.id}
                            onClick={() => handleCancelRequest(req.id)}
                          >
                            Cancel
                          </button>
                        )}
                        {req.decisionReason && (
                          <div className="quiet-note" style={{ fontSize: '11px' }}>
                            Note: {req.decisionReason}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty
              title="No leave requests yet."
              description="When you take time off, your submitted applications will appear here."
              action={
                <button
                  type="button"
                  className="button button-primary"
                  onClick={() => setDrawerOpen(true)}
                >
                  <Plus size={16} /> Apply for leave
                </button>
              }
            />
          )}
        </section>
      )}

      {/* Apply Leave Drawer */}
      {drawerOpen && (
        <Drawer
          title="Apply for Leave"
          subtitle="Submit time off request against your accrued annual quota."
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
                      {lt.name} ({lt.code}) — {b ? `${b.available} days available` : 'Active'}
                    </option>
                  );
                })}
              </select>
            </Field>

            {selectedBalance && (
              <div style={{ background: 'var(--soft)', padding: '12px 16px', borderRadius: '8px', fontSize: '13px', marginBottom: '16px' }}>
                Currently available: <strong>{selectedBalance.available} days</strong> (Quota: {selectedBalance.annualQuota}d, Consumed: {selectedBalance.consumed}d, Reserved: {selectedBalance.reserved}d)
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
              <Field label="Start Date">
                <input
                  type="date"
                  value={startDate}
                  onChange={e => setStartDate(e.target.value)}
                  required
                />
              </Field>

              <Field label="End Date">
                <input
                  type="date"
                  value={endDate}
                  onChange={e => setEndDate(e.target.value)}
                  required
                />
              </Field>
            </div>

            {calculatedDays > 0 && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--ink)', fontSize: '14px', marginBottom: '16px' }}>
                <Calendar size={16} style={{ color: 'var(--primary)' }} />
                <span>Total Duration: <strong>{calculatedDays} {calculatedDays === 1 ? 'day' : 'days'}</strong></span>
                {selectedBalance && calculatedDays > selectedBalance.available && (
                  <span style={{ color: '#b91c1c', fontSize: '12px', fontWeight: 600 }}>
                    (Exceeds available balance!)
                  </span>
                )}
              </div>
            )}

            <Field label="Reason for Leave" hint="Brief explanation for your manager and HR records.">
              <textarea
                rows={3}
                value={reason}
                onChange={e => setReason(e.target.value)}
                placeholder="e.g. Attending family wedding, visiting doctor..."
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
    </div>
  );
}
