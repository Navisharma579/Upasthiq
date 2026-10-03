import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Session } from '@upasthiq/contracts';
import { buildApp } from './app.js';
import { createSeedStore, DEMO_PASSWORD, DEMO_COMPANY_ID } from './seed.js';

describe('Phase 6: HR Operations — Assets & Announcements Endpoints', () => {
  let app: FastifyInstance;
  let employeeSession: Session;
  let ownerSession: Session;

  beforeAll(async () => {
    const store = await createSeedStore();
    app = await buildApp({
      store,
      demoMode: true,
      webOrigin: 'https://upasthiq.example.test',
      mfaEncryptionKey: 'b'.repeat(64),
    });
    await app.ready();

    // Find employee user email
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
  const ownerHeaders = () => ({ authorization: `Bearer ${ownerSession.token}` });

  describe('Announcements Workflow', () => {
    let createdId = '';

    it('allows HR/Owner to publish an announcement with priority and pinned status', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/v1/announcements',
        headers: ownerHeaders(),
        payload: {
          title: 'Q4 Annual Townhall 2026',
          body: 'All hands will gather at the main campus auditorium.',
          priority: 'urgent',
          targetAudience: 'all',
          pinned: true,
        },
      });

      expect(res.statusCode).toBe(201);
      const json = res.json();
      expect(json.announcement.title).toBe('Q4 Annual Townhall 2026');
      expect(json.announcement.pinned).toBe(true);
      expect(json.announcement.priority).toBe('urgent');
      createdId = json.announcement.id;
    });

    it('allows employees to view the published announcement', async () => {
      const res = await app.inject({
        url: '/v1/announcements',
        headers: empHeaders(),
      });

      expect(res.statusCode).toBe(200);
      const items = res.json().items;
      expect(items.some((a: any) => a.id === createdId)).toBe(true);
    });

    it('prevents regular employees from publishing announcements', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/v1/announcements',
        headers: empHeaders(),
        payload: {
          title: 'Unauthorized announcement',
          body: 'This should fail.',
          priority: 'normal',
          targetAudience: 'all',
        },
      });

      expect(res.statusCode).toBe(403);
    });

    it('allows HR/Owner to delete an announcement', async () => {
      const res = await app.inject({
        method: 'DELETE',
        url: `/v1/announcements/${createdId}`,
        headers: ownerHeaders(),
      });

      expect(res.statusCode).toBe(204);

      const check = await app.inject({
        url: '/v1/announcements',
        headers: ownerHeaders(),
      });
      expect(check.json().items.some((a: any) => a.id === createdId)).toBe(false);
    });
  });

  describe('Asset Management Workflow', () => {
    let assetId = '';

    it('allows HR/Owner to register a new hardware asset into inventory', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/v1/assets',
        headers: ownerHeaders(),
        payload: {
          name: 'MacBook Pro 16 M3',
          category: 'laptop',
          serialNumber: 'C02GXYZ999',
          brand: 'Apple',
          model: 'M3 Pro',
          purchaseValue: 249000,
        },
      });

      expect(res.statusCode).toBe(201);
      const json = res.json();
      expect(json.asset.name).toBe('MacBook Pro 16 M3');
      expect(json.asset.status).toBe('available');
      assetId = json.asset.id;
    });

    it('allows HR/Owner to assign asset to an employee', async () => {
      const res = await app.inject({
        method: 'POST',
        url: `/v1/assets/${assetId}/assign`,
        headers: ownerHeaders(),
        payload: {
          employeeId: employeeSession.user.employeeId,
        },
      });

      expect(res.statusCode).toBe(200);
      const json = res.json();
      expect(json.asset.status).toBe('assigned');
      expect(json.asset.assignedTo).toBe(employeeSession.user.employeeId);
    });

    it('allows employee to view their assigned assets', async () => {
      const res = await app.inject({
        url: '/v1/assets',
        headers: empHeaders(),
      });

      expect(res.statusCode).toBe(200);
      const items = res.json().items;
      const found = items.find((a: any) => a.id === assetId);
      expect(found).toBeDefined();
      expect(found.status).toBe('assigned');
    });

    it('allows HR/Owner to mark asset as returned back to stock', async () => {
      const res = await app.inject({
        method: 'POST',
        url: `/v1/assets/${assetId}/return`,
        headers: ownerHeaders(),
      });

      expect(res.statusCode).toBe(200);
      const json = res.json();
      expect(json.asset.status).toBe('available');
      expect(json.asset.assignedTo).toBeUndefined();
    });

    it('prevents regular employees from creating or assigning assets', async () => {
      const createRes = await app.inject({
        method: 'POST',
        url: '/v1/assets',
        headers: empHeaders(),
        payload: { name: 'Illegal Asset', category: 'phone' },
      });
      expect(createRes.statusCode).toBe(403);

      const assignRes = await app.inject({
        method: 'POST',
        url: `/v1/assets/${assetId}/assign`,
        headers: empHeaders(),
        payload: { employeeId: 'some-id' },
      });
      expect(assignRes.statusCode).toBe(403);
    });
  });
});
