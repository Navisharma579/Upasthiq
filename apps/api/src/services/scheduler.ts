import { randomUUID } from 'node:crypto';
import type { PunchEvent, LeaveLedgerEntry, WorkSession, DailyAttendance } from '@upasthiq/contracts';
import type { State } from '../store.js';

export interface SchedulerOptions {
  currentTime?: string;
  targetMonth?: string; // YYYY-MM
  maxOpenHours?: number; // default 14 hours
}

export interface SchedulerRunResult {
  autoClosedSessions: number;
  punchOutsCreated: number;
  leaveAccrualsCredited: number;
  accrualTotalDays: number;
}

/**
 * Detects forgotten punches (sessions still active beyond threshold) and automatically caps & closes them.
 */
export function autoCloseForgottenWorkSessions(
  state: State,
  options?: SchedulerOptions
): { closedSessions: number; punchOutsCreated: number } {
  const currentTime = options?.currentTime || new Date().toISOString();
  const nowMs = Date.parse(currentTime);
  const maxHours = options?.maxOpenHours || 14;
  const thresholdMs = maxHours * 60 * 60 * 1000;

  let closedSessions = 0;
  let punchOutsCreated = 0;

  const activeSessions = (state.workSessions || []).filter((ws) => ws.status === 'active');

  for (const session of activeSessions) {
    const inMs = Date.parse(session.inTime);
    if (!Number.isFinite(inMs)) continue;

    // Check if session has exceeded open hours threshold
    if (nowMs - inMs >= thresholdMs) {
      // Cap at 9 hours after punch in (or standard 8 hour workday)
      const cappedOutMs = inMs + 9 * 60 * 60 * 1000;
      const cappedOutTime = new Date(cappedOutMs).toISOString();

      const punchOutEvent: PunchEvent = {
        id: randomUUID(),
        companyId: session.companyId,
        employeeId: session.employeeId,
        workSessionId: session.id,
        shiftId: session.shiftId,
        type: 'punch_out',
        timestamp: cappedOutTime,
        timezone: 'Asia/Kolkata',
        workMode: session.workMode,
        source: 'SYSTEM',
        status: 'FLAGGED_REVIEW',
        client: 'web',
        receiptToken: `PUNCH-AUTOCLOSED-${randomUUID()}`,
      };

      state.punches = state.punches || [];
      state.punches.push(punchOutEvent);
      punchOutsCreated++;

      session.punchOutEventId = punchOutEvent.id;
      session.outTime = cappedOutTime;
      session.status = 'completed';
      session.totalElapsedSeconds = 9 * 3600;
      session.payableMinutes = 9 * 60;
      session.updatedAt = currentTime;
      closedSessions++;

      // Update daily attendance record if exists, or append
      state.dailyAttendance = state.dailyAttendance || [];
      const daily = state.dailyAttendance.find(
        (d) =>
          d.companyId === session.companyId &&
          d.employeeId === session.employeeId &&
          d.date === session.date
      );

      if (daily) {
        daily.lastPunchOut = cappedOutTime;
        daily.totalWorkMinutes = Math.max(daily.totalWorkMinutes, 9 * 60);
        daily.payableMinutes = Math.max(daily.payableMinutes, 9 * 60);
      } else {
        const newDaily: DailyAttendance = {
          id: randomUUID(),
          companyId: session.companyId,
          employeeId: session.employeeId,
          date: session.date,
          shiftId: session.shiftId,
          firstPunchIn: session.inTime,
          lastPunchOut: cappedOutTime,
          totalWorkMinutes: 9 * 60,
          payableMinutes: 9 * 60,
          breakMinutes: 0,
          status: 'present',
          overtimeMinutes: 0,
        };
        state.dailyAttendance.push(newDaily);
      }

      // Record audit
      state.audit = state.audit || [];
      state.audit.push({
        id: randomUUID(),
        companyId: session.companyId,
        actorId: 'system-scheduler',
        actorName: 'System Scheduler (Cron)',
        action: 'attendance.auto_closed_missing_punchout',
        targetLabel: `Session ${session.date} auto-closed after ${maxHours}h`,
        createdAt: currentTime,
        requestId: `cron-${randomUUID()}`,
      });
    }
  }

  return { closedSessions, punchOutsCreated };
}

/**
 * Credits monthly recurring leave balance (CL, EL) to all active employees.
 * Safe against duplicate runs within the same calendar month.
 */
export function creditMonthlyLeaveAccrual(
  state: State,
  options?: SchedulerOptions
): { creditedEmployees: number; totalDays: number } {
  const currentTime = options?.currentTime || new Date().toISOString();
  const currentMonth = options?.targetMonth || currentTime.slice(0, 7); // YYYY-MM

  const activeEmployees = (state.employees || []).filter((e) => e.status === 'active');
  const activeLeaveTypes = (state.leaveTypes || []).filter((lt) => lt.active);

  let creditedEmployees = 0;
  let totalDays = 0;

  for (const emp of activeEmployees) {
    let employeeCredited = false;
    const companyLeaveTypes = activeLeaveTypes.filter((lt) => lt.companyId === emp.companyId);

    for (const lt of companyLeaveTypes) {
      // Determine accrual amount based on leave type code
      let days = 0;
      if (lt.code === 'CL') days = 1.0;
      else if (lt.code === 'EL') days = 1.5;
      else if (lt.code === 'SL') days = 1.0;
      else continue; // other leaves (e.g. paternity/maternity) are not accrued monthly

      // Guard against duplicate credit in the same month
      const alreadyCredited = (state.leaveLedger || []).some(
        (entry) =>
          entry.companyId === emp.companyId &&
          entry.employeeId === emp.id &&
          entry.leaveTypeId === lt.id &&
          entry.reason?.includes(`monthly accrual for ${currentMonth}`)
      );

      if (!alreadyCredited) {
        state.leaveLedger = state.leaveLedger || [];
        const entry: LeaveLedgerEntry = {
          id: randomUUID(),
          companyId: emp.companyId,
          employeeId: emp.id,
          leaveTypeId: lt.id,
          entryType: 'OPENING_BALANCE', // or balance credit
          days,
          reason: `Automated monthly accrual for ${currentMonth}`,
          timestamp: currentTime,
        };
        state.leaveLedger.push(entry);
        totalDays += days;
        employeeCredited = true;
      }
    }

    if (employeeCredited) {
      creditedEmployees++;
      state.audit = state.audit || [];
      state.audit.push({
        id: randomUUID(),
        companyId: emp.companyId,
        actorId: 'system-scheduler',
        actorName: 'System Scheduler (Cron)',
        action: 'leave.monthly_accrual_credited',
        targetLabel: `${emp.firstName} ${emp.lastName} (${currentMonth})`,
        createdAt: currentTime,
        requestId: `cron-${randomUUID()}`,
      });
    }
  }

  return { creditedEmployees, totalDays };
}

/**
 * Runs all background scheduler automation tasks in one sweep.
 */
export function runSchedulerTasks(
  state: State,
  options?: SchedulerOptions
): SchedulerRunResult {
  const autoCloseRes = autoCloseForgottenWorkSessions(state, options);
  const leaveAccrualRes = creditMonthlyLeaveAccrual(state, options);

  return {
    autoClosedSessions: autoCloseRes.closedSessions,
    punchOutsCreated: autoCloseRes.punchOutsCreated,
    leaveAccrualsCredited: leaveAccrualRes.creditedEmployees,
    accrualTotalDays: leaveAccrualRes.totalDays,
  };
}
