import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Employee, EmployeeInput } from '@upasthiq/contracts';
import { api } from './api';
import { AccountProvisionError, createEmployeeWithAccount } from './accounts';

vi.mock('./api', () => ({ api: vi.fn(), messageOf: (error: unknown) => error instanceof Error ? error.message : 'Failed' }));
const input: EmployeeInput = { employeeCode: 'E-42', firstName: 'Sam', lastName: 'Test', email: 'sam@example.test', department: 'Design', designation: 'Designer', office: 'HQ', joinedOn: '2026-09-27', status: 'active', employmentType: 'full_time' };
const employee: Employee = { ...input, id: 'employee-42', companyId: 'company-1', version: 1, createdAt: '2026-09-27', updatedAt: '2026-09-27' };
beforeEach(() => vi.clearAllMocks());
describe('employee login provisioning', () => {
  it('uses the exact selected password and the newly created employee ID', async () => {
    vi.mocked(api).mockResolvedValueOnce({ employee }).mockResolvedValueOnce({ employee: { ...employee, hasAccount: true } });
    const result = await createEmployeeWithAccount(input, '  ChosenPassword!2026  ');
    expect(api).toHaveBeenNthCalledWith(1, '/employees', { method: 'POST', body: input });
    expect(api).toHaveBeenNthCalledWith(2, '/employees/employee-42/account', { method: 'POST', body: { password: '  ChosenPassword!2026  ' } });
    expect(result.hasAccount).toBe(true);
  });
  it('preserves the created profile on account failure and retries only account setup', async () => {
    vi.mocked(api).mockResolvedValueOnce({ employee }).mockRejectedValueOnce(new Error('Email is already in use'));
    let failed: AccountProvisionError | undefined;
    try { await createEmployeeWithAccount(input, 'ChosenPassword!2026'); } catch (error) { if (error instanceof AccountProvisionError) failed = error; }
    expect(failed?.employee.id).toBe(employee.id);
    expect(failed?.message).toContain('Employee profile saved');
    vi.mocked(api).mockClear().mockResolvedValueOnce({ employee: { ...employee, hasAccount: true } });
    await createEmployeeWithAccount(input, 'ChangedPassword!2026', failed?.employee);
    expect(api).toHaveBeenCalledTimes(1);
    expect(api).toHaveBeenCalledWith('/employees/employee-42/account', { method: 'POST', body: { password: 'ChangedPassword!2026' } });
  });
  it('does not provision login when explicitly disabled', async () => {
    vi.mocked(api).mockResolvedValueOnce({ employee });
    await createEmployeeWithAccount(input);
    expect(api).toHaveBeenCalledTimes(1);
  });
});
