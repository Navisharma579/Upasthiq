import { useEffect, useState, lazy, Suspense } from 'react';
import type { FormEvent } from 'react';
import {
  Bell,
  Briefcase,
  Calendar,
  CalendarCheck,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Cpu,
  FileText,
  History,
  LayoutDashboard,
  LifeBuoy,
  LogOut,
  Menu,
  Settings,
  ShieldAlert,
  ShieldCheck,
  User as UserIcon,
  Users,
  Wallet,
} from 'lucide-react';
import type { AuditEvent, Company, Employee, Session } from '@upasthiq/contracts';
import { api, messageOf, setCsrfToken } from './api';
import { Auth, Mfa } from './Auth';
import { Dashboard } from './Dashboard';
import { EmployeeDashboard } from './EmployeeDashboard';

const Attendance = lazy(() => import('./Attendance').then(m => ({ default: m.Attendance })));
const Leaves = lazy(() => import('./Leaves').then(m => ({ default: m.Leaves })));
const Payroll = lazy(() => import('./Payroll').then(m => ({ default: m.Payroll })));
const People = lazy(() => import('./People').then(m => ({ default: m.People })));
const Admins = lazy(() => import('./Admins').then(m => ({ default: m.Admins })));
const ApprovalsHub = lazy(() => import('./ApprovalsHub').then(m => ({ default: m.ApprovalsHub })));
const Assets = lazy(() => import('./Assets').then(m => ({ default: m.Assets })));
const Recruitment = lazy(() => import('./Recruitment').then(m => ({ default: m.Recruitment })));
const Kiosk = lazy(() => import('./Kiosk').then(m => ({ default: m.Kiosk })));
const AnnouncementsView = lazy(() => import('./EmployeeSelfService').then(m => ({ default: m.AnnouncementsView })));
const HelpdeskView = lazy(() => import('./EmployeeSelfService').then(m => ({ default: m.HelpdeskView })));
const HolidaysView = lazy(() => import('./EmployeeSelfService').then(m => ({ default: m.HolidaysView })));
const MyDocumentsView = lazy(() => import('./EmployeeSelfService').then(m => ({ default: m.MyDocumentsView })));
const MyRequestsView = lazy(() => import('./EmployeeSelfService').then(m => ({ default: m.MyRequestsView })));
const MyShiftsView = lazy(() => import('./EmployeeSelfService').then(m => ({ default: m.MyShiftsView })));
import {
  Avatar,
  Brand,
  DatePill,
  Empty,
  ErrorNotice,
  Field,
  Loading,
  SectionTitle,
} from './components';
import { formatDate, humanize } from './format';

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<
    | 'overview'
    | 'attendance'
    | 'shifts'
    | 'leaves'
    | 'holidays'
    | 'payroll'
    | 'documents'
    | 'requests'
    | 'approvals'
    | 'announcements'
    | 'assets'
    | 'recruitment'
    | 'kiosk'
    | 'helpdesk'
    | 'people'
    | 'profile'
    | 'activity'
    | 'settings'
    | 'admins'
  >('overview');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [addEmployeeOpen, setAddEmployeeOpen] = useState(false);
  const [viewMode, setViewMode] = useState<'admin' | 'employee'>('admin');
  const role = session?.user.role ?? 'employee';
  const isPrivileged = ['owner', 'hr', 'manager'].includes(role);
  const effectiveRole = role === 'employee' ? 'employee' : (viewMode === 'employee' ? 'employee' : role);
  const canManage = ['owner', 'hr'].includes(effectiveRole);
  const canViewActivity = ['owner', 'hr', 'auditor'].includes(effectiveRole);
  const isOwner = effectiveRole === 'owner';

  const [pendingApprovalsCount, setPendingApprovalsCount] = useState(0);

  // Profile state
  const [myProfile, setMyProfile] = useState<Employee | null>(null);
  const [phoneInput, setPhoneInput] = useState('');
  const [addressInput, setAddressInput] = useState('');
  const [emergencyContactNameInput, setEmergencyContactNameInput] = useState('');
  const [emergencyContactPhoneInput, setEmergencyContactPhoneInput] = useState('');
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileError, setProfileError] = useState('');
  const [profileSuccess, setProfileSuccess] = useState('');

  // Company settings state
  const [companyName, setCompanyName] = useState('');
  const [companyTimezone, setCompanyTimezone] = useState('');
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [settingsError, setSettingsError] = useState('');
  const [settingsSuccess, setSettingsSuccess] = useState('');

  // Activity log state
  const [activityEvents, setActivityEvents] = useState<AuditEvent[]>([]);
  const [activityTotal, setActivityTotal] = useState(0);
  const [activityPage, setActivityPage] = useState(1);
  const [activityLoading, setActivityLoading] = useState(false);
  const [activityError, setActivityError] = useState('');

  // Guard: Never allow an employee view to linger on an admin-only tab
  useEffect(() => {
    if (effectiveRole === 'employee' && ['people', 'admins', 'approvals', 'settings'].includes(activeTab)) {
      setActiveTab('overview');
    }
  }, [effectiveRole, activeTab]);

  // Load pending approvals count for privileged users (lightweight count endpoint)
  useEffect(() => {
    if (!session || !isPrivileged) return;
    api<{ total: number }>('/approvals/pending-count')
      .then(res => {
        setPendingApprovalsCount(res.total);
      })
      .catch(() => {
        Promise.all([
          api<{ items: { status: string }[] }>('/leaves/requests').catch(() => ({ items: [] })),
          api<{ items: { status: string }[] }>('/attendance/regularize').catch(() => ({ items: [] })),
        ])
          .then(([leaves, reg]) => {
            const pL = (leaves.items || []).filter(i => i.status === 'pending').length;
            const pR = (reg.items || []).filter(i => i.status === 'pending').length;
            setPendingApprovalsCount(pL + pR);
          })
          .catch(() => {});
      });
  }, [session, isPrivileged, activeTab === 'approvals']);

  function handleSession(newSession: Session) {
    setCsrfToken(newSession.csrfToken);
    setSession(newSession);
  }

  useEffect(() => {
    let active = true;
    api<Session>('/auth/me')
      .then(sess => {
        if (active) handleSession(sess);
      })
      .catch(() => {
        if (active) setSession(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleLogout(all = false) {
    try {
      await api(all ? '/auth/logout-all' : '/auth/logout', { method: 'POST' });
    } catch {
      // Logout even if call errors
    }
    setSession(null);
    setCsrfToken('');
    setActiveTab('overview');
    setViewMode('admin');
    setMyProfile(null);
    setActivityEvents([]);
  }

  // Load profile when profile tab opens
  useEffect(() => {
    if (!session || activeTab !== 'profile') return;
    const controller = new AbortController();
    api<{ employee: Employee | null }>('/me/profile', { signal: controller.signal })
      .then(res => {
        setMyProfile(res.employee);
        setPhoneInput(res.employee?.phone || '');
        setAddressInput(res.employee?.address || '');
        setEmergencyContactNameInput(res.employee?.emergencyContactName || '');
        setEmergencyContactPhoneInput(res.employee?.emergencyContactPhone || '');
      })
      .catch(err => {
        if (err.name !== 'AbortError') setProfileError(messageOf(err));
      });
    return () => controller.abort();
  }, [session, activeTab]);

  // Load company settings when settings tab opens
  useEffect(() => {
    if (!session || activeTab !== 'settings' || session.user.role !== 'owner') return;
    if (session.company) {
      setCompanyName(prev => prev || session.company.name || '');
      setCompanyTimezone(prev => prev || session.company.timezone || 'Asia/Kolkata');
    }
    const controller = new AbortController();
    api<{ company: Company }>('/company', { signal: controller.signal })
      .then(res => {
        setCompanyName(res.company.name);
        setCompanyTimezone(res.company.timezone);
      })
      .catch(err => {
        if (err.name !== 'AbortError') setSettingsError(messageOf(err));
      });
    return () => controller.abort();
  }, [session, activeTab]);

  // Load activity log when activity tab is active
  useEffect(() => {
    if (!session || activeTab !== 'activity') return;
    const controller = new AbortController();
    setActivityLoading(true);
    setActivityError('');
    const endpoint = effectiveRole === 'employee' ? '/me/activity' : `/audit-events?page=${activityPage}&limit=15`;
    api<{ items: AuditEvent[]; total?: number }>(endpoint, {
      signal: controller.signal,
    })
      .then(res => {
        setActivityEvents(res.items);
        setActivityTotal(res.total ?? res.items.length);
      })
      .catch(err => {
        if (err.name !== 'AbortError') setActivityError(messageOf(err));
      })
      .finally(() => {
        setActivityLoading(false);
      });
    return () => controller.abort();
  }, [session, activeTab, activityPage, effectiveRole]);

  async function saveProfile(e: FormEvent) {
    e.preventDefault();
    if (!myProfile) return;
    setProfileSaving(true);
    setProfileError('');
    setProfileSuccess('');
    try {
      const res = await api<{ employee: Employee }>('/me/profile', {
        method: 'PATCH',
        body: {
          phone: phoneInput.trim(),
          address: addressInput.trim(),
          emergencyContactName: emergencyContactNameInput.trim(),
          emergencyContactPhone: emergencyContactPhoneInput.trim(),
          version: myProfile.version,
        },
      });
      setMyProfile(res.employee);
      setProfileSuccess('Profile contact and address details updated.');
    } catch (err) {
      setProfileError(messageOf(err));
    } finally {
      setProfileSaving(false);
    }
  }

  async function saveCompany(e: FormEvent) {
    e.preventDefault();
    setSettingsSaving(true);
    setSettingsError('');
    setSettingsSuccess('');
    try {
      const res = await api<{ company: Company }>('/company', {
        method: 'PATCH',
        body: { name: companyName.trim(), timezone: companyTimezone.trim() },
      });
      if (session) {
        setSession({ ...session, company: res.company });
      }
      setSettingsSuccess('Workspace details updated.');
    } catch (err) {
      setSettingsError(messageOf(err));
    } finally {
      setSettingsSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="app-loading">
        <Loading label="Opening your workspace…" />
      </div>
    );
  }

  if (!session) {
    return <Auth onSession={handleSession} />;
  }

  if (session.mfaRequired) {
    return <Mfa session={session} onSession={handleSession} logout={() => handleLogout(false)} />;
  }

  return (
    <div className="workspace-layout">
      {/* 1. Modern Enterprise Left Sidebar */}
      <aside className={`workspace-sidebar ${sidebarOpen ? 'open' : ''}`}>
        <div className="sidebar-brand-wrap">
          <Brand />
          <span className="sidebar-badge">ENTERPRISE</span>
        </div>

        {/* Portal Switcher for Admins & Managers */}
        {isPrivileged && (
          <div className="sidebar-portal-switch">
            <button
              type="button"
              className={`portal-toggle-btn ${viewMode === 'employee' ? 'active' : ''}`}
              onClick={() => {
                const next = viewMode === 'employee' ? 'admin' : 'employee';
                setViewMode(next);
                setActiveTab('overview');
              }}
            >
              {viewMode === 'employee' ? (
                <>
                  <ShieldCheck size={14} />
                  <span>Admin Workspace</span>
                </>
              ) : (
                <>
                  <UserIcon size={14} />
                  <span>My Employee ESS</span>
                </>
              )}
            </button>
          </div>
        )}

        {/* Sidebar Navigation */}
        <nav className="sidebar-nav">
          {effectiveRole === 'employee' ? (
            /* ── EMPLOYEE SELF-SERVICE NAVIGATION (Strictly Personal) ── */
            <>
              <div className="sidebar-group-title">MY WORKSPACE (ESS)</div>

              <button
                type="button"
                className={`sidebar-nav-item ${activeTab === 'overview' ? 'active' : ''}`}
                onClick={() => { setActiveTab('overview'); setSidebarOpen(false); }}
              >
                <LayoutDashboard size={18} />
                <span>My Dashboard</span>
              </button>

              <button
                type="button"
                className={`sidebar-nav-item ${activeTab === 'attendance' ? 'active' : ''}`}
                onClick={() => { setActiveTab('attendance'); setSidebarOpen(false); }}
              >
                <Clock size={18} />
                <span>Attendance & Clock</span>
              </button>

              <button
                type="button"
                className={`sidebar-nav-item ${activeTab === 'leaves' ? 'active' : ''}`}
                onClick={() => { setActiveTab('leaves'); setSidebarOpen(false); }}
              >
                <Calendar size={18} />
                <span>Leaves & Holidays</span>
              </button>

              <button
                type="button"
                className={`sidebar-nav-item ${activeTab === 'shifts' ? 'active' : ''}`}
                onClick={() => { setActiveTab('shifts'); setSidebarOpen(false); }}
              >
                <Clock size={18} />
                <span>My Shifts</span>
              </button>

              <button
                type="button"
                className={`sidebar-nav-item ${activeTab === 'payroll' ? 'active' : ''}`}
                onClick={() => { setActiveTab('payroll'); setSidebarOpen(false); }}
              >
                <Wallet size={18} />
                <span>My Payslips & Tax</span>
              </button>

              <button
                type="button"
                className={`sidebar-nav-item ${activeTab === 'requests' ? 'active' : ''}`}
                onClick={() => { setActiveTab('requests'); setSidebarOpen(false); }}
              >
                <CalendarCheck size={18} />
                <span>My Requests</span>
              </button>

              <button
                type="button"
                className={`sidebar-nav-item ${activeTab === 'documents' ? 'active' : ''}`}
                onClick={() => { setActiveTab('documents'); setSidebarOpen(false); }}
              >
                <FileText size={18} />
                <span>My Documents</span>
              </button>

              <div className="sidebar-group-title">COMMUNICATION & SUPPORT</div>

              <button
                type="button"
                className={`sidebar-nav-item ${activeTab === 'announcements' ? 'active' : ''}`}
                onClick={() => { setActiveTab('announcements'); setSidebarOpen(false); }}
              >
                <Bell size={18} />
                <span>Notice Board</span>
              </button>

              <button
                type="button"
                className={`sidebar-nav-item ${activeTab === 'helpdesk' ? 'active' : ''}`}
                onClick={() => { setActiveTab('helpdesk'); setSidebarOpen(false); }}
              >
                <LifeBuoy size={18} />
                <span>Helpdesk & Queries</span>
              </button>

              <button
                type="button"
                className={`sidebar-nav-item ${activeTab === 'assets' ? 'active' : ''}`}
                onClick={() => { setActiveTab('assets'); setSidebarOpen(false); }}
              >
                <Cpu size={18} />
                <span>My Assets</span>
              </button>

              <div className="sidebar-group-title">MY ACCOUNT</div>

              <button
                type="button"
                className={`sidebar-nav-item ${activeTab === 'profile' ? 'active' : ''}`}
                onClick={() => { setActiveTab('profile'); setSidebarOpen(false); }}
              >
                <UserIcon size={18} />
                <span>Profile & Security</span>
              </button>
            </>
          ) : (
            /* ── ADMIN & MANAGEMENT WORKSPACE NAVIGATION (Full Company Management) ── */
            <>
              <div className="sidebar-group-title">MANAGEMENT & OPS</div>

              <button
                type="button"
                className={`sidebar-nav-item ${activeTab === 'overview' ? 'active' : ''}`}
                onClick={() => { setActiveTab('overview'); setSidebarOpen(false); }}
              >
                <LayoutDashboard size={18} />
                <span>Overview Dashboard</span>
              </button>

              <button
                type="button"
                className={`sidebar-nav-item ${activeTab === 'people' ? 'active' : ''}`}
                onClick={() => { setActiveTab('people'); setSidebarOpen(false); }}
              >
                <Users size={18} />
                <span>People & Directory</span>
              </button>

              <button
                type="button"
                className={`sidebar-nav-item ${activeTab === 'approvals' ? 'active' : ''}`}
                onClick={() => { setActiveTab('approvals'); setSidebarOpen(false); }}
              >
                <CalendarCheck size={18} />
                <span>Approvals Hub</span>
                {pendingApprovalsCount > 0 && (
                  <span className="count-pill" style={{ background: '#fee2e2', color: '#dc2626', marginLeft: 'auto', fontWeight: 700, fontSize: '11px', padding: '2px 7px' }}>
                    {pendingApprovalsCount}
                  </span>
                )}
              </button>

              <button
                type="button"
                className={`sidebar-nav-item ${activeTab === 'attendance' ? 'active' : ''}`}
                onClick={() => { setActiveTab('attendance'); setSidebarOpen(false); }}
              >
                <Clock size={18} />
                <span>Team Attendance & Roster</span>
              </button>

              <button
                type="button"
                className={`sidebar-nav-item ${activeTab === 'kiosk' ? 'active' : ''}`}
                onClick={() => { setActiveTab('kiosk'); setSidebarOpen(false); }}
              >
                <Camera size={18} />
                <span>Front-Desk Kiosk</span>
              </button>

              <button
                type="button"
                className={`sidebar-nav-item ${activeTab === 'shifts' ? 'active' : ''}`}
                onClick={() => { setActiveTab('shifts'); setSidebarOpen(false); }}
              >
                <Clock size={18} />
                <span>Shift Management</span>
              </button>

              <button
                type="button"
                className={`sidebar-nav-item ${activeTab === 'leaves' ? 'active' : ''}`}
                onClick={() => { setActiveTab('leaves'); setSidebarOpen(false); }}
              >
                <Calendar size={18} />
                <span>Leave Management</span>
              </button>

              <button
                type="button"
                className={`sidebar-nav-item ${activeTab === 'payroll' ? 'active' : ''}`}
                onClick={() => { setActiveTab('payroll'); setSidebarOpen(false); }}
              >
                <Wallet size={18} />
                <span>Payroll Processing</span>
              </button>

              <div className="sidebar-group-title">COMMUNICATION & TICKETS</div>

              <button
                type="button"
                className={`sidebar-nav-item ${activeTab === 'announcements' ? 'active' : ''}`}
                onClick={() => { setActiveTab('announcements'); setSidebarOpen(false); }}
              >
                <Bell size={18} />
                <span>Announcements (HR)</span>
              </button>

              <button
                type="button"
                className={`sidebar-nav-item ${activeTab === 'helpdesk' ? 'active' : ''}`}
                onClick={() => { setActiveTab('helpdesk'); setSidebarOpen(false); }}
              >
                <LifeBuoy size={18} />
                <span>Helpdesk Tickets</span>
              </button>

              <button
                type="button"
                className={`sidebar-nav-item ${activeTab === 'assets' ? 'active' : ''}`}
                onClick={() => { setActiveTab('assets'); setSidebarOpen(false); }}
              >
                <Cpu size={18} />
                <span>Company Assets</span>
              </button>

              <button
                type="button"
                className={`sidebar-nav-item ${activeTab === 'recruitment' ? 'active' : ''}`}
                onClick={() => { setActiveTab('recruitment'); setSidebarOpen(false); }}
              >
                <Briefcase size={18} />
                <span>Recruitment & ATS</span>
              </button>

              {(isOwner || canViewActivity) && (
                <div className="sidebar-group-title">GOVERNANCE & SYSTEM</div>
              )}

              {isOwner && (
                <button
                  type="button"
                  className={`sidebar-nav-item ${activeTab === 'admins' ? 'active' : ''}`}
                  onClick={() => { setActiveTab('admins'); setSidebarOpen(false); }}
                >
                  <ShieldCheck size={18} />
                  <span>Sub Admins</span>
                </button>
              )}

              {isOwner && (
                <button
                  type="button"
                  className={`sidebar-nav-item ${activeTab === 'settings' ? 'active' : ''}`}
                  onClick={() => { setActiveTab('settings'); setSidebarOpen(false); }}
                >
                  <Settings size={18} />
                  <span>Company Settings</span>
                </button>
              )}

              {canViewActivity && (
                <button
                  type="button"
                  className={`sidebar-nav-item ${activeTab === 'activity' ? 'active' : ''}`}
                  onClick={() => { setActiveTab('activity'); setActivityPage(1); setSidebarOpen(false); }}
                >
                  <History size={18} />
                  <span>Activity & Audit</span>
                </button>
              )}

              <div className="sidebar-group-title">MY ACCOUNT</div>

              <button
                type="button"
                className={`sidebar-nav-item ${activeTab === 'profile' ? 'active' : ''}`}
                onClick={() => { setActiveTab('profile'); setSidebarOpen(false); }}
              >
                <UserIcon size={18} />
                <span>Admin Profile</span>
              </button>
            </>
          )}
        </nav>

        {/* Sidebar Footer User Card */}
        <div className="sidebar-user-footer">
          <div className="sidebar-user-avatar">
            <Avatar name={session.user.name} small />
          </div>
          <div className="sidebar-user-meta">
            <div className="sidebar-user-name">{session.user.name}</div>
            <div className="sidebar-user-role">
              {viewMode === 'employee' && role !== 'employee' ? 'Employee View' : humanize(role)}
            </div>
          </div>
          <button
            type="button"
            className="sidebar-logout-btn"
            title="Sign out"
            onClick={() => handleLogout(false)}
          >
            <LogOut size={16} />
          </button>
        </div>
      </aside>

      {/* Mobile Sidebar Backdrop */}
      {sidebarOpen && (
        <div
          className="sidebar-backdrop"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* 2. Main Area */}
      <div className="workspace-main-area">
        <header className="workspace-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <button
              type="button"
              className="icon-button mobile-menu-btn"
              onClick={() => setSidebarOpen(!sidebarOpen)}
              title="Toggle Navigation"
            >
              <Menu size={20} />
            </button>
            <span className="tenant-tag">🏢 {session.company.name}</span>
          </div>

          <div className="header-actions">
            {isPrivileged && (
              <button
                type="button"
                className={`button ${viewMode === 'employee' ? 'button-secondary' : 'button-ghost'}`}
                style={{
                  height: '32px',
                  fontSize: '12px',
                  padding: '0 12px',
                  gap: '6px',
                  borderRadius: '6px',
                  background: viewMode === 'employee' ? '#e0f2fe' : undefined,
                  color: viewMode === 'employee' ? '#0369a1' : undefined,
                }}
                onClick={() => {
                  const next = viewMode === 'employee' ? 'admin' : 'employee';
                  setViewMode(next);
                  setActiveTab('overview');
                }}
              >
                {viewMode === 'employee' ? (
                  <>
                    <ShieldCheck size={14} />
                    <span>Admin Workspace</span>
                  </>
                ) : (
                  <>
                    <UserIcon size={14} />
                    <span>My Employee ESS</span>
                  </>
                )}
              </button>
            )}

            <DatePill />

            <button
              type="button"
              className="icon-button logout-btn"
              title="Sign out"
              onClick={() => handleLogout(false)}
            >
              <LogOut size={16} />
            </button>
          </div>
        </header>

        <main className="workspace-content">
          {isPrivileged && viewMode === 'employee' && (
            <div style={{ background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: '8px', padding: '10px 16px', marginBottom: '20px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', color: '#1e40af' }}>
                <UserIcon size={16} />
                <span>Viewing as <strong>Employee Self-Service (Personal Mode)</strong>. Switch to Admin Workspace to manage all employees, directory, or payroll.</span>
              </div>
              <button
                type="button"
                className="button button-primary"
                style={{ fontSize: '12px', padding: '5px 12px', height: '30px' }}
                onClick={() => { setViewMode('admin'); setActiveTab('overview'); }}
              >
                <ShieldCheck size={14} style={{ marginRight: '5px' }} />
                Switch to Admin Workspace
              </button>
            </div>
          )}
          <Suspense fallback={<Loading label="Loading module..." />}>
          {activeTab === 'overview' && (
            effectiveRole === 'employee' ? (
              <EmployeeDashboard
                session={session}
                onNavigate={(tab) => {
                  setActiveTab(tab as typeof activeTab);
                }}
              />
            ) : (
              <Dashboard
                session={session}
                navigate={(page: string) => {
                  setActiveTab(page as typeof activeTab);
                }}
                addEmployee={() => {
                  setActiveTab('people');
                  setAddEmployeeOpen(true);
                }}
              />
            )
          )}

          {activeTab === 'attendance' && (
            <Attendance isManager={['owner', 'hr', 'manager', 'payroll_admin'].includes(role)} session={session} />
          )}

          {activeTab === 'shifts' && (
            <MyShiftsView session={session} />
          )}

          {activeTab === 'leaves' && (
            <Leaves session={session} effectiveRole={effectiveRole} />
          )}

          {activeTab === 'holidays' && (
            <HolidaysView />
          )}

          {activeTab === 'payroll' && (
            <Payroll session={session} effectiveRole={effectiveRole} />
          )}

          {activeTab === 'documents' && (
            <MyDocumentsView />
          )}

          {activeTab === 'requests' && (
            <MyRequestsView />
          )}

          {activeTab === 'approvals' && (
            <ApprovalsHub session={session} />
          )}

          {activeTab === 'announcements' && (
            <AnnouncementsView canManage={canManage} />
          )}

          {activeTab === 'assets' && (
            <Assets session={session} canManage={canManage} />
          )}

          {activeTab === 'recruitment' && (
            <Recruitment session={session} canManage={canManage} />
          )}

          {activeTab === 'kiosk' && (
            <Kiosk session={session} />
          )}

          {activeTab === 'helpdesk' && (
            <HelpdeskView canManage={canManage} />
          )}

          {activeTab === 'people' && (
          effectiveRole === 'employee' ? (
            <div className="panel" style={{ textAlign: 'center', padding: '56px 24px', maxWidth: '640px', margin: '40px auto' }}>
              <div style={{ width: 56, height: 56, borderRadius: '50%', background: 'var(--error-subtle, #fee2e2)', color: 'var(--error, #ef4444)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', marginBottom: 16 }}>
                <ShieldAlert size={32} />
              </div>
              <h2 style={{ margin: '0 0 8px' }}>Access Denied (403 Forbidden)</h2>
              <p style={{ color: 'var(--text-muted)', lineHeight: 1.6, marginBottom: 24 }}>
                You do not have administrative permissions to access employee directory management. Your account is restricted strictly to Employee Self-Service.
              </p>
              <button className="button button-primary" onClick={() => setActiveTab('overview')}>
                Return to My Dashboard
              </button>
            </div>
          ) : (
            <People
              canManage={canManage}
              isOwner={isOwner}
              initialAdd={addEmployeeOpen}
              resetAdd={() => setAddEmployeeOpen(false)}
            />
          )
        )}

        {activeTab === 'admins' && isOwner && <Admins/>}
          </Suspense>

        {activeTab === 'profile' && (
          <div className="profile-page">
            <SectionTitle
              eyebrow="YOUR IDENTITY"
              title="Personal Profile"
              description="Review your active employment details and update your contact number."
            />
            {profileError && <ErrorNotice message={profileError} />}
            {profileSuccess && (
              <div className="success-notice" role="status">
                <Check size={17} />
                <span>{profileSuccess}</span>
              </div>
            )}
            {myProfile ? (
              <div className="panel profile-card">
                <div className="profile-hero">
                  <Avatar name={`${myProfile.firstName} ${myProfile.lastName}`} />
                  <div>
                    <h2>{myProfile.firstName} {myProfile.lastName}</h2>
                    <p>{myProfile.designation} · {myProfile.department}</p>
                    <span className={`badge badge-${myProfile.status}`}>{humanize(myProfile.status)}</span>
                  </div>
                </div>

                <dl className="details-list">
                  <div>
                    <dt>Employee ID</dt>
                    <dd>{myProfile.employeeCode}</dd>
                  </div>
                  <div>
                    <dt>Work Email</dt>
                    <dd>{myProfile.email}</dd>
                  </div>
                  <div>
                    <dt>Office</dt>
                    <dd>{myProfile.office}</dd>
                  </div>
                  <div>
                    <dt>Employment Type</dt>
                    <dd>{humanize(myProfile.employmentType)}</dd>
                  </div>
                  <div>
                    <dt>Joining Date</dt>
                    <dd>{formatDate(myProfile.joinedOn)}</dd>
                  </div>
                </dl>

                <form onSubmit={saveProfile} className="profile-edit-form">
                  <h3>Personal & Emergency Contact</h3>
                  <Field label="Phone number" hint="Your primary contact number.">
                    <input
                      type="tel"
                      maxLength={24}
                      value={phoneInput}
                      onChange={e => setPhoneInput(e.target.value)}
                      placeholder="+91 98765 43210"
                    />
                  </Field>
                  <Field label="Current Residential Address" hint="Your current local address.">
                    <input
                      maxLength={250}
                      value={addressInput}
                      onChange={e => setAddressInput(e.target.value)}
                      placeholder="e.g. Flat 302, Green Glen Layout, Bellandur, Bengaluru"
                    />
                  </Field>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' }}>
                    <Field label="Emergency Contact Person">
                      <input
                        maxLength={100}
                        value={emergencyContactNameInput}
                        onChange={e => setEmergencyContactNameInput(e.target.value)}
                        placeholder="e.g. Ramesh Sharma (Father)"
                      />
                    </Field>
                    <Field label="Emergency Contact Phone">
                      <input
                        type="tel"
                        maxLength={24}
                        value={emergencyContactPhoneInput}
                        onChange={e => setEmergencyContactPhoneInput(e.target.value)}
                        placeholder="+91 98765 43210"
                      />
                    </Field>
                  </div>
                  <div className="form-actions">
                    <button className="button button-primary" disabled={profileSaving}>
                      {profileSaving ? 'Saving…' : 'Save profile details'}
                      <Check size={16} />
                    </button>
                  </div>
                </form>
              </div>
            ) : (
              <div className="panel">
                <Empty
                  title="No profile linked"
                  description="Your user account is not currently linked to an employee profile in this workspace."
                />
              </div>
            )}
          </div>
        )}

        {activeTab === 'activity' && (
          effectiveRole === 'employee' ? (
            <div className="activity-page">
              <SectionTitle
                eyebrow="MY ACTIVITY"
                title="My Activity History"
                description="A chronological record of your punches, breaks, leave requests, and profile updates."
              />
              {activityError && <ErrorNotice message={activityError} />}
              <div className="panel">
                {activityLoading ? (
                  <Loading label="Loading your activity history…" />
                ) : activityEvents.length ? (
                  <div className="table-scroll">
                    <table className="directory-table">
                      <thead>
                        <tr>
                          <th>Action</th>
                          <th>Details</th>
                          <th>Timestamp (IST)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {activityEvents.map(event => (
                          <tr key={event.id}>
                            <td>
                              <strong>{humanize(event.action)}</strong>
                            </td>
                            <td>{event.targetLabel}</td>
                            <td className="date-cell">
                              {new Date(event.createdAt).toLocaleString('en-IN', {
                                timeZone: 'Asia/Kolkata',
                                dateStyle: 'medium',
                                timeStyle: 'short',
                              })}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <Empty
                    title="No activity recorded yet"
                    description="Your attendance punches, break records, and requests will appear here as you work."
                  />
                )}
              </div>
            </div>
          ) : !canViewActivity ? (
            <div className="panel" style={{ textAlign: 'center', padding: '56px 24px', maxWidth: '640px', margin: '40px auto' }}>
              <div style={{ width: 56, height: 56, borderRadius: '50%', background: 'var(--error-subtle, #fee2e2)', color: 'var(--error, #ef4444)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', marginBottom: 16 }}>
                <ShieldAlert size={32} />
              </div>
              <h2 style={{ margin: '0 0 8px' }}>Access Denied (403 Forbidden)</h2>
              <p style={{ color: 'var(--text-muted)', lineHeight: 1.6, marginBottom: 24 }}>
                Company audit logs and administrative activity records are restricted to workspace administrators.
              </p>
              <button className="button button-primary" onClick={() => setActiveTab('overview')}>
                Return to My Dashboard
              </button>
            </div>
          ) : (
            <div className="activity-page">
              <SectionTitle
                eyebrow="AUDIT TRAIL"
                title="Workspace Activity"
                description="A chronological record of changes, logins, and administrative actions in your company."
              />
              {activityError && <ErrorNotice message={activityError} />}
              <div className="panel">
                {activityLoading ? (
                  <Loading label="Loading audit trail…" />
                ) : activityEvents.length ? (
                  <>
                    <div className="table-scroll">
                      <table className="directory-table">
                        <thead>
                          <tr>
                            <th>Action</th>
                            <th>Actor</th>
                            <th>Target</th>
                            <th>Timestamp</th>
                          </tr>
                        </thead>
                        <tbody>
                          {activityEvents.map(event => (
                            <tr key={event.id}>
                              <td>
                                <strong>{humanize(event.action)}</strong>
                              </td>
                              <td>{event.actorName}</td>
                              <td>{event.targetLabel}</td>
                              <td className="date-cell">
                                {new Date(event.createdAt).toLocaleString('en-IN', {
                                  dateStyle: 'medium',
                                  timeStyle: 'short',
                                })}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <div className="pagination">
                      <span>
                        Showing {(activityPage - 1) * 15 + 1}–{Math.min(activityPage * 15, activityTotal)} of{' '}
                        {activityTotal} events
                      </span>
                      <div>
                        <button
                          className="icon-button"
                          aria-label="Previous page"
                          disabled={activityPage === 1}
                          onClick={() => setActivityPage(activityPage - 1)}
                        >
                          <ChevronLeft size={17} />
                        </button>
                        <span>Page {activityPage}</span>
                        <button
                          className="icon-button"
                          aria-label="Next page"
                          disabled={activityPage * 15 >= activityTotal}
                          onClick={() => setActivityPage(activityPage + 1)}
                        >
                          <ChevronRight size={17} />
                        </button>
                      </div>
                    </div>
                  </>
                ) : (
                  <Empty
                    title="No activity recorded"
                    description="Administrative and authentication events will appear here as they occur."
                  />
                )}
              </div>
            </div>
          )
        )}

        {activeTab === 'settings' && (
          effectiveRole === 'employee' ? (
            <div className="settings-page">
              <SectionTitle
                eyebrow="ACCOUNT & SESSIONS"
                title="Employee Settings"
                description="Manage your active sessions and view your timezone configuration."
              />
              <div className="panel">
                <div style={{ marginBottom: '24px' }}>
                  <h3>System Timezone</h3>
                  <p className="quiet-note" style={{ margin: '6px 0 12px' }}>
                    All attendance punches, leave dates, and shift timings operate on Indian Standard Time.
                  </p>
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '8px 14px', borderRadius: '6px', background: 'var(--surface-muted, #f8fafc)', border: '1px solid var(--border)' }}>
                    <Clock size={16} style={{ color: 'var(--primary)' }} />
                    <span style={{ fontWeight: 600 }}>Asia/Kolkata (IST UTC+05:30)</span>
                  </div>
                </div>

                <div className="security-danger-zone">
                  <h3>Global Sessions</h3>
                  <p className="quiet-note">
                    Sign out of all active web and mobile sessions across all your devices.
                  </p>
                  <button
                    type="button"
                    className="button button-secondary"
                    onClick={() => handleLogout(true)}
                  >
                    <LogOut size={16} />
                    Sign out all devices
                  </button>
                </div>
              </div>
            </div>
          ) : isOwner ? (
            <div className="settings-page">
              <SectionTitle
                eyebrow="COMPANY SETTINGS"
                title="Workspace Administration"
                description="Configure your organization's legal name, primary timezone, and session rules."
              />
              {settingsError && <ErrorNotice message={settingsError} />}
              {settingsSuccess && (
                <div className="success-notice" role="status">
                  <Check size={17} />
                  <span>{settingsSuccess}</span>
                </div>
              )}
              <div className="panel">
                <form onSubmit={saveCompany} className="settings-form">
                  <Field label="Company Name">
                    <input
                      required
                      maxLength={120}
                      value={companyName}
                      onChange={e => setCompanyName(e.target.value)}
                      placeholder="Company Legal Name"
                    />
                  </Field>

                  <Field label="Primary Timezone" hint="Standard IANA timezone (e.g. Asia/Kolkata, UTC)">
                    <input
                      required
                      maxLength={80}
                      value={companyTimezone}
                      onChange={e => setCompanyTimezone(e.target.value)}
                      placeholder="Asia/Kolkata"
                    />
                  </Field>

                  <div className="form-actions">
                    <button className="button button-primary" disabled={settingsSaving}>
                      {settingsSaving ? 'Saving…' : 'Save workspace settings'}
                      <Check size={16} />
                    </button>
                  </div>
                </form>

                <div style={{ margin: '24px 0', padding: '16px', background: '#f8fafc', border: '1px solid var(--border)', borderRadius: '8px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <ShieldCheck size={18} style={{ color: '#16a34a' }} />
                      <h3 style={{ margin: 0, fontSize: '15px' }}>Enterprise Subscription & Platform Safety</h3>
                    </div>
                    <span className="badge badge-active" style={{ textTransform: 'uppercase', fontSize: '11px', letterSpacing: '0.05em' }}>
                      Active · Enterprise
                    </span>
                  </div>
                  <p className="quiet-note" style={{ margin: '0 0 12px', fontSize: '13px' }}>
                    Multi-tenant data isolation active. High-availability automated failover with 15-minute RPO and 1-hour RTO compliance targets.
                  </p>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px' }}>
                    <div style={{ background: '#ffffff', padding: '10px 14px', borderRadius: '6px', border: '1px solid #e2e8f0' }}>
                      <div style={{ fontSize: '11px', color: '#64748b', fontWeight: 600, textTransform: 'uppercase' }}>Employee Capacity</div>
                      <div style={{ fontSize: '16px', fontWeight: 700, color: 'var(--navy, #102b55)', marginTop: '2px' }}>
                        1,000 Seats Included
                      </div>
                    </div>
                    <div style={{ background: '#ffffff', padding: '10px 14px', borderRadius: '6px', border: '1px solid #e2e8f0' }}>
                      <div style={{ fontSize: '11px', color: '#64748b', fontWeight: 600, textTransform: 'uppercase' }}>Statutory Engine</div>
                      <div style={{ fontSize: '16px', fontWeight: 700, color: '#16a34a', marginTop: '2px' }}>
                        Labour Codes (2025/26)
                      </div>
                    </div>
                    <div style={{ background: '#ffffff', padding: '10px 14px', borderRadius: '6px', border: '1px solid #e2e8f0' }}>
                      <div style={{ fontSize: '11px', color: '#64748b', fontWeight: 600, textTransform: 'uppercase' }}>Disaster Recovery</div>
                      <div style={{ fontSize: '16px', fontWeight: 700, color: '#2563eb', marginTop: '2px' }}>
                        Dual Memory & Mongo
                      </div>
                    </div>
                  </div>
                </div>

                <div className="security-danger-zone">
                  <h3>Global Sessions</h3>
                  <p className="quiet-note">
                    Sign out of all active web and mobile sessions across all your devices.
                  </p>
                  <button
                    type="button"
                    className="button button-secondary"
                    onClick={() => handleLogout(true)}
                  >
                    <LogOut size={16} />
                    Sign out all devices
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="settings-page">
              <SectionTitle
                eyebrow="ACCOUNT & SESSIONS"
                title="Settings"
                description="Manage your active sessions."
              />
              <div className="panel">
                <div className="security-danger-zone">
                  <h3>Global Sessions</h3>
                  <p className="quiet-note">
                    Sign out of all active web and mobile sessions across all your devices.
                  </p>
                  <button
                    type="button"
                    className="button button-secondary"
                    onClick={() => handleLogout(true)}
                  >
                    <LogOut size={16} />
                    Sign out all devices
                  </button>
                </div>
              </div>
            </div>
          )
        )}
        </main>

        <footer className="workspace-footer">
          <div>
            <span>Upasthiq Enterprise HRMS</span>
            <span>·</span>
            <span>Indian Statutory Compliance · Asia/Kolkata</span>
          </div>
          <div>
            <button type="button" className="text-button" onClick={() => handleLogout(true)}>
              Sign out all devices
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
