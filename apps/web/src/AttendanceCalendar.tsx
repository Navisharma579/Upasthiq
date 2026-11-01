import { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  FileEdit,
} from 'lucide-react';
import type { CompanyHoliday, DailyAttendance, Session } from '@upasthiq/contracts';
import { api } from './api';
import { formatDate } from './format';

interface AttendanceCalendarProps {
  session?: Session;
  onRegularize?: (date: string) => void;
  onInspect?: (employeeId: string, date: string) => void;
  isManager?: boolean;
  employees?: Array<{ id: string; firstName: string; lastName: string; employeeCode: string; department?: string }>;
  selectedEmployeeId?: string;
  onSelectEmployee?: (employeeId: string) => void;
}

interface DayData {
  dateStr: string;
  dayNumber: number;
  isCurrentMonth: boolean;
  isToday: boolean;
  isWeekend: boolean;
  holiday?: CompanyHoliday;
  attendance?: DailyAttendance;
  status: 'present' | 'late' | 'half_day' | 'absent' | 'on_leave' | 'holiday' | 'weekend' | 'future';
}

export function AttendanceCalendar({
  session,
  onRegularize,
  onInspect,
  isManager = false,
  employees = [],
  selectedEmployeeId,
  onSelectEmployee,
}: AttendanceCalendarProps) {
  const now = new Date();
  const [currentYear, setCurrentYear] = useState(now.getFullYear());
  const [currentMonth, setCurrentMonth] = useState(now.getMonth() + 1); // 1-indexed
  const [internalEmployeeId, setInternalEmployeeId] = useState<string>(selectedEmployeeId || session?.user.employeeId || '');
  const [attendanceRecords, setAttendanceRecords] = useState<DailyAttendance[]>([]);
  const [holidays, setHolidays] = useState<CompanyHoliday[]>([]);
  const [leaveRequests, setLeaveRequests] = useState<any[]>([]);
  const [_loading, setLoading] = useState(true);
  const [selectedDay, setSelectedDay] = useState<DayData | null>(null);

  useEffect(() => {
    if (selectedEmployeeId !== undefined) {
      setInternalEmployeeId(selectedEmployeeId);
    }
  }, [selectedEmployeeId]);

  const activeEmployeeId = internalEmployeeId || session?.user.employeeId || (employees.length > 0 ? employees[0].id : '');

  const monthNames = [
    '', 'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];

  useEffect(() => {
    setLoading(true);
    const startStr = `${currentYear}-${String(currentMonth).padStart(2, '0')}-01`;
    const lastDay = new Date(currentYear, currentMonth, 0).getDate();
    const endStr = `${currentYear}-${String(currentMonth).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;

    const query = new URLSearchParams();
    query.set('from', startStr);
    query.set('to', endStr);
    query.set('limit', '100');
    if (activeEmployeeId) {
      query.set('employeeId', activeEmployeeId);
    }

    Promise.all([
      api<{ items: DailyAttendance[]; total: number }>(`/attendance/history?${query.toString()}`).catch(() => ({ items: [], total: 0 })),
      api<{ items: CompanyHoliday[]; total: number }>('/holidays').catch(() => ({ items: [], total: 0 })),
      api<{ items: any[]; total: number }>('/leaves/requests').catch(() => ({ items: [], total: 0 })),
    ])
      .then(([attRes, holRes, leaveRes]) => {
        // filter records for this month
        const monthAtt = attRes.items.filter(a => a.date >= startStr && a.date <= endStr);
        setAttendanceRecords(monthAtt);
        setHolidays(holRes.items);
        setLeaveRequests(leaveRes.items || []);
      })
      .finally(() => setLoading(false));
  }, [currentYear, currentMonth, activeEmployeeId]);

  function prevMonth() {
    if (currentMonth === 1) {
      setCurrentMonth(12);
      setCurrentYear(y => y - 1);
    } else {
      setCurrentMonth(m => m - 1);
    }
    setSelectedDay(null);
  }

  function nextMonth() {
    if (currentMonth === 12) {
      setCurrentMonth(1);
      setCurrentYear(y => y + 1);
    } else {
      setCurrentMonth(m => m + 1);
    }
    setSelectedDay(null);
  }

  // Generate days grid
  const todayStr = new Date().toISOString().slice(0, 10);
  const daysInMonth = new Date(currentYear, currentMonth, 0).getDate();
  const firstDayOfWeek = new Date(currentYear, currentMonth - 1, 1).getDay(); // 0 is Sunday

  const daysGrid: DayData[] = [];

  // Previous month trailing days
  const prevMonthDays = new Date(currentYear, currentMonth - 1, 0).getDate();
  for (let i = firstDayOfWeek - 1; i >= 0; i--) {
    const d = prevMonthDays - i;
    const m = currentMonth === 1 ? 12 : currentMonth - 1;
    const y = currentMonth === 1 ? currentYear - 1 : currentYear;
    const dateStr = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    daysGrid.push({
      dateStr,
      dayNumber: d,
      isCurrentMonth: false,
      isToday: dateStr === todayStr,
      isWeekend: new Date(y, m - 1, d).getDay() === 0,
      status: 'future',
    });
  }

  // Current month days
  for (let d = 1; d <= daysInMonth; d++) {
    const dateStr = `${currentYear}-${String(currentMonth).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const dayOfWeek = new Date(currentYear, currentMonth - 1, d).getDay();
    const isWeekend = dayOfWeek === 0; // Sunday
    const isPast = dateStr <= todayStr;

    // Check holiday
    const holiday = holidays.find(h => h.date === dateStr);

    // Check attendance
    const attendance = attendanceRecords.find(a => a.date === dateStr);

    const approvedLeave = leaveRequests.find(l =>
      l.status === 'approved' &&
      (!activeEmployeeId || l.employeeId === activeEmployeeId) &&
      dateStr >= l.startDate && dateStr <= l.endDate
    );

    let status: DayData['status'];
    if (holiday) {
      status = 'holiday';
    } else if (attendance) {
      status = attendance.status;
    } else if (approvedLeave) {
      status = 'on_leave';
    } else if (isWeekend) {
      status = 'weekend';
    } else if (isPast) {
      status = 'absent';
    } else {
      status = 'future';
    }

    daysGrid.push({
      dateStr,
      dayNumber: d,
      isCurrentMonth: true,
      isToday: dateStr === todayStr,
      isWeekend,
      holiday,
      attendance,
      status,
    });
  }

  // Next month leading days to complete 35 or 42 cells
  const remainingCells = (7 - (daysGrid.length % 7)) % 7;
  for (let d = 1; d <= remainingCells; d++) {
    const m = currentMonth === 12 ? 1 : currentMonth + 1;
    const y = currentMonth === 12 ? currentYear + 1 : currentYear;
    const dateStr = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    daysGrid.push({
      dateStr,
      dayNumber: d,
      isCurrentMonth: false,
      isToday: dateStr === todayStr,
      isWeekend: new Date(y, m - 1, d).getDay() === 0,
      status: 'future',
    });
  }

  // Calculate Monthly Metrics
  const currentMonthDays = daysGrid.filter(d => d.isCurrentMonth);
  const presentCount = currentMonthDays.filter(d => d.status === 'present').length;
  const lateCount = currentMonthDays.filter(d => d.status === 'late').length;
  const _halfDayCount = currentMonthDays.filter(d => d.status === 'half_day').length;
  const leaveCount = currentMonthDays.filter(d => d.status === 'on_leave').length;
  const absentCount = currentMonthDays.filter(d => d.status === 'absent' && d.dateStr <= todayStr).length;
  const holidaysCount = currentMonthDays.filter(d => d.status === 'holiday').length;
  const weekendCount = currentMonthDays.filter(d => d.status === 'weekend').length;

  return (
    <div className="attendance-calendar-container" style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* 1. Monthly Summary Statistics Strip */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '12px' }}>
        <div className="panel" style={{ padding: '14px', textAlign: 'center', background: '#f8fafc' }}>
          <span style={{ fontSize: '11px', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>Total Days</span>
          <div style={{ fontSize: '22px', fontWeight: 800, marginTop: '2px', color: 'var(--ink)' }}>{daysInMonth}</div>
        </div>

        <div className="panel" style={{ padding: '14px', textAlign: 'center', background: '#f0fdf4', borderColor: '#bbf7d0' }}>
          <span style={{ fontSize: '11px', color: '#166534', textTransform: 'uppercase', fontWeight: 600 }}>Present (P)</span>
          <div style={{ fontSize: '22px', fontWeight: 800, marginTop: '2px', color: '#15803d' }}>{presentCount}</div>
        </div>

        <div className="panel" style={{ padding: '14px', textAlign: 'center', background: '#fef3c7', borderColor: '#fde68a' }}>
          <span style={{ fontSize: '11px', color: '#92400e', textTransform: 'uppercase', fontWeight: 600 }}>Late In (L)</span>
          <div style={{ fontSize: '22px', fontWeight: 800, marginTop: '2px', color: '#b45309' }}>{lateCount}</div>
        </div>

        <div className="panel" style={{ padding: '14px', textAlign: 'center', background: '#fef2f2', borderColor: '#fecaca' }}>
          <span style={{ fontSize: '11px', color: '#991b1b', textTransform: 'uppercase', fontWeight: 600 }}>Absent (A)</span>
          <div style={{ fontSize: '22px', fontWeight: 800, marginTop: '2px', color: '#dc2626' }}>{absentCount}</div>
        </div>

        <div className="panel" style={{ padding: '14px', textAlign: 'center', background: '#eff6ff', borderColor: '#bfdbfe' }}>
          <span style={{ fontSize: '11px', color: '#1e40af', textTransform: 'uppercase', fontWeight: 600 }}>Leaves (LV)</span>
          <div style={{ fontSize: '22px', fontWeight: 800, marginTop: '2px', color: '#2563eb' }}>{leaveCount}</div>
        </div>

        <div className="panel" style={{ padding: '14px', textAlign: 'center', background: '#faf5ff', borderColor: '#e9d5ff' }}>
          <span style={{ fontSize: '11px', color: '#6b21a8', textTransform: 'uppercase', fontWeight: 600 }}>Holidays (H)</span>
          <div style={{ fontSize: '22px', fontWeight: 800, marginTop: '2px', color: '#7e22ce' }}>{holidaysCount}</div>
        </div>

        <div className="panel" style={{ padding: '14px', textAlign: 'center', background: '#f8fafc' }}>
          <span style={{ fontSize: '11px', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>Week Offs (WO)</span>
          <div style={{ fontSize: '22px', fontWeight: 800, marginTop: '2px', color: '#64748b' }}>{weekendCount}</div>
        </div>
      </div>

      {/* 2. Month Selector & Legend Header */}
      <div className="panel" style={{ padding: '16px 20px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <button
              type="button"
              className="icon-button"
              onClick={prevMonth}
              title="Previous Month"
              style={{ width: '32px', height: '32px' }}
            >
              <ChevronLeft size={18} />
            </button>
            <h3 style={{ margin: 0, fontSize: '18px', minWidth: '180px', textAlign: 'center' }}>
              {monthNames[currentMonth]} {currentYear}
            </h3>
            <button
              type="button"
              className="icon-button"
              onClick={nextMonth}
              title="Next Month"
              style={{ width: '32px', height: '32px' }}
            >
              <ChevronRight size={18} />
            </button>
          </div>

          <button
            type="button"
            className="button button-ghost"
            style={{ fontSize: '12px', height: '28px', padding: '0 8px' }}
            onClick={() => {
              const d = new Date();
              setCurrentYear(d.getFullYear());
              setCurrentMonth(d.getMonth() + 1);
              setSelectedDay(null);
            }}
          >
            Today
          </button>
        </div>

        {/* Manager Employee Selector */}
        {isManager && employees.length > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', background: 'var(--surface-muted, #f8fafc)', padding: '4px 10px', borderRadius: '8px', border: '1px solid var(--border)' }}>
            <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)' }}>Employee:</span>
            <select
              value={activeEmployeeId}
              onChange={(e) => {
                setInternalEmployeeId(e.target.value);
                onSelectEmployee?.(e.target.value);
                setSelectedDay(null);
              }}
              style={{ padding: '4px 8px', borderRadius: '6px', border: '1px solid var(--border)', background: 'var(--bg)', fontSize: '13px', fontWeight: 600 }}
            >
              {session?.user.employeeId && (
                <option value={session.user.employeeId}>👤 My Attendance ({session.user.name})</option>
              )}
              {employees.map(emp => (
                <option key={emp.id} value={emp.id}>
                  {emp.firstName} {emp.lastName} ({emp.employeeCode}) {emp.department ? `· ${emp.department}` : ''}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Status Legend Pills */}
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '12px', color: 'var(--text-muted)' }}>
            <span style={{ width: '10px', height: '10px', borderRadius: '50%', background: '#16a34a' }}></span> Present
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '12px', color: 'var(--text-muted)' }}>
            <span style={{ width: '10px', height: '10px', borderRadius: '50%', background: '#d97706' }}></span> Late / Half Day
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '12px', color: 'var(--text-muted)' }}>
            <span style={{ width: '10px', height: '10px', borderRadius: '50%', background: '#dc2626' }}></span> Absent
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '12px', color: 'var(--text-muted)' }}>
            <span style={{ width: '10px', height: '10px', borderRadius: '50%', background: '#2563eb' }}></span> Leave
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '12px', color: 'var(--text-muted)' }}>
            <span style={{ width: '10px', height: '10px', borderRadius: '50%', background: '#9333ea' }}></span> Holiday
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '12px', color: 'var(--text-muted)' }}>
            <span style={{ width: '10px', height: '10px', borderRadius: '50%', background: '#94a3b8' }}></span> Week Off
          </span>
        </div>
      </div>

      {/* 3. Main Calendar Grid + Day Details Drawer */}
      <div className={`attendance-calendar-layout ${selectedDay ? 'has-drawer' : ''}`}>
        <div className="panel" style={{ padding: '16px' }}>
          {/* Weekday headers */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: '6px', textAlign: 'center', marginBottom: '8px' }}>
            {['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'].map((day, idx) => (
              <div
                key={day}
                style={{
                  fontSize: '11px',
                  fontWeight: 700,
                  color: idx === 0 ? '#ef4444' : 'var(--text-muted)',
                  padding: '8px 0',
                }}
              >
                {day}
              </div>
            ))}
          </div>

          {/* Days Grid */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: '6px' }}>
            {daysGrid.map((day, idx) => {
              const isSelected = selectedDay?.dateStr === day.dateStr;

              // Color mappings
              let badgeBg = '#f1f5f9';
              let badgeColor = '#475569';
              let label = '';

              if (day.status === 'present') {
                badgeBg = '#dcfce7';
                badgeColor = '#166534';
                label = 'Present';
              } else if (day.status === 'late') {
                badgeBg = '#fef3c7';
                badgeColor = '#92400e';
                label = 'Late In';
              } else if (day.status === 'half_day') {
                badgeBg = '#fef3c7';
                badgeColor = '#92400e';
                label = 'Half Day';
              } else if (day.status === 'absent') {
                badgeBg = '#fee2e2';
                badgeColor = '#991b1b';
                label = 'Absent';
              } else if (day.status === 'on_leave') {
                badgeBg = '#dbeafe';
                badgeColor = '#1e40af';
                label = 'Leave';
              } else if (day.status === 'holiday') {
                badgeBg = '#f3e8ff';
                badgeColor = '#6b21a8';
                label = 'Holiday';
              } else if (day.status === 'weekend') {
                badgeBg = '#f8fafc';
                badgeColor = '#64748b';
                label = 'Week Off';
              }

              return (
                <div
                  key={`${day.dateStr}-${idx}`}
                  onClick={() => day.isCurrentMonth && setSelectedDay(day)}
                  style={{
                    minHeight: '85px',
                    padding: '8px',
                    borderRadius: '10px',
                    border: isSelected
                      ? '2px solid var(--primary, #102b55)'
                      : day.isToday
                      ? '2px solid #3b82f6'
                      : '1px solid var(--border)',
                    background: day.isCurrentMonth
                      ? isSelected
                        ? '#eff6ff'
                        : '#ffffff'
                      : 'var(--surface-muted, #f8fafc)',
                    opacity: day.isCurrentMonth ? 1 : 0.45,
                    cursor: day.isCurrentMonth ? 'pointer' : 'default',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    transition: 'all 0.15s ease',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span
                      style={{
                        fontWeight: day.isToday ? 800 : 600,
                        fontSize: '13px',
                        color: day.isToday ? '#2563eb' : day.isWeekend ? '#ef4444' : 'var(--ink)',
                      }}
                    >
                      {day.dayNumber}
                    </span>
                    {day.isToday && (
                      <span style={{ fontSize: '9px', fontWeight: 700, padding: '1px 5px', borderRadius: '4px', background: '#dbeafe', color: '#1d4ed8' }}>
                        TODAY
                      </span>
                    )}
                  </div>

                  {day.isCurrentMonth && (
                    <div style={{ marginTop: '4px' }}>
                      {label ? (
                        <div
                          style={{
                            fontSize: '10px',
                            fontWeight: 600,
                            padding: '2px 5px',
                            borderRadius: '4px',
                            background: badgeBg,
                            color: badgeColor,
                            textAlign: 'center',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {day.holiday ? day.holiday.name : label}
                        </div>
                      ) : null}

                      {day.attendance?.totalWorkMinutes ? (
                        <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '2px', textAlign: 'center' }}>
                          {Math.floor(day.attendance.totalWorkMinutes / 60)}h {day.attendance.totalWorkMinutes % 60}m
                        </div>
                      ) : null}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* 4. Selected Day Details Panel */}
        {selectedDay && (
          <div className="panel" style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <div>
                <span className="eyebrow">SWIPE DETAILS</span>
                <h3 style={{ margin: '4px 0 0', fontSize: '18px' }}>{formatDate(selectedDay.dateStr)}</h3>
                <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                  {new Date(selectedDay.dateStr).toLocaleDateString('en-IN', { weekday: 'long' })}
                </span>
              </div>
              <button
                type="button"
                className="icon-button"
                onClick={() => setSelectedDay(null)}
                style={{ width: '28px', height: '28px' }}
              >
                ✕
              </button>
            </div>

            {/* Status Card */}
            <div style={{ padding: '12px', borderRadius: '10px', background: 'var(--surface-muted, #f8fafc)', border: '1px solid var(--border)' }}>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>Attendance Status</div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '4px' }}>
                <span className={`badge badge-${selectedDay.status === 'present' ? 'active' : selectedDay.status === 'absent' ? 'error' : selectedDay.status === 'holiday' ? 'active' : 'warning'}`}>
                  {selectedDay.holiday ? `HOLIDAY: ${selectedDay.holiday.name}` : selectedDay.status.replace('_', ' ').toUpperCase()}
                </span>
              </div>
            </div>

            {/* Swipe Times */}
            {selectedDay.attendance ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                  <div style={{ background: '#f8fafc', padding: '10px', borderRadius: '8px', border: '1px solid var(--border)' }}>
                    <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>First In</span>
                    <div style={{ fontWeight: 700, fontSize: '14px', marginTop: '2px' }}>
                      {selectedDay.attendance.firstPunchIn
                        ? new Date(selectedDay.attendance.firstPunchIn).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) + ' IST'
                        : '—'}
                    </div>
                  </div>

                  <div style={{ background: '#f8fafc', padding: '10px', borderRadius: '8px', border: '1px solid var(--border)' }}>
                    <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Last Out</span>
                    <div style={{ fontWeight: 700, fontSize: '14px', marginTop: '2px' }}>
                      {selectedDay.attendance.lastPunchOut
                        ? new Date(selectedDay.attendance.lastPunchOut).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) + ' IST'
                        : '—'}
                    </div>
                  </div>
                </div>

                <div style={{ background: '#f8fafc', padding: '12px', borderRadius: '8px', border: '1px solid var(--border)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', marginBottom: '4px' }}>
                    <span style={{ color: 'var(--text-muted)' }}>Total Worked Hours</span>
                    <strong>{Math.floor(selectedDay.attendance.totalWorkMinutes / 60)}h {selectedDay.attendance.totalWorkMinutes % 60}m</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px' }}>
                    <span style={{ color: 'var(--text-muted)' }}>Payable Hours</span>
                    <strong style={{ color: '#16a34a' }}>{Math.floor(selectedDay.attendance.payableMinutes / 60)}h {selectedDay.attendance.payableMinutes % 60}m</strong>
                  </div>
                </div>
              </div>
            ) : (
              <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-muted)', lineHeight: 1.5 }}>
                {selectedDay.holiday
                  ? `Company holiday on account of ${selectedDay.holiday.name}. No attendance punch required.`
                  : selectedDay.isWeekend
                  ? 'Scheduled weekly off (Sunday).'
                  : selectedDay.dateStr <= todayStr
                  ? 'No punch records found for this workday. If you worked on this day, submit an attendance regularization request.'
                  : 'Future working date.'}
              </p>
            )}

            {/* Quick Actions */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '8px' }}>
              {(selectedDay.status === 'absent' || selectedDay.status === 'late' || selectedDay.status === 'half_day' || !selectedDay.attendance?.lastPunchOut) && selectedDay.dateStr <= todayStr && (
                <button
                  type="button"
                  className="button button-primary"
                  onClick={() => onRegularize?.(selectedDay.dateStr)}
                  style={{ width: '100%', justifyContent: 'center' }}
                >
                  <FileEdit size={15} /> Regularize Attendance
                </button>
              )}

              {selectedDay.attendance && onInspect && (
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => onInspect(selectedDay.attendance!.employeeId || activeEmployeeId || session?.user.employeeId || '', selectedDay.dateStr)}
                  style={{ width: '100%', justifyContent: 'center' }}
                >
                  <Eye size={15} /> Detailed Audit Trail & GPS Map
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
