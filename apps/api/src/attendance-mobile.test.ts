import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from './app.js';
import { createSeedStore, DEMO_COMPANY_ID, DEMO_PASSWORD } from './seed.js';

describe('mobile attendance workdays', () => {
  let app: FastifyInstance;
  afterEach(async () => { await app?.close(); });
  async function setup(time: string) {
    let current = Date.parse(time);
    const store = await createSeedStore();
    const email = await store.transaction(s => {
      s.punches = []; s.workSessions = []; s.breakSessions = []; s.dailyAttendance = [];
      const membership = s.memberships.find(m => m.role === 'employee' && m.companyId === DEMO_COMPANY_ID && s.employees.some(e => e.id === m.employeeId && e.status === 'active'))!;
      return s.users.find(u => u.id === membership.userId)!.email;
    });
    app = await buildApp({ store, demoMode: true, clock: () => current, mfaEncryptionKey: 'a'.repeat(64) });
    const login = await app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email, password: DEMO_PASSWORD, client: 'mobile' } });
    expect(login.statusCode).toBe(200);
    const headers = { authorization: `Bearer ${login.json().token}` };
    return {
      reauthenticate: async () => {
        const renewed = await app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email, password: DEMO_PASSWORD, client: 'mobile' } });
        expect(renewed.statusCode).toBe(200); headers.authorization = `Bearer ${renewed.json().token}`;
      },
      setTime: (value: string) => { current = Date.parse(value); },
      get: (path: string) => app.inject({ url: `/v1${path}`, headers }),
      post: (path: string, key: string) => app.inject({ method: 'POST', url: `/v1/attendance/${path}`, headers, payload: { client: 'mobile', idempotencyKey: key, ...(path.startsWith('punch') ? { workMode: 'remote' } : {}) } }),
    };
  }
  it('keeps overnight work and breaks on their starting workday with safe retries', async () => {
    const t = await setup('2026-10-01T16:30:00Z');
    expect((await t.post('punch-in', 'night-in-0001')).statusCode).toBe(201);
    t.setTime('2026-10-01T18:20:00Z');
    expect((await t.post('break/start', 'night-break-0001')).statusCode).toBe(201);
    t.setTime('2026-10-01T18:40:00Z');
    expect((await t.get('/attendance/live')).json().state).toBe('on_break');
    expect((await t.post('break/end', 'night-end-0001')).statusCode).toBe(201);
    t.setTime('2026-10-02T00:30:00Z');
    await t.reauthenticate();
    const out = await t.post('punch-out', 'night-out-0001'); expect(out.statusCode).toBe(201);
    const repeat = await t.post('punch-out', 'night-out-0001'); expect(repeat.json().punch.id).toBe(out.json().punch.id);
    expect((await t.post('punch-in', 'night-out-0001')).statusCode).toBe(409);
    const history = (await t.get('/attendance/history?from=2026-10-01&to=2026-10-01')).json();
    expect(history.total).toBe(1); expect(history.items[0].totalWorkMinutes).toBe(460); expect(history.items[0].breakMinutes).toBe(20);
    expect(history.summary.workedMinutes).toBe(460);
    const detail = (await t.get(`/attendance/detail/${history.items[0].employeeId}/2026-10-01`)).json();
    expect(detail.workSessions).toHaveLength(1); expect(detail.breakSessions).toHaveLength(1); expect(detail.punchOut.timestamp).toBe('2026-10-02T00:30:00.000Z');
  });
  it('uses local shift grace time and filters status before totals', async () => {
    const t = await setup('2026-10-01T03:35:00Z');
    expect((await t.post('punch-in', 'morning-in-0001')).statusCode).toBe(201);
    const workspace = (await t.get('/me/workspace')).json();
    expect(workspace.live.state).toBe('clocked_in'); expect(workspace.employee.id).toBeTruthy();
    const present = (await t.get('/attendance/history?status=present')).json();
    expect(present.total).toBe(1); expect(present.summary.days).toBe(1);
    expect((await t.get('/attendance/history?status=late')).json().total).toBe(0);
    expect((await t.get('/attendance/history?from=2026-10-02&to=2026-10-01')).statusCode).toBe(400);
    expect((await t.get('/attendance/history?employeeId=other')).statusCode).toBe(403);
  });
});
