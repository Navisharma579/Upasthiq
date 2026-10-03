import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Session } from '@upasthiq/contracts';
import { buildApp } from './app.js';
import { createSeedStore, DEMO_PASSWORD, DEMO_COMPANY_ID } from './seed.js';

describe('Kiosk Attendance Mode (Front-Desk Punch Terminal)', () => {
  let app: FastifyInstance;
  let ownerSession: Session;
  let employeeCode: string;

  beforeAll(async () => {
    const store = await createSeedStore();
    app = await buildApp({
      store,
      demoMode: true,
      webOrigin: 'https://upasthiq.example.test',
      mfaEncryptionKey: 'b'.repeat(64),
    });
    await app.ready();

    // Log in as owner/admin (acting as the authenticated kiosk terminal session)
    const ownerRes = await app.inject({
      method: 'POST',
      url: '/v1/auth/login',
      payload: { email: 'owner@demo.upasthiq.test', password: DEMO_PASSWORD, client: 'mobile' },
    });
    expect(ownerRes.statusCode).toBe(200);
    ownerSession = ownerRes.json();

    // Find an active employee code and ensure clean clocked_out starting state
    await store.transaction((s) => {
      const emp = s.employees.find(e => e.companyId === DEMO_COMPANY_ID && e.status === 'active')!;
      employeeCode = emp.employeeCode;
      s.workSessions = s.workSessions.filter(ws => ws.employeeId !== emp.id);
    });
  });

  afterAll(async () => {
    await app.close();
  });

  const authHeaders = () => ({
    authorization: `Bearer ${ownerSession.token}`,
  });

  it('records communal punch-in via employee code and selfie image', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/v1/attendance/kiosk-punch',
      headers: authHeaders(),
      payload: {
        employeeCode,
        selfieImage: 'data:image/jpeg;base64,sampleKioskSelfieCapture',
        note: 'Reception Tablet Terminal 1',
      },
    });

    expect(res.statusCode).toBe(201);
    const body = res.json();
    expect(body.ok).toBe(true);
    expect(body.action).toBe('PUNCH_IN');
    expect(body.employee.employeeCode).toBe(employeeCode);
    expect(body.punch.source).toBe('KIOSK');
    expect(body.punch.selfieImage).toContain('sampleKioskSelfieCapture');
    expect(body.message).toContain('Welcome');
  });

  it('automatically clocks out the employee on subsequent punch at kiosk', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/v1/attendance/kiosk-punch',
      headers: authHeaders(),
      payload: {
        employeeCode,
        selfieImage: 'data:image/jpeg;base64,sampleKioskOutSelfieCapture',
      },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.ok).toBe(true);
    expect(body.action).toBe('PUNCH_OUT');
    expect(body.employee.employeeCode).toBe(employeeCode);
    expect(body.punch.source).toBe('KIOSK');
    expect(body.session.status).toBe('completed');
    expect(body.message).toContain('Goodbye');
  });

  it('rejects punch for invalid or non-existent employee codes', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/v1/attendance/kiosk-punch',
      headers: authHeaders(),
      payload: {
        employeeCode: 'INVALID-999999',
      },
    });

    expect(res.statusCode).toBe(404);
    const body = res.json();
    expect(body.code).toBe('EMPLOYEE_NOT_FOUND');
  });
});
