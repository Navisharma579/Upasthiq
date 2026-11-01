import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import {
  Bell,
  Calendar,
  Check,
  Clock,
  Download,
  FileText,
  Filter,
  Layers,
  LifeBuoy,
  Plus,
  RotateCcw,
  SunMedium,
  Trash2,
  Upload,
  User,
  X,
} from 'lucide-react';
import type {
  Announcement,
  CompanyHoliday,
  EmployeeDocument,
  SelfServiceRequest,
  Session,
  Shift,
  Ticket,
  TicketCategory,
} from '@upasthiq/contracts';
import { api, messageOf } from './api';
import { Drawer, Empty, ErrorNotice, Field, Loading, SectionTitle } from './components';
import { formatDate, humanize } from './format';

// ─── 1. My Shifts View ────────────────────────────────────────────────────────

export function MyShiftsView({ session }: { session?: Session }) {
  const isPrivileged = Boolean(session?.user.role && ['owner', 'hr', 'manager', 'payroll_admin'].includes(session.user.role));
  const [activeShiftTab, setActiveShiftTab] = useState<'company' | 'my'>(isPrivileged ? 'company' : 'my');

  const [data, setData] = useState<{
    shift: Shift;
    weeklyOffs: string[];
    workDaysPerWeek: number;
    upcomingSchedule: { day: string; shift: string; time: string }[];
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Company shifts state
  const [companyShifts, setCompanyShifts] = useState<Shift[]>([]);
  const [shiftsLoading, setShiftsLoading] = useState(false);
  const [shiftsError, setShiftsError] = useState('');
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [newShift, setNewShift] = useState({
    name: '',
    code: '',
    type: 'fixed' as 'fixed' | 'flexible' | 'rotational',
    startTime: '09:00',
    endTime: '18:00',
    graceMinutes: 15,
    halfDayMinutes: 240,
    fullDayMinutes: 480,
    isOvernight: false,
  });
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');

  function loadCompanyShifts() {
    setShiftsLoading(true);
    setShiftsError('');
    api<{ items: Shift[]; total: number }>('/shifts')
      .then(res => setCompanyShifts(res.items))
      .catch(e => setShiftsError(messageOf(e)))
      .finally(() => setShiftsLoading(false));
  }

  useEffect(() => {
    api<{
      shift: Shift;
      weeklyOffs: string[];
      workDaysPerWeek: number;
      upcomingSchedule: { day: string; shift: string; time: string }[];
    }>('/me/shifts')
      .then(setData)
      .catch(e => setError(messageOf(e)))
      .finally(() => setLoading(false));

    if (isPrivileged) {
      loadCompanyShifts();
    }
  }, [isPrivileged]);

  async function handleCreateShift(e: FormEvent) {
    e.preventDefault();
    setCreating(true);
    setCreateError('');
    try {
      await api('/shifts', {
        method: 'POST',
        body: {
          ...newShift,
          graceMinutes: Number(newShift.graceMinutes),
          halfDayMinutes: Number(newShift.halfDayMinutes),
          fullDayMinutes: Number(newShift.fullDayMinutes),
        },
      });
      setCreateModalOpen(false);
      setNewShift({
        name: '',
        code: '',
        type: 'fixed',
        startTime: '09:00',
        endTime: '18:00',
        graceMinutes: 15,
        halfDayMinutes: 240,
        fullDayMinutes: 480,
        isOvernight: false,
      });
      loadCompanyShifts();
    } catch (err) {
      setCreateError(messageOf(err));
    } finally {
      setCreating(false);
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '16px' }}>
        <SectionTitle
          eyebrow="SCHEDULE & SHIFTS"
          title={isPrivileged && activeShiftTab === 'company' ? 'Company Shift Templates' : 'My Assigned Shift'}
          description={isPrivileged && activeShiftTab === 'company' ? 'Manage organization shift timings, grace periods and rules.' : 'View your scheduled shift timings, grace periods and weekly offs.'}
        />

        {isPrivileged && (
          <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
            <div className="segmented-control" style={{ display: 'inline-flex', background: 'var(--surface-muted, #f1f5f9)', padding: '3px', borderRadius: '8px' }}>
              <button
                type="button"
                className={`button button-small ${activeShiftTab === 'company' ? 'button-primary' : 'button-secondary'}`}
                onClick={() => setActiveShiftTab('company')}
                style={{ borderRadius: '6px', fontSize: '13px' }}
              >
                All Company Shifts
              </button>
              <button
                type="button"
                className={`button button-small ${activeShiftTab === 'my' ? 'button-primary' : 'button-secondary'}`}
                onClick={() => setActiveShiftTab('my')}
                style={{ borderRadius: '6px', fontSize: '13px' }}
              >
                My Schedule
              </button>
            </div>
            {activeShiftTab === 'company' && (
              <button type="button" className="button button-primary" onClick={() => setCreateModalOpen(true)}>
                <Plus size={16} /> Add Shift Template
              </button>
            )}
          </div>
        )}
      </div>

      {isPrivileged && activeShiftTab === 'company' ? (
        <div className="panel" style={{ padding: '0', overflow: 'hidden' }}>
          {shiftsLoading ? (
            <div style={{ padding: '24px' }}><Loading label="Loading company shifts…" /></div>
          ) : shiftsError ? (
            <div style={{ padding: '24px' }}><ErrorNotice message={shiftsError} /></div>
          ) : companyShifts.length === 0 ? (
            <div style={{ padding: '24px' }}>
              <Empty
                title="No custom shifts"
                description="Your company is currently using default shift rules. Add a new shift template to customize working hours."
                action={<button type="button" className="button button-primary" onClick={() => setCreateModalOpen(true)}><Plus size={16} /> Create First Shift</button>}
              />
            </div>
          ) : (
            <table className="table" style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ background: 'var(--surface-muted, #f8fafc)', borderBottom: '1px solid var(--border)' }}>
                  <th style={{ padding: '12px 18px', textAlign: 'left', fontSize: '12px', fontWeight: 600 }}>Shift Name</th>
                  <th style={{ padding: '12px 18px', textAlign: 'left', fontSize: '12px', fontWeight: 600 }}>Code</th>
                  <th style={{ padding: '12px 18px', textAlign: 'left', fontSize: '12px', fontWeight: 600 }}>Timings (IST)</th>
                  <th style={{ padding: '12px 18px', textAlign: 'left', fontSize: '12px', fontWeight: 600 }}>Work Hours</th>
                  <th style={{ padding: '12px 18px', textAlign: 'left', fontSize: '12px', fontWeight: 600 }}>Grace Period</th>
                  <th style={{ padding: '12px 18px', textAlign: 'left', fontSize: '12px', fontWeight: 600 }}>Type</th>
                  <th style={{ padding: '12px 18px', textAlign: 'left', fontSize: '12px', fontWeight: 600 }}>Status</th>
                </tr>
              </thead>
              <tbody>
                {companyShifts.map(s => (
                  <tr key={s.id} style={{ borderBottom: '1px solid var(--border)' }}>
                    <td style={{ padding: '14px 18px', fontWeight: 600 }}>{s.name}</td>
                    <td style={{ padding: '14px 18px' }}><span className="badge badge-active">{s.code}</span></td>
                    <td style={{ padding: '14px 18px' }}>{s.startTime} – {s.endTime}</td>
                    <td style={{ padding: '14px 18px' }}>{Math.round(s.fullDayMinutes / 60)}h (Half: {Math.round(s.halfDayMinutes / 60)}h)</td>
                    <td style={{ padding: '14px 18px' }}>{s.graceMinutes} mins</td>
                    <td style={{ padding: '14px 18px', textTransform: 'capitalize' }}>{s.type}</td>
                    <td style={{ padding: '14px 18px' }}>
                      <span className={`badge ${s.active ? 'badge-active' : 'badge-inactive'}`}>
                        {s.active ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      ) : (
        <>
          {loading ? (
            <Loading label="Loading shift details…" />
          ) : error ? (
            <ErrorNotice message={error} />
          ) : !data ? (
            <Empty title="Shift details unavailable" description="Could not load your assigned shift." />
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '20px' }}>
              <div className="panel" style={{ padding: '24px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '16px' }}>
                  <div style={{ padding: '10px', borderRadius: '10px', background: 'var(--primary-subtle, #e0f2fe)', color: 'var(--primary, #0284c7)' }}>
                    <Clock size={24} />
                  </div>
                  <div>
                    <h3 style={{ margin: 0 }}>{data.shift.name}</h3>
                    <span className="badge badge-active">{data.shift.code}</span>
                  </div>
                </div>

                <dl className="details-list">
                  <div>
                    <dt>Timing</dt>
                    <dd><strong>{data.shift.startTime} – {data.shift.endTime} IST</strong></dd>
                  </div>
                  <div>
                    <dt>Working Hours</dt>
                    <dd>{Math.round(data.shift.fullDayMinutes / 60)} hours / day</dd>
                  </div>
                  <div>
                    <dt>Half Day Threshold</dt>
                    <dd>{Math.round(data.shift.halfDayMinutes / 60)} hours</dd>
                  </div>
                  <div>
                    <dt>Late Grace Period</dt>
                    <dd>{data.shift.graceMinutes} minutes</dd>
                  </div>
                  <div>
                    <dt>Work Days</dt>
                    <dd>{data.workDaysPerWeek} days / week</dd>
                  </div>
                  <div>
                    <dt>Weekly Offs</dt>
                    <dd>{data.weeklyOffs.join(', ')}</dd>
                  </div>
                </dl>
              </div>

              <div className="panel" style={{ padding: '24px' }}>
                <h4 style={{ margin: '0 0 16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Calendar size={18} style={{ color: 'var(--primary)' }} />
                  Weekly Shift Schedule
                </h4>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {data.upcomingSchedule.map(s => {
                    const isOff = data.weeklyOffs.includes(s.day);
                    return (
                      <div
                        key={s.day}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          padding: '10px 14px',
                          borderRadius: '8px',
                          background: isOff ? 'var(--surface-muted, #f8fafc)' : '#ffffff',
                          border: '1px solid var(--border)',
                        }}
                      >
                        <span style={{ fontWeight: 600 }}>{s.day}</span>
                        <div style={{ textAlign: 'right' }}>
                          <span className={`badge ${isOff ? 'badge-inactive' : 'badge-active'}`}>
                            {s.shift}
                          </span>
                          <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>
                            {s.time}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {createModalOpen && (
        <div className="dialog-backdrop" onClick={() => setCreateModalOpen(false)}>
          <div className="dialog" onClick={e => e.stopPropagation()} style={{ maxWidth: '480px', width: '90%' }}>
            <div className="dialog-header">
              <h3>Create Shift Template</h3>
              <button type="button" className="dialog-close" onClick={() => setCreateModalOpen(false)}>×</button>
            </div>
            <form onSubmit={handleCreateShift} style={{ display: 'flex', flexDirection: 'column', gap: '16px', marginTop: '16px' }}>
              {createError && <ErrorNotice message={createError} />}
              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>Shift Name</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. General Day Shift"
                  value={newShift.name}
                  onChange={e => setNewShift({ ...newShift, name: e.target.value })}
                  style={{ width: '100%', padding: '8px 12px', borderRadius: '6px', border: '1px solid var(--border)' }}
                />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>Code</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. GS"
                    value={newShift.code}
                    onChange={e => setNewShift({ ...newShift, code: e.target.value })}
                    style={{ width: '100%', padding: '8px 12px', borderRadius: '6px', border: '1px solid var(--border)' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>Shift Type</label>
                  <select
                    value={newShift.type}
                    onChange={e => setNewShift({ ...newShift, type: e.target.value as 'fixed' | 'flexible' | 'rotational' })}
                    style={{ width: '100%', padding: '8px 12px', borderRadius: '6px', border: '1px solid var(--border)' }}
                  >
                    <option value="fixed">Fixed</option>
                    <option value="rotational">Rotational</option>
                    <option value="flexible">Flexible</option>
                  </select>
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>Start Time (24h)</label>
                  <input
                    type="text"
                    required
                    pattern="^([01]\d|2[0-3]):[0-5]\d$"
                    placeholder="09:00"
                    value={newShift.startTime}
                    onChange={e => setNewShift({ ...newShift, startTime: e.target.value })}
                    style={{ width: '100%', padding: '8px 12px', borderRadius: '6px', border: '1px solid var(--border)' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>End Time (24h)</label>
                  <input
                    type="text"
                    required
                    pattern="^([01]\d|2[0-3]):[0-5]\d$"
                    placeholder="18:00"
                    value={newShift.endTime}
                    onChange={e => setNewShift({ ...newShift, endTime: e.target.value })}
                    style={{ width: '100%', padding: '8px 12px', borderRadius: '6px', border: '1px solid var(--border)' }}
                  />
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>Grace Minutes</label>
                  <input
                    type="number"
                    min="0"
                    max="120"
                    value={newShift.graceMinutes}
                    onChange={e => setNewShift({ ...newShift, graceMinutes: Number(e.target.value) })}
                    style={{ width: '100%', padding: '8px 12px', borderRadius: '6px', border: '1px solid var(--border)' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>Full Day (Minutes)</label>
                  <input
                    type="number"
                    min="120"
                    max="960"
                    value={newShift.fullDayMinutes}
                    onChange={e => setNewShift({ ...newShift, fullDayMinutes: Number(e.target.value) })}
                    style={{ width: '100%', padding: '8px 12px', borderRadius: '6px', border: '1px solid var(--border)' }}
                  />
                </div>
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '8px' }}>
                <button type="button" className="button button-secondary" onClick={() => setCreateModalOpen(false)}>Cancel</button>
                <button type="submit" className="button button-primary" disabled={creating}>
                  {creating ? 'Saving…' : 'Save Shift'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── 2. Holidays View ─────────────────────────────────────────────────────────

export function HolidaysView() {
  const [holidays, setHolidays] = useState<CompanyHoliday[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    api<{ items: CompanyHoliday[]; total: number }>('/holidays')
      .then(res => setHolidays(res.items))
      .catch(e => setError(messageOf(e)))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <Loading label="Loading company holiday calendar…" />;
  if (error) return <ErrorNotice message={error} />;

  const todayStr = new Date().toISOString().slice(0, 10);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <SectionTitle
        eyebrow="ANNUAL CALENDAR"
        title="Company Holidays"
        description="Official company, national, and public holidays for the calendar year."
      />

      <div className="panel">
        {holidays.length ? (
          <div className="table-scroll">
            <table className="directory-table">
              <thead>
                <tr>
                  <th>Holiday</th>
                  <th>Date (IST)</th>
                  <th>Day</th>
                  <th>Type</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {holidays.map(h => {
                  const isPast = h.date < todayStr;
                  const isToday = h.date === todayStr;
                  return (
                    <tr key={h.id} style={{ opacity: isPast ? 0.6 : 1 }}>
                      <td>
                        <strong>{h.name}</strong>
                      </td>
                      <td className="date-cell">{formatDate(h.date)}</td>
                      <td>{h.dayOfWeek}</td>
                      <td>
                        <span className={`badge ${h.type === 'national' ? 'badge-active' : 'badge-inactive'}`}>
                          {humanize(h.type)}
                        </span>
                      </td>
                      <td>
                        {isToday ? (
                          <span className="badge badge-warning">TODAY</span>
                        ) : isPast ? (
                          <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Passed</span>
                        ) : (
                          <span className="badge badge-active">UPCOMING</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty title="No holidays recorded" description="Company holiday schedule has not been published yet." />
        )}
      </div>
    </div>
  );
}

// ─── 3. My Documents View ─────────────────────────────────────────────────────

export function MyDocumentsView() {
  const [docs, setDocs] = useState<EmployeeDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [uploadOpen, setUploadOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<EmployeeDocument['category']>('id_proof');
  const [fileName, setFileName] = useState('');
  const [uploading, setUploading] = useState(false);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    api<{ items: EmployeeDocument[]; total: number }>('/me/documents')
      .then(res => setDocs(res.items))
      .catch(e => setError(messageOf(e)))
      .finally(() => setLoading(false));
  }, [revision]);

  async function handleUpload(e: FormEvent) {
    e.preventDefault();
    setUploading(true);
    try {
      await api('/me/documents', {
        method: 'POST',
        body: {
          title,
          category,
          fileName: fileName || `${title.replace(/\s+/g, '_')}.pdf`,
          fileSize: 150000,
        },
      });
      setUploadOpen(false);
      setTitle('');
      setFileName('');
      setRevision(r => r + 1);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setUploading(false);
    }
  }

  function handleDownload(doc: EmployeeDocument) {
    // Generate a quick client download for demonstration
    const blob = new Blob([`UPASTHIQ OFFICIAL DOCUMENT: ${doc.title}\nCategory: ${doc.category}\nFile: ${doc.fileName}\nGenerated on: ${new Date().toISOString()}`], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = doc.fileName;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <SectionTitle
          eyebrow="RECORDS & VAULT"
          title="My Documents"
          description="Access your appointment letters, company handbook, and upload required verification proofs."
        />
        <button className="button button-primary" onClick={() => setUploadOpen(true)}>
          <Upload size={17} /> Upload Document
        </button>
      </div>

      {error && <ErrorNotice message={error} retry={() => setRevision(r => r + 1)} />}

      <div className="panel">
        {loading ? (
          <Loading label="Loading documents…" />
        ) : docs.length ? (
          <div className="table-scroll">
            <table className="directory-table">
              <thead>
                <tr>
                  <th>Document Title</th>
                  <th>Category</th>
                  <th>File Name</th>
                  <th>Uploaded Date</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {docs.map(doc => (
                  <tr key={doc.id}>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <FileText size={18} style={{ color: 'var(--primary)' }} />
                        <strong>{doc.title}</strong>
                      </div>
                    </td>
                    <td>
                      <span className="badge badge-inactive">{humanize(doc.category)}</span>
                    </td>
                    <td>{doc.fileName}</td>
                    <td className="date-cell">{formatDate(doc.uploadedAt)}</td>
                    <td>
                      <button
                        type="button"
                        className="button button-secondary"
                        style={{ height: '32px', padding: '0 12px', fontSize: '12px' }}
                        onClick={() => handleDownload(doc)}
                      >
                        <Download size={14} /> Download
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty title="No documents" description="You have not uploaded any personal documents yet." action={<button className="button button-primary" onClick={() => setUploadOpen(true)}><Upload size={16} />Upload document</button>} />
        )}
      </div>

      {uploadOpen && (
        <Drawer title="Upload personal document" subtitle="Add identification, educational proof or certificate." close={() => setUploadOpen(false)}>
          <form onSubmit={handleUpload}>
            <div className="drawer-body">
              <Field label="Document Title">
                <input
                  required
                  placeholder="e.g. Aadhaar Card / Degree Certificate"
                  value={title}
                  onChange={e => setTitle(e.target.value)}
                  maxLength={150}
                />
              </Field>

              <Field label="Category">
                <select value={category} onChange={e => setCategory(e.target.value as EmployeeDocument['category'])}>
                  <option value="id_proof">ID Proof (Aadhaar / PAN / Passport)</option>
                  <option value="education">Educational Certificate</option>
                  <option value="tax">Tax / Form 16</option>
                  <option value="other">Other Supporting Document</option>
                </select>
              </Field>

              <Field label="File Name (with extension)">
                <input
                  placeholder="e.g. pan_card_copy.pdf"
                  value={fileName}
                  onChange={e => setFileName(e.target.value)}
                  maxLength={120}
                />
              </Field>
            </div>

            <div className="drawer-footer">
              <button type="button" className="button button-secondary" onClick={() => setUploadOpen(false)} disabled={uploading}>
                Cancel
              </button>
              <button type="submit" className="button button-primary" disabled={uploading || !title.trim()}>
                {uploading ? 'Uploading…' : 'Confirm Upload'}<Check size={16} />
              </button>
            </div>
          </form>
        </Drawer>
      )}
    </div>
  );
}

// ─── 4. My Requests View ──────────────────────────────────────────────────────

export function MyRequestsView() {
  const [requests, setRequests] = useState<SelfServiceRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [typeFilter, setTypeFilter] = useState('');

  useEffect(() => {
    api<{ items: SelfServiceRequest[]; total: number }>('/me/requests')
      .then(res => setRequests(res.items))
      .catch(e => setError(messageOf(e)))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <Loading label="Loading your requests…" />;
  if (error) return <ErrorNotice message={error} />;

  const filtered = typeFilter ? requests.filter(r => r.type === typeFilter) : requests;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <SectionTitle
          eyebrow="WORKFLOW TRACKER"
          title="My Requests"
          description="Unified status tracker for attendance regularizations, leave applications, and HR helpdesk tickets."
        />

        <div style={{ display: 'flex', gap: '8px' }}>
          <select value={typeFilter} onChange={e => setTypeFilter(e.target.value)} style={{ fontSize: '13px', padding: '6px 12px' }}>
            <option value="">All Request Types</option>
            <option value="leave">Leaves</option>
            <option value="regularization">Attendance Regularization</option>
            <option value="helpdesk">HR Helpdesk Tickets</option>
          </select>
        </div>
      </div>

      <div className="panel">
        {filtered.length ? (
          <div className="table-scroll">
            <table className="directory-table">
              <thead>
                <tr>
                  <th>Request Title</th>
                  <th>Type</th>
                  <th>Submitted Date</th>
                  <th>Status</th>
                  <th>Reason / Details</th>
                  <th>Approver Feedback</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map(r => (
                  <tr key={r.id}>
                    <td><strong>{r.title}</strong></td>
                    <td>
                      <span className="badge badge-inactive">{humanize(r.type)}</span>
                    </td>
                    <td className="date-cell">{formatDate(r.date)}</td>
                    <td>
                      <span className={`badge badge-${r.status === 'approved' || r.status === 'resolved' ? 'active' : r.status === 'rejected' ? 'error' : 'warning'}`}>
                        {humanize(r.status)}
                      </span>
                    </td>
                    <td style={{ fontSize: '13px', maxWidth: '240px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {r.details || '—'}
                    </td>
                    <td style={{ fontSize: '13px', color: 'var(--text-muted)' }}>
                      {r.decisionReason || 'Pending review'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty title="No requests found" description="You have not submitted any requests matching the selected filter." />
        )}
      </div>
    </div>
  );
}

// ─── 5. Announcements View ──────────────────────────────────────────────────

// ─── 5. Announcements View ──────────────────────────────────────────────────

export function AnnouncementsView({ canManage }: { canManage?: boolean }) {
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [priority, setPriority] = useState<'low' | 'normal' | 'high' | 'urgent'>('normal');
  const [targetAudience, setTargetAudience] = useState<'all' | 'department' | 'location'>('all');
  const [targetValue, setTargetValue] = useState('');
  const [pinned, setPinned] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  function loadAnnouncements() {
    setLoading(true);
    api<{ items: Announcement[]; total: number }>('/announcements')
      .then(res => setAnnouncements(res.items))
      .catch(e => setError(messageOf(e)))
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    loadAnnouncements();
  }, []);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    if (!title.trim() || !body.trim()) return;
    setSaving(true);
    setError('');
    try {
      await api('/announcements', {
        method: 'POST',
        body: {
          title: title.trim(),
          body: body.trim(),
          priority,
          targetAudience,
          targetValue: targetValue.trim() || undefined,
          pinned,
        },
      });
      setCreateOpen(false);
      setTitle('');
      setBody('');
      setPriority('normal');
      setTargetAudience('all');
      setTargetValue('');
      setPinned(false);
      loadAnnouncements();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    if (!window.confirm('Are you sure you want to permanently delete this announcement?')) return;
    setDeletingId(id);
    try {
      await api(`/announcements/${id}`, { method: 'DELETE' });
      setAnnouncements(prev => prev.filter(a => a.id !== id));
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setDeletingId(null);
    }
  }

  if (loading && announcements.length === 0) return <Loading label="Loading announcements…" />;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <SectionTitle
          eyebrow="COMMUNICATIONS"
          title="Company Announcements"
          description="Official updates, company notices, and news from leadership and HR."
        />
        {canManage && (
          <button className="button button-primary" onClick={() => setCreateOpen(true)}>
            <Plus size={16} /> Post Announcement
          </button>
        )}
      </div>

      {error && <ErrorNotice message={error} retry={loadAnnouncements} />}

      {announcements.length ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {announcements.map(a => (
            <div key={a.id} className="panel" style={{ padding: '20px', borderLeft: a.pinned ? '4px solid var(--primary)' : '1px solid var(--border)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', flexWrap: 'wrap' }}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
                    {a.pinned && (
                      <span className="badge badge-warning" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                        <Bell size={12} /> PINNED
                      </span>
                    )}
                    <span className={`badge ${a.priority === 'urgent' || a.priority === 'high' ? 'badge-error' : a.priority === 'normal' ? 'badge-active' : 'badge-inactive'}`}>
                      {humanize(a.priority)}
                    </span>
                    <h3 style={{ margin: 0, fontSize: '17px' }}>{a.title}</h3>
                  </div>
                  <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                    Posted by <strong>{a.createdByName}</strong> · {formatDate(a.createdAt)}
                    {a.targetAudience !== 'all' && <span> · Target: {humanize(a.targetAudience)} ({a.targetValue || 'Specific'})</span>}
                  </div>
                </div>

                {canManage && (
                  <button
                    type="button"
                    className="icon-button"
                    title="Delete announcement"
                    disabled={deletingId === a.id}
                    onClick={() => handleDelete(a.id)}
                    style={{ color: '#dc2626' }}
                  >
                    <Trash2 size={16} />
                  </button>
                )}
              </div>
              <p style={{ marginTop: '14px', lineHeight: '1.6', whiteSpace: 'pre-line', color: 'var(--text-primary, #1e293b)' }}>
                {a.body}
              </p>
            </div>
          ))}
        </div>
      ) : (
        <Empty
          title="No announcements"
          description="There are no company announcements published at this time."
          action={canManage ? <button className="button button-primary" onClick={() => setCreateOpen(true)}><Plus size={16} />Create first announcement</button> : undefined}
        />
      )}

      {createOpen && (
        <Drawer title="Post Company Announcement" subtitle="Broadcast a message to your workforce." close={() => setCreateOpen(false)}>
          <form onSubmit={handleCreate}>
            <div className="drawer-body">
              <Field label="Announcement Title">
                <input
                  required
                  placeholder="e.g. Annual Company Offsite 2026 Announcement"
                  value={title}
                  onChange={e => setTitle(e.target.value)}
                  maxLength={200}
                />
              </Field>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <Field label="Priority Level">
                  <select value={priority} onChange={e => setPriority(e.target.value as 'low' | 'normal' | 'high' | 'urgent')}>
                    <option value="low">Low (FYI)</option>
                    <option value="normal">Normal (Standard)</option>
                    <option value="high">High (Important)</option>
                    <option value="urgent">Urgent (Immediate Attention)</option>
                  </select>
                </Field>

                <Field label="Target Audience">
                  <select value={targetAudience} onChange={e => setTargetAudience(e.target.value as 'all' | 'department' | 'location')}>
                    <option value="all">Entire Company</option>
                    <option value="department">Specific Department</option>
                    <option value="location">Specific Office Location</option>
                  </select>
                </Field>
              </div>

              {targetAudience !== 'all' && (
                <Field label={targetAudience === 'department' ? 'Department Name' : 'Office Location Name'}>
                  <input
                    required
                    placeholder={targetAudience === 'department' ? 'e.g. Engineering' : 'e.g. Bengaluru HQ'}
                    value={targetValue}
                    onChange={e => setTargetValue(e.target.value)}
                    maxLength={120}
                  />
                </Field>
              )}

              <Field label="Announcement Body (Markdown & Multi-line supported)">
                <textarea
                  required
                  rows={6}
                  placeholder="Write your announcement details here…"
                  value={body}
                  onChange={e => setBody(e.target.value)}
                  maxLength={10000}
                />
              </Field>

              <div style={{ marginTop: '10px' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '13px', fontWeight: 600 }}>
                  <input
                    type="checkbox"
                    checked={pinned}
                    onChange={e => setPinned(e.target.checked)}
                    style={{ width: '16px', height: '16px', accentColor: 'var(--primary)' }}
                  />
                  <span>Pin this announcement to top of notice board</span>
                </label>
              </div>
            </div>

            <div className="drawer-footer">
              <button type="button" className="button button-secondary" onClick={() => setCreateOpen(false)} disabled={saving}>
                Cancel
              </button>
              <button type="submit" className="button button-primary" disabled={saving || !title.trim() || !body.trim()}>
                {saving ? 'Publishing…' : 'Publish Announcement'} <Check size={16} />
              </button>
            </div>
          </form>
        </Drawer>
      )}
    </div>
  );
}

// ─── 6. Helpdesk View ────────────────────────────────────────────────────────

export function HelpdeskView({ canManage }: { canManage?: boolean }) {
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [subject, setSubject] = useState('');
  const [category, setCategory] = useState<TicketCategory>('it_support');
  const [priority, setPriority] = useState<'low' | 'normal' | 'high'>('normal');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [successNotice, setSuccessNotice] = useState('');
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    api<{ items: Ticket[]; total: number }>(canManage ? '/tickets' : '/tickets?mine=true')
      .then(res => setTickets(res.items))
      .catch(e => setError(messageOf(e)))
      .finally(() => setLoading(false));
  }, [revision, canManage]);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    if (description.trim().length < 10) {
      setError('Description must be at least 10 characters long.');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      await api<{ ticket: Ticket }>('/tickets', {
        method: 'POST',
        body: {
          subject: subject.trim(),
          category,
          priority,
          description: description.trim(),
        },
      });
      setSuccessNotice('Your helpdesk ticket has been submitted.');
      setCreateOpen(false);
      setSubject('');
      setDescription('');
      setCategory('it_support');
      setPriority('normal');
      setRevision(r => r + 1);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <SectionTitle
          eyebrow={canManage ? "HELPDESK ADMINISTRATION" : "SUPPORT & GRIEVANCES"}
          title={canManage ? "All Company Tickets" : "HR & IT Helpdesk"}
          description={canManage ? "Manage and resolve employee tickets and grievances." : "Submit tickets for payroll questions, IT issues, policy inquiries, and general support."}
        />
        {!canManage && (
          <button className="button button-primary" onClick={() => setCreateOpen(true)}>
            <Plus size={17} /> Raise Ticket
          </button>
        )}
      </div>

      {successNotice && (
        <div className="success-notice" role="status">
          <Check size={17} />
          <span>{successNotice}</span>
          <button type="button" className="icon-button" onClick={() => setSuccessNotice('')}><X size={15} /></button>
        </div>
      )}

      {error && <ErrorNotice message={error} retry={() => setRevision(r => r + 1)} />}

      <div className="panel">
        {loading ? (
          <Loading label="Loading your support tickets…" />
        ) : tickets.length ? (
          <div className="table-scroll">
            <table className="directory-table">
              <thead>
                <tr>
                  <th>Ticket Subject</th>
                  {canManage && <th>Raised By</th>}
                  <th>Category</th>
                  <th>Priority</th>
                  <th>Status</th>
                  <th>Submitted Date</th>
                  <th>Resolution / Notes</th>
                  {canManage && <th>Action</th>}
                </tr>
              </thead>
              <tbody>
                {tickets.map(t => (
                  <tr key={t.id}>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <LifeBuoy size={16} style={{ color: 'var(--primary)' }} />
                        <strong>{t.subject}</strong>
                      </div>
                    </td>
                    {canManage && <td>{t.raisedByName || 'Unknown'}</td>}
                    <td>
                      <span className="badge badge-inactive">{humanize(t.category)}</span>
                    </td>
                    <td>
                      <span className={`badge ${t.priority === 'high' ? 'badge-error' : t.priority === 'normal' ? 'badge-active' : 'badge-inactive'}`}>
                        {humanize(t.priority)}
                      </span>
                    </td>
                    <td>
                      <span className={`badge badge-${t.status === 'resolved' || t.status === 'closed' ? 'active' : t.status === 'in_progress' ? 'warning' : 'invited'}`}>
                        {humanize(t.status)}
                      </span>
                    </td>
                    <td className="date-cell">{formatDate(t.createdAt)}</td>
                    <td style={{ fontSize: '13px', color: 'var(--text-muted)' }}>
                      {t.resolution || t.description.slice(0, 60) + (t.description.length > 60 ? '…' : '')}
                    </td>
                    {canManage && (
                      <td>
                        {t.status !== 'resolved' && t.status !== 'closed' ? (
                           <button className="button button-secondary" style={{ height: '28px', fontSize: '12px', padding: '0 8px' }} onClick={() => {
                             const res = window.prompt('Enter resolution note:');
                             if (res) {
                               api(`/tickets/${t.id}/resolve`, { method: 'POST', body: { resolution: res } })
                                 .then(() => setRevision(r => r+1))
                                 .catch(e => alert(messageOf(e)));
                             }
                           }}>Resolve</button>
                        ) : <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Resolved</span>}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty
            title="No support tickets"
            description={canManage ? "No employee tickets logged in the system." : "You have not raised any helpdesk tickets."}
            action={<button className="button button-primary" onClick={() => setCreateOpen(true)}><Plus size={16} />Raise ticket</button>}
          />
        )}
      </div>

      {createOpen && (
        <Drawer title="Raise HR / IT Helpdesk Ticket" subtitle="Our team will review and respond to your request." close={() => setCreateOpen(false)}>
          <form onSubmit={handleCreate}>
            <div className="drawer-body">
              <Field label="Subject">
                <input
                  required
                  placeholder="e.g. Discrepancy in April tax deduction"
                  value={subject}
                  onChange={e => setSubject(e.target.value)}
                  maxLength={200}
                />
              </Field>

              <Field label="Category">
                <select value={category} onChange={e => setCategory(e.target.value as TicketCategory)}>
                  <option value="it_support">IT Support & Hardware</option>
                  <option value="payroll">Payroll & Tax Queries</option>
                  <option value="attendance">Attendance & Shift Query</option>
                  <option value="leave">Leave Policy</option>
                  <option value="benefits">Benefits & Insurance</option>
                  <option value="policy">Company Policies</option>
                  <option value="grievance">Grievance</option>
                  <option value="other">Other</option>
                </select>
              </Field>

              <Field label="Priority">
                <select value={priority} onChange={e => setPriority(e.target.value as 'low' | 'normal' | 'high')}>
                  <option value="low">Low (General question)</option>
                  <option value="normal">Normal (Standard inquiry)</option>
                  <option value="high">High (Urgent blocker)</option>
                </select>
              </Field>

              <Field label="Description" hint="Please describe your issue or question in detail (minimum 10 characters).">
                <textarea
                  required
                  rows={5}
                  placeholder="Describe your issue with relevant dates or details…"
                  value={description}
                  onChange={e => setDescription(e.target.value)}
                  maxLength={5000}
                />
              </Field>
            </div>

            <div className="drawer-footer">
              <button type="button" className="button button-secondary" onClick={() => setCreateOpen(false)} disabled={submitting}>
                Cancel
              </button>
              <button type="submit" className="button button-primary" disabled={submitting || !subject.trim() || description.trim().length < 10}>
                {submitting ? 'Submitting…' : 'Submit Ticket'}<Check size={16} />
              </button>
            </div>
          </form>
        </Drawer>
      )}
    </div>
  );
}

// Suppress unused imports
void [Filter, Layers, RotateCcw, SunMedium, User];


