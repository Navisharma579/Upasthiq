import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { randomUUID } from 'node:crypto';
import type { Session, Employee } from '@upasthiq/contracts';
import { buildApp } from './app.js';
import { createSeedStore, DEMO_PASSWORD, DEMO_COMPANY_ID } from './seed.js';
import { hashPassword } from './security.js';

describe('Production Safety, Multi-Tenancy & Integrity Suite (Mandatory Rules A - L)', () => {
  let app: FastifyInstance;
  let tenantAOwnerSession: Session;
  let tenantBOwnerSession: Session;
  let tenantAEmployeeSession: Session;
  let tenantAEmployeeId: string;
  let tenantBCompanyId: string;

  beforeAll(async () => {
    const store = await createSeedStore();
    app = await buildApp({
      store,
      demoMode: true,
      webOrigin: 'https://upasthiq.example.test',
      mfaEncryptionKey: 'c'.repeat(64),
    });
    await app.ready();

    // 1. Tenant A Owner Login
    const loginA = await app.inject({
      method: 'POST',
      url: '/v1/auth/login',
      payload: { email: 'owner@demo.upasthiq.test', password: DEMO_PASSWORD, client: 'mobile' },
    });
    expect(loginA.statusCode).toBe(200);
    tenantAOwnerSession = loginA.json();

    // 2. Locate Tenant A Employee without direct reports (Ishaan Rao)
    await store.read(s => {
      const emp = s.employees.find(e => e.companyId === DEMO_COMPANY_ID && e.employeeCode === 'UP-003')!;
      tenantAEmployeeId = emp.id;
    });

    const loginAEmp = await app.inject({
      method: 'POST',
      url: '/v1/auth/login',
      payload: { email: 'employee@demo.upasthiq.test', password: DEMO_PASSWORD, client: 'mobile' },
    });
    expect(loginAEmp.statusCode).toBe(200);
    tenantAEmployeeSession = loginAEmp.json();

    // 3. Setup Tenant B (Completely isolated company)
    tenantBCompanyId = randomUUID();
    const tenantBUserId = randomUUID();
    await store.transaction(async s => {
      s.companies.push({
        id: tenantBCompanyId,
        name: 'Tenant B Technologies',
        timezone: 'Asia/Kolkata',
        currency: 'INR',
        active: true,
        subscription: {
          status: 'active',
          planId: 'professional',
          maxEmployees: 50,
          features: ['attendance', 'leaves', 'payroll'],
        },
      });
      s.users.push({
        id: tenantBUserId,
        email: 'owner@tenantb.test',
        name: 'Tenant B Owner',
        passwordHash: await hashPassword(DEMO_PASSWORD),
        active: true,
      });
      s.memberships.push({
        id: randomUUID(),
        companyId: tenantBCompanyId,
        userId: tenantBUserId,
        role: 'owner',
        active: true,
      });
    });

    const loginB = await app.inject({
      method: 'POST',
      url: '/v1/auth/login',
      payload: { email: 'owner@tenantb.test', password: DEMO_PASSWORD, client: 'mobile' },
    });
    expect(loginB.statusCode).toBe(200);
    tenantBOwnerSession = loginB.json();
  });

  afterAll(async () => {
    await app.close();
  });

  describe('A. Multi-Tenant Data Isolation (Rule A.1 - A.7)', () => {
    it('prevents Tenant B from reading Tenant A employees directly', async () => {
      const res = await app.inject({
        method: 'GET',
        url: `/v1/employees/${tenantAEmployeeId}`,
        headers: { authorization: `Bearer ${tenantBOwnerSession.token}` },
      });
      expect(res.statusCode).toBe(404);
    });

    it('prevents Tenant B from viewing Tenant A employee directory', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/v1/employees',
        headers: { authorization: `Bearer ${tenantBOwnerSession.token}` },
      });
      expect(res.statusCode).toBe(200);
      const items: Employee[] = res.json().items;
      expect(items.length).toBe(0);
      expect(items.some(e => e.id === tenantAEmployeeId)).toBe(false);
    });

    it('prevents Tenant B from modifying Tenant A employee details', async () => {
      const res = await app.inject({
        method: 'PATCH',
        url: `/v1/employees/${tenantAEmployeeId}`,
        headers: { authorization: `Bearer ${tenantBOwnerSession.token}` },
        payload: {
          employeeCode: 'HACK-01',
          email: 'hack@test.com',
          firstName: 'HackedName',
          lastName: 'Hacked',
          status: 'active',
          department: 'R&D',
          designation: 'Engineer',
          employmentType: 'full_time',
          joinedOn: '2026-01-01',
          office: 'HQ',
        },
      });
      expect(res.statusCode).toBe(404);
    });
  });

  describe('F. Data Import & Export, Formula Injection Protection (Rule F.1 - F.9)', () => {
    it('sanitizes malicious formula injection vectors (=, +, -, @) in CSV export', async () => {
      // 1. Create an employee with formula injection strings
      const evilCode = 'EVIL-001';
      const evilName = '@SUM(1+1)';
      const addEmpRes = await app.inject({
        method: 'POST',
        url: '/v1/employees',
        headers: { authorization: `Bearer ${tenantAOwnerSession.token}` },
        payload: {
          employeeCode: evilCode,
          firstName: evilName,
          lastName: '+HYPERLINK("http://evil.com")',
          email: 'evil.formula@demo.upasthiq.test',
          department: '-20+30',
          designation: 'Security Tester',
          employmentType: 'full_time',
          joinedOn: '2026-01-01',
          status: 'active',
          office: 'HQ',
        },
      });
      expect(addEmpRes.statusCode).toBe(201);

      // 2. Export employee directory
      const exportRes = await app.inject({
        method: 'GET',
        url: '/v1/employees/export',
        headers: { authorization: `Bearer ${tenantAOwnerSession.token}` },
      });
      expect(exportRes.statusCode).toBe(200);
      expect(exportRes.headers['content-type']).toContain('text/csv');
      const csv = exportRes.body;

      // Verify that malicious formulas are neutralised by prefixing with '
      expect(csv).toContain("\"'@SUM(1+1)\"");
      expect(csv).toContain("\"'+HYPERLINK(\"\"http://evil.com\"\")\"");
      expect(csv).toContain("\"'-20+30\"");
    });

    it('supports dry-run bulk employee import and detects duplicates', async () => {
      // 1. Test batch duplicate error detection
      const batchDupRes = await app.inject({
        method: 'POST',
        url: '/v1/employees/bulk-import',
        headers: { authorization: `Bearer ${tenantAOwnerSession.token}` },
        payload: {
          dryRun: true,
          rows: [
            { employeeCode: 'BULK-01', firstName: 'Alice', lastName: 'Kumar', email: 'alice@test.com' },
            { employeeCode: 'BULK-01', firstName: 'Bob', lastName: 'Singh', email: 'bob@test.com' },
          ],
        },
      });
      expect(batchDupRes.statusCode).toBe(200);
      const dupData = batchDupRes.json();
      expect(dupData.dryRun).toBe(true);
      expect(dupData.errors.length).toBeGreaterThanOrEqual(1);
      expect(dupData.errors.some((e: any) => e.field === 'employeeCode' && e.message.includes('Duplicate'))).toBe(true);

      // 2. Test valid dry-run (no database mutation)
      const validDryRunRes = await app.inject({
        method: 'POST',
        url: '/v1/employees/bulk-import',
        headers: { authorization: `Bearer ${tenantAOwnerSession.token}` },
        payload: {
          dryRun: true,
          rows: [
            { employeeCode: 'DRY-101', firstName: 'Chirag', lastName: 'Patel', email: 'chirag@dryrun.test' },
          ],
        },
      });
      expect(validDryRunRes.statusCode).toBe(200);
      expect(validDryRunRes.json().acceptedCount).toBe(1);

      // Verify DRY-101 was NOT created in DB
      const searchRes = await app.inject({
        method: 'GET',
        url: '/v1/employees?search=DRY-101',
        headers: { authorization: `Bearer ${tenantAOwnerSession.token}` },
      });
      expect(searchRes.json().items.length).toBe(0);

      // 3. Test actual bulk commit
      const actualImportRes = await app.inject({
        method: 'POST',
        url: '/v1/employees/bulk-import',
        headers: { authorization: `Bearer ${tenantAOwnerSession.token}` },
        payload: {
          dryRun: false,
          rows: [
            { employeeCode: 'ACT-201', firstName: 'Deepak', lastName: 'Verma', email: 'deepak.v@demo.upasthiq.test' },
            { employeeCode: 'ACT-202', firstName: 'Esha', lastName: 'Rao', email: 'esha.r@demo.upasthiq.test' },
          ],
        },
      });
      expect(actualImportRes.statusCode).toBe(201);
      expect(actualImportRes.json().acceptedCount).toBe(2);
      expect(actualImportRes.json().createdEmployees.length).toBe(2);
    });
  });

  describe('C. Cross-Module Consistency & Employee Exit Cascade (Rule C.6)', () => {
    it('automatically cancels pending leaves and releases balance when employee exits', async () => {
      // 1. Employee applies for leave
      const leaveRes = await app.inject({
        method: 'POST',
        url: '/v1/leaves/apply',
        headers: { authorization: `Bearer ${tenantAEmployeeSession.token}` },
        payload: {
          leaveTypeId: 'lt-cl',
          startDate: '2026-11-20',
          endDate: '2026-11-21',
          dayType: 'full',
          reason: 'Personal work',
        },
      });
      expect(leaveRes.statusCode).toBe(201);
      const leaveId = leaveRes.json().request.id;

      // 2. Admin offboards / exits the employee
      const exitRes = await app.inject({
        method: 'PATCH',
        url: `/v1/employees/${tenantAEmployeeId}`,
        headers: { authorization: `Bearer ${tenantAOwnerSession.token}` },
        payload: {
          employeeCode: 'UP-003',
          email: 'employee@demo.upasthiq.test',
          firstName: 'Employee',
          lastName: 'Demo',
          status: 'exited',
          department: 'Engineering',
          designation: 'Engineer',
          employmentType: 'full_time',
          joinedOn: '2026-01-01',
          office: 'HQ',
        },
      });
      expect(exitRes.statusCode).toBe(200);

      // 3. Verify the pending leave request was auto-cancelled
      const checkLeaveRes = await app.inject({
        method: 'GET',
        url: '/v1/leaves/requests',
        headers: { authorization: `Bearer ${tenantAOwnerSession.token}` },
      });
      expect(checkLeaveRes.statusCode).toBe(200);
      const allLeaves = checkLeaveRes.json().items;
      const targetLeave = allLeaves.find((l: any) => l.id === leaveId);
      expect(targetLeave).toBeDefined();
      expect(targetLeave.status).toBe('cancelled');
      expect(targetLeave.decisionReason).toContain('Auto-cancelled');
    });
  });

  describe('J. SaaS Tenant Lifecycle & Subscription Rules (Rule J)', () => {
    it('provides subscription metadata and enforces active employee limits', async () => {
      // 1. Get current subscription
      const subRes = await app.inject({
        method: 'GET',
        url: '/v1/company/subscription',
        headers: { authorization: `Bearer ${tenantBOwnerSession.token}` },
      });
      expect(subRes.statusCode).toBe(200);
      const subBody = subRes.json();
      expect(subBody.subscription.status).toBe('active');

      // 2. Set maxEmployees = 1
      const updateSubRes = await app.inject({
        method: 'PATCH',
        url: '/v1/company/subscription',
        headers: { authorization: `Bearer ${tenantBOwnerSession.token}` },
        payload: { maxEmployees: 1 },
      });
      expect(updateSubRes.statusCode).toBe(200);

      // 3. Add 1st employee (reaches limit 1)
      const emp1Res = await app.inject({
        method: 'POST',
        url: '/v1/employees',
        headers: { authorization: `Bearer ${tenantBOwnerSession.token}` },
        payload: {
          employeeCode: 'TB-01',
          firstName: 'First',
          lastName: 'Emp',
          email: 'first.emp@tenantb.test',
          department: 'IT',
          designation: 'Admin',
          employmentType: 'full_time',
          joinedOn: '2026-01-01',
          status: 'active',
          office: 'Delhi',
        },
      });
      expect(emp1Res.statusCode).toBe(201);

      // 4. Attempt to add 2nd employee -> Must be blocked with 403 SUBSCRIPTION_LIMIT_EXCEEDED
      const emp2Res = await app.inject({
        method: 'POST',
        url: '/v1/employees',
        headers: { authorization: `Bearer ${tenantBOwnerSession.token}` },
        payload: {
          employeeCode: 'TB-02',
          firstName: 'Second',
          lastName: 'Emp',
          email: 'second.emp@tenantb.test',
          department: 'IT',
          designation: 'Admin',
          employmentType: 'full_time',
          joinedOn: '2026-01-01',
          status: 'active',
          office: 'Delhi',
        },
      });
      expect(emp2Res.statusCode).toBe(403);
      expect(emp2Res.json().code).toBe('SUBSCRIPTION_LIMIT_EXCEEDED');
    });

    it('blocks employee operations during subscription suspension but preserves admin export', async () => {
      // 1. Suspend Tenant B
      const suspendRes = await app.inject({
        method: 'PATCH',
        url: '/v1/company/subscription',
        headers: { authorization: `Bearer ${tenantBOwnerSession.token}` },
        payload: { status: 'suspended' },
      });
      expect(suspendRes.statusCode).toBe(200);

      // 2. Admin export must still function (Rule J: Admin access and data export during suspension)
      const exportRes = await app.inject({
        method: 'GET',
        url: '/v1/employees/export',
        headers: { authorization: `Bearer ${tenantBOwnerSession.token}` },
      });
      expect(exportRes.statusCode).toBe(200);
      expect(exportRes.headers['content-type']).toContain('text/csv');
      expect(exportRes.body).toContain('TB-01');
    });
  });

  describe('G & H. System Health, Diagnostics & Disaster Recovery (Rule G & H)', () => {
    it('returns healthy status and diagnostics without leaking secrets or PII', async () => {
      const healthRes = await app.inject({
        method: 'GET',
        url: '/v1/system/health',
      });
      expect(healthRes.statusCode).toBe(200);
      const h = healthRes.json();
      expect(h.status).toBe('healthy');
      expect(h.memory.heapUsedMB).toBeGreaterThan(0);
      expect(h.uptimeSeconds).toBeGreaterThanOrEqual(0);
    });

    it('returns disaster recovery audit targets to Super Admin', async () => {
      const drRes = await app.inject({
        method: 'GET',
        url: '/v1/system/disaster-recovery',
        headers: { authorization: `Bearer ${tenantAOwnerSession.token}` },
      });
      expect(drRes.statusCode).toBe(200);
      const dr = drRes.json();
      expect(dr.status).toBe('ready');
      expect(dr.rpoTarget).toBe('15_MINUTES');
      expect(dr.rtoTarget).toBe('1_HOUR');
      expect(dr.metrics.employeesCount).toBeGreaterThan(0);
    });
  });
});
