import { randomUUID } from 'node:crypto';
import { hashPassword } from './security.js';
import { emptyState, type State } from './store.js';

/** Creates only the requested administrator. No demo employees, payroll or attendance. */
export async function createBootstrapState(email: string, password: string): Promise<State> {
  const normalizedEmail = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail) || normalizedEmail.length > 254) {
    throw new Error('A valid bootstrap email is required.');
  }
  // The explicitly supplied initial password is accepted; normal account creation stays stricter.
  if (password.length < 8 || password.length > 128) throw new Error('Bootstrap password must contain 8–128 characters.');
  const state = emptyState();
  const companyId = randomUUID();
  const userId = randomUUID();
  state.companies.push({
    id: companyId,
    name: 'Upasthiq',
    timezone: 'Asia/Kolkata',
    currency: 'INR',
    active: true,
    subscription: {
      status: 'active',
      planId: 'enterprise',
      maxEmployees: 1000,
      features: ['attendance', 'leaves', 'payroll', 'assets', 'recruitment', 'helpdesk'],
    },
  });
  state.users.push({ id: userId, name: 'Super Admin', email: normalizedEmail, passwordHash: await hashPassword(password), active: true });
  state.memberships.push({ id: randomUUID(), companyId, userId, role: 'owner', active: true });
  state.audit.push({ id: randomUUID(), companyId, actorId: userId, actorName: 'Super Admin', action: 'workspace.initialized', targetLabel: 'Clean workspace with one Super Admin', createdAt: new Date().toISOString(), requestId: 'local-bootstrap' });
  return state;
}
