import { useEffect, useState } from 'react';
import {
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  LifeBuoy,
  MessageSquare,
  RefreshCw,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import type {
  AttendanceRegularization,
  LeaveRequest,
  Session,
  Ticket,
} from '@upasthiq/contracts';
import { api, messageOf } from './api';
import { Drawer, Empty, ErrorNotice, Loading, SectionTitle } from './components';
import { formatDate, humanize } from './format';

interface ApprovalsHubProps {
  session: Session;
}

export function ApprovalsHub({ session: _session }: ApprovalsHubProps) {
  const [activeTab, setActiveTab] = useState<'leaves' | 'regularizations' | 'tickets'>('leaves');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [successNotice, setSuccessNotice] = useState('');

  // Lists
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequest[]>([]);
  const [regularizations, setRegularizations] = useState<AttendanceRegularization[]>([]);
  const [tickets, setTickets] = useState<Ticket[]>([]);

  // Regularization multi-select & bulk actions
  const [selectedRegIds, setSelectedRegIds] = useState<string[]>([]);
  const [bulkSubmitting, setBulkSubmitting] = useState(false);
  const [revokeSubmittingId, setRevokeSubmittingId] = useState<string | null>(null);

  // Action state
  const [decisionDrawer, setDecisionDrawer] = useState<{
    type: 'leave' | 'regularization';
    id: string;
    action: 'approve' | 'reject';
    employeeName: string;
    details: string;
  } | null>(null);
  const [decisionReason, setDecisionReason] = useState('');
  const [decisionSubmitting, setDecisionSubmitting] = useState(false);

  // Ticket resolution state
  const [selectedTicket, setSelectedTicket] = useState<Ticket | null>(null);
  const [ticketReply, setTicketReply] = useState('');
  const [ticketStatusUpdate, setTicketStatusUpdate] = useState<'in_progress' | 'resolved' | 'closed'>('in_progress');
  const [ticketSubmitting, setTicketSubmitting] = useState(false);

  // Search & Filters
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'pending' | 'all'>('pending');

  async function loadData() {
    setLoading(true);
    setError('');
    try {
      const [leavesRes, regRes, ticketsRes] = await Promise.all([
        api<{ items: LeaveRequest[]; total: number }>('/leaves/requests').catch(() => ({ items: [], total: 0 })),
        api<{ items: AttendanceRegularization[]; total: number }>('/attendance/regularize').catch(() => ({ items: [], total: 0 })),
        api<{ items: Ticket[]; total: number }>('/tickets').catch(() => ({ items: [], total: 0 })),
      ]);

      setLeaveRequests(leavesRes.items);
      setRegularizations(regRes.items);
      setTickets(ticketsRes.items);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, []);

  // Filtered lists
  const pendingLeaves = leaveRequests.filter(r => r.status === 'pending');
  const displayLeaves = statusFilter === 'pending'
    ? pendingLeaves
    : leaveRequests;
  const filteredLeaves = displayLeaves.filter(r =>
    !searchTerm ||
    r.employee?.firstName.toLowerCase().includes(searchTerm.toLowerCase()) ||
    r.employee?.lastName.toLowerCase().includes(searchTerm.toLowerCase()) ||
    r.employee?.employeeCode.toLowerCase().includes(searchTerm.toLowerCase()) ||
    r.reason.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const pendingRegs = regularizations.filter(r => r.status === 'pending');
  const displayRegs = statusFilter === 'pending'
    ? pendingRegs
    : regularizations;
  const filteredRegs = displayRegs.filter(r =>
    !searchTerm ||
    r.employee?.firstName.toLowerCase().includes(searchTerm.toLowerCase()) ||
    r.employee?.lastName.toLowerCase().includes(searchTerm.toLowerCase()) ||
    r.employee?.employeeCode.toLowerCase().includes(searchTerm.toLowerCase()) ||
    r.reason.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const openTickets = tickets.filter(t => t.status === 'open' || t.status === 'in_progress');
  const displayTickets = statusFilter === 'pending'
    ? openTickets
    : tickets;
  const filteredTickets = displayTickets.filter(t =>
    !searchTerm ||
    t.subject.toLowerCase().includes(searchTerm.toLowerCase()) ||
    t.raisedByName.toLowerCase().includes(searchTerm.toLowerCase()) ||
    t.category.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const pendingFilteredRegIds = filteredRegs.filter(r => r.status === 'pending').map(r => r.id);
  const isAllRegsSelected = pendingFilteredRegIds.length > 0 && pendingFilteredRegIds.every(id => selectedRegIds.includes(id));

  function toggleSelectAllRegs() {
    if (isAllRegsSelected) {
      setSelectedRegIds(prev => prev.filter(id => !pendingFilteredRegIds.includes(id)));
    } else {
      setSelectedRegIds(prev => Array.from(new Set([...prev, ...pendingFilteredRegIds])));
    }
  }

  function toggleSelectReg(id: string) {
    setSelectedRegIds(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
  }

  async function handleBulkDecideRegularizations(decision: 'approve' | 'reject') {
    if (!selectedRegIds.length) return;
    const actionLabel = decision === 'approve' ? 'approve' : 'reject';
    const confirmed = window.confirm(`Are you sure you want to ${actionLabel} ${selectedRegIds.length} regularization request(s)?`);
    if (!confirmed) return;
    setBulkSubmitting(true);
    try {
      await api('/attendance/regularize/bulk-decide', {
        method: 'POST',
        body: {
          ids: selectedRegIds,
          decision,
          reason: `Bulk ${actionLabel}d by Manager`,
        },
      });
      setSuccessNotice(`Successfully ${actionLabel}d ${selectedRegIds.length} regularization request(s).`);
      setSelectedRegIds([]);
      await loadData();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBulkSubmitting(false);
    }
  }

  async function handleRevokeRegularization(id: string) {
    const reason = window.prompt('Enter reason for revoking this decision (attendance will be reverted):', 'Reverted by Manager');
    if (reason === null) return;
    setRevokeSubmittingId(id);
    try {
      await api(`/attendance/regularize/${id}/revoke`, {
        method: 'POST',
        body: {
          reason: reason.trim() || 'Decision revoked by Manager',
        },
      });
      setSuccessNotice('Regularization decision revoked. Attendance reverted successfully.');
      await loadData();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setRevokeSubmittingId(null);
    }
  }

  async function handleConfirmDecision() {
    if (!decisionDrawer) return;
    setDecisionSubmitting(true);
    try {
      if (decisionDrawer.type === 'leave') {
        await api(`/leaves/requests/${decisionDrawer.id}/decide`, {
          method: 'POST',
          body: {
            decision: decisionDrawer.action,
            reason: decisionReason.trim() || undefined,
          },
        });
        setSuccessNotice(`Leave request successfully ${decisionDrawer.action}d.`);
      } else {
        await api(`/attendance/regularize/${decisionDrawer.id}/decide`, {
          method: 'POST',
          body: {
            decision: decisionDrawer.action,
            reason: decisionReason.trim() || undefined,
          },
        });
        setSuccessNotice(`Attendance regularization successfully ${decisionDrawer.action}d.`);
      }

      setDecisionDrawer(null);
      setDecisionReason('');
      await loadData();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setDecisionSubmitting(false);
    }
  }

  async function handleTicketUpdate() {
    if (!selectedTicket) return;
    setTicketSubmitting(true);
    try {
      if (ticketReply.trim()) {
        await api(`/tickets/${selectedTicket.id}/comments`, {
          method: 'POST',
          body: {
            body: ticketReply.trim(),
            isInternal: false,
          },
        });
      }

      await api(`/tickets/${selectedTicket.id}`, {
        method: 'PATCH',
        body: {
          status: ticketStatusUpdate,
          resolution: ticketStatusUpdate === 'resolved' ? ticketReply.trim() || 'Resolved by Manager' : undefined,
        },
      });

      setSuccessNotice(`Helpdesk ticket marked as ${ticketStatusUpdate}.`);
      setSelectedTicket(null);
      setTicketReply('');
      await loadData();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setTicketSubmitting(false);
    }
  }

  return (
    <div className="approvals-hub-page" style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
        <SectionTitle
          eyebrow="ACTION CENTER"
          title="Manager Approvals Hub"
          description="Review, approve, or reject employee leave requests, attendance regularizations, and helpdesk inquiries."
        />

        <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
          <button
            type="button"
            className="button button-secondary"
            onClick={loadData}
            title="Refresh queue"
          >
            <RefreshCw size={15} className={loading ? 'spin' : ''} /> Refresh
          </button>
        </div>
      </div>

      {successNotice && (
        <div style={{ background: '#dcfce7', border: '1px solid #86efac', padding: '12px 16px', borderRadius: '8px', color: '#166534', fontSize: '14px', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <CheckCircle2 size={18} />
          {successNotice}
        </div>
      )}

      {error && <ErrorNotice message={error} retry={loadData} />}

      {/* Nav Tabs with Pending Badges */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px', borderBottom: '1px solid var(--border)', paddingBottom: '12px' }}>
        <div style={{ display: 'flex', gap: '8px' }}>
          <button
            type="button"
            className={`button ${activeTab === 'leaves' ? 'button-primary' : 'button-secondary'}`}
            onClick={() => setActiveTab('leaves')}
          >
            <Calendar size={16} />
            Leave Applications
            {pendingLeaves.length > 0 && (
              <span className="count-pill" style={{ background: '#fef3c7', color: '#92400e', marginLeft: '6px' }}>
                {pendingLeaves.length}
              </span>
            )}
          </button>

          <button
            type="button"
            className={`button ${activeTab === 'regularizations' ? 'button-primary' : 'button-secondary'}`}
            onClick={() => setActiveTab('regularizations')}
          >
            <Clock size={16} />
            Attendance Regularization
            {pendingRegs.length > 0 && (
              <span className="count-pill" style={{ background: '#fef3c7', color: '#92400e', marginLeft: '6px' }}>
                {pendingRegs.length}
              </span>
            )}
          </button>

          <button
            type="button"
            className={`button ${activeTab === 'tickets' ? 'button-primary' : 'button-secondary'}`}
            onClick={() => setActiveTab('tickets')}
          >
            <LifeBuoy size={16} />
            Helpdesk Tickets
            {openTickets.length > 0 && (
              <span className="count-pill" style={{ background: '#fef3c7', color: '#92400e', marginLeft: '6px' }}>
                {openTickets.length}
              </span>
            )}
          </button>
        </div>

        {/* Filter & Search Bar */}
        <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
          <div style={{ display: 'flex', background: 'var(--surface-muted, #f8fafc)', padding: '2px', borderRadius: '8px', border: '1px solid var(--border)' }}>
            <button
              type="button"
              onClick={() => setStatusFilter('pending')}
              style={{
                padding: '4px 10px',
                borderRadius: '6px',
                fontSize: '12px',
                fontWeight: 600,
                background: statusFilter === 'pending' ? '#ffffff' : 'transparent',
                boxShadow: statusFilter === 'pending' ? 'var(--shadow-sm)' : 'none',
              }}
            >
              Pending Only
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('all')}
              style={{
                padding: '4px 10px',
                borderRadius: '6px',
                fontSize: '12px',
                fontWeight: 600,
                background: statusFilter === 'all' ? '#ffffff' : 'transparent',
                boxShadow: statusFilter === 'all' ? 'var(--shadow-sm)' : 'none',
              }}
            >
              All Records
            </button>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', background: '#ffffff', border: '1px solid var(--border)', borderRadius: '8px', padding: '0 10px', height: '34px' }}>
            <Search size={14} style={{ color: 'var(--text-muted)', marginRight: '6px' }} />
            <input
              type="text"
              placeholder="Search employee or query…"
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              style={{ border: 'none', outline: 'none', fontSize: '13px', width: '180px' }}
            />
            {searchTerm && (
              <button type="button" onClick={() => setSearchTerm('')} style={{ color: 'var(--text-muted)' }}>
                <X size={12} />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* TAB 1: LEAVE REQUESTS */}
      {activeTab === 'leaves' && (
        <div className="panel">
          {loading ? (
            <Loading label="Loading leave approval queue…" />
          ) : filteredLeaves.length ? (
            <div className="table-scroll">
              <table className="directory-table">
                <thead>
                  <tr>
                    <th>Employee</th>
                    <th>Leave Type</th>
                    <th>Dates (IST)</th>
                    <th>Days</th>
                    <th>Reason</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredLeaves.map(leave => (
                    <tr key={leave.id}>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <div style={{ width: '32px', height: '32px', borderRadius: '50%', background: 'var(--primary)', color: '#ffffff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 600, fontSize: '12px' }}>
                            {leave.employee?.firstName?.[0] || 'U'}{leave.employee?.lastName?.[0] || ''}
                          </div>
                          <div>
                            <strong>{leave.employee?.firstName} {leave.employee?.lastName}</strong>
                            <div className="quiet-note">{leave.employee?.employeeCode} · {leave.employee?.department}</div>
                          </div>
                        </div>
                      </td>
                      <td>
                        <span className="badge badge-active">{leave.leaveType?.name || 'Leave'}</span>
                      </td>
                      <td className="date-cell">
                        {formatDate(leave.startDate)}
                        {leave.startDate !== leave.endDate && ` – ${formatDate(leave.endDate)}`}
                      </td>
                      <td>
                        <strong>{leave.requestedDays} {leave.requestedDays === 1 ? 'day' : 'days'}</strong>
                      </td>
                      <td style={{ maxWidth: '240px', fontSize: '13px', color: 'var(--text-primary)' }}>
                        {leave.reason}
                      </td>
                      <td>
                        <span className={`badge badge-${leave.status === 'approved' ? 'active' : leave.status === 'rejected' ? 'error' : 'warning'}`}>
                          {humanize(leave.status)}
                        </span>
                      </td>
                      <td>
                        {leave.status === 'pending' ? (
                          <div style={{ display: 'flex', gap: '6px' }}>
                            <button
                              type="button"
                              className="button button-primary"
                              style={{ padding: '4px 10px', fontSize: '12px', background: '#16a34a', borderColor: '#16a34a' }}
                              onClick={() => setDecisionDrawer({
                                type: 'leave',
                                id: leave.id,
                                action: 'approve',
                                employeeName: `${leave.employee?.firstName} ${leave.employee?.lastName}`,
                                details: `${leave.requestedDays} days (${leave.leaveType?.name || 'Leave'}) from ${formatDate(leave.startDate)}`,
                              })}
                            >
                              <Check size={13} /> Approve
                            </button>
                            <button
                              type="button"
                              className="button button-secondary"
                              style={{ padding: '4px 10px', fontSize: '12px', color: '#dc2626', borderColor: '#fca5a5' }}
                              onClick={() => setDecisionDrawer({
                                type: 'leave',
                                id: leave.id,
                                action: 'reject',
                                employeeName: `${leave.employee?.firstName} ${leave.employee?.lastName}`,
                                details: `${leave.requestedDays} days (${leave.leaveType?.name || 'Leave'}) from ${formatDate(leave.startDate)}`,
                              })}
                            >
                              <X size={13} /> Reject
                            </button>
                          </div>
                        ) : (
                          <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                            {leave.decisionReason || 'Decision recorded'}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty
              title="No leave requests pending"
              description="All team leave applications have been reviewed and decided."
            />
          )}
        </div>
      )}

      {/* TAB 2: ATTENDANCE REGULARIZATIONS */}
      {activeTab === 'regularizations' && (
        <div className="panel">
          {/* Bulk Action Bar */}
          {selectedRegIds.length > 0 && (
            <div style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '12px 16px',
              marginBottom: '16px',
              background: '#eff6ff',
              border: '1px solid #bfdbfe',
              borderRadius: '8px',
              flexWrap: 'wrap',
              gap: '12px',
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 600, color: '#1e40af', fontSize: '14px' }}>
                <CheckCircle2 size={18} color="#2563eb" />
                <span>{selectedRegIds.length} request(s) selected</span>
              </div>
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                <button
                  type="button"
                  className="button button-primary"
                  style={{ background: '#16a34a', borderColor: '#16a34a', padding: '6px 14px', fontSize: '13px' }}
                  disabled={bulkSubmitting}
                  onClick={() => handleBulkDecideRegularizations('approve')}
                >
                  <Check size={14} /> Approve Selected ({selectedRegIds.length})
                </button>
                <button
                  type="button"
                  className="button button-secondary"
                  style={{ color: '#dc2626', borderColor: '#fca5a5', padding: '6px 14px', fontSize: '13px' }}
                  disabled={bulkSubmitting}
                  onClick={() => handleBulkDecideRegularizations('reject')}
                >
                  <X size={14} /> Reject Selected ({selectedRegIds.length})
                </button>
                <button
                  type="button"
                  className="button button-secondary"
                  style={{ padding: '6px 12px', fontSize: '13px' }}
                  onClick={() => setSelectedRegIds([])}
                >
                  Clear Selection
                </button>
              </div>
            </div>
          )}

          {loading ? (
            <Loading label="Loading attendance regularization queue…" />
          ) : filteredRegs.length ? (
            <div className="table-scroll">
              <table className="directory-table">
                <thead>
                  <tr>
                    <th style={{ width: '38px', textAlign: 'center' }}>
                      <input
                        type="checkbox"
                        checked={isAllRegsSelected}
                        onChange={toggleSelectAllRegs}
                        disabled={pendingFilteredRegIds.length === 0}
                        title="Select all pending regularizations"
                        style={{ cursor: 'pointer' }}
                      />
                    </th>
                    <th>Employee</th>
                    <th>Date</th>
                    <th>Type</th>
                    <th>Requested Timings</th>
                    <th>Reason</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRegs.map(reg => (
                    <tr key={reg.id}>
                      <td style={{ textAlign: 'center' }}>
                        {reg.status === 'pending' ? (
                          <input
                            type="checkbox"
                            checked={selectedRegIds.includes(reg.id)}
                            onChange={() => toggleSelectReg(reg.id)}
                            style={{ cursor: 'pointer' }}
                          />
                        ) : (
                          <span style={{ color: 'var(--text-muted)' }}>-</span>
                        )}
                      </td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <div style={{ width: '32px', height: '32px', borderRadius: '50%', background: 'var(--navy-light, #1e3a8a)', color: '#ffffff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 600, fontSize: '12px' }}>
                            {reg.employee?.firstName?.[0] || 'U'}{reg.employee?.lastName?.[0] || ''}
                          </div>
                          <div>
                            <strong>{reg.employee?.firstName} {reg.employee?.lastName}</strong>
                            <div className="quiet-note">{reg.employee?.employeeCode} · {reg.employee?.department}</div>
                          </div>
                        </div>
                      </td>
                      <td className="date-cell">
                        <strong>{formatDate(reg.date)}</strong>
                      </td>
                      <td>
                        <span className="badge badge-inactive">
                          {humanize(reg.type)}
                        </span>
                      </td>
                      <td style={{ fontSize: '13px' }}>
                        <div>In: <strong>{reg.requestedIn || '09:00'} IST</strong></div>
                        <div>Out: <strong>{reg.requestedOut || '18:00'} IST</strong></div>
                      </td>
                      <td style={{ maxWidth: '240px', fontSize: '13px', color: 'var(--text-primary)' }}>
                        <div>{reg.reason}</div>
                        {reg.attachmentUrl && (
                          <div style={{ marginTop: '4px' }}>
                            <a
                              href={reg.attachmentUrl}
                              target="_blank"
                              rel="noreferrer"
                              style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '11px', color: '#2563eb', fontWeight: 600, textDecoration: 'underline' }}
                            >
                              📎 View Attached Proof
                            </a>
                          </div>
                        )}
                      </td>
                      <td>
                        <span className={`badge badge-${reg.status === 'approved' ? 'active' : reg.status === 'rejected' ? 'error' : reg.status === 'cancelled' ? 'neutral' : 'warning'}`}>
                          {humanize(reg.status)}
                        </span>
                      </td>
                      <td>
                        {reg.status === 'pending' ? (
                          <div style={{ display: 'flex', gap: '6px' }}>
                            <button
                              type="button"
                              className="button button-primary"
                              style={{ padding: '4px 10px', fontSize: '12px', background: '#16a34a', borderColor: '#16a34a' }}
                              onClick={() => setDecisionDrawer({
                                type: 'regularization',
                                id: reg.id,
                                action: 'approve',
                                employeeName: `${reg.employee?.firstName} ${reg.employee?.lastName}`,
                                details: `${humanize(reg.type)} for ${formatDate(reg.date)}`,
                              })}
                            >
                              <Check size={13} /> Approve
                            </button>
                            <button
                              type="button"
                              className="button button-secondary"
                              style={{ padding: '4px 10px', fontSize: '12px', color: '#dc2626', borderColor: '#fca5a5' }}
                              onClick={() => setDecisionDrawer({
                                type: 'regularization',
                                id: reg.id,
                                action: 'reject',
                                employeeName: `${reg.employee?.firstName} ${reg.employee?.lastName}`,
                                details: `${humanize(reg.type)} for ${formatDate(reg.date)}`,
                              })}
                            >
                              <X size={13} /> Reject
                            </button>
                          </div>
                        ) : reg.status === 'approved' || reg.status === 'rejected' ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', alignItems: 'flex-start' }}>
                            <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                              {reg.decisionReason || 'Decision recorded'}
                            </span>
                            <button
                              type="button"
                              className="button button-secondary"
                              style={{ padding: '2px 8px', fontSize: '11px', color: '#b45309', borderColor: '#fde68a', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                              onClick={() => handleRevokeRegularization(reg.id)}
                              disabled={revokeSubmittingId === reg.id}
                              title="Revert this decision and restore previous attendance status"
                            >
                              <RotateCcw size={11} /> {revokeSubmittingId === reg.id ? 'Revoking…' : 'Revoke'}
                            </button>
                          </div>
                        ) : (
                          <span style={{ fontSize: '12px', color: 'var(--text-muted)', fontStyle: 'italic' }}>
                            Cancelled
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty
              title="No regularization requests pending"
              description="No attendance discrepancy or missed punch appeals waiting for review."
            />
          )}
        </div>
      )}

      {/* TAB 3: HELPDESK TICKETS */}
      {activeTab === 'tickets' && (
        <div className="panel">
          {loading ? (
            <Loading label="Loading helpdesk tickets…" />
          ) : filteredTickets.length ? (
            <div className="table-scroll">
              <table className="directory-table">
                <thead>
                  <tr>
                    <th>Subject</th>
                    <th>Category</th>
                    <th>Raised By</th>
                    <th>Priority</th>
                    <th>Created (IST)</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredTickets.map(t => (
                    <tr key={t.id}>
                      <td>
                        <strong>{t.subject}</strong>
                        <div className="quiet-note" style={{ maxWidth: '300px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {t.description}
                        </div>
                      </td>
                      <td>
                        <span className="badge badge-inactive">{humanize(t.category)}</span>
                      </td>
                      <td>
                        <strong>{t.raisedByName}</strong>
                      </td>
                      <td>
                        <span className={`badge badge-${t.priority === 'high' ? 'error' : t.priority === 'normal' ? 'warning' : 'inactive'}`}>
                          {t.priority.toUpperCase()}
                        </span>
                      </td>
                      <td className="date-cell">{formatDate(t.createdAt)}</td>
                      <td>
                        <span className={`badge badge-${t.status === 'resolved' || t.status === 'closed' ? 'active' : t.status === 'in_progress' ? 'warning' : 'error'}`}>
                          {humanize(t.status)}
                        </span>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="button button-secondary"
                          style={{ padding: '4px 10px', fontSize: '12px' }}
                          onClick={() => {
                            setSelectedTicket(t);
                            setTicketStatusUpdate(t.status === 'open' ? 'in_progress' : t.status === 'in_progress' ? 'resolved' : 'closed');
                          }}
                        >
                          <MessageSquare size={13} /> Respond
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty
              title="No tickets found"
              description="There are no employee support tickets matching your current filter."
            />
          )}
        </div>
      )}

      {/* Decision Drawer (Leave or Regularization) */}
      {decisionDrawer && (
        <Drawer
          title={`${decisionDrawer.action === 'approve' ? 'Approve' : 'Reject'} Request`}
          subtitle={`Reviewing ${decisionDrawer.type === 'leave' ? 'Leave' : 'Attendance Regularization'} for ${decisionDrawer.employeeName}`}
          close={() => setDecisionDrawer(null)}
        >
          <div className="drawer-body" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div style={{ background: 'var(--surface-muted, #f8fafc)', padding: '14px', borderRadius: '8px', border: '1px solid var(--border)' }}>
              <div style={{ fontSize: '12px', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>Request Details</div>
              <div style={{ fontWeight: 600, fontSize: '15px', marginTop: '4px' }}>{decisionDrawer.details}</div>
            </div>

            <div>
              <label style={{ fontSize: '13px', fontWeight: 600, display: 'block', marginBottom: '6px' }}>
                Manager Remarks / Reason for {decisionDrawer.action === 'approve' ? 'Approval' : 'Rejection'}
              </label>
              <textarea
                rows={4}
                placeholder={decisionDrawer.action === 'approve' ? 'Approved as per team schedule.' : 'Please provide justification why this request is rejected…'}
                value={decisionReason}
                onChange={e => setDecisionReason(e.target.value)}
                style={{ width: '100%', padding: '10px', borderRadius: '8px', border: '1px solid var(--border)', fontSize: '14px', fontFamily: 'inherit' }}
              />
            </div>
          </div>

          <div className="drawer-footer">
            <button
              type="button"
              className="button button-secondary"
              onClick={() => setDecisionDrawer(null)}
              disabled={decisionSubmitting}
            >
              Cancel
            </button>
            <button
              type="button"
              className="button button-primary"
              style={{
                background: decisionDrawer.action === 'approve' ? '#16a34a' : '#dc2626',
                borderColor: decisionDrawer.action === 'approve' ? '#16a34a' : '#dc2626',
              }}
              disabled={decisionSubmitting}
              onClick={handleConfirmDecision}
            >
              {decisionSubmitting ? 'Recording…' : `Confirm ${decisionDrawer.action === 'approve' ? 'Approval' : 'Rejection'}`}
            </button>
          </div>
        </Drawer>
      )}

      {/* Ticket Response Drawer */}
      {selectedTicket && (
        <Drawer
          title={`Respond to Ticket #${selectedTicket.id.slice(-6).toUpperCase()}`}
          subtitle={`${selectedTicket.subject} · Raised by ${selectedTicket.raisedByName}`}
          close={() => setSelectedTicket(null)}
        >
          <div className="drawer-body" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div style={{ background: 'var(--surface-muted, #f8fafc)', padding: '14px', borderRadius: '8px', border: '1px solid var(--border)' }}>
              <div style={{ fontSize: '12px', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>Employee Description</div>
              <div style={{ fontSize: '14px', marginTop: '6px', whiteSpace: 'pre-wrap', lineHeight: 1.6 }}>{selectedTicket.description}</div>
            </div>

            <div>
              <label style={{ fontSize: '13px', fontWeight: 600, display: 'block', marginBottom: '6px' }}>Update Status</label>
              <select
                value={ticketStatusUpdate}
                onChange={e => setTicketStatusUpdate(e.target.value as 'in_progress' | 'resolved' | 'closed')}
                style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border)', fontSize: '14px' }}
              >
                <option value="in_progress">In Progress (Investigating)</option>
                <option value="resolved">Resolved (Issue Addressed)</option>
                <option value="closed">Closed</option>
              </select>
            </div>

            <div>
              <label style={{ fontSize: '13px', fontWeight: 600, display: 'block', marginBottom: '6px' }}>Reply / Resolution Note</label>
              <textarea
                rows={4}
                placeholder="Type your response to the employee…"
                value={ticketReply}
                onChange={e => setTicketReply(e.target.value)}
                style={{ width: '100%', padding: '10px', borderRadius: '8px', border: '1px solid var(--border)', fontSize: '14px', fontFamily: 'inherit' }}
              />
            </div>
          </div>

          <div className="drawer-footer">
            <button
              type="button"
              className="button button-secondary"
              onClick={() => setSelectedTicket(null)}
              disabled={ticketSubmitting}
            >
              Cancel
            </button>
            <button
              type="button"
              className="button button-primary"
              disabled={ticketSubmitting}
              onClick={handleTicketUpdate}
            >
              {ticketSubmitting ? 'Updating…' : 'Submit Response'}
            </button>
          </div>
        </Drawer>
      )}
    </div>
  );
}
