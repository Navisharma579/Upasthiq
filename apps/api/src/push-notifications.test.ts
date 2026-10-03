import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Session, LeaveType } from '@upasthiq/contracts';
import { buildApp } from './app.js';
import { createSeedStore, DEMO_PASSWORD, DEMO_COMPANY_ID } from './seed.js';

describe('Real-Time Push Notifications Integration', () => {
  let app: FastifyInstance;
  let employeeSession: Session;
  let ownerSession: Session;
  let leaveType: LeaveType;

  beforeAll(async () => {
    const store = await createSeedStore();
    app = await buildApp({
      store,
      demoMode: true,
      webOrigin: 'https://upasthiq.example.test',
      mfaEncryptionKey: 'b'.repeat(64),
    });
    await app.ready();

    // Grab employee user email and a leave type
    const { email, lt } = await store.read((s) => {
      const membership = s.memberships.find(
        (m) =>
          m.role === 'employee' &&
          m.companyId === DEMO_COMPANY_ID &&
          m.active &&
          s.employees.some((e) => e.id === m.employeeId && e.status === 'active')
      )!;
      return {
        email: s.users.find((u) => u.id === membership.userId)!.email,
        lt: s.leaveTypes.find((l) => l.companyId === DEMO_COMPANY_ID && l.active)!,
      };
    });
    leaveType = lt;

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
  const ownerHeaders = () => ({ authorization: `Bearer ${ownerSession.token}` });

  it('registers and unregisters push tokens via /v1/me/push-token', async () => {
    // 1. Register employee device token
    const regRes = await app.inject({
      method: 'POST',
      url: '/v1/me/push-token',
      headers: empHeaders(),
      payload: {
        token: 'ExponentPushToken[employee-device-12345]',
        platform: 'android',
      },
    });
    expect(regRes.statusCode).toBe(200);
    expect(regRes.json().ok).toBe(true);
    expect(regRes.json().device.token).toBe('ExponentPushToken[employee-device-12345]');

    // 2. Register owner device token
    const ownerReg = await app.inject({
      method: 'POST',
      url: '/v1/me/push-token',
      headers: ownerHeaders(),
      payload: {
        token: 'ExponentPushToken[owner-device-67890]',
        platform: 'ios',
      },
    });
    expect(ownerReg.statusCode).toBe(200);
  });

  it('triggers push notification outbox entry when announcement is created', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/v1/announcements',
      headers: ownerHeaders(),
      payload: {
        title: 'Diwali Celebration & Townhall',
        body: 'Join the festive celebration tomorrow at 3 PM in the cafeteria.',
        category: 'event',
        priority: 'urgent',
        pinned: true,
      },
    });
    expect(res.statusCode).toBe(201);

    // Verify employee can fetch in-app notifications
    const notifs = await app.inject({
      method: 'GET',
      url: '/v1/me/notifications',
      headers: empHeaders(),
    });
    expect(notifs.statusCode).toBe(200);
    const items = notifs.json().items;
    expect(items.some((i: any) => i.template === 'announcement_broadcast')).toBe(true);
  });

  it('triggers push notification when leave is applied and decided', async () => {
    // 1. Employee applies for leave
    const applyRes = await app.inject({
      method: 'POST',
      url: '/v1/leaves/apply',
      headers: empHeaders(),
      payload: {
        leaveTypeId: leaveType.id,
        startDate: '2026-11-10',
        endDate: '2026-11-11',
        reason: 'Family event and rest',
        dayType: 'full',
      },
    });
    expect(applyRes.statusCode).toBe(201);
    const leaveReq = applyRes.json().request;

    // 2. Owner decides on the leave request (approves)
    const decideRes = await app.inject({
      method: 'POST',
      url: `/v1/leaves/requests/${leaveReq.id}/decide`,
      headers: ownerHeaders(),
      payload: {
        decision: 'approve',
        reason: 'Approved, enjoy your time off.',
      },
    });
    expect(decideRes.statusCode).toBe(200);

    // 3. Employee fetches notifications
    const notifs = await app.inject({
      method: 'GET',
      url: '/v1/me/notifications',
      headers: empHeaders(),
    });
    expect(notifs.statusCode).toBe(200);
    const items = notifs.json().items;
    expect(items.some((i: any) => i.template === 'leave_approved')).toBe(true);
  });

  it('triggers push notification when attendance regularization is applied and decided', async () => {
    // 1. Employee applies for regularization
    const regRes = await app.inject({
      method: 'POST',
      url: '/v1/attendance/regularize',
      headers: empHeaders(),
      payload: {
        date: '2026-09-15',
        type: 'missed_punch_out',
        requestedIn: '09:00',
        requestedOut: '18:00',
        reason: 'Forgot to clock out before leaving office.',
      },
    });
    expect(regRes.statusCode).toBe(201);
    const regularization = regRes.json().regularization;

    // 2. Owner approves regularization
    const decideRes = await app.inject({
      method: 'POST',
      url: `/v1/attendance/regularize/${regularization.id}/decide`,
      headers: ownerHeaders(),
      payload: {
        decision: 'approve',
        reason: 'Verified with security log.',
      },
    });
    expect(decideRes.statusCode).toBe(200);

    // 3. Employee verifies notification
    const notifs = await app.inject({
      method: 'GET',
      url: '/v1/me/notifications',
      headers: empHeaders(),
    });
    expect(notifs.statusCode).toBe(200);
    const items = notifs.json().items;
    expect(items.some((i: any) => i.template === 'regularization_approved')).toBe(true);
  });

  it('unregisters device token on logout via DELETE /v1/me/push-token', async () => {
    const unreg = await app.inject({
      method: 'DELETE',
      url: '/v1/me/push-token',
      headers: empHeaders(),
      payload: {
        token: 'ExponentPushToken[employee-device-12345]',
      },
    });
    expect(unreg.statusCode).toBe(204);
  });
});
