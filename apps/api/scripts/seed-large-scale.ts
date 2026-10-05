import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { hashPassword } from '../src/security.js';
import { emptyState, Store, type State } from '../src/store.js';
import type {
  Employee, UserRecord, Membership, OfficeLocation, Shift, AttendancePolicy,
  DailyAttendance, PunchEvent, WorkSession, BreakSession, AttendanceRegularization,
  LeaveType, LeaveLedgerEntry, LeaveRequest, PayrollPeriod, Payslip, CompanyHoliday,
  Ticket, TicketComment, Asset, Announcement, JobOpening, Application, OnboardingTask,
  TaxDeclaration,
} from '@upasthiq/contracts';

for (const envPath of [resolve('.env'), resolve('apps/api/.env'), resolve('../../.env')]) {
  if (existsSync(envPath)) {
    try {
      process.loadEnvFile(envPath);
      break;
    } catch {}
  }
}

const mongoUri = process.env.MONGODB_URI || process.env.MONGO_URI;
const dataFile = resolve(process.env.DATA_FILE ?? './data/development.json');
const store = mongoUri
  ? await Store.openMongo(mongoUri, async () => emptyState())
  : await Store.open(dataFile, async () => emptyState());

console.log('Connected to database. Starting large-scale corporate data generation...');

