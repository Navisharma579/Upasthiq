import { describe, expect, it } from 'vitest';
import { buildApp } from './app';
import { createSeedStore, DEMO_PASSWORD } from './seed';

describe('Advanced Practical Leave Module', () => {
  const webOrigin = 'http://localhost:5173';

  it('supports half-day leave application, company roster, and admin balance adjustments', async () => {
    const store = await createSeedStore();
    const app = await buildApp({ store, demoMode: true, webOrigin });

    // 1. Sign in as employee (Ishaan Rao)
    const empLogin = await app.inject({
      method: 'POST',
      url: '/v1/auth/login',
      headers: { origin: webOrigin },
      payload: { email: 'employee@demo.upasthiq.test', password: DEMO_PASSWORD, client: 'web' },
    });
    expect(empLogin.statusCode).toBe(200);
    const empSession = empLogin.json();
    const empCookies = empLogin.headers['set-cookie'];
    const empCookieHeader = Array.isArray(empCookies) ? empCookies.join('; ') : empCookies || '';
    const empCsrf = empSession.csrfToken;

    // 2. Fetch employee leave balances (auto-allocated)
    const balRes = await app.inject({
      method: 'GET',
      url: '/v1/leaves/balances',
      headers: {
        cookie: empCookieHeader,
        origin: webOrigin,
        'x-csrf-token': empCsrf,
      },
    });
    expect(balRes.statusCode).toBe(200);
    const balances = balRes.json().balances;
    expect(balances.length).toBeGreaterThanOrEqual(3);
    const cl = balances.find((b: { code: string }) => b.code === 'CL');
    expect(cl.available).toBeGreaterThan(0);

    // 3. Apply for Half-Day Leave
    const halfDayApply = await app.inject({
      method: 'POST',
      url: '/v1/leaves/apply',
      headers: {
        cookie: empCookieHeader,
        origin: webOrigin,
        'x-csrf-token': empCsrf,
      },
      payload: {
        leaveTypeId: cl.leaveTypeId,
        startDate: '2026-10-15',
        endDate: '2026-10-15',
        dayType: 'first_half',
        reason: 'Dentist appointment in the morning',
      },
    });
    expect(halfDayApply.statusCode).toBe(201);
    const halfDayReq = halfDayApply.json().request;
    expect(halfDayReq.requestedDays).toBe(0.5);
    expect(halfDayReq.status).toBe('pending');
    expect(halfDayReq.dayType).toBe('first_half');

    // 4. Sign in as Super Admin (Owner - Alex Morgan)
    const adminLogin = await app.inject({
      method: 'POST',
      url: '/v1/auth/login',
      headers: { origin: webOrigin },
      payload: { email: 'owner@demo.upasthiq.test', password: DEMO_PASSWORD, client: 'web' },
    });
    expect(adminLogin.statusCode).toBe(200);
    const adminSession = adminLogin.json();
    const adminCookies = adminLogin.headers['set-cookie'];
    const adminCookieHeader = Array.isArray(adminCookies) ? adminCookies.join('; ') : adminCookies || '';
    const adminCsrf = adminSession.csrfToken;

    // 5. Admin fetches company-wide roster
    const rosterRes = await app.inject({
      method: 'GET',
      url: '/v1/leaves/balances?all=true',
      headers: {
        cookie: adminCookieHeader,
        origin: webOrigin,
        'x-csrf-token': adminCsrf,
      },
    });
    expect(rosterRes.statusCode).toBe(200);
    const roster = rosterRes.json().roster;
    expect(roster.length).toBeGreaterThan(0);
    const ishaanInRoster = roster.find((r: { employee: { employeeCode: string } }) => r.employee.employeeCode === 'UP-003');
    expect(ishaanInRoster).toBeDefined();

    // 6. Admin decides request (Approve with reason)
    const approveRes = await app.inject({
      method: 'POST',
      url: `/v1/leaves/requests/${halfDayReq.id}/decide`,
      headers: {
        cookie: adminCookieHeader,
        origin: webOrigin,
        'x-csrf-token': adminCsrf,
      },
      payload: {
        decision: 'approve',
        reason: 'Approved. Please coordinate handover for morning hours.',
      },
    });
    expect(approveRes.statusCode).toBe(200);
    expect(approveRes.json().request.status).toBe('approved');
    expect(approveRes.json().request.decisionReason).toBe('Approved. Please coordinate handover for morning hours.');

    // 7. Admin adjusts leave balance (Credit +2 days Comp Off)
    const adjustRes = await app.inject({
      method: 'POST',
      url: '/v1/leaves/adjust',
      headers: {
        cookie: adminCookieHeader,
        origin: webOrigin,
        'x-csrf-token': adminCsrf,
      },
      payload: {
        employeeId: ishaanInRoster.employee.id,
        leaveTypeId: cl.leaveTypeId,
        days: 2,
        type: 'credit',
        reason: 'Weekend release deployment comp-off credit',
      },
    });
    expect(adjustRes.statusCode).toBe(200);
    const updatedBalances = adjustRes.json().balances;
    const updatedCl = updatedBalances.find((b: { code: string }) => b.code === 'CL');
    expect(updatedCl.accrued).toBe(cl.accrued + 2);
  });
});
