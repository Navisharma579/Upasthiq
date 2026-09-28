import { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  ArrowUpRight,
  Bell,
  Building2,
  CalendarCheck,
  CalendarDays,
  CheckCircle2,
  Clock,
  Clock3,
  FileSpreadsheet,
  Mail,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  UserCheck,
  Users,
  Wallet,
} from 'lucide-react';
import type { Dashboard as DashboardData, Session } from '@upasthiq/contracts';
import { api, messageOf } from './api';
import { ActivityList, ArrowLink, Badge, Empty, ErrorNotice, Loading, Person, SectionTitle } from './components';

interface DashboardProps {
  session: Session;
  navigate: (page: string) => void;
  addEmployee: () => void;
}

export function Dashboard({ session, navigate, addEmployee }: DashboardProps) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  const canManage = ['owner', 'hr'].includes(session.user.role);
  const isOwner = session.user.role === 'owner';

  useEffect(() => {
    const controller = new AbortController();
    setError('');
    api<DashboardData>('/dashboard', { signal: controller.signal })
      .then(setData)
      .catch(error => {
        if (error.name !== 'AbortError') setError(messageOf(error));
      });
    return () => controller.abort();
  }, [attempt]);

  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  if (error) return <ErrorNotice message={error} retry={() => setAttempt(attempt + 1)} />;
  if (!data) return <Loading label="Loading workspace overview & workforce analytics…" />;

  const stats = [
    {
      label: 'Total Workforce',
      value: data.totalEmployees,
      description: 'Registered people in workspace',
      icon: Users,
      color: 'blue',
      onClick: () => navigate('people'),
    },
    {
      label: 'Active On Duty',
      value: data.activeEmployees,
      description: 'Eligible for daily attendance',
      icon: UserCheck,
      color: 'green',
      onClick: () => navigate('attendance'),
    },
    {
      label: 'Departments',
      value: data.departments,
      description: 'Functional business units',
      icon: Building2,
      color: 'orange',
      onClick: () => navigate('people'),
    },
    {
      label: 'Pending Invitations',
      value: data.pendingInvitations,
      description: 'Onboarding access links active',
      icon: Mail,
      color: 'purple',
      onClick: () => navigate('people'),
    },
  ];

  return (
    <div className="admin-dashboard-page" style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      {/* 1. Header Section */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
        <div>
          <span className="eyebrow">ADMINISTRATIVE COCKPIT · {session.company.name.toUpperCase()}</span>
          <h1 style={{ margin: '4px 0 0', fontSize: '26px' }}>
            {greeting}, {session.user.name.split(' ')[0]}.
          </h1>
          <p style={{ margin: '4px 0 0', color: 'var(--text-muted)', fontSize: '14px' }}>
            Live workforce intelligence, compliance monitoring, and pending operational tasks.
          </p>
        </div>

        <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
          {canManage && (
            <button className="button button-primary" onClick={addEmployee}>
              <Plus size={16} /> Add Employee
            </button>
          )}
          <button className="button button-secondary" onClick={() => navigate('approvals')}>
            <CalendarCheck size={16} /> Approvals Hub
          </button>
        </div>
      </div>

      {/* 2. Welcome Banner */}
      <div
        className="panel"
        style={{
          padding: '24px',
          background: 'linear-gradient(135deg, #0b2545 0%, #133e87 100%)',
          color: '#ffffff',
          borderRadius: '16px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '20px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
          <div
            style={{
              width: '52px',
              height: '52px',
              borderRadius: '12px',
              background: '#38bdf8',
              color: '#0f172a',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Sparkles size={28} />
          </div>
          <div>
            <h2 style={{ margin: 0, fontSize: '20px', color: '#ffffff' }}>Upasthiq Enterprise HRMS</h2>
            <p style={{ margin: '4px 0 0', color: '#cbd5e1', fontSize: '14px' }}>
              Compliant with Indian statutory standards (EPF, PT, TDS) & geofenced mobile attendance.
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', gap: '12px' }}>
          <button
            type="button"
            className="button"
            onClick={() => navigate('payroll')}
            style={{ background: 'rgba(255, 255, 255, 0.15)', color: '#ffffff', borderColor: 'transparent' }}
          >
            <Wallet size={15} /> Process Payroll
          </button>
          <button
            type="button"
            className="button"
            onClick={() => navigate('attendance')}
            style={{ background: '#38bdf8', color: '#0f172a', fontWeight: 700 }}
          >
            <Clock size={15} /> Live Team Roster
          </button>
        </div>
      </div>

      {/* 3. Core Metrics Grid */}
      <div className="stats-grid">
        {stats.map(stat => (
          <article
            className="stat-card"
            key={stat.label}
            onClick={stat.onClick}
            style={{ cursor: 'pointer', transition: 'transform 0.15s, box-shadow 0.15s' }}
          >
            <div className="stat-top">
              <span>{stat.label}</span>
              <span className={`stat-icon ${stat.color}`}>
                <stat.icon size={19} />
              </span>
            </div>
            <strong>{stat.value.toLocaleString()}</strong>
            <p>{stat.description}</p>
          </article>
        ))}
      </div>

      {/* 4. Quick Navigation Hub (Upasthiq standard) */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px' }}>
        <button
          type="button"
          className="panel"
          onClick={() => navigate('attendance')}
          style={{ padding: '14px 18px', display: 'flex', alignItems: 'center', gap: '12px', textAlign: 'left', cursor: 'pointer', border: '1px solid var(--border)' }}
        >
          <Clock size={20} style={{ color: 'var(--primary)' }} />
          <div>
            <strong style={{ fontSize: '14px', color: 'var(--ink)' }}>Attendance Calendar</strong>
            <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Daily punches & roster</div>
          </div>
        </button>

        <button
          type="button"
          className="panel"
          onClick={() => navigate('leaves')}
          style={{ padding: '14px 18px', display: 'flex', alignItems: 'center', gap: '12px', textAlign: 'left', cursor: 'pointer', border: '1px solid var(--border)' }}
        >
          <CalendarDays size={20} style={{ color: '#16a34a' }} />
          <div>
            <strong style={{ fontSize: '14px', color: 'var(--ink)' }}>Leave Management</strong>
            <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Balances & policies</div>
          </div>
        </button>

        <button
          type="button"
          className="panel"
          onClick={() => navigate('payroll')}
          style={{ padding: '14px 18px', display: 'flex', alignItems: 'center', gap: '12px', textAlign: 'left', cursor: 'pointer', border: '1px solid var(--border)' }}
        >
          <Wallet size={20} style={{ color: '#d97706' }} />
          <div>
            <strong style={{ fontSize: '14px', color: 'var(--ink)' }}>Payroll & Tax</strong>
            <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Salary slips & LOP sync</div>
          </div>
        </button>

        <button
          type="button"
          className="panel"
          onClick={() => navigate('approvals')}
          style={{ padding: '14px 18px', display: 'flex', alignItems: 'center', gap: '12px', textAlign: 'left', cursor: 'pointer', border: '1px solid var(--border)' }}
        >
          <CalendarCheck size={20} style={{ color: '#dc2626' }} />
          <div>
            <strong style={{ fontSize: '14px', color: 'var(--ink)' }}>Approvals Center</strong>
            <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Review leaves & punches</div>
          </div>
        </button>

        <button
          type="button"
          className="panel"
          onClick={() => navigate('announcements')}
          style={{ padding: '14px 18px', display: 'flex', alignItems: 'center', gap: '12px', textAlign: 'left', cursor: 'pointer', border: '1px solid var(--border)' }}
        >
          <Bell size={20} style={{ color: '#2563eb' }} />
          <div>
            <strong style={{ fontSize: '14px', color: 'var(--ink)' }}>Notice Board</strong>
            <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Broadcast HR notices</div>
          </div>
        </button>
      </div>

      {/* 5. Main Content Grid */}
      <div className="dashboard-grid">
        {/* Recent Employees Table */}
        <section className="panel people-panel">
          <div className="panel-header">
            <div>
              <h2>Team Directory</h2>
              <p>People in your active organization.</p>
            </div>
            <ArrowLink onClick={() => navigate('people')}>
              View all people →
            </ArrowLink>
          </div>

          {data.recentEmployees.length ? (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Employee</th>
                    <th>Department</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {data.recentEmployees.slice(0, 5).map(employee => (
                    <tr key={employee.id}>
                      <td>
                        <Person employee={employee} />
                      </td>
                      <td>{employee.department}</td>
                      <td>
                        <Badge status={employee.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty
              title="Your team starts with one person"
              description="Add your first employee to build a connected company directory."
              action={
                canManage && (
                  <button className="button button-secondary" onClick={addEmployee}>
                    <Plus size={16} /> Add employee
                  </button>
                )
              }
            />
          )}

          <div className="panel-footnote">
            <ShieldCheck size={14} />
            Isolated by workspace tenant scope.
          </div>
        </section>

        {/* Department Distribution */}
        <section className="panel departments-panel">
          <div className="panel-header">
            <div>
              <h2>Department Distribution</h2>
              <p>Headcount distribution across divisions.</p>
            </div>
            <Building2 size={18} className="muted-icon" />
          </div>

          {data.departmentCounts.length ? (
            <div className="department-list">
              {data.departmentCounts.slice(0, 5).map((department, index) => (
                <div className="department-row" key={department.name}>
                  <div>
                    <span>{department.name}</span>
                    <strong>
                      {department.count} <small>{department.count === 1 ? 'person' : 'people'}</small>
                    </strong>
                  </div>
                  <div className="department-track">
                    <span
                      className={`department-bar bar-${index % 4}`}
                      style={{
                        width: `${Math.max(4, (department.count / Math.max(data.totalEmployees, 1)) * 100)}%`,
                      }}
                    />
                  </div>
                </div>
              ))}
              <p className="quiet-note">
                {data.totalEmployees} total team members across {data.departments} departments.
              </p>
            </div>
          ) : (
            <Empty title="No departments yet" description="Departments will populate automatically." />
          )}
        </section>

        {/* Recent Audit Activity */}
        <section className="panel activity-panel">
          <div className="panel-header">
            <div>
              <h2>Audit Activity Trail</h2>
              <p>Real-time security and operational events.</p>
            </div>
            {['owner', 'hr', 'auditor'].includes(session.user.role) && (
              <ArrowLink onClick={() => navigate('activity')}>
                View audit log →
              </ArrowLink>
            )}
          </div>
          <ActivityList items={data.recentActivity.slice(0, 4)} />
        </section>

        {/* Enterprise Modules Status */}
        <section className="roadmap-card">
          <span className="eyebrow">MODULE STATUS</span>
          <h2>Enterprise Modules<br />Online & Verified.</h2>
          <p>Full-stack HRMS suite built for modern standards.</p>
          <div className="roadmap-items">
            <span className="clickable" role="button" tabIndex={0} onClick={() => navigate('attendance')}>
              <Clock3 size={17} /> Attendance Calendar & Swipes <i style={{ color: 'var(--primary)', fontWeight: 700, fontStyle: 'normal' }}>Active</i>
            </span>
            <span className="clickable" role="button" tabIndex={0} onClick={() => navigate('leaves')}>
              <CalendarDays size={17} /> Leave & Holiday Management <i style={{ color: 'var(--primary)', fontWeight: 700, fontStyle: 'normal' }}>Active</i>
            </span>
            <span className="clickable" role="button" tabIndex={0} onClick={() => navigate('payroll')}>
              <Wallet size={17} /> Indian Payroll & IT Declaration <i style={{ color: 'var(--primary)', fontWeight: 700, fontStyle: 'normal' }}>Active</i>
            </span>
            <span className="clickable" role="button" tabIndex={0} onClick={() => navigate('approvals')}>
              <CalendarCheck size={17} /> Approvals & Requests Hub <i style={{ color: 'var(--primary)', fontWeight: 700, fontStyle: 'normal' }}>Active</i>
            </span>
          </div>
          <div className="roadmap-foot">
            Production Ready SaaS Architecture <ArrowUpRight size={15} />
          </div>
        </section>
      </div>
    </div>
  );
}