await store.transaction(async state => {
  const commonPasswordHash = await hashPassword('Admin@123');
  const nowIso = new Date().toISOString();

  // 1. Company Setup
  let companyId = state.companies[0]?.id;
  if (!companyId) {
    companyId = 'company-upasthiq-hq';
    state.companies.push({
      id: companyId,
      name: 'Upasthiq Technologies',
      timezone: 'Asia/Kolkata',
      currency: 'INR',
      active: true,
    });
  } else {
    state.companies[0].name = 'Upasthiq Technologies';
    state.companies[0].timezone = 'Asia/Kolkata';
    state.companies[0].currency = 'INR';
    state.companies[0].active = true;
  }

  // 2. Locations (Offices across key Indian tech hubs)
  state.locations = [
    {
      id: 'loc-hq-001',
      companyId,
      name: 'Headquarters (HQ)',
      address: 'Electronics City Phase 1, Bengaluru, Karnataka 560100',
      latitude: 12.8452,
      longitude: 77.6602,
      radiusMeters: 300,
      active: true,
    },
    {
      id: 'loc-mum-002',
      companyId,
      name: 'Mumbai Financial Hub (BKC)',
      address: 'G Block, Bandra Kurla Complex, Mumbai, Maharashtra 400051',
      latitude: 19.0657,
      longitude: 72.8687,
      radiusMeters: 250,
      active: true,
    },
    {
      id: 'loc-jpr-003',
      companyId,
      name: 'Jaipur Development Center',
      address: 'Malviya Industrial Area, Jaipur, Rajasthan 302017',
      latitude: 26.8524,
      longitude: 75.7681,
      radiusMeters: 300,
      active: true,
    },
    {
      id: 'loc-del-004',
      companyId,
      name: 'Delhi NCR Tech Hub',
      address: 'DLF Cyber City, Sector 24, Gurugram, Haryana 122002',
      latitude: 28.4948,
      longitude: 77.0894,
      radiusMeters: 250,
      active: true,
    },
    {
      id: 'loc-pun-005',
      companyId,
      name: 'Pune Innovation Lab',
      address: 'Hinjewadi IT Park Phase 1, Pune, Maharashtra 411057',
      latitude: 18.5913,
      longitude: 73.7389,
      radiusMeters: 250,
      active: true,
    },
    {
      id: 'loc-hyd-006',
      companyId,
      name: 'Hyderabad Delivery Center',
      address: 'HITEC City, Madhapur, Hyderabad, Telangana 500081',
      latitude: 17.4435,
      longitude: 78.3772,
      radiusMeters: 250,
      active: true,
    },
  ];

  // 3. Shifts
  state.shifts = [
    {
      id: 'shift-gen-001',
      companyId,
      name: 'General Shift',
      code: 'GEN-0918',
      type: 'fixed',
      startTime: '09:00',
      endTime: '18:00',
      graceMinutes: 15,
      halfDayMinutes: 240,
      fullDayMinutes: 480,
      isOvernight: false,
      active: true,
      createdAt: '2025-01-01T00:00:00.000Z',
      updatedAt: '2025-01-01T00:00:00.000Z',
    },
    {
      id: 'shift-morn-002',
      companyId,
      name: 'Morning Shift',
      code: 'MORN-0716',
      type: 'fixed',
      startTime: '07:00',
      endTime: '16:00',
      graceMinutes: 15,
      halfDayMinutes: 240,
      fullDayMinutes: 480,
      isOvernight: false,
      active: true,
      createdAt: '2025-01-01T00:00:00.000Z',
      updatedAt: '2025-01-01T00:00:00.000Z',
    },
    {
      id: 'shift-eve-003',
      companyId,
      name: 'Evening Shift',
      code: 'EVE-1423',
      type: 'fixed',
      startTime: '14:00',
      endTime: '23:00',
      graceMinutes: 15,
      halfDayMinutes: 240,
      fullDayMinutes: 480,
      isOvernight: false,
      active: true,
      createdAt: '2025-01-01T00:00:00.000Z',
      updatedAt: '2025-01-01T00:00:00.000Z',
    },
    {
      id: 'shift-ngt-004',
      companyId,
      name: 'Night Shift',
      code: 'NGT-2106',
      type: 'fixed',
      startTime: '21:00',
      endTime: '06:00',
      graceMinutes: 15,
      halfDayMinutes: 240,
      fullDayMinutes: 480,
      isOvernight: true,
      active: true,
      createdAt: '2025-01-01T00:00:00.000Z',
      updatedAt: '2025-01-01T00:00:00.000Z',
    },
    {
      id: 'shift-flx-005',
      companyId,
      name: 'Flexi Engineering Hours',
      code: 'FLX-1019',
      type: 'flexible',
      startTime: '10:00',
      endTime: '19:00',
      graceMinutes: 30,
      halfDayMinutes: 240,
      fullDayMinutes: 480,
      isOvernight: false,
      active: true,
      createdAt: '2025-01-01T00:00:00.000Z',
      updatedAt: '2025-01-01T00:00:00.000Z',
    },
  ];

  // 4. Attendance Policy
  state.attendancePolicies = [
    {
      id: 'policy-std-001',
      companyId,
      name: 'Standard Geofenced Attendance Policy',
      allowedModes: ['office', 'remote', 'field'],
      geofenceEnforced: true,
      selfieRequired: false,
      overtimeEnabled: true,
      cutoffDay: 25,
      maxAccuracyMeters: 300,
      maxStaleSeconds: 120,
      paidBreakMinutes: 60,
      version: 1,
      active: true,
    },
  ];

  // 5. Leave Types
  state.leaveTypes = [
    { id: 'lt-cl', companyId, name: 'Casual Leave', code: 'CL', annualQuota: 12, carryForwardLimit: 0, sandwichRule: false, encashable: false, active: true },
    { id: 'lt-el', companyId, name: 'Earned Leave', code: 'EL', annualQuota: 15, carryForwardLimit: 30, sandwichRule: true, encashable: true, active: true },
    { id: 'lt-sl', companyId, name: 'Sick Leave', code: 'SL', annualQuota: 10, carryForwardLimit: 10, sandwichRule: false, encashable: false, active: true },
    { id: 'lt-ml', companyId, name: 'Maternity Leave', code: 'ML', annualQuota: 180, carryForwardLimit: 0, sandwichRule: false, encashable: false, active: true },
    { id: 'lt-pl', companyId, name: 'Paternity Leave', code: 'PL', annualQuota: 15, carryForwardLimit: 0, sandwichRule: false, encashable: false, active: true },
    { id: 'lt-co', companyId, name: 'Compensatory Off', code: 'CO', annualQuota: 5, carryForwardLimit: 0, sandwichRule: false, encashable: false, active: true },
  ];

  // 6. Indian Gazetted & National Holidays 2026
  state.holidays = [
    { id: 'hol-01', companyId, name: 'Republic Day', date: '2026-01-26', dayOfWeek: 'Monday', type: 'national' },
    { id: 'hol-02', companyId, name: 'Maha Shivratri', date: '2026-02-15', dayOfWeek: 'Sunday', type: 'optional' },
    { id: 'hol-03', companyId, name: 'Holi', date: '2026-03-04', dayOfWeek: 'Wednesday', type: 'national' },
    { id: 'hol-04', companyId, name: 'Eid-ul-Fitr', date: '2026-03-20', dayOfWeek: 'Friday', type: 'national' },
    { id: 'hol-05', companyId, name: 'Good Friday', date: '2026-04-03', dayOfWeek: 'Friday', type: 'national' },
    { id: 'hol-06', companyId, name: 'Independence Day', date: '2026-08-15', dayOfWeek: 'Saturday', type: 'national' },
    { id: 'hol-07', companyId, name: 'Raksha Bandhan', date: '2026-08-28', dayOfWeek: 'Friday', type: 'optional' },
    { id: 'hol-08', companyId, name: 'Janmashtami', date: '2026-09-04', dayOfWeek: 'Friday', type: 'regional' },
    { id: 'hol-09', companyId, name: 'Mahatma Gandhi Jayanti', date: '2026-10-02', dayOfWeek: 'Friday', type: 'national' },
    { id: 'hol-10', companyId, name: 'Dussehra (Vijaya Dashami)', date: '2026-10-20', dayOfWeek: 'Tuesday', type: 'national' },
    { id: 'hol-11', companyId, name: 'Diwali (Deepavali)', date: '2026-11-08', dayOfWeek: 'Sunday', type: 'national' },
    { id: 'hol-12', companyId, name: 'Bhai Dooj', date: '2026-11-10', dayOfWeek: 'Tuesday', type: 'optional' },
    { id: 'hol-13', companyId, name: 'Guru Nanak Jayanti', date: '2026-11-24', dayOfWeek: 'Tuesday', type: 'national' },
    { id: 'hol-14', companyId, name: 'Christmas Day', date: '2026-12-25', dayOfWeek: 'Friday', type: 'national' },
  ];

  // 7. Full Employee Roster (28 realistic employees across departments)
  interface RawEmployeeConfig {
    id: string;
    code: string;
    first: string;
    last: string;
    email: string;
    dept: string;
    desig: string;
    role: 'owner' | 'hr' | 'manager' | 'employee';
    salary: number;
    joined: string;
    office: string;
    managerId?: string;
    shiftId: string;
    phone: string;
    bankName: string;
    bankAcc: string;
    ifsc: string;
    pan: string;
    uan: string;
    address: string;
  }

  const employeeConfigs: RawEmployeeConfig[] = [
    // --- Leadership & Heads ---
    {
      id: 'sa-emp-001',
      code: 'SA-001',
      first: 'Super',
      last: 'Admin',
      email: 'Admin12@gmail.com',
      dept: 'Executive Management',
      desig: 'Chief Executive Officer & MD',
      role: 'owner',
      salary: 280000,
      joined: '2024-01-01',
      office: 'Headquarters (HQ)',
      shiftId: 'shift-gen-001',
      phone: '9602370791',
      bankName: 'HDFC Bank',
      bankAcc: '50100234567890',
      ifsc: 'HDFC0000123',
      pan: 'ABCDE1111A',
      uan: '100987654001',
      address: 'Prestige Lakeside Habitat, Varthur, Bengaluru 560087',
    },
    {
      id: 'emp-lead-01',
      code: 'UP-002',
      first: 'Rajesh',
      last: 'Malhotra',
      email: 'rajesh.eng@upasthiq.com',
      dept: 'Engineering',
      desig: 'VP of Engineering',
      role: 'manager',
      salary: 250000,
      joined: '2024-03-01',
      office: 'Headquarters (HQ)',
      managerId: 'sa-emp-001',
      shiftId: 'shift-gen-001',
      phone: '9820123456',
      bankName: 'ICICI Bank',
      bankAcc: '001105012345',
      ifsc: 'ICIC0000011',
      pan: 'BCDEF2222B',
      uan: '100987654002',
      address: 'Indiranagar 100ft Road, Bengaluru 560038',
    },
    {
      id: 'emp-lead-02',
      code: 'UP-003',
      first: 'Priya',
      last: 'Singhania',
      email: 'priya.hr@upasthiq.com',
      dept: 'Human Resources',
      desig: 'Head of People & Culture',
      role: 'hr',
      salary: 195000,
      joined: '2024-04-15',
      office: 'Headquarters (HQ)',
      managerId: 'sa-emp-001',
      shiftId: 'shift-gen-001',
      phone: '9811234567',
      bankName: 'Kotak Mahindra Bank',
      bankAcc: '781203456789',
      ifsc: 'KKBK0000123',
      pan: 'CDEFG3333C',
      uan: '100987654003',
      address: 'Koramangala 4th Block, Bengaluru 560034',
    },
    {
      id: 'emp-lead-03',
      code: 'UP-004',
      first: 'Sneha',
      last: 'Reddy',
      email: 'sneha.product@upasthiq.com',
      dept: 'Product Management',
      desig: 'Director of Product',
      role: 'manager',
      salary: 220000,
      joined: '2024-06-01',
      office: 'Headquarters (HQ)',
      managerId: 'sa-emp-001',
      shiftId: 'shift-flx-005',
      phone: '9845123456',
      bankName: 'Axis Bank',
      bankAcc: '918020012345678',
      ifsc: 'UTIB0000123',
      pan: 'DEFGH4444D',
      uan: '100987654004',
      address: 'HSR Layout Sector 2, Bengaluru 560102',
    },
    {
      id: 'emp-lead-04',
      code: 'UP-005',
      first: 'Amit',
      last: 'Patel',
      email: 'amit.sales@upasthiq.com',
      dept: 'Sales & Growth',
      desig: 'VP of Global Enterprise Sales',
      role: 'manager',
      salary: 240000,
      joined: '2024-05-10',
      office: 'Mumbai Financial Hub (BKC)',
      managerId: 'sa-emp-001',
      shiftId: 'shift-gen-001',
      phone: '9822334455',
      bankName: 'HDFC Bank',
      bankAcc: '50100456789123',
      ifsc: 'HDFC0000456',
      pan: 'EFGHI5555E',
      uan: '100987654005',
      address: 'Pali Hill, Bandra West, Mumbai 400050',
    },
    {
      id: 'emp-lead-05',
      code: 'UP-006',
      first: 'Vikram',
      last: 'Sethi',
      email: 'vikram.finance@upasthiq.com',
      dept: 'Finance & Accounts',
      desig: 'Financial Controller & Tax Head',
      role: 'manager',
      salary: 210000,
      joined: '2024-02-15',
      office: 'Headquarters (HQ)',
      managerId: 'sa-emp-001',
      shiftId: 'shift-gen-001',
      phone: '9819876543',
      bankName: 'State Bank of India',
      bankAcc: '30456789012',
      ifsc: 'SBIN0000691',
      pan: 'FGHIJ6666F',
      uan: '100987654006',
      address: 'Whitefield Main Road, Bengaluru 560066',
    },

    // --- Engineering Team (under Rajesh Malhotra) ---
    {
      id: 'fad89ca5-2156-4b66-b50c-3c12ba7d167e', // Navartan Sharma (Preserved ID)
      code: 'OS-076',
      first: 'Navartan',
      last: 'Sharma',
      email: 'navartansharma41@gmail.com',
      dept: 'Engineering',
      desig: 'Lead Backend Systems Engineer',
      role: 'employee',
      salary: 145000,
      joined: '2024-08-01',
      office: 'Headquarters (HQ)',
      managerId: 'emp-lead-01',
      shiftId: 'shift-gen-001',
      phone: '7877082748',
      bankName: 'HDFC Bank',
      bankAcc: '50100987654321',
      ifsc: 'HDFC0001234',
      pan: 'GHIJK7777G',
      uan: '100987654076',
      address: 'Electronic City Phase 1, Bengaluru 560100',
    },
    {
      id: 'emp-eng-02',
      code: 'UP-008',
      first: 'Arjun',
      last: 'Nair',
      email: 'arjun.nair@upasthiq.com',
      dept: 'Engineering',
      desig: 'Staff DevOps & Cloud Architect',
      role: 'employee',
      salary: 160000,
      joined: '2024-09-15',
      office: 'Headquarters (HQ)',
      managerId: 'emp-lead-01',
      shiftId: 'shift-gen-001',
      phone: '9847123987',
      bankName: 'Axis Bank',
      bankAcc: '918020087654321',
      ifsc: 'UTIB0000123',
      pan: 'HIJKL8888H',
      uan: '100987654008',
      address: 'Bellandur EcoSpace, Bengaluru 560103',
    },
    {
      id: 'emp-eng-03',
      code: 'UP-009',
      first: 'Deepa',
      last: 'Krishnan',
      email: 'deepa.k@upasthiq.com',
      dept: 'Engineering',
      desig: 'Frontend Architect (React/RN)',
      role: 'employee',
      salary: 135000,
      joined: '2025-01-10',
      office: 'Headquarters (HQ)',
      managerId: 'emp-lead-01',
      shiftId: 'shift-flx-005',
      phone: '9840192837',
      bankName: 'ICICI Bank',
      bankAcc: '001105098765',
      ifsc: 'ICIC0000011',
      pan: 'IJKLM9999I',
      uan: '100987654009',
      address: 'Sarjapur Road, Bengaluru 560035',
    },
    {
      id: 'emp-eng-04',
      code: 'UP-010',
      first: 'Tanmay',
      last: 'Joshi',
      email: 'tanmay.j@upasthiq.com',
      dept: 'Engineering',
      desig: 'Senior Full Stack SDE II',
      role: 'employee',
      salary: 115000,
      joined: '2025-02-01',
      office: 'Pune Innovation Lab',
      managerId: 'emp-lead-01',
      shiftId: 'shift-gen-001',
      phone: '9823145678',
      bankName: 'Kotak Mahindra Bank',
      bankAcc: '781203987654',
      ifsc: 'KKBK0000456',
      pan: 'JKLMN1010J',
      uan: '100987654010',
      address: 'Wakad, PCMC, Pune 411057',
    },
    {
      id: 'emp-eng-05',
      code: 'UP-011',
      first: 'Rohit',
      last: 'Verma',
      email: 'rohit.v@upasthiq.com',
      dept: 'Engineering',
      desig: 'Mobile Applications Engineer',
      role: 'employee',
      salary: 95000,
      joined: '2025-04-01',
      office: 'Delhi NCR Tech Hub',
      managerId: 'emp-lead-01',
      shiftId: 'shift-gen-001',
      phone: '9810987654',
      bankName: 'HDFC Bank',
      bankAcc: '50100765432198',
      ifsc: 'HDFC0000789',
      pan: 'KLMNO2020K',
      uan: '100987654011',
      address: 'Sector 56, Golf Course Road, Gurugram 122011',
    },
    {
      id: 'emp-eng-06',
      code: 'UP-012',
      first: 'Pooja',
      last: 'Chawla',
      email: 'pooja.c@upasthiq.com',
      dept: 'Engineering',
      desig: 'Lead Automation SDET',
      role: 'employee',
      salary: 110000,
      joined: '2025-03-15',
      office: 'Headquarters (HQ)',
      managerId: 'emp-lead-01',
      shiftId: 'shift-gen-001',
      phone: '9811876543',
      bankName: 'State Bank of India',
      bankAcc: '30456789123',
      ifsc: 'SBIN0000123',
      pan: 'LMNOP3030L',
      uan: '100987654012',
      address: 'BTM Layout 2nd Stage, Bengaluru 560076',
    },
    {
      id: 'emp-eng-07',
      code: 'UP-013',
      first: 'Kunal',
      last: 'Sen',
      email: 'kunal.s@upasthiq.com',
      dept: 'Engineering',
      desig: 'Data & ETL Pipeline Specialist',
      role: 'employee',
      salary: 105000,
      joined: '2025-05-01',
      office: 'Hyderabad Delivery Center',
      managerId: 'emp-lead-01',
      shiftId: 'shift-gen-001',
      phone: '9849123456',
      bankName: 'Axis Bank',
      bankAcc: '918020054321987',
      ifsc: 'UTIB0000456',
      pan: 'MNOPQ4040M',
      uan: '100987654013',
      address: 'Kondapur, Hyderabad 500084',
    },
    {
      id: '41da1761-1211-452d-9cc2-ccd0e56d9f0b', // Hitesh Sharma (Preserved ID)
      code: 'OS-98',
      first: 'Hitesh',
      last: 'Sharma',
      email: 'hitesh12@gmail.com',
      dept: 'Engineering',
      desig: 'Software & UI Engineer',
      role: 'employee',
      salary: 75000,
      joined: '2025-01-15',
      office: 'Jaipur Development Center',
      managerId: 'emp-lead-01',
      shiftId: 'shift-gen-001',
      phone: '9680171081',
      bankName: 'HDFC Bank',
      bankAcc: '50100981726354',
      ifsc: 'HDFC0000234',
      pan: 'NOPQR5050N',
      uan: '100987654098',
      address: 'Vaishali Nagar, Jaipur 302021',
    },

    // --- Product & UI/UX Design (under Sneha Reddy) ---
    {
      id: 'b8a8915d-ec5d-41eb-8378-35517b83f71b', // Bina Sharma (Preserved ID)
      code: 'OS-77',
      first: 'Bina',
      last: 'Sharma',
      email: 'binasharma0701@gmail.com',
      dept: 'Product Management',
      desig: 'Lead Product Experience Designer',
      role: 'employee',
      salary: 125000,
      joined: '2024-09-01',
      office: 'Jaipur Development Center',
      managerId: 'emp-lead-03',
      shiftId: 'shift-flx-005',
      phone: '9602370791',
      bankName: 'ICICI Bank',
      bankAcc: '001105077777',
      ifsc: 'ICIC0000077',
      pan: 'OPQRS6060O',
      uan: '100987654077',
      address: 'Malviya Nagar, Jaipur 302017',
    },
    {
      id: 'emp-prd-02',
      code: 'UP-015',
      first: 'Neha',
      last: 'Kulkarni',
      email: 'neha.pm@upasthiq.com',
      dept: 'Product Management',
      desig: 'Senior Technical Product Manager',
      role: 'employee',
      salary: 140000,
      joined: '2024-11-01',
      office: 'Headquarters (HQ)',
      managerId: 'emp-lead-03',
      shiftId: 'shift-gen-001',
      phone: '9820567890',
      bankName: 'HDFC Bank',
      bankAcc: '50100345678901',
      ifsc: 'HDFC0000123',
      pan: 'PQRST7070P',
      uan: '100987654015',
      address: 'Jayanagar 4th Block, Bengaluru 560011',
    },
    {
      id: 'emp-prd-03',
      code: 'UP-016',
      first: 'Ritu',
      last: 'Agarwal',
      email: 'ritu.design@upasthiq.com',
      dept: 'Product Management',
      desig: 'Visual & Design Systems Designer',
      role: 'employee',
      salary: 85000,
      joined: '2025-06-01',
      office: 'Delhi NCR Tech Hub',
      managerId: 'emp-lead-03',
      shiftId: 'shift-flx-005',
      phone: '9818765432',
      bankName: 'Axis Bank',
      bankAcc: '918020034567890',
      ifsc: 'UTIB0000234',
      pan: 'QRSTU8080Q',
      uan: '100987654016',
      address: 'Noida Sector 62, Uttar Pradesh 201309',
    },
    {
      id: 'emp-prd-04',
      code: 'UP-017',
      first: 'Siddharth',
      last: 'Bose',
      email: 'siddharth.b@upasthiq.com',
      dept: 'Product Management',
      desig: 'UX Researcher & Anthropologist',
      role: 'employee',
      salary: 90000,
      joined: '2025-07-15',
      office: 'Headquarters (HQ)',
      managerId: 'emp-lead-03',
      shiftId: 'shift-gen-001',
      phone: '9830123456',
      bankName: 'Kotak Mahindra Bank',
      bankAcc: '781203567890',
      ifsc: 'KKBK0000123',
      pan: 'RSTUV9090R',
      uan: '100987654017',
      address: 'JP Nagar 7th Phase, Bengaluru 560078',
    },

    // --- Human Resources & People Ops (under Priya Singhania) ---
    {
      id: 'emp-hr-01',
      code: 'UP-018',
      first: 'Gaurav',
      last: 'Mehta',
      email: 'gaurav.ops@upasthiq.com',
      dept: 'Human Resources',
      desig: 'Assistant Manager - HR Operations & Payroll',
      role: 'hr',
      salary: 115000,
      joined: '2024-05-01',
      office: 'Headquarters (HQ)',
      managerId: 'emp-lead-02',
      shiftId: 'shift-gen-001',
      phone: '9821456789',
      bankName: 'HDFC Bank',
      bankAcc: '50100876543210',
      ifsc: 'HDFC0000123',
      pan: 'STUVW0101S',
      uan: '100987654018',
      address: 'Kalyan Nagar, HRBR Layout, Bengaluru 560043',
    },
    {
      id: 'emp-hr-02',
      code: 'UP-019',
      first: 'Ananya',
      last: 'Roy',
      email: 'ananya.recruiter@upasthiq.com',
      dept: 'Human Resources',
      desig: 'Senior Technical Talent Partner',
      role: 'employee',
      salary: 92000,
      joined: '2025-02-15',
      office: 'Headquarters (HQ)',
      managerId: 'emp-lead-02',
      shiftId: 'shift-gen-001',
      phone: '9831987654',
      bankName: 'ICICI Bank',
      bankAcc: '001105023456',
      ifsc: 'ICIC0000011',
      pan: 'TUVWX1212T',
      uan: '100987654019',
      address: 'Bannerghatta Road, Bengaluru 560076',
    },
    {
      id: 'emp-hr-03',
      code: 'UP-020',
      first: 'Shweta',
      last: 'Tiwari',
      email: 'shweta.hr@upasthiq.com',
      dept: 'Human Resources',
      desig: 'People Experience & Culture Specialist',
      role: 'employee',
      salary: 78000,
      joined: '2025-08-01',
      office: 'Mumbai Financial Hub (BKC)',
      managerId: 'emp-lead-02',
      shiftId: 'shift-gen-001',
      phone: '9820765432',
      bankName: 'Axis Bank',
      bankAcc: '918020078901234',
      ifsc: 'UTIB0000045',
      pan: 'UVWXY2323U',
      uan: '100987654020',
      address: 'Andheri East, Mumbai 400069',
    },

    // --- Sales & Enterprise Growth (under Amit Patel) ---
    {
      id: 'emp-sal-01',
      code: 'UP-021',
      first: 'Raghav',
      last: 'Khanna',
      email: 'raghav.sales@upasthiq.com',
      dept: 'Sales & Growth',
      desig: 'Enterprise Strategic Account Executive',
      role: 'employee',
      salary: 135000,
      joined: '2024-07-01',
      office: 'Mumbai Financial Hub (BKC)',
      managerId: 'emp-lead-04',
      shiftId: 'shift-gen-001',
      phone: '9819123456',
      bankName: 'HDFC Bank',
      bankAcc: '50100654321098',
      ifsc: 'HDFC0000456',
      pan: 'VWXYZ3434V',
      uan: '100987654021',
      address: 'Powai Hiranandani, Mumbai 400076',
    },
    {
      id: 'emp-sal-02',
      code: 'UP-022',
      first: 'Divya',
      last: 'Nambiar',
      email: 'divya.sales@upasthiq.com',
      dept: 'Sales & Growth',
      desig: 'Pre-Sales Principal Architect',
      role: 'employee',
      salary: 125000,
      joined: '2025-01-05',
      office: 'Headquarters (HQ)',
      managerId: 'emp-lead-04',
      shiftId: 'shift-gen-001',
      phone: '9845876543',
      bankName: 'Kotak Mahindra Bank',
      bankAcc: '781203678901',
      ifsc: 'KKBK0000123',
      pan: 'WXYZA4545W',
      uan: '100987654022',
      address: 'Cunningham Road, Bengaluru 560052',
    },
    {
      id: 'emp-sal-03',
      code: 'UP-023',
      first: 'Harish',
      last: 'Rao',
      email: 'harish.bdr@upasthiq.com',
      dept: 'Sales & Growth',
      desig: 'Outbound BDR Specialist',
      role: 'employee',
      salary: 68000,
      joined: '2025-06-15',
      office: 'Hyderabad Delivery Center',
      managerId: 'emp-lead-04',
      shiftId: 'shift-gen-001',
      phone: '9848123456',
      bankName: 'State Bank of India',
      bankAcc: '30456789456',
      ifsc: 'SBIN0000890',
      pan: 'XYZAB5656X',
      uan: '100987654023',
      address: 'Gachibowli, Hyderabad 500032',
    },

    // --- Finance & Statutory Accounts (under Vikram Sethi) ---
    {
      id: 'emp-fin-01',
      code: 'UP-024',
      first: 'Sunita',
      last: 'Deshmukh',
      email: 'sunita.finance@upasthiq.com',
      dept: 'Finance & Accounts',
      desig: 'Senior Payroll & Direct Tax Lead',
      role: 'employee',
      salary: 105000,
      joined: '2024-04-01',
      office: 'Headquarters (HQ)',
      managerId: 'emp-lead-05',
      shiftId: 'shift-gen-001',
      phone: '9820987654',
      bankName: 'HDFC Bank',
      bankAcc: '50100543210987',
      ifsc: 'HDFC0000123',
      pan: 'YZABC6767Y',
      uan: '100987654024',
      address: 'Malleshwaram 8th Cross, Bengaluru 560003',
    },
    {
      id: 'emp-fin-02',
      code: 'UP-025',
      first: 'Mayank',
      last: 'Bansal',
      email: 'mayank.finance@upasthiq.com',
      dept: 'Finance & Accounts',
      desig: 'Financial Analyst - FP&A',
      role: 'employee',
      salary: 82000,
      joined: '2025-03-01',
      office: 'Delhi NCR Tech Hub',
      managerId: 'emp-lead-05',
      shiftId: 'shift-gen-001',
      phone: '9811456789',
      bankName: 'ICICI Bank',
      bankAcc: '001105045678',
      ifsc: 'ICIC0000234',
      pan: 'ZABCD7878Z',
      uan: '100987654025',
      address: 'South Extension Part II, New Delhi 110049',
    },

    // --- Workplace IT & Administration ---
    {
      id: 'emp-ops-01',
      code: 'UP-026',
      first: 'Tarun',
      last: 'Gill',
      email: 'tarun.it@upasthiq.com',
      dept: 'Workplace Operations',
      desig: 'Systems & Network Admin Specialist',
      role: 'employee',
      salary: 75000,
      joined: '2024-08-15',
      office: 'Headquarters (HQ)',
      managerId: 'sa-emp-001',
      shiftId: 'shift-gen-001',
      phone: '9810123456',
      bankName: 'Axis Bank',
      bankAcc: '918020089012345',
      ifsc: 'UTIB0000123',
      pan: 'ABCDE8989A',
      uan: '100987654026',
      address: 'Kudlu Gate, Hosur Road, Bengaluru 560068',
    },
    {
      id: 'emp-ops-02',
      code: 'UP-027',
      first: 'Kavita',
      last: 'Pillai',
      email: 'kavita.ops@upasthiq.com',
      dept: 'Workplace Operations',
      desig: 'Facilities & Workplace Experience Lead',
      role: 'employee',
      salary: 88000,
      joined: '2024-09-01',
      office: 'Headquarters (HQ)',
      managerId: 'sa-emp-001',
      shiftId: 'shift-gen-001',
      phone: '9845345678',
      bankName: 'Kotak Mahindra Bank',
      bankAcc: '781203789012',
      ifsc: 'KKBK0000123',
      pan: 'BCDEF9090B',
      uan: '100987654027',
      address: 'Kaggadasapura, C.V. Raman Nagar, Bengaluru 560093',
    },
  ];

  // Re-populate state.employees, state.users, and state.memberships
  state.employees = [];
  state.users = [];
  state.memberships = [];

  for (const c of employeeConfigs) {
    const empRecord: Employee = {
      id: c.id,
      companyId,
      employeeCode: c.code,
      firstName: c.first,
      lastName: c.last,
      email: c.email.toLowerCase(),
      department: c.dept,
      designation: c.desig,
      employmentType: 'full_time',
      joinedOn: c.joined,
      status: 'active',
      office: c.office,
      managerId: c.managerId,
      shiftId: c.shiftId,
      phone: c.phone,
      bankName: c.bankName,
      bankAccountNumber: c.bankAcc,
      bankIfsc: c.ifsc,
      panNumber: c.pan,
      uanNumber: c.uan,
      monthlySalary: c.salary,
      address: c.address,
      emergencyContactName: `${c.first}'s Family Contact`,
      emergencyContactPhone: '9988776655',
      role: c.role,
      version: 1,
      createdAt: `${c.joined}T09:00:00.000Z`,
      updatedAt: nowIso,
    };
    state.employees.push(empRecord);

    const userId = `user-${c.code.toLowerCase().replace('-', '')}`;
    const userRecord: UserRecord = {
      id: userId,
      name: `${c.first} ${c.last}`.trim(),
      email: c.email.toLowerCase(),
      passwordHash: commonPasswordHash,
      active: true,
    };
    state.users.push(userRecord);

    const memRecord: Membership = {
      id: `mem-${c.code.toLowerCase().replace('-', '')}`,
      companyId,
      userId,
      employeeId: c.id,
      role: c.role,
      active: true,
    };
    state.memberships.push(memRecord);
  }

  // 8. Leave Ledgers & Leave Requests
  state.leaveLedger = [];
  for (const emp of state.employees) {
    state.leaveLedger.push(
      { id: randomUUID(), companyId, employeeId: emp.id, leaveTypeId: 'lt-cl', entryType: 'OPENING_BALANCE', days: 12, reason: 'Annual quota allocation 2026', timestamp: '2026-01-01T00:00:00.000Z' },
      { id: randomUUID(), companyId, employeeId: emp.id, leaveTypeId: 'lt-el', entryType: 'OPENING_BALANCE', days: 15, reason: 'Annual quota allocation 2026', timestamp: '2026-01-01T00:00:00.000Z' },
      { id: randomUUID(), companyId, employeeId: emp.id, leaveTypeId: 'lt-sl', entryType: 'OPENING_BALANCE', days: 10, reason: 'Annual quota allocation 2026', timestamp: '2026-01-01T00:00:00.000Z' },
    );
  }

  state.leaveRequests = [
    {
      id: randomUUID(),
      companyId,
      employeeId: 'fad89ca5-2156-4b66-b50c-3c12ba7d167e', // Navartan
      leaveTypeId: 'lt-cl',
      startDate: '2026-09-11',
      endDate: '2026-09-11',
      requestedDays: 1,
      reason: 'Personal urgent family commitment at home',
      dayType: 'full',
      status: 'approved',
      approverId: 'user-up002',
      decisionReason: 'Approved. Take care.',
      decisionTimestamp: '2026-09-10T14:30:00.000Z',
      createdAt: '2026-09-10T09:15:00.000Z',
      updatedAt: '2026-09-10T14:30:00.000Z',
    },
    {
      id: randomUUID(),
      companyId,
      employeeId: '41da1761-1211-452d-9cc2-ccd0e56d9f0b', // Hitesh
      leaveTypeId: 'lt-sl',
      startDate: '2026-09-18',
      endDate: '2026-09-18',
      requestedDays: 1,
      reason: 'Seasonal viral fever and medical rest',
      dayType: 'full',
      status: 'approved',
      approverId: 'user-up002',
      decisionReason: 'Approved. Get well soon.',
      decisionTimestamp: '2026-09-18T08:45:00.000Z',
      createdAt: '2026-09-18T08:00:00.000Z',
      updatedAt: '2026-09-18T08:45:00.000Z',
    },
    {
      id: randomUUID(),
      companyId,
      employeeId: 'b8a8915d-ec5d-41eb-8378-35517b83f71b', // Bina
      leaveTypeId: 'lt-el',
      startDate: '2026-09-21',
      endDate: '2026-09-23',
      requestedDays: 3,
      reason: 'Family wedding attendance in hometown',
      dayType: 'full',
      status: 'approved',
      approverId: 'user-up004',
      decisionReason: 'Approved. Have a great time with family.',
      decisionTimestamp: '2026-09-15T11:00:00.000Z',
      createdAt: '2026-09-14T10:00:00.000Z',
      updatedAt: '2026-09-15T11:00:00.000Z',
    },
    {
      id: randomUUID(),
      companyId,
      employeeId: 'emp-eng-02', // Arjun Nair
      leaveTypeId: 'lt-cl',
      startDate: '2026-10-09',
      endDate: '2026-10-09',
      requestedDays: 1,
      reason: 'Home renovation and internet fiber line upgrade',
      dayType: 'full',
      status: 'pending',
      createdAt: '2026-10-04T16:00:00.000Z',
      updatedAt: '2026-10-04T16:00:00.000Z',
    },
    {
      id: randomUUID(),
      companyId,
      employeeId: 'emp-prd-02', // Neha Kulkarni
      leaveTypeId: 'lt-cl',
      startDate: '2026-10-16',
      endDate: '2026-10-16',
      requestedDays: 1,
      reason: 'Child parent-teacher meeting at school',
      dayType: 'first_half',
      status: 'pending',
      createdAt: '2026-10-05T09:00:00.000Z',
      updatedAt: '2026-10-05T09:00:00.000Z',
    },
    {
      id: randomUUID(),
      companyId,
      employeeId: 'emp-sal-01', // Raghav Khanna
      leaveTypeId: 'lt-el',
      startDate: '2026-10-21',
      endDate: '2026-10-23',
      requestedDays: 3,
      reason: 'Post-Dussehra extended long weekend break',
      dayType: 'full',
      status: 'approved',
      approverId: 'user-up005',
      decisionReason: 'Approved. Q3 targets already exceeded.',
      decisionTimestamp: '2026-10-01T15:00:00.000Z',
      createdAt: '2026-09-30T10:00:00.000Z',
      updatedAt: '2026-10-01T15:00:00.000Z',
    },
  ];

  // 9. Comprehensive Past Attendance & Punch Generation (Past 35 Days: Sept 1 to Oct 5, 2026)
  state.dailyAttendance = [];
  state.punches = [];
  state.workSessions = [];
  state.breakSessions = [];

  // Generate working days list
  const startDay = new Date('2026-09-01T00:00:00Z');
  const endDay = new Date('2026-10-05T00:00:00Z');
  const dateList: string[] = [];
  for (let d = new Date(startDay); d <= endDay; d.setUTCDate(d.getUTCDate() + 1)) {
    dateList.push(d.toISOString().slice(0, 10));
  }

  for (const dateStr of dateList) {
    const curDate = new Date(`${dateStr}T00:00:00Z`);
    const dayOfWeek = curDate.getUTCDay(); // 0 is Sun, 6 is Sat
    const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
    const isGandhiJayanti = dateStr === '2026-10-02';

    if (isWeekend || isGandhiJayanti) {
      // For weekend or Gandhi Jayanti, only few people worked or comp-off
      continue;
    }

    for (let i = 0; i < state.employees.length; i++) {
      const emp = state.employees[i];
      if (emp.joinedOn > dateStr) continue;

      // Seed pseudo-random variation based on date and employee index
      const seedVal = (curDate.getUTCDate() * 17 + i * 31) % 100;
      let status: 'present' | 'late' | 'half_day' | 'absent' | 'on_leave' = 'present';

      // Check if employee has approved leave on this date
      const hasLeave = state.leaveRequests.some(
        lr => lr.employeeId === emp.id && lr.status === 'approved' && dateStr >= lr.startDate && dateStr <= lr.endDate
      );

      if (hasLeave) {
        status = 'on_leave';
      } else if (seedVal < 5) {
        status = 'absent';
      } else if (seedVal < 12) {
        status = 'half_day';
      } else if (seedVal < 25) {
        status = 'late';
      } else {
        status = 'present';
      }

      if (status === 'absent' || status === 'on_leave') {
        state.dailyAttendance.push({
          id: randomUUID(),
          companyId,
          employeeId: emp.id,
          date: dateStr,
          shiftId: emp.shiftId,
          totalWorkMinutes: 0,
          payableMinutes: status === 'on_leave' ? 480 : 0,
          breakMinutes: 0,
          status,
          overtimeMinutes: 0,
          lockStatus: dateStr < '2026-10-01' ? 'locked' : 'open',
        });
        continue;
      }

      // Generate realistic punch times
      const inMinute = status === 'late' ? 9 * 60 + 20 + (seedVal % 25) : 8 * 60 + 50 + (seedVal % 20); // 09:20-09:45 or 08:50-09:10
      const outMinute = status === 'half_day' ? 13 * 60 + 30 + (seedVal % 30) : 18 * 60 + 10 + (seedVal % 45); // 13:30 or 18:10-18:55

      const inHours = Math.floor(inMinute / 60).toString().padStart(2, '0');
      const inMins = (inMinute % 60).toString().padStart(2, '0');
      const outHours = Math.floor(outMinute / 60).toString().padStart(2, '0');
      const outMins = (outMinute % 60).toString().padStart(2, '0');

      const firstPunchInIso = `${dateStr}T${inHours}:${inMins}:00.000Z`;
      const lastPunchOutIso = `${dateStr}T${outHours}:${outMins}:00.000Z`;

      const grossMinutes = Math.max(0, outMinute - inMinute);
      const breakMinutes = status === 'half_day' ? 0 : 60;
      const payableMinutes = Math.max(0, grossMinutes - breakMinutes);
      const overtimeMinutes = Math.max(0, payableMinutes - 480);

      // Office coordinates matching employee's branch
      const matchedOffice = state.locations.find(l => l.name.includes(emp.office.split(' ')[0])) || state.locations[0];
      const punchLoc = {
        latitude: matchedOffice.latitude + 0.0001,
        longitude: matchedOffice.longitude + 0.0001,
        accuracyMeters: 10,
        distanceMeters: 15,
        insideGeofence: true,
        officeLocationId: matchedOffice.id,
        verificationResult: 'VERIFIED_INSIDE' as const,
        verificationMethod: 'GPS' as const,
      };

      const sessionId = randomUUID();
      const punchInId = randomUUID();
      const punchOutId = randomUUID();

      // Punches
      state.punches.push(
        {
          id: punchInId,
          companyId,
          employeeId: emp.id,
          workSessionId: sessionId,
          shiftId: emp.shiftId,
          type: 'punch_in',
          timestamp: firstPunchInIso,
          timezone: 'Asia/Kolkata',
          workMode: 'office',
          source: 'ANDROID',
          status: 'CONFIRMED',
          policyVersion: 1,
          location: punchLoc,
          client: 'mobile',
        },
        {
          id: punchOutId,
          companyId,
          employeeId: emp.id,
          workSessionId: sessionId,
          shiftId: emp.shiftId,
          type: 'punch_out',
          timestamp: lastPunchOutIso,
          timezone: 'Asia/Kolkata',
          workMode: 'office',
          source: 'ANDROID',
          status: 'CONFIRMED',
          policyVersion: 1,
          location: punchLoc,
          client: 'mobile',
        }
      );

      // Work Session
      state.workSessions.push({
        id: sessionId,
        companyId,
        employeeId: emp.id,
        date: dateStr,
        shiftId: emp.shiftId,
        workMode: 'office',
        punchInEventId: punchInId,
        punchOutEventId: punchOutId,
        inTime: firstPunchInIso,
        outTime: lastPunchOutIso,
        inLocation: punchLoc,
        outLocation: punchLoc,
        totalElapsedSeconds: grossMinutes * 60,
        paidBreakSeconds: 0,
        unpaidBreakSeconds: breakMinutes * 60,
        payableMinutes,
        status: 'completed',
        createdAt: firstPunchInIso,
        updatedAt: lastPunchOutIso,
      });

      // Daily record
      state.dailyAttendance.push({
        id: randomUUID(),
        companyId,
        employeeId: emp.id,
        date: dateStr,
        shiftId: emp.shiftId,
        firstPunchIn: firstPunchInIso,
        lastPunchOut: lastPunchOutIso,
        firstPunchInLocation: punchLoc,
        lastPunchOutLocation: punchLoc,
        totalWorkMinutes: grossMinutes,
        payableMinutes,
        breakMinutes,
        status,
        overtimeMinutes,
        lockStatus: dateStr < '2026-10-01' ? 'locked' : 'open',
      });
    }
  }

  // 10. Regularization Requests
  state.regularizations = [
    {
      id: randomUUID(),
      companyId,
      employeeId: 'fad89ca5-2156-4b66-b50c-3c12ba7d167e', // Navartan
      date: '2026-09-28',
      type: 'missed_punch_in',
      requestedIn: '09:00',
      requestedOut: '18:15',
      reason: 'Biometric fingerprint reader timed out during morning entry',
      status: 'approved',
      approverId: 'user-up002',
      decisionReason: 'Verified with security desk check-in sheet.',
      decisionTimestamp: '2026-09-29T10:00:00.000Z',
      createdAt: '2026-09-28T18:30:00.000Z',
      updatedAt: '2026-09-29T10:00:00.000Z',
    },
    {
      id: randomUUID(),
      companyId,
      employeeId: '41da1761-1211-452d-9cc2-ccd0e56d9f0b', // Hitesh
      date: '2026-09-25',
      type: 'on_duty',
      requestedIn: '09:30',
      requestedOut: '18:30',
      reason: 'On-site technical support at Jaipur government datacenter',
      status: 'approved',
      approverId: 'user-up002',
      decisionReason: 'Approved as per on-duty request email.',
      decisionTimestamp: '2026-09-26T09:15:00.000Z',
      createdAt: '2026-09-25T19:00:00.000Z',
      updatedAt: '2026-09-26T09:15:00.000Z',
    },
    {
      id: randomUUID(),
      companyId,
      employeeId: 'emp-eng-03', // Deepa Krishnan
      date: '2026-10-01',
      type: 'missed_punch_out',
      requestedIn: '09:10',
      requestedOut: '18:45',
      reason: 'Mobile device ran out of battery at evening exit',
      status: 'pending',
      createdAt: '2026-10-02T09:30:00.000Z',
      updatedAt: '2026-10-02T09:30:00.000Z',
    },
    {
      id: randomUUID(),
      companyId,
      employeeId: 'emp-sal-01', // Raghav Khanna
      date: '2026-10-03',
      type: 'on_duty',
      requestedIn: '10:00',
      requestedOut: '19:00',
      reason: 'Client presentation & closing meeting at Tata Sons HQ Mumbai',
      status: 'pending',
      createdAt: '2026-10-04T10:00:00.000Z',
      updatedAt: '2026-10-04T10:00:00.000Z',
    },
    {
      id: randomUUID(),
      companyId,
      employeeId: 'emp-prd-01', // Bina Sharma
      date: '2026-09-15',
      type: 'geofence_exception',
      requestedIn: '09:00',
      requestedOut: '18:00',
      reason: 'Work from home due to heavy waterlogging in Jaipur',
      status: 'approved',
      approverId: 'user-up004',
      decisionReason: 'Approved. Weather advisory was in effect.',
      decisionTimestamp: '2026-09-16T11:00:00.000Z',
      createdAt: '2026-09-15T18:00:00.000Z',
      updatedAt: '2026-09-16T11:00:00.000Z',
    },
  ];

  // 11. Multi-Month Payroll Periods & Realistic Payslips
  state.payrollPeriods = [];
  state.payslips = [];

  const payrollMonths = [
    { month: 8, year: 2026, status: 'finalized' as const, daysInMonth: 31, start: '2026-08-01', end: '2026-08-31' },
    { month: 9, year: 2026, status: 'finalized' as const, daysInMonth: 30, start: '2026-09-01', end: '2026-09-30' },
    { month: 10, year: 2026, status: 'review' as const, daysInMonth: 31, start: '2026-10-01', end: '2026-10-31' },
  ];

  for (const pm of payrollMonths) {
    const periodId = `period-${pm.year}-${pm.month.toString().padStart(2, '0')}`;
    let totalGross = 0;
    let totalNet = 0;
    let totalPayableDays = 0;

    for (const emp of state.employees) {
      if (emp.joinedOn > pm.end) continue;

      // Active days calculation
      let activeDaysInMonth = pm.daysInMonth;
      if (emp.joinedOn > pm.start) {
        const joinDay = new Date(`${emp.joinedOn}T00:00:00Z`).getUTCDate();
        activeDaysInMonth = Math.max(0, pm.daysInMonth - (joinDay - 1));
      }

      // Check attendance records in this period
      const empAttendance = state.dailyAttendance.filter(
        d => d.employeeId === emp.id && d.date >= pm.start && d.date <= pm.end
      );
      const absentDays = empAttendance.filter(d => d.status === 'absent').length;
      const halfDays = empAttendance.filter(d => d.status === 'half_day').length;
      const lopDays = absentDays + halfDays * 0.5;
      const payableDays = Math.max(0, activeDaysInMonth - lopDays);
      totalPayableDays += payableDays;

      const monthlySalary = emp.monthlySalary ?? 60000;
      const basic = Math.round(monthlySalary * 0.5);
      const hra = Math.round(basic * 0.5);

      const proratedBasic = Math.round((basic * payableDays) / pm.daysInMonth);
      const proratedHra = Math.round((hra * payableDays) / pm.daysInMonth);
      const proratedSpecial = Math.max(0, Math.round((monthlySalary * payableDays) / pm.daysInMonth) - proratedBasic - proratedHra);

      const overtimeMinutes = empAttendance.reduce((sum, d) => sum + (d.overtimeMinutes || 0), 0);
      const hourlyRate = Math.round(monthlySalary / (pm.daysInMonth * 8));
      const overtimePay = Math.round((overtimeMinutes / 60) * hourlyRate);

      const proratedGross = proratedBasic + proratedHra + proratedSpecial + overtimePay;
      const pf = Math.round(proratedBasic * 0.12);
      const pt = 200;
      let tds = 0;
      const annualGross = monthlySalary * 12;
      if (annualGross >= 700000) {
        const taxable = Math.max(0, annualGross - 775000);
        tds = Math.round((taxable * 0.10) / 12);
      }
      const totalDeductions = pf + pt + tds;
      const netPayable = Math.max(0, proratedGross - totalDeductions);

      totalGross += proratedGross;
      totalNet += netPayable;

      state.payslips.push({
        id: randomUUID(),
        companyId,
        employeeId: emp.id,
        payrollPeriodId: periodId,
        month: pm.month,
        year: pm.year,
        calendarDays: pm.daysInMonth,
        payableDays,
        lopDays,
        overtimeMinutes,
        basicSalary: proratedBasic,
        hra: proratedHra,
        specialAllowance: proratedSpecial,
        grossSalary: proratedGross,
        pfDeduction: pf,
        taxDeduction: pt + tds,
        totalDeductions,
        netPayable,
        publishedAt: pm.status === 'finalized' ? `${pm.end}T18:00:00.000Z` : undefined,
      });
    }

    state.payrollPeriods.push({
      id: periodId,
      companyId,
      month: pm.month,
      year: pm.year,
      startDate: pm.start,
      endDate: pm.end,
      status: pm.status,
      totalGross,
      totalNet,
      totalPayableDays,
      finalizedAt: pm.status === 'finalized' ? `${pm.end}T18:00:00.000Z` : undefined,
      finalizedBy: pm.status === 'finalized' ? 'user-sa001' : undefined,
    });
  }

  // 12. Helpdesk / Support Tickets
  state.tickets = [
    {
      id: 'tkt-001',
      companyId,
      subject: 'Request for secondary 27-inch 4K Monitor for Figma design workflows',
      description: 'Need an additional external display to inspect multi-resolution design tokens and mobile frames side by side.',
      category: 'it_support',
      priority: 'high',
      status: 'in_progress',
      raisedBy: 'user-os77',
      raisedByName: 'Bina Sharma',
      assignedTo: 'user-up026',
      assignedToName: 'Tarun Gill',
      createdAt: '2026-10-02T10:00:00.000Z',
      updatedAt: '2026-10-04T11:30:00.000Z',
    },
    {
      id: 'tkt-002',
      companyId,
      subject: 'EPF UAN transfer from previous employer pending in portal',
      description: 'Submitted Annexure K for prior service PF transfer. Kindly verify member passbook status on EPFO unified portal.',
      category: 'payroll',
      priority: 'normal',
      status: 'resolved',
      raisedBy: 'user-os076',
      raisedByName: 'Navartan Sharma',
      assignedTo: 'user-up024',
      assignedToName: 'Sunita Deshmukh',
      resolution: 'Approved on EPFO Employer portal via DSC. Service history successfully transferred.',
      resolvedAt: '2026-10-03T15:00:00.000Z',
      createdAt: '2026-09-28T09:30:00.000Z',
      updatedAt: '2026-10-03T15:00:00.000Z',
    },
    {
      id: 'tkt-003',
      companyId,
      subject: 'AWS Production Bastion VPN access token renewal',
      description: 'OpenVPN client profile for Bengaluru HQ staging and production VPCs expired yesterday.',
      category: 'it_support',
      priority: 'high',
      status: 'resolved',
      raisedBy: 'user-up008',
      raisedByName: 'Arjun Nair',
      assignedTo: 'user-up026',
      assignedToName: 'Tarun Gill',
      resolution: 'Issued new RSA-4096 certificate and verified MFA binding.',
      resolvedAt: '2026-10-01T12:00:00.000Z',
      createdAt: '2026-10-01T09:00:00.000Z',
      updatedAt: '2026-10-01T12:00:00.000Z',
    },
    {
      id: 'tkt-004',
      companyId,
      subject: 'Clarification on HRA rent receipt submission deadline for FY 2026-27',
      description: 'Does the portal accept quarterly rent agreements, or is the full 12-month registered lease agreement mandatory?',
      category: 'payroll',
      priority: 'low',
      status: 'resolved',
      raisedBy: 'user-up010',
      raisedByName: 'Tanmay Joshi',
      assignedTo: 'user-up024',
      assignedToName: 'Sunita Deshmukh',
      resolution: 'Either 12-month registered lease or landlord PAN along with monthly rent receipts is acceptable.',
      resolvedAt: '2026-09-30T16:00:00.000Z',
      createdAt: '2026-09-30T11:00:00.000Z',
      updatedAt: '2026-09-30T16:00:00.000Z',
    },
    {
      id: 'tkt-005',
      companyId,
      subject: 'Replacement for 96W USB-C fast charging laptop power brick',
      description: 'The laptop adapter cable has frayed near the connector causing intermittent charging cuts.',
      category: 'it_support',
      priority: 'normal',
      status: 'open',
      raisedBy: 'user-os98',
      raisedByName: 'Hitesh Sharma',
      createdAt: '2026-10-05T10:15:00.000Z',
      updatedAt: '2026-10-05T10:15:00.000Z',
    },
  ];

  state.ticketComments = [
    {
      id: randomUUID(),
      ticketId: 'tkt-001',
      companyId,
      authorId: 'user-up026',
      authorName: 'Tarun Gill',
      body: 'Ordered LG UltraFine 27" 4K Ergo from authorized vendor. Expected dispatch to Jaipur center by Wednesday.',
      isInternal: false,
      createdAt: '2026-10-03T14:00:00.000Z',
    },
    {
      id: randomUUID(),
      ticketId: 'tkt-001',
      companyId,
      authorId: 'user-os77',
      authorName: 'Bina Sharma',
      body: 'Thank you Tarun! Will inform when delivery reaches reception.',
      isInternal: false,
      createdAt: '2026-10-04T11:30:00.000Z',
    },
    {
      id: randomUUID(),
      ticketId: 'tkt-002',
      companyId,
      authorId: 'user-up024',
      authorName: 'Sunita Deshmukh',
      body: 'Verified Form 13 details on EPFO portal with employer digital signature.',
      isInternal: false,
      createdAt: '2026-10-03T14:45:00.000Z',
    },
  ];

  // 13. Company Assets
  state.assets = [
    {
      id: 'ast-001',
      companyId,
      name: 'MacBook Pro 16" M3 Max (36GB RAM, 1TB SSD)',
      category: 'laptop',
      brand: 'Apple',
      model: 'MacBook Pro 16-inch 2024 Space Black',
      serialNumber: 'C02G9012MD6R',
      purchaseDate: '2024-08-15',
      purchaseValue: 299900,
      warrantyExpiry: '2027-08-14',
      status: 'assigned',
      assignedTo: 'fad89ca5-2156-4b66-b50c-3c12ba7d167e', // Navartan Sharma
      assignedAt: '2024-08-16T10:00:00.000Z',
      createdAt: '2024-08-15T00:00:00.000Z',
      updatedAt: '2024-08-16T10:00:00.000Z',
    },
    {
      id: 'ast-002',
      companyId,
      name: 'MacBook Pro 14" M3 Pro (18GB RAM, 512GB SSD)',
      category: 'laptop',
      brand: 'Apple',
      model: 'MacBook Pro 14-inch Space Gray',
      serialNumber: 'C02F8034KL9P',
      purchaseDate: '2024-09-01',
      purchaseValue: 199900,
      warrantyExpiry: '2027-08-31',
      status: 'assigned',
      assignedTo: 'b8a8915d-ec5d-41eb-8378-35517b83f71b', // Bina Sharma
      assignedAt: '2024-09-02T10:00:00.000Z',
      createdAt: '2024-09-01T00:00:00.000Z',
      updatedAt: '2024-09-02T10:00:00.000Z',
    },
    {
      id: 'ast-003',
      companyId,
      name: 'Dell Precision 5680 Workstation (i9 13th Gen, 64GB RAM)',
      category: 'laptop',
      brand: 'Dell',
      model: 'Precision 5680',
      serialNumber: 'DEL-89234-XPS',
      purchaseDate: '2024-09-15',
      purchaseValue: 245000,
      warrantyExpiry: '2027-09-14',
      status: 'assigned',
      assignedTo: 'emp-eng-02', // Arjun Nair
      assignedAt: '2024-09-16T10:00:00.000Z',
      createdAt: '2024-09-15T00:00:00.000Z',
      updatedAt: '2024-09-16T10:00:00.000Z',
    },
    {
      id: 'ast-004',
      companyId,
      name: 'ThinkPad T14s Gen 4 (AMD Ryzen 7, 32GB RAM)',
      category: 'laptop',
      brand: 'Lenovo',
      model: 'ThinkPad T14s Gen 4',
      serialNumber: 'LEN-TP-99214',
      purchaseDate: '2025-01-10',
      purchaseValue: 135000,
      warrantyExpiry: '2028-01-09',
      status: 'assigned',
      assignedTo: '41da1761-1211-452d-9cc2-ccd0e56d9f0b', // Hitesh Sharma
      assignedAt: '2025-01-15T10:00:00.000Z',
      createdAt: '2025-01-10T00:00:00.000Z',
      updatedAt: '2025-01-15T10:00:00.000Z',
    },
    {
      id: 'ast-005',
      companyId,
      name: 'LG UltraFine 27" 4K Ergo Dual Monitor',
      category: 'monitor',
      brand: 'LG',
      model: '27UN880-B',
      serialNumber: 'LG-4K-882310',
      purchaseDate: '2025-02-01',
      purchaseValue: 42000,
      warrantyExpiry: '2028-01-31',
      status: 'assigned',
      assignedTo: 'emp-eng-03', // Deepa Krishnan
      assignedAt: '2025-02-05T10:00:00.000Z',
      createdAt: '2025-02-01T00:00:00.000Z',
      updatedAt: '2025-02-05T10:00:00.000Z',
    },
    {
      id: 'ast-006',
      companyId,
      name: 'Keychron Q1 Pro Wireless Custom Mechanical Keyboard',
      category: 'keyboard',
      brand: 'Keychron',
      model: 'Q1 Pro (Banana Switch)',
      serialNumber: 'KEY-Q1P-0918',
      purchaseDate: '2025-03-01',
      purchaseValue: 18500,
      warrantyExpiry: '2026-02-28',
      status: 'available',
      createdAt: '2025-03-01T00:00:00.000Z',
      updatedAt: '2025-03-01T00:00:00.000Z',
    },
  ];

  // 14. Company Announcements
  state.announcements = [
    {
      id: 'ann-001',
      companyId,
      title: '🚀 Annual Hackathon 2026: Build the Future with AI & Cloud Agents',
      body: 'We are thrilled to announce the Upasthiq Annual Hackathon on Nov 20-21! Teams can build cutting-edge integrations around agentic automation, attendance AI, and developer tools. Cash prizes up to ₹5,00,000. Registration opens in portal.',
      priority: 'urgent',
      targetAudience: 'all',
      pinned: true,
      createdBy: 'sa-emp-001',
      createdByName: 'Super Admin',
      createdAt: '2026-10-01T09:00:00.000Z',
      updatedAt: '2026-10-01T09:00:00.000Z',
    },
    {
      id: 'ann-002',
      companyId,
      title: '📢 Q3 All-Hands Townhall Meeting - Thursday, Oct 15th at 4:00 PM IST',
      body: 'Join leadership for our Q3 milestones review, ARR growth showcase, and product roadmap vision for 2027. Remote employees can join via the corporate Google Meet link on calendar.',
      priority: 'high',
      targetAudience: 'all',
      pinned: true,
      createdBy: 'sa-emp-001',
      createdByName: 'Super Admin',
      createdAt: '2026-10-03T10:00:00.000Z',
      updatedAt: '2026-10-03T10:00:00.000Z',
    },
    {
      id: 'ann-003',
      companyId,
      title: '🎉 Festival Bonus Payout & Diwali Holiday Calendar 2026',
      body: 'In appreciation of the exceptional team effort throughout the year, the festive bonus will be credited along with October payroll on Oct 28th before the Diwali festival break.',
      priority: 'normal',
      targetAudience: 'all',
      pinned: false,
      createdBy: 'emp-lead-02',
      createdByName: 'Priya Singhania',
      createdAt: '2026-10-04T12:00:00.000Z',
      updatedAt: '2026-10-04T12:00:00.000Z',
    },
    {
      id: 'ann-004',
      companyId,
      title: '🛡️ Annual Comprehensive Health & Term Insurance Policy Enrollment',
      body: 'Our annual group medical insurance coverage (family floater up to ₹10 Lakhs) is open for parent additions and voluntary top-up enrollments on the MediBuddy portal until Oct 25th.',
      priority: 'normal',
      targetAudience: 'all',
      pinned: false,
      createdBy: 'emp-lead-02',
      createdByName: 'Priya Singhania',
      createdAt: '2026-10-02T11:00:00.000Z',
      updatedAt: '2026-10-02T11:00:00.000Z',
    },
  ];

  // 15. ATS & Recruitment
  state.jobOpenings = [
    {
      id: 'job-001',
      companyId,
      title: 'Lead Distributed Systems Architect (Go / TypeScript)',
      department: 'Engineering',
      location: 'Bengaluru HQ / Remote Hybrid',
      type: 'full_time',
      description: 'Architect high-throughput event sourcing pipelines, geofencing telemetry, and real-time attendance engines.',
      requirements: '8+ years backend systems experience, distributed consensus, MongoDB/PostgreSQL, Redis.',
      minExperienceYears: 8,
      maxExperienceYears: 14,
      minSalary: 2800000,
      maxSalary: 4200000,
      openings: 2,
      status: 'open',
      applicantCount: 14,
      createdBy: 'sa-emp-001',
      createdAt: '2026-09-01T00:00:00.000Z',
      updatedAt: '2026-10-01T00:00:00.000Z',
    },
    {
      id: 'job-002',
      companyId,
      title: 'Senior Product Designer (Mobile & Web Design Systems)',
      department: 'Product Management',
      location: 'Jaipur Development Center / Hybrid',
      type: 'full_time',
      description: 'Lead visual design and ergonomic UX for mobile attendance, payroll self-service, and manager portals.',
      requirements: '4+ years Figma, React Native design token architectures, design systems.',
      minExperienceYears: 4,
      maxExperienceYears: 8,
      minSalary: 1500000,
      maxSalary: 2400000,
      openings: 1,
      status: 'open',
      applicantCount: 9,
      createdBy: 'emp-lead-03',
      createdAt: '2026-09-10T00:00:00.000Z',
      updatedAt: '2026-10-01T00:00:00.000Z',
    },
  ];

  state.applications = [
    {
      id: 'app-001',
      companyId,
      jobId: 'job-001',
      candidateName: 'Rahul Verma',
      candidateEmail: 'rahul.verma.tech@gmail.com',
      candidatePhone: '9876543210',
      experienceYears: 9,
      currentCompany: 'Flipkart Internet Pvt Ltd',
      expectedSalary: 3800000,
      source: 'referral',
      status: 'interview',
      stageNotes: 'Cleared Technical Architecture Round 1 with flying colors. Scheduling System Design discussion.',
      assignedTo: 'user-up002',
      createdAt: '2026-09-15T10:00:00.000Z',
      updatedAt: '2026-10-02T14:00:00.000Z',
    },
    {
      id: 'app-002',
      companyId,
      jobId: 'job-002',
      candidateName: 'Shreya Gupta',
      candidateEmail: 'shreya.designs@outlook.com',
      candidatePhone: '9812345678',
      experienceYears: 5,
      currentCompany: 'Swiggy',
      expectedSalary: 2200000,
      source: 'careers_page',
      status: 'offer',
      stageNotes: 'Portfolio review outstanding. Offer letter roll out in progress for joining Nov 1st.',
      assignedTo: 'user-up004',
      offerDate: '2026-10-04',
      offerSalary: 2250000,
      createdAt: '2026-09-18T11:00:00.000Z',
      updatedAt: '2026-10-04T16:00:00.000Z',
    },
  ];

  // 16. Onboarding Tasks for Recent Joiners
  state.onboardingTasks = [
    {
      id: 'task-onb-01',
      companyId,
      employeeId: 'emp-prd-04', // Siddharth Bose
      title: 'Submit Aadhaar, PAN & Address Verification Documents',
      description: 'Upload self-attested government identity proofs on document vault.',
      category: 'documents',
      assignedTo: 'employee',
      status: 'completed',
      sortOrder: 1,
      createdAt: '2026-07-15T09:00:00.000Z',
      updatedAt: '2026-07-16T11:00:00.000Z',
    },
    {
      id: 'task-onb-02',
      companyId,
      employeeId: 'emp-prd-04',
      title: 'Complete Corporate Information Security & PoSH Compliance Training',
      description: 'Mandatory certification modules on data privacy, GDPR, and workplace anti-harassment.',
      category: 'compliance',
      assignedTo: 'employee',
      status: 'completed',
      sortOrder: 2,
      createdAt: '2026-07-15T09:00:00.000Z',
      updatedAt: '2026-07-18T16:00:00.000Z',
    },
    {
      id: 'task-onb-03',
      companyId,
      employeeId: 'emp-hr-03', // Shweta Tiwari
      title: 'Company Hardware & Security Token Handover',
      description: 'Assign company laptop, identity smart card, and MFA authenticator setup.',
      category: 'equipment',
      assignedTo: 'it',
      status: 'completed',
      sortOrder: 1,
      createdAt: '2026-08-01T09:00:00.000Z',
      updatedAt: '2026-08-01T14:00:00.000Z',
    },
  ];

  // 17. Tax Declarations
  state.taxDeclarations = [
    {
      id: randomUUID(),
      companyId,
      employeeId: 'fad89ca5-2156-4b66-b50c-3c12ba7d167e',
      financialYear: '2026-2027',
      regime: 'new',
      section80C: { total: 150000, ppf: 70000, elss: 50000, lifeInsurance: 30000 },
      section80D: { medicalInsuranceSelf: 25000, medicalInsuranceParents: 35000 },
      hra: { monthlyRent: 35000, landlordPan: 'PQRST1234A', landlordName: 'Suresh Kumar' },
      nps: 50000,
      status: 'approved',
      updatedAt: '2026-09-15T10:00:00.000Z',
    },
    {
      id: randomUUID(),
      companyId,
      employeeId: '41da1761-1211-452d-9cc2-ccd0e56d9f0b',
      financialYear: '2026-2027',
      regime: 'new',
      section80C: { total: 120000, ppf: 50000, elss: 70000 },
      section80D: { medicalInsuranceSelf: 20000 },
      hra: { monthlyRent: 18000, landlordPan: 'UVWXY5678B', landlordName: 'Ramesh Sharma' },
      status: 'approved',
      updatedAt: '2026-09-20T11:00:00.000Z',
    },
  ];

  // 18. Audit event
  state.audit.push({
    id: randomUUID(),
    companyId,
    actorId: 'sa-emp-001',
    actorName: 'Super Admin',
    action: 'database.large_scale_seeded',
    targetLabel: `Generated ${state.employees.length} employees, ${state.dailyAttendance.length} attendance records, ${state.payslips.length} payslips, 6 locations, 5 shifts, tickets, and assets`,
    createdAt: nowIso,
    requestId: 'seed-large-scale',
  });

  console.log(`Successfully generated large scale corporate data:`);
  console.log(`- Employees: ${state.employees.length}`);
  console.log(`- Users: ${state.users.length}`);
  console.log(`- Locations: ${state.locations.length}`);
  console.log(`- Shifts: ${state.shifts.length}`);
  console.log(`- Daily Attendance Records: ${state.dailyAttendance.length}`);
  console.log(`- Punches: ${state.punches.length}`);
  console.log(`- Work Sessions: ${state.workSessions.length}`);
  console.log(`- Leave Requests: ${state.leaveRequests.length}`);
  console.log(`- Regularizations: ${state.regularizations.length}`);
  console.log(`- Payroll Periods: ${state.payrollPeriods.length}`);
  console.log(`- Payslips: ${state.payslips.length}`);
  console.log(`- Support Tickets: ${state.tickets.length}`);
  console.log(`- Assets: ${state.assets.length}`);
  console.log(`- Announcements: ${state.announcements.length}`);
  console.log(`- Job Openings: ${state.jobOpenings.length}`);
  console.log(`- Applications: ${state.applications.length}`);
});

await store.close();
console.log('Seeding transaction committed successfully.');
process.exit(0);
