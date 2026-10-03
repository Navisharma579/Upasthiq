import type { Role, Session } from '@upasthiq/contracts';

export type Row = Record<string, unknown>;
export type Choice = { value: string; label: string };
export type FieldSpec = { key: string; label: string; kind?: 'email' | 'password' | 'date' | 'time' | 'number' | 'boolean' | 'multiline'; optional?: boolean; min?: number; max?: number; choices?: string[]; lookup?: string; default?: string | boolean };
export type ActionSpec = { label: string; path: string; method?: 'POST' | 'PATCH' | 'DELETE'; fields?: FieldSpec[]; roles?: Role[]; row?: boolean; confirm?: string; defaults?: Row; visible?: (row: Row, session: Session) => boolean };
export type ScreenSpec = { id: string; title: string; path: string; roles?: Role[]; employee?: boolean; collection?: string; paged?: boolean; search?: boolean; columns: string[]; actions?: ActionSpec[] };
const admins: Role[] = ['owner', 'hr'];
const approvers: Role[] = ['owner', 'hr', 'manager'];
const field = (key: string, label: string, extra: Partial<FieldSpec> = {}): FieldSpec => ({ key, label, ...extra });
const reason = field('reason', 'Reason', { kind: 'multiline', max: 250 });
const decision = [field('decision', 'Decision', { choices: ['approve', 'reject'] }), reason];
const employeeFields: FieldSpec[] = [
  field('employeeCode', 'Employee code', { max: 32 }), field('firstName', 'First name', { max: 80 }), field('lastName', 'Last name', { max: 80 }),
  field('email', 'Work email', { kind: 'email', max: 254 }), field('department', 'Department'), field('designation', 'Designation'),
  field('employmentType', 'Employment type', { choices: ['full_time', 'part_time', 'contract', 'intern'], default: 'full_time' }),
  field('joinedOn', 'Joining date (YYYY-MM-DD)', { kind: 'date' }), field('status', 'Status', { choices: ['invited', 'active', 'on_leave', 'suspended', 'exited'], default: 'active' }),
  field('office', 'Office'), field('managerId', 'Manager', { lookup: '/employees', optional: true }), field('phone', 'Phone', { optional: true, max: 25 }),
  field('address', 'Address', { optional: true, max: 250 }), field('emergencyContactName', 'Emergency contact', { optional: true }), field('emergencyContactPhone', 'Emergency phone', { optional: true, max: 25 }),
];
const announcements = [field('title', 'Title', { max: 200 }), field('body', 'Message', { kind: 'multiline', max: 10000 }), field('priority', 'Priority', { choices: ['low', 'normal', 'high', 'urgent'], default: 'normal' }), field('targetAudience', 'Audience', { choices: ['all', 'department', 'location'], default: 'all' }), field('targetValue', 'Department or office name', { optional: true, max: 120 })];
const assetFields: FieldSpec[] = [
  field('name', 'Asset name', { max: 120 }),
  field('category', 'Category', { choices: ['laptop', 'phone', 'monitor', 'keyboard', 'mouse', 'sim', 'vehicle', 'other'], default: 'laptop' }),
  field('serialNumber', 'Serial number', { optional: true, max: 80 }),
  field('brand', 'Brand', { optional: true, max: 80 }),
  field('model', 'Model', { optional: true, max: 80 }),
  field('purchaseDate', 'Purchase date (YYYY-MM-DD)', { kind: 'date', optional: true }),
  field('purchaseValue', 'Purchase value (INR)', { kind: 'number', optional: true }),
  field('warrantyExpiry', 'Warranty expiry (YYYY-MM-DD)', { kind: 'date', optional: true }),
  field('notes', 'Notes / Remarks', { kind: 'multiline', optional: true, max: 500 }),
];
const taxFields: FieldSpec[] = [
  field('financialYear', 'Financial year (e.g. 2026-2027)'), field('regime', 'Tax regime', { choices: ['new', 'old'], default: 'new' }),
  ...['grossAnnualSalary', 'epfContribution', 'ppf', 'elss', 'lifeInsurance', 'homeLoanPrincipal', 'tuitionFees', 'mediclaimSelf', 'mediclaimParents', 'nps', 'homeLoanInterest', 'monthlyRent', 'educationLoanInterest'].map(key => field(key, key.replace(/([a-z])([A-Z])/g, '$1 $2') + ' (INR)', { kind: 'number', min: 0, max: 1000000000, default: '0' })),
  field('parentsSenior', 'Parents are senior citizens', { kind: 'boolean', default: false }), field('isMetro', 'Metro city', { kind: 'boolean', default: false }), field('landlordPan', 'Landlord PAN', { optional: true, max: 10 }),
];

