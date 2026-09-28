import { describe, expect, it } from 'vitest';
import { formatDate, formatDuration, humanize, initials, validateEmployee } from './format';
import type { EmployeeInput } from '@upasthiq/contracts';

describe('web utility formatting and validation', () => {
  it('formats time duration to hh:mm:ss', () => {
    expect(formatDuration(0)).toBe('00:00:00');
    expect(formatDuration(45)).toBe('00:00:45');
    expect(formatDuration(65)).toBe('00:01:05');
    expect(formatDuration(3665)).toBe('01:01:05');
    expect(formatDuration(8 * 3600 + 30 * 60)).toBe('08:30:00');
  });
  it('computes initials correctly', () => {
    expect(initials('Aarav Mehta')).toBe('AM');
    expect(initials('Diya')).toBe('D');
    expect(initials('  Rohan  Das  ')).toBe('RD');
    expect(initials('John Paul George Ringo')).toBe('JP');
  });

  it('humanizes snake_case and dot.case strings', () => {
    expect(humanize('full_time')).toBe('Full Time');
    expect(humanize('on_leave')).toBe('On Leave');
    expect(humanize('auth.signed_in')).toBe('Auth Signed In');
  });

  it('formats calendar dates for Indian locale', () => {
    const formatted = formatDate('2026-09-01T00:00:00.000Z');
    expect(formatted).toMatch(/1\s+Sept?\.?\s+2026|01\s+Sept?\.?\s+2026|1\s+Sep\s+2026/i);
  });

  it('validates employee input fields', () => {
    const invalidInput: EmployeeInput = {
      employeeCode: '',
      firstName: '',
      lastName: '',
      email: 'not-an-email',
      department: '',
      designation: '',
      employmentType: 'full_time',
      joinedOn: '2026/09/01', // invalid format
      status: 'active',
      office: '',
      phone: '123', // too short
    };
    const errors = validateEmployee(invalidInput);
    expect(errors.employeeCode).toBeDefined();
    expect(errors.firstName).toBeDefined();
    expect(errors.lastName).toBeDefined();
    expect(errors.email).toBe('Enter a valid email address.');
    expect(errors.department).toBeDefined();
    expect(errors.designation).toBeDefined();
    expect(errors.office).toBeDefined();
    expect(errors.joinedOn).toBe('Enter a valid joining date.');
    expect(errors.phone).toBe('Use 7–24 digits, spaces or phone punctuation.');

    const validInput: EmployeeInput = {
      employeeCode: 'UP-001',
      firstName: 'Aarav',
      lastName: 'Mehta',
      email: 'aarav@demo.upasthiq.test',
      department: 'Engineering',
      designation: 'Staff Engineer',
      employmentType: 'full_time',
      joinedOn: '2026-09-01',
      status: 'active',
      office: 'Bengaluru',
      phone: '+91 98765 43210',
    };
    expect(validateEmployee(validInput)).toEqual({});
  });
});
