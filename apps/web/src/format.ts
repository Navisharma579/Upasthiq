import type { EmployeeInput } from '@upasthiq/contracts';

export const DEFAULT_TIMEZONE = 'Asia/Kolkata';

export const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map(word => word[0] || '').join('').toUpperCase();
export const humanize = (value: string) => {
  if (value === 'owner') return 'Super Admin';
  if (value === 'hr') return 'Sub Admin';
  return value.replace(/[._]/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
};

export const formatDate = (value: string, timeZone = DEFAULT_TIMEZONE) => {
  if (!value) return '—';
  try {
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      const [y, m, d] = value.split('-').map(Number);
      return new Intl.DateTimeFormat('en-IN', { timeZone, day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(Date.UTC(y, m - 1, d, 12, 0, 0)));
    }
    return new Intl.DateTimeFormat('en-IN', { timeZone, day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(value));
  } catch {
    return value;
  }
};

export const formatTime = (value: string, timeZone = DEFAULT_TIMEZONE) => {
  if (!value) return '—';
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    }).format(new Date(value));
  } catch {
    return value;
  }
};

export const formatDateTime = (value: string, timeZone = DEFAULT_TIMEZONE) => {
  if (!value) return '—';
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone,
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(new Date(value));
  } catch {
    return value;
  }
};

export function validateEmployee(input: EmployeeInput): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const [key, label] of Object.entries({ employeeCode: 'Employee ID', firstName: 'First name', lastName: 'Last name', email: 'Email', department: 'Department', designation: 'Job title', office: 'Office', joinedOn: 'Joining date' })) {
    if (!String(input[key as keyof EmployeeInput] || '').trim()) errors[key] = `${label} is required.`;
  }
  if (input.employeeCode && !/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(input.employeeCode.trim())) {
    errors.employeeCode = 'Use letters, digits, hyphens or underscores (no spaces).';
  }
  if (input.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email)) errors.email = 'Enter a valid email address.';
  if (input.joinedOn && !/^\d{4}-\d{2}-\d{2}$/.test(input.joinedOn)) errors.joinedOn = 'Enter a valid joining date.';
  if (input.phone && input.phone.trim() && !/^[+\d\s()-]{7,24}$/.test(input.phone.trim())) errors.phone = 'Use 7–24 digits, spaces or phone punctuation.';
  return errors;
}

export const formatDuration = (seconds: number) => {
  const safe = Math.max(0, Math.floor(seconds || 0));
  const h = Math.floor(safe / 3600).toString().padStart(2, '0');
  const m = Math.floor((safe % 3600) / 60).toString().padStart(2, '0');
  const s = Math.floor(safe % 60).toString().padStart(2, '0');
  return `${h}:${m}:${s}`;
};

export const formatCurrency = (amount: number, currency = 'INR') => {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency,
    maximumFractionDigits: 0,
  }).format(amount || 0);
};

/**
 * Sanitizes a spreadsheet cell to prevent CSV Formula Injection (CWE-1236).
 * Any cell starting with `=, +, -, @, \t, \r` is prefixed with a single quote (')
 * and wrapped in RFC 4180 quotes.
 */
export function sanitizeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return '""';
  let str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

/**
 * Triggers safe client-side CSV download using Blob and ObjectURL.
 */
export function downloadCsv(filename: string, csvContent: string) {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}


