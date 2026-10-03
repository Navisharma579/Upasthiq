import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Session, WorkSession } from '@upasthiq/contracts';
import { randomUUID } from 'node:crypto';
import { buildApp } from './app.js';
import { createSeedStore, DEMO_PASSWORD, DEMO_COMPANY_ID } from './seed.js';
import { autoCloseForgottenWorkSessions, creditMonthlyLeaveAccrual } from './services/scheduler.js';

describe('Automated Cron & Background Schedulers (Task 5)', () => {
  let app: FastifyInstance;
  let ownerSession: Session;
  let employeeSession: Session;
  let storeRef: any;

  beforeAll(async () => {
    const store = await createSeedStore();
    storeRef = store;
    app = await buildApp({
      store,
      demoMode: true,
      webOrigin: 'https://upasthiq.example.test',
      mfaEncryptionKey: 'b'.repeat(64),
    });
    await app.ready();

    const login = async (userEmail: string) =>
      app.inject({
        method: 'POST',
        url: '/v1/auth/login',
        payload: { email: userEmail, password: DEMO_PASSWORD, client: 'mobile' },
      });

    const ownerRes = await login('owner@demo.upasthiq.test');
    expect(ownerRes.statusCode).toBe(200);
    ownerSession = ownerRes.json();

    const email = await store.read((s) => {
      const membership = s.memberships.find(
        (m) =>
          m.role === 'employee' &&
          m.companyId === DEMO_COMPANY_ID &&
          m.active &&
          s.employees.some((e) => e.id === m.employeeId && e.status === 'active')
      )!;
      return s.users.find((u) => u.id === membership.userId)!.email;
    });

    const empRes = await login(email);
    expect(empRes.statusCode).toBe(200);
    employeeSession = empRes.json();
  });

  afterAll(async () => {
    await app.close();
  });

  const ownerHeaders = () => ({ authorization: `Bearer ${ownerSession.token}` });
  const empHeaders = () => ({ authorization: `Bearer ${employeeSession.token}` });

  it('auto-closes forgotten active sessions older than 14 hours', async () => {
    const employeeId = employeeSession.user.employeeId!;
    const sixteenHoursAgo = new Date(Date.now() - 16 * 60 * 60 * 1000).toISOString();
    const sessionDate = sixteenHoursAgo.slice(0, 10);

    // 1. Manually insert an active work session from 16 hours ago
    const forgottenSession: WorkSession = {
      id: randomUUID(),
      companyId: DEMO_COMPANY_ID,
      employeeId,
      date: sessionDate,
      workMode: 'office',
      punchInEventId: randomUUID(),
      inTime: sixteenHoursAgo,
      totalElapsedSeconds: 0,
      paidBreakSeconds: 0,
      unpaidBreakSeconds: 0,
      payableMinutes: 0,
      status: 'active',
      createdAt: sixteenHoursAgo,
      updatedAt: sixteenHoursAgo,
    };

    await storeRef.transaction((state: any) => {
      state.workSessions.push(forgottenSession);
    });

    // 2. Run auto-close scheduler
    const res = await storeRef.transaction((state: any) => {
      return autoCloseForgottenWorkSessions(state, {
        currentTime: new Date().toISOString(),
        maxOpenHours: 14,
      });
    });

    expect(res.closedSessions).toBeGreaterThanOrEqual(1);
    expect(res.punchOutsCreated).toBeGreaterThanOrEqual(1);

    // 3. Verify session was closed and punch out was created
    await storeRef.read((state: any) => {
      const updated = state.workSessions.find((ws: any) => ws.id === forgottenSession.id);
      expect(updated.status).toBe('completed');
      expect(updated.outTime).toBeDefined();

      const punchOut = state.punches.find((p: any) => p.workSessionId === forgottenSession.id && p.type === 'punch_out');
      expect(punchOut).toBeDefined();
      expect(punchOut.source).toBe('SYSTEM');
      expect(punchOut.status).toBe('FLAGGED_REVIEW');
    });
  });

  it('credits monthly leave accrual without duplicating across repeated runs', async () => {
    const targetMonth = '2026-11';

    // 1. First run: credits leave to all active employees
    const firstRun = await storeRef.transaction((state: any) => {
      return creditMonthlyLeaveAccrual(state, {
        targetMonth,
        currentTime: `${targetMonth}-01T00:00:00.000Z`,
      });
    });

    expect(firstRun.creditedEmployees).toBeGreaterThan(0);
    expect(firstRun.totalDays).toBeGreaterThan(0);

    // 2. Second run: idempotency check - should NOT credit anything again
    const secondRun = await storeRef.transaction((state: any) => {
      return creditMonthlyLeaveAccrual(state, {
        targetMonth,
        currentTime: `${targetMonth}-01T00:00:00.000Z`,
      });
    });

    expect(secondRun.creditedEmployees).toBe(0);
    expect(secondRun.totalDays).toBe(0);
  });

  it('runs cron sweep via POST /v1/admin/cron/run with admin token or cron secret header', async () => {
    // 1. Admin authenticated run
    const adminRun = await app.inject({
      method: 'POST',
      url: '/v1/admin/cron/run',
      headers: ownerHeaders(),
      payload: {
        targetMonth: '2026-12',
      },
    });
    expect(adminRun.statusCode).toBe(200);
    expect(adminRun.json().ok).toBe(true);
    expect(adminRun.json().summary).toBeDefined();

    // 2. External automated runner with x-cron-key
    const cronKeyRun = await app.inject({
      method: 'POST',
      url: '/v1/admin/cron/run',
      headers: {
        'x-cron-key': 'upasthiq-cron-demo-secret',
      },
      payload: {},
    });
    expect(cronKeyRun.statusCode).toBe(200);
    expect(cronKeyRun.json().ok).toBe(true);

    // 3. Regular employee without cron secret should be blocked (403)
    const empBlocked = await app.inject({
      method: 'POST',
      url: '/v1/admin/cron/run',
      headers: empHeaders(),
      payload: {},
    });
    expect(empBlocked.statusCode).toBe(403);
  });
});
