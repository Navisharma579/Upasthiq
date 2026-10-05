import { describe, expect, it } from 'vitest';
import { createBootstrapState } from './bootstrap.js';
import { checkPassword } from './security.js';

describe('clean administrator bootstrap', () => {
  it('creates one owner and no demo or employee data; stores only a password hash', async () => {
    const state = await createBootstrapState('Root@EXAMPLE.test', 'TestOnly!123');
    expect(state.users).toHaveLength(1);
    expect(state.users[0].email).toBe('root@example.test');
    expect(state.users[0].name).toBe('Super Admin');
    expect(state.users[0].passwordHash).not.toBe('TestOnly!123');
    expect(await checkPassword('TestOnly!123', state.users[0].passwordHash)).toBe(true);

    expect(state.companies).toHaveLength(1);
    expect(state.companies[0].name).toBe('Upasthiq');

    expect(state.memberships).toHaveLength(1);
    expect(state.memberships[0].role).toBe('owner');
    expect(state.memberships[0].userId).toBe(state.users[0].id);
    expect(state.memberships[0].companyId).toBe(state.companies[0].id);

    expect(state.audit).toHaveLength(1);
    expect(state.audit[0].action).toBe('workspace.initialized');
    expect(state.audit[0].actorId).toBe(state.users[0].id);

    for (const records of [state.employees, state.sessions, state.invitations, state.punches, state.payslips, state.leaveRequests]) {
      expect(records).toHaveLength(0);
    }
    expect(JSON.stringify(state)).not.toContain('TestOnly!123');
  });

  it('rejects invalid bootstrap credentials', async () => {
    await expect(createBootstrapState('invalid', 'TestOnly!123')).rejects.toThrow('valid bootstrap email');
    await expect(createBootstrapState('a'.repeat(246) + '@test.com', 'TestOnly!123')).rejects.toThrow('valid bootstrap email'); // Length > 254
    await expect(createBootstrapState('root@example.test', 'short')).rejects.toThrow('Bootstrap password'); // Length < 8
    await expect(createBootstrapState('root@example.test', 'a'.repeat(129))).rejects.toThrow('Bootstrap password'); // Length > 128
  });
});
