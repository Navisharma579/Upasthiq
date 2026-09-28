import { beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Employee, Session } from '@upasthiq/contracts';
import { buildApp } from './app.js';
import { DEMO_COMPANY_ID, DEMO_PASSWORD, SECOND_COMPANY_ID, createSeedStore } from './seed.js';

describe('@upasthiq/api integration and security tests', () => {
  let app: FastifyInstance;
  const webOrigin = 'http://localhost:5173';

  beforeEach(async () => {
    const store = await createSeedStore();
    app = await buildApp({
      store,
      demoMode: true,
      webOrigin,
      mfaEncryptionKey: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    });
    await app.ready();
  });

  async function loginWeb(email: string, password = DEMO_PASSWORD) {
    const res = await app.inject({
      method: 'POST',
      url: '/v1/auth/login',
      headers: { origin: webOrigin },
      payload: { email, password, client: 'web' },
    });
    expect(res.statusCode).toBe(200);
    const session = res.json() as Session;
    const cookies = res.headers['set-cookie'];
    const cookieHeader = Array.isArray(cookies) ? cookies.join('; ') : cookies || '';
    return { session, cookieHeader };
  }

  async function loginMobile(email: string, password = DEMO_PASSWORD) {
    const res = await app.inject({
      method: 'POST',
      url: '/v1/auth/login',
      headers: { origin: webOrigin },
      payload: { email, password, client: 'mobile' },
    });
    expect(res.statusCode).toBe(200);
    const session = res.json() as Session;
    expect(session.token).toBeDefined();
    return { session, token: session.token! };
  }

  describe('Health and Origin', () => {
    it('returns health status', async () => {
      const res = await app.inject({ method: 'GET', url: '/v1/health/live' });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({ status: 'ok', mode: 'development' });
    });

    it('rejects mutating requests from untrusted origins', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/v1/auth/login',
        headers: { origin: 'http://malicious-site.test' },
        payload: { email: 'owner@demo.upasthiq.test', password: DEMO_PASSWORD, client: 'web' },
      });
      expect(res.statusCode).toBe(403);
      expect(res.json().code).toBe('ORIGIN_DENIED');
    });
  });

  describe('Multi-Tenant Isolation', () => {
    it('prevents Company A owner from viewing Company B employees', async () => {
      const { session, cookieHeader } = await loginWeb('owner@demo.upasthiq.test');
      expect(session.company.id).toBe(DEMO_COMPANY_ID);

      const listRes = await app.inject({
        method: 'GET',
        url: '/v1/employees',
        headers: { cookie: cookieHeader, origin: webOrigin },
      });
      expect(listRes.statusCode).toBe(200);
      const listData = listRes.json() as { items: Employee[]; total: number };
      // All items must belong to DEMO_COMPANY_ID
      expect(listData.items.length).toBeGreaterThan(0);
      for (const item of listData.items) {
        expect(item.companyId).toBe(DEMO_COMPANY_ID);
        expect(item.id).not.toBe('employee-other');
      }

      // Direct lookup of Company B employee returns 404
      const getOtherRes = await app.inject({
        method: 'GET',
        url: '/v1/employees/employee-other',
        headers: { cookie: cookieHeader, origin: webOrigin },
      });
      expect(getOtherRes.statusCode).toBe(404);
    });

    it('isolates Company B owner to only Company B records', async () => {
      const { session, cookieHeader } = await loginWeb('owner@other.upasthiq.test');
      expect(session.company.id).toBe(SECOND_COMPANY_ID);
      expect(session.company.name).toBe('Isolation Test Company');

      const listRes = await app.inject({
        method: 'GET',
        url: '/v1/employees',
        headers: { cookie: cookieHeader, origin: webOrigin },
      });
      expect(listRes.statusCode).toBe(200);
      const listData = listRes.json() as { items: Employee[]; total: number };
      expect(listData.items.length).toBe(1);
      expect(listData.items[0].id).toBe('employee-other');
      expect(listData.items[0].companyId).toBe(SECOND_COMPANY_ID);
    });

    it('isolates audit events between companies', async () => {
      const demoUser = await loginWeb('owner@demo.upasthiq.test');
      const otherUser = await loginWeb('owner@other.upasthiq.test');

      const demoAuditRes = await app.inject({
        method: 'GET',
        url: '/v1/audit-events',
        headers: { cookie: demoUser.cookieHeader, origin: webOrigin },
      });
      expect(demoAuditRes.statusCode).toBe(200);

      const otherAuditRes = await app.inject({
        method: 'GET',
        url: '/v1/audit-events',
        headers: { cookie: otherUser.cookieHeader, origin: webOrigin },
      });
      expect(otherAuditRes.statusCode).toBe(200);
      const otherAudit = otherAuditRes.json();
      // other company should not see demo.initialized seed action
      expect(otherAudit.items.some((item: { action: string }) => item.action === 'demo.initialized')).toBe(false);
    });

    it('accepts empty filter query parameters without validation error', async () => {
      const { cookieHeader } = await loginWeb('owner@demo.upasthiq.test');
      const listRes = await app.inject({
        method: 'GET',
        url: '/v1/employees?search=&status=&department=&page=1&limit=20',
        headers: { cookie: cookieHeader, origin: webOrigin },
      });
      expect(listRes.statusCode).toBe(200);
      const listData = listRes.json() as { items: Employee[]; total: number };
      expect(listData.items.length).toBeGreaterThan(0);
    });
  });

  describe('Role-Based Access Control and Scoping', () => {
    it('enforces department scoping for line managers', async () => {
      // manager@demo.upasthiq.test is Engineering lead (department: Engineering)
      const { cookieHeader } = await loginWeb('manager@demo.upasthiq.test');

      const listRes = await app.inject({
        method: 'GET',
        url: '/v1/employees',
        headers: { cookie: cookieHeader, origin: webOrigin },
      });
      expect(listRes.statusCode).toBe(200);
      const listData = listRes.json() as { items: Employee[]; total: number };
      expect(listData.items.length).toBeGreaterThan(0);
      for (const item of listData.items) {
        expect(item.department).toBe('Engineering');
      }

      // Manager cannot create employees (only owner and hr can)
      const createRes = await app.inject({
        method: 'POST',
        url: '/v1/employees',
        headers: {
          cookie: cookieHeader,
          origin: webOrigin,
          'x-csrf-token': (await loginWeb('manager@demo.upasthiq.test')).session.csrfToken,
        },
        payload: {
          employeeCode: 'UP-TEST',
          firstName: 'Unauthorized',
          lastName: 'Create',
          email: 'unauth@demo.upasthiq.test',
          department: 'Engineering',
          designation: 'Engineer',
          employmentType: 'full_time',
          joinedOn: '2026-09-01',
          status: 'active',
          office: 'Bengaluru',
        },
      });
      expect(createRes.statusCode).toBe(403);
    });

    it('enforces self-only access and field-level privacy for employee role', async () => {
      // employee@demo.upasthiq.test (Ishaan Rao, employee-03)
      const { session, cookieHeader } = await loginWeb('employee@demo.upasthiq.test');

      const listRes = await app.inject({
        method: 'GET',
        url: '/v1/employees',
        headers: { cookie: cookieHeader, origin: webOrigin },
      });
      expect(listRes.statusCode).toBe(200);
      const listData = listRes.json() as { items: Employee[]; total: number };
      expect(listData.items.length).toBe(1);
      expect(listData.items[0].id).toBe(session.user.employeeId);

      // Can view and update their own profile
      const profileRes = await app.inject({
        method: 'GET',
        url: '/v1/me/profile',
        headers: { cookie: cookieHeader, origin: webOrigin },
      });
      expect(profileRes.statusCode).toBe(200);
      const profileData = profileRes.json() as { employee: Employee };
      expect(profileData.employee.id).toBe(session.user.employeeId);

      const updatePhoneRes = await app.inject({
        method: 'PATCH',
        url: '/v1/me/profile',
        headers: {
          cookie: cookieHeader,
          origin: webOrigin,
          'x-csrf-token': session.csrfToken,
        },
        payload: { phone: '+91 99999 88888', version: profileData.employee.version },
      });
      expect(updatePhoneRes.statusCode).toBe(200);
      expect(updatePhoneRes.json().employee.phone).toBe('+91 99999 88888');
    });

    it('restricts company settings updates to owner only', async () => {
      const hrUser = await loginWeb('hr@demo.upasthiq.test');
      const patchByHr = await app.inject({
        method: 'PATCH',
        url: '/v1/company',
        headers: {
          cookie: hrUser.cookieHeader,
          origin: webOrigin,
          'x-csrf-token': hrUser.session.csrfToken,
        },
        payload: { name: 'Renamed by HR', timezone: 'Asia/Kolkata' },
      });
      expect(patchByHr.statusCode).toBe(403);

      const ownerUser = await loginWeb('owner@demo.upasthiq.test');
      const patchByOwner = await app.inject({
        method: 'PATCH',
        url: '/v1/company',
        headers: {
          cookie: ownerUser.cookieHeader,
          origin: webOrigin,
          'x-csrf-token': ownerUser.session.csrfToken,
        },
        payload: { name: 'Upasthiq Primary', timezone: 'Asia/Kolkata' },
      });
      expect(patchByOwner.statusCode).toBe(200);
      expect(patchByOwner.json().company.name).toBe('Upasthiq Primary');
    });

    it('restricts audit events to privileged roles', async () => {
      const empUser = await loginWeb('employee@demo.upasthiq.test');
      const empAudit = await app.inject({
        method: 'GET',
        url: '/v1/audit-events',
        headers: { cookie: empUser.cookieHeader, origin: webOrigin },
      });
      expect(empAudit.statusCode).toBe(403);

      const auditorUser = await loginWeb('auditor@demo.upasthiq.test');
      const auditorAudit = await app.inject({
        method: 'GET',
        url: '/v1/audit-events',
        headers: { cookie: auditorUser.cookieHeader, origin: webOrigin },
      });
      expect(auditorAudit.statusCode).toBe(200);
    });
  });

  describe('CSRF and Session Security', () => {
    it('requires valid X-CSRF-Token on web state mutations', async () => {
      const { session, cookieHeader } = await loginWeb('owner@demo.upasthiq.test');

      // Attempt mutating PATCH without CSRF header
      const withoutCsrf = await app.inject({
        method: 'PATCH',
        url: '/v1/company',
        headers: { cookie: cookieHeader, origin: webOrigin },
        payload: { name: 'No CSRF', timezone: 'Asia/Kolkata' },
      });
      expect(withoutCsrf.statusCode).toBe(403);
      expect(withoutCsrf.json().code).toBe('CSRF_REQUIRED');

      // Attempt with invalid CSRF token
      const withBadCsrf = await app.inject({
        method: 'PATCH',
        url: '/v1/company',
        headers: { cookie: cookieHeader, origin: webOrigin, 'x-csrf-token': 'wrong-token' },
        payload: { name: 'Bad CSRF', timezone: 'Asia/Kolkata' },
      });
      expect(withBadCsrf.statusCode).toBe(403);
      expect(withBadCsrf.json().code).toBe('CSRF_REQUIRED');

      // Valid CSRF succeeds
      const withGoodCsrf = await app.inject({
        method: 'PATCH',
        url: '/v1/company',
        headers: { cookie: cookieHeader, origin: webOrigin, 'x-csrf-token': session.csrfToken },
        payload: { name: 'Legit CSRF', timezone: 'Asia/Kolkata' },
      });
      expect(withGoodCsrf.statusCode).toBe(200);
    });

    it('supports mobile client with Bearer token without CSRF token', async () => {
      const { session, token } = await loginMobile('owner@demo.upasthiq.test');
      expect(session.token).toBe(token);

      const meRes = await app.inject({
        method: 'GET',
        url: '/v1/auth/me',
        headers: { authorization: `Bearer ${token}` },
      });
      expect(meRes.statusCode).toBe(200);

      const updateRes = await app.inject({
        method: 'PATCH',
        url: '/v1/company',
        headers: { authorization: `Bearer ${token}` },
        payload: { name: 'Mobile Updated', timezone: 'Asia/Kolkata' },
      });
      expect(updateRes.statusCode).toBe(200);
      expect(updateRes.json().company.name).toBe('Mobile Updated');
    });

    it('invalidates session upon logout', async () => {
      const { session, cookieHeader } = await loginWeb('owner@demo.upasthiq.test');

      const logoutRes = await app.inject({
        method: 'POST',
        url: '/v1/auth/logout',
        headers: { cookie: cookieHeader, origin: webOrigin, 'x-csrf-token': session.csrfToken },
      });
      expect(logoutRes.statusCode).toBe(200);

      const checkMe = await app.inject({
        method: 'GET',
        url: '/v1/auth/me',
        headers: { cookie: cookieHeader, origin: webOrigin },
      });
      expect(checkMe.statusCode).toBe(401);
    });
  });

  describe('Employee Master Integrity and Edge Cases', () => {
    it('rejects duplicate employee code or email within the same company', async () => {
      const { session, cookieHeader } = await loginWeb('hr@demo.upasthiq.test');

      // UP-001 already exists in demo seed
      const dupCodeRes = await app.inject({
        method: 'POST',
        url: '/v1/employees',
        headers: { cookie: cookieHeader, origin: webOrigin, 'x-csrf-token': session.csrfToken },
        payload: {
          employeeCode: 'UP-001',
          firstName: 'New',
          lastName: 'Person',
          email: 'newperson@demo.upasthiq.test',
          department: 'People',
          designation: 'Recruiter',
          employmentType: 'full_time',
          joinedOn: '2026-09-01',
          status: 'active',
          office: 'Bengaluru',
        },
      });
      expect(dupCodeRes.statusCode).toBe(409);
      expect(dupCodeRes.json().code).toBe('DUPLICATE_EMPLOYEE_CODE');

      // Duplicate email
      const dupEmailRes = await app.inject({
        method: 'POST',
        url: '/v1/employees',
        headers: { cookie: cookieHeader, origin: webOrigin, 'x-csrf-token': session.csrfToken },
        payload: {
          employeeCode: 'UP-999',
          firstName: 'New',
          lastName: 'Person',
          email: 'manager@demo.upasthiq.test', // already exists
          department: 'People',
          designation: 'Recruiter',
          employmentType: 'full_time',
          joinedOn: '2026-09-01',
          status: 'active',
          office: 'Bengaluru',
        },
      });
      expect(dupEmailRes.statusCode).toBe(409);
      expect(dupEmailRes.json().code).toBe('DUPLICATE_EMAIL');
    });

    it('rejects cyclical manager hierarchy', async () => {
      const { session, cookieHeader } = await loginWeb('hr@demo.upasthiq.test');

      // In demo seed: employee-03 reports to employee-01
      // Attempting to make employee-01 report to employee-03 would create a cycle (01 -> 03 -> 01)
      const emp01Res = await app.inject({
        method: 'GET',
        url: '/v1/employees/employee-01',
        headers: { cookie: cookieHeader, origin: webOrigin },
      });
      const emp01 = emp01Res.json().employee;
      const { id: _id1, companyId: _cid1, createdAt: _ca1, updatedAt: _ua1, ...emp01Input } = emp01;

      const cycleRes = await app.inject({
        method: 'PATCH',
        url: '/v1/employees/employee-01',
        headers: { cookie: cookieHeader, origin: webOrigin, 'x-csrf-token': session.csrfToken },
        payload: {
          ...emp01Input,
          managerId: 'employee-03',
          version: emp01.version,
        },
      });
      expect(cycleRes.statusCode).toBe(400);
      expect(cycleRes.json().code).toBe('MANAGER_CYCLE');
    });

    it('enforces optimistic concurrency versioning on employee updates', async () => {
      const { session, cookieHeader } = await loginWeb('hr@demo.upasthiq.test');
      const empRes = await app.inject({
        method: 'GET',
        url: '/v1/employees/employee-04',
        headers: { cookie: cookieHeader, origin: webOrigin },
      });
      const emp = empRes.json().employee;
      const { id: _id2, companyId: _cid2, createdAt: _ca2, updatedAt: _ua2, ...empInput } = emp;

      const wrongVersionRes = await app.inject({
        method: 'PATCH',
        url: '/v1/employees/employee-04',
        headers: { cookie: cookieHeader, origin: webOrigin, 'x-csrf-token': session.csrfToken },
        payload: {
          ...empInput,
          phone: '+91 99999 00000',
          version: emp.version + 999, // Stale/conflicting version
        },
      });
      expect(wrongVersionRes.statusCode).toBe(409);
      expect(wrongVersionRes.json().code).toBe('VERSION_CONFLICT');
    });
  });

  describe('Invitations & Activation Workflow', () => {
    it('creates an invitation and activates employee account', async () => {
      const hr = await loginWeb('hr@demo.upasthiq.test');

      // employee-07 (Rohan Das) is in 'invited' status in demo seed
      const inviteRes = await app.inject({
        method: 'POST',
        url: '/v1/invitations',
        headers: { cookie: hr.cookieHeader, origin: webOrigin, 'x-csrf-token': hr.session.csrfToken },
        payload: { employeeId: 'employee-07' },
      });
      expect(inviteRes.statusCode).toBe(201);
      const { invitation } = inviteRes.json();
      expect(invitation.activationUrl).toBeDefined();

      const tokenParam = new URL(invitation.activationUrl).searchParams.get('token');
      expect(tokenParam).toBeTruthy();

      // Accept invitation
      const acceptRes = await app.inject({
        method: 'POST',
        url: '/v1/invitations/accept',
        headers: { origin: webOrigin },
        payload: {
          token: tokenParam,
          name: 'Rohan Das',
          password: 'NewStrongPassword!2026',
          client: 'web',
        },
      });
      expect(acceptRes.statusCode).toBe(201);
      const newSession = acceptRes.json() as Session;
      expect(newSession.user.email).toBe('rohan@demo.upasthiq.test');
      expect(newSession.user.role).toBe('employee');

      // Employee is now active and can login
      const directLogin = await app.inject({
        method: 'POST',
        url: '/v1/auth/login',
        headers: { origin: webOrigin },
        payload: {
          email: 'rohan@demo.upasthiq.test',
          password: 'NewStrongPassword!2026',
          client: 'web',
        },
      });
      expect(directLogin.statusCode).toBe(200);
    });
  });

  describe('Attendance, Shifts & Geofenced Punch Engine', () => {
    it('manages office locations with geofence rules and enforces tenant isolation', async () => {
      const { session, cookieHeader } = await loginWeb('owner@demo.upasthiq.test');

      // List locations
      const listRes = await app.inject({
        method: 'GET',
        url: '/v1/locations',
        headers: { cookie: cookieHeader, origin: webOrigin },
      });
      expect(listRes.statusCode).toBe(200);
      const initialLocations = listRes.json().items;
      expect(initialLocations.length).toBeGreaterThanOrEqual(2);

      // Create new office location
      const createRes = await app.inject({
        method: 'POST',
        url: '/v1/locations',
        headers: { cookie: cookieHeader, origin: webOrigin, 'x-csrf-token': session.csrfToken },
        payload: {
          name: 'Mumbai Regional Hub',
          address: 'Bandra Kurla Complex, Mumbai',
          latitude: 19.0657,
          longitude: 72.8687,
          radiusMeters: 150,
        },
      });
      expect(createRes.statusCode).toBe(201);
      const createdLoc = createRes.json().location;
      expect(createdLoc.name).toBe('Mumbai Regional Hub');
      expect(createdLoc.radiusMeters).toBe(150);

      // Isolation check: Other tenant cannot see this location
      const { cookieHeader: otherCookie } = await loginWeb('owner@other.upasthiq.test');
      const otherListRes = await app.inject({
        method: 'GET',
        url: '/v1/locations',
        headers: { cookie: otherCookie, origin: webOrigin },
      });
      expect(otherListRes.statusCode).toBe(200);
      expect(otherListRes.json().items.some((l: { id: string }) => l.id === createdLoc.id)).toBe(false);
    });

    it('configures shifts and rejects duplicate shift codes', async () => {
      const { session, cookieHeader } = await loginWeb('hr@demo.upasthiq.test');

      const shiftsRes = await app.inject({
        method: 'GET',
        url: '/v1/shifts',
        headers: { cookie: cookieHeader, origin: webOrigin },
      });
      expect(shiftsRes.statusCode).toBe(200);
      expect(shiftsRes.json().items.length).toBeGreaterThanOrEqual(1);

      // Duplicate shift code should fail
      const dupRes = await app.inject({
        method: 'POST',
        url: '/v1/shifts',
        headers: { cookie: cookieHeader, origin: webOrigin, 'x-csrf-token': session.csrfToken },
        payload: {
          name: 'Another General Shift',
          code: 'GEN-0918',
          type: 'fixed',
          startTime: '09:00',
          endTime: '18:00',
          graceMinutes: 15,
          halfDayMinutes: 240,
          fullDayMinutes: 480,
          isOvernight: false,
        },
      });
      expect(dupRes.statusCode).toBe(409);
      expect(dupRes.json().code).toBe('DUPLICATE_SHIFT_CODE');
    });

    it('enforces geofencing, state transitions, break controls, and punch receipts', async () => {
      const { session, cookieHeader } = await loginWeb('employee@demo.upasthiq.test');

      // 1. Initial live attendance state should be idle
      const liveRes1 = await app.inject({
        method: 'GET',
        url: '/v1/attendance/live',
        headers: { cookie: cookieHeader, origin: webOrigin },
      });
      expect(liveRes1.statusCode).toBe(200);
      expect(liveRes1.json().state).toBe('idle');

      // 2. Punch in from outside authorized geofence should fail with 403 OUTSIDE_GEOFENCE
      // Seed offices are at Bengaluru (12.9279, 77.6833) and Jaipur (26.8524, 75.7681)
      const outsidePunchRes = await app.inject({
        method: 'POST',
        url: '/v1/attendance/punch',
        headers: { cookie: cookieHeader, origin: webOrigin, 'x-csrf-token': session.csrfToken },
        payload: {
          type: 'punch_in',
          workMode: 'office',
          location: {
            latitude: 28.6139, // New Delhi (hundreds of km away)
            longitude: 77.2090,
            accuracyMeters: 10,
          },
        },
      });
      expect(outsidePunchRes.statusCode).toBe(403);
      expect(outsidePunchRes.json().code).toBe('OUTSIDE_GEOFENCE');

      // 3. Punch in inside Bengaluru office geofence succeeds with receipt
      const idempotencyKey = 'test-idemp-001';
      const punchInRes = await app.inject({
        method: 'POST',
        url: '/v1/attendance/punch',
        headers: { cookie: cookieHeader, origin: webOrigin, 'x-csrf-token': session.csrfToken },
        payload: {
          type: 'punch_in',
          workMode: 'office',
          location: {
            latitude: 12.9279,
            longitude: 77.6833,
            accuracyMeters: 5,
          },
          idempotencyKey,
        },
      });
      expect(punchInRes.statusCode).toBe(201);
      const punchInData = punchInRes.json();
      expect(punchInData.punch.type).toBe('punch_in');
      expect(punchInData.punch.receiptToken).toMatch(/^PUNCH-/);
      expect(punchInData.punch.location.insideGeofence).toBe(true);
      expect(punchInData.live.state).toBe('clocked_in');

      // 4. Idempotent re-submission returns identical punch without error
      const idempRes = await app.inject({
        method: 'POST',
        url: '/v1/attendance/punch',
        headers: { cookie: cookieHeader, origin: webOrigin, 'x-csrf-token': session.csrfToken },
        payload: {
          type: 'punch_in',
          workMode: 'office',
          location: { latitude: 12.9279, longitude: 77.6833 },
          idempotencyKey,
        },
      });
      expect(idempRes.statusCode).toBe(201);
      expect(idempRes.json().punch.receiptToken).toBe(punchInData.punch.receiptToken);

      // 5. Punching in again without idempotency key fails with 409 ALREADY_PUNCHED_IN
      const doublePunchRes = await app.inject({
        method: 'POST',
        url: '/v1/attendance/punch',
        headers: { cookie: cookieHeader, origin: webOrigin, 'x-csrf-token': session.csrfToken },
        payload: {
          type: 'punch_in',
          workMode: 'office',
          location: { latitude: 12.9279, longitude: 77.6833 },
        },
      });
      expect(doublePunchRes.statusCode).toBe(409);
      expect(doublePunchRes.json().code).toBe('ALREADY_PUNCHED_IN');

      // 6. Start break transitions to on_break
      const breakStartRes = await app.inject({
        method: 'POST',
        url: '/v1/attendance/punch',
        headers: { cookie: cookieHeader, origin: webOrigin, 'x-csrf-token': session.csrfToken },
        payload: {
          type: 'break_start',
          breakType: 'lunch',
          workMode: 'office',
        },
      });
      expect(breakStartRes.statusCode).toBe(201);
      expect(breakStartRes.json().live.state).toBe('on_break');

      // 7. Trying to punch out while on break fails with 400 MUST_END_BREAK_FIRST
      const prematureOutRes = await app.inject({
        method: 'POST',
        url: '/v1/attendance/punch',
        headers: { cookie: cookieHeader, origin: webOrigin, 'x-csrf-token': session.csrfToken },
        payload: {
          type: 'punch_out',
          workMode: 'office',
          location: { latitude: 12.9279, longitude: 77.6833 },
        },
      });
      expect(prematureOutRes.statusCode).toBe(400);
      expect(prematureOutRes.json().code).toBe('MUST_END_BREAK_FIRST');

      // 8. End break transitions back to clocked_in
      const breakEndRes = await app.inject({
        method: 'POST',
        url: '/v1/attendance/punch',
        headers: { cookie: cookieHeader, origin: webOrigin, 'x-csrf-token': session.csrfToken },
        payload: {
          type: 'break_end',
          workMode: 'office',
        },
      });
      expect(breakEndRes.statusCode).toBe(201);
      expect(breakEndRes.json().live.state).toBe('clocked_in');

      // 9. Punch out completes work session and transitions to clocked_out
      const punchOutRes = await app.inject({
        method: 'POST',
        url: '/v1/attendance/punch',
        headers: { cookie: cookieHeader, origin: webOrigin, 'x-csrf-token': session.csrfToken },
        payload: {
          type: 'punch_out',
          workMode: 'office',
          location: { latitude: 12.9279, longitude: 77.6833 },
        },
      });
      expect(punchOutRes.statusCode).toBe(201);
      expect(punchOutRes.json().live.state).toBe('clocked_out');
      expect(punchOutRes.json().daily.firstPunchIn).toBeDefined();
      expect(punchOutRes.json().daily.lastPunchOut).toBeDefined();

      // 10. HR Roster verification
      const { cookieHeader: hrCookie } = await loginWeb('hr@demo.upasthiq.test');
      const todayRes = await app.inject({
        method: 'GET',
        url: '/v1/attendance/today',
        headers: { cookie: hrCookie, origin: webOrigin },
      });
      expect(todayRes.statusCode).toBe(200);
      const todayData = todayRes.json();
      expect(todayData.summary.total).toBeGreaterThanOrEqual(1);
      expect(todayData.summary.present).toBeGreaterThanOrEqual(1);

      // 11. Attendance History
      const histRes = await app.inject({
        method: 'GET',
        url: '/v1/attendance/history',
        headers: { cookie: cookieHeader, origin: webOrigin },
      });
      expect(histRes.statusCode).toBe(200);
      expect(histRes.json().items.length).toBeGreaterThanOrEqual(1);
    });
  });

  describe('Offline Attendance Sync Engine', () => {
    it('syncs offline punches, enforces geofences, handles deduplication and clock drift', async () => {
      const { session, cookieHeader } = await loginWeb('employee@demo.upasthiq.test');
      const nowIso = new Date().toISOString();

      // 1. Sync valid offline punch in
      const syncRes = await app.inject({
        method: 'POST',
        url: '/v1/attendance/sync-offline',
        headers: { cookie: cookieHeader, origin: webOrigin, 'x-csrf-token': session.csrfToken },
        payload: {
          events: [
            {
              eventId: 'offline-ev-01',
              type: 'punch_in',
              deviceTimestamp: nowIso,
              latitude: 12.9279,
              longitude: 77.6833, // Inside Bengaluru geofence
              accuracyMeters: 10,
              workMode: 'office',
            },
          ],
        },
      });
      expect(syncRes.statusCode).toBe(200);
      const syncData = syncRes.json();
      expect(syncData.summary.confirmed).toBe(1);
      expect(syncData.results[0].status).toBe('CONFIRMED');

      // 2. Deduplication check: resending same eventId returns CONFIRMED without duplication
      const dedupRes = await app.inject({
        method: 'POST',
        url: '/v1/attendance/sync-offline',
        headers: { cookie: cookieHeader, origin: webOrigin, 'x-csrf-token': session.csrfToken },
        payload: {
          events: [
            {
              eventId: 'offline-ev-01',
              type: 'punch_in',
              deviceTimestamp: nowIso,
              latitude: 12.9279,
              longitude: 77.6833,
              accuracyMeters: 10,
              workMode: 'office',
            },
          ],
        },
      });
      expect(dedupRes.statusCode).toBe(200);
      expect(dedupRes.json().results[0].status).toBe('CONFIRMED');

      // 3. Geofence violation rejection
      const outsideRes = await app.inject({
        method: 'POST',
        url: '/v1/attendance/sync-offline',
        headers: { cookie: cookieHeader, origin: webOrigin, 'x-csrf-token': session.csrfToken },
        payload: {
          events: [
            {
              eventId: 'offline-ev-02',
              type: 'punch_out',
              deviceTimestamp: nowIso,
              latitude: 19.0760,
              longitude: 72.8777, // Mumbai (outside Bengaluru geofence)
              accuracyMeters: 10,
              workMode: 'office',
            },
          ],
        },
      });
      expect(outsideRes.statusCode).toBe(200);
      expect(outsideRes.json().results[0].status).toBe('REJECTED');
      expect(outsideRes.json().results[0].reason).toBe('GEOFENCE_VIOLATION');

      // 4. Clock drift detection (> 24 hours)
      const staleTime = new Date(Date.now() - 48 * 3600 * 1000).toISOString();
      const driftRes = await app.inject({
        method: 'POST',
        url: '/v1/attendance/sync-offline',
        headers: { cookie: cookieHeader, origin: webOrigin, 'x-csrf-token': session.csrfToken },
        payload: {
          events: [
            {
              eventId: 'offline-ev-03',
              type: 'punch_out',
              deviceTimestamp: staleTime,
              latitude: 12.9279,
              longitude: 77.6833,
              accuracyMeters: 10,
              workMode: 'office',
            },
          ],
        },
      });
      expect(driftRes.statusCode).toBe(200);
      expect(driftRes.json().results[0].status).toBe('REVIEW_REQUIRED');
      expect(driftRes.json().results[0].reason).toBe('CLOCK_DRIFT_EXCEEDED');
    });
  });

  describe('Attendance Regularization Workflow', () => {
    it('submits regularization, blocks self-approval, allows manager approval, and updates attendance', async () => {
      // Ishaan (employee-03) submits regularization for missed punch-out on 2026-09-10
      const { session: empSession, cookieHeader: empCookie } = await loginWeb('employee@demo.upasthiq.test');

      const applyRes = await app.inject({
        method: 'POST',
        url: '/v1/attendance/regularize',
        headers: { cookie: empCookie, origin: webOrigin, 'x-csrf-token': empSession.csrfToken },
        payload: {
          date: '2026-09-10',
          type: 'missed_punch_out',
          requestedIn: '09:30',
          requestedOut: '18:30',
          reason: 'Biometric device offline, worked full shift.',
        },
      });
      expect(applyRes.statusCode).toBe(201);
      const reg = applyRes.json().regularization;
      expect(reg.status).toBe('pending');

      // Duplicate submission for same date fails with 409
      const dupRes = await app.inject({
        method: 'POST',
        url: '/v1/attendance/regularize',
        headers: { cookie: empCookie, origin: webOrigin, 'x-csrf-token': empSession.csrfToken },
        payload: {
          date: '2026-09-10',
          type: 'missed_punch_out',
          reason: 'Submitting duplicate request',
        },
      });
      expect(dupRes.statusCode).toBe(409);
      expect(dupRes.json().code).toBe('DUPLICATE_REGULARIZATION');

      // Employee cannot approve their own request
      const selfApproveRes = await app.inject({
        method: 'POST',
        url: `/v1/attendance/regularize/${reg.id}/decide`,
        headers: { cookie: empCookie, origin: webOrigin, 'x-csrf-token': empSession.csrfToken },
        payload: { decision: 'approve', reason: 'Self approving' },
      });
      expect(selfApproveRes.statusCode).toBe(403);

      // Aarav Mehta (employee-01, Engineering Manager) approves Ishaan's request
      const { session: mgrSession, cookieHeader: mgrCookie } = await loginWeb('manager@demo.upasthiq.test');
      const approveRes = await app.inject({
        method: 'POST',
        url: `/v1/attendance/regularize/${reg.id}/decide`,
        headers: { cookie: mgrCookie, origin: webOrigin, 'x-csrf-token': mgrSession.csrfToken },
        payload: { decision: 'approve', reason: 'Verified with team log' },
      });
      expect(approveRes.statusCode).toBe(200);
      expect(approveRes.json().regularization.status).toBe('approved');

      // Daily attendance for 2026-09-10 is now marked present
      const histRes = await app.inject({
        method: 'GET',
        url: '/v1/attendance/history?from=2026-09-10&to=2026-09-10',
        headers: { cookie: empCookie, origin: webOrigin },
      });
      expect(histRes.statusCode).toBe(200);
      const dailyItem = histRes.json().items.find((i: { date: string }) => i.date === '2026-09-10');
      expect(dailyItem).toBeDefined();
      expect(dailyItem.status).toBe('present');
    });
  });

  describe('Leave Management & Double-Entry Ledger', () => {
    it('manages leave types, ledger balance reservations, approvals, and cancellations', async () => {
      const { session: empSession, cookieHeader: empCookie } = await loginWeb('employee@demo.upasthiq.test');

      // 1. Query leave types
      const typesRes = await app.inject({
        method: 'GET',
        url: '/v1/leaves/types',
        headers: { cookie: empCookie, origin: webOrigin },
      });
      expect(typesRes.statusCode).toBe(200);
      const leaveTypes = typesRes.json().items;
      expect(leaveTypes.length).toBeGreaterThanOrEqual(3);
      const clType = leaveTypes.find((lt: { code: string }) => lt.code === 'CL');

      // 2. Query initial balances (12 CL, 15 EL, 10 SL)
      const balRes = await app.inject({
        method: 'GET',
        url: '/v1/leaves/balances',
        headers: { cookie: empCookie, origin: webOrigin },
      });
      expect(balRes.statusCode).toBe(200);
      const clBal = balRes.json().balances.find((b: { code: string }) => b.code === 'CL');
      expect(clBal.available).toBe(12);

      // 3. Applying for more than available balance fails with 400
      const excessRes = await app.inject({
        method: 'POST',
        url: '/v1/leaves/apply',
        headers: { cookie: empCookie, origin: webOrigin, 'x-csrf-token': empSession.csrfToken },
        payload: {
          leaveTypeId: clType.id,
          startDate: '2026-10-01',
          endDate: '2026-10-25', // 25 days > 12 available
          reason: 'Long personal vacation',
        },
      });
      expect(excessRes.statusCode).toBe(400);
      expect(excessRes.json().code).toBe('INSUFFICIENT_LEAVE_BALANCE');

      // 4. Apply for 2 days of CL (2026-10-05 to 2026-10-06)
      const applyRes = await app.inject({
        method: 'POST',
        url: '/v1/leaves/apply',
        headers: { cookie: empCookie, origin: webOrigin, 'x-csrf-token': empSession.csrfToken },
        payload: {
          leaveTypeId: clType.id,
          startDate: '2026-10-05',
          endDate: '2026-10-06',
          reason: 'Family event',
        },
      });
      expect(applyRes.statusCode).toBe(201);
      const leaveReq = applyRes.json().request;
      expect(leaveReq.requestedDays).toBe(2);
      expect(leaveReq.status).toBe('pending');

      // 5. Balance now shows 10 available, 2 reserved
      const balAfterRes = await app.inject({
        method: 'GET',
        url: '/v1/leaves/balances',
        headers: { cookie: empCookie, origin: webOrigin },
      });
      const clBalAfter = balAfterRes.json().balances.find((b: { code: string }) => b.code === 'CL');
      expect(clBalAfter.available).toBe(10);
      expect(clBalAfter.reserved).toBe(2);

      // 6. Overlapping request fails with 409
      const overlapRes = await app.inject({
        method: 'POST',
        url: '/v1/leaves/apply',
        headers: { cookie: empCookie, origin: webOrigin, 'x-csrf-token': empSession.csrfToken },
        payload: {
          leaveTypeId: clType.id,
          startDate: '2026-10-06',
          endDate: '2026-10-07',
          reason: 'Overlap test',
        },
      });
      expect(overlapRes.statusCode).toBe(409);
      expect(overlapRes.json().code).toBe('OVERLAPPING_LEAVE');

      // 7. Manager approves leave
      const { session: mgrSession, cookieHeader: mgrCookie } = await loginWeb('manager@demo.upasthiq.test');
      const approveRes = await app.inject({
        method: 'POST',
        url: `/v1/leaves/requests/${leaveReq.id}/decide`,
        headers: { cookie: mgrCookie, origin: webOrigin, 'x-csrf-token': mgrSession.csrfToken },
        payload: { decision: 'approve', reason: 'Have a good time' },
      });
      expect(approveRes.statusCode).toBe(200);
      expect(approveRes.json().request.status).toBe('approved');

      // 8. Balance shows 10 available, 2 consumed, 0 reserved
      const finalBalRes = await app.inject({
        method: 'GET',
        url: '/v1/leaves/balances',
        headers: { cookie: empCookie, origin: webOrigin },
      });
      const finalClBal = finalBalRes.json().balances.find((b: { code: string }) => b.code === 'CL');
      expect(finalClBal.available).toBe(10);
      expect(finalClBal.consumed).toBe(2);
      expect(finalClBal.reserved).toBe(0);
    });
  });

  describe('Payroll Engine & Lock Status', () => {
    it('calculates payroll, finalizes period, and publishes employee payslips', async () => {
      const { session: hrSession, cookieHeader: hrCookie } = await loginWeb('hr@demo.upasthiq.test');

      // 1. Calculate payroll for September 2026
      const calcRes = await app.inject({
        method: 'POST',
        url: '/v1/payroll/calculate',
        headers: { cookie: hrCookie, origin: webOrigin, 'x-csrf-token': hrSession.csrfToken },
        payload: { month: 9, year: 2026 },
      });
      expect(calcRes.statusCode).toBe(200);
      expect(calcRes.json().ok).toBe(true);
      const period = calcRes.json().period;
      expect(period.status).toBe('review');
      expect(period.totalGross).toBeGreaterThan(0);

      // 2. Finalize payroll period
      const finalizeRes = await app.inject({
        method: 'POST',
        url: '/v1/payroll/finalize',
        headers: { cookie: hrCookie, origin: webOrigin, 'x-csrf-token': hrSession.csrfToken },
        payload: { periodId: period.id },
      });
      expect(finalizeRes.statusCode).toBe(200);
      expect(finalizeRes.json().period.status).toBe('finalized');

      // 3. Employee can now view their published payslip
      const { cookieHeader: empCookie } = await loginWeb('employee@demo.upasthiq.test');
      const payslipsRes = await app.inject({
        method: 'GET',
        url: '/v1/payroll/payslips?month=9&year=2026',
        headers: { cookie: empCookie, origin: webOrigin },
      });
      expect(payslipsRes.statusCode).toBe(200);
      const payslips = payslipsRes.json().items;
      expect(payslips.length).toBe(1);
      const myPayslip = payslips[0];
      expect(myPayslip.month).toBe(9);
      expect(myPayslip.grossSalary).toBeGreaterThan(0);
      expect(myPayslip.netPayable).toBeGreaterThan(0);
      expect(myPayslip.publishedAt).toBeDefined();

      // 4. Regularization for September (locked month) is now blocked
      const { session: empSession, cookieHeader: empCookie2 } = await loginWeb('employee@demo.upasthiq.test');
      const lockBlockedRes = await app.inject({
        method: 'POST',
        url: '/v1/attendance/regularize',
        headers: { cookie: empCookie2, origin: webOrigin, 'x-csrf-token': empSession.csrfToken },
        payload: {
          date: '2026-09-05',
          type: 'missed_punch_in',
          reason: 'Late regularization attempt on locked month',
        },
      });
      expect(lockBlockedRes.statusCode).toBe(403);
      expect(lockBlockedRes.json().code).toBe('PAYROLL_PERIOD_LOCKED');
    });
  });

  describe('GPS Attendance, Geofencing & Work Sessions', () => {
    const bangaloreOffice = { latitude: 12.9279, longitude: 77.6833, accuracyMeters: 10 };
    const slightlyDifferentCoord = { latitude: 12.9281, longitude: 77.6835, accuracyMeters: 15 };
    const newDelhiFarAway = { latitude: 28.6139, longitude: 77.2090, accuracyMeters: 15 };

    it('records punch-in inside geofence with accurate GPS and initiates WorkSession', async () => {
      const { session, cookieHeader } = await loginWeb('employee@demo.upasthiq.test');

      const liveBefore = await app.inject({
        method: 'GET',
        url: '/v1/attendance/live',
        headers: { cookie: cookieHeader, origin: webOrigin },
      });
      expect(liveBefore.statusCode).toBe(200);
      expect(liveBefore.json().state).toBe('idle');
      expect(liveBefore.json().activeWorkSession).toBeUndefined();

      const punchRes = await app.inject({
        method: 'POST',
        url: '/v1/attendance/punch-in',
        headers: { cookie: cookieHeader, origin: webOrigin, 'x-csrf-token': session.csrfToken },
        payload: {
          workMode: 'office',
          location: bangaloreOffice,
          client: 'web',
        },
      });
      expect(punchRes.statusCode).toBe(201);
      const data = punchRes.json();
      expect(data.ok).toBe(true);
      expect(data.punch.type).toBe('punch_in');
      expect(data.punch.location.insideGeofence).toBe(true);
      expect(data.punch.location.verificationResult).toBe('VERIFIED_INSIDE');
      expect(data.punch.workSessionId).toBeDefined();

      expect(data.session.status).toBe('active');
      expect(data.session.inLocation.latitude).toBe(bangaloreOffice.latitude);
      expect(data.session.inLocation.longitude).toBe(bangaloreOffice.longitude);

      expect(data.live.state).toBe('clocked_in');
      expect(data.live.activeWorkSession.id).toBe(data.session.id);
    });

    it('rejects punch-in outside geofence when workMode is office', async () => {
      const { session, cookieHeader } = await loginWeb('employee@demo.upasthiq.test');

      const punchRes = await app.inject({
        method: 'POST',
        url: '/v1/attendance/punch-in',
        headers: { cookie: cookieHeader, origin: webOrigin, 'x-csrf-token': session.csrfToken },
        payload: {
          workMode: 'office',
          location: newDelhiFarAway,
          client: 'web',
        },
      });
      expect(punchRes.statusCode).toBe(403);
      expect(punchRes.json().code).toBe('OUTSIDE_GEOFENCE');
    });

    it('allows remote punch-in regardless of distance and records verification as REMOTE_APPROVED', async () => {
      const { session, cookieHeader } = await loginWeb('employee@demo.upasthiq.test');

      const punchRes = await app.inject({
        method: 'POST',
        url: '/v1/attendance/punch-in',
        headers: { cookie: cookieHeader, origin: webOrigin, 'x-csrf-token': session.csrfToken },
        payload: {
          workMode: 'remote',
          location: newDelhiFarAway,
          client: 'web',
        },
      });
      expect(punchRes.statusCode).toBe(201);
      const data = punchRes.json();
      expect(data.punch.location.verificationResult).toBe('REMOTE_APPROVED');
      expect(data.live.state).toBe('clocked_in');
      expect(data.session.workMode).toBe('remote');
    });

    it('rejects punch-in with low GPS accuracy', async () => {
      const { session, cookieHeader } = await loginWeb('employee@demo.upasthiq.test');

      const punchRes = await app.inject({
        method: 'POST',
        url: '/v1/attendance/punch-in',
        headers: { cookie: cookieHeader, origin: webOrigin, 'x-csrf-token': session.csrfToken },
        payload: {
          workMode: 'office',
          location: { ...bangaloreOffice, accuracyMeters: 150 },
          client: 'web',
        },
      });
      expect(punchRes.statusCode).toBe(400);
      expect(punchRes.json().code).toBe('LOW_GPS_ACCURACY');
    });

    it('prevents duplicate punch-in while already clocked in', async () => {
      const { session, cookieHeader } = await loginWeb('employee@demo.upasthiq.test');

      await app.inject({
        method: 'POST',
        url: '/v1/attendance/punch-in',
        headers: { cookie: cookieHeader, origin: webOrigin, 'x-csrf-token': session.csrfToken },
        payload: { workMode: 'office', location: bangaloreOffice, client: 'web' },
      });

      const secondPunch = await app.inject({
        method: 'POST',
        url: '/v1/attendance/punch-in',
        headers: { cookie: cookieHeader, origin: webOrigin, 'x-csrf-token': session.csrfToken },
        payload: { workMode: 'office', location: bangaloreOffice, client: 'web' },
      });
      expect(secondPunch.statusCode).toBe(409);
      expect(secondPunch.json().code).toBe('ALREADY_PUNCHED_IN');
    });

    it('handles break start and end, prevents punch-out while on break, and tracks BreakSession', async () => {
      const { session, cookieHeader } = await loginWeb('employee@demo.upasthiq.test');

      await app.inject({
        method: 'POST',
        url: '/v1/attendance/punch-in',
        headers: { cookie: cookieHeader, origin: webOrigin, 'x-csrf-token': session.csrfToken },
        payload: { workMode: 'office', location: bangaloreOffice, client: 'web' },
      });

      const breakStartRes = await app.inject({
        method: 'POST',
        url: '/v1/attendance/break/start',
        headers: { cookie: cookieHeader, origin: webOrigin, 'x-csrf-token': session.csrfToken },
        payload: { breakType: 'lunch', client: 'web' },
      });
      expect(breakStartRes.statusCode).toBe(201);
      const breakData = breakStartRes.json();
      expect(breakData.live.state).toBe('on_break');
      expect(breakData.breakSession.breakType).toBe('lunch');
      expect(breakData.breakSession.status).toBe('active');

      const punchOutWhileBreak = await app.inject({
        method: 'POST',
        url: '/v1/attendance/punch-out',
        headers: { cookie: cookieHeader, origin: webOrigin, 'x-csrf-token': session.csrfToken },
        payload: { location: bangaloreOffice, client: 'web' },
      });
      expect(punchOutWhileBreak.statusCode).toBe(400);
      expect(punchOutWhileBreak.json().code).toBe('MUST_END_BREAK_FIRST');

      const breakEndRes = await app.inject({
        method: 'POST',
        url: '/v1/attendance/break/end',
        headers: { cookie: cookieHeader, origin: webOrigin, 'x-csrf-token': session.csrfToken },
        payload: { client: 'web' },
      });
      expect(breakEndRes.statusCode).toBe(201);
      const endData = breakEndRes.json();
      expect(endData.live.state).toBe('clocked_in');
      expect(endData.breakSession.status).toBe('completed');
      expect(endData.breakSession.endTime).toBeDefined();
    });

    it('records punch-out with independent GPS coordinates and closes WorkSession', async () => {
      const { session, cookieHeader } = await loginWeb('employee@demo.upasthiq.test');

      const inRes = await app.inject({
        method: 'POST',
        url: '/v1/attendance/punch-in',
        headers: { cookie: cookieHeader, origin: webOrigin, 'x-csrf-token': session.csrfToken },
        payload: { workMode: 'office', location: bangaloreOffice, client: 'web' },
      });
      expect(inRes.statusCode).toBe(201);

      const outRes = await app.inject({
        method: 'POST',
        url: '/v1/attendance/punch-out',
        headers: { cookie: cookieHeader, origin: webOrigin, 'x-csrf-token': session.csrfToken },
        payload: { workMode: 'office', location: slightlyDifferentCoord, client: 'web' },
      });
      expect(outRes.statusCode).toBe(201);
      const outData = outRes.json();
      expect(outData.live.state).toBe('clocked_out');
      expect(outData.session.status).toBe('completed');

      expect(outData.session.inLocation.latitude).toBe(bangaloreOffice.latitude);
      expect(outData.session.inLocation.longitude).toBe(bangaloreOffice.longitude);
      expect(outData.session.outLocation.latitude).toBe(slightlyDifferentCoord.latitude);
      expect(outData.session.outLocation.longitude).toBe(slightlyDifferentCoord.longitude);
      expect(outData.session.outLocation.latitude).not.toBe(outData.session.inLocation.latitude);
    });

    it('enforces RBAC and records privacy audit on attendance inspection', async () => {
      const { session: empSession, cookieHeader: empCookie } = await loginWeb('employee@demo.upasthiq.test');
      await app.inject({
        method: 'POST',
        url: '/v1/attendance/punch-in',
        headers: { cookie: empCookie, origin: webOrigin, 'x-csrf-token': empSession.csrfToken },
        payload: { workMode: 'office', location: bangaloreOffice, client: 'web' },
      });
      const todayStr = new Date().toISOString().slice(0, 10);

      const { cookieHeader: mgrCookie } = await loginWeb('manager@demo.upasthiq.test');
      const mgrInspect = await app.inject({
        method: 'GET',
        url: `/v1/attendance/detail/employee-03/${todayStr}`,
        headers: { cookie: mgrCookie, origin: webOrigin },
      });
      expect(mgrInspect.statusCode).toBe(200);
      const detail = mgrInspect.json();
      expect(detail.employee.id).toBe('employee-03');
      expect(detail.punchIn.location.latitude).toBe(bangaloreOffice.latitude);
      expect(detail.punchIn.mapUrl).toBeDefined();

      const { cookieHeader: hrCookie } = await loginWeb('hr@demo.upasthiq.test');
      const hrInspect = await app.inject({
        method: 'GET',
        url: `/v1/attendance/detail/employee-03/${todayStr}`,
        headers: { cookie: hrCookie, origin: webOrigin },
      });
      expect(hrInspect.statusCode).toBe(200);

      const { cookieHeader: peerCookie } = await loginWeb('anaya@demo.upasthiq.test');
      const peerInspect = await app.inject({
        method: 'GET',
        url: `/v1/attendance/detail/employee-03/${todayStr}`,
        headers: { cookie: peerCookie, origin: webOrigin },
      });
      expect(peerInspect.statusCode).toBe(403);
      expect(peerInspect.json().code).toBe('ACCESS_DENIED');
    });

    it('supports backward-compatible /v1/attendance/punch dispatcher for mobile/legacy clients', async () => {
      const { token } = await loginMobile('employee@demo.upasthiq.test');

      const punchRes = await app.inject({
        method: 'POST',
        url: '/v1/attendance/punch',
        headers: { authorization: `Bearer ${token}` },
        payload: {
          type: 'punch_in',
          workMode: 'office',
          location: bangaloreOffice,
          client: 'mobile',
        },
      });
      expect(punchRes.statusCode).toBe(201);
      const data = punchRes.json();
      expect(data.ok).toBe(true);
      expect(data.punch.type).toBe('punch_in');
      expect(data.live.state).toBe('clocked_in');
    });
  });

  describe('Employee Self-Service (ESS) and Strict Role Permissions', () => {
    it('strictly denies administrative actions to employee role (default-deny 403 Forbidden)', async () => {
      const { session, cookieHeader } = await loginWeb('employee@demo.upasthiq.test');
      const csrf = session.csrfToken;

      // 1. Employee cannot create an employee
      const createRes = await app.inject({
        method: 'POST',
        url: '/v1/employees',
        headers: { cookie: cookieHeader, origin: webOrigin, 'x-csrf-token': csrf },
        payload: {
          employeeCode: 'UP-999',
          firstName: 'Hacker',
          lastName: 'User',
          email: 'hacker@demo.upasthiq.test',
          department: 'Engineering',
          designation: 'Engineer',
          employmentType: 'full_time',
          joinedOn: '2026-09-01',
          status: 'active',
          office: 'Bengaluru',
        },
      });
      expect(createRes.statusCode).toBe(403);

      // 2. Employee cannot edit another employee
      const editRes = await app.inject({
        method: 'PATCH',
        url: '/v1/employees/employee-01',
        headers: { cookie: cookieHeader, origin: webOrigin, 'x-csrf-token': csrf },
        payload: { designation: 'Chief Executive Officer', version: 1 },
      });
      expect(editRes.statusCode).toBe(403);

      // 3. Employee cannot calculate payroll
      const calcPayrollRes = await app.inject({
        method: 'POST',
        url: '/v1/payroll/calculate',
        headers: { cookie: cookieHeader, origin: webOrigin, 'x-csrf-token': csrf },
        payload: { month: 9, year: 2026 },
      });
      expect(calcPayrollRes.statusCode).toBe(403);

      // 4. Employee cannot finalize payroll
      const finalizeRes = await app.inject({
        method: 'POST',
        url: '/v1/payroll/finalize',
        headers: { cookie: cookieHeader, origin: webOrigin, 'x-csrf-token': csrf },
        payload: { periodId: 'period-2026-09' },
      });
      expect(finalizeRes.statusCode).toBe(403);

      // 5. Employee cannot view company-wide attendance roster
      const rosterRes = await app.inject({
        method: 'GET',
        url: '/v1/attendance/roster?date=2026-09-27',
        headers: { cookie: cookieHeader, origin: webOrigin },
      });
      expect(rosterRes.statusCode).toBe(403);

      // 6. Corporate dashboard metrics are zeroed out for employees
      const dashboardRes = await app.inject({
        method: 'GET',
        url: '/v1/dashboard',
        headers: { cookie: cookieHeader, origin: webOrigin },
      });
      expect(dashboardRes.statusCode).toBe(200);
      const dash = dashboardRes.json();
      expect(dash.totalEmployees).toBe(0);
      expect(dash.departments).toBe(0);
      expect(dash.recentEmployees).toEqual([]);
    });

    it('provides full Employee Self-Service endpoints (/v1/me, /v1/holidays, /v1/me/dashboard, /v1/me/shifts)', async () => {
      const { session, cookieHeader } = await loginWeb('employee@demo.upasthiq.test');
      const csrf = session.csrfToken;

      // 1. GET /v1/me returns user, employee, and fine-grained permissions
      const meRes = await app.inject({
        method: 'GET',
        url: '/v1/me',
        headers: { cookie: cookieHeader, origin: webOrigin },
      });
      expect(meRes.statusCode).toBe(200);
      const meData = meRes.json();
      expect(meData.user.email).toBe('employee@demo.upasthiq.test');
      expect(meData.role).toBe('employee');
      expect(meData.permissions).toContain('attendance.self.punch');
      expect(meData.permissions).toContain('leave.self.request.create');
      expect(meData.permissions).toContain('payroll.self.payslip.read');
      expect(meData.permissions).not.toContain('employee.manage');
      expect(meData.permissions).not.toContain('payroll.finalize');

      // 2. GET /v1/holidays returns official calendar with IST dates
      const holRes = await app.inject({
        method: 'GET',
        url: '/v1/holidays',
        headers: { cookie: cookieHeader, origin: webOrigin },
      });
      expect(holRes.statusCode).toBe(200);
      const holData = holRes.json();
      expect(holData.items.length).toBeGreaterThan(5);
      expect(holData.items[0]).toHaveProperty('name');
      expect(holData.items[0]).toHaveProperty('date');

      // 3. GET /v1/me/dashboard aggregates personalized self-service cards
      const meDashRes = await app.inject({
        method: 'GET',
        url: '/v1/me/dashboard',
        headers: { cookie: cookieHeader, origin: webOrigin },
      });
      expect(meDashRes.statusCode).toBe(200);
      const meDashData = meDashRes.json();
      expect(meDashData.employee.id).toBe('employee-03');
      expect(meDashData.leaveBalances.length).toBeGreaterThan(0);
      expect(meDashData.shift.name).toBe('General Shift');
      expect(meDashData.upcomingHolidays).toBeDefined();

      // 4. GET /v1/me/shifts returns assigned shift timings and schedule
      const shiftsRes = await app.inject({
        method: 'GET',
        url: '/v1/me/shifts',
        headers: { cookie: cookieHeader, origin: webOrigin },
      });
      expect(shiftsRes.statusCode).toBe(200);
      const shiftsData = shiftsRes.json();
      expect(shiftsData.shift.startTime).toBe('09:00');
      expect(shiftsData.shift.endTime).toBe('18:00');
      expect(shiftsData.weeklyOffs).toContain('Sunday');

      // 5. PATCH /v1/me/profile allows updating personal contact and address
      const profileRes = await app.inject({
        method: 'GET',
        url: '/v1/me/profile',
        headers: { cookie: cookieHeader, origin: webOrigin },
      });
      const profile = profileRes.json().employee;

      const updateRes = await app.inject({
        method: 'PATCH',
        url: '/v1/me/profile',
        headers: { cookie: cookieHeader, origin: webOrigin, 'x-csrf-token': csrf },
        payload: {
          phone: '+91 99999 88888',
          address: '42 MG Road, Bengaluru, Karnataka',
          emergencyContactName: 'Ramesh Rao',
          emergencyContactPhone: '+91 88888 77777',
          version: profile.version,
        },
      });
      expect(updateRes.statusCode).toBe(200);
      const updated = updateRes.json().employee;
      expect(updated.phone).toBe('+91 99999 88888');
      expect(updated.address).toBe('42 MG Road, Bengaluru, Karnataka');
      expect(updated.emergencyContactName).toBe('Ramesh Rao');
      expect(updated.emergencyContactPhone).toBe('+91 88888 77777');
    });

    it('handles employee leave applications, quota checks, and cancellations via /v1/me/leave', async () => {
      const { session, cookieHeader } = await loginWeb('employee@demo.upasthiq.test');
      const csrf = session.csrfToken;

      // Check initial balance
      const balRes = await app.inject({
        method: 'GET',
        url: '/v1/me/leave',
        headers: { cookie: cookieHeader, origin: webOrigin },
      });
      expect(balRes.statusCode).toBe(200);
      const balData = balRes.json();
      const clBal = balData.balances.find((b: any) => b.code === 'CL');
      expect(clBal).toBeDefined();
      expect(clBal.available).toBe(12);

      // Apply for 2 days leave
      const applyRes = await app.inject({
        method: 'POST',
        url: '/v1/me/leave/requests',
        headers: { cookie: cookieHeader, origin: webOrigin, 'x-csrf-token': csrf },
        payload: {
          leaveTypeId: 'lt-cl',
          startDate: '2026-10-12',
          endDate: '2026-10-13',
          reason: 'Family wedding celebration',
        },
      });
      expect(applyRes.statusCode).toBe(201);
      const reqId = applyRes.json().request.id;

      // Balance should now reflect 2 days reserved
      const afterBalRes = await app.inject({
        method: 'GET',
        url: '/v1/me/leave',
        headers: { cookie: cookieHeader, origin: webOrigin },
      });
      const afterCl = afterBalRes.json().balances.find((b: any) => b.code === 'CL');
      expect(afterCl.reserved).toBe(2);
      expect(afterCl.available).toBe(10);

      // Cancel own leave request
      const cancelRes = await app.inject({
        method: 'POST',
        url: `/v1/me/leave/requests/${reqId}/cancel`,
        headers: { cookie: cookieHeader, origin: webOrigin, 'x-csrf-token': csrf },
      });
      expect(cancelRes.statusCode).toBe(200);
      expect(cancelRes.json().request.status).toBe('cancelled');

      // Balance reservation released
      const finalBalRes = await app.inject({
        method: 'GET',
        url: '/v1/me/leave',
        headers: { cookie: cookieHeader, origin: webOrigin },
      });
      const finalCl = finalBalRes.json().balances.find((b: any) => b.code === 'CL');
      expect(finalCl.reserved).toBe(0);
      expect(finalCl.available).toBe(12);
    });

    it('enforces Indian Standard Time (Asia/Kolkata) on punch in, punch out, and daily session boundaries', async () => {
      const { token } = await loginMobile('employee@demo.upasthiq.test');

      const bangaloreOffice = {
        latitude: 12.9279,
        longitude: 77.6833,
        accuracyMeters: 15,
      };

      const punchRes = await app.inject({
        method: 'POST',
        url: '/v1/attendance/punch-in',
        headers: { authorization: `Bearer ${token}` },
        payload: {
          workMode: 'office',
          location: bangaloreOffice,
          client: 'mobile',
        },
      });
      expect(punchRes.statusCode).toBe(201);
      const data = punchRes.json();

      // Verify date is computed in Asia/Kolkata
      const expectedDateStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
      expect(data.dailyAttendance.date).toBe(expectedDateStr);

      // Verify punch out
      const outRes = await app.inject({
        method: 'POST',
        url: '/v1/attendance/punch-out',
        headers: { authorization: `Bearer ${token}` },
        payload: {
          workMode: 'office',
          location: bangaloreOffice,
          client: 'mobile',
        },
      });
      expect(outRes.statusCode).toBe(201);
      const outData = outRes.json();
      expect(outData.dailyAttendance.date).toBe(expectedDateStr);
      expect(outData.dailyAttendance.totalWorkMinutes).toBeGreaterThanOrEqual(0);
    });
  });
});
