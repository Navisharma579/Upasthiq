import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from './app.js';
import { createSeedStore, DEMO_COMPANY_ID } from './seed.js';

describe('Biometric Attendance Integration (Face & Fingerprint Devices)', () => {
  let app: FastifyInstance;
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

    // Pick active employee and reset session state
    await store.transaction((s) => {
      const emp = s.employees.find(e => e.companyId === DEMO_COMPANY_ID && e.status === 'active')!;
      employeeCode = emp.employeeCode;
      s.workSessions = s.workSessions.filter(ws => ws.employeeId !== emp.id);
      s.punches = s.punches.filter(p => p.employeeId !== emp.id);
    });
  });

  afterAll(async () => {
    await app.close();
  });

  it('records punch-in via FACE biometric machine recognition', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/v1/attendance/biometric-punch',
      payload: {
        employeeCode,
        verificationType: 'FACE',
        deviceId: 'ZK-UFACE-800',
        deviceName: 'Main Reception Face Scanner',
        punchType: 'auto',
      },
    });

    expect(res.statusCode).toBe(201);
    const body = res.json();
    expect(body.ok).toBe(true);
    expect(body.action).toBe('PUNCH_IN');
    expect(body.verificationType).toBe('FACE');
    expect(body.employee.employeeCode).toBe(employeeCode);
    expect(body.punch.source).toBe('BIOMETRIC');
    expect(body.message).toContain('FACE');
  });

  it('gracefully handles anti-bounce repeat scan within 45 seconds', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/v1/attendance/biometric-punch',
      payload: {
        employeeCode,
        verificationType: 'FACE',
        deviceId: 'ZK-UFACE-800',
        punchType: 'auto',
      },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.ok).toBe(true);
    expect(body.duplicateIgnored).toBe(true);
    expect(body.action).toBe('PUNCH_IN');
    expect(body.message).toContain('Anti-bounce protection');
  });

  it('records punch-out via FINGERPRINT scan after elapsed time', async () => {
    // Simulate punch-out with timestamp 2 minutes later
    const futureTime = new Date(Date.now() + 120 * 1000).toISOString();
    const res = await app.inject({
      method: 'POST',
      url: '/v1/attendance/biometric-punch',
      payload: {
        employeeCode,
        verificationType: 'FINGERPRINT',
        deviceId: 'ESSL-K90-PRO',
        timestamp: futureTime,
        punchType: 'auto',
      },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.ok).toBe(true);
    expect(body.action).toBe('PUNCH_OUT');
    expect(body.verificationType).toBe('FINGERPRINT');
    expect(body.employee.employeeCode).toBe(employeeCode);
    expect(body.punch.source).toBe('BIOMETRIC');
    expect(body.session.status).toBe('completed');
    expect(body.message).toContain('FINGERPRINT');
  });

  it('accepts batch punches from offline device synchronization', async () => {
    const batchRes = await app.inject({
      method: 'POST',
      url: '/v1/attendance/biometric-batch',
      payload: {
        deviceId: 'OFFLINE_SYNC_AGENT_1',
        punches: [
          {
            employeeCode,
            verificationType: 'FACE',
            timestamp: new Date(Date.now() + 300 * 1000).toISOString(),
            punchType: 'in',
          },
        ],
      },
    });

    expect(batchRes.statusCode).toBe(200);
    const batchBody = batchRes.json();
    expect(batchBody.ok).toBe(true);
    expect(batchBody.total).toBe(1);
    expect(batchBody.results[0].action).toBe('PUNCH_IN');
  });

  it('rejects punches for unknown employee codes', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/v1/attendance/biometric-punch',
      payload: {
        employeeCode: 'NON_EXISTENT_9999',
        verificationType: 'FACE',
      },
    });

    expect(res.statusCode).toBe(404);
    const body = res.json();
    expect(body.code).toBe('EMPLOYEE_NOT_FOUND');
  });
});
