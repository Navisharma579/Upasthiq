import { hashPassword } from './security.js';
import { emptyState, Store, type State } from './store.js';

export const DEMO_PASSWORD = 'DemoPass!2026';
export const DEMO_COMPANY_ID = 'company-demo';
export const SECOND_COMPANY_ID = 'company-other';

/** Entirely fictional records. Never seed outside explicit development/demo mode. */
export async function createSeedState(): Promise<State> {
  const state = emptyState();
  const passwordHash = await hashPassword(DEMO_PASSWORD);
  const now = '2026-09-01T09:00:00.000Z';
  state.companies = [
    { id: DEMO_COMPANY_ID, name: 'Upasthiq Demo', timezone: 'Asia/Kolkata', currency: 'INR', active: true },
    { id: SECOND_COMPANY_ID, name: 'Isolation Test Company', timezone: 'Asia/Kolkata', currency: 'INR', active: true },
  ];
  const profiles = [
    ['01', 'Aarav', 'Mehta', 'Engineering', 'Engineering lead', 'manager', 'manager@demo.upasthiq.test'],
    ['02', 'Diya', 'Shah', 'People', 'People partner', 'hr', 'hr@demo.upasthiq.test'],
    ['03', 'Ishaan', 'Rao', 'Engineering', 'Product engineer', 'employee', 'employee@demo.upasthiq.test'],
    ['04', 'Anaya', 'Iyer', 'Design', 'Product designer', 'employee', 'anaya@demo.upasthiq.test'],
    ['05', 'Kabir', 'Verma', 'Operations', 'Operations lead', 'employee', 'kabir@demo.upasthiq.test'],
    ['06', 'Meera', 'Nair', 'Engineering', 'QA engineer', 'employee', 'meera@demo.upasthiq.test'],
    ['07', 'Rohan', 'Das', 'Design', 'Design researcher', 'employee', 'rohan@demo.upasthiq.test'],
    ['08', 'Sana', 'Kapoor', 'Operations', 'Workplace coordinator', 'employee', 'sana@demo.upasthiq.test'],
  ] as const;
  for (const [number, firstName, lastName, department, designation, role, email] of profiles) {
    const employeeId = `employee-${number}`;
    state.employees.push({ id: employeeId, companyId: DEMO_COMPANY_ID, employeeCode: `UP-${number.padStart(3, '0')}`, firstName, lastName, email, department, designation, employmentType: 'full_time', joinedOn: `2026-0${Number(number) % 7 + 1}-01`, status: number === '07' ? 'invited' : number === '06' ? 'on_leave' : 'active', office: 'Bengaluru · Demo office', ...(department === 'Engineering' && role !== 'manager' ? { managerId: 'employee-01' } : {}), version: 1, createdAt: now, updatedAt: now });
    if (number !== '07') {
      state.users.push({ id: `user-${number}`, email, name: `${firstName} ${lastName}`, passwordHash, active: true });
      state.memberships.push({ id: `membership-${number}`, userId: `user-${number}`, companyId: DEMO_COMPANY_ID, employeeId, role, active: true });
    }
  }
  const superAdminHash = await hashPassword('Admin@123');
  const demoAdminHash = await hashPassword('Upasthiq@2026');
  state.users.push(
    { id: 'user-super-admin', name: 'Super Admin', email: 'Admin12@gmail.com', passwordHash: superAdminHash, active: true },
    { id: 'user-demo-admin', name: 'Demo Administrator', email: 'demo.admin@upasthiq.com', passwordHash: demoAdminHash, active: true },
    { id: 'user-owner', name: 'Alex Morgan', email: 'owner@demo.upasthiq.test', passwordHash, active: true },
    { id: 'user-auditor', name: 'Demo Auditor', email: 'auditor@demo.upasthiq.test', passwordHash, active: true },
    { id: 'user-other', name: 'Other Tenant Owner', email: 'owner@other.upasthiq.test', passwordHash, active: true },
  );
  state.memberships.push(
    { id: 'membership-super-admin', userId: 'user-super-admin', companyId: DEMO_COMPANY_ID, role: 'owner', active: true },
    { id: 'membership-demo-admin', userId: 'user-demo-admin', companyId: DEMO_COMPANY_ID, role: 'owner', active: true },
    { id: 'membership-owner', userId: 'user-owner', companyId: DEMO_COMPANY_ID, role: 'owner', active: true },
    { id: 'membership-auditor', userId: 'user-auditor', companyId: DEMO_COMPANY_ID, role: 'auditor', active: true },
    { id: 'membership-other', userId: 'user-other', companyId: SECOND_COMPANY_ID, role: 'owner', active: true },
  );
  state.employees.push({ id: 'employee-other', companyId: SECOND_COMPANY_ID, employeeCode: 'UP-001', firstName: 'Other', lastName: 'Employee', email: 'employee@other.upasthiq.test', department: 'Private department', designation: 'Isolation fixture', employmentType: 'full_time', joinedOn: '2026-01-01', status: 'active', office: 'Other office', version: 1, createdAt: now, updatedAt: now });
  state.locations = [
    { id: 'loc-demo-01', companyId: DEMO_COMPANY_ID, name: 'Bengaluru Tech Park', address: 'Block 4, Outer Ring Road, Bengaluru', latitude: 12.9279, longitude: 77.6833, radiusMeters: 200, active: true, createdAt: now, updatedAt: now },
    { id: 'loc-demo-02', companyId: DEMO_COMPANY_ID, name: 'Jaipur Development Center', address: 'Mahapura, SEZ, Jaipur', latitude: 26.8524, longitude: 75.7681, radiusMeters: 200, active: true, createdAt: now, updatedAt: now },
  ];
  state.shifts = [
    { id: 'shift-general', companyId: DEMO_COMPANY_ID, name: 'General Shift', code: 'GEN-0918', type: 'fixed', startTime: '09:00', endTime: '18:00', graceMinutes: 15, halfDayMinutes: 240, fullDayMinutes: 480, isOvernight: false, active: true, createdAt: now, updatedAt: now },
    { id: 'shift-night', companyId: DEMO_COMPANY_ID, name: 'Night Shift', code: 'NGT-2106', type: 'fixed', startTime: '21:00', endTime: '06:00', graceMinutes: 15, halfDayMinutes: 240, fullDayMinutes: 480, isOvernight: true, active: true, createdAt: now, updatedAt: now },
    { id: 'shift-flex', companyId: DEMO_COMPANY_ID, name: 'Core Flex Hours', code: 'FLX-0820', type: 'flexible', startTime: '08:00', endTime: '20:00', graceMinutes: 30, halfDayMinutes: 240, fullDayMinutes: 480, isOvernight: false, active: true, createdAt: now, updatedAt: now },
  ];
  state.attendancePolicies = [
    { id: 'policy-demo-default', companyId: DEMO_COMPANY_ID, name: 'Standard Geofenced Policy', allowedModes: ['office', 'remote', 'field'], geofenceEnforced: true, selfieRequired: false, overtimeEnabled: true, cutoffDay: 25, maxAccuracyMeters: 100, maxStaleSeconds: 60, paidBreakMinutes: 30, version: 1, active: true },
  ];
  state.leaveTypes = [
    { id: 'lt-cl', companyId: DEMO_COMPANY_ID, name: 'Casual Leave', code: 'CL', annualQuota: 12, carryForwardLimit: 0, sandwichRule: false, encashable: false, active: true },
    { id: 'lt-el', companyId: DEMO_COMPANY_ID, name: 'Earned Leave', code: 'EL', annualQuota: 15, carryForwardLimit: 30, sandwichRule: true, encashable: true, active: true },
    { id: 'lt-sl', companyId: DEMO_COMPANY_ID, name: 'Sick Leave', code: 'SL', annualQuota: 10, carryForwardLimit: 10, sandwichRule: false, encashable: false, active: true },
  ];
  for (const emp of state.employees.filter(e => e.companyId === DEMO_COMPANY_ID)) {
    state.leaveLedger.push(
      { id: `ledger-${emp.id}-cl`, companyId: DEMO_COMPANY_ID, employeeId: emp.id, leaveTypeId: 'lt-cl', entryType: 'OPENING_BALANCE', days: 12, reason: 'Annual opening allocation', timestamp: now },
      { id: `ledger-${emp.id}-el`, companyId: DEMO_COMPANY_ID, employeeId: emp.id, leaveTypeId: 'lt-el', entryType: 'OPENING_BALANCE', days: 15, reason: 'Annual opening allocation', timestamp: now },
      { id: `ledger-${emp.id}-sl`, companyId: DEMO_COMPANY_ID, employeeId: emp.id, leaveTypeId: 'lt-sl', entryType: 'OPENING_BALANCE', days: 10, reason: 'Annual opening allocation', timestamp: now },
    );
  }
  state.payrollPeriods = [
    { id: 'period-2026-09', companyId: DEMO_COMPANY_ID, month: 9, year: 2026, startDate: '2026-09-01', endDate: '2026-09-30', status: 'draft', totalGross: 0, totalNet: 0, totalPayableDays: 0 },
  ];
  state.audit.push({ id: 'audit-seed', companyId: DEMO_COMPANY_ID, actorId: 'system', actorName: 'Development setup', action: 'demo.initialized', targetLabel: 'Synthetic demonstration records', createdAt: now, requestId: 'seed' });
  return state;
}

export async function createSeedStore(): Promise<Store> { return new Store(await createSeedState()); }
