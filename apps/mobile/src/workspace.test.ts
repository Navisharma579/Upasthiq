import { describe, expect, it } from 'vitest';
import type { Session } from '@upasthiq/contracts';
import { actionBody, screens, visibleActions, visibleScreens } from './workspace';
const session = (role: Session['user']['role']): Session => ({ user: { id: 'u', name: 'User', email: 'test@example.test', role, employeeId: 'self', mfaEnabled: false }, company: { id: 'company', name: 'Company', timezone: 'Asia/Kolkata', currency: 'INR' }, csrfToken: '', expiresAt: '' });

describe('native workspace authorization and forms', () => {
  it('does not expose employee management or payroll processing to employees', () => {
    const ids = visibleScreens(session('employee')).map(s => s.id);
    for (const id of ['people', 'admins', 'payroll', 'company', 'audit', 'team-attendance']) expect(ids).not.toContain(id);
    const people = screens.find(s => s.id === 'people')!;
    expect(visibleActions(people, session('employee'), { id: 'other' })).toEqual([]);
    expect(visibleActions(people, session('manager'), { id: 'other' })).toEqual([]);
    expect(visibleActions(people, session('hr'), { id: 'other' }).some(a => a.label === 'Change role')).toBe(false);
    expect(visibleActions(people, session('owner'), { id: 'other' }).some(a => a.label === 'Change role')).toBe(true);
  });
  it('shows only self-cancel and permitted approval actions', () => {
    const leave = screens.find(s => s.id === 'leaves')!;
    expect(visibleActions(leave, session('employee'), { employeeId: 'other', status: 'pending' })).toEqual([]);
    expect(visibleActions(leave, session('employee'), { employeeId: 'self', status: 'pending' }).map(a => a.label)).toEqual(['Cancel request']);
    expect(visibleActions(leave, session('manager'), { employeeId: 'self', status: 'pending' }).some(a => a.label === 'Review request')).toBe(false);
  });
  it('preserves versions and sends only allowed fields', () => {
    const edit = screens.find(s => s.id === 'people')!.actions!.find(a => a.label === 'Edit employee')!;
    const values = { employeeCode: 'E1', firstName: 'First', lastName: 'Last', email: 'first@example.test', department: 'Team', designation: 'Engineer', employmentType: 'full_time', joinedOn: '2026-01-01', status: 'active', office: 'Office', role: 'owner', companyId: 'other' };
    const body = actionBody(edit, values, { id: 'employee', version: 7 });
    expect(body.version).toBe(7); expect(body.role).toBeUndefined(); expect(body.companyId).toBeUndefined();
  });
  it('validates dates and payroll ranges before sending a mutation', () => {
    const apply = screens.find(s => s.id === 'leaves')!.actions![0];
    expect(() => actionBody(apply, { leaveTypeId: 'annual', startDate: '2026-02-30', endDate: '2026-03-02', reason: 'Holiday' })).toThrow();
    expect(() => actionBody(apply, { leaveTypeId: 'annual', startDate: '2026-03-03', endDate: '2026-03-02', reason: 'Holiday' })).toThrow();
    expect(() => actionBody(apply, { leaveTypeId: 'annual', startDate: '2026-03-02', endDate: '2026-03-03', dayType: 'first_half', reason: 'Doctor' })).toThrow('Half-day leaves can only be applied for a single calendar day.');
    expect(actionBody(apply, { leaveTypeId: 'annual', startDate: '2026-03-02', endDate: '2026-03-02', dayType: 'first_half', reason: 'Doctor' })).toMatchObject({
      leaveTypeId: 'annual',
      startDate: '2026-03-02',
      endDate: '2026-03-02',
      dayType: 'first_half',
      reason: 'Doctor',
    });
    const calculate = screens.find(s => s.id === 'payroll')!.actions![0];
    expect(() => actionBody(calculate, { month: '13', year: '2026' })).toThrow();
    expect(actionBody(calculate, { month: '9', year: '2026' })).toEqual({ month: 9, year: 2026 });
  });
});
