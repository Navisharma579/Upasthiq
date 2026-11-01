import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Check, ChevronLeft, ChevronRight, Download, FileSpreadsheet, Mail, Pencil, Plus, Search, Trash2, Upload, X } from 'lucide-react';
import type { BulkImportResult, Employee, EmployeeInput, EmployeeStatus, EmploymentType, Invitation, Shift } from '@upasthiq/contracts';
import { api, ApiError, messageOf } from './api';
import { Avatar, Badge, Drawer, Empty, ErrorNotice, Field, Loading, Person, SectionTitle } from './components';
import { formatDate, humanize, validateEmployee } from './format';

const blankEmployee: EmployeeInput = { employeeCode: '', firstName: '', lastName: '', email: '', department: '', designation: '', employmentType: 'full_time', joinedOn: '', status: 'active', office: '', phone: '', managerId: '', shiftId: '' };
const statuses: EmployeeStatus[] = ['invited', 'active', 'on_leave', 'suspended', 'exited'];
const types: EmploymentType[] = ['full_time', 'part_time', 'contract', 'intern'];

export function EmployeeForm({ employee, close, saved, isOwner }: { employee?: Employee; close: () => void; saved: (actUrl?: string, prevUrl?: string) => void; isOwner?: boolean }) {
  const [currentEmp, setCurrentEmp] = useState<Employee | undefined>(employee);
  const [values, setValues] = useState<EmployeeInput>(employee ? {
    ...employee,
    phone: employee.phone || '',
    managerId: employee.managerId || '',
    shiftId: employee.shiftId || '',
  } : blankEmployee);
  const [role, setRole] = useState<'employee' | 'hr' | 'manager'>(
    employee?.role && employee.role !== 'owner' ? (employee.role as 'employee' | 'hr' | 'manager') : 'employee'
  );
  const [password, setPassword] = useState('');
  const [sendInvite, setSendInvite] = useState(true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [managerOptions, setManagerOptions] = useState<Employee[]>([]);
  const [shiftOptions, setShiftOptions] = useState<Shift[]>([]);

  useEffect(() => {
    const controller = new AbortController();
    api<{ items: Employee[] }>('/employees?page=1&limit=100', { signal: controller.signal })
      .then(data => setManagerOptions(data.items))
      .catch(error => { if (error.name !== 'AbortError') setError(`Manager list unavailable: ${messageOf(error)}`); });

    api<{ items: Shift[] }>('/shifts', { signal: controller.signal })
      .then(data => setShiftOptions(data.items))
      .catch(() => {});

    if (employee?.id) {
      api<{ employee: Employee }>(`/employees/${employee.id}`, { signal: controller.signal })
        .then(res => {
          setCurrentEmp(res.employee);
          setValues(prev => ({
            ...res.employee,
            phone: res.employee.phone || '',
            managerId: res.employee.managerId || '',
            shiftId: res.employee.shiftId || '',
            // Retain any changes the user has already made to the inputs
            employeeCode: prev.employeeCode || res.employee.employeeCode,
            firstName: prev.firstName || res.employee.firstName,
            lastName: prev.lastName || res.employee.lastName,
            email: prev.email || res.employee.email,
            department: prev.department || res.employee.department,
            designation: prev.designation || res.employee.designation,
          }));
          if (res.employee.role && res.employee.role !== 'owner') {
            setRole(res.employee.role as 'employee' | 'hr' | 'manager');
          }
        })
        .catch(() => {});
    }

    return () => controller.abort();
  }, [employee?.id]);

  function input(key: keyof EmployeeInput) {
    return {
      value: values[key] || '',
      onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setValues({ ...values, [key]: event.target.value }),
      'aria-invalid': Boolean(errors[key]),
    };
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const validation = validateEmployee(values);
    if (!employee && password && password.trim().length < 6) {
      validation.password = 'Password must be at least 6 characters.';
    }
    setErrors(validation);
    if (Object.keys(validation).length) return;
    setError('');
    setBusy(true);
    try {
      const payload: EmployeeInput = {
        employeeCode: values.employeeCode.trim(),
        firstName: values.firstName.trim(),
        lastName: values.lastName.trim(),
        email: values.email.trim(),
        department: values.department.trim(),
        designation: values.designation.trim(),
        employmentType: values.employmentType,
        joinedOn: values.joinedOn,
        status: values.status,
        office: values.office.trim(),
        ...(values.phone?.trim() ? { phone: values.phone.trim() } : {}),
        ...(values.managerId ? { managerId: values.managerId } : {}),
        ...(isOwner ? { role } : {}),
        ...(!employee && password.trim() ? { password: password.trim() } : {}),
      };
      const res = await api<{ employee: Employee }>(employee ? `/employees/${employee.id}` : '/employees', {
        method: employee ? 'PATCH' : 'POST',
        body: { ...payload, ...(employee ? { version: currentEmp?.version ?? employee.version } : {}) },
      });
      if (!employee && sendInvite && !password.trim()) {
        try {
          const invRes = await api<{ invitation: Invitation; activationUrl?: string; previewUrl?: string }>('/invitations', {
            method: 'POST',
            body: { employeeId: res.employee.id, role },
          });
          const act = invRes.invitation?.activationUrl || invRes.activationUrl;
          const prev = invRes.invitation?.previewUrl || invRes.previewUrl;
          saved(act, prev);
          return;
        } catch (inviteErr) {
          console.warn('Auto invitation failed:', inviteErr);
        }
      }
      saved();
    } catch (error) {
      setError(messageOf(error));
      if (error instanceof ApiError && error.body.code === 'VERSION_CONFLICT' && employee?.id) {
        // Refetch latest version automatically to allow immediate retry
        api<{ employee: Employee }>(`/employees/${employee.id}`)
          .then(res => {
            setCurrentEmp(res.employee);
            setError('Employee record was updated by another action. Latest version has been synced. Click "Save changes" again.');
          })
          .catch(() => {});
      } else if (error instanceof ApiError && error.body.details) {
        setErrors(error.body.details);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Drawer
      title={employee ? 'Edit employee' : 'Add an employee'}
      subtitle={employee ? `Keep ${employee.firstName}’s details up to date.` : 'Create a new employee profile and configure access.'}
      close={() => { if (!busy) close(); }}
    >
      <form className="employee-form" onSubmit={submit}>
        <div className="drawer-body">
          {error && <ErrorNotice message={error} />}
          <h3>Personal details</h3>
          <div className="form-grid">
            <Field label="First name" error={errors.firstName}>
              <input autoFocus required maxLength={80} autoComplete="given-name" placeholder="First name" {...input('firstName')} />
            </Field>
            <Field label="Last name" error={errors.lastName}>
              <input required maxLength={80} autoComplete="family-name" placeholder="Last name" {...input('lastName')} />
            </Field>
          </div>
          <Field label="Work email" error={errors.email} hint={employee?.hasAccount ? "Updating work email will automatically update the login email for this user account." : undefined}>
            <input required type="email" maxLength={254} autoComplete="email" placeholder="name@company.com" {...input('email')} />
          </Field>
          <Field label="Phone number (optional)" error={errors.phone}>
            <input type="tel" maxLength={24} autoComplete="tel" placeholder="+91 98765 43210" {...input('phone')} />
          </Field>

          <div className="form-divider" />
          <h3>Employment details</h3>
          <div className="form-grid">
            <Field label="Employee ID" error={errors.employeeCode}>
              <input required maxLength={40} placeholder="e.g. EMP-001" {...input('employeeCode')} />
            </Field>
            <Field label="Joining date" error={errors.joinedOn}>
              <input type="date" required {...input('joinedOn')} />
            </Field>
          </div>
          <Field label="Job title" error={errors.designation}>
            <input required maxLength={120} placeholder="e.g. Software Engineer" {...input('designation')} />
          </Field>
          <div className="form-grid">
            <Field label="Department" error={errors.department}>
              <input required maxLength={100} placeholder="e.g. Engineering" {...input('department')} />
            </Field>
            <Field label="Office" error={errors.office}>
              <input required maxLength={100} placeholder="e.g. Headquarters" {...input('office')} />
            </Field>
          </div>
          <div className="form-grid">
            <Field label="Employment type" error={errors.employmentType}>
              <select {...input('employmentType')}>
                {types.map(type => <option value={type} key={type}>{humanize(type)}</option>)}
              </select>
            </Field>
            <Field label="Status" error={errors.status}>
              <select {...input('status')}>
                {statuses.map(status => <option value={status} key={status}>{humanize(status)}</option>)}
              </select>
            </Field>
          </div>
          <div className="form-grid">
            <Field label="Reports to (optional)" error={errors.managerId}>
              <select {...input('managerId')}>
                <option value="">No reporting manager</option>
                {managerOptions.filter(manager => manager.id !== employee?.id).map(manager => (
                  <option key={manager.id} value={manager.id}>{manager.firstName} {manager.lastName} · {manager.employeeCode}</option>
                ))}
              </select>
            </Field>
            <Field label="Assigned shift (optional)" error={errors.shiftId}>
              <select {...input('shiftId')}>
                <option value="">Default company shift</option>
                {shiftOptions.map(shift => (
                  <option key={shift.id} value={shift.id}>{shift.name} ({shift.startTime} – {shift.endTime})</option>
                ))}
              </select>
            </Field>
          </div>

          <div className="form-divider" />
          <h3>Portal Access & Role Assignment</h3>
          <div className="form-grid">
            <Field label="System Role" hint={isOwner ? "Super Admin can assign Sub-Admin, Manager or Employee role." : "Portal access role."}>
              <select
                value={role}
                onChange={e => setRole(e.target.value as 'employee' | 'hr' | 'manager')}
                disabled={!isOwner}
              >
                <option value="employee">Employee (Self-Service Only)</option>
                {isOwner && <option value="hr">Sub-Admin (HR Admin)</option>}
                {isOwner && <option value="manager">Manager (Line Lead)</option>}
              </select>
            </Field>
            {!employee && (
              <>
                <Field label="Login Password (Optional)" error={errors.password} hint="Set password to activate login immediately (min 6 chars).">
                  <input
                    type="password"
                    minLength={6}
                    maxLength={128}
                    autoComplete="new-password"
                    placeholder="e.g. Pass@123"
                    value={password}
                    onChange={e => setPassword(e.target.value)}
                  />
                </Field>
                {!password.trim() && (
                  <div style={{ gridColumn: '1 / -1', marginTop: '6px' }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '13px', fontWeight: 500, color: 'var(--ink)' }}>
                      <input
                        type="checkbox"
                        checked={sendInvite}
                        onChange={e => setSendInvite(e.target.checked)}
                        style={{ width: '16px', height: '16px', accentColor: 'var(--emerald)' }}
                      />
                      <span>Send portal invitation email to employee immediately</span>
                    </label>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
        <div className="drawer-footer">
          <button type="button" className="button button-secondary" onClick={close} disabled={busy}>Cancel</button>
          <button className="button button-primary" disabled={busy}>
            {busy ? 'Saving…' : employee ? 'Save changes' : 'Add employee'}
            <Check size={16} />
          </button>
        </div>
      </form>
    </Drawer>
  );
}

export function People({ canManage, isOwner, initialAdd, resetAdd }: { canManage: boolean; isOwner?: boolean; initialAdd: boolean; resetAdd: () => void }) {
  const [data, setData] = useState<{items: Employee[]; total: number} | null>(null);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [department, setDepartment] = useState('');
  const [page, setPage] = useState(1);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const [editing, setEditing] = useState<Employee | 'new' | null>(initialAdd ? 'new' : null);
  const [selected, setSelected] = useState<Employee | null>(null);
  const [notice, setNotice] = useState('');
  const [inviteBusy, setInviteBusy] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [inviteRole, setInviteRole] = useState<'employee' | 'hr' | 'manager'>('employee');
  const [activationUrl, setActivationUrl] = useState('');
  const [previewUrl, setPreviewUrl] = useState('');
  const [drawerNotice, setDrawerNotice] = useState('');
  const [drawerActivationUrl, setDrawerActivationUrl] = useState('');
  const [drawerPreviewUrl, setDrawerPreviewUrl] = useState('');
  const [drawerError, setDrawerError] = useState('');
  const [copied, setCopied] = useState(false);
  const [roleChangeBusy, setRoleChangeBusy] = useState(false);
  const [resetModal, setResetModal] = useState(false);
  const [resetPasswordInput, setResetPasswordInput] = useState('');
  const [resetPasswordBusy, setResetPasswordBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkInput, setBulkInput] = useState('');
  const [bulkPreview, setBulkPreview] = useState<BulkImportResult | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkError, setBulkError] = useState('');

  async function handleExportCsv() {
    setExporting(true);
    try {
      const res = await fetch('/v1/employees/export', { credentials: 'include' });
      if (!res.ok) throw new Error('Failed to export employees.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Employees_${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setExporting(false);
    }
  }

  function parseBulkRows(text: string) {
    const lines = text.trim().split(/\r?\n/).filter(l => l.trim().length > 0);
    const rows = [];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (i === 0 && (line.toLowerCase().includes('employee code') || line.toLowerCase().includes('first name') || line.toLowerCase().includes('email'))) {
        continue;
      }
      const parts = line.split(',').map(s => s.trim().replace(/^["']|["']$/g, ''));
      if (parts.length >= 4) {
        rows.push({
          employeeCode: parts[0],
          firstName: parts[1],
          lastName: parts[2],
          email: parts[3],
          department: parts[4] || 'General',
          designation: parts[5] || 'Associate',
        });
      }
    }
    return rows;
  }

  async function handleBulkValidate() {
    const rows = parseBulkRows(bulkInput);
    if (rows.length === 0) {
      setBulkError('Enter rows formatted as: Code, First Name, Last Name, Email, Department, Designation');
      return;
    }
    setBulkBusy(true);
    setBulkError('');
    try {
      const res = await api<BulkImportResult>('/employees/bulk-import', {
        method: 'POST',
        body: { dryRun: true, rows },
      });
      setBulkPreview(res);
    } catch (err) {
      setBulkError(messageOf(err));
    } finally {
      setBulkBusy(false);
    }
  }

  async function handleBulkCommit() {
    const rows = parseBulkRows(bulkInput);
    if (rows.length === 0) return;
    setBulkBusy(true);
    setBulkError('');
    try {
      const res = await api<BulkImportResult>('/employees/bulk-import', {
        method: 'POST',
        body: { dryRun: false, rows },
      });
      setNotice(`Successfully imported ${res.acceptedCount} employee records.`);
      setBulkOpen(false);
      setBulkInput('');
      setBulkPreview(null);
      setRevision(r => r + 1);
    } catch (err) {
      setBulkError(messageOf(err));
    } finally {
      setBulkBusy(false);
    }
  }

  useEffect(() => { if (initialAdd) { setEditing('new'); resetAdd(); } }, [initialAdd, resetAdd]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    const timeout = setTimeout(() => {
      setError('');
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      if (status.trim()) params.set('status', status.trim());
      if (department.trim()) params.set('department', department.trim());
      params.set('page', String(page));
      params.set('limit', '20');
      api<{items:Employee[]; total:number}>(`/employees?${params.toString()}`, { signal: controller.signal })
        .then(res => {
          setData(res);
          setSelected(prev => prev ? (res.items.find(e => e.id === prev.id) || prev) : null);
        })
        .catch(error => { if (error.name !== 'AbortError') setError(messageOf(error)); })
        .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    }, 250);
    return () => { clearTimeout(timeout); controller.abort(); };
  }, [search, status, department, page, revision]);

  function openEmployee(employee: Employee) {
    setSelected(employee);
    setDrawerError('');
    setDrawerNotice('');
    setDrawerActivationUrl('');
    setDrawerPreviewUrl('');
    setCopied(false);
    setInviteRole('employee');
  }

  async function invite(employee: Employee) {
    setInviteBusy(true);
    setDrawerError('');
    setDrawerNotice('');
    setDrawerActivationUrl('');
    setDrawerPreviewUrl('');
    setError('');
    try {
      const result = await api<{
        invitation: Invitation;
        activationUrl?: string;
        previewUrl?: string;
        emailDelivery?: { success: boolean; provider: string; messageId?: string };
      }>('/invitations', {
        method: 'POST',
        body: { employeeId: employee.id, role: inviteRole },
      });
      const act = result.invitation?.activationUrl || result.activationUrl || '';
      const prev = result.invitation?.previewUrl || result.previewUrl || '';
      const emailSent = result.emailDelivery?.success;
      const msg = emailSent
        ? `Invitation email successfully sent to ${employee.email}!`
        : act
          ? `Invitation created! Email could not be sent to ${employee.email} (Provider rejected/unverified). Use the activation link below.`
          : `Invitation created for ${employee.firstName} (${humanize(inviteRole)}).`;
      setNotice(msg);
      setActivationUrl(act);
      setPreviewUrl(prev);
      setDrawerNotice(msg);
      setDrawerActivationUrl(act);
      setDrawerPreviewUrl(prev);
      setRevision(r => r + 1);
    } catch (error) {
      const msg = messageOf(error);
      setError(msg);
      setDrawerError(msg);
    } finally {
      setInviteBusy(false);
    }
  }

  async function deleteEmp(employee: Employee) {
    if (!window.confirm(`Are you sure you want to permanently delete ${employee.firstName} ${employee.lastName}? All associated portal access and records will be deleted.`)) return;
    setDeleteBusy(true);
    setError('');
    setDrawerError('');
    try {
      await api(`/employees/${employee.id}`, { method: 'DELETE' });
      setSelected(null);
      setNotice(`Employee ${employee.firstName} ${employee.lastName} deleted successfully.`);
      setRevision(r => r + 1);
    } catch (err) {
      const msg = messageOf(err);
      setError(msg);
      setDrawerError(msg);
    } finally {
      setDeleteBusy(false);
    }
  }

  async function changeRole(employee: Employee, newRole: 'hr' | 'employee') {
    setRoleChangeBusy(true);
    setDrawerError('');
    setDrawerNotice('');
    try {
      await api(`/employees/${employee.id}/role`, {
        method: 'PATCH',
        body: { role: newRole },
      });
      const msg = `Portal role for ${employee.firstName} updated to ${humanize(newRole)}.`;
      setNotice(msg);
      setDrawerNotice(msg);
      setRevision(r => r + 1);
    } catch (err) {
      setDrawerError(messageOf(err));
    } finally {
      setRoleChangeBusy(false);
    }
  }

  async function handleResetPassword(employee: Employee) {
    if (!resetPasswordInput || resetPasswordInput.length < 6) return;
    setResetPasswordBusy(true);
    setDrawerError('');
    setDrawerNotice('');
    try {
      await api(`/employees/${employee.id}/reset-password`, {
        method: 'POST',
        body: { password: resetPasswordInput },
      });
      const msg = `Password for ${employee.firstName} has been updated successfully.`;
      setNotice(msg);
      setDrawerNotice(msg);
      setResetModal(false);
      setResetPasswordInput('');
    } catch (err) {
      setDrawerError(messageOf(err));
    } finally {
      setResetPasswordBusy(false);
    }
  }

  function saved(actUrl?: string, prevUrl?: string) {
    const edited = editing !== 'new';
    setEditing(null);
    setSelected(null);
    setNotice(edited ? 'Employee details updated.' : 'Employee added to your workspace.');
    if (actUrl) setActivationUrl(actUrl);
    if (prevUrl) setPreviewUrl(prevUrl);
    setRevision(revision + 1);
  }

  return (
    <>
      <SectionTitle
        eyebrow="PEOPLE & CULTURE"
        title="Your people."
        description="Every person, every detail. One connected directory."
        action={canManage && (
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="button button-secondary"
              onClick={() => void handleExportCsv()}
              disabled={exporting}
              title="Download employee directory as a sanitized CSV file"
            >
              <Download size={16} />
              {exporting ? 'Exporting…' : 'Export CSV'}
            </button>
            <button
              type="button"
              className="button button-secondary"
              onClick={() => { setBulkOpen(true); setBulkPreview(null); setBulkError(''); }}
              title="Bulk import employee records with dry-run verification"
            >
              <Upload size={16} />
              Bulk import
            </button>
            <button className="button button-primary" onClick={() => setEditing('new')}>
              <Plus size={17}/>Add employee
            </button>
          </div>
        )}
      />

      {notice && (
        <div className="success-notice" role="status">
          <Check size={17}/>
          <div>
            {notice}
            {activationUrl && (
              <>
                <p className="quiet-note">Direct activation link (for manual sharing or testing):</p>
                <div style={{display:'flex',gap:'8px',alignItems:'center',flexWrap:'wrap',marginTop:'4px'}}>
                  <a href={activationUrl} target="_blank" rel="noreferrer" className="button button-primary" style={{fontSize:'12px',padding:'4px 10px'}}>
                    Open activation link
                  </a>
                </div>
              </>
            )}
            {previewUrl && (
              <div style={{marginTop:'6px'}}>
                <p className="quiet-note">Delivered email preview:</p>
                <a href={previewUrl} target="_blank" rel="noreferrer" style={{color:'var(--primary)',fontWeight:600,fontSize:'13px'}}>
                  View sent email &rarr;
                </a>
              </div>
            )}
          </div>
          <button aria-label="Dismiss notice" className="icon-button" onClick={() => { setNotice(''); setActivationUrl(''); setPreviewUrl(''); }}>
            <X size={16}/>
          </button>
        </div>
      )}

      {error && <ErrorNotice message={error} retry={() => setRevision(revision + 1)}/>}

      <section className="panel directory-panel">
        <div className="directory-header">
          <div>
            <h2>Employee directory <span className="count-pill">{data?.total ?? '—'}</span></h2>
            <p>Your role determines which people are visible.</p>
          </div>
        </div>

        <div className="directory-toolbar">
          <label className="search-field">
            <Search size={18}/>
            <input
              aria-label="Search employees"
              placeholder="Search name, email or employee ID…"
              value={search}
              onChange={event => { setSearch(event.target.value); setPage(1); }}
            />
            {search && <button aria-label="Clear search" onClick={() => setSearch('')}><X size={15}/></button>}
          </label>
          <label className="filter-label">
            <span className="sr-only">Filter by department</span>
            <input aria-label="Filter by department" placeholder="Department" value={department} onChange={event => { setDepartment(event.target.value); setPage(1); }}/>
          </label>
          <label className="filter-label">
            <span className="sr-only">Filter by status</span>
            <select aria-label="Filter by status" value={status} onChange={event => { setStatus(event.target.value); setPage(1); }}>
              <option value="">All statuses</option>
              {statuses.map(value => <option key={value} value={value}>{humanize(value)}</option>)}
            </select>
          </label>
        </div>

        {loading ? (
          <Loading label="Finding your people…"/>
        ) : data?.items.length ? (
          <>
            <div className="table-scroll">
              <table className="directory-table">
                <thead>
                  <tr>
                    <th>Employee</th>
                    <th>Department / role</th>
                    <th>Office</th>
                    <th>Status</th>
                    <th>Joining date</th>
                    <th><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map(employee => (
                    <tr key={employee.id}>
                      <td>
                        <button className="person-button" onClick={() => openEmployee(employee)}>
                          <Person employee={employee}/>
                        </button>
                      </td>
                      <td>
                        <div className="cell-stack">
                          <strong>{employee.department}</strong>
                          <span>{employee.designation}</span>
                        </div>
                      </td>
                      <td>{employee.office}</td>
                      <td>
                        <div style={{display:'flex',gap:'4px',alignItems:'center'}}>
                          <Badge status={employee.status}/>
                          {employee.hasAccount && <span className="badge badge-active" title="User account active"><i></i>Active user</span>}
                        </div>
                      </td>
                      <td className="date-cell">{formatDate(employee.joinedOn)}</td>
                      <td>
                        {canManage ? (
                          <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                            {(!isOwner && employee.role === 'owner') ? null : (
                              <button
                                className="icon-button"
                                title="Edit employee"
                                aria-label={`Edit ${employee.firstName} ${employee.lastName}`}
                                onClick={() => setEditing(employee)}
                              >
                                <Pencil size={16}/>
                              </button>
                            )}
                            {(!isOwner && employee.role === 'owner') || employee.role === 'owner' ? null : (
                              <button
                                className="icon-button"
                                title="Delete employee"
                                aria-label={`Delete ${employee.firstName} ${employee.lastName}`}
                                onClick={() => deleteEmp(employee)}
                                style={{ color: '#ef4444' }}
                              >
                                <Trash2 size={16}/>
                              </button>
                            )}
                          </div>
                        ) : (
                          <button className="text-button" onClick={() => openEmployee(employee)}>View</button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="pagination">
              <span>Showing {(page - 1) * 20 + 1}–{(page - 1) * 20 + data.items.length} of {data.total} people</span>
              <div>
                <button className="icon-button" aria-label="Previous page" disabled={page === 1} onClick={() => setPage(page - 1)}>
                  <ChevronLeft size={17}/>
                </button>
                <span>Page {page}</span>
                <button className="icon-button" aria-label="Next page" disabled={page * 20 >= data.total} onClick={() => setPage(page + 1)}>
                  <ChevronRight size={17}/>
                </button>
              </div>
            </div>
          </>
        ) : (
          <Empty
            title={search || status || department ? 'No people match your filters.' : 'Meet your future team.'}
            description={search || status || department ? 'Try a different name, department or status.' : 'Add your first employee to start building your directory.'}
            action={canManage && !search && !status && !department && (
              <button className="button button-primary" onClick={() => setEditing('new')}>
                <Plus size={16}/>Add employee
              </button>
            )}
          />
        )}
      </section>

      {editing && (
        <EmployeeForm
          employee={editing === 'new' ? undefined : editing}
          close={() => setEditing(null)}
          saved={saved}
          isOwner={isOwner}
        />
      )}

      {selected && !editing && (
        <Drawer
          title="Employee profile"
          subtitle="The person behind the work."
          close={() => setSelected(null)}
        >
          <div className="drawer-body">
            {drawerError && <ErrorNotice message={drawerError}/>}
            {drawerNotice && (
              <div className="success-notice" role="status" style={{marginBottom:'16px'}}>
                <Check size={17}/>
                <div>
                  <strong>{drawerNotice}</strong>
                  {drawerActivationUrl && (
                    <div style={{marginTop:'8px'}}>
                      <p className="quiet-note" style={{margin:'0 0 6px 0'}}>Direct activation link (for manual sharing or testing):</p>
                      <div style={{display:'flex',gap:'8px',alignItems:'center',flexWrap:'wrap'}}>
                        <a href={drawerActivationUrl} target="_blank" rel="noreferrer" className="button button-primary" style={{fontSize:'13px',padding:'6px 12px'}}>
                          Open activation link
                        </a>
                        <button
                          type="button"
                          className="button button-secondary"
                          style={{fontSize:'13px',padding:'6px 12px'}}
                          onClick={() => {
                            navigator.clipboard.writeText(drawerActivationUrl);
                            setCopied(true);
                            setTimeout(() => setCopied(false), 2000);
                          }}
                        >
                          {copied ? 'Copied!' : 'Copy link'}
                        </button>
                      </div>
                    </div>
                  )}
                  {drawerPreviewUrl && (
                    <div style={{marginTop:'8px'}}>
                      <p className="quiet-note" style={{margin:'0 0 6px 0'}}>Delivered email preview:</p>
                      <a href={drawerPreviewUrl} target="_blank" rel="noreferrer" style={{color:'var(--primary)',fontWeight:600,fontSize:'13px'}}>
                        View Sent Email (Preview) &rarr;
                      </a>
                    </div>
                  )}
                </div>
                <button aria-label="Dismiss notice" className="icon-button" onClick={() => { setDrawerNotice(''); setDrawerActivationUrl(''); setDrawerPreviewUrl(''); }}>
                  <X size={16}/>
                </button>
              </div>
            )}

            <div className="profile-hero">
              <Avatar name={`${selected.firstName} ${selected.lastName}`}/>
              <h2>{selected.firstName} {selected.lastName}</h2>
              <p>{selected.designation} · {selected.department}</p>
              <div style={{display:'flex',gap:'6px',alignItems:'center'}}>
                <Badge status={selected.status}/>
                {selected.hasAccount && <span className="badge badge-active" title="User account is activated"><i></i>Account active ({humanize(selected.role || 'employee')})</span>}
              </div>
            </div>

            <dl className="details-list">
              {Object.entries({
                'Employee ID': selected.employeeCode,
                'Work email': selected.email,
                'Phone': selected.phone || 'Not added',
                'Office': selected.office,
                'Employment type': humanize(selected.employmentType),
                'Joining date': formatDate(selected.joinedOn),
                'Login account': selected.hasAccount ? `Active (${humanize(selected.role || 'employee')})` : selected.invitationPending ? 'Invitation pending' : 'Not yet invited'
              }).map(([key, value]) => (
                <div key={key}>
                  <dt>{key}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          </div>

          {canManage && (
            <div className="drawer-footer" style={{ flexDirection: 'column', gap: '10px' }}>
              {isOwner && !selected.hasAccount && (
                <div style={{ width: '100%', padding: '10px 14px', background: 'var(--surface-muted, #f8fafc)', borderRadius: '8px', border: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
                  <span style={{ fontSize: '13px', fontWeight: 600 }}>Account Role:</span>
                  <select
                    value={inviteRole}
                    onChange={e => setInviteRole(e.target.value as 'employee' | 'hr' | 'manager')}
                    style={{ padding: '6px 10px', borderRadius: '6px', fontSize: '13px', border: '1px solid var(--border)', background: 'var(--surface, #fff)' }}
                  >
                    <option value="employee">Employee (Self-Service Only)</option>
                    <option value="hr">Sub-Admin (HR Admin)</option>
                    <option value="manager">Manager (Line Lead)</option>
                  </select>
                </div>
              )}

              {isOwner && selected.hasAccount && selected.role !== 'owner' && (
                <div style={{ width: '100%', padding: '10px 14px', background: 'var(--surface-muted, #f8fafc)', borderRadius: '8px', border: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
                  <span style={{ fontSize: '13px', fontWeight: 600 }}>Role: <strong>{humanize(selected.role || 'employee')}</strong></span>
                  <button
                    type="button"
                    className="button button-secondary"
                    style={{ fontSize: '12px', padding: '5px 10px' }}
                    disabled={roleChangeBusy}
                    onClick={() => changeRole(selected, selected.role === 'hr' ? 'employee' : 'hr')}
                  >
                    {selected.role === 'hr' ? 'Demote to Employee' : 'Promote to Sub-Admin'}
                  </button>
                </div>
              )}

              {resetModal && (
                <div style={{ width: '100%', padding: '12px 14px', background: 'var(--surface-muted, #f8fafc)', borderRadius: '8px', border: '1px solid var(--border)' }}>
                  <div style={{ fontSize: '13px', fontWeight: 600, marginBottom: '8px' }}>
                    Reset password for {selected.firstName}:
                  </div>
                  <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                    <input
                      type="password"
                      minLength={6}
                      maxLength={128}
                      placeholder="New password (min 6 chars)"
                      value={resetPasswordInput}
                      onChange={e => setResetPasswordInput(e.target.value)}
                      style={{ flex: 1, padding: '6px 10px', fontSize: '13px', borderRadius: '6px', border: '1px solid var(--border)', background: 'var(--surface, #fff)' }}
                    />
                    <button
                      type="button"
                      className="button button-primary"
                      disabled={resetPasswordBusy || resetPasswordInput.length < 6}
                      onClick={() => handleResetPassword(selected)}
                      style={{ fontSize: '12px', padding: '6px 12px' }}
                    >
                      {resetPasswordBusy ? 'Saving…' : 'Save'}
                    </button>
                    <button
                      type="button"
                      className="button button-ghost"
                      onClick={() => { setResetModal(false); setResetPasswordInput(''); }}
                      style={{ fontSize: '12px', padding: '6px 8px' }}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', gap: '10px' }}>
                {selected.role === 'owner' ? <div /> : (
                  <button
                    type="button"
                    className="button button-secondary"
                    disabled={deleteBusy}
                    onClick={() => deleteEmp(selected)}
                    style={{ color: '#dc2626', borderColor: '#fca5a5' }}
                  >
                    <Trash2 size={16}/>
                    {deleteBusy ? 'Deleting…' : 'Delete'}
                  </button>
                )}

                <div style={{ display: 'flex', gap: '8px' }}>
                  {selected.hasAccount ? (
                    <button
                      type="button"
                      className="button button-secondary"
                      onClick={() => { setResetModal(r => !r); setResetPasswordInput(''); }}
                      title="Set a new password for this employee"
                    >
                      Reset password
                    </button>
                  ) : (
                    <button className="button button-secondary" disabled={inviteBusy} onClick={() => invite(selected)}>
                      <Mail size={16}/>
                      {inviteBusy ? 'Creating…' : selected.invitationPending ? 'Resend invitation' : 'Create invitation'}
                    </button>
                  )}
                  {(!isOwner && selected.role === 'owner') ? null : (
                    <button className="button button-primary" onClick={() => setEditing(selected)}>
                      <Pencil size={16}/>Edit details
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </Drawer>
      )}
    </>
  );
}