export const screens: ScreenSpec[] = [
  { id: 'tax', title: 'My tax declarations', path: '/me/tax-declarations', employee: true, columns: ['financialYear', 'regime', 'grossAnnualSalary', 'epfContribution', 'ppf', 'elss', 'lifeInsurance', 'homeLoanPrincipal', 'tuitionFees', 'mediclaimSelf', 'mediclaimParents', 'parentsSenior', 'nps', 'homeLoanInterest', 'monthlyRent', 'isMetro', 'landlordPan', 'educationLoanInterest', 'updatedAt'], actions: [
    { label: 'Add declaration', path: '/me/tax-declarations', method: 'PATCH', fields: taxFields },
    { label: 'Edit declaration', path: '/me/tax-declarations', method: 'PATCH', row: true, fields: taxFields },
  ] },
  { id: 'tax-review', title: 'Employee tax declarations', path: '/tax-declarations', roles: ['owner', 'hr', 'auditor'], columns: ['employee', ...taxFields.map(f => f.key), 'updatedAt'] },
  { id: 'overview', title: 'Company overview', path: '/dashboard', roles: ['owner', 'hr', 'manager', 'auditor'], columns: ['totalEmployees', 'activeEmployees', 'departments', 'pendingInvitations'] },
  { id: 'people', title: 'People', path: '/employees', roles: ['owner', 'hr', 'manager', 'auditor'], paged: true, search: true, columns: ['employeeCode', 'firstName', 'lastName', 'email', 'department', 'designation', 'status', 'role', 'office', 'joinedOn', 'phone'], actions: [
    { label: 'Add employee', path: '/employees', roles: admins, fields: [...employeeFields, field('password', 'Initial password (optional)', { kind: 'password', min: 12, max: 128, optional: true })] },
    { label: 'Edit employee', path: '/employees/:id', method: 'PATCH', roles: admins, row: true, fields: employeeFields },
    { label: 'Change role', path: '/employees/:id/role', method: 'PATCH', roles: ['owner'], row: true, fields: [field('role', 'Role', { choices: ['employee', 'hr'] })], confirm: 'This changes employee access and signs them out on all devices.' },
    { label: 'Reset password', path: '/employees/:id/reset-password', roles: admins, row: true, fields: [field('password', 'New password', { kind: 'password', min: 12, max: 128 })], visible: r => Boolean(r.hasAccount), confirm: 'This signs the employee out on every device.' },
    { label: 'Create login', path: '/employees/:id/account', roles: admins, row: true, fields: [field('password', 'Initial password', { kind: 'password', min: 12, max: 128 })], visible: r => !r.hasAccount },
    { label: 'Send invitation', path: '/invitations', roles: admins, row: true, fields: [], visible: r => !r.hasAccount, defaults: { employeeId: ':id' } },
    { label: 'Delete employee', path: '/employees/:id', method: 'DELETE', roles: admins, row: true, confirm: 'Permanently remove this employee and their login access? This cannot be undone.' },
  ] },
  { id: 'admins', title: 'Sub admins', path: '/admins', roles: ['owner'], columns: ['name', 'email', 'role', 'active'], actions: [{ label: 'Create sub admin', path: '/admins', roles: ['owner'], fields: [field('name', 'Full name', { max: 160 }), field('email', 'Email', { kind: 'email' }), field('password', 'Password', { kind: 'password', min: 12, max: 128 })] }] },
  { id: 'team-attendance', title: 'Team attendance', path: '/attendance/history', roles: ['owner', 'hr', 'manager', 'auditor'], paged: true, columns: ['employee', 'date', 'status', 'firstPunchIn', 'lastPunchOut', 'totalWorkMinutes', 'breakMinutes', 'overtimeMinutes'] },
  { id: 'shifts', title: 'My shift', path: '/me/shifts', employee: true, columns: ['shift', 'weeklyOffs', 'workDaysPerWeek', 'upcomingSchedule'] },
  { id: 'balances', title: 'Leave balances', path: '/leaves/balances', employee: true, collection: 'balances', columns: ['name', 'annualQuota', 'accrued', 'consumed', 'reserved', 'available'], actions: [
    { label: 'Adjust employee balance', path: '/leaves/adjust', roles: admins, fields: [
      field('employeeId', 'Employee', { lookup: '/employees' }),
      field('leaveTypeId', 'Leave type', { lookup: '/leaves/types' }),
      field('days', 'Number of days', { kind: 'number', min: 1, max: 60, default: '1' }),
      field('type', 'Adjustment type', { choices: ['credit', 'debit'], default: 'credit' }),
      reason,
    ] },
  ] },
  { id: 'leaves', title: 'Leave requests', path: '/leaves/requests', paged: true, columns: ['employee', 'leaveType', 'startDate', 'endDate', 'requestedDays', 'reason', 'status', 'decisionReason'], actions: [
    { label: 'Apply for leave', path: '/leaves/apply', fields: [
      field('leaveTypeId', 'Leave type', { lookup: '/leaves/types' }),
      field('startDate', 'Start date (YYYY-MM-DD)', { kind: 'date' }),
      field('endDate', 'End date (YYYY-MM-DD)', { kind: 'date' }),
      field('dayType', 'Duration', { choices: ['full', 'first_half', 'second_half'], default: 'full' }),
      reason,
    ], visible: (_r, s) => Boolean(s.user.employeeId) },
    { label: 'Cancel request', path: '/leaves/requests/:id/cancel', row: true, visible: (r,s) => r.employeeId === s.user.employeeId && ['pending', 'approved'].includes(String(r.status)), confirm: 'Cancel this leave request?' },
    { label: 'Review request', path: '/leaves/requests/:id/decide', roles: approvers, row: true, fields: decision, visible: (r,s) => r.status === 'pending' && r.employeeId !== s.user.employeeId },
  ] },
  { id: 'regularizations', title: 'Attendance requests', path: '/attendance/regularize', paged: true, columns: ['employee', 'date', 'type', 'requestedIn', 'requestedOut', 'reason', 'status', 'decisionReason'], actions: [
    { label: 'Request correction', path: '/attendance/regularize', visible: (_r,s) => Boolean(s.user.employeeId), fields: [field('date', 'Attendance date (YYYY-MM-DD)', { kind: 'date' }), field('type', 'Correction type', { choices: ['missed_punch_in', 'missed_punch_out', 'geofence_exception', 'on_duty'] }), field('requestedIn', 'Punch in (HH:mm)', { kind: 'time', optional: true }), field('requestedOut', 'Punch out (HH:mm)', { kind: 'time', optional: true }), reason] },
    { label: 'Review correction', path: '/attendance/regularize/:id/decide', roles: approvers, row: true, fields: decision, visible: (r,s) => r.status === 'pending' && r.employeeId !== s.user.employeeId },
  ] },
  { id: 'holidays', title: 'Holiday calendar', path: '/holidays', columns: ['name', 'date', 'type', 'description'] },
  { id: 'payslips', title: 'Payslips', path: '/payroll/payslips', paged: true, columns: ['employee', 'month', 'year', 'basicSalary', 'hra', 'specialAllowance', 'grossSalary', 'pfDeduction', 'taxDeduction', 'lossOfPay', 'totalDeductions', 'netPayable', 'payableDays', 'publishedAt'] },
  { id: 'payroll', title: 'Payroll processing', path: '/payroll/periods', roles: ['owner', 'hr', 'auditor'], columns: ['month', 'year', 'status', 'startDate', 'endDate', 'totalGross', 'totalNet', 'employeeCount'], actions: [
    { label: 'Calculate payroll', path: '/payroll/calculate', roles: admins, fields: [field('month', 'Month', { kind: 'number', min: 1, max: 12 }), field('year', 'Year', { kind: 'number', min: 2020, max: 2050 })] },
    { label: 'Finalize payroll', path: '/payroll/finalize', roles: admins, row: true, defaults: { periodId: ':id' }, visible: r => !['finalized', 'published'].includes(String(r.status)), confirm: 'Finalize payroll, freeze attendance for this month and publish payslips? This cannot be edited afterwards.' },
  ] },
  { id: 'documents', title: 'My documents', path: '/me/documents', employee: true, columns: ['title', 'category', 'fileName', 'fileSize', 'uploadedAt'], actions: [{ label: 'Register document', path: '/me/documents', fields: [field('title', 'Title', { max: 150 }), field('category', 'Category', { choices: ['appointment', 'id_proof', 'education', 'payslip', 'tax', 'handbook', 'other'] }), field('fileName', 'File name', { max: 150 }), field('fileSize', 'File size in bytes', { kind: 'number', min: 1, max: 25000000 })], confirm: 'The current server stores document details only. This action does not upload file contents.' }] },
  { id: 'requests', title: 'My requests', path: '/me/requests', employee: true, columns: ['type', 'title', 'date', 'status', 'details', 'approverName', 'remarks'] },
  { id: 'announcements', title: 'Announcements', path: '/announcements', paged: true, columns: ['title', 'body', 'priority', 'createdByName', 'createdAt', 'targetAudience', 'targetValue'], actions: [
    { label: 'New announcement', path: '/announcements', roles: admins, fields: announcements },
    { label: 'Edit announcement', path: '/announcements/:id', roles: admins, method: 'PATCH', row: true, fields: announcements },
    { label: 'Delete announcement', path: '/announcements/:id', roles: admins, method: 'DELETE', row: true, confirm: 'Permanently delete this announcement?' },
  ] },
  { id: 'helpdesk', title: 'Helpdesk', path: '/tickets', paged: true, columns: ['subject', 'description', 'category', 'priority', 'status', 'raisedByName', 'assignedToName', 'resolution'], actions: [
    { label: 'Raise ticket', path: '/tickets', fields: [field('subject', 'Subject', { max: 200 }), field('description', 'Describe your issue', { kind: 'multiline', min: 10, max: 5000 }), field('category', 'Category', { choices: ['payroll', 'leave', 'attendance', 'benefits', 'it_support', 'policy', 'grievance', 'other'] }), field('priority', 'Priority', { choices: ['low', 'normal', 'high'], default: 'normal' })] },
    { label: 'Reply', path: '/tickets/:id/comments', row: true, fields: [field('body', 'Reply', { kind: 'multiline', max: 3000 })] },
    { label: 'Update ticket', path: '/tickets/:id', method: 'PATCH', row: true, roles: admins, fields: [field('status', 'Status', { choices: ['open', 'in_progress', 'resolved', 'closed'] }), field('priority', 'Priority', { choices: ['low', 'normal', 'high'] }), field('resolution', 'Resolution', { kind: 'multiline', optional: true, max: 3000 })] },
  ] },
  { id: 'assets', title: 'Company assets', path: '/assets', columns: ['name', 'category', 'brand', 'model', 'serialNumber', 'status', 'assignedTo', 'assignedAt'], actions: [
    { label: 'Register asset', path: '/assets', roles: admins, fields: assetFields },
    { label: 'Edit asset', path: '/assets/:id', method: 'PATCH', roles: admins, row: true, fields: assetFields },
    { label: 'Assign asset', path: '/assets/:id/assign', method: 'POST', roles: admins, row: true, fields: [field('employeeId', 'Assign to employee', { lookup: '/employees' })] },
    { label: 'Return asset', path: '/assets/:id/return', method: 'POST', roles: admins, row: true, confirm: 'Mark this asset as returned?' },
  ] },
  { id: 'company', title: 'Company settings', path: '/company', collection: 'company', roles: ['owner'], columns: ['name', 'timezone', 'currency'], actions: [{ label: 'Edit company', path: '/company', method: 'PATCH', row: true, roles: ['owner'], fields: [field('name', 'Company name'), field('timezone', 'IANA timezone (e.g. Asia/Kolkata)', { max: 80 })] }] },
  { id: 'audit', title: 'Company activity', path: '/audit-events', roles: ['owner', 'hr', 'auditor'], paged: true, columns: ['actorName', 'action', 'targetLabel', 'createdAt'] },
];

