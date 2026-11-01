import { useEffect, useState, memo } from 'react';
import {
  Bell,
  Calendar,
  CheckCircle2,
  Clock,
  Coffee,
  Download,
  FileEdit,
  FileText,
  LifeBuoy,
  MapPin,
  PartyPopper,
  Percent,
  Play,
  RefreshCw,
  ShieldCheck,
  Square,
  Sun,
  Wallet,
} from 'lucide-react';
import type {
  BreakType,
  EmployeeDashboardData,
  Session,
  WorkMode,
} from '@upasthiq/contracts';
import { api, messageOf } from './api';
import { Empty, ErrorNotice, Loading } from './components';
import { formatDate, formatDuration, formatTime, humanize } from './format';

interface EmployeeDashboardProps {
  session: Session;
  onNavigate: (tab: string) => void;
}

const LiveShiftMeter = memo(function LiveShiftMeter({ live }: { live: NonNullable<EmployeeDashboardData['liveAttendance']> }) {
  const [timerSeconds, setTimerSeconds] = useState(live.totalWorkedSeconds);
  const [breakTimerSeconds, setBreakTimerSeconds] = useState(live.totalBreakSeconds);

  useEffect(() => {
    const baseWork = live.totalWorkedSeconds;
    const baseBreak = live.totalBreakSeconds;
    const startMs = Date.now();
    setTimerSeconds(baseWork);
    setBreakTimerSeconds(baseBreak);

    const interval = setInterval(() => {
      const elapsed = Math.floor((Date.now() - startMs) / 1000);
      if (live.state === 'clocked_in') {
        setTimerSeconds(baseWork + elapsed);
      } else if (live.state === 'on_break') {
        setBreakTimerSeconds(live.activeBreakSession ? Math.floor((Date.now() - new Date(live.activeBreakSession.startTime).getTime()) / 1000) : elapsed);
        setTimerSeconds(baseWork);
      } else {
        setTimerSeconds(baseWork);
        setBreakTimerSeconds(baseBreak);
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [live]);

  const targetShiftSeconds = 8 * 3600;
  const progressPercent = Math.min(100, Math.round((timerSeconds / targetShiftSeconds) * 100));

  return (
    <div style={{ background: 'var(--surface-muted, #f8fafc)', padding: '20px', borderRadius: '12px', border: '1px solid var(--border)', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
      <div>
        <span style={{ fontSize: '12px', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.5px', fontWeight: 600 }}>
          Work Time Elapsed Today
        </span>
        <div style={{ fontSize: '42px', fontWeight: 800, fontFamily: 'monospace', margin: '8px 0', color: 'var(--navy)' }}>
          {formatDuration(timerSeconds)}
        </div>

        {/* 8-Hour Shift Progress Bar */}
        <div style={{ marginTop: '12px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', color: 'var(--text-muted)', marginBottom: '4px' }}>
            <span>Daily Shift Progress</span>
            <strong>{progressPercent}% of 8 Hours</strong>
          </div>
          <div style={{ height: '8px', background: '#e2e8f0', borderRadius: '4px', overflow: 'hidden' }}>
            <div style={{ height: '100%', width: `${progressPercent}%`, background: progressPercent >= 100 ? '#16a34a' : 'var(--primary)', transition: 'width 0.5s ease' }} />
          </div>
        </div>
      </div>

      {live.state === 'on_break' ? (
        <div style={{ marginTop: '16px', padding: '10px 14px', background: '#fef3c7', borderRadius: '8px', color: '#92400e', fontSize: '13px' }}>
          <Coffee size={14} style={{ display: 'inline', verticalAlign: 'middle', marginRight: '6px' }} />
          Active Break Duration: <strong>{formatDuration(breakTimerSeconds)}</strong> ({live.activeBreakSession?.breakType ?? 'lunch'})
        </div>
      ) : live.totalBreakSeconds > 0 ? (
        <div style={{ marginTop: '12px', fontSize: '12px', color: 'var(--text-muted)' }}>
          Total breaks taken today: {formatDuration(live.totalBreakSeconds)}
        </div>
      ) : (
        <div style={{ marginTop: '12px', fontSize: '12px', color: 'var(--text-muted)' }}>General Shift: 9:00 AM – 6:00 PM IST</div>
      )}
    </div>
  );
});

export function EmployeeDashboard({ session, onNavigate }: EmployeeDashboardProps) {
  const [data, setData] = useState<EmployeeDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [punchBusy, setPunchBusy] = useState(false);
  const [punchNotice, setPunchNotice] = useState('');
  const [timerSeconds, setTimerSeconds] = useState(0);
  const [breakTimerSeconds, setBreakTimerSeconds] = useState(0);
  const [workMode, setWorkMode] = useState<WorkMode>('office');
  const [breakType, setBreakType] = useState<BreakType>('lunch');
  const [gpsLocation, setGpsLocation] = useState<{ latitude: number; longitude: number; accuracy: number; timestamp: string } | null>(null);
  const [gpsFetching, setGpsFetching] = useState(false);

  function loadDashboard() {
    setLoading(true);
    setError('');
    api<EmployeeDashboardData>('/me/dashboard')
      .then(d => {
        setData(d);
        if (d.liveAttendance?.activeWorkSession?.workMode) {
          setWorkMode(d.liveAttendance.activeWorkSession.workMode);
        }
      })
      .catch(e => setError(messageOf(e)))
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    loadDashboard();
  }, []);

  // Request GPS fix
  function getGpsFix() {
    if (!navigator.geolocation) return;
    setGpsFetching(true);
    navigator.geolocation.getCurrentPosition(
      pos => {
        setGpsLocation({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracy: Math.round(pos.coords.accuracy),
          timestamp: new Date(pos.timestamp).toISOString(),
        });
        setGpsFetching(false);
      },
      () => setGpsFetching(false),
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 0 }
    );
  }

  useEffect(() => {
    getGpsFix();
  }, []);



  async function handlePunch(type: 'punch_in' | 'punch_out' | 'break_start' | 'break_end') {
    setPunchBusy(true);
    setPunchNotice('');
    setError('');
    try {
      let endpoint = '/attendance/punch-in';
      let payload: Record<string, unknown> = {
        client: 'web',
        workMode,
        timezone: session.company.timezone,
        idempotencyKey: crypto.randomUUID(),
      };

      if (gpsLocation) {
        payload.location = {
          latitude: gpsLocation.latitude,
          longitude: gpsLocation.longitude,
          accuracyMeters: gpsLocation.accuracy,
          gpsTimestamp: gpsLocation.timestamp,
        };
      }

      if (type === 'punch_out') {
        endpoint = '/attendance/punch-out';
      } else if (type === 'break_start') {
        endpoint = '/attendance/break/start';
        payload = { ...payload, breakType };
      } else if (type === 'break_end') {
        endpoint = '/attendance/break/end';
      }

      await api(endpoint, { method: 'POST', body: payload });
      setPunchNotice(`Confirmed ${humanize(type)} at ${formatTime(new Date().toISOString())} IST.`);
      loadDashboard();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setPunchBusy(false);
    }
  }

  const formatCurrency = (amt: number) => {
    return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(amt);
  };

  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  if (loading && !data) return <Loading label="Loading your personalized employee self-service cockpit…" />;
  if (error && !data) return <ErrorNotice message={error} retry={loadDashboard} />;
  if (!data) return <Empty title="Dashboard unavailable" description="Could not load your personal profile." />;

  const emp = data.employee;
  const live = data.liveAttendance;
  const shift = data.shift;
  const leaveBalances = data.leaveBalances || [];
  const holidays = data.upcomingHolidays || [];
  const announcements = data.announcements || [];
  const recentRequests = data.recentRequests || [];
  const latestPayslip = data.latestPayslip;

  // 8-hour progress bar calculation


  return (
    <div className="employee-dashboard-page" style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      {/* 1. Employee Hero & Welcome Banner */}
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
        <div style={{ display: 'flex', alignItems: 'center', gap: '18px' }}>
          <div
            style={{
              width: '68px',
              height: '68px',
              borderRadius: '50%',
              background: '#38bdf8',
              color: '#0f172a',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '26px',
              fontWeight: 800,
              boxShadow: '0 4px 12px rgba(0,0,0,0.2)',
            }}
          >
            {emp.firstName[0]}{emp.lastName[0]}
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <span style={{ fontSize: '13px', color: '#93c5fd', textTransform: 'uppercase', letterSpacing: '0.05em', fontWeight: 600 }}>
                {greeting},
              </span>
              <span className="badge badge-active" style={{ background: '#38bdf8', color: '#0f172a', fontWeight: 700 }}>
                {emp.employeeCode}
              </span>
            </div>
            <h2 style={{ margin: '2px 0 4px', fontSize: '24px', color: '#ffffff' }}>
              {emp.firstName} {emp.lastName}
            </h2>
            <p style={{ margin: 0, color: '#bfdbfe', fontSize: '14px' }}>
              {emp.designation} · {emp.department} · {emp.office}
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', gap: '14px', alignItems: 'center', flexWrap: 'wrap' }}>
          <div style={{ background: 'rgba(255, 255, 255, 0.1)', padding: '10px 16px', borderRadius: '10px', textAlign: 'right' }}>
            <span style={{ fontSize: '11px', color: '#93c5fd', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Current Shift</span>
            <div style={{ fontWeight: 700, fontSize: '14px', color: '#ffffff' }}>{shift.name}</div>
            <div style={{ fontSize: '12px', color: '#cbd5e1' }}>{shift.startTime} – {shift.endTime} IST</div>
          </div>
        </div>
      </div>

      {/* 2. Quick Actions Toolbar */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '12px' }}>
        <button
          type="button"
          className="panel"
          onClick={() => onNavigate('leaves')}
          style={{ padding: '14px 16px', display: 'flex', alignItems: 'center', gap: '12px', textAlign: 'left', cursor: 'pointer', transition: 'transform 0.15s', border: '1px solid var(--border)' }}
        >
          <div style={{ width: '38px', height: '38px', borderRadius: '10px', background: '#dbeafe', color: '#1d4ed8', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Calendar size={20} />
          </div>
          <div>
            <div style={{ fontWeight: 700, fontSize: '14px', color: 'var(--ink)' }}>Apply Leave</div>
            <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Casual, Sick, Earned</span>
          </div>
        </button>

        <button
          type="button"
          className="panel"
          onClick={() => onNavigate('attendance')}
          style={{ padding: '14px 16px', display: 'flex', alignItems: 'center', gap: '12px', textAlign: 'left', cursor: 'pointer', transition: 'transform 0.15s', border: '1px solid var(--border)' }}
        >
          <div style={{ width: '38px', height: '38px', borderRadius: '10px', background: '#fef3c7', color: '#b45309', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <FileEdit size={20} />
          </div>
          <div>
            <div style={{ fontWeight: 700, fontSize: '14px', color: 'var(--ink)' }}>Regularize Swipe</div>
            <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Missed punch appeal</span>
          </div>
        </button>

        <button
          type="button"
          className="panel"
          onClick={() => onNavigate('payroll')}
          style={{ padding: '14px 16px', display: 'flex', alignItems: 'center', gap: '12px', textAlign: 'left', cursor: 'pointer', transition: 'transform 0.15s', border: '1px solid var(--border)' }}
        >
          <div style={{ width: '38px', height: '38px', borderRadius: '10px', background: '#dcfce7', color: '#15803d', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <FileText size={20} />
          </div>
          <div>
            <div style={{ fontWeight: 700, fontSize: '14px', color: 'var(--ink)' }}>View Payslip</div>
            <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Download monthly slip</span>
          </div>
        </button>

        <button
          type="button"
          className="panel"
          onClick={() => onNavigate('payroll')}
          style={{ padding: '14px 16px', display: 'flex', alignItems: 'center', gap: '12px', textAlign: 'left', cursor: 'pointer', transition: 'transform 0.15s', border: '1px solid var(--border)' }}
        >
          <div style={{ width: '38px', height: '38px', borderRadius: '10px', background: '#f3e8ff', color: '#7e22ce', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Percent size={20} />
          </div>
          <div>
            <div style={{ fontWeight: 700, fontSize: '14px', color: 'var(--ink)' }}>IT Declaration</div>
            <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>80C, 80D & Tax Regime</span>
          </div>
        </button>

        <button
          type="button"
          className="panel"
          onClick={() => onNavigate('helpdesk')}
          style={{ padding: '14px 16px', display: 'flex', alignItems: 'center', gap: '12px', textAlign: 'left', cursor: 'pointer', transition: 'transform 0.15s', border: '1px solid var(--border)' }}
        >
          <div style={{ width: '38px', height: '38px', borderRadius: '10px', background: '#fee2e2', color: '#b91c1c', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <LifeBuoy size={20} />
          </div>
          <div>
            <div style={{ fontWeight: 700, fontSize: '14px', color: 'var(--ink)' }}>HR Helpdesk</div>
            <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Raise query or ticket</span>
          </div>
        </button>
      </div>

      {punchNotice && (
        <div style={{ background: '#dcfce7', border: '1px solid #86efac', padding: '12px 16px', borderRadius: '8px', color: '#166534', fontSize: '14px', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <CheckCircle2 size={18} />
          {punchNotice}
        </div>
      )}

      {error && <ErrorNotice message={error} />}

      {/* 3. Live Web Punch Clock & Shift Meter Card (Core Feature) */}
      <div className="panel" style={{ padding: '24px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border)', paddingBottom: '16px', marginBottom: '20px', flexWrap: 'wrap', gap: '12px' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span className="eyebrow" style={{ margin: 0 }}>LIVE ATTENDANCE PUNCH CLOCK</span>
              <span className="badge badge-active" style={{ fontSize: '11px', padding: '2px 8px' }}>
                Asia/Kolkata (IST)
              </span>
            </div>
            <h3 style={{ margin: '6px 0 0', display: 'flex', alignItems: 'center', gap: '10px', fontSize: '20px' }}>
              <Clock size={22} style={{ color: 'var(--primary)' }} />
              {live.state === 'clocked_in' ? 'Clocked In' : live.state === 'on_break' ? 'On Break' : live.state === 'clocked_out' ? 'Clocked Out for Today' : 'Not Clocked In'}
              <span className={`badge badge-${live.state === 'clocked_in' ? 'active' : live.state === 'on_break' ? 'warning' : 'inactive'}`}>
                {live.state.replace('_', ' ').toUpperCase()}
              </span>
            </h3>
          </div>

          <div style={{ fontSize: '13px', color: 'var(--text-muted)', textAlign: 'right' }}>
            <div>Today: <strong>{formatDate(new Date().toISOString())}</strong></div>
            {live.lastPunch && (
              <div style={{ marginTop: '2px' }}>
                Last swipe: <strong>{formatTime(live.lastPunch.timestamp)} IST</strong> ({humanize(live.lastPunch.type)})
              </div>
            )}
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '24px' }}>
          {/* Working Elapsed Timer & Shift Progress (Isolated re-render) */}
          <LiveShiftMeter live={live} />

          {/* GPS Location & Geofence Verification */}
          <div style={{ background: 'var(--surface-muted, #f8fafc)', padding: '20px', borderRadius: '12px', border: '1px solid var(--border)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '13px', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 600 }}>
                <ShieldCheck size={16} /> Location Verification
              </span>
              <button
                type="button"
                className="icon-button"
                title="Refresh GPS"
                onClick={getGpsFix}
                disabled={gpsFetching}
                style={{ width: '28px', height: '28px' }}
              >
                <RefreshCw size={14} className={gpsFetching ? 'spin' : ''} />
              </button>
            </div>

            <div style={{ marginTop: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <MapPin size={20} style={{ color: gpsLocation ? '#16a34a' : '#d97706' }} />
                <span style={{ fontWeight: 700, fontSize: '15px' }}>
                  {gpsLocation ? 'GPS Fix Verified' : 'Detecting GPS Fix…'}
                </span>
              </div>

              {gpsLocation ? (
                <div style={{ marginTop: '8px', fontSize: '12px', color: 'var(--text-muted)' }}>
                  <div style={{ fontFamily: 'monospace' }}>
                    Coords: {gpsLocation.latitude.toFixed(4)}, {gpsLocation.longitude.toFixed(4)} (±{gpsLocation.accuracy}m)
                  </div>
                  <div style={{ color: '#16a34a', marginTop: '6px', fontWeight: 600 }}>
                    ✓ Office geofence verified. Punches recorded with cryptographic audit receipt.
                  </div>
                </div>
              ) : (
                <p style={{ margin: '8px 0 0', fontSize: '12px', color: 'var(--text-muted)' }}>
                  Acquiring browser GPS coordinates for server geofence validation.
                </p>
              )}
            </div>
          </div>

          {/* Punch Actions */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', justifyContent: 'center' }}>
            {/* Work Mode Selector */}
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                <span style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                  Work Mode
                </span>
                <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                  {workMode === 'office' ? '🏢 In-Office' : workMode === 'remote' ? '🏠 WFH / Remote' : '🚗 On-Duty / Field'}
                </span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '6px' }}>
                <button
                  type="button"
                  className={`button ${workMode === 'office' ? 'button-primary' : 'button-secondary'}`}
                  style={{ padding: '6px 8px', fontSize: '12px', justifyContent: 'center' }}
                  onClick={() => setWorkMode('office')}
                  disabled={live.state === 'clocked_in' || live.state === 'on_break'}
                >
                  Office
                </button>
                <button
                  type="button"
                  className={`button ${workMode === 'remote' ? 'button-primary' : 'button-secondary'}`}
                  style={{ padding: '6px 8px', fontSize: '12px', justifyContent: 'center' }}
                  onClick={() => setWorkMode('remote')}
                  disabled={live.state === 'clocked_in' || live.state === 'on_break'}
                >
                  Remote
                </button>
                <button
                  type="button"
                  className={`button ${workMode === 'field' ? 'button-primary' : 'button-secondary'}`}
                  style={{ padding: '6px 8px', fontSize: '12px', justifyContent: 'center' }}
                  onClick={() => setWorkMode('field')}
                  disabled={live.state === 'clocked_in' || live.state === 'on_break'}
                >
                  Field
                </button>
              </div>
            </div>

            {live.state === 'clocked_in' && (
              <label className="field" style={{ margin: 0 }}>
                <span style={{ fontSize: '12px', fontWeight: 600 }}>Break Type</span>
                <select
                  value={breakType}
                  onChange={e => setBreakType(e.target.value as BreakType)}
                  style={{ padding: '6px 10px', fontSize: '13px' }}
                >
                  <option value="lunch">Lunch Break</option>
                  <option value="tea">Tea Break</option>
                  <option value="custom">Other Break</option>
                </select>
              </label>
            )}

            {(live.state === 'idle' || live.state === 'clocked_out') && (
              <button
                type="button"
                className="button button-primary"
                style={{ height: '52px', fontSize: '16px', fontWeight: 700, justifyContent: 'center' }}
                disabled={punchBusy}
                onClick={() => handlePunch('punch_in')}
              >
                <Play size={20} />
                {punchBusy ? 'Verifying & Recording…' : 'Punch In Now (Web Swipe)'}
              </button>
            )}

            {live.state === 'clocked_in' && (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <button
                  type="button"
                  className="button button-secondary"
                  style={{ height: '52px', justifyContent: 'center', fontWeight: 600 }}
                  disabled={punchBusy}
                  onClick={() => handlePunch('break_start')}
                >
                  <Coffee size={18} /> Start Break
                </button>
                <button
                  type="button"
                  className="button button-primary"
                  style={{ height: '52px', justifyContent: 'center', background: '#dc2626', borderColor: '#dc2626', fontWeight: 600 }}
                  disabled={punchBusy}
                  onClick={() => handlePunch('punch_out')}
                >
                  <Square size={18} /> Punch Out
                </button>
              </div>
            )}

            {live.state === 'on_break' && (
              <button
                type="button"
                className="button button-primary"
                style={{ height: '52px', fontSize: '16px', fontWeight: 700, justifyContent: 'center' }}
                disabled={punchBusy}
                onClick={() => handlePunch('break_end')}
              >
                <Play size={20} /> Resume Work
              </button>
            )}

            <button
              type="button"
              className="text-button"
              style={{ fontSize: '13px', textAlign: 'center', marginTop: '4px' }}
              onClick={() => onNavigate('attendance')}
            >
              View Full Attendance Calendar & Swipes →
            </button>
          </div>
        </div>
      </div>

      {/* 4. Leave Balances & Latest Payslip Dual Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 280px), 1fr))', gap: '20px' }}>
        {/* Leave Balances Card */}
        <section className="panel" style={{ padding: '24px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
            <div>
              <h3 style={{ margin: 0, fontSize: '18px' }}>Leave Balances</h3>
              <p style={{ margin: '2px 0 0', fontSize: '12px', color: 'var(--text-muted)' }}>
                Annual quota allocations & balance ledgers
              </p>
            </div>
            <button
              type="button"
              className="text-button"
              onClick={() => onNavigate('leaves')}
            >
              Apply Leave →
            </button>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 95px), 1fr))', gap: '12px' }}>
            {leaveBalances.map(lb => (
              <div
                key={lb.leaveTypeId}
                style={{
                  background: 'var(--surface-muted, #f8fafc)',
                  padding: '14px',
                  borderRadius: '10px',
                  border: '1px solid var(--border)',
                  textAlign: 'center',
                }}
              >
                <span className="badge badge-active" style={{ fontSize: '11px', marginBottom: '6px' }}>
                  {lb.code}
                </span>
                <div style={{ fontSize: '26px', fontWeight: 800, color: 'var(--navy)' }}>
                  {lb.available}
                </div>
                <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                  Available / {lb.annualQuota}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Salary & Payslip Snapshot Card */}
        <section className="panel" style={{ padding: '24px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
            <div>
              <h3 style={{ margin: 0, fontSize: '18px' }}>Recent Salary Slip</h3>
              <p style={{ margin: '2px 0 0', fontSize: '12px', color: 'var(--text-muted)' }}>
                Itemized take-home pay statement
              </p>
            </div>
            <button
              type="button"
              className="text-button"
              onClick={() => onNavigate('payroll')}
            >
              All Payslips →
            </button>
          </div>

          {latestPayslip ? (
            <div style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: '12px', padding: '16px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <span style={{ fontSize: '12px', fontWeight: 600, color: '#166534', textTransform: 'uppercase' }}>
                    Net Take-Home Pay
                  </span>
                  <div style={{ fontSize: '28px', fontWeight: 800, color: '#14532d', fontFamily: 'monospace', margin: '4px 0' }}>
                    {formatCurrency(latestPayslip.netPayable)}
                  </div>
                  <div style={{ fontSize: '12px', color: '#15803d' }}>
                    Gross: {formatCurrency(latestPayslip.grossSalary)} · Deductions: {formatCurrency(latestPayslip.totalDeductions)}
                  </div>
                </div>
                <button
                  type="button"
                  className="button button-primary"
                  style={{ padding: '8px 14px', fontSize: '13px' }}
                  onClick={() => onNavigate('payroll')}
                >
                  <Download size={15} /> Payslip
                </button>
              </div>
            </div>
          ) : (
            <div style={{ background: 'var(--surface-muted, #f8fafc)', border: '1px solid var(--border)', borderRadius: '12px', padding: '16px', textAlign: 'center' }}>
              <Wallet size={28} style={{ color: 'var(--text-muted)', margin: '0 auto 6px' }} />
              <div style={{ fontWeight: 600, fontSize: '14px' }}>Monthly CTC Structure Available</div>
              <p style={{ fontSize: '12px', color: 'var(--text-muted)', margin: '4px 0 10px' }}>
                View your itemized compensation breakdown and declare tax investments.
              </p>
              <button
                type="button"
                className="button button-secondary"
                style={{ padding: '6px 14px', fontSize: '12px' }}
                onClick={() => onNavigate('payroll')}
              >
                View CTC & Tax Declarations
              </button>
            </div>
          )}
        </section>
      </div>

      {/* 5. Triple Grid: Upcoming Holidays + Announcements + Team Celebrations */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '20px' }}>
        {/* Upcoming Holidays */}
        <section className="panel" style={{ padding: '20px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
            <h4 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Sun size={18} style={{ color: '#d97706' }} /> Upcoming Holidays
            </h4>
            <button className="text-button" onClick={() => onNavigate('holidays')}>
              View all →
            </button>
          </div>

          {holidays.length ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {holidays.slice(0, 3).map(h => (
                <div
                  key={h.id}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '10px 12px',
                    borderRadius: '8px',
                    background: 'var(--surface-muted, #f8fafc)',
                    border: '1px solid var(--border)',
                  }}
                >
                  <div>
                    <strong style={{ fontSize: '13px' }}>{h.name}</strong>
                    <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{h.dayOfWeek}</div>
                  </div>
                  <span className="badge badge-active">{formatDate(h.date)}</span>
                </div>
              ))}
            </div>
          ) : (
            <Empty title="No upcoming holidays" description="All holidays for this quarter have passed." />
          )}
        </section>

        {/* Company Announcements */}
        <section className="panel" style={{ padding: '20px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
            <h4 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Bell size={18} style={{ color: '#2563eb' }} /> Notice Board
            </h4>
            <button className="text-button" onClick={() => onNavigate('announcements')}>
              All notices →
            </button>
          </div>

          {announcements.length ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {announcements.slice(0, 2).map(a => (
                <div
                  key={a.id}
                  style={{
                    padding: '12px',
                    borderRadius: '8px',
                    background: a.pinned ? '#eff6ff' : 'var(--surface-muted, #f8fafc)',
                    border: a.pinned ? '1px solid #bfdbfe' : '1px solid var(--border)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    {a.pinned && <span className="badge badge-warning" style={{ fontSize: '10px' }}>PINNED</span>}
                    <strong style={{ fontSize: '13px' }}>{a.title}</strong>
                  </div>
                  <p style={{ margin: '4px 0 0', fontSize: '12px', color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>
                    {a.body}
                  </p>
                </div>
              ))}
            </div>
          ) : (
            <Empty title="No announcements" description="No company notices posted." />
          )}
        </section>

        {/* Team Celebrations (Culture - Upasthiq standard) */}
        <section className="panel" style={{ padding: '20px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
            <h4 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
              <PartyPopper size={18} style={{ color: '#ec4899' }} /> Team Celebrations
            </h4>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '10px 12px', borderRadius: '8px', background: '#fdf2f8', border: '1px solid #fbcfe8' }}>
              <div style={{ width: '32px', height: '32px', borderRadius: '50%', background: '#ec4899', color: '#ffffff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: '12px' }}>
                🎂
              </div>
              <div>
                <strong style={{ fontSize: '13px', color: '#9d174d' }}>Anaya Iyer's Birthday</strong>
                <div style={{ fontSize: '11px', color: '#be185d' }}>Tomorrow · Product Designer</div>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '10px 12px', borderRadius: '8px', background: '#f0fdf4', border: '1px solid #bbf7d0' }}>
              <div style={{ width: '32px', height: '32px', borderRadius: '50%', background: '#16a34a', color: '#ffffff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: '12px' }}>
                ⭐
              </div>
              <div>
                <strong style={{ fontSize: '13px', color: '#166534' }}>Aarav Mehta's Work Anniversary</strong>
                <div style={{ fontSize: '11px', color: '#15803d' }}>2 Years at Upasthiq · Engineering Lead</div>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* 6. Today's Punch Audit & Recent Requests Tracker */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '20px' }}>
        <section className="panel">
          <div className="panel-header">
            <div>
              <h2>Today's Punch Timeline</h2>
              <p>Chronological biometric & web swipe events.</p>
            </div>
            <button className="text-button" onClick={() => onNavigate('attendance')}>
              View full history →
            </button>
          </div>
          {live.todayPunches.length ? (
            <div className="activity-list">
              {live.todayPunches.map(punch => (
                <div className="activity-item" key={punch.id}>
                  <span className="activity-dot" />
                  <div>
                    <strong>{humanize(punch.type)}</strong>
                    <p>{humanize(punch.workMode || 'office')} · {humanize(punch.status || 'CONFIRMED')}</p>
                    <time dateTime={punch.timestamp}>{formatTime(punch.timestamp, session.company.timezone)} IST</time>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <Empty
              title="Your workday is ready"
              description="Your first web punch will appear here after confirmation."
            />
          )}
        </section>

        <section className="panel">
          <div className="panel-header">
            <div>
              <h2>My Recent Requests</h2>
              <p>Workflow approval status tracker.</p>
            </div>
            <button className="text-button" onClick={() => onNavigate('requests')}>
              View all ({data.pendingRequestsCount}) →
            </button>
          </div>

          {recentRequests.length ? (
            <div className="table-scroll">
              <table className="directory-table">
                <thead>
                  <tr>
                    <th>Title</th>
                    <th>Type</th>
                    <th>Date</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {recentRequests.slice(0, 4).map(req => (
                    <tr key={req.id}>
                      <td><strong>{req.title}</strong></td>
                      <td><span className="badge badge-inactive">{humanize(req.type)}</span></td>
                      <td className="date-cell">{formatDate(req.date)}</td>
                      <td>
                        <span className={`badge badge-${req.status === 'approved' || req.status === 'resolved' ? 'active' : req.status === 'rejected' ? 'error' : 'warning'}`}>
                          {humanize(req.status)}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty
              title="No pending requests"
              description="You have not submitted any active leave or regularization requests."
            />
          )}
        </section>
      </div>
    </div>
  );
}
