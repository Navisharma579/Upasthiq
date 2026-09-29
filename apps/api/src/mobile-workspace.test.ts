import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Session } from '@upasthiq/contracts';
import { buildApp } from './app.js';
import { createSeedStore, DEMO_PASSWORD, DEMO_COMPANY_ID } from './seed.js';

describe('native and web share authorization and persisted operations', () => {
  let app: FastifyInstance;
  let mobile: Session;
  let web: Session;
  let cookie = '';
  let ownerToken = '';
  beforeAll(async () => {
    const store = await createSeedStore();
    app = await buildApp({ store, demoMode: true, webOrigin: 'https://upasthiq.example.test', mfaEncryptionKey: 'a'.repeat(64) });
    await app.ready();
    const email = await store.read(s => {
      const membership = s.memberships.find(m => m.role === 'employee' && m.companyId === DEMO_COMPANY_ID && m.active && s.employees.some(e => e.id === m.employeeId && e.status === 'active'))!;
      return s.users.find(u => u.id === membership.userId)!.email;
    });
    const login = async (email: string, client: 'web' | 'mobile') => app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email, password: DEMO_PASSWORD, client } });
    const nativeLogin = await login(email, 'mobile'); expect(nativeLogin.statusCode).toBe(200); mobile = nativeLogin.json();
    const webLogin = await login(email, 'web'); expect(webLogin.statusCode).toBe(200); web = webLogin.json();
    cookie = String(webLogin.headers['set-cookie']).split(';')[0];
    const owner = await login('owner@demo.upasthiq.test', 'mobile'); expect(owner.statusCode).toBe(200); ownerToken = owner.json().token;
  });
  afterAll(async () => { await app.close(); });
  const mobileHeaders = () => ({ authorization: `Bearer ${mobile.token}` });
  const webHeaders = () => ({ cookie, 'x-csrf-token': web.csrfToken });

  it('loads each employee workspace feature using a native bearer session', async () => {
    for (const path of ['/me/profile', '/attendance/live', '/attendance/policy', '/attendance/history', '/me/activity', '/me/shifts', '/leaves/types', '/leaves/balances', '/leaves/requests', '/attendance/regularize', '/holidays', '/payroll/payslips', '/me/documents', '/me/requests', '/announcements', '/tickets', '/me/tax-declarations']) {
      const response = await app.inject({ url: `/v1${path}`, headers: mobileHeaders() });
      expect(response.statusCode, path).toBe(200);
    }
  });
  it('shares profile edits across clients and rejects a stale edit', async () => {
    const before = (await app.inject({ url: '/v1/me/profile', headers: webHeaders() })).json().employee;
    const changed = await app.inject({ method: 'PATCH', url: '/v1/me/profile', headers: mobileHeaders(), payload: { phone: '+91 9999999999', version: before.version } });
    expect(changed.statusCode).toBe(200);
    const loaded = (await app.inject({ url: '/v1/me/profile', headers: webHeaders() })).json().employee;
    expect(loaded.phone).toBe('+91 9999999999');
    expect((await app.inject({ method: 'PATCH', url: '/v1/me/profile', headers: webHeaders(), payload: { phone: '123', version: before.version } })).statusCode).toBe(409);
  });
  it('enforces employee and tenant restrictions even for manually constructed mobile requests', async () => {
    for (const url of ['/v1/admins', '/v1/audit-events', '/v1/tax-declarations']) expect((await app.inject({ url, headers: mobileHeaders() })).statusCode).toBe(403);
    expect((await app.inject({ method: 'DELETE', url: '/v1/employees/employee-other', headers: mobileHeaders() })).statusCode).toBe(403);
    expect((await app.inject({ url: '/v1/attendance/history?employeeId=employee-other', headers: mobileHeaders() })).statusCode).toBe(403);
  });
  it('persists tax declarations across clients with ownership and version validation', async () => {
    const payload = { financialYear: '2026-2027', regime: 'new', grossAnnualSalary: 500000, version: 0 };
    const save = await app.inject({ method: 'PATCH', url: '/v1/me/tax-declarations', headers: mobileHeaders(), payload });
    expect(save.statusCode).toBe(200);
    const fromWeb = (await app.inject({ url: '/v1/me/tax-declarations', headers: webHeaders() })).json().items[0];
    expect(fromWeb.grossAnnualSalary).toBe(500000); expect(fromWeb.employeeId).toBe(mobile.user.employeeId);
    expect((await app.inject({ method: 'PATCH', url: '/v1/me/tax-declarations', headers: webHeaders(), payload })).statusCode).toBe(409);
    expect((await app.inject({ method: 'PATCH', url: '/v1/me/tax-declarations', headers: mobileHeaders(), payload: { ...payload, version: 1, employeeId: 'employee-other' } })).statusCode).toBe(400);
  });
  it('hides internal helpdesk notes from the employee while retaining their public replies', async () => {
    const create = await app.inject({ method: 'POST', url: '/v1/tickets', headers: mobileHeaders(), payload: { subject: 'Access question', description: 'Please help with my workspace access.', category: 'it_support' } });
    expect(create.statusCode).toBe(201); const id = create.json().ticket.id;
    for (const isInternal of [true, false]) expect((await app.inject({ method: 'POST', url: `/v1/tickets/${id}/comments`, headers: { authorization: `Bearer ${ownerToken}` }, payload: { body: isInternal ? 'Private HR note' : 'Public response', isInternal } })).statusCode).toBe(201);
    const employeeView = (await app.inject({ url: `/v1/tickets/${id}`, headers: mobileHeaders() })).json();
    expect(employeeView.comments.map((c: { body: string }) => c.body)).toEqual(['Public response']);
  });
});
