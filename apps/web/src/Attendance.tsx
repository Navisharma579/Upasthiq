import { useEffect, useState, useTransition } from 'react';
import type { FormEvent } from 'react';
import {
  AlertCircle,
  Building,
  CalendarCheck,
  Check,
  CheckCircle2,
  Clock,
  Coffee,
  ExternalLink,
  Eye,
  History,
  Info,
  MapPin,
  Navigation,
  Play,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Square,
  X,
} from 'lucide-react';
import type {
  AttendanceLiveState,
  AttendanceRegularization,
  BreakSession,
  BreakType,
  DailyAttendance,
  OfficeLocation,
  PunchEvent,
  PunchLocation,
  RegularizationType,
  Session,
  Shift,
  WorkMode,
  WorkSession,
} from '@upasthiq/contracts';
import { api, messageOf } from './api';
import { AttendanceCalendar } from './AttendanceCalendar';
import { Drawer, Empty, ErrorNotice, Field, Loading, SectionTitle } from './components';
import { formatDate, formatDuration, formatTime } from './format';



interface RosterItem {
  employee?: {
    id: string;
    employeeCode: string;
    firstName: string;
    lastName: string;
    department: string;
  };
  shift?: {
    id: string;
    name: string;
    startTime: string;
    endTime: string;
  };
  liveState: string;
  firstIn?: string;
  lastOut?: string;
  workedMinutes: number;
  breakMinutes?: number;
  status: string;
}

interface RosterSummary {
  total: number;
  present: number;
  onBreak: number;
  late: number;
  absent: number;
  onLeave: number;
}

interface AttendanceDetailResponse {
  employee: {
    id: string;
    employeeCode: string;
    firstName: string;
    lastName: string;
    department: string;
    designation: string;
    office: string;
  };
  date: string;
  shift?: Shift;
  punchIn?: {
    id: string;
    timestamp: string;
    deviceTimestamp?: string;
    gpsTimestamp?: string;
    workMode: WorkMode;
    source: string;
    status: string;
    location?: PunchLocation;
    mapUrl?: string;
  };
  punchOut?: {
    id: string;
    timestamp: string;
    deviceTimestamp?: string;
    gpsTimestamp?: string;
    workMode: WorkMode;
    source: string;
    status: string;
    location?: PunchLocation;
    mapUrl?: string;
  };
  workSessions: WorkSession[];
  breakSessions: BreakSession[];
  daily?: DailyAttendance;
  regularization?: AttendanceRegularization;
}

interface HistoryItem extends DailyAttendance {
  employee?: {
    id: string;
    employeeCode: string;
    firstName: string;
    lastName: string;
    department: string;
  };
}

function haversineDistanceMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function Attendance({ isManager, session }: { isManager: boolean; session?: Session }) {
  const [subTab, setSubTab] = useState<'calendar' | 'clock_roster' | 'history' | 'regularization'>('calendar');
  const [liveState, setLiveState] = useState<AttendanceLiveState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [punchNotice, setPunchNotice] = useState('');
  const [punchBusy, setPunchBusy] = useState(false);

  // Work Mode & Break Type selection
  const [workMode, setWorkMode] = useState<WorkMode>('office');
  const [breakType, setBreakType] = useState<BreakType>('lunch');

  // GPS state
  const [gpsLocation, setGpsLocation] = useState<{ latitude: number; longitude: number; accuracy: number } | null>(null);
  const [gpsError, setGpsError] = useState('');
  const [gpsFetching, setGpsFetching] = useState(false);

  // Roster state (for HR / Managers)
  const [rosterItems, setRosterItems] = useState<RosterItem[]>([]);
  const [rosterSummary, setRosterSummary] = useState<RosterSummary | null>(null);
  const [rosterSearch, setRosterSearch] = useState('');
  const [locations, setLocations] = useState<OfficeLocation[]>([]);

  // Timer tick (derived from server timestamps)
  const [timerSeconds, setTimerSeconds] = useState(0);
  const [breakTimerSeconds, setBreakTimerSeconds] = useState(0);

  // Inspection Drawer state
  const [inspectDrawerOpen, setInspectDrawerOpen] = useState(false);
  const [inspectLoading, setInspectLoading] = useState(false);
  const [inspectData, setInspectData] = useState<AttendanceDetailResponse | null>(null);
  const [inspectError, setInspectError] = useState('');

  // History Tab state
  const [historyItems, setHistoryItems] = useState<HistoryItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyFilterDate, setHistoryFilterDate] = useState('');
  const [, startTransition] = useTransition();

  // Regularization state
  const [regularizations, setRegularizations] = useState<AttendanceRegularization[]>([]);
  const [regDrawerOpen, setRegDrawerOpen] = useState(false);
  const [regDate, setRegDate] = useState('');
  const [regType, setRegType] = useState<RegularizationType>('missed_punch_out');
  const [regIn, setRegIn] = useState('09:30');
  const [regOut, setRegOut] = useState('18:30');
  const [regReason, setRegReason] = useState('');
  const [regSubmitting, setRegSubmitting] = useState(false);
  const [regError, setRegError] = useState('');
  const [regActionBusy, setRegActionBusy] = useState<string | null>(null);

  // Fetch live status
  function fetchLive() {
    api<AttendanceLiveState>('/attendance/live')
      .then(data => {
        setLiveState(data);
        if (data.activeWorkSession?.workMode) {
          setWorkMode(data.activeWorkSession.workMode);
        }
      })
      .catch(err => {
        if (err.body?.code === 'EMPLOYEE_REQUIRED') {
          setLiveState(null);
        } else {
          setError(messageOf(err));
        }
      })
      .finally(() => setLoading(false));
  }

  // Fetch roster & master data
  function fetchRoster() {
    api<{ items: RosterItem[]; summary: RosterSummary }>('/attendance/today')
      .then(res => {
        setRosterItems(res.items);
        setRosterSummary(res.summary);
      })
      .catch(() => {});

    api<{ items: OfficeLocation[] }>('/locations')
      .then(res => setLocations(res.items))
      .catch(() => {});
  }

  function fetchHistory() {
    setHistoryLoading(true);
    const query = new URLSearchParams();
    if (historyFilterDate) {
      query.set('from', historyFilterDate);
      query.set('to', historyFilterDate);
    }
    query.set('limit', '50');

    api<{ items: HistoryItem[]; total: number }>(`/attendance/history?${query.toString()}`)
      .then(res => setHistoryItems(res.items))
      .catch(err => setError(messageOf(err)))
      .finally(() => setHistoryLoading(false));
  }

  function fetchRegularizations() {
    api<{ items: AttendanceRegularization[]; total: number }>('/attendance/regularize')
      .then(res => setRegularizations(res.items))
      .catch(err => setError(messageOf(err)));
  }

  useEffect(() => {
    fetchLive();
    fetchRoster();
    requestLocation();
    fetchRegularizations();

    const yesterday = new Date(Date.now() - 24 * 3600 * 1000).toISOString().slice(0, 10);
    setRegDate(yesterday);
  }, []);

  useEffect(() => {
    if (subTab === 'history') {
      fetchHistory();
    }
  }, [subTab, historyFilterDate]);

  // Accurate timer computation derived directly from server timestamps
  useEffect(() => {
    if (!liveState) return;
    const current = liveState;

    function updateTimers() {
      if (current.state === 'clocked_in') {
        const startMs = current.sessionStart ? new Date(current.sessionStart).getTime() : 0;
        if (startMs > 0) {
          const totalElapsed = Math.max(0, Math.floor((Date.now() - startMs) / 1000));
          const netWork = Math.max(0, totalElapsed - (current.totalBreakSeconds || 0));
          setTimerSeconds(netWork);
        } else {
          setTimerSeconds(current.totalWorkedSeconds);
        }
        setBreakTimerSeconds(current.totalBreakSeconds);
      } else if (current.state === 'on_break') {
        setTimerSeconds(current.totalWorkedSeconds);
        const breakMs = current.breakStart ? new Date(current.breakStart).getTime() : 0;
        if (breakMs > 0) {
          setBreakTimerSeconds(Math.max(0, Math.floor((Date.now() - breakMs) / 1000)));
        } else {
          setBreakTimerSeconds(current.totalBreakSeconds);
        }
      } else {
        setTimerSeconds(current.totalWorkedSeconds);
        setBreakTimerSeconds(current.totalBreakSeconds);
      }
    }

    updateTimers();
    const interval = setInterval(updateTimers, 1000);
    return () => clearInterval(interval);
  }, [liveState]);

  function requestLocation(): Promise<{ latitude: number; longitude: number; accuracy: number; address?: string } | null> {
    return new Promise(resolve => {
      if (!navigator.geolocation) {
        setGpsError('Geolocation is not supported by your browser.');
        resolve(null);
        return;
      }
      setGpsFetching(true);
      setGpsError('');
      navigator.geolocation.getCurrentPosition(
        async pos => {
          let address: string | undefined;
          try {
            const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${pos.coords.latitude}&lon=${pos.coords.longitude}`);
            if (res.ok) {
              const data = await res.json();
              address = data.display_name;
            }
          } catch {
            // ignore
          }
          const coords = {
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
            accuracy: Math.round(pos.coords.accuracy),
            address,
          };
          setGpsLocation(coords);
          setGpsFetching(false);
          resolve(coords);
        },
        err => {
          setGpsFetching(false);
          setGpsError(`GPS check failed: ${err.message}. Using demo office coordinates for local evaluation.`);
          const demoCoords = { latitude: 12.9279, longitude: 77.6833, accuracy: 12, address: 'Demo Office, Bengaluru' };
          setGpsLocation(demoCoords);
          resolve(demoCoords);
        },
        { timeout: 8000, enableHighAccuracy: true }
      );
    });
  }

  // Geofence status evaluator for client preview
  function evaluateClientGeofence(): {
    status: 'locating' | 'verified' | 'outside' | 'low_accuracy' | 'remote_ok' | 'field_ok' | 'unavailable';
    label: string;
    details: string;
    matchedOffice?: OfficeLocation;
    distanceMeters?: number;
  } {
    if (gpsFetching) {
      return { status: 'locating', label: 'Acquiring GPS Fix…', details: 'Reading high-accuracy satellite coordinates.' };
    }
    if (!gpsLocation) {
      return { status: 'unavailable', label: 'Location Unavailable', details: gpsError || 'Please allow GPS location access to punch.' };
    }
    if (workMode === 'remote') {
      return { status: 'remote_ok', label: 'Remote Work Mode', details: `Coordinates captured (±${gpsLocation.accuracy}m). Audit verified.` };
    }
    if (workMode === 'field') {
      return { status: 'field_ok', label: 'Field Duty Mode', details: `Coordinates captured (±${gpsLocation.accuracy}m). Audit verified.` };
    }

    if (locations.length === 0) {
      return { status: 'verified', label: 'No Office Geofence Defined', details: 'Company has not configured strict geofences.' };
    }

    if (gpsLocation.accuracy > 250) {
      return {
        status: 'low_accuracy',
        label: `Low GPS Accuracy (±${gpsLocation.accuracy}m)`,
        details: 'Accuracy must be within 250m. Please step outdoors or refresh GPS.',
      };
    }

    let nearestOffice: OfficeLocation | undefined;
    let minDistance = Infinity;

    for (const loc of locations) {
      if (!loc.active) continue;
      const dist = haversineDistanceMeters(gpsLocation.latitude, gpsLocation.longitude, loc.latitude, loc.longitude);
      if (dist < minDistance) {
        minDistance = dist;
        nearestOffice = loc;
      }
    }

    if (nearestOffice && minDistance <= nearestOffice.radiusMeters) {
      return {
        status: 'verified',
        label: `Verified Inside ${nearestOffice.name}`,
        details: `Within ${Math.round(minDistance)}m of office center (allowed radius: ${nearestOffice.radiusMeters}m, ±${gpsLocation.accuracy}m accuracy).`,
        matchedOffice: nearestOffice,
        distanceMeters: Math.round(minDistance),
      };
    }

    return {
      status: 'outside',
      label: 'Outside Allowed Geofence',
      details: nearestOffice
        ? `You are ${Math.round(minDistance)}m away from ${nearestOffice.name} (geofence radius: ${nearestOffice.radiusMeters}m).`
        : 'Outside authorized company locations.',
      matchedOffice: nearestOffice,
      distanceMeters: Math.round(minDistance),
    };
  }

  const clientGeofence = evaluateClientGeofence();

  async function handlePunchIn() {
    setPunchBusy(true);
    setError('');
    setPunchNotice('');

    try {
      const freshGps = await requestLocation();
      const payload = {
        workMode,
        location: freshGps
          ? {
              latitude: freshGps.latitude,
              longitude: freshGps.longitude,
              accuracyMeters: freshGps.accuracy,
              gpsTimestamp: new Date().toISOString(),
              address: freshGps.address,
            }
          : undefined,
        client: 'web' as const,
      };

      const res = await api<{
        ok: boolean;
        punch: PunchEvent;
        session: WorkSession;
        live: AttendanceLiveState;
        daily?: DailyAttendance;
      }>('/attendance/punch-in', {
        method: 'POST',
        body: payload,
      });

      setLiveState(res.live);
      setPunchNotice('Punch-In recorded successfully! Work session initiated.');
      fetchRoster();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setPunchBusy(false);
    }
  }

  async function handlePunchOut() {
    setPunchBusy(true);
    setError('');
    setPunchNotice('');

    try {
      // Capture an independent, fresh GPS coordinate reading specifically for Punch Out
      const freshGps = await requestLocation();
      const payload = {
        workMode,
        location: freshGps
          ? {
              latitude: freshGps.latitude,
              longitude: freshGps.longitude,
              accuracyMeters: freshGps.accuracy,
              gpsTimestamp: new Date().toISOString(),
              address: freshGps.address,
            }
          : undefined,
        client: 'web' as const,
      };

      const res = await api<{
        ok: boolean;
        punch: PunchEvent;
        session?: WorkSession;
        live: AttendanceLiveState;
        daily?: DailyAttendance;
      }>('/attendance/punch-out', {
        method: 'POST',
        body: payload,
      });

      setLiveState(res.live);
      setPunchNotice('Punch-Out confirmed. Work session completed for today.');
      fetchRoster();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setPunchBusy(false);
    }
  }

  async function handleBreakStart() {
    setPunchBusy(true);
    setError('');
    setPunchNotice('');

    try {
      const res = await api<{
        ok: boolean;
        punch: PunchEvent;
        breakSession: BreakSession;
        live: AttendanceLiveState;
      }>('/attendance/break/start', {
        method: 'POST',
        body: { breakType, client: 'web' },
      });

      setLiveState(res.live);
      setPunchNotice(`Break started (${breakType.toUpperCase()}). Enjoy your break!`);
      fetchRoster();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setPunchBusy(false);
    }
  }

  async function handleBreakEnd() {
    setPunchBusy(true);
    setError('');
    setPunchNotice('');

    try {
      const res = await api<{
        ok: boolean;
        punch: PunchEvent;
        breakSession?: BreakSession;
        live: AttendanceLiveState;
      }>('/attendance/break/end', {
        method: 'POST',
        body: { client: 'web' },
      });

      setLiveState(res.live);
      setPunchNotice('Break ended. Work session resumed.');
      fetchRoster();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setPunchBusy(false);
    }
  }

  function openInspectionDrawer(employeeId: string, date: string) {
    setInspectLoading(true);
    setInspectError('');
    setInspectDrawerOpen(true);
    setInspectData(null);

    api<AttendanceDetailResponse>(`/attendance/detail/${employeeId}/${date}`)
      .then(data => setInspectData(data))
      .catch(err => setInspectError(messageOf(err)))
      .finally(() => setInspectLoading(false));
  }

  async function handleRegularizeSubmit(e: FormEvent) {
    e.preventDefault();
    if (!regDate) {
      setRegError('Please choose the date you wish to regularize.');
      return;
    }
    if (regReason.trim().length < 5) {
      setRegError('Please provide a descriptive reason (at least 5 characters).');
      return;
    }

    setRegSubmitting(true);
    setRegError('');
    try {
      await api('/attendance/regularize', {
        method: 'POST',
        body: {
          date: regDate,
          type: regType,
          requestedIn: ['missed_punch_in', 'geofence_exception', 'on_duty'].includes(regType) ? regIn : undefined,
          requestedOut: ['missed_punch_out', 'geofence_exception', 'on_duty'].includes(regType) ? regOut : undefined,
          reason: regReason.trim(),
        },
      });
      setRegDrawerOpen(false);
      setRegReason('');
      setPunchNotice('Attendance regularization request submitted for supervisor approval.');
      fetchRegularizations();
    } catch (err) {
      setRegError(messageOf(err));
    } finally {
      setRegSubmitting(false);
    }
  }

  async function handleDecideRegularization(id: string, decision: 'approve' | 'reject') {
    let reasonText: string | undefined;
    if (decision === 'reject') {
      const input = window.prompt('Please enter a reason for rejecting this regularization:');
      if (input === null) return;
      reasonText = input.trim();
    } else {
      if (!window.confirm('Are you sure you want to approve this attendance regularization?')) return;
    }

    setRegActionBusy(id);
    setError('');
    try {
      await api(`/attendance/regularize/${id}/decide`, {
        method: 'POST',
        body: { decision, reason: reasonText },
      });
      setPunchNotice(`Regularization request ${decision === 'approve' ? 'approved' : 'rejected'}.`);
      fetchRegularizations();
      fetchRoster();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setRegActionBusy(null);
    }
  }

  async function handleCancelRegularization(id: string) {
    if (!window.confirm('Are you sure you want to withdraw this pending regularization request?')) return;
    setRegActionBusy(id);
    setError('');
    try {
      await api(`/attendance/regularize/${id}/cancel`, { method: 'POST' });
      setPunchNotice('Attendance regularization request withdrawn.');
      fetchRegularizations();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setRegActionBusy(null);
    }
  }

  const filteredRoster = rosterItems.filter(item =>
    !rosterSearch ||
    `${item.employee?.firstName} ${item.employee?.lastName} ${item.employee?.employeeCode} ${item.employee?.department}`
      .toLowerCase()
      .includes(rosterSearch.toLowerCase())
  );

  const myEmployeeId = session?.user.employeeId;
  const myRegularizations = regularizations.filter(r => !myEmployeeId || r.employeeId === myEmployeeId);
  const teamRegularizations = regularizations.filter(r => myEmployeeId && r.employeeId !== myEmployeeId);

  const punchInEvent = liveState?.todayPunches.find(p => p.type === 'punch_in');
  const punchOutEvent = liveState?.todayPunches.filter(p => p.type === 'punch_out').pop();

  if (loading) return <Loading label="Loading attendance details…" />;

  return (
    <>
      <SectionTitle
        eyebrow="INTELLIGENT ATTENDANCE"
        title="Attendance & Shifts."
        description="Geofenced time tracking, independent GPS verification, shift thresholds, break management and audit inspection."
        action={
          subTab === 'regularization' && myEmployeeId ? (
            <button
              type="button"
              className="button button-primary"
              onClick={() => {
                setRegError('');
                setRegDrawerOpen(true);
              }}
            >
              <Plus size={16} /> Request Regularization
            </button>
          ) : undefined
        }
      />

      {/* Sub navigation tabs */}
      <div style={{ display: 'flex', gap: '8px', marginBottom: '24px', borderBottom: '1px solid var(--border)', paddingBottom: '12px', flexWrap: 'wrap' }}>
        <button
          type="button"
          className={`button ${subTab === 'calendar' ? 'button-primary' : 'button-secondary'}`}
          onClick={() => setSubTab('calendar')}
        >
          <CalendarCheck size={16} /> Attendance Calendar (Upasthiq)
        </button>
        <button
          type="button"
          className={`button ${subTab === 'clock_roster' ? 'button-primary' : 'button-secondary'}`}
          onClick={() => setSubTab('clock_roster')}
        >
          <Clock size={16} /> Live Clock & Team Roster
        </button>
        <button
          type="button"
          className={`button ${subTab === 'history' ? 'button-primary' : 'button-secondary'}`}
          onClick={() => setSubTab('history')}
        >
          <History size={16} /> Attendance History
        </button>
        <button
          type="button"
          className={`button ${subTab === 'regularization' ? 'button-primary' : 'button-secondary'}`}
          onClick={() => setSubTab('regularization')}
        >
          <CalendarCheck size={16} /> Regularization & Approvals
          {teamRegularizations.filter(r => r.status === 'pending').length > 0 && isManager && (
            <span className="count-pill" style={{ background: '#fef3c7', color: '#92400e', marginLeft: '6px' }}>
              {teamRegularizations.filter(r => r.status === 'pending').length}
            </span>
          )}
        </button>
      </div>

      {punchNotice && (
        <div className="success-notice" role="status" style={{ marginBottom: '20px' }}>
          <CheckCircle2 size={18} />
          <div>{punchNotice}</div>
          <button aria-label="Dismiss notice" className="icon-button" onClick={() => setPunchNotice('')}>
            ×
          </button>
        </div>
      )}

      {error && <ErrorNotice message={error} retry={() => { setError(''); fetchLive(); fetchRegularizations(); }} />}

      {/* SUBTAB 0: MONTHLY ATTENDANCE CALENDAR */}
      {subTab === 'calendar' && (
        <AttendanceCalendar
          session={session}
          isManager={isManager}
          onInspect={(empId, date) => openInspectionDrawer(empId, date)}
          onRegularize={(date) => {
            setRegDate(date);
            setRegDrawerOpen(true);
          }}
        />
      )}

      {/* SUBTAB 1: LIVE CLOCK & ROSTER */}
      {subTab === 'clock_roster' && (
        <>
          {/* Activate Personal Attendance for Owner/Admins if not yet initialized */}
          {!liveState && (
            <section className="panel" style={{ marginBottom: '24px', padding: '32px 24px', textAlign: 'center' }}>
              <Clock size={40} style={{ color: 'var(--primary)', margin: '0 auto 12px auto' }} />
              <h3 style={{ margin: '0 0 6px 0', fontSize: '18px' }}>Activate Your Personal Attendance</h3>
              <p className="quiet-note" style={{ maxWidth: '520px', margin: '0 auto 18px auto', fontSize: '14px' }}>
                You are currently signed in as <strong>{session?.user.name}</strong> ({session?.user.role.toUpperCase()}).
                Click below to initialize your employee attendance profile and begin punching in/out.
              </p>
              <button
                type="button"
                className="button button-primary"
                style={{ height: '44px', padding: '0 20px', margin: '0 auto' }}
                onClick={() => fetchLive()}
              >
                <RefreshCw size={16} /> Initialize My Attendance & Punch In
              </button>
            </section>
          )}

          {/* Employee Personal Live Punch Card */}
          {liveState && (
            <section className="panel" style={{ marginBottom: '24px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px', borderBottom: '1px solid var(--border)', paddingBottom: '16px', marginBottom: '20px' }}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span className="eyebrow">YOUR ATTENDANCE STATUS</span>
                    <span className="badge badge-active" style={{ fontSize: '11px', padding: '2px 8px', letterSpacing: '0.3px' }}>
                      IST (Asia/Kolkata)
                    </span>
                  </div>

                  <h2 style={{ margin: '4px 0 0 0', display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <Clock size={24} style={{ color: 'var(--primary)' }} />
                    {liveState.state === 'clocked_in'
                      ? 'Clocked In'
                      : liveState.state === 'on_break'
                      ? 'On Break'
                      : liveState.state === 'clocked_out'
                      ? 'Clocked Out (Session Complete)'
                      : 'Not Clocked In'}
                    <span
                      className={`badge badge-${
                        liveState.state === 'clocked_in'
                          ? 'active'
                          : liveState.state === 'on_break'
                          ? 'invited'
                          : 'exited'
                      }`}
                    >
                      <i></i>
                      {liveState.state.replace('_', ' ').toUpperCase()}
                    </span>
                  </h2>
                </div>

                <div style={{ textAlign: 'right' }}>
                  <span className="quiet-note">Assigned Shift</span>
                  <div style={{ fontWeight: 600 }}>
                    {liveState.currentShift?.name} ({liveState.currentShift?.startTime} - {liveState.currentShift?.endTime})
                  </div>
                  {liveState.currentShift?.graceMinutes ? (
                    <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                      Grace period: {liveState.currentShift.graceMinutes}m
                    </span>
                  ) : null}
                </div>
              </div>

              {/* Work Mode Selector (when not clocked in or during clock in) */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '20px', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-muted)' }}>Work Mode:</span>
                {(['office', 'remote', 'field'] as WorkMode[]).map(mode => (
                  <button
                    key={mode}
                    type="button"
                    disabled={liveState.state === 'clocked_in' || liveState.state === 'on_break'}
                    onClick={() => setWorkMode(mode)}
                    className={`button ${workMode === mode ? 'button-primary' : 'button-secondary'}`}
                    style={{ padding: '4px 12px', fontSize: '12px', height: '32px' }}
                  >
                    {mode === 'office' && <Building size={14} />}
                    {mode === 'remote' && <Navigation size={14} />}
                    {mode === 'field' && <MapPin size={14} />}
                    <span style={{ textTransform: 'capitalize' }}>{mode}</span>
                  </button>
                ))}
              </div>

              {/* 3-Column Metrics & Controls */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '20px', alignItems: 'stretch' }}>
                {/* 1. Live Working Timer */}
                <div style={{ background: 'var(--surface-muted, #f8fafc)', padding: '20px', borderRadius: '12px', border: '1px solid var(--border)', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
                  <div>
                    <div style={{ fontSize: '13px', color: 'var(--text-muted)', marginBottom: '4px' }}>Work Time Elapsed</div>
                    <div style={{ fontSize: '38px', fontWeight: 700, fontFamily: 'monospace', color: 'var(--text-main)', letterSpacing: '-0.5px' }}>
                      {formatDuration(timerSeconds)}
                    </div>
                  </div>

                  {liveState.state === 'on_break' ? (
                    <div style={{ marginTop: '12px', padding: '8px 12px', background: '#fef3c7', borderRadius: '8px', border: '1px solid #fde68a', color: '#92400e', fontSize: '13px' }}>
                      <Coffee size={15} style={{ display: 'inline', verticalAlign: 'middle', marginRight: '6px' }} />
                      Active Break: <strong>{formatDuration(breakTimerSeconds)}</strong> ({liveState.activeBreakSession?.breakType ?? 'lunch'})
                    </div>
                  ) : liveState.totalBreakSeconds > 0 ? (
                    <div style={{ marginTop: '8px', fontSize: '12px', color: 'var(--text-muted)' }}>
                      Total breaks taken today: {formatDuration(liveState.totalBreakSeconds)}
                    </div>
                  ) : null}
                </div>

                {/* 2. GPS & Geofence Verification Card */}
                <div style={{ background: 'var(--surface-muted, #f8fafc)', padding: '20px', borderRadius: '12px', border: '1px solid var(--border)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: '13px', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <ShieldCheck size={16} /> Location Verification
                    </span>
                    <button
                      type="button"
                      className="icon-button"
                      title="Refresh GPS location fix"
                      onClick={() => requestLocation()}
                      disabled={gpsFetching}
                      style={{ width: '28px', height: '28px' }}
                    >
                      <RefreshCw size={14} className={gpsFetching ? 'spin' : ''} />
                    </button>
                  </div>

                  <div style={{ marginTop: '10px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <MapPin
                        size={18}
                        style={{
                          color:
                            clientGeofence.status === 'verified' || clientGeofence.status === 'remote_ok' || clientGeofence.status === 'field_ok'
                              ? '#16a34a'
                              : clientGeofence.status === 'outside'
                              ? '#dc2626'
                              : '#d97706',
                        }}
                      />
                      <span style={{ fontWeight: 600, fontSize: '14px' }}>{clientGeofence.label}</span>
                    </div>

                    <p style={{ margin: '6px 0 0 0', fontSize: '12px', color: 'var(--text-muted)' }}>
                      {clientGeofence.details}
                    </p>

                    {gpsLocation && (
                      <div style={{ marginTop: '8px', fontSize: '11px', color: 'var(--text-muted)', fontFamily: 'monospace' }}>
                        Coordinates: {gpsLocation.latitude.toFixed(6)}, {gpsLocation.longitude.toFixed(6)} (±{gpsLocation.accuracy}m)
                      </div>
                    )}
                  </div>
                </div>

                {/* 3. Action Buttons & Punch Controls */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', justifyContent: 'center' }}>
                  {(liveState.state === 'idle' || liveState.state === 'clocked_out') && (
                    <div>
                      <button
                        type="button"
                        className="button button-primary"
                        style={{ width: '100%', height: '52px', fontSize: '16px', fontWeight: 600, justifyContent: 'center' }}
                        disabled={punchBusy || (workMode === 'office' && clientGeofence.status === 'outside')}
                        onClick={handlePunchIn}
                      >
                        <Play size={20} />
                        {punchBusy ? 'Verifying & Recording…' : 'Punch In Now'}
                      </button>
                      {workMode === 'office' && clientGeofence.status === 'outside' && (
                        <p style={{ fontSize: '11px', color: '#dc2626', margin: '6px 0 0 0', textAlign: 'center' }}>
                          Outside geofence. Select Remote/Field mode or submit a regularization request.
                        </p>
                      )}
                    </div>
                  )}

                  {liveState.state === 'clocked_in' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                        <div style={{ display: 'flex', gap: '6px' }}>
                          <select
                            value={breakType}
                            onChange={e => setBreakType(e.target.value as BreakType)}
                            style={{ fontSize: '12px', padding: '6px 8px', borderRadius: '6px', border: '1px solid var(--border)' }}
                          >
                            <option value="lunch">Lunch</option>
                            <option value="tea">Tea / Coffee</option>
                            <option value="custom">Short Break</option>
                          </select>
                          <button
                            type="button"
                            className="button button-secondary"
                            style={{ height: '48px', flex: 1, justifyContent: 'center' }}
                            disabled={punchBusy}
                            onClick={handleBreakStart}
                          >
                            <Coffee size={16} /> Break
                          </button>
                        </div>

                        <button
                          type="button"
                          className="button button-primary"
                          style={{ height: '48px', justifyContent: 'center', background: '#dc2626', borderColor: '#dc2626' }}
                          disabled={punchBusy}
                          onClick={handlePunchOut}
                        >
                          <Square size={16} /> Punch Out
                        </button>
                      </div>
                      <span style={{ fontSize: '11px', color: 'var(--text-muted)', textAlign: 'center' }}>
                        Punch Out will independently capture your departure GPS coordinates.
                      </span>
                    </div>
                  )}

                  {liveState.state === 'on_break' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      <button
                        type="button"
                        className="button button-primary"
                        style={{ height: '52px', fontSize: '16px', fontWeight: 600, justifyContent: 'center' }}
                        disabled={punchBusy}
                        onClick={handleBreakEnd}
                      >
                        <Play size={20} />
                        {punchBusy ? 'Resuming Session…' : 'End Break & Resume Work'}
                      </button>
                      <span style={{ fontSize: '11px', color: '#b45309', textAlign: 'center' }}>
                        You must end your break before punching out.
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {/* Completed Session Summary (Shown when clocked out) */}
              {liveState.state === 'clocked_out' && (punchInEvent || punchOutEvent) && (
                <div style={{ marginTop: '24px', background: 'var(--surface-muted, #f8fafc)', border: '1px solid var(--border)', borderRadius: '12px', padding: '16px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', flexWrap: 'wrap', gap: '8px' }}>
                    <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <CheckCircle2 size={16} style={{ color: '#16a34a' }} />
                      TODAY'S COMPLETED WORK SESSION SUMMARY
                    </span>
                    <span className="badge badge-active">SESSION FINALIZED</span>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '16px' }}>
                    {/* Punch In Details */}
                    <div style={{ background: '#ffffff', padding: '12px', borderRadius: '8px', border: '1px solid var(--border)' }}>
                      <div style={{ fontSize: '12px', color: 'var(--text-muted)', fontWeight: 600 }}>PUNCH-IN CAPTURE</div>
                      <div style={{ fontSize: '15px', fontWeight: 700, marginTop: '2px' }}>
                        {punchInEvent ? `${formatTime(punchInEvent.timestamp)} IST` : '—'}
                      </div>
                      {punchInEvent?.location && (
                        <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>
                          GPS: {punchInEvent.location.latitude.toFixed(4)}, {punchInEvent.location.longitude.toFixed(4)} (±{punchInEvent.location.accuracyMeters}m)
                          <div style={{ color: punchInEvent.location.insideGeofence ? '#16a34a' : '#d97706', fontWeight: 600 }}>
                            {punchInEvent.location.insideGeofence ? '✓ Geofence Verified' : punchInEvent.workMode?.toUpperCase()}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Punch Out Details */}
                    <div style={{ background: '#ffffff', padding: '12px', borderRadius: '8px', border: '1px solid var(--border)' }}>
                      <div style={{ fontSize: '12px', color: 'var(--text-muted)', fontWeight: 600 }}>PUNCH-OUT CAPTURE (INDEPENDENT)</div>
                      <div style={{ fontSize: '15px', fontWeight: 700, marginTop: '2px' }}>
                        {punchOutEvent ? `${formatTime(punchOutEvent.timestamp)} IST` : '—'}
                      </div>

                      {punchOutEvent?.location && (
                        <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>
                          GPS: {punchOutEvent.location.latitude.toFixed(4)}, {punchOutEvent.location.longitude.toFixed(4)} (±{punchOutEvent.location.accuracyMeters}m)
                          <div style={{ color: punchOutEvent.location.insideGeofence ? '#16a34a' : '#d97706', fontWeight: 600 }}>
                            {punchOutEvent.location.insideGeofence ? '✓ Geofence Verified' : punchOutEvent.workMode?.toUpperCase()}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Durations & Net Payable */}
                    <div style={{ background: '#ffffff', padding: '12px', borderRadius: '8px', border: '1px solid var(--border)' }}>
                      <div style={{ fontSize: '12px', color: 'var(--text-muted)', fontWeight: 600 }}>TOTAL METRICS</div>
                      <div style={{ fontSize: '14px', marginTop: '2px' }}>
                        Worked: <strong>{formatDuration(liveState.totalWorkedSeconds)}</strong>
                      </div>
                      <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                        Breaks: {formatDuration(liveState.totalBreakSeconds)}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Today's Punch Timeline */}
              {liveState.todayPunches.length > 0 && (
                <div style={{ marginTop: '24px', borderTop: '1px solid var(--border)', paddingTop: '16px' }}>
                  <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-muted)', marginBottom: '12px' }}>
                    TODAY'S AUDIT TRAIL ({liveState.todayPunches.length} events recorded)
                  </div>
                  <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
                    {liveState.todayPunches.map(p => (
                      <div
                        key={p.id}
                        style={{
                          background: 'var(--surface-muted, #f8fafc)',
                          border: '1px solid var(--border)',
                          borderRadius: '8px',
                          padding: '8px 12px',
                          fontSize: '13px',
                        }}
                      >
                        <span style={{ fontWeight: 600, textTransform: 'capitalize' }}>{p.type.replace('_', ' ')}</span>
                        {p.breakType && <span style={{ color: '#b45309', marginLeft: '4px' }}>({p.breakType})</span>}
                        <span style={{ color: 'var(--text-muted)', margin: '0 6px' }}>·</span>
                        <time dateTime={p.timestamp}>
                          {formatTime(p.timestamp)} IST
                        </time>

                        {p.location && (
                          <span
                            style={{
                              marginLeft: '8px',
                              fontSize: '11px',
                              color: p.location.insideGeofence ? '#16a34a' : 'var(--text-muted)',
                            }}
                          >
                            {p.location.insideGeofence ? '✓ Geofenced' : `±${p.location.accuracyMeters}m`}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>
          )}

          {/* HR / Manager Team Attendance Roster */}
          {isManager && (
            <section className="panel">
              <div className="directory-header">
                <div>
                  <h2>
                    Team Attendance Roster <span className="count-pill">{filteredRoster.length}</span>
                  </h2>
                  <p>Real-time employee work sessions, shift coverage, and verified location audits.</p>
                </div>
              </div>

              {/* Summary Pills */}
              {rosterSummary && (
                <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', margin: '16px 0' }}>
                  <span className="count-pill" style={{ padding: '6px 14px', fontSize: '13px' }}>
                    Total: {rosterSummary.total}
                  </span>
                  <span className="count-pill" style={{ padding: '6px 14px', fontSize: '13px', background: '#dcfce7', color: '#166534' }}>
                    Present: {rosterSummary.present}
                  </span>
                  <span className="count-pill" style={{ padding: '6px 14px', fontSize: '13px', background: '#fef3c7', color: '#92400e' }}>
                    On Break: {rosterSummary.onBreak}
                  </span>
                  <span className="count-pill" style={{ padding: '6px 14px', fontSize: '13px', background: '#fee2e2', color: '#991b1b' }}>
                    Late: {rosterSummary.late}
                  </span>
                  <span className="count-pill" style={{ padding: '6px 14px', fontSize: '13px', background: '#f1f5f9', color: '#475569' }}>
                    Absent: {rosterSummary.absent}
                  </span>
                </div>
              )}

              {/* Search Toolbar */}
              <div className="directory-toolbar">
                <label className="search-field">
                  <Search size={18} />
                  <input
                    placeholder="Search team member or department…"
                    value={rosterSearch}
                    onChange={e => setRosterSearch(e.target.value)}
                  />
                </label>
              </div>

              {/* Roster Table */}
              {filteredRoster.length > 0 ? (
                <div className="table-scroll">
                  <table className="directory-table">
                    <thead>
                      <tr>
                        <th>Employee</th>
                        <th>Shift</th>
                        <th>Live State</th>
                        <th>First In</th>
                        <th>Last Out</th>
                        <th>Work Time</th>
                        <th>Status</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredRoster.map(item => {
                        const todayDateStr = new Date().toISOString().slice(0, 10);
                        return (
                          <tr key={item.employee?.id}>
                            <td>
                              <strong>
                                {item.employee?.firstName} {item.employee?.lastName}
                              </strong>
                              <div className="quiet-note">
                                {item.employee?.employeeCode} · {item.employee?.department}
                              </div>
                            </td>
                            <td>{item.shift?.name ?? 'General Shift'}</td>
                            <td>
                              <span
                                className={`badge badge-${
                                  item.liveState === 'clocked_in'
                                    ? 'active'
                                    : item.liveState === 'on_break'
                                    ? 'invited'
                                    : 'exited'
                                }`}
                              >
                                <i></i>
                                {item.liveState.replace('_', ' ')}
                              </span>
                            </td>
                            <td className="date-cell">
                              {item.firstIn
                                ? new Date(item.firstIn).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })
                                : '—'}
                            </td>
                            <td className="date-cell">
                              {item.lastOut
                                ? new Date(item.lastOut).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })
                                : '—'}
                            </td>
                            <td>
                              {Math.floor(item.workedMinutes / 60)}h {item.workedMinutes % 60}m
                            </td>
                            <td>
                              <span
                                className={`badge badge-${
                                  item.status === 'present' ? 'active' : item.status === 'late' ? 'invited' : 'exited'
                                }`}
                              >
                                {item.status.toUpperCase()}
                              </span>
                            </td>
                            <td>
                              {item.employee?.id && (
                                <button
                                  type="button"
                                  className="button button-secondary"
                                  style={{ padding: '4px 10px', fontSize: '12px' }}
                                  onClick={() => openInspectionDrawer(item.employee!.id, todayDateStr)}
                                >
                                  <Eye size={14} /> Inspect
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="quiet-note" style={{ textAlign: 'center', padding: '32px' }}>
                  No employees match your search filter.
                </p>
              )}
            </section>
          )}
        </>
      )}

      {/* SUBTAB 2: ATTENDANCE HISTORY */}
      {subTab === 'history' && (
        <section className="panel">
          <div className="directory-header">
            <div>
              <h2>Attendance History Log <span className="count-pill">{historyItems.length}</span></h2>
              <p>Historical daily attendance records, working hours, payable minutes, and audit links.</p>
            </div>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <input
                type="date"
                value={historyFilterDate}
                onChange={e => startTransition(() => setHistoryFilterDate(e.target.value))}
                style={{ padding: '6px 10px', borderRadius: '6px', border: '1px solid var(--border)' }}
              />
              {historyFilterDate && (
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => setHistoryFilterDate('')}
                  style={{ padding: '4px 8px', fontSize: '12px' }}
                >
                  Clear Date
                </button>
              )}
            </div>
          </div>

          {historyLoading ? (
            <Loading label="Loading attendance history…" />
          ) : historyItems.length > 0 ? (
            <div className="table-scroll">
              <table className="directory-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    {isManager && <th>Employee</th>}
                    <th>First In</th>
                    <th>Last Out</th>
                    <th>Work Duration</th>
                    <th>Break Duration</th>
                    <th>Payable Hours</th>
                    <th>Day Status</th>
                    <th>Audit</th>
                  </tr>
                </thead>
                <tbody>
                  {historyItems.map(h => (
                    <tr key={h.id}>
                      <td className="date-cell">
                        <strong>{formatDate(h.date)}</strong>
                      </td>
                      {isManager && (
                        <td>
                          <strong>{h.employee?.firstName} {h.employee?.lastName}</strong>
                          <div className="quiet-note">{h.employee?.employeeCode}</div>
                        </td>
                      )}
                      <td className="date-cell">
                        {h.firstPunchIn ? (
                          <div>
                            <div>{new Date(h.firstPunchIn).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</div>
                            {h.firstPunchInLocation && (
                              <div style={{ marginTop: '4px' }}>
                                <a href={`https://www.google.com/maps/search/?api=1&query=${h.firstPunchInLocation.latitude},${h.firstPunchInLocation.longitude}`} target="_blank" rel="noreferrer" style={{ textDecoration: 'none', fontSize: '11px', display: 'flex', alignItems: 'center', gap: '4px' }} title={h.firstPunchInLocation.address || 'View on Maps'}>
                                  📍 {h.firstPunchInLocation.address || 'Maps'}
                                </a>
                              </div>
                            )}
                          </div>
                        ) : '—'}
                      </td>
                      <td className="date-cell">
                        {h.lastPunchOut ? (
                          <div>
                            <div>{new Date(h.lastPunchOut).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</div>
                            {h.lastPunchOutLocation && (
                              <div style={{ marginTop: '4px' }}>
                                <a href={`https://www.google.com/maps/search/?api=1&query=${h.lastPunchOutLocation.latitude},${h.lastPunchOutLocation.longitude}`} target="_blank" rel="noreferrer" style={{ textDecoration: 'none', fontSize: '11px', display: 'flex', alignItems: 'center', gap: '4px' }} title={h.lastPunchOutLocation.address || 'View on Maps'}>
                                  📍 {h.lastPunchOutLocation.address || 'Maps'}
                                </a>
                              </div>
                            )}
                          </div>
                        ) : '—'}
                      </td>
                      <td>{Math.floor(h.totalWorkMinutes / 60)}h {h.totalWorkMinutes % 60}m</td>
                      <td>{h.breakMinutes}m</td>
                      <td>
                        <strong>{Math.floor(h.payableMinutes / 60)}h {h.payableMinutes % 60}m</strong>
                      </td>
                      <td>
                        <span className={`badge badge-${h.status === 'present' ? 'active' : h.status === 'late' ? 'invited' : 'exited'}`}>
                          {h.status.toUpperCase()}
                        </span>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="button button-secondary"
                          style={{ padding: '4px 10px', fontSize: '12px' }}
                          onClick={() => openInspectionDrawer(h.employeeId, h.date)}
                        >
                          <Eye size={14} /> Inspect
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty
              title="No historical attendance records."
              description="No confirmed daily attendance logs found for the selected filter."
            />
          )}
        </section>
      )}

      {/* SUBTAB 3: REGULARIZATION & APPROVALS */}
      {subTab === 'regularization' && (
        <>
          {/* Team Regularization Requests (for Managers) */}
          {isManager && (
            <section className="panel" style={{ marginBottom: '28px' }}>
              <div className="directory-header">
                <div>
                  <h2>Team Regularization Requests <span className="count-pill">{teamRegularizations.length}</span></h2>
                  <p>Approve or decline attendance corrections and missed punch adjustments submitted by your reportees.</p>
                </div>
                <button
                  type="button"
                  className="icon-button"
                  title="Refresh regularizations"
                  onClick={fetchRegularizations}
                >
                  <RefreshCw size={16} />
                </button>
              </div>

              {teamRegularizations.length > 0 ? (
                <div className="table-scroll">
                  <table className="directory-table">
                    <thead>
                      <tr>
                        <th>Employee</th>
                        <th>Target Date</th>
                        <th>Correction Type</th>
                        <th>Requested Times</th>
                        <th>Reason</th>
                        <th>Status</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {teamRegularizations.map(r => (
                        <tr key={r.id}>
                          <td>
                            <strong>{r.employee?.firstName} {r.employee?.lastName}</strong>
                            <div className="quiet-note">{r.employee?.employeeCode} · {r.employee?.department}</div>
                          </td>
                          <td className="date-cell">{formatDate(r.date)}</td>
                          <td>
                            <span className="count-pill">{r.type.replace('_', ' ').toUpperCase()}</span>
                          </td>
                          <td>
                            {r.requestedIn || r.requestedOut ? (
                              <span style={{ fontSize: '13px' }}>
                                In: <strong>{r.requestedIn ?? '—'}</strong> | Out: <strong>{r.requestedOut ?? '—'}</strong>
                              </span>
                            ) : (
                              'Shift hours'
                            )}
                          </td>
                          <td style={{ maxWidth: '240px' }} title={r.reason}>
                            {r.reason}
                          </td>
                          <td>
                            <span className={`badge badge-${r.status === 'approved' ? 'active' : r.status === 'pending' ? 'invited' : 'exited'}`}>
                              <i></i>{r.status.toUpperCase()}
                            </span>
                          </td>
                          <td>
                            {r.status === 'pending' ? (
                              <div style={{ display: 'flex', gap: '8px' }}>
                                <button
                                  type="button"
                                  className="button button-primary"
                                  style={{ padding: '4px 10px', fontSize: '12px' }}
                                  disabled={regActionBusy === r.id}
                                  onClick={() => handleDecideRegularization(r.id, 'approve')}
                                >
                                  <Check size={14} /> Approve
                                </button>
                                <button
                                  type="button"
                                  className="button button-secondary"
                                  style={{ padding: '4px 10px', fontSize: '12px', color: '#dc2626', borderColor: '#fca5a5' }}
                                  disabled={regActionBusy === r.id}
                                  onClick={() => handleDecideRegularization(r.id, 'reject')}
                                >
                                  <X size={14} /> Reject
                                </button>
                              </div>
                            ) : (
                              <span className="quiet-note">{r.decisionReason || 'Processed'}</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="quiet-note" style={{ textAlign: 'center', padding: '24px' }}>
                  No pending regularization requests from team members.
                </p>
              )}
            </section>
          )}

          {/* Personal Regularizations */}
          {myEmployeeId && (
            <section className="panel">
              <div className="directory-header">
                <div>
                  <h2>Your Regularization History <span className="count-pill">{myRegularizations.length}</span></h2>
                  <p>Attendance correction requests and supervisor review statuses.</p>
                </div>
              </div>

              {myRegularizations.length > 0 ? (
                <div className="table-scroll">
                  <table className="directory-table">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Type</th>
                        <th>Requested Timings</th>
                        <th>Reason</th>
                        <th>Requested On</th>
                        <th>Status</th>
                        <th>Supervisor Note</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {myRegularizations.map(r => (
                        <tr key={r.id}>
                          <td className="date-cell">
                            <strong>{formatDate(r.date)}</strong>
                          </td>
                          <td>
                            <span className="count-pill">{r.type.replace('_', ' ').toUpperCase()}</span>
                          </td>
                          <td>
                            {r.requestedIn || r.requestedOut ? (
                              <span>
                                In: <strong>{r.requestedIn ?? '—'}</strong> · Out: <strong>{r.requestedOut ?? '—'}</strong>
                              </span>
                            ) : (
                              'Standard Shift Hours'
                            )}
                          </td>
                          <td style={{ maxWidth: '240px' }} title={r.reason}>
                            {r.reason}
                          </td>
                          <td className="date-cell">
                            {new Date(r.createdAt).toLocaleDateString('en-IN', {
                              day: '2-digit',
                              month: 'short',
                              year: 'numeric',
                            })}
                          </td>
                          <td>
                            <span className={`badge badge-${r.status === 'approved' ? 'active' : r.status === 'pending' ? 'invited' : r.status === 'cancelled' ? 'inactive' : 'exited'}`}>
                              <i></i>{r.status.toUpperCase()}
                            </span>
                          </td>
                          <td className="quiet-note">{r.decisionReason || '—'}</td>
                          <td>
                            {r.status === 'pending' ? (
                              <button
                                type="button"
                                className="button button-secondary"
                                style={{ padding: '4px 10px', fontSize: '12px', color: '#dc2626', borderColor: '#fca5a5' }}
                                disabled={regActionBusy === r.id}
                                onClick={() => handleCancelRegularization(r.id)}
                              >
                                <X size={14} /> Withdraw
                              </button>
                            ) : (
                              <span className="quiet-note">—</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <Empty
                  title="No regularization requests."
                  description="If you missed a punch or encountered a technical issue, submit a regularization request."
                  action={
                    <button
                      type="button"
                      className="button button-primary"
                      onClick={() => setRegDrawerOpen(true)}
                    >
                      <Plus size={16} /> Request Regularization
                    </button>
                  }
                />
              )}
            </section>
          )}
        </>
      )}

      {/* HR / MANAGER ATTENDANCE INSPECTION DRAWER */}
      {inspectDrawerOpen && (
        <Drawer
          title="Attendance & GPS Audit Inspection"
          subtitle={
            inspectData
              ? `${inspectData.employee.firstName} ${inspectData.employee.lastName} (${inspectData.employee.employeeCode}) · ${formatDate(inspectData.date)}`
              : 'Detailed Attendance Record'
          }
          close={() => setInspectDrawerOpen(false)}
        >
          {inspectLoading ? (
            <Loading label="Retrieving encrypted GPS audit coordinates…" />
          ) : inspectError ? (
            <ErrorNotice message={inspectError} />
          ) : inspectData ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
              {/* Employee & Shift Overview */}
              <div style={{ background: 'var(--surface-muted, #f8fafc)', padding: '16px', borderRadius: '10px', border: '1px solid var(--border)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '12px' }}>
                  <div>
                    <h3 style={{ margin: '0 0 4px 0' }}>
                      {inspectData.employee.firstName} {inspectData.employee.lastName}
                    </h3>
                    <div className="quiet-note">
                      {inspectData.employee.employeeCode} · {inspectData.employee.department} · {inspectData.employee.designation}
                    </div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <span className="badge badge-active">{inspectData.shift?.name ?? 'Assigned Shift'}</span>
                    <div style={{ fontSize: '12px', marginTop: '4px', color: 'var(--text-muted)' }}>
                      {inspectData.shift ? `${inspectData.shift.startTime} – ${inspectData.shift.endTime}` : '09:30 – 18:30'}
                    </div>
                  </div>
                </div>

                {inspectData.daily && (
                  <div style={{ display: 'flex', gap: '12px', marginTop: '14px', flexWrap: 'wrap', borderTop: '1px solid var(--border)', paddingTop: '10px' }}>
                    <span className="count-pill">Status: <strong>{inspectData.daily.status.toUpperCase()}</strong></span>
                    <span className="count-pill">Worked: <strong>{Math.floor(inspectData.daily.totalWorkMinutes / 60)}h {inspectData.daily.totalWorkMinutes % 60}m</strong></span>
                    <span className="count-pill">Payable: <strong>{Math.floor(inspectData.daily.payableMinutes / 60)}h {inspectData.daily.payableMinutes % 60}m</strong></span>
                    <span className="count-pill">Breaks: <strong>{inspectData.daily.breakMinutes}m</strong></span>
                  </div>
                )}
              </div>

              {/* Punch In GPS & Security Audit */}
              <div style={{ border: '1px solid var(--border)', borderRadius: '10px', padding: '16px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                  <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <MapPin size={16} style={{ color: '#16a34a' }} /> PUNCH-IN AUDIT
                  </span>
                  {inspectData.punchIn?.status && (
                    <span className="count-pill" style={{ background: '#dcfce7', color: '#166534' }}>
                      {inspectData.punchIn.status}
                    </span>
                  )}
                </div>

                {inspectData.punchIn ? (
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', fontSize: '13px' }}>
                    <div>
                      <span className="quiet-note">Confirmed Server Time</span>
                      <div style={{ fontWeight: 600 }}>{new Date(inspectData.punchIn.timestamp).toLocaleTimeString('en-IN')}</div>
                    </div>
                    <div>
                      <span className="quiet-note">Work Mode & Platform</span>
                      <div style={{ fontWeight: 600, textTransform: 'capitalize' }}>
                        {inspectData.punchIn.workMode} ({inspectData.punchIn.source})
                      </div>
                    </div>
                    {inspectData.punchIn.location && (
                      <>
                        <div>
                          <span className="quiet-note">GPS Coordinates & Accuracy</span>
                          <div style={{ fontFamily: 'monospace', fontWeight: 600 }}>
                            {inspectData.punchIn.location.latitude.toFixed(6)}, {inspectData.punchIn.location.longitude.toFixed(6)}
                            <span style={{ color: 'var(--text-muted)', marginLeft: '6px' }}>
                              (±{inspectData.punchIn.location.accuracyMeters}m)
                            </span>
                          </div>
                        </div>
                        <div>
                          <span className="quiet-note">Geofence Verification</span>
                          <div>
                            <span
                              className={`badge badge-${
                                inspectData.punchIn.location.insideGeofence ? 'active' : 'invited'
                              }`}
                            >
                              {inspectData.punchIn.location.verificationResult ?? (inspectData.punchIn.location.insideGeofence ? 'VERIFIED_INSIDE' : 'OUTSIDE')}
                            </span>
                            {inspectData.punchIn.location.distanceMeters !== undefined && (
                              <span style={{ fontSize: '12px', color: 'var(--text-muted)', marginLeft: '6px' }}>
                                {inspectData.punchIn.location.distanceMeters}m from office
                              </span>
                            )}
                          </div>
                        </div>
                      </>
                    )}
                    {inspectData.punchIn.mapUrl && (
                      <div style={{ gridColumn: 'span 2', marginTop: '6px' }}>
                        <a
                          href={inspectData.punchIn.mapUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="button button-secondary"
                          style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px', padding: '4px 10px' }}
                        >
                          <ExternalLink size={14} /> View Location on Map
                        </a>
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="quiet-note">No Punch-In recorded for this date.</p>
                )}
              </div>

              {/* Punch Out GPS & Security Audit (Distinct Coordinates!) */}
              <div style={{ border: '1px solid var(--border)', borderRadius: '10px', padding: '16px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                  <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <MapPin size={16} style={{ color: '#dc2626' }} /> PUNCH-OUT AUDIT (INDEPENDENT GPS)
                  </span>
                  {inspectData.punchOut?.status && (
                    <span className="count-pill" style={{ background: '#fef3c7', color: '#92400e' }}>
                      {inspectData.punchOut.status}
                    </span>
                  )}
                </div>

                {inspectData.punchOut ? (
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', fontSize: '13px' }}>
                    <div>
                      <span className="quiet-note">Confirmed Server Time</span>
                      <div style={{ fontWeight: 600 }}>{new Date(inspectData.punchOut.timestamp).toLocaleTimeString('en-IN')}</div>
                    </div>
                    <div>
                      <span className="quiet-note">Work Mode & Platform</span>
                      <div style={{ fontWeight: 600, textTransform: 'capitalize' }}>
                        {inspectData.punchOut.workMode} ({inspectData.punchOut.source})
                      </div>
                    </div>
                    {inspectData.punchOut.location && (
                      <>
                        <div>
                          <span className="quiet-note">GPS Coordinates & Accuracy</span>
                          <div style={{ fontFamily: 'monospace', fontWeight: 600 }}>
                            {inspectData.punchOut.location.latitude.toFixed(6)}, {inspectData.punchOut.location.longitude.toFixed(6)}
                            <span style={{ color: 'var(--text-muted)', marginLeft: '6px' }}>
                              (±{inspectData.punchOut.location.accuracyMeters}m)
                            </span>
                          </div>
                        </div>
                        <div>
                          <span className="quiet-note">Geofence Verification</span>
                          <div>
                            <span
                              className={`badge badge-${
                                inspectData.punchOut.location.insideGeofence ? 'active' : 'invited'
                              }`}
                            >
                              {inspectData.punchOut.location.verificationResult ?? (inspectData.punchOut.location.insideGeofence ? 'VERIFIED_INSIDE' : 'OUTSIDE')}
                            </span>
                            {inspectData.punchOut.location.distanceMeters !== undefined && (
                              <span style={{ fontSize: '12px', color: 'var(--text-muted)', marginLeft: '6px' }}>
                                {inspectData.punchOut.location.distanceMeters}m from office
                              </span>
                            )}
                          </div>
                        </div>
                      </>
                    )}
                    {inspectData.punchOut.mapUrl && (
                      <div style={{ gridColumn: 'span 2', marginTop: '6px' }}>
                        <a
                          href={inspectData.punchOut.mapUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="button button-secondary"
                          style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px', padding: '4px 10px' }}
                        >
                          <ExternalLink size={14} /> View Location on Map
                        </a>
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="quiet-note">No Punch-Out recorded for this date (work session active or unclosed).</p>
                )}
              </div>

              {/* Break Sessions Breakdown */}
              {inspectData.breakSessions.length > 0 && (
                <div style={{ border: '1px solid var(--border)', borderRadius: '10px', padding: '16px' }}>
                  <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '12px' }}>
                    <Coffee size={16} /> BREAK SESSIONS ({inspectData.breakSessions.length})
                  </span>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {inspectData.breakSessions.map((bs, idx) => (
                      <div
                        key={bs.id || idx}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          background: 'var(--surface-muted, #f8fafc)',
                          padding: '8px 12px',
                          borderRadius: '6px',
                          fontSize: '13px',
                        }}
                      >
                        <div>
                          <strong style={{ textTransform: 'capitalize' }}>{bs.breakType}</strong>
                          <span style={{ color: 'var(--text-muted)', marginLeft: '6px', fontSize: '12px' }}>
                            {new Date(bs.startTime).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
                            {bs.endTime ? ` – ${new Date(bs.endTime).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}` : ' (Ongoing)'}
                          </span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <span className="count-pill">{Math.round(bs.durationSeconds / 60)} min</span>
                          <span className={`badge badge-${bs.isPaid ? 'active' : 'exited'}`}>
                            {bs.isPaid ? 'Paid' : 'Unpaid'}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Regularization details if exists */}
              {inspectData.regularization && (
                <div style={{ border: '1px solid #fde68a', background: '#fffbeb', borderRadius: '10px', padding: '16px' }}>
                  <div style={{ fontSize: '13px', fontWeight: 700, color: '#92400e', marginBottom: '6px' }}>
                    ATTENDANCE REGULARIZATION RECORD
                  </div>
                  <div style={{ fontSize: '13px', color: '#78350f' }}>
                    Type: <strong>{inspectData.regularization.type.toUpperCase()}</strong> · Status: <strong>{inspectData.regularization.status.toUpperCase()}</strong>
                  </div>
                  <p style={{ margin: '6px 0 0 0', fontSize: '12px', color: '#92400e' }}>
                    Reason: {inspectData.regularization.reason}
                  </p>
                  {inspectData.regularization.decisionReason && (
                    <p style={{ margin: '4px 0 0 0', fontSize: '12px', color: '#78350f' }}>
                      Supervisor Note: {inspectData.regularization.decisionReason}
                    </p>
                  )}
                </div>
              )}

              {/* Privacy & Audit Notice */}
              <div style={{ fontSize: '11px', color: 'var(--text-muted)', borderTop: '1px solid var(--border)', paddingTop: '10px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Info size={14} />
                <span>
                  This inspection has been logged in the immutable security audit log (`attendance.inspected`) for employee privacy compliance.
                </span>
              </div>
            </div>
          ) : null}
        </Drawer>
      )}

      {/* Regularization Drawer */}
      {regDrawerOpen && (
        <Drawer
          title="Attendance Regularization"
          subtitle="Submit missed punch or anomaly correction for manager approval."
          close={() => setRegDrawerOpen(false)}
        >
          <form onSubmit={handleRegularizeSubmit} className="drawer-form">
            {regError && (
              <div className="error-notice" role="alert" style={{ marginBottom: '16px' }}>
                <AlertCircle size={18} />
                <span>{regError}</span>
              </div>
            )}

            <Field label="Attendance Date">
              <input
                type="date"
                value={regDate}
                onChange={e => setRegDate(e.target.value)}
                required
              />
            </Field>

            <Field label="Correction Category">
              <select
                value={regType}
                onChange={e => setRegType(e.target.value as RegularizationType)}
                required
              >
                <option value="missed_punch_out">Missed Punch-Out (Forgot to clock out)</option>
                <option value="missed_punch_in">Missed Punch-In (Forgot to clock in)</option>
                <option value="geofence_exception">Geofence / Location Issue (Working on-site/client location)</option>
                <option value="on_duty">On-Duty / Official Assignment</option>
              </select>
            </Field>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
              <Field label="Requested In Time">
                <input
                  type="time"
                  value={regIn}
                  onChange={e => setRegIn(e.target.value)}
                  disabled={regType === 'missed_punch_out'}
                  required={regType !== 'missed_punch_out'}
                />
              </Field>

              <Field label="Requested Out Time">
                <input
                  type="time"
                  value={regOut}
                  onChange={e => setRegOut(e.target.value)}
                  disabled={regType === 'missed_punch_in'}
                  required={regType !== 'missed_punch_in'}
                />
              </Field>
            </div>

            <Field label="Detailed Reason" hint="Please explain the reason for the missing punch or adjustment (min 5 characters).">
              <textarea
                rows={3}
                value={regReason}
                onChange={e => setRegReason(e.target.value)}
                placeholder="e.g. Worked at customer premises and could not access office network to punch out."
                required
              />
            </Field>

            <div className="drawer-actions" style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px', marginTop: '24px' }}>
              <button
                type="button"
                className="button button-secondary"
                onClick={() => setRegDrawerOpen(false)}
                disabled={regSubmitting}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="button button-primary"
                disabled={regSubmitting}
              >
                {regSubmitting ? 'Submitting…' : 'Submit Regularization'}
              </button>
            </div>
          </form>
        </Drawer>
      )}
    </>
  );
}