export function visibleScreens(session: Session): ScreenSpec[] {
  return screens.filter(s => (!s.roles || s.roles.includes(session.user.role)) && (!s.employee || Boolean(session.user.employeeId)));
}
export function visibleActions(screen: ScreenSpec, session: Session, row?: Row): ActionSpec[] {
  if (!visibleScreens(session).some(s => s.id === screen.id)) return [];
  return (screen.actions ?? []).filter(a => Boolean(a.row) === Boolean(row) && (!a.roles || a.roles.includes(session.user.role)) && (!a.visible || a.visible(row ?? {}, session)));
}
export function actionBody(action: ActionSpec, values: Row, row?: Row): Row {
  const body: Row = {};
  for (const f of action.fields ?? []) {
    const value = values[f.key];
    if ((value === undefined || value === '') && f.optional) continue;
    if (f.kind === 'boolean') { body[f.key] = Boolean(value); continue; }
    const text = String(value ?? '').trim();
    if (!text) throw new Error(`${f.label} is required.`);
    if (f.kind === 'number') {
      const number = Number(text);
      if (!Number.isInteger(number) || number < (f.min ?? 0) || number > (f.max ?? Number.MAX_SAFE_INTEGER)) throw new Error(`Enter a valid ${f.label.toLowerCase()}.`);
      body[f.key] = number; continue;
    }
    if (text.length < (f.min ?? 1) || text.length > (f.max ?? 254)) throw new Error(`${f.label} must contain ${f.min ?? 1}–${f.max ?? 254} characters.`);
    if (f.kind === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)) throw new Error('Enter a valid email address.');
    if (f.kind === 'date' && (!/^\d{4}-\d{2}-\d{2}$/.test(text) || !Number.isFinite(Date.parse(text)) || new Date(text).toISOString().slice(0,10) !== text)) throw new Error('Enter a valid date as YYYY-MM-DD.');
    if (f.kind === 'time' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(text)) throw new Error('Enter a valid 24-hour time as HH:mm.');
    if (f.choices && !f.choices.includes(text)) throw new Error(`Choose a valid ${f.label.toLowerCase()}.`);
    body[f.key] = f.kind === 'password' ? String(value) : text;
  }
  if (body.startDate && body.endDate && String(body.endDate) < String(body.startDate)) throw new Error('End date must be on or after start date.');
  if (body.dayType && body.dayType !== 'full' && body.startDate !== body.endDate) throw new Error('Half-day leaves can only be applied for a single calendar day.');
  if (body.type === 'missed_punch_in' && !body.requestedIn) throw new Error('Enter the missing punch-in time.');
  if (body.type === 'missed_punch_out' && !body.requestedOut) throw new Error('Enter the missing punch-out time.');
  if (body.targetAudience && body.targetAudience !== 'all' && !body.targetValue) throw new Error('Enter the target department or office.');
  for (const [key, value] of Object.entries(action.defaults ?? {})) body[key] = value === ':id' ? row?.id : value;
  if (action.method === 'PATCH' && action.path === '/employees/:id') body.version = row?.version;
  if (action.path === '/me/tax-declarations') {
    body.version = row?.version ?? 0;
    if (row?.financialYear && body.financialYear !== row.financialYear) throw new Error('Use Add declaration to create a different financial year.');
    if (!/^20\d{2}-20\d{2}$/.test(String(body.financialYear)) || Number(String(body.financialYear).slice(5)) !== Number(String(body.financialYear).slice(0, 4)) + 1) throw new Error('Use consecutive financial years, for example 2026-2027.');
    if (body.landlordPan && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(String(body.landlordPan).toUpperCase())) throw new Error('Enter a valid landlord PAN.');
  }
  return body;
}

