import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Session } from '@upasthiq/contracts';
import { buildApp } from './app.js';
import { createSeedStore, DEMO_PASSWORD, DEMO_COMPANY_ID } from './seed.js';

describe('Payroll Bank Salary Export (NEFT / RTGS / CSV)', () => {
  let app: FastifyInstance;
  let ownerSession: Session;
  let employeeSession: Session;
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

    // Log in as owner
    const ownerRes = await app.inject({
      method: 'POST',
      url: '/v1/auth/login',
      payload: { email: 'owner@demo.upasthiq.test', password: DEMO_PASSWORD, client: 'mobile' },
    });
    expect(ownerRes.statusCode).toBe(200);
    ownerSession = ownerRes.json();

    // Log in as employee
    const { empEmail } = await store.read((s) => {
      const m = s.memberships.find(m => m.role === 'employee' && m.companyId === DEMO_COMPANY_ID && m.active)!;
      return { empEmail: s.users.find(u => u.id === m.userId)!.email };
    });

    const empRes = await app.inject({
      method: 'POST',
      url: '/v1/auth/login',
      payload: { email: empEmail, password: DEMO_PASSWORD, client: 'mobile' },
    });
    expect(empRes.statusCode).toBe(200);
    employeeSession = empRes.json();

    // Calculate payroll for period 2026-03
    const calcRes = await app.inject({
      method: 'POST',
      url: '/v1/payroll/calculate',
      headers: { authorization: `Bearer ${ownerSession.token}` },
      payload: { month: 3, year: 2026 },
    });
    expect(calcRes.statusCode).toBe(200);
    const calcData = calcRes.json();
    periodId = calcData.period.id;
  });

  afterAll(async () => {
    await app.close();
  });

  it('allows privileged admin to export bank transfer summary in JSON', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/v1/payroll/periods/${periodId}/bank-export`,
      headers: { authorization: `Bearer ${ownerSession.token}` },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.period).toBeDefined();
    expect(body.period.id).toBe(periodId);
    expect(body.totalAmount).toBeGreaterThan(0);
    expect(body.totalBeneficiaries).toBeGreaterThan(0);
    expect(Array.isArray(body.items)).toBe(true);

    const first = body.items[0];
    expect(first.employeeCode).toBeDefined();
    expect(first.beneficiaryName).toBeDefined();
    expect(first.accountNumber).toBeDefined();
    expect(first.ifscCode).toBeDefined();
    expect(first.netPayable).toBeGreaterThan(0);
    expect(first.paymentType).toBe('NEFT');
    expect(first.narration).toContain('Salary 2026-03');
  });

  it('allows downloading bank transfer file as CSV with proper headers', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/v1/payroll/periods/${periodId}/bank-export?format=csv`,
      headers: { authorization: `Bearer ${ownerSession.token}` },
    });

    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.headers['content-disposition']).toContain('attachment; filename="Salary_Payout_2026_03.csv"');

    const csvText = res.body;
    expect(csvText).toContain('Employee Code,Beneficiary Name,Bank Name,Account Number,IFSC Code,Gross Salary,Total Deductions,Net Payable,Payment Type,Narration');
    expect(csvText).toContain('NEFT');
    expect(csvText).toContain('Salary 2026-03');
  });

  it('forbids normal employees from exporting salary bank transfer data', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/v1/payroll/periods/${periodId}/bank-export`,
      headers: { authorization: `Bearer ${employeeSession.token}` },
    });

    expect(res.statusCode).toBe(403);
    const body = res.json();
    expect(body.code).toBe('FORBIDDEN');
  });

  it('allows finalizing, querying register by periodId, and reopening via unlock', async () => {
    // 1. Query payslips for periodId
    const payslipsRes = await app.inject({
      method: 'GET',
      url: `/v1/payroll/payslips?payrollPeriodId=${periodId}`,
      headers: { authorization: `Bearer ${ownerSession.token}` },
    });
    expect(payslipsRes.statusCode).toBe(200);
    const payslipsData = payslipsRes.json();
    expect(payslipsData.items.length).toBeGreaterThan(0);
    expect(payslipsData.items[0].payrollPeriodId).toBe(periodId);
    expect(payslipsData.items[0].employee).toBeDefined();

    // 2. Finalize period
    const finalizeRes = await app.inject({
      method: 'POST',
      url: '/v1/payroll/finalize',
      headers: { authorization: `Bearer ${ownerSession.token}` },
      payload: { periodId },
    });
    expect(finalizeRes.statusCode).toBe(200);
    expect(finalizeRes.json().period.status).toBe('finalized');

    // 3. Unlock period
    const unlockRes = await app.inject({
      method: 'POST',
      url: '/v1/payroll/unlock',
      headers: { authorization: `Bearer ${ownerSession.token}` },
      payload: { periodId, reason: 'Attendance regularized late' },
    });
    expect(unlockRes.statusCode).toBe(200);
    expect(unlockRes.json().period.status).toBe('review');
  });
});
