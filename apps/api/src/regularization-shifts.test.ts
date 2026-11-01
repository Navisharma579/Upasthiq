import { describe, expect, it } from 'vitest';
import { buildApp } from './app';
import { createSeedStore, DEMO_PASSWORD } from './seed';

describe('Attendance Regularization and Shift Engine', () => {
  const webOrigin = 'http://localhost:5173';

  it('handles regularization submission, cancellation, approval with recalculation, and employee shift resolution', async () => {
    const store = await createSeedStore();
    const app = await buildApp({ store, demoMode: true, webOrigin });

    // 1. Employee login
    const empLogin = await app.inject({
      method: 'POST',
      url: '/v1/auth/login',
      headers: { origin: webOrigin },
      payload: { email: 'employee@demo.upasthiq.test', password: DEMO_PASSWORD, client: 'web' },
    });
    expect(empLogin.statusCode).toBe(200);
    const empSession = empLogin.json();
    const empCookieHeader = Array.isArray(empLogin.headers['set-cookie'])
      ? empLogin.headers['set-cookie'].join('; ')
      : empLogin.headers['set-cookie'] || '';
    const empCsrf = empSession.csrfToken;

    // 2. Submit regularization request to be cancelled
    const regToCancelRes = await app.inject({
      method: 'POST',
      url: '/v1/attendance/regularize',
      headers: {
        cookie: empCookieHeader,
        origin: webOrigin,
        'x-csrf-token': empCsrf,
      },
      payload: {
        date: '2026-11-01',
        type: 'missed_punch_in',
        requestedIn: '09:15',
        requestedOut: '18:00',
        reason: 'Network issue during punch in',
      },
    });
    expect(regToCancelRes.statusCode).toBe(201);
    const regToCancel = regToCancelRes.json().regularization;
    expect(regToCancel.status).toBe('pending');

    // 3. Employee cancels the pending request
    const cancelRes = await app.inject({
      method: 'POST',
      url: `/v1/attendance/regularize/${regToCancel.id}/cancel`,
      headers: {
        cookie: empCookieHeader,
        origin: webOrigin,
        'x-csrf-token': empCsrf,
      },
    });
    expect(cancelRes.statusCode).toBe(200);
    expect(cancelRes.json().regularization.status).toBe('cancelled');

    // 4. Submit a regularization request to be approved
    const regDate = '2026-11-01';
    const regToApproveRes = await app.inject({
      method: 'POST',
      url: '/v1/attendance/regularize',
      headers: {
        cookie: empCookieHeader,
        origin: webOrigin,
        'x-csrf-token': empCsrf,
      },
      payload: {
        date: regDate,
        type: 'on_duty',
        requestedIn: '09:00',
        requestedOut: '18:00',
        reason: 'Client meeting at external office location',
      },
    });
    expect(regToApproveRes.statusCode).toBe(201);
    const regToApprove = regToApproveRes.json().regularization;

    // 5. Admin (Owner) login
    const adminLogin = await app.inject({
      method: 'POST',
      url: '/v1/auth/login',
      headers: { origin: webOrigin },
      payload: { email: 'owner@demo.upasthiq.test', password: DEMO_PASSWORD, client: 'web' },
    });
    expect(adminLogin.statusCode).toBe(200);
    const adminSession = adminLogin.json();
    const adminCookieHeader = Array.isArray(adminLogin.headers['set-cookie'])
      ? adminLogin.headers['set-cookie'].join('; ')
      : adminLogin.headers['set-cookie'] || '';
    const adminCsrf = adminSession.csrfToken;

    // 6. Admin approves regularization
    const decideRes = await app.inject({
      method: 'POST',
      url: `/v1/attendance/regularize/${regToApprove.id}/decide`,
      headers: {
        cookie: adminCookieHeader,
        origin: webOrigin,
        'x-csrf-token': adminCsrf,
      },
      payload: {
        decision: 'approve',
        reason: 'Approved, verified client meeting documentation',
      },
    });
    expect(decideRes.statusCode).toBe(200);
    const decided = decideRes.json().regularization;
    expect(decided.status).toBe('approved');

    // 7. Verify daily attendance record was updated/recalculated
    const dailyRes = await app.inject({
      method: 'GET',
      url: `/v1/attendance/history?employeeId=${empSession.user.employeeId}&from=${regDate}&to=${regDate}`,
      headers: {
        cookie: empCookieHeader,
        origin: webOrigin,
        'x-csrf-token': empCsrf,
      },
    });
    expect(dailyRes.statusCode).toBe(200);
    const dailyItems = dailyRes.json().items;
    expect(dailyItems.length).toBe(1);
    const dayAttendance = dailyItems[0];
    expect(dayAttendance.status).toBe('present');
    expect(dayAttendance.totalWorkMinutes).toBe(540); // 09:00 to 18:00 is 9 hours = 540 min
    expect(dayAttendance.payableMinutes).toBeGreaterThanOrEqual(480);

    // 8. Custom Shift Assignment Verification
    const shiftsRes = await app.inject({
      method: 'GET',
      url: '/v1/shifts',
      headers: {
        cookie: adminCookieHeader,
        origin: webOrigin,
        'x-csrf-token': adminCsrf,
      },
    });
    expect(shiftsRes.statusCode).toBe(200);
    const shifts = shiftsRes.json().items;
    expect(shifts.length).toBeGreaterThanOrEqual(1);

    // Create a custom evening shift
    const createShiftRes = await app.inject({
      method: 'POST',
      url: '/v1/shifts',
      headers: {
        cookie: adminCookieHeader,
        origin: webOrigin,
        'x-csrf-token': adminCsrf,
      },
      payload: {
        name: 'Evening Shift',
        code: 'EVN-1422',
        type: 'fixed',
        startTime: '14:00',
        endTime: '22:00',
        graceMinutes: 15,
        halfDayMinutes: 240,
        fullDayMinutes: 480,
        isOvernight: false,
        active: true,
      },
    });
    expect(createShiftRes.statusCode).toBe(201);
    const eveningShift = createShiftRes.json().shift;

    // Fetch employee details first
    const getEmpRes = await app.inject({
      method: 'GET',
      url: `/v1/employees/${empSession.user.employeeId}`,
      headers: {
        cookie: adminCookieHeader,
        origin: webOrigin,
        'x-csrf-token': adminCsrf,
      },
    });
    expect(getEmpRes.statusCode).toBe(200);
    const existingEmp = getEmpRes.json().employee;

    // Assign employee to this evening shift
    const updateEmpRes = await app.inject({
      method: 'PATCH',
      url: `/v1/employees/${empSession.user.employeeId}`,
      headers: {
        cookie: adminCookieHeader,
        origin: webOrigin,
        'x-csrf-token': adminCsrf,
      },
      payload: {
        ...existingEmp,
        shiftId: eveningShift.id,
      },
    });
    expect(updateEmpRes.statusCode).toBe(200);
    const updatedEmp = updateEmpRes.json().employee;
    expect(updatedEmp.shiftId).toBe(eveningShift.id);

    // 9. Regularization Quota, Attachment, and Bulk Approval Verification
    const listQuotaRes = await app.inject({
      method: 'GET',
      url: '/v1/attendance/regularize',
      headers: {
        cookie: empCookieHeader,
        origin: webOrigin,
      },
    });
    expect(listQuotaRes.statusCode).toBe(200);
    const listBody = listQuotaRes.json();
    expect(listBody.quota).toBeDefined();
    expect(listBody.quota.maxAllowedPerMonth).toBe(3);
    expect(listBody.quota.usedThisMonth).toBeGreaterThanOrEqual(1);

    // Submit request with attachment
    const regWithAttachmentRes = await app.inject({
      method: 'POST',
      url: '/v1/attendance/regularize',
      headers: {
        cookie: empCookieHeader,
        origin: webOrigin,
        'x-csrf-token': empCsrf,
      },
      payload: {
        date: '2026-11-01',
        type: 'on_duty',
        requestedIn: '10:00',
        requestedOut: '19:00',
        reason: 'Client meeting at Gurugram with gate pass',
        attachmentUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      },
    });
    expect(regWithAttachmentRes.statusCode).toBe(201);
    const regWithAtt = regWithAttachmentRes.json().regularization;
    expect(regWithAtt.attachmentUrl).toBeDefined();

    // Test bulk-decide with Admin
    const bulkDecideRes = await app.inject({
      method: 'POST',
      url: '/v1/attendance/regularize/bulk-decide',
      headers: {
        cookie: adminCookieHeader,
        origin: webOrigin,
        'x-csrf-token': adminCsrf,
      },
      payload: {
        ids: [regWithAtt.id],
        decision: 'approve',
        reason: 'Bulk approved by Admin with document verification',
      },
    });
    expect(bulkDecideRes.statusCode).toBe(200);
    expect(bulkDecideRes.json().ok).toBe(true);
    expect(bulkDecideRes.json().decidedCount).toBe(1);
  });
});
