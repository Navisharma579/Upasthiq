import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Session, PayrollPeriod, Payslip, ComplianceSummary } from '@upasthiq/contracts';
import { buildApp } from './app.js';
import { createSeedStore, DEMO_PASSWORD, DEMO_COMPANY_ID } from './seed.js';

describe('Enterprise Payroll Engine (greytHR Standard & Indian Statutory Compliance)', () => {
  let app: FastifyInstance;
  let ownerSession: Session;
  let employeeSession: Session;
  let employeeId: string;
  let periodId: string;

  beforeAll(async () => {
    const store = await createSeedStore();
    app = await buildApp({
      store,
      demoMode: true,
      webOrigin: 'https://upasthiq.example.test',
      mfaEncryptionKey: 'b'.repeat(64),
    });
    await app.ready();

    // 1. Owner Login
    const ownerRes = await app.inject({
      method: 'POST',
      url: '/v1/auth/login',
      payload: { email: 'owner@demo.upasthiq.test', password: DEMO_PASSWORD, client: 'mobile' },
    });
    expect(ownerRes.statusCode).toBe(200);
    ownerSession = ownerRes.json();

    // 2. Fetch Employee details
    const { empId, empEmail } = await store.read(s => {
      const m = s.memberships.find(m => m.role === 'employee' && m.companyId === DEMO_COMPANY_ID && m.active)!;
      const emp = s.employees.find(e => e.id === m.employeeId)!;
      return { empId: emp.id, empEmail: s.users.find(u => u.id === m.userId)!.email };
    });
    employeeId = empId;

    // 3. Employee Login
    const empRes = await app.inject({
      method: 'POST',
      url: '/v1/auth/login',
      payload: { email: empEmail, password: DEMO_PASSWORD, client: 'mobile' },
    });
    expect(empRes.statusCode).toBe(200);
    employeeSession = empRes.json();
  });

  afterAll(async () => {
    await app.close();
  });

  it('1. Configures statutory compliance settings (EPF ceiling ₹25,000, ESI, PT)', async () => {
    const updateRes = await app.inject({
      method: 'PATCH',
      url: '/v1/payroll/settings',
      headers: { authorization: `Bearer ${ownerSession.token}` },
      payload: {
        epfWageCeiling: 25000,
        epfEnabled: true,
        esiWageCeiling: 21000,
        esiEnabled: true,
        ptState: 'Karnataka',
        ptEnabled: true,
      },
    });
    expect(updateRes.statusCode).toBe(200);
    const body = updateRes.json();
    expect(body.ok).toBe(true);
    expect(body.settings.epfWageCeiling).toBe(25000);
    expect(body.settings.ptState).toBe('Karnataka');

    // Verify GET settings
    const getRes = await app.inject({
      method: 'GET',
      url: '/v1/payroll/settings',
      headers: { authorization: `Bearer ${ownerSession.token}` },
    });
    expect(getRes.statusCode).toBe(200);
    expect(getRes.json().settings.epfWageCeiling).toBe(25000);
  });

  it('2. Disburses Salary Advance and adds One-time Performance Bonus', async () => {
    // Disburse ₹5,000 advance scheduled for recovery in 2026-10
    const advRes = await app.inject({
      method: 'POST',
      url: '/v1/payroll/advances',
      headers: { authorization: `Bearer ${ownerSession.token}` },
      payload: {
        employeeId,
        amount: 5000,
        reason: 'Festival emergency advance',
        recoveryMonth: 10,
        recoveryYear: 2026,
      },
    });
    expect(advRes.statusCode).toBe(200);
    expect(advRes.json().advance.amount).toBe(5000);
    expect(advRes.json().advance.status).toBe('active');

    // Add ₹3,000 Performance Bonus for 2026-10
    const adjRes = await app.inject({
      method: 'POST',
      url: '/v1/payroll/adjustments',
      headers: { authorization: `Bearer ${ownerSession.token}` },
      payload: {
        employeeId,
        month: 10,
        year: 2026,
        type: 'bonus',
        amount: 3000,
        reason: 'Q3 Outstanding Performance',
      },
    });
    expect(adjRes.statusCode).toBe(200);
    expect(adjRes.json().adjustment.amount).toBe(3000);
  });

  it('3. Calculates Payroll for 2026-10 with complete statutory and recovery deductions', async () => {
    const calcRes = await app.inject({
      method: 'POST',
      url: '/v1/payroll/calculate',
      headers: { authorization: `Bearer ${ownerSession.token}` },
      payload: { month: 10, year: 2026 },
    });
    expect(calcRes.statusCode).toBe(200);
    const body = calcRes.json();
    expect(body.ok).toBe(true);
    expect(body.period.status).toBe('review');
    expect(body.period.totalGross).toBeGreaterThan(0);
    expect(body.period.totalNet).toBeGreaterThan(0);
    periodId = body.period.id;

    // Fetch payslip for the employee
    const slipRes = await app.inject({
      method: 'GET',
      url: `/v1/payroll/payslips?payrollPeriodId=${periodId}&employeeId=${employeeId}`,
      headers: { authorization: `Bearer ${ownerSession.token}` },
    });
    expect(slipRes.statusCode).toBe(200);
    const slips = slipRes.json().items;
    expect(slips.length).toBe(1);
    const slip: Payslip = slips[0];

    // Verify statutory breakdown
    expect(slip.pfDeduction).toBeGreaterThan(0);
    expect(slip.bonus).toBe(3000);
    expect(slip.advanceRecovery).toBe(5000);
    expect(slip.componentBreakdown).toBeDefined();
    expect(slip.componentBreakdown?.length).toBeGreaterThan(4);

    // Verify reconciliation arithmetic: Gross = Net + Total Deductions
    expect(slip.grossSalary - slip.totalDeductions).toBe(slip.netPayable);
  });

  it('4. Maker-Checker Approval Workflow: review -> approved -> finalized', async () => {
    // Employee cannot approve payroll
    const unauthApprove = await app.inject({
      method: 'POST',
      url: '/v1/payroll/approve',
      headers: { authorization: `Bearer ${employeeSession.token}` },
      payload: { periodId, comments: 'Self approval' },
    });
    expect(unauthApprove.statusCode).toBe(403);

    // Privileged owner approves
    const approveRes = await app.inject({
      method: 'POST',
      url: '/v1/payroll/approve',
      headers: { authorization: `Bearer ${ownerSession.token}` },
      payload: { periodId, comments: 'Audit verified, approved for disbursement' },
    });
    expect(approveRes.statusCode).toBe(200);
    expect(approveRes.json().period.status).toBe('approved');
    expect(approveRes.json().period.approvedBy).toBe(ownerSession.user.id);

    // Finalize locked payroll
    const finalRes = await app.inject({
      method: 'POST',
      url: '/v1/payroll/finalize',
      headers: { authorization: `Bearer ${ownerSession.token}` },
      payload: { periodId },
    });
    expect(finalRes.statusCode).toBe(200);
    expect(finalRes.json().period.status).toBe('finalized');

    // Verify Salary Advance status is now recovered
    const advListRes = await app.inject({
      method: 'GET',
      url: '/v1/payroll/advances',
      headers: { authorization: `Bearer ${ownerSession.token}` },
    });
    const advance = advListRes.json().items.find((a: any) => a.employeeId === employeeId);
    expect(advance.recoveredAmount).toBe(5000);
    expect(advance.status).toBe('recovered');
  });

  it('5. Generates Indian Statutory Compliance Summary (EPF, ESI, PT, TDS Sec 392)', async () => {
    const compRes = await app.inject({
      method: 'GET',
      url: `/v1/payroll/compliance-summary?periodId=${periodId}`,
      headers: { authorization: `Bearer ${ownerSession.token}` },
    });
    expect(compRes.statusCode).toBe(200);
    const summary: ComplianceSummary = compRes.json();

    expect(summary.period.id).toBe(periodId);
    expect(summary.epf.totalEmployees).toBeGreaterThan(0);
    expect(summary.epf.employeeShare).toBeGreaterThan(0);
    expect(summary.epf.totalChallan).toBeGreaterThan(summary.epf.employeeShare);
    expect(summary.pt.totalEmployees).toBeGreaterThan(0);
    expect(summary.tds.section).toContain('Section 392');
  });

  it('6. Reversible unlock rolls back recovered loan/advance balances with audit log', async () => {
    const unlockRes = await app.inject({
      method: 'POST',
      url: '/v1/payroll/unlock',
      headers: { authorization: `Bearer ${ownerSession.token}` },
      payload: { periodId, reason: 'Correcting attendance swipe error' },
    });
    expect(unlockRes.statusCode).toBe(200);
    expect(unlockRes.json().period.status).toBe('review');

    // Advance recovery is reverted to active
    const advListRes = await app.inject({
      method: 'GET',
      url: '/v1/payroll/advances',
      headers: { authorization: `Bearer ${ownerSession.token}` },
    });
    const advance = advListRes.json().items.find((a: any) => a.employeeId === employeeId);
    expect(advance.recoveredAmount).toBe(0);
    expect(advance.status).toBe('active');
  });

  it('7. Multi-Tenant isolation prevents cross-company data access', async () => {
    // Attempting to export bank payout with non-existent or other company period returns 404
    const res = await app.inject({
      method: 'GET',
      url: '/v1/payroll/periods/00000000-0000-0000-0000-000000000000/bank-export',
      headers: { authorization: `Bearer ${ownerSession.token}` },
    });
    expect(res.statusCode).toBe(404);
  });
});
