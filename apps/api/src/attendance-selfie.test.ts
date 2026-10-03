import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Session } from '@upasthiq/contracts';
import { buildApp } from './app.js';
import { createSeedStore, DEMO_PASSWORD, DEMO_COMPANY_ID } from './seed.js';

describe('Selfie / Camera Attendance Verification (Task 3)', () => {
  let app: FastifyInstance;
  let employeeSession: Session;
  let ownerSession: Session;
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

    // Grab employee user email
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

    const login = async (userEmail: string) =>
      app.inject({
        method: 'POST',
        url: '/v1/auth/login',
        payload: { email: userEmail, password: DEMO_PASSWORD, client: 'mobile' },
      });

    const empRes = await login(email);
    expect(empRes.statusCode).toBe(200);
    employeeSession = empRes.json();

    const ownerRes = await login('owner@demo.upasthiq.test');
    expect(ownerRes.statusCode).toBe(200);
    ownerSession = ownerRes.json();
  });

  afterAll(async () => {
    await app.close();
  });

  const empHeaders = () => ({ authorization: `Bearer ${employeeSession.token}` });

  it('records selfieImage on punch-in and punch-out and surfaces it in attendance history', async () => {
    const selfieData = 'data:image/jpeg;base64,mock_photo_verification_base64_data_for_punch';

    // 1. Punch In with selfie image
    const punchInRes = await app.inject({
      method: 'POST',
      url: '/v1/attendance/punch-in',
      headers: empHeaders(),
      payload: {
        workMode: 'remote',
        client: 'mobile',
        selfieImage: selfieData,
        idempotencyKey: `punch-in-${Date.now()}`,
      },
    });

    expect(punchInRes.statusCode).toBe(201);
    const inPunch = punchInRes.json().punch;
    expect(inPunch.type).toBe('punch_in');
    expect(inPunch.selfieImage).toBe(selfieData);

    // 2. Punch Out with selfie image
    const punchOutRes = await app.inject({
      method: 'POST',
      url: '/v1/attendance/punch-out',
      headers: empHeaders(),
      payload: {
        workMode: 'remote',
        client: 'mobile',
        selfieImage: selfieData,
        idempotencyKey: `punch-out-${Date.now()}`,
      },
    });

    expect(punchOutRes.statusCode).toBe(201);
    const outPunch = punchOutRes.json().punch;
    expect(outPunch.type).toBe('punch_out');
    expect(outPunch.selfieImage).toBe(selfieData);

    // 3. Verify detail endpoint surfaces the selfieImage
    const today = new Date().toISOString().slice(0, 10);
    const detailRes = await app.inject({
      method: 'GET',
      url: `/v1/attendance/detail/${inPunch.employeeId}/${today}`,
      headers: empHeaders(),
    });

    expect(detailRes.statusCode).toBe(200);
    const detail = detailRes.json();
    expect(detail.punchIn?.selfieImage).toBe(selfieData);
    expect(detail.punchOut?.selfieImage).toBe(selfieData);
  });

  it('enforces selfieRequired check when policy mandates photo verification', async () => {
    // Enable selfieRequired on company policy
    await storeRef.transaction((state: any) => {
      const policy = state.attendancePolicies.find((p: any) => p.companyId === DEMO_COMPANY_ID && p.active);
      if (policy) policy.selfieRequired = true;
    });

    // Attempt punch in without selfie -> should be rejected with 400 SELFIE_REQUIRED
    const rejectRes = await app.inject({
      method: 'POST',
      url: '/v1/attendance/punch-in',
      headers: empHeaders(),
      payload: {
        workMode: 'remote',
        client: 'mobile',
        idempotencyKey: `punch-fail-${Date.now()}`,
      },
    });

    expect(rejectRes.statusCode).toBe(400);
    expect(rejectRes.json().code).toBe('SELFIE_REQUIRED');
    expect(rejectRes.json().message).toContain('selfie photo verification is required');

    // Attempt punch in WITH selfie -> should succeed
    const validSelfie = 'data:image/jpeg;base64,valid_selfie_captured';
    const acceptRes = await app.inject({
      method: 'POST',
      url: '/v1/attendance/punch-in',
      headers: empHeaders(),
      payload: {
        workMode: 'remote',
        client: 'mobile',
        selfieImage: validSelfie,
        idempotencyKey: `punch-pass-${Date.now()}`,
      },
    });

    expect(acceptRes.statusCode).toBe(201);
    expect(acceptRes.json().punch.selfieImage).toBe(validSelfie);

    // Punch out to leave state clean
    await app.inject({
      method: 'POST',
      url: '/v1/attendance/punch-out',
      headers: empHeaders(),
      payload: {
        workMode: 'remote',
        client: 'mobile',
        selfieImage: validSelfie,
        idempotencyKey: `punch-clean-${Date.now()}`,
      },
    });

    // Reset policy for cleanliness
    await storeRef.transaction((state: any) => {
      const policy = state.attendancePolicies.find((p: any) => p.companyId === DEMO_COMPANY_ID && p.active);
      if (policy) policy.selfieRequired = false;
    });
  });
});
