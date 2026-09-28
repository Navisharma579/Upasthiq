import type { Employee, EmployeeInput } from '@upasthiq/contracts';
import { api, messageOf } from './api';

export class AccountProvisionError extends Error {
  constructor(public employee: Employee, cause: unknown) {
    super(`Employee profile saved, but login access was not created: ${messageOf(cause)} Retry to enable login, or close and enable it later.`, { cause });
  }
}

// Keep the created employee on an account error so a retry cannot create a duplicate profile.
export async function createEmployeeWithAccount(input: EmployeeInput, password?: string, savedEmployee?: Employee): Promise<Employee> {
  const employee = savedEmployee ?? (await api<{employee: Employee}>('/employees', { method: 'POST', body: input })).employee;
  if (!password) return employee;
  try {
    return (await api<{employee: Employee}>(`/employees/${employee.id}/account`, { method: 'POST', body: { password } })).employee;
  } catch (error) { throw new AccountProvisionError(employee, error); }
}
