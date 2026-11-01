import { describe, expect, it } from 'vitest';
import { Store, emptyState } from './store.js';
import { buildApp } from './app.js';

describe('Store.read() Reference Safety & Origin Security Audit', () => {
  it('blocks nested object mutations and throws TypeError during Store.read()', async () => {
    const initial = emptyState();
    initial.companies = [{ id: 'comp_1', name: 'Original Corp', timezone: 'Asia/Kolkata', currency: 'INR', active: true }];
    initial.employees = [{
      id: 'emp_1',
      companyId: 'comp_1',
      employeeCode: 'UP-001',
      firstName: 'Alice',
      lastName: 'Smith',
      email: 'alice@example.com',
      department: 'Engineering',
      designation: 'Engineer',
      employmentType: 'full_time',
      office: 'HQ',
      status: 'active',
      joinedOn: '2026-01-01',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      version: 1,
    }];
    const store = new Store(initial);

    // 1. Nested property assignment
    await expect(
      store.read(state => {
        (state.employees[0] as { firstName: string }).firstName = 'Mutated';
      })
    ).rejects.toThrow(TypeError);

    // 2. Direct state property assignment
    await expect(
      store.read(state => {
        (state as unknown as { custom: string }).custom = 'Injected';
      })
    ).rejects.toThrow(TypeError);

    // 3. Property deletion
    await expect(
      store.read(state => {
        delete (state.employees[0] as unknown as { firstName?: string }).firstName;
      })
    ).rejects.toThrow(TypeError);

    // Verify authoritative state remains completely unmutated
    await store.read(state => {
      expect(state.employees[0].firstName).toBe('Alice');
      expect((state as unknown as { custom?: string }).custom).toBeUndefined();
    });
  });

  it('blocks mutating array operations (push, splice, sort, reverse) on state collections', async () => {
    const initial = emptyState();
    initial.companies = [{ id: 'comp_1', name: 'Test Corp', timezone: 'Asia/Kolkata', currency: 'INR', active: true }];
    initial.employees = [
      { id: 'emp_2', companyId: 'comp_1', employeeCode: 'UP-002', firstName: 'Bob', lastName: 'B', email: 'bob@example.com', department: 'Eng', designation: 'Eng', employmentType: 'full_time', office: 'HQ', status: 'active', joinedOn: '2026-01-01', createdAt: '2026-01-02T00:00:00.000Z', updatedAt: '2026-01-02T00:00:00.000Z', version: 1 },
      { id: 'emp_1', companyId: 'comp_1', employeeCode: 'UP-001', firstName: 'Alice', lastName: 'A', email: 'alice@example.com', department: 'Eng', designation: 'Eng', employmentType: 'full_time', office: 'HQ', status: 'active', joinedOn: '2026-01-01', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', version: 1 },
    ];
    const store = new Store(initial);

    // Push
    await expect(
      store.read(state => {
        state.employees.push({ ...state.employees[0], id: 'emp_3' });
      })
    ).rejects.toThrow(TypeError);

    // Splice
    await expect(
      store.read(state => {
        state.employees.splice(0, 1);
      })
    ).rejects.toThrow(TypeError);

    // In-place sort on state array
    await expect(
      store.read(state => {
        state.employees.sort((a, b) => a.id.localeCompare(b.id));
      })
    ).rejects.toThrow(TypeError);

    // In-place reverse on state array
    await expect(
      store.read(state => {
        state.employees.reverse();
      })
    ).rejects.toThrow(TypeError);

    // Verify authoritative state array remains intact in original order
    await store.read(state => {
      expect(state.employees.length).toBe(2);
      expect(state.employees[0].id).toBe('emp_2');
      expect(state.employees[1].id).toBe('emp_1');
    });
  });

  it('prevents mutation of leaked references after Store.read() returns', async () => {
    const initial = emptyState();
    initial.companies = [{ id: 'comp_1', name: 'Acme', timezone: 'Asia/Kolkata', currency: 'INR', active: true }];
    const store = new Store(initial);

    // Return a direct state reference
    const leakedCompany = await store.read(state => state.companies[0]);
    expect(leakedCompany.name).toBe('Acme');

    // Attempt to mutate outside read callback
    expect(() => {
      (leakedCompany as { name: string }).name = 'Hijacked';
    }).toThrow(TypeError);

    // Verify state was not modified
    await store.read(state => {
      expect(state.companies[0].name).toBe('Acme');
    });
  });

  it('supports concurrent reads without blocking while transactions write atomically', async () => {
    const initial = emptyState();
    initial.companies = [{ id: 'comp_1', name: 'Start', timezone: 'Asia/Kolkata', currency: 'INR', active: true }];
    const store = new Store(initial);

    // 10 concurrent reads
    const reads = await Promise.all(
      Array.from({ length: 10 }, (_, i) => store.read(s => `${s.companies[0].name}_${i}`))
    );
    expect(reads.length).toBe(10);
    expect(reads[0]).toBe('Start_0');

    // Run a write transaction
    await store.transaction(state => {
      state.companies[0].name = 'Updated';
    });

    // Subsequent reads see the updated state
    const afterRead = await store.read(s => s.companies[0].name);
    expect(afterRead).toBe('Updated');
  });

  it('strictly blocks unauthorized *.vercel.app and spoofed X-Forwarded-Host headers', async () => {
    const store = new Store(emptyState());
    const app = await buildApp({
      store,
      mode: 'production',
      webOrigin: 'https://upasthiq.example.com',
    });

    // 1. Authorized project preview URL should NOT be rejected with 403 ORIGIN_DENIED
    const validPreviewRes = await app.inject({
      method: 'POST',
      url: '/v1/auth/login',
      headers: {
        origin: 'https://upasthiq-preview-123.vercel.app',
        'content-type': 'application/json',
      },
      payload: { email: 'test@example.com', password: 'Password123!', client: 'web' },
    });
    // Should get 401 INVALID_CREDENTIALS or validation, NOT 403 ORIGIN_DENIED
    expect(validPreviewRes.statusCode).not.toBe(403);

    // 2. Unauthorized third-party Vercel app MUST be blocked with 403 ORIGIN_DENIED
    const evilVercelRes = await app.inject({
      method: 'POST',
      url: '/v1/auth/login',
      headers: {
        origin: 'https://evil-attacker.vercel.app',
        'content-type': 'application/json',
      },
      payload: { email: 'test@example.com', password: 'Password123!', client: 'web' },
    });
    expect(evilVercelRes.statusCode).toBe(403);
    const evilJson = JSON.parse(evilVercelRes.payload);
    expect(evilJson.code).toBe('ORIGIN_DENIED');

    // 3. Spoofed X-Forwarded-Host header MUST NOT bypass origin validation
    const spoofedRes = await app.inject({
      method: 'POST',
      url: '/v1/auth/login',
      headers: {
        origin: 'https://evil-hacker.com',
        'x-forwarded-host': 'evil-hacker.com',
        host: 'api.upasthiq.example.com',
        'content-type': 'application/json',
      },
      payload: { email: 'test@example.com', password: 'Password123!', client: 'web' },
    });
    expect(spoofedRes.statusCode).toBe(403);
    const spoofedJson = JSON.parse(spoofedRes.payload);
    expect(spoofedJson.code).toBe('ORIGIN_DENIED');

    // 4. Spoofed X-Forwarded-Host pointing to arbitrary vercel domain
    const spoofedVercelRes = await app.inject({
      method: 'POST',
      url: '/v1/auth/login',
      headers: {
        origin: 'https://crypto-drainer.vercel.app',
        'x-forwarded-host': 'crypto-drainer.vercel.app',
        host: 'api.upasthiq.example.com',
        'content-type': 'application/json',
      },
      payload: { email: 'test@example.com', password: 'Password123!', client: 'web' },
    });
    expect(spoofedVercelRes.statusCode).toBe(403);
    expect(JSON.parse(spoofedVercelRes.payload).code).toBe('ORIGIN_DENIED');

    await app.close();
  });
});
