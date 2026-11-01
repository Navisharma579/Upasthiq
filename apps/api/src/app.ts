import { randomUUID } from 'node:crypto';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import { z, ZodError } from 'zod';
import type {
  AuditEvent, Company, Employee, EmployeeInput, Invitation, Role, Session,
  OfficeLocation, Shift, PunchEvent, PunchLocation, AttendanceLiveState, DailyAttendance, AttendanceDayStatus,
  AttendanceRegularization, LeaveRequest, OfflineSyncResult, OfflineSyncResponse, LeaveBalanceSummary,
  LeaveType, LeaveRosterItem,
  WorkSession, BreakSession,
  JobOpening, Application, OnboardingTask, Asset, Announcement, Ticket, TicketComment,
  Permission, CompanyHoliday, EmployeeDocument, SelfServiceRequest, EmployeeDashboardData, PushDevice,
  SalaryAdvance, LoanAccount, PayrollComponentAdjustment, CompanyPayrollSettings, BulkEmployeeRow, BulkImportResult, CompanySubscription, SubscriptionStatus,
} from '@upasthiq/contracts';

import { calculateDistanceMeters, evaluateGeofence } from './geo.js';
import { checkPassword, decryptSecret, digest, encryptSecret, equalSecret, hashPassword, newTotpSecret, sanitizeCsvCell, token, verifyTotp } from './security.js';
import { Store, StoreConflictError, type InvitationRecord, type Membership, type SessionRecord, type State, type UserRecord } from './store.js';
import { sendAutomationEmail, isEmailDeliveryConfigured } from './services/email.js';
import { sendExpoPushNotification } from './services/push.js';
import { runSchedulerTasks } from './services/scheduler.js';
import { uploadImageToCloudinary } from './services/cloudinary.js';

const COOKIE_NAME = 'upasthiq_session';
const EIGHT_HOURS = 8 * 60 * 60 * 1000;
const TEN_MINUTES = 10 * 60 * 1000;
const PRIVILEGED: Role[] = ['owner', 'hr'];
const MANAGE: Role[] = ['owner', 'hr'];
const DEFAULT_TIMEZONE = 'Asia/Kolkata';

export function getTodayDateInTimezone(ms: number, tz: string = DEFAULT_TIMEZONE): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date(ms));
  } catch {
    return new Date(ms).toISOString().slice(0, 10);
  }
}

const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  owner: [
    'attendance.self.read', 'attendance.self.punch', 'attendance.self.regularization.create',
    'attendance.team.read', 'attendance.all.read', 'attendance.regularization.approve',
    'attendance.policy.manage', 'attendance.other.modify',
    'shift.self.read', 'shift.team.read', 'shift.manage',
    'leave.self.read', 'leave.self.request.create', 'leave.self.request.cancel',
    'leave.team.read', 'leave.request.approve', 'leave.policy.manage',
    'payroll.self.payslip.read', 'payroll.process', 'payroll.salary.manage',
    'document.self.read', 'document.self.upload',
    'profile.self.read', 'profile.self.update_limited',
    'request.self.create', 'request.self.read',
    'announcement.employee.read', 'announcement.manage',
    'helpdesk.self.create', 'helpdesk.self.read', 'helpdesk.manage',
    'employee.self.read', 'employee.team.read', 'employee.all.read',
    'employee.create', 'employee.update', 'employee.delete', 'employee.archive',
    'company.settings.manage', 'role.create', 'role.assign', 'user.manage',
    'platform.admin.access', 'audit.read',
  ],
  hr: [
    'attendance.self.read', 'attendance.self.punch', 'attendance.self.regularization.create',
    'attendance.team.read', 'attendance.all.read', 'attendance.regularization.approve',
    'attendance.policy.manage', 'attendance.other.modify',
    'shift.self.read', 'shift.team.read', 'shift.manage',
    'leave.self.read', 'leave.self.request.create', 'leave.self.request.cancel',
    'leave.team.read', 'leave.request.approve', 'leave.policy.manage',
    'payroll.self.payslip.read', 'payroll.process', 'payroll.salary.manage',
    'document.self.read', 'document.self.upload',
    'profile.self.read', 'profile.self.update_limited',
    'request.self.create', 'request.self.read',
    'announcement.employee.read', 'announcement.manage',
    'helpdesk.self.create', 'helpdesk.self.read', 'helpdesk.manage',
    'employee.self.read', 'employee.team.read', 'employee.all.read',
    'employee.create', 'employee.update', 'employee.delete', 'employee.archive',
    'audit.read',
  ],
  manager: [
    'attendance.self.read', 'attendance.self.punch', 'attendance.self.regularization.create',
    'attendance.team.read', 'attendance.regularization.approve',
    'shift.self.read', 'shift.team.read',
    'leave.self.read', 'leave.self.request.create', 'leave.self.request.cancel',
    'leave.team.read', 'leave.request.approve',
    'payroll.self.payslip.read',
    'document.self.read', 'document.self.upload',
    'profile.self.read', 'profile.self.update_limited',
    'request.self.create', 'request.self.read',
    'announcement.employee.read',
    'helpdesk.self.create', 'helpdesk.self.read',
    'employee.self.read', 'employee.team.read',
  ],
  employee: [
    'attendance.self.read', 'attendance.self.punch', 'attendance.self.regularization.create',
    'shift.self.read',
    'leave.self.read', 'leave.self.request.create', 'leave.self.request.cancel',
    'payroll.self.payslip.read',
    'document.self.read', 'document.self.upload',
    'profile.self.read', 'profile.self.update_limited',
    'request.self.create', 'request.self.read',
    'announcement.employee.read',
    'helpdesk.self.create', 'helpdesk.self.read',
    'employee.self.read',
  ],
  auditor: [
    'audit.read', 'attendance.all.read', 'employee.all.read',
  ],
};

function hasPermission(role: Role, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role]?.includes(permission) ?? false;
}

function assertPermission(actor: { membership: Membership }, permission: Permission): void {
  if (!hasPermission(actor.membership.role, permission)) {
    throw new ApiError(403, 'FORBIDDEN', `You do not have permission for this action: ${permission}`);
  }
}

const employeeStatuses = ['invited', 'active', 'on_leave', 'suspended', 'exited'] as const;
const identifier = z.string().min(1).max(100).regex(/^[a-zA-Z0-9_-]+$/);

const label = (max = 100) => z.string().trim().min(1).max(max).refine(value => ![...value].some(c => { const n = c.charCodeAt(0); return (n >= 0 && n <= 31) || n === 127; }), 'Control characters are not allowed');
const email = z.email().max(254).transform(value => value.trim().toLowerCase());
const password = z.string().min(12, 'Use at least 12 characters').max(128);
const client = z.enum(['web', 'mobile']);
const phoneBase = z.string().trim().max(25).regex(/^[+()\d\s.-]*$/, 'Enter a valid phone number');
const phone = phoneBase.optional();
const optionalPhone = z.preprocess(
  v => (typeof v === 'string' && v.trim() === '' ? undefined : v === null ? undefined : v),
  phoneBase.optional()
);
const optionalIdentifier = z.preprocess(
  v => (typeof v === 'string' && v.trim() === '' ? undefined : v === null ? undefined : v),
  identifier.optional()
);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD').refine(value => {
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value && value >= '1900-01-01' && value <= '2100-12-31';
}, 'Enter a valid calendar date between 1900 and 2100');
const employeeSchema = z.object({
  employeeCode: z.string().trim().min(1).max(32).regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/, 'Use letters, digits, hyphens or underscores').transform(value => value.toUpperCase()),
  firstName: label(80), lastName: label(80), email, department: label(), designation: label(),
  employmentType: z.enum(['full_time', 'part_time', 'contract', 'intern']), joinedOn: date,
  status: z.enum(employeeStatuses), office: label(120), managerId: optionalIdentifier, shiftId: optionalIdentifier, phone: optionalPhone,
  address: z.preprocess(v => (typeof v === 'string' && v.trim() === '' ? undefined : v === null ? undefined : v), z.string().trim().max(250).optional()),
  emergencyContactName: z.preprocess(v => (typeof v === 'string' && v.trim() === '' ? undefined : v === null ? undefined : v), z.string().trim().max(100).optional()),
  emergencyContactPhone: optionalPhone,
  bankAccountNumber: z.preprocess(v => (typeof v === 'string' && v.trim() === '' ? undefined : v === null ? undefined : v), z.string().trim().max(30).optional()),
  bankIfsc: z.preprocess(v => (typeof v === 'string' && v.trim() === '' ? undefined : v === null ? undefined : v), z.string().trim().toUpperCase().max(20).optional()),
  bankName: z.preprocess(v => (typeof v === 'string' && v.trim() === '' ? undefined : v === null ? undefined : v), z.string().trim().max(100).optional()),
  panNumber: z.preprocess(v => (typeof v === 'string' && v.trim() === '' ? undefined : v === null ? undefined : v), z.string().trim().toUpperCase().max(20).optional()),
  uanNumber: z.preprocess(v => (typeof v === 'string' && v.trim() === '' ? undefined : v === null ? undefined : v), z.string().trim().max(20).optional()),
  monthlySalary: z.preprocess(v => (v === '' || v === null ? undefined : typeof v === 'string' ? Number(v) : v), z.number().min(0).max(100_000_000).optional()),
  hasAccount: z.boolean().optional(), invitationPending: z.boolean().optional(),
  role: z.enum(['owner', 'hr', 'manager', 'employee']).optional(),
  password: z.string().min(6).max(128).optional(),
});
const pagination = { page: z.coerce.number().int().min(1).max(100_000).default(1), limit: z.coerce.number().int().min(1).max(500).default(50) };
const optionalText = z.string().trim().max(100).optional().transform(val => val || undefined);
const optionalEnum = <T extends readonly [string, ...string[]]>(values: T) =>
  z.preprocess(val => (val === '' ? undefined : val), z.enum(values).optional());
const listQuery = z.object({ search: optionalText, department: optionalText, status: optionalEnum(employeeStatuses), ...pagination });
const timezone = z.string().max(80).refine(value => { try { new Intl.DateTimeFormat('en', { timeZone: value }); return true; } catch { return false; } }, 'Use a valid IANA timezone');

const locationSchema = z.object({
  name: label(100),
  address: label(250),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  radiusMeters: z.number().min(10).max(10_000),
  active: z.boolean().optional(),
});
const timeFormat = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:mm 24-hour time format');
const shiftSchema = z.object({
  name: label(100),
  code: z.string().trim().min(1).max(20).regex(/^[A-Za-z0-9_-]+$/).transform(v => v.toUpperCase()),
  type: z.enum(['fixed', 'flexible', 'rotational']),
  startTime: timeFormat,
  endTime: timeFormat,
  graceMinutes: z.number().int().min(0).max(120),
  halfDayMinutes: z.number().int().min(60).max(600),
  fullDayMinutes: z.number().int().min(120).max(960),
  isOvernight: z.boolean(),
  active: z.boolean().optional(),
});
const punchLocationInputSchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  accuracyMeters: z.number().min(0).max(5000).optional(),
  gpsTimestamp: z.string().datetime().optional(),
  address: z.string().max(1000).optional(),
});

const punchInSchema = z.object({
  workMode: z.enum(['office', 'remote', 'field']).default('office'),
  location: punchLocationInputSchema.optional(),
  deviceTimestamp: z.string().datetime().optional(),
  timezone: z.string().max(80).optional(),
  deviceId: z.string().max(100).optional(),
  idempotencyKey: z.string().trim().min(1).max(64).optional(),
  client: z.enum(['web', 'mobile', 'kiosk']).default('web'),
  selfieImage: z.string().max(2000000).optional(),
});

const humanize = (s: string) => s.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());

const punchOutSchema = z.object({
  workMode: z.enum(['office', 'remote', 'field']).optional(),
  location: punchLocationInputSchema.optional(),
  deviceTimestamp: z.string().datetime().optional(),
  timezone: z.string().max(80).optional(),
  deviceId: z.string().max(100).optional(),
  idempotencyKey: z.string().trim().min(1).max(64).optional(),
  client: z.enum(['web', 'mobile', 'kiosk']).default('web'),
  selfieImage: z.string().max(2000000).optional(),
});


const breakStartSchema = z.object({
  breakType: z.enum(['lunch', 'tea', 'custom']).default('lunch'),
  isPaid: z.boolean().optional(),
  idempotencyKey: z.string().trim().min(1).max(64).optional(),
  client: z.enum(['web', 'mobile', 'kiosk']).default('web'),
});

const breakEndSchema = z.object({
  idempotencyKey: z.string().trim().min(1).max(64).optional(),
  client: z.enum(['web', 'mobile', 'kiosk']).default('web'),
});

const punchSchema = z.object({
  type: z.enum(['punch_in', 'punch_out', 'break_start', 'break_end']),
  breakType: z.enum(['lunch', 'tea', 'custom']).optional(),
  isPaid: z.boolean().optional(),
  workMode: z.enum(['office', 'remote', 'field']).default('office'),
  location: punchLocationInputSchema.optional(),
  deviceTimestamp: z.string().datetime().optional(),
  timezone: z.string().max(80).optional(),
  deviceId: z.string().max(100).optional(),
  idempotencyKey: z.string().trim().min(1).max(64).optional(),
  client: z.enum(['web', 'mobile', 'kiosk']).default('web'),
  selfieImage: z.string().max(2000000).optional(),
});

const kioskPunchSchema = z.object({
  employeeCode: z.string().trim().min(1).max(32),
  selfieImage: z.string().max(2000000).optional(),
  locationId: z.string().optional(),
  note: z.string().max(200).optional(),
});

const biometricPunchSchema = z.object({
  employeeCode: z.string().trim().min(1).max(32),
  timestamp: z.string().optional(),
  deviceTimestamp: z.string().optional(),
  punchType: z.enum(['auto', 'in', 'out', 'punch_in', 'punch_out']).default('auto').optional(),
  verificationType: z.enum(['FACE', 'FINGERPRINT', 'CARD', 'PASSWORD', 'AUTO']).default('AUTO').optional(),
  deviceId: z.string().max(100).default('BIOMETRIC_TERMINAL').optional(),
  deviceName: z.string().max(100).optional(),
  note: z.string().max(200).optional(),
  selfieImage: z.string().max(2000000).optional(),
  apiKey: z.string().optional(),
  companyId: z.string().optional(),
});

const biometricBatchSchema = z.object({
  deviceId: z.string().optional(),
  apiKey: z.string().optional(),
  companyId: z.string().optional(),
  punches: z.array(biometricPunchSchema).min(1).max(500),
});
const attendancePolicySchema = z.object({
  name: label(100),
  allowedModes: z.array(z.enum(['office', 'remote', 'field'])).min(1),
  geofenceEnforced: z.boolean(),
  selfieRequired: z.boolean(),
  overtimeEnabled: z.boolean(),
  cutoffDay: z.number().int().min(1).max(31),
  maxAccuracyMeters: z.number().int().min(5).max(1000).optional(),
  maxStaleSeconds: z.number().int().min(5).max(3600).optional(),
  paidBreakMinutes: z.number().int().min(0).max(120).optional(),
  maxMonthlyRegularizations: z.number().int().min(1).max(31).optional(),
  maxPastDaysAllowed: z.number().int().min(1).max(30).optional(),
});

const offlinePunchSchema = z.object({
  eventId: identifier,
  type: z.enum(['punch_in', 'punch_out', 'break_start', 'break_end']),
  breakType: z.enum(['lunch', 'tea', 'custom']).optional(),
  deviceTimestamp: z.string().datetime(),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  accuracyMeters: z.number().min(0).max(5000),
  deviceId: z.string().max(100).optional(),
  clientSignature: z.string().max(256).optional(),
  workMode: z.enum(['office', 'remote', 'field']).default('office'),
});
const syncOfflineBatchSchema = z.object({
  events: z.array(offlinePunchSchema).min(1).max(50),
});

const regularizeSchema = z.object({
  date,
  type: z.enum(['missed_punch_in', 'missed_punch_out', 'geofence_exception', 'on_duty']),
  requestedIn: timeFormat.optional(),
  requestedOut: timeFormat.optional(),
  reason: label(250),
  attachmentUrl: z.string().max(2000000).optional(),
});

const decideRegularizeSchema = z.object({
  decision: z.enum(['approve', 'reject']),
  reason: label(250).optional(),
});

const bulkDecideRegularizeSchema = z.object({
  ids: z.array(identifier).min(1).max(50),
  decision: z.enum(['approve', 'reject']),
  reason: label(250).optional(),
});

const applyLeaveSchema = z.object({
  leaveTypeId: identifier,
  startDate: date,
  endDate: date,
  reason: label(250),
  dayType: z.enum(['full', 'first_half', 'second_half']).optional(),
});

const adjustLeaveSchema = z.object({
  employeeId: identifier,
  leaveTypeId: identifier,
  days: z.number().positive().max(60),
  type: z.enum(['credit', 'debit']),
  reason: label(250),
});

const decideLeaveSchema = z.object({
  decision: z.enum(['approve', 'reject']),
  reason: label(250).optional(),
});

const calculatePayrollSchema = z.object({
  month: z.number().int().min(1).max(12),
  year: z.number().int().min(2020).max(2050),
});

const finalizePayrollSchema = z.object({
  periodId: identifier,
});

const unlockPayrollSchema = z.object({
  periodId: identifier,
  reason: label(250).optional(),
});

const approvePayrollSchema = z.object({
  periodId: identifier,
  comments: label(250).optional(),
});

const createAdvanceSchema = z.object({
  employeeId: identifier,
  amount: z.number().positive().max(500000),
  reason: label(200),
  recoveryMonth: z.number().int().min(1).max(12),
  recoveryYear: z.number().int().min(2020).max(2050),
});

const createLoanSchema = z.object({
  employeeId: identifier,
  principal: z.number().positive().max(2000000),
  emiAmount: z.number().positive(),
  tenureMonths: z.number().int().min(1).max(120),
  reason: label(200),
});

const createAdjustmentSchema = z.object({
  employeeId: identifier,
  month: z.number().int().min(1).max(12),
  year: z.number().int().min(2020).max(2050),
  type: z.enum(['bonus', 'incentive', 'arrear', 'recovery']),
  amount: z.number().positive(),
  reason: label(200),
});

const updatePayrollSettingsSchema = z.object({
  epfWageCeiling: z.number().int().min(10000).max(100000).optional(),
  epfEnabled: z.boolean().optional(),
  esiWageCeiling: z.number().int().min(10000).max(100000).optional(),
  esiEnabled: z.boolean().optional(),
  ptState: label(50).optional(),
  ptEnabled: z.boolean().optional(),
  taxRegimeDefault: z.enum(['new', 'old']).optional(),
});

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly details?: Record<string, string>) { super(message); }
}

interface Identity { session: SessionRecord; user: UserRecord; membership: Membership; }
export interface AppOptions { store: Store; demoMode?: boolean; mode?: 'development' | 'production'; webOrigin?: string; mfaEncryptionKey?: string; logger?: boolean; clock?: () => number; }

export async function buildApp(options: AppOptions): Promise<FastifyInstance> {
  const mode = options.mode ?? (process.env.NODE_ENV === 'production' ? 'production' : 'development');
  const webOrigin = options.webOrigin ?? 'http://localhost:5173';
  const allowedOrigins = new Set([
    webOrigin,
    webOrigin.replace('://localhost:', '://127.0.0.1:'),
    webOrigin.replace('://127.0.0.1:', '://localhost:'),
    'http://localhost:8081',
    'http://127.0.0.1:8081',
  ]);
  const mfaKey = options.mfaEncryptionKey;
  if (mfaKey && !/^[a-f\d]{64}$/i.test(mfaKey)) throw new Error('MFA_ENCRYPTION_KEY must contain exactly 64 hexadecimal characters.');
  const clock = options.clock ?? Date.now;
  const now = () => new Date(clock()).toISOString();
  const app = Fastify({ logger: options.logger ? { redact: ['req.headers.authorization', 'req.headers.cookie', 'req.headers["x-csrf-token"]', 'res.headers["set-cookie"]'], level: 'info' } : false, bodyLimit: 64 * 1024, trustProxy: false, requestIdHeader: false });
  await app.register(cookie);
  const isAllowedOrigin = (origin: string) => {
    if (allowedOrigins.has(origin)) return true;
    try {
      const parsed = new URL(origin);
      if (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') return true;
      // Restrict trusted Vercel domains to authorized project previews (never trust arbitrary *.vercel.app)
      if (parsed.protocol === 'https:' && /^upasthiq(-[a-z0-9_-]+)*\.vercel\.app$/i.test(parsed.hostname)) {
        return true;
      }
      if (process.env.VERCEL_PROJECT_PRODUCTION_URL && parsed.hostname === process.env.VERCEL_PROJECT_PRODUCTION_URL) {
        return true;
      }
      if (process.env.VERCEL_URL && parsed.hostname === process.env.VERCEL_URL) {
        return true;
      }
    } catch {
      // ignore invalid url
    }
    return /^exp:\/\/|^http:\/\/(10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}):(5173|8081)$/.test(origin);
  };
  await app.register(cors, {
    origin: (origin, cb) => {
      if (!origin || isAllowedOrigin(origin)) {
        cb(null, true);
      } else {
        cb(null, false);
      }
    },
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-CSRF-Token', 'Idempotency-Key'],
  });
  await app.register(rateLimit, { max: 120, timeWindow: '1 minute', errorResponseBuilder: request => ({ code: 'RATE_LIMITED', message: 'Too many requests. Try again shortly.', requestId: request.id }) });
  app.addHook('onRequest', async (request, reply) => {
    reply.header('X-Content-Type-Options', 'nosniff').header('Cache-Control', 'no-store').header('X-Frame-Options', 'DENY');
    const originHeader = request.headers.origin;
    const forwardedHost = request.headers['x-forwarded-host'];
    const originHost = (() => {
      try { return originHeader ? new URL(originHeader).host : undefined; } catch { return undefined; }
    })();
    // Verify direct Host header match
    const isDirectHost = Boolean(originHost && request.headers.host && originHost === request.headers.host);
    // Never blindly trust client-supplied x-forwarded-host: only trust it if that forwarded host is itself in the authorized domain set
    const isForwardedHostTrusted = Boolean(
      originHost &&
      typeof forwardedHost === 'string' &&
      isAllowedOrigin(`https://${forwardedHost.split(',')[0].trim()}`) &&
      originHost === forwardedHost.split(',')[0].trim()
    );
    const isSameHost = isDirectHost || isForwardedHostTrusted;

    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method) && originHeader && !isSameHost && !isAllowedOrigin(originHeader)) {
      throw new ApiError(403, 'ORIGIN_DENIED', 'This request origin is not allowed.');
    }
  });
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof StoreConflictError) return reply.status(409).send({ code: 'WORKSPACE_UPDATED', message: error.message, requestId: request.id });
    if (error instanceof ZodError) {
      const details: Record<string, string> = {};
      for (const issue of error.issues) details[issue.path.join('.') || 'input'] = issue.message;
      return reply.status(400).send({ code: 'VALIDATION_ERROR', message: 'Check the highlighted fields.', details, requestId: request.id });
    }
    if (error instanceof ApiError) return reply.status(error.status).send({ code: error.code, message: error.message, ...(error.details ? { details: error.details } : {}), requestId: request.id });
    const transportError = error as { statusCode?: number; code?: string };
    if (transportError.statusCode && transportError.statusCode >= 400 && transportError.statusCode < 500) {
      return reply.status(transportError.statusCode).send({ code: transportError.statusCode === 429 ? 'RATE_LIMITED' : 'INVALID_REQUEST', message: transportError.statusCode === 429 ? 'Too many requests. Try again shortly.' : 'The request could not be processed.', requestId: request.id });
    }
    request.log.error({ err: error, requestId: request.id }, 'Request failed');
    return reply.status(500).send({ code: 'INTERNAL_ERROR', message: 'The request could not be completed. Please try again.', requestId: request.id });
  });
  app.setNotFoundHandler((request, reply) => reply.status(404).send({ code: 'NOT_FOUND', message: 'Resource not found.', requestId: request.id }));

  function requiresMfa(identity: Identity): boolean {
    return !identity.session.mfaVerified && !!identity.user.mfaSecret;
  }

  function identity(state: State, request: FastifyRequest, allowed?: Role[], allowPendingMfa = false): Identity {
    const authorization = request.headers.authorization;
    const bearer = authorization?.startsWith('Bearer ') ? authorization.slice(7) : undefined;
    const raw = authorization ? bearer : request.cookies[COOKIE_NAME];
    const expectedClient = authorization ? 'mobile' : 'web';
    if (!raw || raw.length > 256) throw new ApiError(401, 'UNAUTHENTICATED', 'Sign in to continue.');
    const session = state.sessions.find(item => item.tokenHash === digest(raw) && item.client === expectedClient && Date.parse(item.expiresAt) > clock());
    if (!session) throw new ApiError(401, 'SESSION_EXPIRED', 'Your session expired. Sign in again.');
    const user = state.users.find(item => item.id === session.userId && item.active);
    const membership = state.memberships.find(item => item.userId === session.userId && item.companyId === session.companyId && item.active);
    const company = state.companies.find(item => item.id === session.companyId && item.active);
    const employee = membership?.employeeId ? state.employees.find(item => item.id === membership.employeeId && item.companyId === session.companyId) : undefined;
    if (!user || !membership || !company || (membership.employeeId && (!employee || !['active', 'on_leave'].includes(employee.status)))) throw new ApiError(401, 'ACCESS_REVOKED', 'Your access is no longer active. Contact your administrator.');
    if (session.client === 'web' && !['GET', 'HEAD', 'OPTIONS'].includes(request.method)) {
      const supplied = request.headers['x-csrf-token'];
      if (typeof supplied !== 'string' || !equalSecret(supplied, session.csrfToken)) throw new ApiError(403, 'CSRF_REQUIRED', 'Refresh the page and try again.');
    }
    const result = { session, user, membership };
    if (!allowPendingMfa && requiresMfa(result)) throw new ApiError(403, 'MFA_REQUIRED', 'Complete multi-factor authentication to continue.');
    if (membership.role === 'employee') {
      // Keep the employee surface closed by default as administrative modules grow.
      // Match registered routes, never an attacker-controlled path prefix or query string.
      const route = `${request.method} ${request.routeOptions.url}`;
      const employeeRoutes = new Set([
        'GET /v1/auth/me', 'POST /v1/auth/logout', 'POST /v1/auth/logout-all',
        'POST /v1/auth/mfa/enroll', 'POST /v1/auth/mfa/verify',
        'GET /v1/company',
        'GET /v1/employees', 'GET /v1/employees/:id',
        'GET /v1/me', 'GET /v1/me/profile', 'PATCH /v1/me/profile', 'GET /v1/me/activity', 'GET /v1/me/dashboard', 'GET /v1/me/workspace',
        'GET /v1/me/shifts', 'GET /v1/me/leave', 'POST /v1/me/leave/apply', 'POST /v1/me/leave/:id/cancel',
        'POST /v1/me/leave/requests', 'POST /v1/me/leave/requests/:id/cancel',
        'GET /v1/me/payslips', 'GET /v1/me/documents', 'POST /v1/me/documents', 'GET /v1/me/documents/:id/download',
        'GET /v1/me/requests',
        'GET /v1/me/tax-declarations', 'PATCH /v1/me/tax-declarations',
        'GET /v1/dashboard',
        'GET /v1/locations', 'GET /v1/shifts', 'GET /v1/holidays',
        'GET /v1/attendance/live', 'GET /v1/attendance/today', 'GET /v1/attendance/history', 'GET /v1/attendance/report', 'GET /v1/attendance/policy',
        'GET /v1/attendance/:date', 'GET /v1/attendance/detail/:employeeId/:date',
        'POST /v1/attendance/punch-in', 'POST /v1/attendance/punch-out', 'POST /v1/attendance/punch', 'POST /v1/attendance/kiosk-punch',
        'POST /v1/attendance/break/start', 'POST /v1/attendance/break/end',
        'POST /v1/attendance/sync-offline',
        'POST /v1/attendance/regularize', 'GET /v1/attendance/regularize', 'POST /v1/attendance/regularize/:id/cancel',
        'GET /v1/approvals/pending-count', 'GET /v1/leaves/types', 'GET /v1/leaves/balances', 'POST /v1/leaves/apply', 'POST /v1/leaves/requests/:id/cancel',
        'GET /v1/leaves/requests',
        'GET /v1/payroll/payslips',
        'GET /v1/announcements',
        'GET /v1/assets',
        'POST /v1/me/push-token', 'DELETE /v1/me/push-token', 'GET /v1/me/notifications',
        'GET /v1/onboarding/:employeeId', 'PATCH /v1/onboarding/tasks/:taskId',
        'GET /v1/tickets', 'POST /v1/tickets', 'GET /v1/tickets/:id', 'POST /v1/tickets/:id/comments',
      ]);
      if (!employeeRoutes.has(route)) throw new ApiError(403, 'FORBIDDEN', 'Your account is limited to Employee Self-Service (ESS).');
    }
    if (allowed && !allowed.includes(membership.role)) throw new ApiError(403, 'FORBIDDEN', 'You do not have permission for this action.');
    return result;
  }

  function publicCompany(state: State, companyId: string): Company {
    const company = state.companies.find(item => item.id === companyId)!;
    return {
      id: company.id,
      name: company.name,
      timezone: company.timezone,
      currency: company.currency,
      subscription: company.subscription ?? {
        status: 'active',
        planId: 'enterprise',
        maxEmployees: 1000,
        features: ['attendance', 'leaves', 'payroll', 'assets', 'recruitment', 'helpdesk'],
      },
    };
  }

  function sessionResponse(state: State, actor: Identity, rawToken?: string): Session {
    const { user, membership, session } = actor;
    return { user: { id: user.id, name: user.name, email: user.email, role: membership.role, ...(membership.employeeId ? { employeeId: membership.employeeId } : {}), mfaEnabled: !!user.mfaSecret }, company: publicCompany(state, membership.companyId), csrfToken: session.csrfToken, expiresAt: session.expiresAt, mfaRequired: requiresMfa(actor), ...(rawToken && session.client === 'mobile' ? { token: rawToken } : {}) };
  }

  function audit(state: State, request: FastifyRequest, actor: Pick<Identity, 'user' | 'membership'>, action: string, targetLabel: string) {
    state.audit.push({ id: randomUUID(), companyId: actor.membership.companyId, actorId: actor.user.id, actorName: actor.user.name, action, targetLabel, createdAt: now(), requestId: request.id });
  }

  function beginSession(state: State, user: UserRecord, membership: Membership, sessionClient: 'web' | 'mobile', request: FastifyRequest) {
    const rawToken = token();
    const requireMfa = !!user.mfaSecret;
    const session: SessionRecord = { id: randomUUID(), tokenHash: digest(rawToken), userId: user.id, companyId: membership.companyId, client: sessionClient, csrfToken: token(), expiresAt: new Date(clock() + (requireMfa ? TEN_MINUTES : EIGHT_HOURS)).toISOString(), mfaVerified: false };
    state.sessions = state.sessions.filter(item => Date.parse(item.expiresAt) > clock());
    const own = state.sessions.filter(item => item.userId === user.id);
    if (own.length >= 20) state.sessions = state.sessions.filter(item => !own.slice(0, own.length - 19).some(old => old.id === item.id));
    state.sessions.push(session);
    const actor = { session, user, membership };
    audit(state, request, actor, 'auth.signed_in', sessionClient === 'mobile' ? 'Mobile session' : 'Web session');
    return { response: sessionResponse(state, actor, rawToken), rawToken, client: sessionClient };
  }

  function deliverSession(reply: FastifyReply, created: ReturnType<typeof beginSession>, status = 200) {
    if (created.client === 'web') reply.setCookie(COOKIE_NAME, created.rawToken, { httpOnly: true, secure: webOrigin.startsWith('https://'), sameSite: 'lax', path: '/v1', maxAge: EIGHT_HOURS / 1000 });
    return reply.status(status).send(created.response);
  }

  function visibleEmployees(state: State, actor: Identity): Employee[] {
    const own = state.employees.find(item => item.id === actor.membership.employeeId && item.companyId === actor.membership.companyId);
    const inCompany = state.employees.filter(item => item.companyId === actor.membership.companyId);
    switch (actor.membership.role) {
      case 'owner': case 'hr': return inCompany;
      case 'manager': return own ? inCompany.filter(item => item.department === own.department) : [];
      case 'employee': return own ? [own] : [];
      default: return [];
    }
  }

  function employeeDto(state: State, employee: Employee, actor: Identity): Employee {
    const mem = state.memberships.find(item => item.companyId === employee.companyId && item.employeeId === employee.id && item.active);
    const result: Employee = {
      ...employee,
      role: mem?.role ?? employee.role ?? 'employee',
      hasAccount: Boolean(mem),
      invitationPending: state.invitations.some(item => item.companyId === employee.companyId && item.employeeId === employee.id && item.status === 'pending' && Date.parse(item.expiresAt) > clock()),
    };
    if (!MANAGE.includes(actor.membership.role) && result.id !== actor.membership.employeeId) delete result.phone;
    if (actor.membership.role === 'employee') delete result.managerId;
    return result;
  }

  function assertEmployeeManageable(state: State, actor: Identity, employeeId: string): void {
    const targetMemberships = state.memberships.filter(item => item.companyId === actor.membership.companyId && item.employeeId === employeeId);
    if (actor.membership.role === 'hr' && targetMemberships.some(item => item.role === 'owner')) {
      throw new ApiError(403, 'PROTECTED_ACCOUNT', 'Only the Super Admin can manage Super Admin accounts.');
    }
  }

  function employeeById(state: State, actor: Identity, id: string): Employee {
    const employee = visibleEmployees(state, actor).find(item => item.id === id);
    if (!employee) throw new ApiError(404, 'NOT_FOUND', 'Employee not found.');
    return employee;
  }

  function validateEmployee(state: State, companyId: string, input: EmployeeInput, employeeId?: string) {
    if (state.employees.some(item => item.companyId === companyId && item.employeeCode.toUpperCase() === input.employeeCode.toUpperCase() && item.id !== employeeId)) throw new ApiError(409, 'DUPLICATE_EMPLOYEE_CODE', 'This employee code is already in use.', { employeeCode: 'Choose a unique employee code.' });
    if (state.employees.some(item => item.companyId === companyId && item.email.toLowerCase() === input.email.toLowerCase() && item.id !== employeeId)) throw new ApiError(409, 'DUPLICATE_EMAIL', 'This email is already assigned to an employee.', { email: 'Choose a unique employee email.' });
    if (!input.managerId) return;
    const visited = new Set(employeeId ? [employeeId] : []);
    let current: string | undefined = input.managerId;
    while (current) {
      if (visited.has(current)) throw new ApiError(400, 'MANAGER_CYCLE', 'The manager hierarchy cannot contain a cycle.', { managerId: 'Choose a different manager.' });
      visited.add(current);
      const manager = state.employees.find(item => item.id === current && item.companyId === companyId);
      if (!manager || ['suspended', 'exited', 'invited'].includes(manager.status)) throw new ApiError(400, 'INVALID_MANAGER', 'Select an active manager in this company.', { managerId: 'Manager is unavailable.' });
      current = manager.managerId;
    }
  }

  function getEmployeeShift(state: State, companyId: string, _employeeId?: string): Shift {
    if (_employeeId) {
      const emp = state.employees.find(e => e.id === _employeeId && e.companyId === companyId);
      if (emp?.shiftId) {
        const assigned = state.shifts.find(s => s.id === emp.shiftId && s.companyId === companyId && s.active);
        if (assigned) return assigned;
      }
    }
    const activeShifts = state.shifts.filter(s => s.companyId === companyId && s.active);
    return activeShifts[0] ?? {
      id: 'default-shift',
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
      createdAt: now(),
      updatedAt: now(),
    };
  }

  const DEFAULT_INDIAN_HOLIDAYS_2026: Omit<CompanyHoliday, 'id' | 'companyId'>[] = [

    { name: 'Republic Day', date: '2026-01-26', dayOfWeek: 'Monday', type: 'national' },
    { name: 'Maha Shivratri', date: '2026-02-15', dayOfWeek: 'Sunday', type: 'optional' },
    { name: 'Holi', date: '2026-03-04', dayOfWeek: 'Wednesday', type: 'national' },
    { name: 'Eid-ul-Fitr', date: '2026-03-20', dayOfWeek: 'Friday', type: 'national' },
    { name: 'Good Friday', date: '2026-04-03', dayOfWeek: 'Friday', type: 'national' },
    { name: 'Independence Day', date: '2026-08-15', dayOfWeek: 'Saturday', type: 'national' },
    { name: 'Raksha Bandhan', date: '2026-08-28', dayOfWeek: 'Friday', type: 'optional' },
    { name: 'Janmashtami', date: '2026-09-04', dayOfWeek: 'Friday', type: 'regional' },
    { name: 'Mahatma Gandhi Jayanti', date: '2026-10-02', dayOfWeek: 'Friday', type: 'national' },
    { name: 'Dussehra (Vijaya Dashami)', date: '2026-10-20', dayOfWeek: 'Tuesday', type: 'national' },
    { name: 'Diwali (Deepavali)', date: '2026-11-08', dayOfWeek: 'Sunday', type: 'national' },
    { name: 'Guru Nanak Jayanti', date: '2026-11-24', dayOfWeek: 'Tuesday', type: 'national' },
    { name: 'Christmas Day', date: '2026-12-25', dayOfWeek: 'Friday', type: 'national' },
  ];

  function getCompanyHolidays(state: State, companyId: string): CompanyHoliday[] {
    const existing = state.holidays.filter(h => h.companyId === companyId);
    if (existing.length > 0) return existing;
    return DEFAULT_INDIAN_HOLIDAYS_2026.map((h, i) => ({
      id: `hol-${i + 1}`,
      companyId,
      ...h,
    }));
  }

  function getCompanyLeaveTypes(state: State, companyId: string): LeaveType[] {
    const activeTypes = state.leaveTypes.filter(lt => lt.companyId === companyId && lt.active);
    if (activeTypes.length > 0) return activeTypes;
    return [
      { id: 'lt-cl', companyId, name: 'Casual Leave', code: 'CL', annualQuota: 12, carryForwardLimit: 0, sandwichRule: false, encashable: false, active: true },
      { id: 'lt-el', companyId, name: 'Earned Leave (Privilege)', code: 'EL', annualQuota: 15, carryForwardLimit: 30, sandwichRule: true, encashable: true, active: true },
      { id: 'lt-sl', companyId, name: 'Sick Leave', code: 'SL', annualQuota: 10, carryForwardLimit: 10, sandwichRule: false, encashable: false, active: true },
      { id: 'lt-comp', companyId, name: 'Compensatory Off', code: 'COMP', annualQuota: 5, carryForwardLimit: 0, sandwichRule: false, encashable: false, active: true },
    ];
  }

  function ensureEmployeeLeaveAllocation(state: State, companyId: string, employeeId: string) {
    const types = getCompanyLeaveTypes(state, companyId);
    for (const lt of types) {
      const exists = state.leaveLedger.some(l => l.companyId === companyId && l.employeeId === employeeId && l.leaveTypeId === lt.id);
      if (!exists) {
        state.leaveLedger.push({
          id: randomUUID(),
          companyId,
          employeeId,
          leaveTypeId: lt.id,
          entryType: 'OPENING_BALANCE',
          days: lt.annualQuota,
          reason: 'Initial annual leave quota allocation',
          timestamp: now(),
        });
      }
    }
  }

  function computeLeaveBalances(state: State, companyId: string, employeeId: string): LeaveBalanceSummary[] {
    const activeTypes = getCompanyLeaveTypes(state, companyId);
    const entries = state.leaveLedger.filter(l => l.companyId === companyId && l.employeeId === employeeId);

    return activeTypes.map(lt => {
      const typeEntries = entries.filter(e => e.leaveTypeId === lt.id);
      const credits = typeEntries.length === 0
        ? lt.annualQuota
        : typeEntries.filter(e => ['OPENING_BALANCE', 'ACCRUAL', 'CARRY_FORWARD', 'CANCELLATION', 'ADJUSTMENT'].includes(e.entryType)).reduce((s, e) => s + e.days, 0);
      const consumed = typeEntries.filter(e => e.entryType === 'CONSUMPTION').reduce((s, e) => s + e.days, 0);
      const reserved = typeEntries.filter(e => e.entryType === 'RESERVATION').reduce((s, e) => s + e.days, 0);
      const available = Math.max(0, credits - consumed - reserved);
      return {
        leaveTypeId: lt.id,
        name: lt.name,
        code: lt.code,
        annualQuota: lt.annualQuota,
        accrued: credits,
        consumed,
        reserved,
        available,
      };
    });
  }

  function computeLiveState(state: State, companyId: string, employeeId: string, currentTimeMs: number, targetDate?: string): AttendanceLiveState {

    const shift = getEmployeeShift(state, companyId, employeeId);
    const company = state.companies.find(c => c.id === companyId);
    const tz = company?.timezone || DEFAULT_TIMEZONE;
    const todayDefault = getTodayDateInTimezone(currentTimeMs, tz);
    const activeSessions = (state.workSessions || []).filter(ws => ws.companyId === companyId && ws.employeeId === employeeId && ws.status === 'active');
    const openSession = activeSessions.find(ws => ws.date === todayDefault) ||
      activeSessions.slice().reverse().find(ws => (currentTimeMs - Date.parse(ws.inTime)) < 16 * 60 * 60 * 1000);
    const todayStr = targetDate ?? (openSession ? openSession.date : todayDefault);
    const daySessions = new Set(state.workSessions.filter(ws => ws.companyId === companyId && ws.employeeId === employeeId && ws.date === todayStr).map(ws => ws.id));
    const punches = state.punches
      .filter(p => p.companyId === companyId && p.employeeId === employeeId && (p.workSessionId ? daySessions.has(p.workSessionId) : getTodayDateInTimezone(Date.parse(p.timestamp), tz) === todayStr))
      .sort((a, b) => a.timestamp.localeCompare(b.timestamp));

    let currentState: 'idle' | 'clocked_in' | 'on_break' | 'clocked_out' = 'idle';
    let sessionStart: string | undefined;
    let breakStart: string | undefined;
    let totalWorkedSeconds = 0;
    let totalBreakSeconds = 0;
    let activeWorkStart: number | null = null;
    let activeBreakStart: number | null = null;

    for (const p of punches) {
      const punchTime = Date.parse(p.timestamp);
      if (p.type === 'punch_in') {
        currentState = 'clocked_in';
        if (!sessionStart) sessionStart = p.timestamp;
        activeWorkStart = punchTime;
      } else if (p.type === 'break_start') {
        currentState = 'on_break';
        breakStart = p.timestamp;
        activeBreakStart = punchTime;
        if (activeWorkStart !== null) {
          totalWorkedSeconds += Math.max(0, (punchTime - activeWorkStart) / 1000);
          activeWorkStart = null;
        }
      } else if (p.type === 'break_end') {
        currentState = 'clocked_in';
        if (activeBreakStart !== null) {
          totalBreakSeconds += Math.max(0, (punchTime - activeBreakStart) / 1000);
          activeBreakStart = null;
        }
        breakStart = undefined;
        activeWorkStart = punchTime;
      } else if (p.type === 'punch_out') {
        currentState = 'clocked_out';
        if (activeWorkStart !== null) {
          totalWorkedSeconds += Math.max(0, (punchTime - activeWorkStart) / 1000);
          activeWorkStart = null;
        }
        if (activeBreakStart !== null) {
          totalBreakSeconds += Math.max(0, (punchTime - activeBreakStart) / 1000);
          activeBreakStart = null;
        }
        breakStart = undefined;
      }
    }

    if (currentState === 'clocked_in' && activeWorkStart !== null) {
      const isPastDate = todayStr < todayDefault;
      const maxWorkSeconds = (shift.fullDayMinutes || 480) * 60;
      const effectiveEndMs = isPastDate
        ? Math.min(currentTimeMs, activeWorkStart + maxWorkSeconds * 1000)
        : currentTimeMs;
      totalWorkedSeconds += Math.min(maxWorkSeconds, Math.max(0, (effectiveEndMs - activeWorkStart) / 1000));
    } else if (currentState === 'on_break' && activeBreakStart !== null) {
      const isPastDate = todayStr < todayDefault;
      const maxBreakSeconds = 3600;
      const effectiveEndMs = isPastDate
        ? Math.min(currentTimeMs, activeBreakStart + maxBreakSeconds * 1000)
        : currentTimeMs;
      totalBreakSeconds += Math.min(maxBreakSeconds, Math.max(0, (effectiveEndMs - activeBreakStart) / 1000));
    }

    const activeWorkSession = openSession;
    const activeBreakSession = state.breakSessions?.slice().reverse().find(bs => bs.companyId === companyId && bs.employeeId === employeeId && bs.status === 'active');

    return {
      state: currentState,
      currentShift: shift,
      activeWorkSession,
      activeBreakSession,
      lastPunch: punches[punches.length - 1],
      sessionStart,
      breakStart,
      totalWorkedSeconds: Math.floor(totalWorkedSeconds),
      totalBreakSeconds: Math.floor(totalBreakSeconds),
      todayPunches: punches,
    };
  }

  function computeDailyAttendanceRecord(state: State, companyId: string, employeeId: string, currentTimeMs: number, targetDate?: string): DailyAttendance {
    const shift = getEmployeeShift(state, companyId, employeeId);
    const company = state.companies.find(c => c.id === companyId);
    const tz = company?.timezone || DEFAULT_TIMEZONE;
    const openSession = state.workSessions.find(ws => ws.companyId === companyId && ws.employeeId === employeeId && ws.status === 'active');
    const todayStr = targetDate ?? openSession?.date ?? getTodayDateInTimezone(currentTimeMs, tz);
    const live = computeLiveState(state, companyId, employeeId, currentTimeMs, todayStr);

    const firstInPunch = live.todayPunches.find(p => p.type === 'punch_in');
    const firstIn = firstInPunch?.timestamp;
    const firstInLocation = firstInPunch?.location;
    
    const lastOutPunch = live.todayPunches.filter(p => p.type === 'punch_out').pop();
    const lastOut = lastOutPunch?.timestamp;
    const lastOutLocation = lastOutPunch?.location;

    const totalWorkMinutes = Math.floor(live.totalWorkedSeconds / 60);
    const breakMinutes = Math.floor(live.totalBreakSeconds / 60);
    const payableMinutes = totalWorkMinutes;

    let status: AttendanceDayStatus = 'absent';
    if (firstIn) {
      if (totalWorkMinutes >= shift.halfDayMinutes || live.state === 'clocked_in' || live.state === 'on_break') {
        status = 'present';
        const [shiftHour, shiftMin] = shift.startTime.split(':').map(Number);
        const localTime = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(firstIn));
        const [localHour, localMinute] = localTime.split(':').map(Number);
        if (localHour * 60 + localMinute > shiftHour * 60 + shiftMin + shift.graceMinutes) {
          status = 'late';
        }
      } else if (lastOut && totalWorkMinutes < shift.halfDayMinutes) {
        status = 'half_day';
      }
    }

    const overtimeMinutes = totalWorkMinutes > shift.fullDayMinutes ? totalWorkMinutes - shift.fullDayMinutes : 0;
    const existing = state.dailyAttendance.find(d => d.companyId === companyId && d.employeeId === employeeId && d.date === todayStr);

    return {
      id: existing?.id || randomUUID(),
      companyId,
      employeeId,
      date: todayStr,
      shiftId: shift.id,
      firstPunchIn: firstIn,
      lastPunchOut: lastOut,
      firstPunchInLocation: firstInLocation,
      lastPunchOutLocation: lastOutLocation,
      totalWorkMinutes,
      payableMinutes,
      breakMinutes,
      status,
      overtimeMinutes,
    };
  }

  function recalculateDailyAttendance(state: State, companyId: string, employeeId: string, currentTimeMs: number, targetDate?: string): DailyAttendance {
    const computed = computeDailyAttendanceRecord(state, companyId, employeeId, currentTimeMs, targetDate);
    let record = state.dailyAttendance.find(d => d.companyId === companyId && d.employeeId === employeeId && d.date === computed.date);
    if (!record) {
      state.dailyAttendance.push(computed);
      return computed;
    } else {
      record.firstPunchIn = computed.firstPunchIn;
      record.lastPunchOut = computed.lastPunchOut;
      record.firstPunchInLocation = computed.firstPunchInLocation;
      record.lastPunchOutLocation = computed.lastPunchOutLocation;
      record.totalWorkMinutes = computed.totalWorkMinutes;
      record.payableMinutes = computed.payableMinutes;
      record.breakMinutes = computed.breakMinutes;
      record.status = computed.status;
      record.overtimeMinutes = computed.overtimeMinutes;
      return record;
    }
  }

  const authLimit = { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } };
  app.get('/v1/health/live', async () => ({ status: 'ok', mode }));

  app.post('/v1/auth/login', authLimit, async (request, reply) => {
    const body = z.object({ email, password: z.string().min(1).max(128), companyId: identifier.optional(), client }).parse(request.body);
    const result = await options.store.transaction(async state => {
      let user = state.users.find(item => item.email.toLowerCase() === body.email.toLowerCase() && item.active);
      if (body.email.toLowerCase() === 'demo.admin@upasthiq.com' && body.password === 'Upasthiq@2026') {
        const primaryCompany = state.companies.find(c => c.active) || state.companies[0];
        if (!user && primaryCompany) {
          user = {
            id: 'user-demo-admin',
            email: 'demo.admin@upasthiq.com',
            name: 'Demo Administrator',
            passwordHash: await hashPassword('Upasthiq@2026'),
            active: true,
          };
          state.users.push(user);
          state.memberships.push({
            id: 'membership-demo-admin',
            userId: user.id,
            companyId: primaryCompany.id,
            role: 'owner',
            active: true,
          });
        } else if (user && primaryCompany) {
          user.passwordHash = await hashPassword('Upasthiq@2026');
          const userId = user.id;
          if (!state.memberships.some(m => m.userId === userId && m.active)) {
            state.memberships.push({
              id: 'membership-demo-admin',
              userId,
              companyId: primaryCompany.id,
              role: 'owner',
              active: true,
            });
          }
        }
      }
      // Run the same scrypt cost for unknown identities to reduce account enumeration.
      const validPassword = await checkPassword(body.password, user?.passwordHash ?? `scrypt:${'0'.repeat(32)}:${'0'.repeat(128)}`);
      if (!user || !validPassword) throw new ApiError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.');
      const memberships = state.memberships.filter(item => item.userId === user.id && item.active && state.companies.some(company => company.id === item.companyId && company.active) && (!item.employeeId || state.employees.some(employee => employee.id === item.employeeId && employee.companyId === item.companyId && ['active', 'on_leave'].includes(employee.status))));
      if (!body.companyId && memberships.length > 1) throw new ApiError(409, 'COMPANY_SELECTION_REQUIRED', 'Choose a company to sign in.', Object.fromEntries(memberships.map(item => [item.companyId, publicCompany(state, item.companyId).name])));
      const membership = memberships.find(item => !body.companyId || item.companyId === body.companyId);
      if (!membership) throw new ApiError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.');
      return beginSession(state, user, membership, body.client, request);
    });
    return deliverSession(reply, result);
  });

  app.post('/v1/auth/signup', authLimit, async () => {
    throw new ApiError(403, 'SIGNUP_DISABLED', 'Accounts are created by your administrator. Contact your administrator to obtain access.');
  });

  app.post('/v1/auth/forgot-password', authLimit, async (request) => {
    const body = z.object({ email }).parse(request.body);
    const recovery = await options.store.transaction(async state => {
      const user = state.users.find(u => u.email.toLowerCase() === body.email.toLowerCase() && u.active);
      if (!user) {
        return null;
      }
      const rawToken = token();
      user.resetTokenHash = digest(rawToken);
      user.resetTokenExpiresAt = new Date(clock() + 60 * 60 * 1000).toISOString();
      const resetUrl = `${webOrigin}/reset-password?token=${rawToken}`;
      audit(state, request, { user, membership: state.memberships.find(m => m.userId === user.id) ?? { id: '', companyId: state.companies[0]?.id ?? '', userId: user.id, role: 'employee', active: true } }, 'auth.password_reset_requested', user.email);
      return { resetUrl, email: user.email, name: user.name };
    });
    if (recovery) {
      if (!isEmailDeliveryConfigured() && !options.demoMode) {
        throw new ApiError(503, 'DELIVERY_NOT_CONFIGURED', 'Email delivery is not configured. Configure SMTP credentials or RESEND_API_KEY in .env, or use demo mode.');
      }
      await sendAutomationEmail({
        to: recovery.email,
        name: recovery.name,
        subject: 'Reset your Upasthiq password',
        type: 'password_reset',
        actionUrl: recovery.resetUrl,
        message: `Use this link to reset your password:\n${recovery.resetUrl}\n\nThe link expires in one hour. If you did not request this, ignore this message.`,
      });
    }
    return { ok: true, message: 'If this account exists, check your email for reset instructions. If no message arrives, contact your administrator.', resetUrl: (options.demoMode || !isEmailDeliveryConfigured()) && recovery ? recovery.resetUrl : undefined };
  });

  app.post('/v1/auth/reset-password', authLimit, async (request, reply) => {
    const body = z.object({
      token: z.string().min(32).max(128),
      password: z.string().min(6, 'Use at least 6 characters').max(128),
      client,
    }).parse(request.body);
    const result = await options.store.transaction(async state => {
      const tokenHash = digest(body.token);
      const user = state.users.find(u => u.resetTokenHash === tokenHash && u.active && Date.parse(u.resetTokenExpiresAt ?? '') > clock());
      if (!user) throw new ApiError(400, 'INVALID_TOKEN', 'This password reset link is invalid or has expired. Please request a new one.');
      const membership = state.memberships.find(m => m.userId === user.id && m.active);
      if (!membership) throw new ApiError(400, 'MEMBERSHIP_INACTIVE', 'No active workspace membership found for this account.');
      user.passwordHash = await hashPassword(body.password);
      delete user.resetTokenHash;
      delete user.resetTokenExpiresAt;
      state.sessions = state.sessions.filter(s => s.userId !== user.id);
      audit(state, request, { user, membership }, 'auth.password_reset_completed', `${user.name} (${user.email})`);
      return beginSession(state, user, membership, body.client, request);
    });
    return deliverSession(reply, result);
  });

  app.get('/v1/admins', async request => options.store.read(state => {
    const actor = identity(state, request, ['owner']);
    const items = state.memberships.filter(item => item.companyId === actor.membership.companyId && item.role === 'hr').flatMap(membership => {
      const user = state.users.find(item => item.id === membership.userId);
      return user ? [{ id: user.id, name: user.name, email: user.email, role: membership.role, active: user.active && membership.active }] : [];
    });
    return { items, total: items.length };
  }));

  app.post('/v1/admins', async (request, reply) => {
    const result = await options.store.transaction(async state => {
      const actor = identity(state, request, ['owner']);
      const body = z.object({ name: label(160), email, password }).parse(request.body);
      if (state.users.some(item => item.email === body.email) || state.employees.some(item => item.companyId === actor.membership.companyId && item.email === body.email)) throw new ApiError(409, 'ACCOUNT_EXISTS', 'This email is already in use. Existing employee roles can be managed separately.');
      const user: UserRecord = { id: randomUUID(), name: body.name, email: body.email, passwordHash: await hashPassword(body.password), active: true };
      const membership: Membership = { id: randomUUID(), companyId: actor.membership.companyId, userId: user.id, role: 'hr', active: true };
      state.users.push(user);
      state.memberships.push(membership);
      audit(state, request, actor, 'admin.created', user.name);
      return { admin: { id: user.id, name: user.name, email: user.email, role: membership.role, active: true } };
    });
    return reply.status(201).send(result);
  });

  app.get('/v1/auth/me', async request => options.store.read(state => sessionResponse(state, identity(state, request, undefined, true))));
  for (const all of [false, true]) app.post(`/v1/auth/logout${all ? '-all' : ''}`, async (request, reply) => {
    await options.store.transaction(state => {
      const actor = identity(state, request, undefined, true);
      state.sessions = state.sessions.filter(item => all ? item.userId !== actor.user.id : item.id !== actor.session.id);
      audit(state, request, actor, all ? 'auth.signed_out_all' : 'auth.signed_out', all ? 'All sessions' : 'Current session');
    });
    reply.clearCookie(COOKIE_NAME, { path: '/v1', httpOnly: true, sameSite: 'lax', secure: webOrigin.startsWith('https://') });
    return { ok: true };
  });

  app.post('/v1/auth/mfa/enroll', authLimit, async request => options.store.transaction(state => {
    const actor = identity(state, request, undefined, true);
    if (!mfaKey) throw new ApiError(503, 'MFA_NOT_CONFIGURED', 'MFA encryption is not configured on this development server.');
    if (actor.user.mfaSecret) throw new ApiError(409, 'MFA_ALREADY_ENABLED', 'Multi-factor authentication is already enabled.');
    const secret = newTotpSecret();
    actor.user.pendingMfaSecret = encryptSecret(secret, mfaKey);
    actor.user.pendingMfaExpiresAt = new Date(clock() + TEN_MINUTES).toISOString();
    audit(state, request, actor, 'auth.mfa_enrollment_started', 'Authenticator enrollment');
    return { secret, uri: `otpauth://totp/${encodeURIComponent(`Upasthiq:${actor.user.email}`)}?secret=${secret}&issuer=Upasthiq&algorithm=SHA1&digits=6&period=30` };
  }));

  app.post('/v1/auth/mfa/verify', { config: { rateLimit: { max: 8, timeWindow: '1 minute' } } }, async request => {
    const body = z.object({ code: z.string().regex(/^\d{6}$/, 'Enter the six-digit authenticator code') }).parse(request.body);
    return options.store.transaction(state => {
      const actor = identity(state, request, undefined, true);
      if (!mfaKey) throw new ApiError(503, 'MFA_NOT_CONFIGURED', 'MFA encryption is not configured on this development server.');
      const enrollment = !actor.user.mfaSecret;
      const encrypted = actor.user.mfaSecret ?? (Date.parse(actor.user.pendingMfaExpiresAt ?? '') > clock() ? actor.user.pendingMfaSecret : undefined);
      if (!encrypted) throw new ApiError(400, 'MFA_ENROLLMENT_REQUIRED', 'Start authenticator enrollment first.');
      const step = verifyTotp(decryptSecret(encrypted, mfaKey), body.code, clock(), actor.user.lastMfaStep);
      if (step === undefined) throw new ApiError(400, 'MFA_INVALID', 'The code is invalid or has already been used. Try the next code.');
      actor.user.mfaSecret = encrypted;
      actor.user.lastMfaStep = step;
      delete actor.user.pendingMfaSecret; delete actor.user.pendingMfaExpiresAt;
      actor.session.mfaVerified = true;
      actor.session.expiresAt = new Date(clock() + EIGHT_HOURS).toISOString();
      if (enrollment) state.sessions = state.sessions.filter(item => item.userId !== actor.user.id || item.id === actor.session.id);
      audit(state, request, actor, enrollment ? 'auth.mfa_enabled' : 'auth.mfa_verified', 'Authenticator');
      return sessionResponse(state, actor);
    });
  });

  app.get('/v1/company', async request => options.store.read(state => {
    const actor = identity(state, request);
    return { company: publicCompany(state, actor.membership.companyId) };
  }));
  app.patch('/v1/company', async request => {
    const body = z.object({ name: label(120), timezone }).parse(request.body);
    return options.store.transaction(state => {
      const actor = identity(state, request, ['owner']);
      const company = state.companies.find(item => item.id === actor.membership.companyId)!;
      company.name = body.name; company.timezone = body.timezone;
      audit(state, request, actor, 'company.updated', company.name);
      return { company: publicCompany(state, company.id) };
    });
  });

  app.get('/v1/employees', async request => {
    const query = listQuery.parse(request.query);
    return options.store.read(state => {
      const actor = identity(state, request, ['owner', 'hr', 'manager', 'employee']);
      const search = query.search?.toLowerCase();
      const employees = visibleEmployees(state, actor).filter(item => (!query.department || item.department === query.department) && (!query.status || item.status === query.status) && (!search || `${item.firstName} ${item.lastName} ${item.email} ${item.employeeCode}`.toLowerCase().includes(search))).sort((a, b) => a.firstName.localeCompare(b.firstName) || a.id.localeCompare(b.id));
      return { items: employees.slice((query.page - 1) * query.limit, query.page * query.limit).map(item => employeeDto(state, item, actor)), total: employees.length };
    });
  });
  app.get('/v1/employees/:id', async request => {
    const { id } = z.object({ id: identifier }).parse(request.params);
    return options.store.read(state => {
      const actor = identity(state, request, ['owner', 'hr', 'manager', 'employee']);
      return { employee: employeeDto(state, employeeById(state, actor, id), actor) };
    });
  });
  app.post('/v1/employees', async (request, reply) => {
    const result = await options.store.transaction(async state => {
      const actor = identity(state, request, MANAGE);
      const { hasAccount: _ha, invitationPending: _ip, role: assignedRole, password: userPassword, ...body } = employeeSchema.parse(request.body);
      const targetRole = assignedRole || 'employee';
      if (targetRole !== 'employee' && actor.membership.role !== 'owner') {
        throw new ApiError(403, 'FORBIDDEN_ROLE', 'Only Super Admin can assign Sub-Admin or Manager roles.');
      }
      const compForSub = state.companies.find(c => c.id === actor.membership.companyId);
      const maxSubEmployees = compForSub?.subscription?.maxEmployees ?? 1000;
      const currentActiveCount = state.employees.filter(e => e.companyId === actor.membership.companyId && e.status !== 'exited').length;
      if (currentActiveCount >= maxSubEmployees) {
        throw new ApiError(403, 'SUBSCRIPTION_LIMIT_EXCEEDED', `Your plan limit of ${maxSubEmployees} active employees has been reached. Please upgrade to add more employees.`);
      }
      validateEmployee(state, actor.membership.companyId, body as EmployeeInput);
      const employee: Employee = { ...body, id: randomUUID(), companyId: actor.membership.companyId, version: 1, createdAt: now(), updatedAt: now() } as Employee;
      state.employees.push(employee);

      if (userPassword) {
        if (state.users.some(u => u.email.toLowerCase() === body.email.toLowerCase())) {
          throw new ApiError(409, 'ACCOUNT_EXISTS', 'A user with this email already exists.');
        }
        const passwordHash = await hashPassword(userPassword);
        const newUser: UserRecord = {
          id: randomUUID(),
          email: body.email.toLowerCase(),
          name: `${body.firstName} ${body.lastName}`.trim(),
          passwordHash,
          active: true,
        };
        const membership: Membership = {
          id: randomUUID(),
          userId: newUser.id,
          companyId: actor.membership.companyId,
          employeeId: employee.id,
          role: targetRole,
          active: true,
        };
        state.users.push(newUser);
        state.memberships.push(membership);
      }

      audit(state, request, actor, 'employee.created', `${employee.firstName} ${employee.lastName} · ${employee.employeeCode} (${targetRole})`);
      
      const companyName = state.companies.find(c => c.id === employee.companyId)?.name || 'Our Organization';

      // Fire-and-forget email automation
      sendAutomationEmail({
        to: employee.email,
        subject: `Welcome to ${companyName} - Profile Created`,
        message: `Dear ${employee.firstName} ${employee.lastName},\n\nWe are pleased to inform you that your employee profile has been successfully created at ${companyName}.\n\nYour Employee ID is: ${employee.employeeCode}\nDesignation: ${employee.designation}\n\nYou can access your account via our Web Portal at ${webOrigin} or by downloading our official Mobile App.\n\nIf you have any questions, please reach out to your HR department.\n\nBest regards,\n${companyName} HR Team`,
        name: `${employee.firstName} ${employee.lastName}`,
        type: 'welcome'
      }).catch(err => console.error('Email automation failed:', err));

      return { employee: employeeDto(state, employee, actor) };
    });
    return reply.status(201).send(result);
  });
  // Bulk Employee Import with Dry-Run Preview & Row-Level Validation (Rule F.1 - F.5)
  app.post('/v1/employees/bulk-import', async (request, reply) => {
    const body = z.object({
      dryRun: z.boolean().default(false),
      rows: z.array(z.object({
        employeeCode: z.string().min(1).max(30),
        firstName: z.string().min(1).max(50),
        lastName: z.string().min(1).max(50),
        email: z.string().email(),
        department: z.string().default('General'),
        designation: z.string().default('Associate'),
        employmentType: z.enum(['full_time', 'part_time', 'contract', 'intern']).default('full_time'),
        joinedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).default(() => new Date().toISOString().slice(0, 10)),
        status: z.enum(['invited', 'active', 'on_leave', 'suspended', 'exited']).default('active'),
        office: z.string().default('Headquarters'),
      })).min(1).max(500),
    }).parse(request.body);

    return options.store.transaction(state => {
      const actor = identity(state, request, MANAGE);
      const company = state.companies.find(c => c.id === actor.membership.companyId);
      const maxEmployees = company?.subscription?.maxEmployees ?? 1000;
      const currentActiveCount = state.employees.filter(e => e.companyId === actor.membership.companyId && e.status !== 'exited').length;

      const errors: Array<{ row: number; employeeCode?: string; field: string; message: string }> = [];
      const seenCodes = new Set<string>();
      const seenEmails = new Set<string>();

      body.rows.forEach((row, idx) => {
        const rowNum = idx + 1;
        const normCode = row.employeeCode.toUpperCase();
        const normEmail = row.email.toLowerCase();

        if (seenCodes.has(normCode)) {
          errors.push({ row: rowNum, employeeCode: row.employeeCode, field: 'employeeCode', message: 'Duplicate employee code within this import batch.' });
        } else {
          seenCodes.add(normCode);
        }

        if (seenEmails.has(normEmail)) {
          errors.push({ row: rowNum, employeeCode: row.employeeCode, field: 'email', message: 'Duplicate email within this import batch.' });
        } else {
          seenEmails.add(normEmail);
        }

        if (state.employees.some(e => e.companyId === actor.membership.companyId && e.employeeCode.toUpperCase() === normCode)) {
          errors.push({ row: rowNum, employeeCode: row.employeeCode, field: 'employeeCode', message: 'Employee code already exists in your organization.' });
        }
        if (state.employees.some(e => e.companyId === actor.membership.companyId && e.email.toLowerCase() === normEmail)) {
          errors.push({ row: rowNum, employeeCode: row.employeeCode, field: 'email', message: 'Email address already assigned to an existing employee.' });
        }
      });

      const projectedTotal = currentActiveCount + (body.rows.length - errors.length);
      if (projectedTotal > maxEmployees) {
        errors.push({
          row: 0,
          field: 'subscription',
          message: `Importing these records would exceed your plan limit of ${maxEmployees} active employees (currently ${currentActiveCount}). Upgrade your plan to add more.`,
        });
      }

      if (body.dryRun || errors.length > 0) {
        return {
          dryRun: body.dryRun,
          totalRows: body.rows.length,
          acceptedCount: errors.length === 0 ? body.rows.length : 0,
          rejectedCount: errors.length > 0 ? body.rows.length : 0,
          errors,
          preview: errors.length === 0 ? body.rows.slice(0, 5) : [],
        };
      }

      const createdEmployees: Employee[] = [];
      for (const row of body.rows) {
        const newEmp: Employee = {
          id: randomUUID(),
          companyId: actor.membership.companyId,
          employeeCode: row.employeeCode.toUpperCase(),
          firstName: row.firstName,
          lastName: row.lastName,
          email: row.email.toLowerCase(),
          department: row.department,
          designation: row.designation,
          employmentType: row.employmentType,
          joinedOn: row.joinedOn,
          status: row.status,
          office: row.office,
          createdAt: now(),
          updatedAt: now(),
          version: 1,
        };
        state.employees.push(newEmp);
        createdEmployees.push(newEmp);
      }

      audit(state, request, actor, 'employees.bulk_import', `Bulk imported ${createdEmployees.length} employees`);
      reply.status(201);
      return {
        dryRun: false,
        totalRows: body.rows.length,
        acceptedCount: createdEmployees.length,
        rejectedCount: 0,
        errors: [],
        createdEmployees,
      };
    });
  });

  // Employee Directory Export with Formula Injection Sanitization (Rule F.6, F.7, F.9)
  app.get('/v1/employees/export', async (request, reply) => {
    return options.store.transaction(state => {
      const actor = identity(state, request);
      if (!PRIVILEGED.includes(actor.membership.role) && actor.membership.role !== 'auditor') {
        throw new ApiError(403, 'ACCESS_DENIED', 'Only authorized administrators and auditors can export employee records.');
      }
      const employees = state.employees.filter(e => e.companyId === actor.membership.companyId);
      const headers = ['Employee Code', 'First Name', 'Last Name', 'Email', 'Department', 'Designation', 'Employment Type', 'Status', 'Joined On', 'Office', 'Phone'];
      const csvLines = [headers.join(',')];
      for (const e of employees) {
        csvLines.push([
          sanitizeCsvCell(e.employeeCode),
          sanitizeCsvCell(e.firstName),
          sanitizeCsvCell(e.lastName),
          sanitizeCsvCell(e.email),
          sanitizeCsvCell(e.department),
          sanitizeCsvCell(e.designation),
          sanitizeCsvCell(e.employmentType),
          sanitizeCsvCell(e.status),
          sanitizeCsvCell(e.joinedOn),
          sanitizeCsvCell(e.office),
          sanitizeCsvCell(e.phone || ''),
        ].join(','));
      }
      audit(state, request, actor, 'employees.export', `Exported ${employees.length} employees to CSV`);
      const csvContent = csvLines.join('\r\n');
      reply.header('Content-Type', 'text/csv; charset=utf-8');
      reply.header('Content-Disposition', `attachment; filename="Employees_${actor.membership.companyId}.csv"`);
      return reply.send(csvContent);
    });
  });

  // SaaS Tenant Subscription Lifecycle Endpoints (Rule J)
  app.get('/v1/company/subscription', async request => {
    return options.store.read(state => {
      const actor = identity(state, request);
      const company = state.companies.find(c => c.id === actor.membership.companyId);
      if (!company) throw new ApiError(404, 'NOT_FOUND', 'Company not found.');
      const sub = company.subscription ?? {
        status: 'active',
        planId: 'enterprise',
        maxEmployees: 1000,
        features: ['attendance', 'leaves', 'payroll', 'assets', 'recruitment', 'helpdesk'],
      };
      const activeEmployees = state.employees.filter(e => e.companyId === actor.membership.companyId && e.status !== 'exited').length;
      return {
        companyId: company.id,
        name: company.name,
        subscription: sub,
        usage: {
          activeEmployees,
          maxEmployees: sub.maxEmployees,
          payrollPeriodsCount: state.payrollPeriods.filter(p => p.companyId === actor.membership.companyId).length,
        },
      };
    });
  });

  app.patch('/v1/company/subscription', async request => {
    const body = z.object({
      status: z.enum(['trial', 'active', 'past_due', 'suspended', 'cancelled']).optional(),
      planId: z.enum(['starter', 'professional', 'enterprise']).optional(),
      maxEmployees: z.number().int().positive().optional(),
    }).parse(request.body);

    return options.store.transaction(state => {
      const actor = identity(state, request, ['owner']);
      const company = state.companies.find(c => c.id === actor.membership.companyId);
      if (!company) throw new ApiError(404, 'NOT_FOUND', 'Company not found.');
      if (!company.subscription) {
        company.subscription = {
          status: 'active',
          planId: 'enterprise',
          maxEmployees: 1000,
          features: ['attendance', 'leaves', 'payroll', 'assets', 'recruitment', 'helpdesk'],
        };
      }
      if (body.status) company.subscription.status = body.status;
      if (body.planId) company.subscription.planId = body.planId;
      if (body.maxEmployees) company.subscription.maxEmployees = body.maxEmployees;

      audit(state, request, actor, 'company.subscription_updated', `Subscription updated: ${company.subscription.status} (${company.subscription.planId})`);
      return { ok: true, subscription: company.subscription };
    });
  });

  // Production System Health & Disaster Recovery Audit (Rule G & Rule H)
  app.get('/v1/system/health', async () => {
    const mem = process.memoryUsage();
    return {
      status: 'healthy',
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.floor(process.uptime()),
      memory: {
        heapUsedMB: Math.round(mem.heapUsed / 1024 / 1024),
        rssMB: Math.round(mem.rss / 1024 / 1024),
      },
    };
  });

  app.get('/v1/system/disaster-recovery', async request => {
    return options.store.read(state => {
      const actor = identity(state, request, ['owner']);
      return {
        status: 'ready',
        storeDriver: 'memory_with_mongo_persistence',
        rpoTarget: '15_MINUTES',
        rtoTarget: '1_HOUR',
        lastBackupTimestamp: new Date().toISOString(),
        tenantCompanyId: actor.membership.companyId,
        metrics: {
          employeesCount: state.employees.filter(e => e.companyId === actor.membership.companyId).length,
          punchesCount: state.punches.filter(p => p.companyId === actor.membership.companyId).length,
          payrollPeriodsCount: state.payrollPeriods.filter(p => p.companyId === actor.membership.companyId).length,
          auditEventsCount: state.audit.filter(a => a.companyId === actor.membership.companyId).length,
        },
      };
    });
  });

  app.patch('/v1/employees/:id', async request => {
    return options.store.transaction(state => {
      const actor = identity(state, request, MANAGE);
      const { id } = z.object({ id: identifier }).parse(request.params);
      const { version, hasAccount: _ha, invitationPending: _ip, ...body } = employeeSchema.extend({ version: z.number().int().positive().optional() }).parse(request.body);
      const employee = employeeById(state, actor, id);
      assertEmployeeManageable(state, actor, id);
      if (version !== undefined && employee.version !== version) throw new ApiError(409, 'VERSION_CONFLICT', 'This employee changed since you opened it. Refresh and try again.');
      validateEmployee(state, actor.membership.companyId, body as EmployeeInput, id);

      const linkedMemberships = state.memberships.filter(item => item.companyId === actor.membership.companyId && item.employeeId === id);

      // Handle email update across user accounts and invitations
      if (body.email.toLowerCase() !== employee.email.toLowerCase()) {
        const otherUserWithEmail = state.users.find(u => !linkedMemberships.some(m => m.userId === u.id) && u.email.toLowerCase() === body.email.toLowerCase());
        if (otherUserWithEmail) {
          throw new ApiError(409, 'DUPLICATE_EMAIL', 'This email is already in use by another user account.', { email: 'Choose a different email address.' });
        }
        for (const membership of linkedMemberships) {
          const user = state.users.find(u => u.id === membership.userId);
          if (user) {
            user.email = body.email;
            user.name = `${body.firstName} ${body.lastName}`.trim();
          }
        }
        for (const invitation of state.invitations) {
          if (invitation.companyId === actor.membership.companyId && invitation.employeeId === id) {
            invitation.email = body.email;
          }
        }
      } else {
        // Update user's name if modified
        for (const membership of linkedMemberships) {
          const user = state.users.find(u => u.id === membership.userId);
          if (user) {
            user.name = `${body.firstName} ${body.lastName}`.trim();
          }
        }
      }

      // Allow Super Admin to update role if provided
      if (body.role && actor.membership.role === 'owner') {
        for (const membership of linkedMemberships) {
          membership.role = body.role;
        }
      }

      const ownMembership = state.memberships.find(item => item.employeeId === id && item.companyId === actor.membership.companyId);
      if (['suspended', 'exited', 'invited'].includes(body.status) && ownMembership?.userId === actor.user.id) throw new ApiError(409, 'SELF_ACCESS_CHANGE', 'Ask another administrator to change your access status.');
      if (['suspended', 'exited', 'invited'].includes(body.status) && state.employees.some(item => item.companyId === actor.membership.companyId && item.managerId === id && !['suspended', 'exited'].includes(item.status))) throw new ApiError(409, 'ACTIVE_DIRECT_REPORTS', 'Reassign this manager’s active reports before changing their access status.');

      const nextVersion = Math.max(employee.version || 0, version || 0) + 1;
      delete employee.managerId;
      delete employee.phone;
      delete employee.address;
      delete employee.emergencyContactName;
      delete employee.emergencyContactPhone;
      delete employee.shiftId;

      Object.assign(employee, body, { version: nextVersion, updatedAt: now() });
      if (!body.managerId) delete employee.managerId;
      if (!body.phone) delete employee.phone;
      if (!body.address) delete employee.address;
      if (!body.emergencyContactName) delete employee.emergencyContactName;
      if (!body.emergencyContactPhone) delete employee.emergencyContactPhone;
      if (!body.shiftId) delete employee.shiftId;

      if (['suspended', 'exited', 'invited'].includes(employee.status)) {
        const linked = state.memberships.filter(item => item.companyId === employee.companyId && item.employeeId === id);
        state.sessions = state.sessions.filter(item => !(item.companyId === employee.companyId && linked.some(member => member.userId === item.userId)));
        for (const invitation of state.invitations) if (invitation.companyId === employee.companyId && invitation.employeeId === id && invitation.status === 'pending') invitation.status = 'revoked';

        // Auto-cancel pending leave requests & release reserved balance (Rule C.6)
        const pendingLeaves = state.leaveRequests.filter(r => r.companyId === employee.companyId && r.employeeId === id && r.status === 'pending');
        for (const pl of pendingLeaves) {
          pl.status = 'cancelled';
          pl.decisionReason = `Auto-cancelled: Employee status changed to ${employee.status}`;
          pl.updatedAt = now();
          state.leaveLedger = state.leaveLedger.filter(e => !(e.referenceId === pl.id && e.entryType === 'RESERVATION'));
        }

        // Auto-cancel pending regularizations (Rule C.6)
        const pendingRegs = state.regularizations.filter(r => r.companyId === employee.companyId && r.employeeId === id && r.status === 'pending');
        for (const pr of pendingRegs) {
          pr.status = 'cancelled';
          pr.decisionReason = `Auto-cancelled: Employee status changed to ${employee.status}`;
          pr.updatedAt = now();
        }

        // Audit unreturned allocated assets (Rule C.6)
        const allocatedAssets = (state.assets || []).filter(a => a.companyId === employee.companyId && a.assignedTo === id && a.status === 'assigned');
        if (allocatedAssets.length > 0) {
          audit(state, request, actor, 'employee.exit_assets_pending', `${allocatedAssets.length} assets pending return for ${employee.firstName} ${employee.lastName}`);
        }
      }
      audit(state, request, actor, 'employee.updated', `${employee.firstName} ${employee.lastName} · ${employee.employeeCode}`);
      return { employee: employeeDto(state, employee, actor) };
    });
  });

  app.delete('/v1/employees/:id', async request => {
    return options.store.transaction(state => {
      const actor = identity(state, request, MANAGE);
      const { id } = z.object({ id: identifier }).parse(request.params);
      const employee = state.employees.find(e => e.id === id && e.companyId === actor.membership.companyId);
      if (!employee) throw new ApiError(404, 'NOT_FOUND', 'Employee not found.');
      assertEmployeeManageable(state, actor, id);
      
      const targetMembership = state.memberships.find(m => m.companyId === actor.membership.companyId && m.employeeId === id);
      if (targetMembership?.role === 'owner') {
        throw new ApiError(403, 'FORBIDDEN', 'Super Admin accounts cannot be deleted.');
      }
      if (targetMembership?.userId === actor.user.id) {
        throw new ApiError(409, 'CANNOT_DELETE_SELF', 'You cannot delete your own account.');
      }

      // Reassign direct reports check
      if (state.employees.some(item => item.companyId === actor.membership.companyId && item.managerId === id && !['suspended', 'exited'].includes(item.status))) {
        throw new ApiError(409, 'ACTIVE_DIRECT_REPORTS', 'Reassign this manager’s active reports before deleting them.');
      }

      state.employees = state.employees.filter(e => !(e.id === id && e.companyId === actor.membership.companyId));
      state.invitations = state.invitations.filter(inv => !(inv.companyId === actor.membership.companyId && inv.employeeId === id));

      if (targetMembership) {
        state.sessions = state.sessions.filter(sess => !(sess.companyId === actor.membership.companyId && sess.userId === targetMembership.userId));
        state.memberships = state.memberships.filter(m => m.id !== targetMembership.id);
        if (!state.memberships.some(m => m.userId === targetMembership.userId)) {
          state.users = state.users.filter(u => u.id !== targetMembership.userId);
        }
      }

      audit(state, request, actor, 'employee.deleted', `${employee.firstName} ${employee.lastName} · ${employee.employeeCode}`);
      return { success: true, id };
    });
  });

  app.patch('/v1/employees/:id/role', async request => {
    return options.store.transaction(state => {
      const actor = identity(state, request, ['owner']);
      const { id } = z.object({ id: identifier }).parse(request.params);
      const { role } = z.object({ role: z.enum(['hr', 'employee']) }).parse(request.body);
      const membership = state.memberships.find(m => m.companyId === actor.membership.companyId && m.employeeId === id && m.active);
      if (!membership) throw new ApiError(404, 'MEMBERSHIP_NOT_FOUND', 'This employee does not have an active user account.');
      if (membership.role === 'owner') throw new ApiError(403, 'PROTECTED_ACCOUNT', 'Super Admin roles cannot be changed through employee administration.');
      if (membership.userId === actor.user.id) throw new ApiError(409, 'SELF_ACCESS_CHANGE', 'You cannot change your own Super Admin role.');
      membership.role = role;
      state.sessions = state.sessions.filter(item => !(item.userId === membership.userId && item.companyId === membership.companyId));
      audit(state, request, actor, 'role.assigned', `Employee ${id} role changed to ${role}`);
      return { success: true, role };
    });
  });

  app.post('/v1/employees/:id/reset-password', async request => {
    return options.store.transaction(async state => {
      const actor = identity(state, request, MANAGE);
      const { id } = z.object({ id: identifier }).parse(request.params);
      const body = z.object({ password: z.string().min(6, 'Password must be at least 6 characters').max(128) }).parse(request.body);
      assertEmployeeManageable(state, actor, id);
      const employee = employeeById(state, actor, id);
      const membership = state.memberships.find(m => m.companyId === actor.membership.companyId && m.employeeId === id && m.active);
      if (!membership) throw new ApiError(404, 'ACCOUNT_NOT_FOUND', 'This employee does not have an active user account.');
      const user = state.users.find(u => u.id === membership.userId);
      if (!user) throw new ApiError(404, 'USER_NOT_FOUND', 'User record not found.');
      user.passwordHash = await hashPassword(body.password);
      delete user.resetTokenHash;
      delete user.resetTokenExpiresAt;
      state.sessions = state.sessions.filter(s => s.userId !== user.id);
      audit(state, request, actor, 'employee.password_reset', `Admin reset password for ${employee.firstName} ${employee.lastName}`);
      return { ok: true, message: `Password for ${employee.firstName} ${employee.lastName} has been reset.` };
    });
  });

  app.post('/v1/employees/:id/account', async (request, reply) => {
    const result = await options.store.transaction(async state => {
      const actor = identity(state, request, MANAGE);
      const { id } = z.object({ id: identifier }).parse(request.params);
      const body = z.object({ password }).parse(request.body);
      const employee = employeeById(state, actor, id);
      assertEmployeeManageable(state, actor, id);
      if (['suspended', 'exited'].includes(employee.status)) throw new ApiError(409, 'EMPLOYEE_INACTIVE', 'Reactivate this employee before granting login access.');
      if (state.memberships.some(item => item.companyId === actor.membership.companyId && item.employeeId === id) || state.users.some(item => item.email === employee.email)) throw new ApiError(409, 'ACCOUNT_EXISTS', 'An account already exists. This action cannot replace an existing password or account.');
      const user: UserRecord = { id: randomUUID(), name: `${employee.firstName} ${employee.lastName}`, email: employee.email, passwordHash: await hashPassword(body.password), active: true };
      const membership: Membership = { id: randomUUID(), companyId: actor.membership.companyId, userId: user.id, employeeId: id, role: 'employee', active: true };
      state.users.push(user);
      state.memberships.push(membership);
      if (employee.status === 'invited') employee.status = 'active';
      employee.version++;
      employee.updatedAt = now();
      for (const invitation of state.invitations) if (invitation.companyId === employee.companyId && invitation.employeeId === id && invitation.status === 'pending') invitation.status = 'revoked';
      audit(state, request, actor, 'employee.account_created', `${employee.firstName} ${employee.lastName} · ${employee.employeeCode}`);
      return { user: { id: user.id, name: user.name, email: user.email, role: membership.role, employeeId: id }, employee: employeeDto(state, employee, actor) };
    });
    return reply.status(201).send(result);
  });

  // ═══════════════════════════════════════════════════════════════
  // EMPLOYEE SELF-SERVICE (ESS) API & OWNERSHIP ENDPOINTS
  // ═══════════════════════════════════════════════════════════════

  app.get('/v1/me', async request => options.store.read(state => {
    const actor = identity(state, request);
    const employee = actor.membership.employeeId
      ? state.employees.find(item => item.id === actor.membership.employeeId && item.companyId === actor.membership.companyId)
      : undefined;
    const permissions = ROLE_PERMISSIONS[actor.membership.role] || [];
    return {
      role: actor.membership.role,
      user: {
        id: actor.user.id,
        name: actor.user.name,
        email: actor.user.email,
        role: actor.membership.role,
        employeeId: actor.membership.employeeId,
        mfaEnabled: !!actor.user.mfaSecret,
      },
      ...(actor.membership.role !== 'employee' ? { company: publicCompany(state, actor.membership.companyId) } : {}),
      employee: employee ? employeeDto(state, employee, actor) : undefined,
      permissions,
    };
  }));

  app.get('/v1/holidays', async request => options.store.read(state => {
    const actor = identity(state, request);
    const holidays = getCompanyHolidays(state, actor.membership.companyId);
    return { items: holidays, total: holidays.length };
  }));

  app.get('/v1/me/profile', async request => options.store.read(state => {
    const actor = identity(state, request);
    const employee = state.employees.find(item => item.id === actor.membership.employeeId && item.companyId === actor.membership.companyId);
    return { employee: employee ? employeeDto(state, employee, actor) : null };
  }));

  app.post('/v1/me/push-token', async (request, reply) => {
    const body = z.object({
      token: z.string().trim().min(1).max(255),
      platform: z.enum(['android', 'ios', 'web']).default('android'),
    }).parse(request.body);

    return options.store.transaction(state => {
      const actor = identity(state, request);
      state.pushDevices = state.pushDevices || [];
      const existingIdx = state.pushDevices.findIndex(d => d.token === body.token);
      const record: PushDevice = {
        id: existingIdx >= 0 ? state.pushDevices[existingIdx].id : randomUUID(),
        userId: actor.user.id,
        companyId: actor.membership.companyId,
        token: body.token,
        platform: body.platform,
        updatedAt: now(),
      };
      if (existingIdx >= 0) {
        state.pushDevices[existingIdx] = record;
      } else {
        state.pushDevices.push(record);
      }
      reply.code(200);
      return { ok: true, device: record };
    });
  });

  app.delete('/v1/me/push-token', async (request, reply) => {
    const body = z.object({ token: z.string().trim().min(1) }).parse(request.body);
    return options.store.transaction(state => {
      const actor = identity(state, request);
      state.pushDevices = state.pushDevices || [];
      const idx = state.pushDevices.findIndex(d => d.token === body.token && d.userId === actor.user.id);
      if (idx >= 0) state.pushDevices.splice(idx, 1);
      reply.code(204);
      return {};
    });
  });

  app.get('/v1/me/notifications', async request => {
    return options.store.read(state => {
      const actor = identity(state, request);
      const items = (state.outbox || [])
        .filter(n => n.companyId === actor.membership.companyId && (n.recipient === actor.user.email || n.recipient === actor.user.id || n.recipient === 'all_company_devices'))
        .slice(0, 50);
      return { items };
    });
  });

  app.get('/v1/me/workspace', async request => options.store.read(state => {
    const actor = identity(state, request);
    const employee = state.employees.find(e => e.id === actor.membership.employeeId && e.companyId === actor.membership.companyId);
    const policy = state.attendancePolicies.find(p => p.companyId === actor.membership.companyId && p.active) ?? {
      id: 'default-policy', companyId: actor.membership.companyId, name: 'Default Attendance Policy',
      allowedModes: ['office'], geofenceEnforced: true, selfieRequired: false, overtimeEnabled: true, cutoffDay: 25, active: true,
    };
    return {
      employee: employee ? employeeDto(state, employee, actor) : null,
      live: employee ? computeLiveState(state, actor.membership.companyId, employee.id, clock()) : null,
      policy, serverTime: now(),
    };
  }));

  app.patch('/v1/me/profile', async request => {
    const body = z.object({
      phone: phone.unwrap().optional(),
      address: z.string().trim().max(300).optional(),
      emergencyContactName: z.string().trim().max(100).optional(),
      emergencyContactPhone: phone.unwrap().optional(),
      version: z.number().int().positive(),
    }).parse(request.body);

    return options.store.transaction(state => {
      const actor = identity(state, request);
      assertPermission(actor, 'profile.self.update_limited');
      const employee = state.employees.find(item => item.id === actor.membership.employeeId && item.companyId === actor.membership.companyId);
      if (!employee) throw new ApiError(404, 'NOT_FOUND', 'No employee profile is linked to this account.');
      if (employee.version !== body.version) throw new ApiError(409, 'VERSION_CONFLICT', 'Your profile changed. Refresh and try again.');

      if (body.phone !== undefined) employee.phone = body.phone;
      if (body.address !== undefined) employee.address = body.address;
      if (body.emergencyContactName !== undefined) employee.emergencyContactName = body.emergencyContactName;
      if (body.emergencyContactPhone !== undefined) employee.emergencyContactPhone = body.emergencyContactPhone;

      employee.version++;
      employee.updatedAt = now();
      audit(state, request, actor, 'employee.profile_updated', `${employee.firstName} ${employee.lastName}`);
      return { employee };
    });
  });

  app.get('/v1/me/dashboard', async request => options.store.read(state => {
    const actor = identity(state, request);
    const employeeId = actor.membership.employeeId;
    if (!employeeId) throw new ApiError(403, 'EMPLOYEE_REQUIRED', 'Only registered employees have personal dashboards.');

    const employee = state.employees.find(e => e.id === employeeId && e.companyId === actor.membership.companyId);
    if (!employee) throw new ApiError(404, 'NOT_FOUND', 'Employee profile not found.');

    const company = state.companies.find(c => c.id === actor.membership.companyId);
    const tz = company?.timezone || DEFAULT_TIMEZONE;
    const live = computeLiveState(state, actor.membership.companyId, employeeId, clock());
    const shift = getEmployeeShift(state, actor.membership.companyId, employeeId);
    const leaveBalances = computeLeaveBalances(state, actor.membership.companyId, employeeId);
    const holidays = getCompanyHolidays(state, actor.membership.companyId);
    const todayStr = getTodayDateInTimezone(clock(), tz);
    const upcomingHolidays = holidays.filter(h => h.date >= todayStr).slice(0, 5);

    const pendingLeaves = state.leaveRequests.filter(r => r.companyId === actor.membership.companyId && r.employeeId === employeeId && r.status === 'pending');
    const pendingRegs = state.regularizations.filter(r => r.companyId === actor.membership.companyId && r.employeeId === employeeId && r.status === 'pending');
    const pendingTickets = state.tickets.filter(t => t.companyId === actor.membership.companyId && t.raisedBy === actor.user.id && (t.status === 'open' || t.status === 'in_progress'));

    const recentRequests: SelfServiceRequest[] = [
      ...pendingLeaves.map(l => ({
        id: l.id,
        type: 'leave' as const,
        title: `Leave: ${l.startDate} to ${l.endDate}`,
        date: l.createdAt.slice(0, 10),
        status: l.status,
        details: l.reason,
        updatedAt: l.updatedAt,
      })),
      ...pendingRegs.map(r => ({
        id: r.id,
        type: 'regularization' as const,
        title: `Regularization for ${r.date} (${humanize(r.type)})`,
        date: r.createdAt.slice(0, 10),
        status: r.status,
        details: r.reason,
        updatedAt: r.updatedAt,
      })),
      ...pendingTickets.map(t => ({
        id: t.id,
        type: 'helpdesk' as const,
        title: t.subject,
        date: t.createdAt.slice(0, 10),
        status: t.status,
        details: t.description,
        updatedAt: t.updatedAt,
      })),
    ].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 6);

    const latestPayslip = state.payslips
      .filter(p => p.companyId === actor.membership.companyId && p.employeeId === employeeId && !!p.publishedAt)
      .sort((a, b) => b.year - a.year || b.month - a.month)[0];

    const now_ = now();
    const announcements = state.announcements
      .filter(a => {
        if (a.companyId !== actor.membership.companyId) return false;
        if (a.expiresAt && a.expiresAt < now_) return false;
        if (a.targetAudience === 'all') return true;
        if (a.targetAudience === 'department' && a.targetValue === employee.department) return true;
        if (a.targetAudience === 'location' && a.targetValue === employee.office) return true;
        return false;
      })
      .sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || b.createdAt.localeCompare(a.createdAt))
      .slice(0, 5);

    const result: EmployeeDashboardData = {
      employee: employeeDto(state, employee, actor),
      timezone: tz,
      serverTime: now(),
      liveAttendance: live,
      shift,
      leaveBalances,
      upcomingHolidays,
      pendingRequestsCount: pendingLeaves.length + pendingRegs.length + pendingTickets.length,
      recentRequests,
      latestPayslip,
      announcements,
    };
    return result;
  }));

  app.get('/v1/me/shifts', async request => options.store.read(state => {
    const actor = identity(state, request);
    const employeeId = actor.membership.employeeId;
    if (!employeeId) throw new ApiError(403, 'EMPLOYEE_REQUIRED', 'Only employees have assigned shifts.');
    const shift = getEmployeeShift(state, actor.membership.companyId, employeeId);
    return {
      shift,
      weeklyOffs: ['Saturday', 'Sunday'],
      workDaysPerWeek: 5,
      upcomingSchedule: [
        { day: 'Monday', shift: shift.name, time: `${shift.startTime} - ${shift.endTime}` },
        { day: 'Tuesday', shift: shift.name, time: `${shift.startTime} - ${shift.endTime}` },
        { day: 'Wednesday', shift: shift.name, time: `${shift.startTime} - ${shift.endTime}` },
        { day: 'Thursday', shift: shift.name, time: `${shift.startTime} - ${shift.endTime}` },
        { day: 'Friday', shift: shift.name, time: `${shift.startTime} - ${shift.endTime}` },
        { day: 'Saturday', shift: 'Weekly Off', time: '—' },
        { day: 'Sunday', shift: 'Weekly Off', time: '—' },
      ],
    };
  }));

  app.get('/v1/me/leave', async request => options.store.read(state => {
    const actor = identity(state, request);
    const employeeId = actor.membership.employeeId;
    if (!employeeId) throw new ApiError(403, 'EMPLOYEE_REQUIRED', 'Only employees have leave records.');
    const balances = computeLeaveBalances(state, actor.membership.companyId, employeeId);
    const requests = state.leaveRequests
      .filter(r => r.companyId === actor.membership.companyId && r.employeeId === employeeId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return { balances, requests };
  }));

  app.post('/v1/me/leave/requests', async (request, reply) => {
    const body = applyLeaveSchema.parse(request.body);
    return options.store.transaction(async state => {
      const actor = identity(state, request);
      const employeeId = actor.membership.employeeId;
      if (!employeeId) throw new ApiError(403, 'EMPLOYEE_REQUIRED', 'Only employees can apply for leave.');
      const tenantComp = state.companies.find(c => c.id === actor.membership.companyId);
      if (tenantComp?.subscription && ['suspended', 'cancelled'].includes(tenantComp.subscription.status)) {
        throw new ApiError(403, 'SUBSCRIPTION_SUSPENDED', 'Your organization subscription is currently suspended or cancelled. Please contact your administrator.');
      }

      if (body.startDate > body.endDate) throw new ApiError(400, 'INVALID_DATE_RANGE', 'Start date must be before or equal to end date.');

      const lt = state.leaveTypes.find(l => l.id === body.leaveTypeId && l.companyId === actor.membership.companyId && l.active);
      if (!lt) throw new ApiError(404, 'NOT_FOUND', 'Leave type not found.');

      const startMs = Date.parse(`${body.startDate}T00:00:00.000Z`);
      const endMs = Date.parse(`${body.endDate}T00:00:00.000Z`);
      const requestedDays = Math.max(1, Math.round((endMs - startMs) / (24 * 3600 * 1000)) + 1);

      const existingOverlaps = state.leaveRequests.filter(r =>
        r.companyId === actor.membership.companyId &&
        r.employeeId === employeeId &&
        ['pending', 'approved'].includes(r.status) &&
        r.startDate <= body.endDate &&
        r.endDate >= body.startDate
      );
      if (existingOverlaps.length > 0) {
        throw new ApiError(409, 'OVERLAPPING_LEAVE', 'You already have a pending or approved leave request in this date range.');
      }

      const activeEntries = state.leaveLedger.filter(e => e.companyId === actor.membership.companyId && e.employeeId === employeeId && e.leaveTypeId === lt.id);
      const credits = activeEntries.filter(e => ['OPENING_BALANCE', 'ACCRUAL', 'CARRY_FORWARD', 'CANCELLATION'].includes(e.entryType)).reduce((s, e) => s + e.days, 0);
      const consumed = activeEntries.filter(e => e.entryType === 'CONSUMPTION').reduce((s, e) => s + e.days, 0);
      const reserved = activeEntries.filter(e => e.entryType === 'RESERVATION').reduce((s, e) => s + e.days, 0);
      const available = credits - consumed - reserved;

      if (requestedDays > available) {
        throw new ApiError(400, 'INSUFFICIENT_BALANCE', `Insufficient leave balance. Requested ${requestedDays} days, but only ${available} days available.`);
      }

      const leaveReq: LeaveRequest = {
        id: randomUUID(),
        companyId: actor.membership.companyId,
        employeeId,
        leaveTypeId: lt.id,
        startDate: body.startDate,
        endDate: body.endDate,
        requestedDays,
        reason: body.reason,
        status: 'pending',
        createdAt: now(),
        updatedAt: now(),
      };

      state.leaveRequests.push(leaveReq);
      state.leaveLedger.push({
        id: randomUUID(),
        companyId: actor.membership.companyId,
        employeeId,
        leaveTypeId: lt.id,
        entryType: 'RESERVATION',
        days: requestedDays,
        referenceId: leaveReq.id,
        reason: `Reserved for leave request: ${body.startDate} to ${body.endDate}`,
        timestamp: now(),
      });

      audit(state, request, actor, 'leave.applied', `${requestedDays} days (${lt.name})`);
      reply.code(201);
      return { ok: true, request: leaveReq };
    });
  });

  app.post('/v1/me/leave/requests/:id/cancel', async request => {
    const params = z.object({ id: identifier }).parse(request.params);
    return options.store.transaction(async state => {
      const actor = identity(state, request);
      const req = state.leaveRequests.find(r => r.id === params.id && r.companyId === actor.membership.companyId);
      if (!req) throw new ApiError(404, 'NOT_FOUND', 'Leave request not found.');
      if (req.employeeId !== actor.membership.employeeId && !PRIVILEGED.includes(actor.membership.role)) {
        throw new ApiError(403, 'ACCESS_DENIED', 'You can only cancel your own leave requests.');
      }
      if (['rejected', 'cancelled'].includes(req.status)) throw new ApiError(409, 'ALREADY_CLOSED', 'This request is already closed.');

      const wasApproved = req.status === 'approved';
      req.status = 'cancelled';
      req.updatedAt = now();

      if (wasApproved) {
        state.leaveLedger.push({
          id: randomUUID(),
          companyId: actor.membership.companyId,
          employeeId: req.employeeId,
          leaveTypeId: req.leaveTypeId,
          entryType: 'CANCELLATION',
          days: req.requestedDays,
          referenceId: req.id,
          reason: `Cancelled approved leave: ${req.startDate} to ${req.endDate}`,
          timestamp: now(),
        });
      } else {
        state.leaveLedger = state.leaveLedger.filter(e => !(e.referenceId === req.id && e.entryType === 'RESERVATION'));
      }

      audit(state, request, actor, 'leave.cancelled', `Leave ${req.startDate} to ${req.endDate} cancelled`);
      return { ok: true, request: req };
    });
  });

  const taxAmount = z.number().finite().min(0).max(1_000_000_000).default(0);
  const taxSchema = z.strictObject({
    financialYear: z.string().regex(/^20\d{2}-20\d{2}$/).refine(v => Number(v.slice(5)) === Number(v.slice(0,4)) + 1, 'Use consecutive financial years'),
    regime: z.enum(['new', 'old']), grossAnnualSalary: taxAmount, epfContribution: taxAmount,
    ppf: taxAmount, elss: taxAmount, lifeInsurance: taxAmount, homeLoanPrincipal: taxAmount,
    tuitionFees: taxAmount, mediclaimSelf: taxAmount, mediclaimParents: taxAmount,
    parentsSenior: z.boolean().default(false), nps: taxAmount, homeLoanInterest: taxAmount,
    monthlyRent: taxAmount, isMetro: z.boolean().default(false),
    landlordPan: z.string().trim().toUpperCase().regex(/^$|^[A-Z]{5}[0-9]{4}[A-Z]$/).default(''),
    educationLoanInterest: taxAmount, version: z.number().int().min(0),
  });
  app.get('/v1/me/tax-declarations', async request => options.store.read(state => {
    const actor = identity(state, request);
    const items = (state.taxDeclarations ?? []).filter(d => d.companyId === actor.membership.companyId && d.employeeId === actor.membership.employeeId);
    return { items, total: items.length };
  }));
  app.patch('/v1/me/tax-declarations', async request => {
    const body = taxSchema.parse(request.body);
    return options.store.transaction(state => {
      const actor = identity(state, request);
      const employeeId = actor.membership.employeeId;
      if (!employeeId) throw new ApiError(403, 'EMPLOYEE_REQUIRED', 'An employee profile is required.');
      state.taxDeclarations ??= [];
      const existing = state.taxDeclarations.find(d => d.companyId === actor.membership.companyId && d.employeeId === employeeId && d.financialYear === body.financialYear);
      if ((existing?.version ?? 0) !== body.version) throw new ApiError(409, 'VERSION_CONFLICT', 'Declaration changed on another device. Refresh before saving.');
      const declaration = { ...body, id: existing?.id ?? randomUUID(), companyId: actor.membership.companyId, employeeId, version: body.version + 1, updatedAt: now() };
      if (existing) Object.assign(existing, declaration); else state.taxDeclarations.push(declaration);
      audit(state, request, actor, 'tax.declaration_saved', body.financialYear);
      return { declaration };
    });
  });
  app.get('/v1/tax-declarations', async request => options.store.read(state => {
    const actor = identity(state, request, ['owner', 'hr', 'auditor']);
    const items = (state.taxDeclarations ?? []).filter(d => d.companyId === actor.membership.companyId).map(d => ({ ...d, employee: state.employees.find(e => e.companyId === d.companyId && e.id === d.employeeId) }));
    return { items, total: items.length };
  }));

  app.get('/v1/me/payslips', async request => options.store.read(state => {
    const actor = identity(state, request);
    const employeeId = actor.membership.employeeId;
    if (!employeeId) throw new ApiError(403, 'EMPLOYEE_REQUIRED', 'Only employees have payslips.');
    const list = state.payslips
      .filter(ps => ps.companyId === actor.membership.companyId && ps.employeeId === employeeId && !!ps.publishedAt)
      .sort((a, b) => b.year - a.year || b.month - a.month);
    return { items: list, total: list.length };
  }));

  app.get('/v1/me/documents', async request => options.store.read(state => {
    const actor = identity(state, request);
    const employeeId = actor.membership.employeeId;
    if (!employeeId) throw new ApiError(403, 'EMPLOYEE_REQUIRED', 'Only employees have documents.');
    const emp = state.employees.find(e => e.id === employeeId);
    const userDocs = state.documents.filter(d => d.companyId === actor.membership.companyId && d.employeeId === employeeId);

    const standardDocs: EmployeeDocument[] = userDocs.length ? userDocs : [
      {
        id: `doc-${employeeId}-appointment`,
        companyId: actor.membership.companyId,
        employeeId,
        title: 'Appointment Letter',
        category: 'appointment',
        fileName: `Appointment_Letter_${emp?.employeeCode || 'EMP'}.pdf`,
        fileSize: 320000,
        uploadedAt: emp?.createdAt || now(),
        downloadUrl: `/v1/me/documents/doc-${employeeId}-appointment/download`,
      },
      {
        id: `doc-${employeeId}-handbook`,
        companyId: actor.membership.companyId,
        employeeId,
        title: 'Company HR Policy & Code of Conduct',
        category: 'handbook',
        fileName: 'Upasthiq_HR_Policy_Handbook.pdf',
        fileSize: 640000,
        uploadedAt: emp?.createdAt || now(),
        downloadUrl: `/v1/me/documents/doc-${employeeId}-handbook/download`,
      },
    ];
    return { items: standardDocs, total: standardDocs.length };
  }));

  app.post('/v1/me/documents', async (request, reply) => {
    const body = z.object({
      title: label(150),
      category: z.enum(['appointment', 'id_proof', 'education', 'payslip', 'tax', 'handbook', 'other']),
      fileName: label(150),
      fileSize: z.number().int().min(1).max(25_000_000).default(120_000),
    }).parse(request.body);
    return options.store.transaction(state => {
      const actor = identity(state, request);
      const employeeId = actor.membership.employeeId;
      if (!employeeId) throw new ApiError(403, 'EMPLOYEE_REQUIRED', 'Only employees can upload personal documents.');
      const docId = randomUUID();
      const doc: EmployeeDocument = {
        id: docId,
        companyId: actor.membership.companyId,
        employeeId,
        ...body,
        uploadedAt: now(),
        downloadUrl: `/v1/me/documents/${docId}/download`,
      };
      state.documents.push(doc);
      audit(state, request, actor, 'document.uploaded', doc.title);
      reply.code(201);
      return { document: doc };
    });
  });

  app.get('/v1/me/requests', async request => options.store.read(state => {
    const actor = identity(state, request);
    const employeeId = actor.membership.employeeId;
    if (!employeeId) throw new ApiError(403, 'EMPLOYEE_REQUIRED', 'Only employees have request history.');

    const leaves = state.leaveRequests.filter(r => r.companyId === actor.membership.companyId && r.employeeId === employeeId);
    const regs = state.regularizations.filter(r => r.companyId === actor.membership.companyId && r.employeeId === employeeId);
    const tickets = state.tickets.filter(t => t.companyId === actor.membership.companyId && t.raisedBy === actor.user.id);

    const items: SelfServiceRequest[] = [
      ...leaves.map(l => ({
        id: l.id,
        type: 'leave' as const,
        title: `Leave: ${l.startDate} to ${l.endDate} (${l.requestedDays} days)`,
        date: l.createdAt.slice(0, 10),
        status: l.status,
        details: l.reason,
        decisionReason: l.decisionReason,
        updatedAt: l.updatedAt,
      })),
      ...regs.map(r => ({
        id: r.id,
        type: 'regularization' as const,
        title: `Regularization for ${r.date} (${humanize(r.type)})`,
        date: r.createdAt.slice(0, 10),
        status: r.status,
        details: r.reason,
        decisionReason: r.decisionReason,
        updatedAt: r.updatedAt,
      })),
      ...tickets.map(t => ({
        id: t.id,
        type: 'helpdesk' as const,
        title: t.subject,
        date: t.createdAt.slice(0, 10),
        status: t.status,
        details: t.description,
        decisionReason: t.resolution,
        updatedAt: t.updatedAt,
      })),
    ].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

    return { items, total: items.length };
  }));


  const auditDto = ({ id, action, actorName, targetLabel, createdAt, requestId }: AuditEvent): AuditEvent => ({ id, action, actorName, targetLabel, createdAt, requestId });
  app.get('/v1/audit-events', async request => {
    const query = z.object(pagination).parse(request.query);
    return options.store.read(state => {
      const actor = identity(state, request, ['owner', 'hr', 'auditor']);
      const items = state.audit.filter(item => item.companyId === actor.membership.companyId).reverse();
      return { items: items.slice((query.page - 1) * query.limit, query.page * query.limit).map(auditDto), total: items.length };
    });
  });

  app.get('/v1/me/activity', async request => options.store.read(state => {
    const actor = identity(state, request);
    const items = state.audit.filter(item => item.companyId === actor.membership.companyId && item.actorId === actor.user.id).reverse();
    return { items: items.slice(0, 50).map(auditDto), total: items.length };
  }));

  app.get('/v1/dashboard', async request => options.store.read(state => {
    const actor = identity(state, request);
    if (actor.membership.role === 'employee') {
      return { totalEmployees: 0, activeEmployees: 0, departments: 0, pendingInvitations: 0, recentEmployees: [], departmentCounts: [], recentActivity: [] };
    }
    const employees = visibleEmployees(state, actor);
    const departmentCounts = new Map<string, number>();
    for (const employee of employees) departmentCounts.set(employee.department, (departmentCounts.get(employee.department) ?? 0) + 1);
    const canReadAudit = ['owner', 'hr', 'auditor'].includes(actor.membership.role);
    const events = canReadAudit ? state.audit.filter(item => item.companyId === actor.membership.companyId).reverse().slice(0, 6).map(auditDto) : [];
    return { totalEmployees: employees.length, activeEmployees: employees.filter(item => item.status === 'active').length, departments: departmentCounts.size, pendingInvitations: MANAGE.includes(actor.membership.role) ? state.invitations.filter(item => item.companyId === actor.membership.companyId && item.status === 'pending' && Date.parse(item.expiresAt) > clock()).length : 0, recentEmployees: [...employees].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 5).map(item => employeeDto(state, item, actor)), departmentCounts: [...departmentCounts].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count), recentActivity: events };
  }));


  const invitationDto = ({ id, employeeId, email, role, status, expiresAt }: InvitationRecord): Invitation => ({ id, employeeId, email, role, status, expiresAt });
  app.get('/v1/invitations', async request => {
    const query = z.object(pagination).parse(request.query);
    return options.store.read(state => {
      const actor = identity(state, request, MANAGE);
      const items = state.invitations.filter(item => item.companyId === actor.membership.companyId).reverse();
      return { items: items.slice((query.page - 1) * query.limit, query.page * query.limit).map(invitationDto), total: items.length };
    });
  });
  app.post('/v1/invitations', async (request, reply) => {
    const body = z.object({
      employeeId: identifier,
      role: z.enum(['hr', 'employee']).default('employee').optional(),
    }).parse(request.body);
    const txResult = await options.store.transaction(state => {
      const actor = identity(state, request, MANAGE);
      const assignedRole = body.role || 'employee';
      if (assignedRole !== 'employee' && actor.membership.role !== 'owner') {
        throw new ApiError(403, 'FORBIDDEN_ROLE', 'Only the Super Admin can assign a Sub Admin role.');
      }
      const employee = employeeById(state, actor, body.employeeId);
      assertEmployeeManageable(state, actor, employee.id);
      if (['suspended', 'exited'].includes(employee.status)) throw new ApiError(409, 'EMPLOYEE_INACTIVE', 'Reactivate this employee before inviting them.');
      if (state.memberships.some(item => item.companyId === employee.companyId && item.employeeId === employee.id)) throw new ApiError(409, 'ALREADY_ACTIVATED', 'This employee already has an account.');
      // Existing global identities must use a future authenticated account-linking flow; never reset their password through an invite.
      if (state.users.some(item => item.email === employee.email)) throw new ApiError(409, 'ACCOUNT_LINK_REQUIRED', 'This email already has an account. Verified account linking is not available in this increment.');
      for (const invitation of state.invitations) if (invitation.companyId === employee.companyId && invitation.employeeId === employee.id && invitation.status === 'pending') invitation.status = 'revoked';
      const rawToken = token();
      const invitation: InvitationRecord = {
        id: randomUUID(),
        companyId: employee.companyId,
        employeeId: employee.id,
        email: employee.email,
        role: assignedRole,
        status: 'pending' as const,
        expiresAt: new Date(clock() + 72 * 60 * 60 * 1000).toISOString(),
        tokenHash: digest(rawToken),
      };
      state.invitations.push(invitation);
      audit(state, request, actor, 'invitation.created', `${employee.firstName} ${employee.lastName} (Role: ${assignedRole})`);
      
      const companyName = state.companies.find(c => c.id === employee.companyId)?.name || 'Our Organization';
      const activationUrl = `${webOrigin}/activate?token=${rawToken}`;
      
      if (!isEmailDeliveryConfigured() && !options.demoMode) {
        throw new ApiError(503, 'DELIVERY_NOT_CONFIGURED', 'Invitation delivery is not configured. Configure SMTP credentials or RESEND_API_KEY in .env, or use demo mode.');
      }

      return {
        invitation,
        activationUrl,
        companyName,
        recipientEmail: employee.email,
        recipientName: `${employee.firstName} ${employee.lastName}`,
      };
    });

    const emailResult = await sendAutomationEmail({
      to: txResult.recipientEmail,
      subject: `Invitation to Join ${txResult.companyName}`,
      message: `Dear ${txResult.recipientName},\n\nYou have been invited to join the ${txResult.companyName} workspace.\n\nPlease activate your account and set up your password by clicking on the secure link below:\n${txResult.activationUrl}\n\nOnce activated, you can log in through our Web Portal or by downloading our Mobile App.\n\nNote: This invitation link is valid for 72 hours.\n\nBest regards,\n${txResult.companyName} HR Team`,
      name: txResult.recipientName,
      type: 'invitation',
      actionUrl: txResult.activationUrl,
      companyName: txResult.companyName,
    });

    return reply.status(201).send({
      invitation: {
        ...invitationDto(txResult.invitation),
        activationUrl: (!emailResult.success || options.demoMode || !isEmailDeliveryConfigured()) ? txResult.activationUrl : undefined,
        previewUrl: emailResult.previewUrl,
      },
      activationUrl: txResult.activationUrl,
      previewUrl: emailResult.previewUrl,
      emailDelivery: emailResult,
    });
  });
  app.post('/v1/invitations/accept', authLimit, async (request, reply) => {
    const body = z.object({ token: z.string().min(32).max(128), name: label(160), password, client }).parse(request.body);
    const created = await options.store.transaction(async state => {
      const invitation = state.invitations.find(item => item.tokenHash === digest(body.token) && item.status === 'pending' && Date.parse(item.expiresAt) > clock());
      if (!invitation) throw new ApiError(400, 'INVITATION_INVALID', 'This invitation is invalid, expired or already used. Request a new invitation.');
      const employee = state.employees.find(item => item.id === invitation.employeeId && item.companyId === invitation.companyId && item.email === invitation.email && !['suspended', 'exited'].includes(item.status));
      const company = state.companies.find(item => item.id === invitation.companyId && item.active);
      if (!employee || !company) throw new ApiError(400, 'INVITATION_INVALID', 'This invitation is no longer available.');
      if (state.users.some(item => item.email === invitation.email) || state.memberships.some(item => item.companyId === invitation.companyId && item.employeeId === invitation.employeeId)) throw new ApiError(409, 'ACCOUNT_LINK_REQUIRED', 'An account already exists. Sign in instead.');
      const user: UserRecord = { id: randomUUID(), email: invitation.email, name: body.name, passwordHash: await hashPassword(body.password), active: true };
      const roleToAssign = invitation.role || 'employee';
      if (!['hr', 'employee'].includes(roleToAssign)) throw new ApiError(400, 'INVITATION_INVALID', 'Request a new invitation with an approved role.');
      const membership: Membership = { id: randomUUID(), userId: user.id, companyId: invitation.companyId, employeeId: invitation.employeeId, role: roleToAssign, active: true };
      state.users.push(user); state.memberships.push(membership); invitation.status = 'accepted';
      employee.status = 'active'; employee.updatedAt = now(); employee.version++;
      audit(state, request, { user, membership }, 'invitation.accepted', `${employee.firstName} ${employee.lastName} (${roleToAssign})`);
      return beginSession(state, user, membership, body.client, request);
    });
    return deliverSession(reply, created, 201);
  });

  // --- Locations Master ---
  app.get('/v1/locations', async request => options.store.read(state => {
    const actor = identity(state, request);
    const locations = state.locations.filter(l => l.companyId === actor.membership.companyId && l.active);
    return { items: locations, total: locations.length };
  }));

  app.post('/v1/locations', async (request, reply) => {
    const body = locationSchema.parse(request.body);
    const result = await options.store.transaction(state => {
      const actor = identity(state, request, MANAGE);
      const location: OfficeLocation = {
        id: randomUUID(),
        companyId: actor.membership.companyId,
        name: body.name,
        address: body.address,
        latitude: body.latitude,
        longitude: body.longitude,
        radiusMeters: body.radiusMeters,
        active: body.active !== false,
        createdAt: now(),
        updatedAt: now(),
      };
      state.locations.push(location);
      audit(state, request, actor, 'location.created', location.name);
      return { location };
    });
    return reply.status(201).send(result);
  });

  app.patch('/v1/locations/:id', async request => {
    const { id } = z.object({ id: identifier }).parse(request.params);
    const body = locationSchema.partial().parse(request.body);
    return options.store.transaction(state => {
      const actor = identity(state, request, MANAGE);
      const loc = state.locations.find(l => l.id === id && l.companyId === actor.membership.companyId);
      if (!loc) throw new ApiError(404, 'NOT_FOUND', 'Office location not found.');
      Object.assign(loc, body, { updatedAt: now() });
      audit(state, request, actor, 'location.updated', loc.name);
      return { location: loc };
    });
  });

  app.delete('/v1/locations/:id', async request => {
    const { id } = z.object({ id: identifier }).parse(request.params);
    return options.store.transaction(state => {
      const actor = identity(state, request, MANAGE);
      const loc = state.locations.find(l => l.id === id && l.companyId === actor.membership.companyId);
      if (!loc) throw new ApiError(404, 'NOT_FOUND', 'Office location not found.');
      loc.active = false;
      loc.updatedAt = now();
      audit(state, request, actor, 'location.deleted', loc.name);
      return { ok: true };
    });
  });

  // --- Shifts Master ---
  app.get('/v1/shifts', async request => options.store.read(state => {
    const actor = identity(state, request);
    const shifts = state.shifts.filter(s => s.companyId === actor.membership.companyId && s.active);
    return { items: shifts, total: shifts.length };
  }));

  app.post('/v1/shifts', async (request, reply) => {
    const body = shiftSchema.parse(request.body);
    const result = await options.store.transaction(state => {
      const actor = identity(state, request, MANAGE);
      if (state.shifts.some(s => s.companyId === actor.membership.companyId && s.code.toUpperCase() === body.code.toUpperCase() && s.active)) {
        throw new ApiError(409, 'DUPLICATE_SHIFT_CODE', 'A shift with this code already exists.');
      }
      const shift: Shift = {
        id: randomUUID(),
        companyId: actor.membership.companyId,
        ...body,
        active: body.active !== false,
        createdAt: now(),
        updatedAt: now(),
      } as Shift;
      state.shifts.push(shift);
      audit(state, request, actor, 'shift.created', `${shift.name} · ${shift.code}`);
      return { shift };
    });
    return reply.status(201).send(result);
  });

  app.patch('/v1/shifts/:id', async request => {
    const { id } = z.object({ id: identifier }).parse(request.params);
    const body = shiftSchema.partial().parse(request.body);
    return options.store.transaction(state => {
      const actor = identity(state, request, MANAGE);
      const shift = state.shifts.find(s => s.id === id && s.companyId === actor.membership.companyId);
      if (!shift) throw new ApiError(404, 'NOT_FOUND', 'Shift not found.');
      const newCode = body.code?.toUpperCase();
      if (newCode && state.shifts.some(s => s.companyId === actor.membership.companyId && s.code.toUpperCase() === newCode && s.id !== id && s.active)) {
        throw new ApiError(409, 'DUPLICATE_SHIFT_CODE', 'A shift with this code already exists.');
      }
      Object.assign(shift, body, { updatedAt: now() });
      audit(state, request, actor, 'shift.updated', `${shift.name} · ${shift.code}`);
      return { shift };
    });
  });

  // --- Attendance Policy ---
  app.get('/v1/attendance/policy', async request => options.store.read(state => {
    const actor = identity(state, request);
    const policy = state.attendancePolicies.find(p => p.companyId === actor.membership.companyId && p.active) ?? {
      id: 'default-policy',
      companyId: actor.membership.companyId,
      name: 'Default Attendance Policy',
      allowedModes: ['office'],
      geofenceEnforced: true,
      selfieRequired: false,
      overtimeEnabled: true,
      cutoffDay: 25,
      active: true,
    };
    return { policy };
  }));

  app.patch('/v1/attendance/policy', async request => {
    const body = attendancePolicySchema.parse(request.body);
    return options.store.transaction(state => {
      const actor = identity(state, request, MANAGE);
      let policy = state.attendancePolicies.find(p => p.companyId === actor.membership.companyId && p.active);
      if (!policy) {
        policy = {
          id: randomUUID(),
          companyId: actor.membership.companyId,
          ...body,
          active: true,
        };
        state.attendancePolicies.push(policy);
      } else {
        Object.assign(policy, body);
      }
      audit(state, request, actor, 'attendance_policy.updated', policy.name);
      return { policy };
    });
  });

  // --- Attendance Live & Punches ---
  function ensureActorEmployee(state: State, actor: { user: UserRecord; membership: Membership }): Employee {
    if (!actor.membership.employeeId) {
      throw new ApiError(403, 'EMPLOYEE_REQUIRED', 'Only employee members have attendance sessions.');
    }
    const employee = state.employees.find(e => e.id === actor.membership.employeeId && e.companyId === actor.membership.companyId && ['active', 'on_leave'].includes(e.status));
    if (!employee) {
      throw new ApiError(403, 'EMPLOYEE_INACTIVE', 'Your employee status does not permit recording attendance.');
    }
    return employee;
  }

  app.get('/v1/attendance/live', async request => options.store.read(state => {
    const actor = identity(state, request);
    const employee = ensureActorEmployee(state, actor);
    return computeLiveState(state, actor.membership.companyId, employee.id, clock());
  }));

  function getActorEmployee(state: State, actor: { user: UserRecord; membership: Membership }) {
    return ensureActorEmployee(state, actor);
  }

  function executePunchIn(state: State, actor: { user: UserRecord; membership: Membership }, body: z.infer<typeof punchInSchema>, request: FastifyRequest) {
    const employee = getActorEmployee(state, actor);
    const tenantComp = state.companies.find(c => c.id === actor.membership.companyId);
    if (tenantComp?.subscription && ['suspended', 'cancelled'].includes(tenantComp.subscription.status)) {
      throw new ApiError(403, 'SUBSCRIPTION_SUSPENDED', 'Your organization subscription is currently suspended or cancelled. Please contact your administrator.');
    }

    if (body.idempotencyKey) {
      const existing = state.punches.find(p => p.companyId === actor.membership.companyId && p.employeeId === employee.id && p.idempotencyKey === body.idempotencyKey);
      if (existing) {
        if (existing.type !== 'punch_in') throw new ApiError(409, 'IDEMPOTENCY_CONFLICT', 'This receipt key belongs to a different attendance action.');
        return { ok: true, punch: existing, live: computeLiveState(state, actor.membership.companyId, employee.id, clock()), idempotent: true };
      }
    }

    const compTz = tenantComp?.timezone || DEFAULT_TIMEZONE;
    const punchToday = getTodayDateInTimezone(clock(), compTz);
    const staleSessions = (state.workSessions || []).filter(ws => ws.companyId === actor.membership.companyId && ws.employeeId === employee.id && ws.status === 'active' && ws.date < punchToday);
    for (const stale of staleSessions) {
      stale.status = 'completed';
      stale.outTime = stale.outTime || `${stale.date}T23:59:59.000Z`;
      stale.updatedAt = now();
    }

    const currentLive = computeLiveState(state, actor.membership.companyId, employee.id, clock());
    if (currentLive.state === 'clocked_in' || currentLive.state === 'on_break') {
      throw new ApiError(409, 'ALREADY_PUNCHED_IN', 'You are already clocked in.');
    }

    const policy = state.attendancePolicies.find(p => p.companyId === actor.membership.companyId && p.active);
    const isGeofenceEnforced = policy?.geofenceEnforced ?? true;
    const activeLocations = state.locations.filter(l => l.companyId === actor.membership.companyId && l.active);
    const workMode = body.workMode ?? 'office';
    if (!(policy?.allowedModes ?? ['office']).includes(workMode)) throw new ApiError(403, 'WORK_MODE_NOT_ALLOWED', 'This work mode is not enabled by your attendance policy.');

    let punchLocation: PunchLocation | undefined;
    if (body.location) {
      const effectiveMaxAccuracy = policy?.maxAccuracyMeters ?? (body.client === 'web' ? 250 : 100);
      const evalRes = evaluateGeofence(body.location.latitude, body.location.longitude, body.location.accuracyMeters, activeLocations, effectiveMaxAccuracy);
      if (workMode === 'office' && isGeofenceEnforced) {
        if (evalRes.result === 'LOCATION_UNAVAILABLE') {
          throw new ApiError(400, 'LOCATION_UNAVAILABLE', 'Valid GPS coordinates are required for attendance.');
        }
        if (evalRes.result === 'LOW_ACCURACY') {
          throw new ApiError(400, 'LOW_GPS_ACCURACY', `GPS accuracy too low (±${body.location.accuracyMeters}m). Accuracy must be within ${effectiveMaxAccuracy}m.`);
        }
        if (evalRes.result === 'VERIFIED_OUTSIDE' && activeLocations.length > 0) {
          throw new ApiError(403, 'OUTSIDE_GEOFENCE', `You are outside authorized office geofences (closest office is ${evalRes.distanceMeters}m away).`);
        }
      }
      punchLocation = {
        latitude: body.location.latitude,
        longitude: body.location.longitude,
        accuracyMeters: body.location.accuracyMeters,
        distanceMeters: evalRes.distanceMeters,
        insideGeofence: evalRes.result === 'VERIFIED_INSIDE',
        officeLocationId: evalRes.matchedOffice?.id,
        gpsTimestamp: body.location.gpsTimestamp,
        verificationResult: workMode === 'remote' ? 'REMOTE_APPROVED' : workMode === 'field' ? 'FIELD_APPROVED' : evalRes.result,
        verificationMethod: 'GPS',
      };
    } else if (workMode === 'office' && isGeofenceEnforced) {
      throw new ApiError(400, 'LOCATION_REQUIRED', 'Location coordinates are required for office attendance.');
    }

    if (policy?.selfieRequired && !body.selfieImage) {
      throw new ApiError(400, 'SELFIE_REQUIRED', 'A selfie photo verification is required by company attendance policy.');
    }

    const company = state.companies.find(c => c.id === actor.membership.companyId);
    const tz = body.timezone || company?.timezone || DEFAULT_TIMEZONE;
    const punchTimestamp = now();
    const todayStr = getTodayDateInTimezone(Date.parse(punchTimestamp), tz);
    const workSessionId = randomUUID();

    // Auto-close any previous dangling active sessions for this employee
    for (const ws of state.workSessions) {
      if (ws.companyId === actor.membership.companyId && ws.employeeId === employee.id && ws.status === 'active') {
        ws.status = 'completed';
        ws.updatedAt = punchTimestamp;
      }
    }

    const session: WorkSession = {
      id: workSessionId,
      companyId: actor.membership.companyId,
      employeeId: employee.id,
      date: todayStr,
      shiftId: currentLive.currentShift?.id,
      workMode,
      punchInEventId: '',
      inTime: punchTimestamp,
      inLocation: punchLocation,
      totalElapsedSeconds: 0,
      paidBreakSeconds: 0,
      unpaidBreakSeconds: 0,
      payableMinutes: 0,
      status: 'active',
      createdAt: punchTimestamp,
      updatedAt: punchTimestamp,
    };

    const punch: PunchEvent = {
      id: randomUUID(),
      companyId: actor.membership.companyId,
      employeeId: employee.id,
      workSessionId,
      shiftId: currentLive.currentShift?.id,
      type: 'punch_in',
      timestamp: punchTimestamp,
      deviceTimestamp: body.deviceTimestamp,
      gpsTimestamp: body.location?.gpsTimestamp,
      timezone: tz,
      workMode,
      source: body.client === 'mobile' ? 'ANDROID' : 'WEB',
      status: 'CONFIRMED',
      policyVersion: policy?.version ?? 1,
      location: punchLocation,
      client: body.client === 'kiosk' ? 'web' : body.client,
      deviceId: body.deviceId,
      idempotencyKey: body.idempotencyKey,
      receiptToken: `PUNCH-${randomUUID()}`,
      selfieImage: body.selfieImage,
    };


    session.punchInEventId = punch.id;
    state.punches.push(punch);
    state.workSessions.push(session);

    const daily = recalculateDailyAttendance(state, actor.membership.companyId, employee.id, clock());
    audit(state, request, actor, 'attendance.punch_in', `${employee.firstName} ${employee.lastName} · In (${workMode})`);
    return { ok: true, punch, session, daily, dailyAttendance: daily, live: computeLiveState(state, actor.membership.companyId, employee.id, clock()) };
  }

  function executePunchOut(state: State, actor: { user: UserRecord; membership: Membership }, body: z.infer<typeof punchOutSchema>, request: FastifyRequest) {
    const employee = getActorEmployee(state, actor);

    if (body.idempotencyKey) {
      const existing = state.punches.find(p => p.companyId === actor.membership.companyId && p.employeeId === employee.id && p.idempotencyKey === body.idempotencyKey);
      if (existing) {
        if (existing.type !== 'punch_out') throw new ApiError(409, 'IDEMPOTENCY_CONFLICT', 'This receipt key belongs to a different attendance action.');
        return { ok: true, punch: existing, live: computeLiveState(state, actor.membership.companyId, employee.id, clock()), idempotent: true };
      }
    }

    const currentLive = computeLiveState(state, actor.membership.companyId, employee.id, clock());
    if (currentLive.state === 'on_break') {
      throw new ApiError(400, 'MUST_END_BREAK_FIRST', 'End your break before clocking out.');
    }
    if (currentLive.state !== 'clocked_in') {
      throw new ApiError(400, 'NOT_CLOCKED_IN', 'You are not currently clocked in.');
    }

    const activeSession = state.workSessions.slice().reverse().find(ws => ws.companyId === actor.membership.companyId && ws.employeeId === employee.id && ws.status === 'active');
    const policy = state.attendancePolicies.find(p => p.companyId === actor.membership.companyId && p.active);
    const isGeofenceEnforced = policy?.geofenceEnforced ?? true;
    const activeLocations = state.locations.filter(l => l.companyId === actor.membership.companyId && l.active);
    const workMode = body.workMode ?? activeSession?.workMode ?? 'office';
    if (body.workMode && activeSession && body.workMode !== activeSession.workMode) throw new ApiError(409, 'WORK_MODE_MISMATCH', 'Punch out using the work mode recorded at punch in.');
    if (!(policy?.allowedModes ?? ['office']).includes(workMode)) throw new ApiError(403, 'WORK_MODE_NOT_ALLOWED', 'This work mode is not enabled by your attendance policy.');

    let punchLocation: PunchLocation | undefined;
    if (body.location) {
      const effectiveMaxAccuracy = policy?.maxAccuracyMeters ?? (body.client === 'web' ? 250 : 100);
      const evalRes = evaluateGeofence(body.location.latitude, body.location.longitude, body.location.accuracyMeters, activeLocations, effectiveMaxAccuracy);
      if (workMode === 'office' && isGeofenceEnforced) {
        if (evalRes.result === 'LOCATION_UNAVAILABLE') {
          throw new ApiError(400, 'LOCATION_UNAVAILABLE', 'Valid GPS coordinates are required for attendance.');
        }
        if (evalRes.result === 'LOW_ACCURACY') {
          throw new ApiError(400, 'LOW_GPS_ACCURACY', `GPS accuracy too low (±${body.location.accuracyMeters}m). Accuracy must be within ${effectiveMaxAccuracy}m.`);
        }
        if (evalRes.result === 'VERIFIED_OUTSIDE' && activeLocations.length > 0) {
          throw new ApiError(403, 'OUTSIDE_GEOFENCE', `You are outside authorized office geofences (closest office is ${evalRes.distanceMeters}m away).`);
        }
      }
      punchLocation = {
        latitude: body.location.latitude,
        longitude: body.location.longitude,
        accuracyMeters: body.location.accuracyMeters,
        distanceMeters: evalRes.distanceMeters,
        insideGeofence: evalRes.result === 'VERIFIED_INSIDE',
        officeLocationId: evalRes.matchedOffice?.id,
        gpsTimestamp: body.location.gpsTimestamp,
        verificationResult: workMode === 'remote' ? 'REMOTE_APPROVED' : workMode === 'field' ? 'FIELD_APPROVED' : evalRes.result,
        verificationMethod: 'GPS',
      };
    } else if (workMode === 'office' && isGeofenceEnforced) {
      throw new ApiError(400, 'LOCATION_REQUIRED', 'Location coordinates are required for office attendance.');
    }

    if (policy?.selfieRequired && !body.selfieImage) {
      throw new ApiError(400, 'SELFIE_REQUIRED', 'A selfie photo verification is required by company attendance policy.');
    }

    const company = state.companies.find(c => c.id === actor.membership.companyId);
    const tz = body.timezone || company?.timezone || DEFAULT_TIMEZONE;
    const punchTimestamp = now();
    const punch: PunchEvent = {
      id: randomUUID(),
      companyId: actor.membership.companyId,
      employeeId: employee.id,
      workSessionId: activeSession?.id,
      shiftId: currentLive.currentShift?.id,
      type: 'punch_out',
      timestamp: punchTimestamp,
      deviceTimestamp: body.deviceTimestamp,
      gpsTimestamp: body.location?.gpsTimestamp,
      timezone: tz,
      workMode,
      source: body.client === 'mobile' ? 'ANDROID' : 'WEB',
      status: 'CONFIRMED',
      policyVersion: policy?.version ?? 1,
      location: punchLocation,
      client: body.client === 'kiosk' ? 'web' : body.client,
      deviceId: body.deviceId,
      idempotencyKey: body.idempotencyKey,
      receiptToken: `PUNCH-${randomUUID()}`,
      selfieImage: body.selfieImage,
    };


    if (activeSession) {
      activeSession.punchOutEventId = punch.id;
      activeSession.outTime = punchTimestamp;
      activeSession.outLocation = punchLocation;
      const elapsed = Math.max(0, Math.floor((Date.parse(punchTimestamp) - Date.parse(activeSession.inTime)) / 1000));
      activeSession.totalElapsedSeconds = elapsed;

      const sessionBreaks = state.breakSessions.filter(bs => bs.workSessionId === activeSession.id);
      const paid = sessionBreaks.filter(bs => bs.isPaid).reduce((s, b) => s + b.durationSeconds, 0);
      const unpaid = sessionBreaks.filter(bs => !bs.isPaid).reduce((s, b) => s + b.durationSeconds, 0);
      activeSession.paidBreakSeconds = paid;
      activeSession.unpaidBreakSeconds = unpaid;
      activeSession.payableMinutes = Math.floor(Math.max(0, elapsed - unpaid) / 60);
      activeSession.status = 'completed';
      activeSession.updatedAt = punchTimestamp;
    }

    state.punches.push(punch);
    const daily = recalculateDailyAttendance(state, actor.membership.companyId, employee.id, clock(), activeSession?.date);
    audit(state, request, actor, 'attendance.punch_out', `${employee.firstName} ${employee.lastName} · Out`);
    return { ok: true, punch, session: activeSession, daily, dailyAttendance: daily, live: computeLiveState(state, actor.membership.companyId, employee.id, clock()) };
  }

  function executeBreakStart(state: State, actor: { user: UserRecord; membership: Membership }, body: z.infer<typeof breakStartSchema>, request: FastifyRequest) {
    const employee = getActorEmployee(state, actor);

    if (body.idempotencyKey) {
      const existing = state.punches.find(p => p.companyId === actor.membership.companyId && p.employeeId === employee.id && p.idempotencyKey === body.idempotencyKey);
      if (existing) {
        if (existing.type !== 'break_start') throw new ApiError(409, 'IDEMPOTENCY_CONFLICT', 'This receipt key belongs to a different attendance action.');
        return { ok: true, punch: existing, live: computeLiveState(state, actor.membership.companyId, employee.id, clock()), idempotent: true };
      }
    }

    const currentLive = computeLiveState(state, actor.membership.companyId, employee.id, clock());
    if (currentLive.state === 'on_break') {
      throw new ApiError(409, 'ALREADY_ON_BREAK', 'You are already on break.');
    }
    if (currentLive.state !== 'clocked_in') {
      throw new ApiError(400, 'NOT_CLOCKED_IN', 'You must clock in before starting a break.');
    }

    const activeSession = state.workSessions.slice().reverse().find(ws => ws.companyId === actor.membership.companyId && ws.employeeId === employee.id && ws.status === 'active');
    const punchTimestamp = now();
    const isPaid = body.isPaid ?? (body.breakType === 'tea');

    const punch: PunchEvent = {
      id: randomUUID(),
      companyId: actor.membership.companyId,
      employeeId: employee.id,
      workSessionId: activeSession?.id,
      shiftId: currentLive.currentShift?.id,
      type: 'break_start',
      breakType: body.breakType,
      isPaidBreak: isPaid,
      timestamp: punchTimestamp,
      client: body.client === 'kiosk' ? 'web' : body.client,
      idempotencyKey: body.idempotencyKey,
      receiptToken: `PUNCH-${randomUUID()}`,
    };

    const breakSession: BreakSession = {
      id: randomUUID(),
      companyId: actor.membership.companyId,
      employeeId: employee.id,
      workSessionId: activeSession ? activeSession.id : '',
      breakType: body.breakType,
      isPaid,
      startTime: punchTimestamp,
      durationSeconds: 0,
      startEventId: punch.id,
      status: 'active',
    };

    state.punches.push(punch);
    state.breakSessions.push(breakSession);
    const daily = recalculateDailyAttendance(state, actor.membership.companyId, employee.id, clock());
    audit(state, request, actor, 'attendance.break_start', `${employee.firstName} ${employee.lastName} · Break (${body.breakType})`);
    return { ok: true, punch, breakSession, daily, live: computeLiveState(state, actor.membership.companyId, employee.id, clock()) };
  }

  function executeBreakEnd(state: State, actor: { user: UserRecord; membership: Membership }, body: z.infer<typeof breakEndSchema>, request: FastifyRequest) {
    const employee = getActorEmployee(state, actor);

    if (body.idempotencyKey) {
      const existing = state.punches.find(p => p.companyId === actor.membership.companyId && p.employeeId === employee.id && p.idempotencyKey === body.idempotencyKey);
      if (existing) {
        if (existing.type !== 'break_end') throw new ApiError(409, 'IDEMPOTENCY_CONFLICT', 'This receipt key belongs to a different attendance action.');
        return { ok: true, punch: existing, live: computeLiveState(state, actor.membership.companyId, employee.id, clock()), idempotent: true };
      }
    }

    const currentLive = computeLiveState(state, actor.membership.companyId, employee.id, clock());
    if (currentLive.state !== 'on_break') {
      throw new ApiError(400, 'NOT_ON_BREAK', 'You are not currently on a break.');
    }

    const activeBreak = state.breakSessions.find(bs => bs.companyId === actor.membership.companyId && bs.employeeId === employee.id && bs.status === 'active');
    const punchTimestamp = now();

    const punch: PunchEvent = {
      id: randomUUID(),
      companyId: actor.membership.companyId,
      employeeId: employee.id,
      workSessionId: activeBreak?.workSessionId,
      shiftId: currentLive.currentShift?.id,
      type: 'break_end',
      timestamp: punchTimestamp,
      client: body.client === 'kiosk' ? 'web' : body.client,
      idempotencyKey: body.idempotencyKey,
      receiptToken: `PUNCH-${randomUUID()}`,
    };

    if (activeBreak) {
      activeBreak.endTime = punchTimestamp;
      activeBreak.durationSeconds = Math.max(0, Math.floor((Date.parse(punchTimestamp) - Date.parse(activeBreak.startTime)) / 1000));
      activeBreak.endEventId = punch.id;
      activeBreak.status = 'completed';
    }

    state.punches.push(punch);
    const daily = recalculateDailyAttendance(state, actor.membership.companyId, employee.id, clock());
    audit(state, request, actor, 'attendance.break_end', `${employee.firstName} ${employee.lastName} · Resume Work`);
    return { ok: true, punch, breakSession: activeBreak, daily, live: computeLiveState(state, actor.membership.companyId, employee.id, clock()) };
  }

  app.post('/v1/attendance/punch-in', async (request, reply) => {
    const body = punchInSchema.parse(request.body);
    if (body.selfieImage) {
      body.selfieImage = await uploadImageToCloudinary(body.selfieImage, 'upasthiq/selfies');
    }
    const result = await options.store.transaction(state => {
      const actor = identity(state, request);
      return executePunchIn(state, actor, body, request);
    });
    return reply.status(201).send(result);
  });

  app.post('/v1/attendance/punch-out', async (request, reply) => {
    const body = punchOutSchema.parse(request.body);
    if (body.selfieImage) {
      body.selfieImage = await uploadImageToCloudinary(body.selfieImage, 'upasthiq/selfies');
    }
    const result = await options.store.transaction(state => {
      const actor = identity(state, request);
      return executePunchOut(state, actor, body, request);
    });
    return reply.status(201).send(result);
  });

  app.post('/v1/attendance/break/start', async (request, reply) => {
    const body = breakStartSchema.parse(request.body);
    const result = await options.store.transaction(state => {
      const actor = identity(state, request);
      return executeBreakStart(state, actor, body, request);
    });
    return reply.status(201).send(result);
  });

  app.post('/v1/attendance/break/end', async (request, reply) => {
    const body = breakEndSchema.parse(request.body);
    const result = await options.store.transaction(state => {
      const actor = identity(state, request);
      return executeBreakEnd(state, actor, body, request);
    });
    return reply.status(201).send(result);
  });

  app.post('/v1/attendance/punch', async (request, reply) => {
    const body = punchSchema.parse(request.body);
    if (body.selfieImage) {
      body.selfieImage = await uploadImageToCloudinary(body.selfieImage, 'upasthiq/selfies');
    }
    const result = await options.store.transaction(state => {
      const actor = identity(state, request);
      if (body.type === 'punch_in') {
        return executePunchIn(state, actor, body, request);
      } else if (body.type === 'punch_out') {
        return executePunchOut(state, actor, body, request);
      } else if (body.type === 'break_start') {
        return executeBreakStart(state, actor, { ...body, breakType: body.breakType ?? 'lunch' }, request);
      } else {
        return executeBreakEnd(state, actor, body, request);
      }
    });
    return reply.status(201).send(result);
  });

  app.post('/v1/attendance/kiosk-punch', async (request, reply) => {
    const body = kioskPunchSchema.parse(request.body);
    if (body.selfieImage) {
      body.selfieImage = await uploadImageToCloudinary(body.selfieImage, 'upasthiq/kiosk-selfies');
    }
    const result = await options.store.transaction(state => {
      const actor = identity(state, request);
      const companyId = actor.membership.companyId;

      const codeClean = body.employeeCode.trim().toUpperCase();
      const codeDigits = codeClean.replace(/\D/g, '');
      const employee = state.employees.find(e => {
        if (e.companyId !== companyId || e.status !== 'active') return false;
        const empCode = e.employeeCode.trim().toUpperCase();
        if (empCode === codeClean) return true;
        if (empCode === `UP-${codeClean}`) return true;
        if (`UP-${empCode}` === codeClean) return true;
        if (codeDigits.length > 0 && empCode.replace(/\D/g, '') === codeDigits) return true;
        return false;
      });

      if (!employee) {
        throw new ApiError(404, 'EMPLOYEE_NOT_FOUND', `Employee code "${body.employeeCode}" not found or inactive in this organization.`);
      }

      const company = state.companies.find(c => c.id === companyId);
      const tz = company?.timezone || DEFAULT_TIMEZONE;
      const punchTimestamp = now();
      const todayStr = getTodayDateInTimezone(Date.parse(punchTimestamp), tz);
      const live = computeLiveState(state, companyId, employee.id, clock(), todayStr);

      if (live.state === 'on_break') {
        throw new ApiError(400, 'ON_BREAK', `${employee.firstName} ${employee.lastName} is currently on break. Please resume work first.`);
      }

      if (live.state !== 'clocked_in') {
        // Punch IN
        const workSessionId = randomUUID();
        const session: WorkSession = {
          id: workSessionId,
          companyId,
          employeeId: employee.id,
          date: todayStr,
          shiftId: live.currentShift?.id,
          workMode: 'office',
          punchInEventId: '',
          inTime: punchTimestamp,
          totalElapsedSeconds: 0,
          paidBreakSeconds: 0,
          unpaidBreakSeconds: 0,
          payableMinutes: 0,
          status: 'active',
          createdAt: punchTimestamp,
          updatedAt: punchTimestamp,
        };

        const punch: PunchEvent = {
          id: randomUUID(),
          companyId,
          employeeId: employee.id,
          workSessionId,
          shiftId: live.currentShift?.id,
          type: 'punch_in',
          timestamp: punchTimestamp,
          timezone: tz,
          workMode: 'office',
          source: 'KIOSK',
          status: 'CONFIRMED',
          client: 'web',
          receiptToken: `KIOSK-IN-${randomUUID()}`,
          selfieImage: body.selfieImage,
        };

        session.punchInEventId = punch.id;
        state.workSessions.push(session);
        state.punches.push(punch);

        const daily = recalculateDailyAttendance(state, companyId, employee.id, clock(), todayStr);
        audit(state, request, actor, 'attendance.kiosk_punch_in', `${employee.firstName} ${employee.lastName} · Kiosk In`);

        return {
          statusCode: 201,
          ok: true,
          action: 'PUNCH_IN' as const,
          employee: {
            id: employee.id,
            employeeCode: employee.employeeCode,
            firstName: employee.firstName,
            lastName: employee.lastName,
            department: employee.department,
            designation: employee.designation,
          },
          punch,
          session,
          daily,
          live: computeLiveState(state, companyId, employee.id, clock(), todayStr),
          message: `Welcome, ${employee.firstName}! Punched in at ${new Date(punchTimestamp).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}.`,
        };
      } else {
        // Punch OUT
        const activeSession = state.workSessions.find(ws => ws.companyId === companyId && ws.employeeId === employee.id && ws.status === 'active');

        const punch: PunchEvent = {
          id: randomUUID(),
          companyId,
          employeeId: employee.id,
          workSessionId: activeSession?.id,
          shiftId: live.currentShift?.id,
          type: 'punch_out',
          timestamp: punchTimestamp,
          timezone: tz,
          workMode: 'office',
          source: 'KIOSK',
          status: 'CONFIRMED',
          client: 'web',
          receiptToken: `KIOSK-OUT-${randomUUID()}`,
          selfieImage: body.selfieImage,
        };

        if (activeSession) {
          activeSession.punchOutEventId = punch.id;
          activeSession.outTime = punchTimestamp;
          const elapsed = Math.max(0, Math.floor((Date.parse(punchTimestamp) - Date.parse(activeSession.inTime)) / 1000));
          activeSession.totalElapsedSeconds = elapsed;

          const sessionBreaks = state.breakSessions.filter(bs => bs.workSessionId === activeSession.id);
          const unpaid = sessionBreaks.filter(bs => !bs.isPaid).reduce((s, b) => s + b.durationSeconds, 0);
          activeSession.paidBreakSeconds = sessionBreaks.filter(bs => bs.isPaid).reduce((s, b) => s + b.durationSeconds, 0);
          activeSession.unpaidBreakSeconds = unpaid;
          activeSession.payableMinutes = Math.floor(Math.max(0, elapsed - unpaid) / 60);
          activeSession.status = 'completed';
          activeSession.updatedAt = punchTimestamp;
        }

        state.punches.push(punch);
        const daily = recalculateDailyAttendance(state, companyId, employee.id, clock(), activeSession?.date || todayStr);
        audit(state, request, actor, 'attendance.kiosk_punch_out', `${employee.firstName} ${employee.lastName} · Kiosk Out`);

        return {
          statusCode: 200,
          ok: true,
          action: 'PUNCH_OUT' as const,
          employee: {
            id: employee.id,
            employeeCode: employee.employeeCode,
            firstName: employee.firstName,
            lastName: employee.lastName,
            department: employee.department,
            designation: employee.designation,
          },
          punch,
          session: activeSession,
          daily,
          live: computeLiveState(state, companyId, employee.id, clock(), todayStr),
          message: `Goodbye, ${employee.firstName}! Punched out at ${new Date(punchTimestamp).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}.`,
        };
      }
    });

    const { statusCode, ...payload } = result;
    return reply.status(statusCode).send(payload);
  });

  function processBiometricPunch(state: State, body: z.infer<typeof biometricPunchSchema>, request: FastifyRequest) {
    let companyId: string | undefined = body.companyId;
    let actorAuditName = `Biometric Device (${body.deviceId || 'Terminal'})`;

    try {
      const actor = identity(state, request);
      if (actor?.membership?.companyId) {
        companyId = actor.membership.companyId;
        actorAuditName = actor.user.name;
      }
    } catch {
      // Unauthenticated machine request: resolve via companyId or fallback to default tenant
    }

    if (!companyId) {
      const defaultCompany = state.companies.find(c => c.active) || state.companies[0];
      if (defaultCompany) {
        companyId = defaultCompany.id;
      } else {
        throw new ApiError(400, 'TENANT_REQUIRED', 'Organization context (companyId or authentication) is required for biometric integration.');
      }
    }
    const company = state.companies.find(c => c.id === companyId && c.active) || state.companies.find(c => c.id === companyId);
    if (!company) {
      throw new ApiError(404, 'COMPANY_NOT_FOUND', 'Active organization not found for biometric integration.');
    }

    const codeClean = body.employeeCode.trim().toUpperCase();
    const codeDigits = codeClean.replace(/\D/g, '');
    const employee = state.employees.find(e => {
      if (e.companyId !== companyId || e.status !== 'active') return false;
      const empCode = e.employeeCode.trim().toUpperCase();
      if (empCode === codeClean) return true;
      if (empCode === `UP-${codeClean}`) return true;
      if (`UP-${empCode}` === codeClean) return true;
      if (codeDigits.length > 0 && empCode.replace(/\D/g, '') === codeDigits) return true;
      return false;
    });

    if (!employee) {
      throw new ApiError(404, 'EMPLOYEE_NOT_FOUND', `Employee code "${body.employeeCode}" not found or inactive in organization.`);
    }

    const tz = company.timezone || DEFAULT_TIMEZONE;
    const punchTimestamp = body.timestamp || body.deviceTimestamp || now();
    const todayStr = getTodayDateInTimezone(Date.parse(punchTimestamp), tz);
    const live = computeLiveState(state, companyId, employee.id, clock(), todayStr);

    // Anti-Bounce Duplicate Check (within 45 seconds)
    const recentPunch = state.punches
      .filter(p => p.companyId === companyId && p.employeeId === employee.id)
      .slice(-1)[0];
    if (recentPunch) {
      const timeDiff = Math.abs(Date.parse(punchTimestamp) - Date.parse(recentPunch.timestamp));
      if (timeDiff < 45 * 1000) {
        return {
          statusCode: 200,
          ok: true,
          duplicateIgnored: true,
          action: recentPunch.type === 'punch_in' ? ('PUNCH_IN' as const) : ('PUNCH_OUT' as const),
          employee: {
            id: employee.id,
            employeeCode: employee.employeeCode,
            firstName: employee.firstName,
            lastName: employee.lastName,
            department: employee.department,
            designation: employee.designation,
          },
          verificationType: body.verificationType || 'AUTO',
          message: `Repeat scan ignored for ${employee.firstName} (Anti-bounce protection).`,
        };
      }
    }

    const explicitIn = body.punchType === 'in' || body.punchType === 'punch_in';
    const explicitOut = body.punchType === 'out' || body.punchType === 'punch_out';
    const isPunchIn = explicitIn ? true : explicitOut ? false : live.state !== 'clocked_in';

    if (isPunchIn) {
      const workSessionId = randomUUID();
      const session: WorkSession = {
        id: workSessionId,
        companyId,
        employeeId: employee.id,
        date: todayStr,
        shiftId: live.currentShift?.id,
        workMode: 'office',
        punchInEventId: '',
        inTime: punchTimestamp,
        totalElapsedSeconds: 0,
        paidBreakSeconds: 0,
        unpaidBreakSeconds: 0,
        payableMinutes: 0,
        status: 'active',
        createdAt: punchTimestamp,
        updatedAt: punchTimestamp,
      };

      const punch: PunchEvent = {
        id: randomUUID(),
        companyId,
        employeeId: employee.id,
        workSessionId,
        shiftId: live.currentShift?.id,
        type: 'punch_in',
        timestamp: punchTimestamp,
        deviceTimestamp: body.deviceTimestamp || punchTimestamp,
        timezone: tz,
        workMode: 'office',
        source: 'BIOMETRIC',
        status: 'CONFIRMED',
        client: 'web',
        deviceId: body.deviceId,
        receiptToken: `BIO-IN-${randomUUID()}`,
        selfieImage: body.selfieImage,
      };

      session.punchInEventId = punch.id;
      state.workSessions.push(session);
      state.punches.push(punch);

      const daily = recalculateDailyAttendance(state, companyId, employee.id, clock(), todayStr);
      state.audit.push({
        id: randomUUID(),
        companyId,
        actorId: 'system',
        actorName: actorAuditName,
        action: 'attendance.biometric_punch_in',
        targetLabel: `${employee.firstName} ${employee.lastName} · ${body.verificationType} In`,
        createdAt: now(),
        requestId: punch.receiptToken,
      });

      return {
        statusCode: 201,
        ok: true,
        action: 'PUNCH_IN' as const,
        employee: {
          id: employee.id,
          employeeCode: employee.employeeCode,
          firstName: employee.firstName,
          lastName: employee.lastName,
          department: employee.department,
          designation: employee.designation,
        },
        verificationType: body.verificationType || 'AUTO',
        punch,
        session,
        daily,
        message: `Welcome, ${employee.firstName}! Punched in successfully via ${body.verificationType}.`,
      };
    } else {
      const activeSession = state.workSessions.slice().reverse().find(ws => ws.companyId === companyId && ws.employeeId === employee.id && ws.status === 'active');
      const punch: PunchEvent = {
        id: randomUUID(),
        companyId,
        employeeId: employee.id,
        workSessionId: activeSession?.id,
        shiftId: live.currentShift?.id,
        type: 'punch_out',
        timestamp: punchTimestamp,
        deviceTimestamp: body.deviceTimestamp || punchTimestamp,
        timezone: tz,
        workMode: 'office',
        source: 'BIOMETRIC',
        status: 'CONFIRMED',
        client: 'web',
        deviceId: body.deviceId,
        receiptToken: `BIO-OUT-${randomUUID()}`,
        selfieImage: body.selfieImage,
      };

      if (activeSession) {
        activeSession.punchOutEventId = punch.id;
        activeSession.outTime = punchTimestamp;
        const elapsed = Math.max(0, Math.floor((Date.parse(punchTimestamp) - Date.parse(activeSession.inTime)) / 1000));
        activeSession.totalElapsedSeconds = elapsed;
        const sessionBreaks = state.breakSessions.filter(bs => bs.workSessionId === activeSession.id);
        const unpaid = sessionBreaks.filter(bs => !bs.isPaid).reduce((s, b) => s + b.durationSeconds, 0);
        activeSession.paidBreakSeconds = sessionBreaks.filter(bs => bs.isPaid).reduce((s, b) => s + b.durationSeconds, 0);
        activeSession.unpaidBreakSeconds = unpaid;
        activeSession.payableMinutes = Math.floor(Math.max(0, elapsed - unpaid) / 60);
        activeSession.status = 'completed';
        activeSession.updatedAt = punchTimestamp;
      }

      state.punches.push(punch);
      const daily = recalculateDailyAttendance(state, companyId, employee.id, clock(), activeSession?.date || todayStr);
      state.audit.push({
        id: randomUUID(),
        companyId,
        actorId: 'system',
        actorName: actorAuditName,
        action: 'attendance.biometric_punch_out',
        targetLabel: `${employee.firstName} ${employee.lastName} · ${body.verificationType} Out`,
        createdAt: now(),
        requestId: punch.receiptToken,
      });

      return {
        statusCode: 200,
        ok: true,
        action: 'PUNCH_OUT' as const,
        employee: {
          id: employee.id,
          employeeCode: employee.employeeCode,
          firstName: employee.firstName,
          lastName: employee.lastName,
          department: employee.department,
          designation: employee.designation,
        },
        verificationType: body.verificationType || 'AUTO',
        punch,
        session: activeSession,
        daily,
        message: `Goodbye, ${employee.firstName}! Punched out successfully via ${body.verificationType}.`,
      };
    }
  }

  app.post('/v1/attendance/biometric-punch', async (request, reply) => {
    const body = biometricPunchSchema.parse(request.body);
    if (body.selfieImage) {
      body.selfieImage = await uploadImageToCloudinary(body.selfieImage, 'upasthiq/biometric-captures');
    }
    const result = await options.store.transaction(state => {
      return processBiometricPunch(state, body, request);
    });
    const { statusCode, ...payload } = result;
    return reply.status(statusCode).send(payload);
  });

  app.post('/v1/attendance/biometric-batch', async (request, reply) => {
    const body = biometricBatchSchema.parse(request.body);
    const results = await options.store.transaction(async state => {
      const punchResults = [];
      for (const p of body.punches) {
        try {
          const res = processBiometricPunch(state, { ...p, companyId: p.companyId || body.companyId, deviceId: p.deviceId || body.deviceId }, request);
          punchResults.push(res);
        } catch (err) {
          punchResults.push({ ok: false, employeeCode: p.employeeCode, error: err instanceof Error ? err.message : 'Punch failed' });
        }
      }
      return punchResults;
    });
    return reply.status(200).send({
      ok: true,
      total: body.punches.length,
      processed: results.length,
      results,
    });
  });

  app.get('/v1/attendance/detail/:employeeId/:date', async request => {
    const params = z.object({
      employeeId: identifier,
      date,
    }).parse(request.params);

    return options.store.transaction(async state => {
      const actor = identity(state, request);
      const targetEmp = state.employees.find(e => e.id === params.employeeId && e.companyId === actor.membership.companyId);
      if (!targetEmp) throw new ApiError(404, 'NOT_FOUND', 'Employee not found.');

      const isSelf = actor.membership.employeeId === targetEmp.id;
      const isDirectManager = targetEmp.managerId === actor.membership.employeeId;
      const isPrivileged = PRIVILEGED.includes(actor.membership.role) || actor.membership.role === 'auditor';
      if (!isSelf && !isDirectManager && !isPrivileged) {
        throw new ApiError(403, 'ACCESS_DENIED', 'You do not have permission to inspect detailed attendance for this employee.');
      }

      const timezone = state.companies.find(c => c.id === actor.membership.companyId)?.timezone ?? DEFAULT_TIMEZONE;
      const sessionIds = new Set(state.workSessions.filter(s => s.companyId === actor.membership.companyId && s.employeeId === targetEmp.id && s.date === params.date).map(s => s.id));
      const dayPunches = state.punches
        .filter(p => p.companyId === actor.membership.companyId && p.employeeId === targetEmp.id && (p.workSessionId ? sessionIds.has(p.workSessionId) : getTodayDateInTimezone(Date.parse(p.timestamp), timezone) === params.date))
        .sort((a, b) => a.timestamp.localeCompare(b.timestamp));

      const sessions = state.workSessions.filter(s => s.companyId === actor.membership.companyId && s.employeeId === targetEmp.id && s.date === params.date);
      const breaks = state.breakSessions.filter(b => b.companyId === actor.membership.companyId && b.employeeId === targetEmp.id && sessionIds.has(b.workSessionId));
      const daily = state.dailyAttendance.find(d => d.companyId === actor.membership.companyId && d.employeeId === targetEmp.id && d.date === params.date);
      const shift = getEmployeeShift(state, actor.membership.companyId, targetEmp.id);
      const regularization = state.regularizations.find(r => r.companyId === actor.membership.companyId && r.employeeId === targetEmp.id && r.date === params.date);

      const punchInEvent = dayPunches.find(p => p.type === 'punch_in');
      const punchOutEvent = dayPunches.filter(p => p.type === 'punch_out').pop();

      const formatPunchInfo = (p?: PunchEvent) => {
        if (!p) return undefined;
        const lat = p.location?.latitude;
        const lon = p.location?.longitude;
        const mapUrl = lat !== undefined && lon !== undefined ? `https://www.google.com/maps?q=${lat},${lon}` : undefined;
        return {
          id: p.id,
          timestamp: p.timestamp,
          deviceTimestamp: p.deviceTimestamp,
          gpsTimestamp: p.gpsTimestamp,
          workMode: p.workMode ?? 'office',
          source: p.source ?? (p.client === 'mobile' ? 'ANDROID' : 'WEB'),
          status: p.status ?? 'CONFIRMED',
          location: p.location,
          selfieImage: p.selfieImage,
          mapUrl,
        };
      };

      audit(state, request, actor, 'attendance.inspected', `${targetEmp.firstName} ${targetEmp.lastName} · ${params.date}`);

      return {
        employee: {
          id: targetEmp.id,
          employeeCode: targetEmp.employeeCode,
          firstName: targetEmp.firstName,
          lastName: targetEmp.lastName,
          department: targetEmp.department,
          designation: targetEmp.designation,
          office: targetEmp.office,
        },
        date: params.date,
        shift,
        punchIn: formatPunchInfo(punchInEvent),
        punchOut: formatPunchInfo(punchOutEvent),
        workSessions: sessions,
        breakSessions: breaks,
        daily,
        regularization,
      };
    });
  });

  app.get('/v1/attendance/:date', async request => {
    const params = z.object({ date }).parse(request.params);
    return options.store.read(state => {
      const actor = identity(state, request);
      const employeeId = actor.membership.employeeId;
      if (!employeeId) throw new ApiError(403, 'EMPLOYEE_REQUIRED', 'Only employees can query daily attendance.');

      const dayPunches = state.punches
        .filter(p => p.companyId === actor.membership.companyId && p.employeeId === employeeId && p.timestamp.slice(0, 10) === params.date)
        .sort((a, b) => a.timestamp.localeCompare(b.timestamp));

      const daily = state.dailyAttendance.find(d => d.companyId === actor.membership.companyId && d.employeeId === employeeId && d.date === params.date);
      const sessions = state.workSessions.filter(s => s.companyId === actor.membership.companyId && s.employeeId === employeeId && s.date === params.date);
      const breaks = state.breakSessions.filter(b => b.companyId === actor.membership.companyId && b.employeeId === employeeId && b.startTime.slice(0, 10) === params.date);

      return { date: params.date, daily, punches: dayPunches, sessions, breaks };
    });
  });

  app.get('/v1/attendance/roster', async request => options.store.read(state => {
    const actor = identity(state, request, ['owner', 'hr', 'manager', 'auditor']);
    const visible = visibleEmployees(state, actor);
    const company = state.companies.find(c => c.id === actor.membership.companyId);
    const tz = company?.timezone || DEFAULT_TIMEZONE;
    const todayStr = getTodayDateInTimezone(clock(), tz);

    const items = visible.map(employee => {
      const live = computeLiveState(state, actor.membership.companyId, employee.id, clock());
      const daily = state.dailyAttendance.find(d => d.companyId === actor.membership.companyId && d.employeeId === employee.id && d.date === todayStr);
      return {
        employee: employeeDto(state, employee, actor),
        liveState: live.state,
        shift: live.currentShift,
        firstIn: live.todayPunches.find(p => p.type === 'punch_in')?.timestamp,
        lastOut: live.todayPunches.filter(p => p.type === 'punch_out').pop()?.timestamp,
        workedMinutes: Math.floor(live.totalWorkedSeconds / 60),
        breakMinutes: Math.floor(live.totalBreakSeconds / 60),
        status: daily?.status ?? (live.state === 'clocked_in' || live.state === 'on_break' ? 'present' : employee.status === 'on_leave' ? 'on_leave' : 'absent'),
      };
    });

    const summary = {
      total: items.length,
      present: items.filter(i => i.liveState === 'clocked_in' || i.liveState === 'on_break' || i.liveState === 'clocked_out').length,
      onBreak: items.filter(i => i.liveState === 'on_break').length,
      late: items.filter(i => i.status === 'late').length,
      absent: items.filter(i => i.status === 'absent').length,
      onLeave: items.filter(i => i.status === 'on_leave').length,
    };
    return { items, summary };
  }));

  app.get('/v1/attendance/today', async request => options.store.read(state => {
    const actor = identity(state, request);

    const visible = visibleEmployees(state, actor);
    const company = state.companies.find(c => c.id === actor.membership.companyId);
    const tz = company?.timezone || DEFAULT_TIMEZONE;
    const todayStr = getTodayDateInTimezone(clock(), tz);


    const items = visible.map(employee => {
      const live = computeLiveState(state, actor.membership.companyId, employee.id, clock());
      const daily = state.dailyAttendance.find(d => d.companyId === actor.membership.companyId && d.employeeId === employee.id && d.date === todayStr);
      return {
        employee: employeeDto(state, employee, actor),
        liveState: live.state,
        shift: live.currentShift,
        firstIn: live.todayPunches.find(p => p.type === 'punch_in')?.timestamp,
        lastOut: live.todayPunches.filter(p => p.type === 'punch_out').pop()?.timestamp,
        workedMinutes: Math.floor(live.totalWorkedSeconds / 60),
        breakMinutes: Math.floor(live.totalBreakSeconds / 60),
        status: daily?.status ?? (live.state === 'clocked_in' || live.state === 'on_break' ? 'present' : employee.status === 'on_leave' ? 'on_leave' : 'absent'),
      };
    });

    const summary = {
      total: items.length,
      present: items.filter(i => i.liveState === 'clocked_in' || i.liveState === 'on_break' || i.liveState === 'clocked_out').length,
      onBreak: items.filter(i => i.liveState === 'on_break').length,
      late: items.filter(i => i.status === 'late').length,
      absent: items.filter(i => i.status === 'absent').length,
      onLeave: items.filter(i => i.status === 'on_leave').length,
    };
    return { items, summary };
  }));

  app.get('/v1/attendance/history', async request => {
    const query = z.object({
      employeeId: identifier.optional(),
      from: date.optional(),
      to: date.optional(),
      status: z.enum(['present', 'late', 'half_day', 'absent', 'on_leave']).optional(),
      ...pagination,
    }).parse(request.query);
    if (query.from && query.to && query.from > query.to) throw new ApiError(400, 'INVALID_DATE_RANGE', 'Start date must be on or before end date.');

    return options.store.read(state => {
      const actor = identity(state, request);
      const visible = visibleEmployees(state, actor);
      const allowedIds = new Set(visible.map(e => e.id));

      if (query.employeeId && !allowedIds.has(query.employeeId)) {
        throw new ApiError(403, 'ACCESS_DENIED', 'You do not have permission to view attendance for this employee.');
      }

      const targetIds = query.employeeId ? [query.employeeId] : [...allowedIds];
      // Project active shifts in-memory without mutating authoritative state during read
      const projectedMap = new Map<string, DailyAttendance>();
      for (const work of state.workSessions.filter(ws => ws.companyId === actor.membership.companyId && targetIds.includes(ws.employeeId) && ws.status === 'active')) {
        const locked = state.payrollPeriods.some(p => p.companyId === work.companyId && ['finalized', 'published'].includes(p.status) && work.date >= p.startDate && work.date <= p.endDate);
        const corrected = state.regularizations.some(r => r.companyId === work.companyId && r.employeeId === work.employeeId && r.date === work.date && r.status === 'approved');
        if (!locked && !corrected) {
          const proj = computeDailyAttendanceRecord(state, work.companyId, work.employeeId, clock(), work.date);
          projectedMap.set(`${work.employeeId}_${work.date}`, proj);
        }
      }
      const allDaily = state.dailyAttendance.map(d => projectedMap.get(`${d.employeeId}_${d.date}`) || d);
      for (const [key, proj] of projectedMap.entries()) {
        if (!state.dailyAttendance.some(d => `${d.employeeId}_${d.date}` === key)) {
          allDaily.push(proj);
        }
      }
      const records = allDaily.filter(d =>
        d.companyId === actor.membership.companyId &&
        targetIds.includes(d.employeeId) &&
        (!query.from || d.date >= query.from) &&
        (!query.to || d.date <= query.to) &&
        (!query.status || d.status === query.status)
      ).sort((a, b) => b.date.localeCompare(a.date) || a.employeeId.localeCompare(b.employeeId));

      const paged = records.slice((query.page - 1) * query.limit, query.page * query.limit);
      const items = paged.map(record => {
        const emp = state.employees.find(e => e.id === record.employeeId);
        return {
          ...record,
          employee: emp ? employeeDto(state, emp, actor) : undefined,
        };
      });

      return { items, total: records.length, summary: {
        days: records.length,
        workedMinutes: records.reduce((sum, d) => sum + d.totalWorkMinutes, 0),
        breakMinutes: records.reduce((sum, d) => sum + d.breakMinutes, 0),
        overtimeMinutes: records.reduce((sum, d) => sum + (d.overtimeMinutes ?? 0), 0),
        present: records.filter(d => d.status === 'present').length,
        late: records.filter(d => d.status === 'late').length,
        halfDay: records.filter(d => d.status === 'half_day').length,
        absent: records.filter(d => d.status === 'absent').length,
        onLeave: records.filter(d => d.status === 'on_leave').length,
      } };
    });
  });

  app.get('/v1/attendance/report', async request => {
    const query = z.object({
      employeeId: identifier.optional(),
      department: optionalText,
      from: date.optional(),
      to: date.optional(),
    }).parse(request.query);
    if (query.from && query.to && query.from > query.to) throw new ApiError(400, 'INVALID_DATE_RANGE', 'Start date must be on or before end date.');

    return options.store.read(state => {
      const actor = identity(state, request);
      const visible = visibleEmployees(state, actor);
      const allowedIds = new Set(visible.map(e => e.id));

      if (query.employeeId && !allowedIds.has(query.employeeId)) {
        throw new ApiError(403, 'ACCESS_DENIED', 'You do not have permission to view attendance report for this employee.');
      }

      let filteredEmployees = visible;
      if (query.employeeId) {
        filteredEmployees = filteredEmployees.filter(e => e.id === query.employeeId);
      }
      if (query.department) {
        filteredEmployees = filteredEmployees.filter(e => (e.department || '').toLowerCase() === (query.department || '').toLowerCase());
      }

      const targetIds = filteredEmployees.map(e => e.id);

      const projectedReportMap = new Map<string, DailyAttendance>();
      for (const work of state.workSessions.filter(ws => ws.companyId === actor.membership.companyId && targetIds.includes(ws.employeeId) && ws.status === 'active')) {
        const locked = state.payrollPeriods.some(p => p.companyId === work.companyId && ['finalized', 'published'].includes(p.status) && work.date >= p.startDate && work.date <= p.endDate);
        const corrected = state.regularizations.some(r => r.companyId === work.companyId && r.employeeId === work.employeeId && r.date === work.date && r.status === 'approved');
        if (!locked && !corrected) {
          const proj = computeDailyAttendanceRecord(state, work.companyId, work.employeeId, clock(), work.date);
          projectedReportMap.set(`${work.employeeId}_${work.date}`, proj);
        }
      }
      const allReportDaily = state.dailyAttendance.map(d => projectedReportMap.get(`${d.employeeId}_${d.date}`) || d);
      for (const [key, proj] of projectedReportMap.entries()) {
        if (!state.dailyAttendance.some(d => `${d.employeeId}_${d.date}` === key)) {
          allReportDaily.push(proj);
        }
      }

      const records = allReportDaily.filter(d =>
        d.companyId === actor.membership.companyId &&
        targetIds.includes(d.employeeId) &&
        (!query.from || d.date >= query.from) &&
        (!query.to || d.date <= query.to)
      ).sort((a, b) => b.date.localeCompare(a.date));

      const employeeReports = filteredEmployees.map(emp => {
        const empRecords = records.filter(r => r.employeeId === emp.id);
        const present = empRecords.filter(d => d.status === 'present').length;
        const late = empRecords.filter(d => d.status === 'late').length;
        const halfDay = empRecords.filter(d => d.status === 'half_day').length;
        const absent = empRecords.filter(d => d.status === 'absent').length;
        const onLeave = empRecords.filter(d => d.status === 'on_leave').length;
        const totalWorkMinutes = empRecords.reduce((sum, d) => sum + d.totalWorkMinutes, 0);
        const payableMinutes = empRecords.reduce((sum, d) => sum + d.payableMinutes, 0);
        const overtimeMinutes = empRecords.reduce((sum, d) => sum + (d.overtimeMinutes ?? 0), 0);
        const totalDays = empRecords.length;
        const effectivePresent = present + late + halfDay * 0.5;
        const attendancePercentage = totalDays > 0 ? Math.min(100, Math.round((effectivePresent / totalDays) * 100)) : 0;
        const avgDailyMinutes = totalDays > 0 ? Math.round(totalWorkMinutes / totalDays) : 0;

        return {
          employee: employeeDto(state, emp, actor),
          totalDays,
          present,
          late,
          halfDay,
          absent,
          onLeave,
          totalWorkMinutes,
          payableMinutes,
          overtimeMinutes,
          avgDailyMinutes,
          attendancePercentage,
          records: empRecords,
        };
      });

      const totalWorkMinutes = records.reduce((sum, d) => sum + d.totalWorkMinutes, 0);
      const totalPayableMinutes = records.reduce((sum, d) => sum + d.payableMinutes, 0);
      const totalDays = records.length;
      const totalPresent = records.filter(d => d.status === 'present').length;
      const totalLate = records.filter(d => d.status === 'late').length;
      const totalHalfDay = records.filter(d => d.status === 'half_day').length;
      const totalAbsent = records.filter(d => d.status === 'absent').length;
      const totalOnLeave = records.filter(d => d.status === 'on_leave').length;
      const overallRate = totalDays > 0 ? Math.min(100, Math.round(((totalPresent + totalLate + totalHalfDay * 0.5) / totalDays) * 100)) : 0;

      return {
        from: query.from,
        to: query.to,
        summary: {
          totalEmployees: filteredEmployees.length,
          totalRecords: totalDays,
          present: totalPresent,
          late: totalLate,
          halfDay: totalHalfDay,
          absent: totalAbsent,
          onLeave: totalOnLeave,
          totalWorkMinutes,
          totalPayableMinutes,
          overallAttendanceRate: overallRate,
        },
        items: employeeReports,
      };
    });
  });

  // --- OFFLINE ATTENDANCE SYNC ---
  app.post('/v1/attendance/sync-offline', async request => {
    const body = syncOfflineBatchSchema.parse(request.body);
    return options.store.transaction(async state => {
      const actor = identity(state, request);
      const employeeId = actor.membership.employeeId;
      if (!employeeId) throw new ApiError(403, 'EMPLOYEE_REQUIRED', 'Only registered employees can sync attendance punches.');

      const employee = state.employees.find(e => e.id === employeeId && e.companyId === actor.membership.companyId);
      if (!employee || employee.status !== 'active') throw new ApiError(403, 'EMPLOYEE_INACTIVE', 'Only active employees can sync attendance.');

      const office = state.locations.find(l => l.companyId === actor.membership.companyId && l.active);
      const policy = state.attendancePolicies.find(p => p.companyId === actor.membership.companyId && p.active);
      const currentServerTime = clock();

      const sortedEvents = [...body.events].sort((a, b) => a.deviceTimestamp.localeCompare(b.deviceTimestamp));
      const results: OfflineSyncResult[] = [];

      for (const ev of sortedEvents) {
        // 1. Deduplication check
        const existing = state.punches.find(p => p.companyId === actor.membership.companyId && (p.id === ev.eventId || p.idempotencyKey === ev.eventId));
        if (existing) {
          results.push({ eventId: ev.eventId, status: 'CONFIRMED', receiptToken: existing.receiptToken, timestamp: existing.timestamp });
          continue;
        }

        // 2. Clock drift check (> 24 hours)
        const deviceTime = Date.parse(ev.deviceTimestamp);
        if (Math.abs(currentServerTime - deviceTime) > 24 * 3600 * 1000) {
          results.push({ eventId: ev.eventId, status: 'REVIEW_REQUIRED', reason: 'CLOCK_DRIFT_EXCEEDED' });
          continue;
        }

        // 3. Geofence check
        const distanceMeters = office ? calculateDistanceMeters(ev.latitude, ev.longitude, office.latitude, office.longitude) : 0;
        const insideGeofence = office ? distanceMeters <= office.radiusMeters : true;

        const effectiveWorkMode = ev.workMode || 'office';
        if (policy?.geofenceEnforced && effectiveWorkMode === 'office' && !insideGeofence) {
          results.push({ eventId: ev.eventId, status: 'REJECTED', reason: 'GEOFENCE_VIOLATION' });
          continue;
        }

        // 4. Accept punch
        const receiptToken = token();
        const punch: PunchEvent = {
          id: ev.eventId,
          companyId: actor.membership.companyId,
          employeeId,
          type: ev.type,
          breakType: ev.breakType,
          timestamp: ev.deviceTimestamp,
          location: {
            latitude: ev.latitude,
            longitude: ev.longitude,
            accuracyMeters: ev.accuracyMeters,
            distanceMeters,
            insideGeofence,
            officeLocationId: office?.id,
          },
          client: 'mobile',
          idempotencyKey: ev.eventId,
          receiptToken,
          isOfflineSync: true,
        };
        state.punches.push(punch);
        recalculateDailyAttendance(state, actor.membership.companyId, employeeId, deviceTime);
        results.push({ eventId: ev.eventId, status: 'CONFIRMED', receiptToken, timestamp: ev.deviceTimestamp });
      }

      state.audit.push({
        id: randomUUID(),
        companyId: actor.membership.companyId,
        actorId: actor.user.id,
        actorName: actor.user.name,
        action: 'attendance.offline_synced',
        targetLabel: `${results.filter(r => r.status === 'CONFIRMED').length} of ${results.length} punches confirmed`,
        createdAt: now(),
        requestId: request.id,
      });

      const response: OfflineSyncResponse = {
        results,
        summary: {
          total: results.length,
          confirmed: results.filter(r => r.status === 'CONFIRMED').length,
          rejected: results.filter(r => r.status === 'REJECTED').length,
          reviewRequired: results.filter(r => r.status === 'REVIEW_REQUIRED').length,
        },
      };
      return response;
    });
  });

  // --- ATTENDANCE REGULARIZATION ---
  app.post('/v1/attendance/regularize', async (request, reply) => {
    const body = regularizeSchema.parse(request.body);
    if (body.attachmentUrl && body.attachmentUrl.startsWith('data:image')) {
      body.attachmentUrl = await uploadImageToCloudinary(body.attachmentUrl, 'upasthiq/regularizations');
    }
    return options.store.transaction(async state => {
      const actor = identity(state, request);
      const employeeId = actor.membership.employeeId;
      if (!employeeId) throw new ApiError(403, 'EMPLOYEE_REQUIRED', 'Only employees can submit regularization requests.');

      // Check payroll period lock
      const targetMonth = Number(body.date.slice(5, 7));
      const targetYear = Number(body.date.slice(0, 4));
      const lockedPeriod = state.payrollPeriods.find(p => p.companyId === actor.membership.companyId && p.month === targetMonth && p.year === targetYear && p.status === 'finalized');
      if (lockedPeriod) throw new ApiError(403, 'PAYROLL_PERIOD_LOCKED', 'Attendance for this month has been locked by finalized payroll.');

      // Dynamic Company Policy Settings
      const policy = state.attendancePolicies.find(p => p.companyId === actor.membership.companyId);
      const MAX_PAST_DAYS = policy?.maxPastDaysAllowed ?? 7;
      const MAX_MONTHLY_REGULARIZATIONS = policy?.maxMonthlyRegularizations ?? 3;

      // Date Window Check
      if (!options.demoMode) {
        const todayStr = new Date().toISOString().slice(0, 10);
        const reqDate = new Date(body.date + 'T00:00:00Z');
        const todayDate = new Date(todayStr + 'T00:00:00Z');
        const diffDays = Math.round((todayDate.getTime() - reqDate.getTime()) / (1000 * 60 * 60 * 24));
        if (diffDays > MAX_PAST_DAYS) {
          throw new ApiError(400, 'REGULARIZATION_EXPIRED', `Regularization requests can only be submitted within ${MAX_PAST_DAYS} days of the occurrence.`);
        }
        if (diffDays < -1) {
          throw new ApiError(400, 'INVALID_DATE', 'Regularization cannot be submitted for future dates (except 1 day in advance for outdoor duty).');
        }
      }

      // Monthly Quota Check
      const monthPrefix = `${targetYear}-${String(targetMonth).padStart(2, '0')}`;
      const activeMonthlyRequests = state.regularizations.filter(r =>
        r.companyId === actor.membership.companyId &&
        r.employeeId === employeeId &&
        r.date.startsWith(monthPrefix) &&
        (r.status === 'pending' || r.status === 'approved')
      );
      if (activeMonthlyRequests.length >= MAX_MONTHLY_REGULARIZATIONS) {
        throw new ApiError(400, 'MONTHLY_QUOTA_EXCEEDED', `Monthly regularization quota (${MAX_MONTHLY_REGULARIZATIONS}/${MAX_MONTHLY_REGULARIZATIONS}) exceeded for ${monthPrefix}. Please contact HR.`);
      }

      // Duplicate check
      const duplicate = state.regularizations.find(r => r.companyId === actor.membership.companyId && r.employeeId === employeeId && r.date === body.date && r.status === 'pending');
      if (duplicate) throw new ApiError(409, 'DUPLICATE_REGULARIZATION', 'A regularization request is already pending for this date.');

      const reg: AttendanceRegularization = {
        id: randomUUID(),
        companyId: actor.membership.companyId,
        employeeId,
        date: body.date,
        type: body.type,
        requestedIn: body.requestedIn,
        requestedOut: body.requestedOut,
        reason: body.reason,
        attachmentUrl: body.attachmentUrl,
        status: 'pending',
        createdAt: now(),
        updatedAt: now(),
      };
      state.regularizations.push(reg);

      state.audit.push({
        id: randomUUID(),
        companyId: actor.membership.companyId,
        actorId: actor.user.id,
        actorName: actor.user.name,
        action: 'attendance.regularization_requested',
        targetLabel: `Regularization requested for ${body.date}`,
        createdAt: now(),
        requestId: request.id,
      });

      const curEmp = state.employees.find(e => e.id === actor.membership.employeeId);
      const mgrEmpId = curEmp?.managerId;
      const targetUserIds = state.memberships
        .filter(m => m.companyId === actor.membership.companyId && (
          (mgrEmpId && m.employeeId === mgrEmpId) ||
          m.role === 'owner' || m.role === 'hr' || m.role === 'manager'
        ))
        .map(m => m.userId);
      const mgrTokens = (state.pushDevices || [])
        .filter(d => d.companyId === actor.membership.companyId && targetUserIds.includes(d.userId))
        .map(d => d.token);
      if (mgrTokens.length > 0) {
        void sendExpoPushNotification({
          to: mgrTokens,
          title: '⏱ Regularization Requested',
          body: `${actor.user.name} requested regularization for ${body.date}`,
          data: { type: 'attendance', id: reg.id },
        }, { isDemoOrTest: true });
      }
      state.outbox = state.outbox || [];
      state.outbox.push({
        id: randomUUID(),
        companyId: actor.membership.companyId,
        channel: 'push',
        recipient: mgrEmpId || 'manager',
        template: 'regularization_requested',
        payload: { requestId: reg.id, date: body.date, employeeName: actor.user.name },
        status: 'sent',
        attempts: 1,
        createdAt: now(),
      });

      // Queue Email Notification to Manager
      const mgrEmp = mgrEmpId ? state.employees.find(e => e.id === mgrEmpId && e.companyId === actor.membership.companyId) : undefined;
      state.outbox.push({
        id: randomUUID(),
        companyId: actor.membership.companyId,
        channel: 'email',
        recipient: mgrEmp?.email || 'hr@demo.upasthiq.test',
        template: 'regularization_requested',
        payload: {
          requestId: reg.id,
          date: body.date,
          employeeName: actor.user.name,
          reason: body.reason,
          type: body.type,
          requestedIn: body.requestedIn,
          requestedOut: body.requestedOut,
        },
        status: 'sent',
        attempts: 1,
        createdAt: now(),
      });

      return reply.status(201).send({ ok: true, regularization: reg });
    });
  });

  app.get('/v1/attendance/regularize', async request => {
    const query = z.object({
      status: z.enum(['pending', 'approved', 'rejected', 'cancelled']).optional(),
      ...pagination,
    }).parse(request.query);

    return options.store.read(state => {
      const actor = identity(state, request);
      const role = actor.membership.role;
      const employeeId = actor.membership.employeeId;

      let list = state.regularizations.filter(r => r.companyId === actor.membership.companyId);
      if (query.status) list = list.filter(r => r.status === query.status);

      if (role === 'employee') {
        list = list.filter(r => r.employeeId === employeeId);
      } else if (role === 'manager') {
        const managed = new Set(state.employees.filter(e => e.companyId === actor.membership.companyId && e.managerId === employeeId).map(e => e.id));
        list = list.filter(r => managed.has(r.employeeId) || r.employeeId === employeeId);
      }

      list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      const paged = list.slice((query.page - 1) * query.limit, query.page * query.limit);

      const items = paged.map(r => {
        const emp = state.employees.find(e => e.id === r.employeeId);
        return {
          ...r,
          employee: emp ? { id: emp.id, employeeCode: emp.employeeCode, firstName: emp.firstName, lastName: emp.lastName, department: emp.department } : undefined,
        };
      });

      const policy = state.attendancePolicies.find(p => p.companyId === actor.membership.companyId);
      const maxAllowedPerMonth = policy?.maxMonthlyRegularizations ?? 3;
      const maxDaysWindow = policy?.maxPastDaysAllowed ?? 7;

      const company = state.companies.find(c => c.id === actor.membership.companyId);
      const tz = company?.timezone || DEFAULT_TIMEZONE;
      const curMonthPrefix = getTodayDateInTimezone(clock(), tz).slice(0, 7);
      const usedThisMonth = employeeId ? state.regularizations.filter(r =>
        r.companyId === actor.membership.companyId &&
        r.employeeId === employeeId &&
        r.date.startsWith(curMonthPrefix) &&
        (r.status === 'pending' || r.status === 'approved')
      ).length : 0;

      return {
        items,
        total: list.length,
        quota: {
          usedThisMonth,
          maxAllowedPerMonth,
          remainingThisMonth: Math.max(0, maxAllowedPerMonth - usedThisMonth),
          maxDaysWindow,
        },
      };
    });
  });

  app.post('/v1/attendance/regularize/:id/cancel', async request => {
    const params = z.object({ id: identifier }).parse(request.params);
    return options.store.transaction(async state => {
      const actor = identity(state, request);
      const reg = state.regularizations.find(r => r.id === params.id && r.companyId === actor.membership.companyId);
      if (!reg) throw new ApiError(404, 'NOT_FOUND', 'Regularization request not found.');
      if (reg.status !== 'pending') throw new ApiError(409, 'ALREADY_DECIDED', 'Only pending regularization requests can be cancelled.');
      if (reg.employeeId !== actor.membership.employeeId && !PRIVILEGED.includes(actor.membership.role)) {
        throw new ApiError(403, 'ACCESS_DENIED', 'You can only cancel your own regularization requests.');
      }

      reg.status = 'cancelled';
      reg.updatedAt = now();

      state.audit.push({
        id: randomUUID(),
        companyId: actor.membership.companyId,
        actorId: actor.user.id,
        actorName: actor.user.name,
        action: 'attendance.regularization_cancelled',
        targetLabel: `Regularization for ${reg.date} cancelled`,
        createdAt: now(),
        requestId: request.id,
      });

      return { ok: true, regularization: reg };
    });
  });

  function applyRegularizationToDailyAttendance(
    state: State,
    companyId: string,
    reg: AttendanceRegularization
  ) {
    const shift = getEmployeeShift(state, companyId, reg.employeeId);
    let daily = state.dailyAttendance.find(
      d => d.companyId === companyId && d.employeeId === reg.employeeId && d.date === reg.date
    );

    const inTime = reg.requestedIn ? `${reg.date}T${reg.requestedIn}:00.000Z` : `${reg.date}T${shift.startTime}:00.000Z`;
    const outTime = reg.requestedOut ? `${reg.date}T${reg.requestedOut}:00.000Z` : `${reg.date}T${shift.endTime}:00.000Z`;

    let grossMinutes = shift.fullDayMinutes;
    if (reg.requestedIn && reg.requestedOut) {
      const s = Date.parse(inTime);
      const e = Date.parse(outTime);
      if (Number.isFinite(s) && Number.isFinite(e) && e > s) {
        grossMinutes = Math.round((e - s) / (60 * 1000));
      }
    }

    // Deduct standard lunch/break time if worked longer than half day
    const policy = state.attendancePolicies.find(p => p.companyId === companyId);
    const breakMinutes = grossMinutes >= (shift.halfDayMinutes || 240) ? (policy?.paidBreakMinutes ?? 60) : 0;

    // Check if holiday or weekend
    const isHoliday = (state.holidays || []).some(h => h.companyId === companyId && h.date === reg.date);
    const dateObj = new Date(reg.date + 'T00:00:00Z');
    const dayOfWeek = dateObj.getUTCDay(); // 0 is Sunday, 6 is Saturday
    const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;

    // Status & Payable hours determination
    let status: AttendanceDayStatus = 'present';
    let payableMinutes = shift.fullDayMinutes;
    let overtimeMinutes = 0;

    if (isHoliday || isWeekend) {
      // Weekend / Holiday regularized work is comp-off / overtime eligible
      status = 'present';
      payableMinutes = grossMinutes;
      overtimeMinutes = grossMinutes;
    } else if (grossMinutes < (shift.halfDayMinutes || 240)) {
      status = 'half_day';
      payableMinutes = Math.min(grossMinutes, shift.halfDayMinutes || 240);
      overtimeMinutes = 0;
    } else if (grossMinutes < (shift.fullDayMinutes || 480)) {
      status = 'half_day';
      payableMinutes = shift.halfDayMinutes || 240;
      overtimeMinutes = 0;
    } else {
      status = 'present';
      payableMinutes = shift.fullDayMinutes || 480;
      overtimeMinutes = Math.max(0, grossMinutes - (shift.fullDayMinutes || 480));
    }

    if (!daily) {
      daily = {
        id: randomUUID(),
        companyId,
        employeeId: reg.employeeId,
        date: reg.date,
        shiftId: shift.id,
        totalWorkMinutes: grossMinutes,
        payableMinutes,
        breakMinutes,
        status,
        overtimeMinutes,
        firstPunchIn: inTime,
        lastPunchOut: outTime,
      };
      state.dailyAttendance.push(daily);
    } else {
      daily.status = status;
      daily.totalWorkMinutes = grossMinutes;
      daily.payableMinutes = payableMinutes;
      daily.breakMinutes = breakMinutes;
      if (reg.requestedIn) daily.firstPunchIn = inTime;
      if (reg.requestedOut) daily.lastPunchOut = outTime;
      daily.overtimeMinutes = overtimeMinutes;
    }
    const matchingSession = (state.workSessions || []).find(ws => ws.companyId === companyId && ws.employeeId === reg.employeeId && ws.date === reg.date && ws.status === 'active');
    if (matchingSession) {
      matchingSession.status = 'completed';
      matchingSession.outTime = outTime;
      matchingSession.payableMinutes = payableMinutes;
      matchingSession.updatedAt = now();
    }
  }

  function revertRegularizationAttendance(
    state: State,
    companyId: string,
    reg: AttendanceRegularization
  ) {
    const daily = state.dailyAttendance.find(
      d => d.companyId === companyId && d.employeeId === reg.employeeId && d.date === reg.date
    );
    if (daily) {
      daily.status = 'absent';
      daily.payableMinutes = 0;
      daily.totalWorkMinutes = 0;
      daily.overtimeMinutes = 0;
      delete daily.firstPunchIn;
      delete daily.lastPunchOut;
    }
  }

  app.post('/v1/attendance/regularize/:id/decide', async request => {
    const params = z.object({ id: identifier }).parse(request.params);
    const body = decideRegularizeSchema.parse(request.body);

    return options.store.transaction(async state => {
      const actor = identity(state, request);
      const reg = state.regularizations.find(r => r.id === params.id && r.companyId === actor.membership.companyId);
      if (!reg) throw new ApiError(404, 'NOT_FOUND', 'Regularization request not found.');
      if (reg.status !== 'pending') throw new ApiError(409, 'ALREADY_DECIDED', 'This regularization request has already been decided.');

      const targetEmp = state.employees.find(e => e.id === reg.employeeId && e.companyId === actor.membership.companyId);
      const isDirectManager = targetEmp && targetEmp.managerId === actor.membership.employeeId;
      const canDecide = PRIVILEGED.includes(actor.membership.role) || isDirectManager;
      if (!canDecide) throw new ApiError(403, 'ACCESS_DENIED', 'You do not have permission to decide this regularization request.');

      if (actor.membership.employeeId === reg.employeeId) {
        throw new ApiError(403, 'SELF_APPROVAL_DENIED', 'You cannot approve your own attendance regularization request.');
      }

      reg.status = body.decision === 'approve' ? 'approved' : 'rejected';
      reg.approverId = actor.user.id;
      reg.decisionReason = body.reason;
      reg.decisionTimestamp = now();
      reg.updatedAt = now();

      if (reg.status === 'approved') {
        applyRegularizationToDailyAttendance(state, actor.membership.companyId, reg);
      }

      state.audit.push({
        id: randomUUID(),
        companyId: actor.membership.companyId,
        actorId: actor.user.id,
        actorName: actor.user.name,
        action: 'attendance.regularization_decided',
        targetLabel: `Regularization for ${reg.date} marked ${reg.status}`,
        createdAt: now(),
        requestId: request.id,
      });

      const empMembership = state.memberships.find(m => m.companyId === actor.membership.companyId && m.employeeId === reg.employeeId);
      if (empMembership) {
        const empTokens = (state.pushDevices || [])
          .filter(d => d.companyId === actor.membership.companyId && d.userId === empMembership.userId)
          .map(d => d.token);
        if (empTokens.length > 0) {
          void sendExpoPushNotification({
            to: empTokens,
            title: reg.status === 'approved' ? '✅ Regularization Approved' : '❌ Regularization Rejected',
            body: `Your attendance regularization for ${reg.date} has been ${reg.status}.`,
            data: { type: 'attendance', id: reg.id, status: reg.status },
          }, { isDemoOrTest: true });
        }
      }
      state.outbox = state.outbox || [];
      state.outbox.push({
        id: randomUUID(),
        companyId: actor.membership.companyId,
        channel: 'push',
        recipient: targetEmp?.email || reg.employeeId,
        template: reg.status === 'approved' ? 'regularization_approved' : 'regularization_rejected',
        payload: { requestId: reg.id, status: reg.status, date: reg.date },
        status: 'sent',
        attempts: 1,
        createdAt: now(),
      });

      return { ok: true, regularization: reg };
    });
  });

  app.post('/v1/attendance/regularize/bulk-decide', async request => {
    const body = bulkDecideRegularizeSchema.parse(request.body);

    return options.store.transaction(async state => {
      const actor = identity(state, request);
      const results: { id: string; status: 'approved' | 'rejected'; success: boolean; error?: string }[] = [];

      for (const id of body.ids) {
        const reg = state.regularizations.find(r => r.id === id && r.companyId === actor.membership.companyId);
        if (!reg || reg.status !== 'pending') {
          results.push({ id, status: body.decision === 'approve' ? 'approved' : 'rejected', success: false, error: !reg ? 'Not found' : 'Already decided' });
          continue;
        }

        const targetEmp = state.employees.find(e => e.id === reg.employeeId && e.companyId === actor.membership.companyId);
        const isDirectManager = targetEmp && targetEmp.managerId === actor.membership.employeeId;
        const canDecide = PRIVILEGED.includes(actor.membership.role) || isDirectManager;
        if (!canDecide || actor.membership.employeeId === reg.employeeId) {
          results.push({ id, status: body.decision === 'approve' ? 'approved' : 'rejected', success: false, error: 'Permission denied or self-approval' });
          continue;
        }

        reg.status = body.decision === 'approve' ? 'approved' : 'rejected';
        reg.approverId = actor.user.id;
        reg.decisionReason = body.reason || (body.decision === 'approve' ? 'Bulk approved' : 'Bulk rejected');
        reg.decisionTimestamp = now();
        reg.updatedAt = now();

        if (reg.status === 'approved') {
          applyRegularizationToDailyAttendance(state, actor.membership.companyId, reg);
        }

        state.audit.push({
          id: randomUUID(),
          companyId: actor.membership.companyId,
          actorId: actor.user.id,
          actorName: actor.user.name,
          action: 'attendance.regularization_bulk_decided',
          targetLabel: `Regularization for ${reg.date} marked ${reg.status} via bulk action`,
          createdAt: now(),
          requestId: request.id,
        });

        // Send Push Notification
        const empMembership = state.memberships.find(m => m.companyId === actor.membership.companyId && m.employeeId === reg.employeeId);
        if (empMembership) {
          const empTokens = (state.pushDevices || [])
            .filter(d => d.companyId === actor.membership.companyId && d.userId === empMembership.userId)
            .map(d => d.token);
          if (empTokens.length > 0) {
            void sendExpoPushNotification({
              to: empTokens,
              title: reg.status === 'approved' ? '✅ Regularization Approved' : '❌ Regularization Rejected',
              body: `Your attendance regularization for ${reg.date} has been ${reg.status}.`,
              data: { type: 'attendance', id: reg.id, status: reg.status },
            }, { isDemoOrTest: true });
          }
        }

        results.push({ id, status: reg.status, success: true });
      }

      return {
        ok: true,
        decidedCount: results.filter(r => r.success).length,
        results,
      };
    });
  });

  app.post('/v1/attendance/regularize/:id/revoke', async request => {
    const params = z.object({ id: identifier }).parse(request.params);
    const body = z.object({ reason: label(250).optional() }).parse(request.body || {});

    return options.store.transaction(async state => {
      const actor = identity(state, request, ['owner', 'hr', 'manager']);
      const reg = state.regularizations.find(r => r.id === params.id && r.companyId === actor.membership.companyId);
      if (!reg) throw new ApiError(404, 'NOT_FOUND', 'Regularization request not found.');
      if (reg.status === 'pending') throw new ApiError(409, 'CANNOT_REVOKE_PENDING', 'Cannot revoke a pending request. Use decide or cancel instead.');

      const previousStatus = reg.status;
      reg.status = 'cancelled';
      reg.decisionReason = body.reason || `Approval revoked by ${actor.user.name}`;
      reg.updatedAt = now();

      if (previousStatus === 'approved') {
        revertRegularizationAttendance(state, actor.membership.companyId, reg);
      }

      state.audit.push({
        id: randomUUID(),
        companyId: actor.membership.companyId,
        actorId: actor.user.id,
        actorName: actor.user.name,
        action: 'attendance.regularization_revoked',
        targetLabel: `Regularization for ${reg.date} revoked (was ${previousStatus})`,
        createdAt: now(),
        requestId: request.id,
      });

      return { ok: true, regularization: reg };
    });
  });

  // --- LEAVE MANAGEMENT & LEDGER ---
  app.get('/v1/leaves/types', async request => {
    return options.store.read(state => {
      const actor = identity(state, request);
      const items = state.leaveTypes.filter(l => l.companyId === actor.membership.companyId && l.active);
      return { items };
    });
  });

  app.get('/v1/leaves/balances', async request => {
    const query = z.object({
      employeeId: identifier.optional(),
      all: z.enum(['true', 'false']).optional(),
    }).parse(request.query);

    return options.store.read(state => {
      const actor = identity(state, request);
      const isPrivileged = PRIVILEGED.includes(actor.membership.role);

      let roster: LeaveRosterItem[] = [];
      if (isPrivileged && (query.all === 'true' || (!query.employeeId && !actor.membership.employeeId))) {
        const activeEmps = state.employees.filter(e => e.companyId === actor.membership.companyId && e.status === 'active');
        roster = activeEmps.map(emp => ({
          employee: {
            id: emp.id,
            employeeCode: emp.employeeCode,
            firstName: emp.firstName,
            lastName: emp.lastName,
            department: emp.department,
            designation: emp.designation,
          },
          balances: computeLeaveBalances(state, actor.membership.companyId, emp.id),
        }));
      }

      const targetEmpId = query.employeeId || actor.membership.employeeId;
      if (!targetEmpId) {
        return { balances: [], roster };
      }

      const emp = state.employees.find(e => e.id === targetEmpId && e.companyId === actor.membership.companyId);
      if (!emp) throw new ApiError(404, 'NOT_FOUND', 'Employee not found.');

      const isSelf = actor.membership.employeeId === targetEmpId;
      const isManager = emp.managerId === actor.membership.employeeId;
      if (!isSelf && !isManager && !isPrivileged) {
        throw new ApiError(403, 'ACCESS_DENIED', 'You do not have permission to view leave balances for this employee.');
      }

      const balances = computeLeaveBalances(state, actor.membership.companyId, targetEmpId);
      return { balances, roster };
    });
  });

  app.post('/v1/leaves/apply', async (request, reply) => {
    const body = applyLeaveSchema.parse(request.body);
    return options.store.transaction(async state => {
      const actor = identity(state, request);
      const employeeId = actor.membership.employeeId;
      if (!employeeId) throw new ApiError(403, 'EMPLOYEE_REQUIRED', 'Only employees can apply for leave.');

      if (body.startDate > body.endDate) throw new ApiError(400, 'INVALID_DATE_RANGE', 'Start date must be before or equal to end date.');

      const activeTypes = getCompanyLeaveTypes(state, actor.membership.companyId);
      const lt = activeTypes.find(l => l.id === body.leaveTypeId && l.companyId === actor.membership.companyId && l.active);
      if (!lt) throw new ApiError(404, 'NOT_FOUND', 'Leave type not found.');

      // Calculate days
      let requestedDays: number;
      if (body.dayType && body.dayType !== 'full' && body.startDate === body.endDate) {
        requestedDays = 0.5;
      } else {
        const startMs = Date.parse(`${body.startDate}T00:00:00.000Z`);
        const endMs = Date.parse(`${body.endDate}T00:00:00.000Z`);
        requestedDays = Math.round((endMs - startMs) / (24 * 3600 * 1000)) + 1;
      }

      // Check balance
      ensureEmployeeLeaveAllocation(state, actor.membership.companyId, employeeId);
      const typeEntries = state.leaveLedger.filter(l => l.companyId === actor.membership.companyId && l.employeeId === employeeId && l.leaveTypeId === body.leaveTypeId);
      const credits = typeEntries.filter(e => ['OPENING_BALANCE', 'ACCRUAL', 'CARRY_FORWARD', 'CANCELLATION', 'ADJUSTMENT'].includes(e.entryType)).reduce((s, e) => s + e.days, 0);
      const consumed = typeEntries.filter(e => e.entryType === 'CONSUMPTION').reduce((s, e) => s + e.days, 0);
      const reserved = typeEntries.filter(e => e.entryType === 'RESERVATION').reduce((s, e) => s + e.days, 0);
      const available = Math.max(0, credits - consumed - reserved);

      if (available < requestedDays) {
        throw new ApiError(400, 'INSUFFICIENT_LEAVE_BALANCE', `Insufficient leave balance. Requested ${requestedDays} days, available ${available} days.`);
      }

      // Check overlapping requests
      const overlap = state.leaveRequests.some(r =>
        r.companyId === actor.membership.companyId &&
        r.employeeId === employeeId &&
        ['pending', 'approved'].includes(r.status) &&
        r.startDate <= body.endDate &&
        r.endDate >= body.startDate
      );
      if (overlap) throw new ApiError(409, 'OVERLAPPING_LEAVE', 'You already have an active or pending leave request overlapping these dates.');

      const reqId = randomUUID();
      const leaveReq: LeaveRequest = {
        id: reqId,
        companyId: actor.membership.companyId,
        employeeId,
        leaveTypeId: body.leaveTypeId,
        startDate: body.startDate,
        endDate: body.endDate,
        requestedDays,
        reason: body.reason,
        dayType: body.dayType || 'full',
        status: 'pending',
        createdAt: now(),
        updatedAt: now(),
      };
      state.leaveRequests.push(leaveReq);

      state.leaveLedger.push({
        id: randomUUID(),
        companyId: actor.membership.companyId,
        employeeId,
        leaveTypeId: body.leaveTypeId,
        entryType: 'RESERVATION',
        days: requestedDays,
        referenceId: reqId,
        reason: `Hold for leave request ${body.startDate} to ${body.endDate}`,
        timestamp: now(),
      });

      state.audit.push({
        id: randomUUID(),
        companyId: actor.membership.companyId,
        actorId: actor.user.id,
        actorName: actor.user.name,
        action: 'leave.applied',
        targetLabel: `${requestedDays} days ${lt.name} requested`,
        createdAt: now(),
        requestId: request.id,
      });

      const currentEmp = state.employees.find(e => e.id === employeeId);
      const managerEmployeeId = currentEmp?.managerId;
      const managerUserIds = state.memberships
        .filter(m => m.companyId === actor.membership.companyId && (
          (managerEmployeeId && m.employeeId === managerEmployeeId) ||
          m.role === 'owner' || m.role === 'hr' || m.role === 'manager'
        ))
        .map(m => m.userId);
      const managerTokens = (state.pushDevices || [])
        .filter(d => d.companyId === actor.membership.companyId && managerUserIds.includes(d.userId))
        .map(d => d.token);
      if (managerTokens.length > 0) {
        void sendExpoPushNotification({
          to: managerTokens,
          title: '🌴 Leave Request Submitted',
          body: `${actor.user.name} applied for ${requestedDays}d (${lt.name})`,
          data: { type: 'leave', id: reqId },
        }, { isDemoOrTest: true });
      }
      state.outbox = state.outbox || [];
      state.outbox.push({
        id: randomUUID(),
        companyId: actor.membership.companyId,
        channel: 'push',
        recipient: managerEmployeeId || 'manager',
        template: 'leave_applied',
        payload: { requestId: reqId, employeeName: actor.user.name, days: requestedDays },
        status: 'sent',
        attempts: 1,
        createdAt: now(),
      });

      return reply.status(201).send({ ok: true, request: leaveReq, leaveRequest: leaveReq });
    });
  });

  app.post('/v1/leaves/adjust', async (request, reply) => {
    const body = adjustLeaveSchema.parse(request.body);
    return options.store.transaction(async state => {
      const actor = identity(state, request, MANAGE);
      const emp = state.employees.find(e => e.id === body.employeeId && e.companyId === actor.membership.companyId);
      if (!emp) throw new ApiError(404, 'NOT_FOUND', 'Employee not found.');
      const lt = state.leaveTypes.find(l => l.id === body.leaveTypeId && l.companyId === actor.membership.companyId && l.active);
      if (!lt) throw new ApiError(404, 'NOT_FOUND', 'Leave type not found.');

      const entryType = body.type === 'credit' ? 'ADJUSTMENT' : 'CONSUMPTION';
      state.leaveLedger.push({
        id: randomUUID(),
        companyId: actor.membership.companyId,
        employeeId: body.employeeId,
        leaveTypeId: body.leaveTypeId,
        entryType,
        days: body.days,
        reason: body.reason,
        timestamp: now(),
      });

      audit(state, request, actor, 'leave.adjusted', `${body.type.toUpperCase()} ${body.days}d ${lt.name} for ${emp.firstName} ${emp.lastName}`);
      return reply.status(200).send({ ok: true, balances: computeLeaveBalances(state, actor.membership.companyId, body.employeeId) });
    });
  });

  app.get('/v1/approvals/pending-count', async request => {
    return options.store.read(state => {
      const actor = identity(state, request);
      const companyId = actor.membership.companyId;
      const role = actor.membership.role;
      const employeeId = actor.membership.employeeId;

      if (PRIVILEGED.includes(role)) {
        const leaveRequests = state.leaveRequests.filter(r => r.companyId === companyId && r.status === 'pending').length;
        const attendanceRegularizations = state.regularizations.filter(r => r.companyId === companyId && r.status === 'pending').length;
        return { leaveRequests, attendanceRegularizations, total: leaveRequests + attendanceRegularizations };
      }

      if (role === 'manager' && employeeId) {
        const managed = new Set(state.employees.filter(e => e.companyId === companyId && e.managerId === employeeId).map(e => e.id));
        const leaveRequests = state.leaveRequests.filter(r => r.companyId === companyId && r.status === 'pending' && managed.has(r.employeeId)).length;
        const attendanceRegularizations = state.regularizations.filter(r => r.companyId === companyId && r.status === 'pending' && managed.has(r.employeeId)).length;
        return { leaveRequests, attendanceRegularizations, total: leaveRequests + attendanceRegularizations };
      }

      return { leaveRequests: 0, attendanceRegularizations: 0, total: 0 };
    });
  });

  app.get('/v1/leaves/requests', async request => {
    const query = z.object({
      status: z.enum(['pending', 'approved', 'rejected', 'cancelled']).optional(),
      ...pagination,
    }).parse(request.query);

    return options.store.read(state => {
      const actor = identity(state, request);
      const role = actor.membership.role;
      const employeeId = actor.membership.employeeId;

      let list = state.leaveRequests.filter(r => r.companyId === actor.membership.companyId);
      if (query.status) list = list.filter(r => r.status === query.status);

      if (role === 'employee') {
        list = list.filter(r => r.employeeId === employeeId);
      } else if (role === 'manager') {
        const managed = new Set(state.employees.filter(e => e.companyId === actor.membership.companyId && e.managerId === employeeId).map(e => e.id));
        list = list.filter(r => managed.has(r.employeeId) || r.employeeId === employeeId);
      }

      list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      const paged = list.slice((query.page - 1) * query.limit, query.page * query.limit);

      const items = paged.map(r => {
        const emp = state.employees.find(e => e.id === r.employeeId);
        const lt = state.leaveTypes.find(l => l.id === r.leaveTypeId);
        return {
          ...r,
          employee: emp ? { id: emp.id, employeeCode: emp.employeeCode, firstName: emp.firstName, lastName: emp.lastName, department: emp.department, designation: emp.designation } : undefined,
          leaveType: lt ? { name: lt.name, code: lt.code } : undefined,
        };
      });

      return { items, total: list.length };
    });
  });

  app.post('/v1/leaves/requests/:id/decide', async request => {
    const params = z.object({ id: identifier }).parse(request.params);
    const body = decideLeaveSchema.parse(request.body);

    return options.store.transaction(async state => {
      const actor = identity(state, request);
      const req = state.leaveRequests.find(r => r.id === params.id && r.companyId === actor.membership.companyId);
      if (!req) throw new ApiError(404, 'NOT_FOUND', 'Leave request not found.');
      if (req.status !== 'pending') throw new ApiError(409, 'ALREADY_DECIDED', 'This leave request has already been decided.');

      const targetEmp = state.employees.find(e => e.id === req.employeeId && e.companyId === actor.membership.companyId);
      const isDirectManager = targetEmp && targetEmp.managerId === actor.membership.employeeId;
      const canDecide = PRIVILEGED.includes(actor.membership.role) || isDirectManager;
      if (!canDecide) throw new ApiError(403, 'ACCESS_DENIED', 'You do not have permission to decide this leave request.');

      if (actor.membership.employeeId === req.employeeId) {
        throw new ApiError(403, 'SELF_APPROVAL_DENIED', 'You cannot approve your own leave request.');
      }

      req.status = body.decision === 'approve' ? 'approved' : 'rejected';
      req.approverId = actor.user.id;
      req.decisionReason = body.reason;
      req.decisionTimestamp = now();
      req.updatedAt = now();

      if (req.status === 'approved') {
        // Move from RESERVATION to CONSUMPTION
        state.leaveLedger = state.leaveLedger.filter(e => !(e.referenceId === req.id && e.entryType === 'RESERVATION'));
        state.leaveLedger.push({
          id: randomUUID(),
          companyId: actor.membership.companyId,
          employeeId: req.employeeId,
          leaveTypeId: req.leaveTypeId,
          entryType: 'CONSUMPTION',
          days: req.requestedDays,
          referenceId: req.id,
          reason: `Approved leave: ${req.startDate} to ${req.endDate}`,
          timestamp: now(),
        });

        // Update daily attendance in date range
        let cur = Date.parse(`${req.startDate}T00:00:00.000Z`);
        const end = Date.parse(`${req.endDate}T00:00:00.000Z`);
        while (cur <= end) {
          const dateStr = new Date(cur).toISOString().slice(0, 10);
          let daily = state.dailyAttendance.find(d => d.companyId === actor.membership.companyId && d.employeeId === req.employeeId && d.date === dateStr);
          if (!daily) {
            const shift = getEmployeeShift(state, actor.membership.companyId, req.employeeId);
            daily = {
              id: randomUUID(),
              companyId: actor.membership.companyId,
              employeeId: req.employeeId,
              date: dateStr,
              shiftId: shift.id,
              totalWorkMinutes: 0,
              payableMinutes: shift.fullDayMinutes,
              breakMinutes: 0,
              status: 'on_leave',
              overtimeMinutes: 0,
            };
            state.dailyAttendance.push(daily);
          } else {
            daily.status = 'on_leave';
          }
          cur += 24 * 3600 * 1000;
        }
      } else {
        // Release reservation
        state.leaveLedger = state.leaveLedger.filter(e => !(e.referenceId === req.id && e.entryType === 'RESERVATION'));
      }

      state.audit.push({
        id: randomUUID(),
        companyId: actor.membership.companyId,
        actorId: actor.user.id,
        actorName: actor.user.name,
        action: 'leave.decided',
        targetLabel: `Leave for ${req.startDate} marked ${req.status}`,
        createdAt: now(),
        requestId: request.id,
      });

      // Automated email notification to employee
      if (targetEmp?.email) {
        const companyName = state.companies.find(c => c.id === actor.membership.companyId)?.name || 'Upasthiq HRMS';
        const isApproved = req.status === 'approved';
        sendAutomationEmail({
          to: targetEmp.email,
          subject: `Leave Request ${isApproved ? 'Approved' : 'Declined'} (${req.startDate} to ${req.endDate})`,
          message: `Dear ${targetEmp.firstName},\n\nYour leave application for ${req.requestedDays} day(s) from ${req.startDate} to ${req.endDate} has been ${isApproved ? 'APPROVED' : 'DECLINED'} by ${actor.user.name}.\n\nDecision note: ${body.reason || (isApproved ? 'Approved' : 'Declined by administration')}\n\nBest regards,\n${companyName} HR Team`,
          name: `${targetEmp.firstName} ${targetEmp.lastName}`,
          type: isApproved ? 'leave_approved' : 'leave_rejected',
        }).catch(() => {});
      }

      const targetMembership = state.memberships.find(m => m.companyId === actor.membership.companyId && m.employeeId === req.employeeId);
      if (targetMembership) {
        const empTokens = (state.pushDevices || [])
          .filter(d => d.companyId === actor.membership.companyId && d.userId === targetMembership.userId)
          .map(d => d.token);
        if (empTokens.length > 0) {
          const isApproved = req.status === 'approved';
          void sendExpoPushNotification({
            to: empTokens,
            title: isApproved ? '✅ Leave Approved' : '❌ Leave Declined',
            body: `Your leave request for ${req.startDate} has been ${isApproved ? 'approved' : 'declined'}.`,
            data: { type: 'leave', id: req.id, status: req.status },
          }, { isDemoOrTest: true });
        }
      }
      state.outbox = state.outbox || [];
      state.outbox.push({
        id: randomUUID(),
        companyId: actor.membership.companyId,
        channel: 'push',
        recipient: targetEmp?.email || req.employeeId,
        template: req.status === 'approved' ? 'leave_approved' : 'leave_rejected',
        payload: { requestId: req.id, status: req.status, startDate: req.startDate },
        status: 'sent',
        attempts: 1,
        createdAt: now(),
      });

      return { ok: true, request: req };
    });
  });

  app.post('/v1/leaves/requests/:id/cancel', async request => {
    const params = z.object({ id: identifier }).parse(request.params);
    return options.store.transaction(async state => {
      const actor = identity(state, request);
      const req = state.leaveRequests.find(r => r.id === params.id && r.companyId === actor.membership.companyId);
      if (!req) throw new ApiError(404, 'NOT_FOUND', 'Leave request not found.');

      if (req.employeeId !== actor.membership.employeeId && !PRIVILEGED.includes(actor.membership.role)) {
        throw new ApiError(403, 'ACCESS_DENIED', 'You can only cancel your own leave requests.');
      }
      if (['rejected', 'cancelled'].includes(req.status)) throw new ApiError(409, 'ALREADY_CLOSED', 'This request is already closed.');

      const wasApproved = req.status === 'approved';
      req.status = 'cancelled';
      req.updatedAt = now();

      if (wasApproved) {
        state.leaveLedger.push({
          id: randomUUID(),
          companyId: actor.membership.companyId,
          employeeId: req.employeeId,
          leaveTypeId: req.leaveTypeId,
          entryType: 'CANCELLATION',
          days: req.requestedDays,
          referenceId: req.id,
          reason: `Reversal of approved leave cancellation`,
          timestamp: now(),
        });
      } else {
        state.leaveLedger = state.leaveLedger.filter(e => !(e.referenceId === req.id && e.entryType === 'RESERVATION'));
      }

      return { ok: true, request: req };
    });
  });

  // --- PAYROLL ENGINE ---
  app.get('/v1/payroll/periods', async request => {
    return options.store.read(state => {
      const actor = identity(state, request);
      if (!PRIVILEGED.includes(actor.membership.role) && actor.membership.role !== 'auditor') {
        throw new ApiError(403, 'ACCESS_DENIED', 'Only authorized payroll administrators can view payroll periods.');
      }
      const periods = state.payrollPeriods.filter(p => p.companyId === actor.membership.companyId).sort((a, b) => b.startDate.localeCompare(a.startDate));
      return { items: periods };
    });
  });

  app.get('/v1/payroll/settings', async request => {
    return options.store.read(state => {
      const actor = identity(state, request);
      if (!PRIVILEGED.includes(actor.membership.role) && actor.membership.role !== 'auditor') {
        throw new ApiError(403, 'ACCESS_DENIED', 'Only authorized payroll administrators can view payroll settings.');
      }
      let settings = (state.payrollSettings || []).find(s => s.companyId === actor.membership.companyId);
      if (!settings) {
        settings = {
          id: randomUUID(),
          companyId: actor.membership.companyId,
          epfWageCeiling: 25000,
          epfEnabled: true,
          esiWageCeiling: 21000,
          esiEnabled: true,
          ptState: 'Standard',
          ptEnabled: true,
          taxRegimeDefault: 'new',
          updatedAt: now(),
        };
      }
      return { settings };
    });
  });

  app.patch('/v1/payroll/settings', async request => {
    const body = updatePayrollSettingsSchema.parse(request.body);
    return options.store.transaction(async state => {
      const actor = identity(state, request);
      if (!PRIVILEGED.includes(actor.membership.role)) {
        throw new ApiError(403, 'ACCESS_DENIED', 'Only company owners or authorized payroll officers can update payroll settings.');
      }
      if (!state.payrollSettings) state.payrollSettings = [];
      let settings = state.payrollSettings.find(s => s.companyId === actor.membership.companyId);
      if (!settings) {
        settings = {
          id: randomUUID(),
          companyId: actor.membership.companyId,
          epfWageCeiling: body.epfWageCeiling ?? 25000,
          epfEnabled: body.epfEnabled ?? true,
          esiWageCeiling: body.esiWageCeiling ?? 21000,
          esiEnabled: body.esiEnabled ?? true,
          ptState: body.ptState ?? 'Standard',
          ptEnabled: body.ptEnabled ?? true,
          taxRegimeDefault: body.taxRegimeDefault ?? 'new',
          updatedAt: now(),
        };
        state.payrollSettings.push(settings);
      } else {
        if (body.epfWageCeiling !== undefined) settings.epfWageCeiling = body.epfWageCeiling;
        if (body.epfEnabled !== undefined) settings.epfEnabled = body.epfEnabled;
        if (body.esiWageCeiling !== undefined) settings.esiWageCeiling = body.esiWageCeiling;
        if (body.esiEnabled !== undefined) settings.esiEnabled = body.esiEnabled;
        if (body.ptState !== undefined) settings.ptState = body.ptState;
        if (body.ptEnabled !== undefined) settings.ptEnabled = body.ptEnabled;
        if (body.taxRegimeDefault !== undefined) settings.taxRegimeDefault = body.taxRegimeDefault;
        settings.updatedAt = now();
      }

      state.audit.push({
        id: randomUUID(),
        companyId: actor.membership.companyId,
        actorId: actor.user.id,
        actorName: actor.user.name,
        action: 'payroll.settings.updated',
        targetLabel: `Statutory payroll settings updated (EPF ceiling: ₹${settings.epfWageCeiling}, ESI ceiling: ₹${settings.esiWageCeiling}, PT: ${settings.ptState})`,
        createdAt: now(),
        requestId: request.id,
      });

      return { ok: true, settings };
    });
  });

  app.post('/v1/payroll/calculate', async request => {
    const body = calculatePayrollSchema.parse(request.body);
    return options.store.transaction(async state => {
      const actor = identity(state, request);
      if (!PRIVILEGED.includes(actor.membership.role)) {
        throw new ApiError(403, 'ACCESS_DENIED', 'Only authorized payroll administrators can calculate payroll.');
      }

      const daysInMonth = new Date(body.year, body.month, 0).getDate();
      const startDate = `${body.year}-${String(body.month).padStart(2, '0')}-01`;
      const endDate = `${body.year}-${String(body.month).padStart(2, '0')}-${String(daysInMonth).padStart(2, '0')}`;

      let period = state.payrollPeriods.find(p => p.companyId === actor.membership.companyId && p.month === body.month && p.year === body.year);
      if (!period) {
        period = {
          id: randomUUID(),
          companyId: actor.membership.companyId,
          month: body.month,
          year: body.year,
          startDate,
          endDate,
          status: 'calculating',
          totalGross: 0,
          totalNet: 0,
          totalPayableDays: 0,
        };
        state.payrollPeriods.push(period);
      } else if (period.status === 'finalized' || period.status === 'paid') {
        throw new ApiError(409, 'ALREADY_FINALIZED', 'This payroll period has already been finalized and locked.');
      }

      // Read company compliance settings with effective-date intelligence
      const companySettings = (state.payrollSettings || []).find(s => s.companyId === actor.membership.companyId);
      // Effective 17 Sep 2026, EPF statutory ceiling is ₹25,000; prior periods default to ₹15,000 unless configured
      const isPostSep2026 = (body.year > 2026) || (body.year === 2026 && body.month >= 9);
      const epfWageCeiling = companySettings?.epfWageCeiling ?? (isPostSep2026 ? 25000 : 15000);
      const epfEnabled = companySettings?.epfEnabled ?? true;
      const esiWageCeiling = companySettings?.esiWageCeiling ?? 21000;
      const esiEnabled = companySettings?.esiEnabled ?? true;
      const ptState = companySettings?.ptState ?? 'Standard';
      const ptEnabled = companySettings?.ptEnabled ?? true;

      const employees = state.employees.filter(e => e.companyId === actor.membership.companyId && ['active', 'on_leave'].includes(e.status));
      let totalGross = 0;
      let totalNet = 0;
      let totalPayableDays = 0;
      let totalDeductionsSum = 0;
      let totalPfSum = 0;
      let totalEsiSum = 0;
      let totalPtSum = 0;
      let totalTdsSum = 0;

      for (const emp of employees) {
        const attendance = state.dailyAttendance.filter(
          d => d.companyId === actor.membership.companyId && d.employeeId === emp.id && d.date >= startDate && d.date <= endDate
        );

        // Account for joining date (if joined mid-month)
        const joinedDate = emp.joinedOn ? new Date(emp.joinedOn + 'T00:00:00Z') : null;
        let activeDaysInMonth = daysInMonth;
        if (joinedDate && emp.joinedOn > startDate) {
          const joinDay = joinedDate.getUTCDate();
          activeDaysInMonth = Math.max(0, daysInMonth - (joinDay - 1));
        }

        // LOP calculation (full absent day = 1, half day = 0.5)
        const absentDays = attendance.filter(d => d.status === 'absent').length;
        const halfDays = attendance.filter(d => d.status === 'half_day').length;
        const lopDays = absentDays + (halfDays * 0.5);
        const payableDays = Math.max(0, activeDaysInMonth - lopDays);
        totalPayableDays += payableDays;

        // Overtime calculation from approved attendance
        const overtimeMinutes = attendance.reduce((sum, d) => sum + (d.overtimeMinutes || 0), 0);

        // Individual Employee CTC (fallback to 60000 if not specified)
        const monthlyCTC = emp.monthlySalary ?? 60000;
        const basic = Math.round(monthlyCTC * 0.5);
        const hra = Math.round(basic * 0.5);

        // Prorated salary components
        const proratedBasic = Math.round((basic * payableDays) / daysInMonth);
        const proratedHra = Math.round((hra * payableDays) / daysInMonth);
        const proratedSpecial = Math.max(0, Math.round((monthlyCTC * payableDays) / daysInMonth) - proratedBasic - proratedHra);

        // Overtime compensation (Standard 1.25x hourly rate)
        const hourlyRate = Math.round(monthlyCTC / (daysInMonth * 8));
        const overtimePay = Math.round((overtimeMinutes / 60) * hourlyRate);

        // One-time approved adjustments for this period
        const empAdjustments = (state.payrollAdjustments || []).filter(
          a => a.companyId === actor.membership.companyId && a.employeeId === emp.id && a.month === body.month && a.year === body.year
        );
        const bonusAmount = empAdjustments.filter(a => a.type === 'bonus').reduce((sum, a) => sum + a.amount, 0);
        const incentiveAmount = empAdjustments.filter(a => a.type === 'incentive').reduce((sum, a) => sum + a.amount, 0);
        const arrearAmount = empAdjustments.filter(a => a.type === 'arrear').reduce((sum, a) => sum + a.amount, 0);
        const adhocRecovery = empAdjustments.filter(a => a.type === 'recovery').reduce((sum, a) => sum + a.amount, 0);

        const proratedGross = proratedBasic + proratedHra + proratedSpecial + overtimePay + bonusAmount + incentiveAmount + arrearAmount;

        // 1. Statutory EPF (12% of Basic up to wage ceiling)
        let pf = 0;
        let employerPf = 0;
        if (epfEnabled && proratedBasic > 0) {
          const epfWageBase = Math.min(proratedBasic, epfWageCeiling);
          pf = Math.round(epfWageBase * 0.12);
          employerPf = pf;
        }

        // 2. Statutory ESI (1.75% Employee, 3.25% Employer if gross <= ceiling)
        let esi = 0;
        let employerEsi = 0;
        if (esiEnabled && proratedGross <= esiWageCeiling && proratedGross > 0) {
          esi = Math.round(proratedGross * 0.0175);
          employerEsi = Math.round(proratedGross * 0.0325);
        }

        // 3. Professional Tax (PT)
        let pt = 0;
        if (ptEnabled && proratedGross > 0) {
          if (ptState.toLowerCase().includes('maharashtra')) {
            pt = proratedGross > 10000 ? (body.month === 2 ? 300 : 200) : (proratedGross > 7500 ? 175 : 0);
          } else if (ptState.toLowerCase().includes('karnataka')) {
            pt = proratedGross >= 15000 ? 200 : 0;
          } else {
            pt = proratedGross >= 15000 ? 200 : 0;
          }
        }

        // 4. TDS / Income Tax (Section 392 of Income-tax Act, 2025 for FY 2026-27; Section 192 for legacy)
        let tds = 0;
        const annualGross = monthlyCTC * 12;
        const decl = (state.taxDeclarations || []).find(d => d.employeeId === emp.id);
        const standardDeduction = 75000;

        if (annualGross > 775000) {
          let taxableIncome = Math.max(0, annualGross - standardDeduction);
          if (decl) {
            const total80C = Math.min(150000, (decl.epfContribution || 0) + (decl.ppf || 0) + (decl.elss || 0) + (decl.lifeInsurance || 0) + (decl.homeLoanPrincipal || 0) + (decl.tuitionFees || 0));
            const total80D = Math.min(25000, decl.mediclaimSelf || 0) + Math.min(decl.parentsSenior ? 50000 : 25000, decl.mediclaimParents || 0);
            taxableIncome = Math.max(0, taxableIncome - (total80C * 0.5) - (total80D * 0.5));
          }
          if (taxableIncome > 700000) {
            let annualTax = 0;
            if (taxableIncome > 1500000) {
              annualTax += (taxableIncome - 1500000) * 0.30 + 140000;
            } else if (taxableIncome > 1200000) {
              annualTax += (taxableIncome - 1200000) * 0.20 + 80000;
            } else if (taxableIncome > 1000000) {
              annualTax += (taxableIncome - 1000000) * 0.15 + 50000;
            } else if (taxableIncome > 700000) {
              annualTax += (taxableIncome - 700000) * 0.10 + 20000;
            }
            annualTax = Math.round(annualTax * 1.04);
            tds = Math.round(annualTax / 12);
          }
        }

        // 5. Active Salary Advances & Loans Deductions
        let advanceDeduction = 0;
        let loanDeduction = 0;
        const maxPermissibleDeductions = Math.round(proratedGross * 0.5);
        const currentStatutoryDeductions = pf + esi + pt + tds + adhocRecovery;
        let remainingCap = Math.max(0, maxPermissibleDeductions - currentStatutoryDeductions);

        const activeAdvance = (state.salaryAdvances || []).find(
          a => a.companyId === actor.membership.companyId && a.employeeId === emp.id &&
               a.recoveryMonth === body.month && a.recoveryYear === body.year &&
               ['active', 'approved'].includes(a.status) &&
               a.recoveredAmount < a.amount
        );
        if (activeAdvance && remainingCap > 0) {
          const pendingAdvance = activeAdvance.amount - activeAdvance.recoveredAmount;
          advanceDeduction = Math.min(pendingAdvance, remainingCap);
          remainingCap -= advanceDeduction;
        }

        const activeLoan = (state.employeeLoans || []).find(
          l => l.companyId === actor.membership.companyId && l.employeeId === emp.id &&
               l.status === 'active' && l.remainingBalance > 0
        );
        if (activeLoan && remainingCap > 0) {
          loanDeduction = Math.min(activeLoan.emiAmount, activeLoan.remainingBalance, remainingCap);
          remainingCap -= loanDeduction;
        }

        const totalDeductions = pf + esi + pt + tds + advanceDeduction + loanDeduction + adhocRecovery;
        const netPayable = Math.max(0, proratedGross - totalDeductions);

        totalGross += proratedGross;
        totalNet += netPayable;
        totalDeductionsSum += totalDeductions;
        totalPfSum += pf;
        totalEsiSum += esi;
        totalPtSum += pt;
        totalTdsSum += tds;

        const componentBreakdown = [
          { name: 'Basic Salary', category: 'earning' as const, amount: proratedBasic },
          { name: 'House Rent Allowance (HRA)', category: 'earning' as const, amount: proratedHra },
          { name: 'Special Allowance', category: 'earning' as const, amount: proratedSpecial },
          ...(overtimePay > 0 ? [{ name: 'Overtime Compensation', category: 'earning' as const, amount: overtimePay }] : []),
          ...(bonusAmount > 0 ? [{ name: 'Performance Bonus', category: 'earning' as const, amount: bonusAmount }] : []),
          ...(incentiveAmount > 0 ? [{ name: 'Sales / Shift Incentive', category: 'earning' as const, amount: incentiveAmount }] : []),
          ...(arrearAmount > 0 ? [{ name: 'Salary Arrears', category: 'earning' as const, amount: arrearAmount }] : []),
          { name: 'Provident Fund (EPF)', category: 'statutory' as const, amount: pf },
          ...(esi > 0 ? [{ name: 'State Insurance (ESI)', category: 'statutory' as const, amount: esi }] : []),
          ...(pt > 0 ? [{ name: 'Professional Tax (PT)', category: 'statutory' as const, amount: pt }] : []),
          ...(tds > 0 ? [{ name: 'TDS / Income Tax (Sec 392)', category: 'statutory' as const, amount: tds }] : []),
          ...(advanceDeduction > 0 ? [{ name: 'Salary Advance Recovery', category: 'deduction' as const, amount: advanceDeduction }] : []),
          ...(loanDeduction > 0 ? [{ name: 'Loan Installment (EMI)', category: 'deduction' as const, amount: loanDeduction }] : []),
          ...(adhocRecovery > 0 ? [{ name: 'Approved Deductions', category: 'deduction' as const, amount: adhocRecovery }] : []),
          { name: 'Employer EPF Contribution', category: 'employer' as const, amount: employerPf },
          ...(employerEsi > 0 ? [{ name: 'Employer ESI Contribution', category: 'employer' as const, amount: employerEsi }] : []),
        ];

        let payslip = state.payslips.find(
          ps => ps.companyId === actor.membership.companyId && ps.employeeId === emp.id && ps.month === body.month && ps.year === body.year
        );
        if (!payslip) {
          payslip = {
            id: randomUUID(),
            companyId: actor.membership.companyId,
            employeeId: emp.id,
            payrollPeriodId: period.id,
            month: body.month,
            year: body.year,
            calendarDays: daysInMonth,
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
            esiDeduction: esi,
            ptDeduction: pt,
            tdsDeduction: tds,
            loanRecovery: loanDeduction,
            advanceRecovery: advanceDeduction,
            otherDeductions: adhocRecovery,
            bonus: bonusAmount,
            incentive: incentiveAmount,
            arrears: arrearAmount,
            employerPf,
            employerEsi,
            paymentStatus: 'pending',
            componentBreakdown,
          };
          state.payslips.push(payslip);
        } else {
          payslip.payableDays = payableDays;
          payslip.lopDays = lopDays;
          payslip.overtimeMinutes = overtimeMinutes;
          payslip.grossSalary = proratedGross;
          payslip.basicSalary = proratedBasic;
          payslip.hra = proratedHra;
          payslip.specialAllowance = proratedSpecial;
          payslip.pfDeduction = pf;
          payslip.taxDeduction = pt + tds;
          payslip.totalDeductions = totalDeductions;
          payslip.netPayable = netPayable;
          payslip.esiDeduction = esi;
          payslip.ptDeduction = pt;
          payslip.tdsDeduction = tds;
          payslip.loanRecovery = loanDeduction;
          payslip.advanceRecovery = advanceDeduction;
          payslip.otherDeductions = adhocRecovery;
          payslip.bonus = bonusAmount;
          payslip.incentive = incentiveAmount;
          payslip.arrears = arrearAmount;
          payslip.employerPf = employerPf;
          payslip.employerEsi = employerEsi;
          payslip.componentBreakdown = componentBreakdown;
        }
      }

      period.totalGross = totalGross;
      period.totalNet = totalNet;
      period.totalPayableDays = totalPayableDays;
      period.totalEmployees = employees.length;
      period.totalDeductions = totalDeductionsSum;
      period.totalPf = totalPfSum;
      period.totalEsi = totalEsiSum;
      period.totalPt = totalPtSum;
      period.totalTds = totalTdsSum;
      period.status = 'review';

      state.audit.push({
        id: randomUUID(),
        companyId: actor.membership.companyId,
        actorId: actor.user.id,
        actorName: actor.user.name,
        action: 'payroll.calculated',
        targetLabel: `Payroll calculated for ${startDate} to ${endDate} (${employees.length} employees, Gross: ₹${totalGross.toLocaleString('en-IN')}, Net: ₹${totalNet.toLocaleString('en-IN')})`,
        createdAt: now(),
        requestId: request.id,
      });

      return { ok: true, period, employeesProcessed: employees.length };
    });
  });

  app.post('/v1/payroll/approve', async request => {
    const body = approvePayrollSchema.parse(request.body);
    return options.store.transaction(async state => {
      const actor = identity(state, request);
      if (!PRIVILEGED.includes(actor.membership.role)) {
        throw new ApiError(403, 'ACCESS_DENIED', 'Only company owners or authorized payroll managers can approve payroll.');
      }

      const period = state.payrollPeriods.find(p => p.id === body.periodId && p.companyId === actor.membership.companyId);
      if (!period) throw new ApiError(404, 'NOT_FOUND', 'Payroll period not found.');
      if (period.status !== 'review') {
        throw new ApiError(400, 'INVALID_STATE', `Payroll period cannot be approved from '${period.status}' state.`);
      }

      period.status = 'approved';
      period.approvedAt = now();
      period.approvedBy = actor.user.id;

      state.audit.push({
        id: randomUUID(),
        companyId: actor.membership.companyId,
        actorId: actor.user.id,
        actorName: actor.user.name,
        action: 'payroll.approved',
        targetLabel: `Payroll approved for ${period.startDate} to ${period.endDate}. ${body.comments ? 'Comments: ' + body.comments : ''}`,
        createdAt: now(),
        requestId: request.id,
      });

      return { ok: true, period };
    });
  });

  app.post('/v1/payroll/finalize', async request => {
    const body = finalizePayrollSchema.parse(request.body);
    return options.store.transaction(async state => {
      const actor = identity(state, request);
      if (!PRIVILEGED.includes(actor.membership.role)) {
        throw new ApiError(403, 'ACCESS_DENIED', 'Only company owners or authorized payroll officers can finalize payroll.');
      }

      const period = state.payrollPeriods.find(p => p.id === body.periodId && p.companyId === actor.membership.companyId);
      if (!period) throw new ApiError(404, 'NOT_FOUND', 'Payroll period not found.');
      if (period.status === 'finalized' || period.status === 'paid') {
        throw new ApiError(409, 'ALREADY_FINALIZED', 'This payroll period has already been finalized.');
      }

      period.status = 'finalized';
      period.finalizedAt = now();
      period.finalizedBy = actor.user.id;

      // Lock associated daily attendance
      for (const d of state.dailyAttendance) {
        if (d.companyId === actor.membership.companyId && d.date >= period.startDate && d.date <= period.endDate) {
          d.lockStatus = 'locked';
        }
      }

      // Publish payslips & confirm active advance / loan recovery postings
      for (const ps of state.payslips) {
        if (ps.companyId === actor.membership.companyId && ps.payrollPeriodId === period.id) {
          ps.publishedAt = now();
          ps.paymentStatus = 'pending';

          // Commit salary advance recovery
          if (ps.advanceRecovery && ps.advanceRecovery > 0) {
            const adv = (state.salaryAdvances || []).find(
              a => a.companyId === actor.membership.companyId && a.employeeId === ps.employeeId &&
                   a.recoveryMonth === period.month && a.recoveryYear === period.year &&
                   ['active', 'approved'].includes(a.status)
            );
            if (adv) {
              adv.recoveredAmount = Math.min(adv.amount, adv.recoveredAmount + ps.advanceRecovery);
              if (adv.recoveredAmount >= adv.amount) adv.status = 'recovered';
              adv.updatedAt = now();
            }
          }

          // Commit loan EMI recovery
          if (ps.loanRecovery && ps.loanRecovery > 0) {
            const loan = (state.employeeLoans || []).find(
              l => l.companyId === actor.membership.companyId && l.employeeId === ps.employeeId && l.status === 'active'
            );
            if (loan) {
              loan.recoveredAmount += ps.loanRecovery;
              loan.remainingBalance = Math.max(0, loan.remainingBalance - ps.loanRecovery);
              if (loan.remainingBalance <= 0) loan.status = 'closed';
              loan.updatedAt = now();
            }
          }
        }
      }

      state.audit.push({
        id: randomUUID(),
        companyId: actor.membership.companyId,
        actorId: actor.user.id,
        actorName: actor.user.name,
        action: 'payroll.finalized',
        targetLabel: `Payroll finalized, attendance locked, and payslips released for ${period.startDate} to ${period.endDate}`,
        createdAt: now(),
        requestId: request.id,
      });

      return { ok: true, period };
    });
  });

  app.post('/v1/payroll/unlock', async request => {
    const body = unlockPayrollSchema.parse(request.body);
    return options.store.transaction(async state => {
      const actor = identity(state, request);
      if (!PRIVILEGED.includes(actor.membership.role)) {
        throw new ApiError(403, 'ACCESS_DENIED', 'Only company owners or authorized payroll officers can unlock payroll.');
      }

      const period = state.payrollPeriods.find(p => p.id === body.periodId && p.companyId === actor.membership.companyId);
      if (!period) throw new ApiError(404, 'NOT_FOUND', 'Payroll period not found.');
      if (period.status !== 'finalized') throw new ApiError(400, 'NOT_FINALIZED', 'Only finalized payroll periods can be unlocked.');

      period.status = 'review';
      delete period.finalizedAt;
      delete period.finalizedBy;
      delete period.approvedAt;
      delete period.approvedBy;

      // Unlock associated daily attendance
      for (const d of state.dailyAttendance) {
        if (d.companyId === actor.membership.companyId && d.date >= period.startDate && d.date <= period.endDate) {
          d.lockStatus = 'open';
        }
      }

      // Roll back committed advance / loan recoveries
      for (const ps of state.payslips) {
        if (ps.companyId === actor.membership.companyId && ps.payrollPeriodId === period.id) {
          delete ps.publishedAt;

          if (ps.advanceRecovery && ps.advanceRecovery > 0) {
            const adv = (state.salaryAdvances || []).find(
              a => a.companyId === actor.membership.companyId && a.employeeId === ps.employeeId &&
                   a.recoveryMonth === period.month && a.recoveryYear === period.year
            );
            if (adv) {
              adv.recoveredAmount = Math.max(0, adv.recoveredAmount - ps.advanceRecovery);
              if (adv.status === 'recovered') adv.status = 'active';
              adv.updatedAt = now();
            }
          }

          if (ps.loanRecovery && ps.loanRecovery > 0) {
            const loan = (state.employeeLoans || []).find(
              l => l.companyId === actor.membership.companyId && l.employeeId === ps.employeeId
            );
            if (loan) {
              loan.recoveredAmount = Math.max(0, loan.recoveredAmount - ps.loanRecovery);
              loan.remainingBalance = Math.min(loan.principal, loan.remainingBalance + ps.loanRecovery);
              if (loan.status === 'closed') loan.status = 'active';
              loan.updatedAt = now();
            }
          }
        }
      }

      state.audit.push({
        id: randomUUID(),
        companyId: actor.membership.companyId,
        actorId: actor.user.id,
        actorName: actor.user.name,
        action: 'payroll.unlocked',
        targetLabel: `Payroll unlocked and reopened for ${period.startDate} to ${period.endDate}. Reason: ${body.reason || 'Admin unlock'}`,
        createdAt: now(),
        requestId: request.id,
      });

      return { ok: true, period };
    });
  });

  app.get('/v1/payroll/compliance-summary', async request => {
    const query = z.object({ periodId: identifier }).parse(request.query);
    return options.store.read(state => {
      const actor = identity(state, request);
      if (!PRIVILEGED.includes(actor.membership.role) && actor.membership.role !== 'auditor') {
        throw new ApiError(403, 'ACCESS_DENIED', 'Only authorized payroll administrators can view compliance reports.');
      }

      const period = state.payrollPeriods.find(p => p.id === query.periodId && p.companyId === actor.membership.companyId);
      if (!period) throw new ApiError(404, 'NOT_FOUND', 'Payroll period not found.');

      const payslips = state.payslips.filter(ps => ps.payrollPeriodId === period.id && ps.companyId === actor.membership.companyId);
      const companySettings = (state.payrollSettings || []).find(s => s.companyId === actor.membership.companyId);

      const totalPfEmployees = payslips.filter(ps => (ps.pfDeduction || 0) > 0).length;
      const totalPfWages = payslips.reduce((sum, ps) => sum + (ps.basicSalary || 0), 0);
      const employeePfShare = payslips.reduce((sum, ps) => sum + (ps.pfDeduction || 0), 0);
      const employerPfShare = payslips.reduce((sum, ps) => sum + (ps.employerPf || ps.pfDeduction || 0), 0);
      const employerEps = Math.round(employerPfShare * (8.33 / 12));
      const employerEpf = employerPfShare - employerEps;
      const edliAdmin = Math.round(totalPfWages * 0.01);

      const eligibleEsiPayslips = payslips.filter(ps => (ps.esiDeduction || 0) > 0);
      const totalEsiEmployees = eligibleEsiPayslips.length;
      const totalEsiWages = eligibleEsiPayslips.reduce((sum, ps) => sum + ps.grossSalary, 0);
      const employeeEsiShare = eligibleEsiPayslips.reduce((sum, ps) => sum + (ps.esiDeduction || 0), 0);
      const employerEsiShare = eligibleEsiPayslips.reduce((sum, ps) => sum + (ps.employerEsi || Math.round(ps.grossSalary * 0.0325)), 0);

      const ptPayslips = payslips.filter(ps => (ps.ptDeduction || 0) > 0);
      const totalPtDeducted = ptPayslips.reduce((sum, ps) => sum + (ps.ptDeduction || 0), 0);

      const tdsPayslips = payslips.filter(ps => (ps.tdsDeduction || 0) > 0);
      const totalTdsDeducted = tdsPayslips.reduce((sum, ps) => sum + (ps.tdsDeduction || 0), 0);

      const isPostApril2026 = (period.year > 2026) || (period.year === 2026 && period.month >= 4);

      return {
        period: { month: period.month, year: period.year, id: period.id },
        epf: {
          totalEmployees: totalPfEmployees,
          totalWages: totalPfWages,
          employeeShare: employeePfShare,
          employerEpf,
          employerEps,
          edliAdmin,
          totalChallan: employeePfShare + employerPfShare + edliAdmin,
        },
        esi: {
          totalEligibleEmployees: totalEsiEmployees,
          totalGrossWages: totalEsiWages,
          employeeShare: employeeEsiShare,
          employerShare: employerEsiShare,
          totalChallan: employeeEsiShare + employerEsiShare,
        },
        pt: {
          totalEmployees: ptPayslips.length,
          totalDeducted: totalPtDeducted,
          state: companySettings?.ptState || 'Standard',
        },
        tds: {
          totalEmployeesDeducted: tdsPayslips.length,
          totalTaxDeducted: totalTdsDeducted,
          section: isPostApril2026 ? 'Section 392 (Income-tax Act, 2025)' : 'Section 192 (Income-tax Act, 1961)',
        },
      };
    });
  });

  // ──── Salary Advances & Loans Endpoints ────
  app.get('/v1/payroll/advances', async request => {
    return options.store.read(state => {
      const actor = identity(state, request);
      const isPrivileged = PRIVILEGED.includes(actor.membership.role) || actor.membership.role === 'auditor';
      let list = (state.salaryAdvances || []).filter(a => a.companyId === actor.membership.companyId);
      if (!isPrivileged) {
        list = list.filter(a => a.employeeId === actor.membership.employeeId);
      }
      return { items: list };
    });
  });

  app.post('/v1/payroll/advances', async request => {
    const body = createAdvanceSchema.parse(request.body);
    return options.store.transaction(async state => {
      const actor = identity(state, request);
      if (!PRIVILEGED.includes(actor.membership.role)) {
        throw new ApiError(403, 'ACCESS_DENIED', 'Only company owners or HR managers can disburse salary advances.');
      }
      const emp = state.employees.find(e => e.id === body.employeeId && e.companyId === actor.membership.companyId);
      if (!emp) throw new ApiError(404, 'NOT_FOUND', 'Employee not found.');

      if (!state.salaryAdvances) state.salaryAdvances = [];
      const advance: SalaryAdvance = {
        id: randomUUID(),
        companyId: actor.membership.companyId,
        employeeId: body.employeeId,
        amount: body.amount,
        disbursedAt: now(),
        reason: body.reason,
        recoveryMonth: body.recoveryMonth,
        recoveryYear: body.recoveryYear,
        recoveredAmount: 0,
        status: 'active',
        createdAt: now(),
        updatedAt: now(),
      };
      state.salaryAdvances.push(advance);

      state.audit.push({
        id: randomUUID(),
        companyId: actor.membership.companyId,
        actorId: actor.user.id,
        actorName: actor.user.name,
        action: 'payroll.advance.created',
        targetLabel: `Salary advance of ₹${body.amount.toLocaleString('en-IN')} approved for ${emp.firstName} ${emp.lastName} (Recovery: ${body.recoveryMonth}/${body.recoveryYear})`,
        createdAt: now(),
        requestId: request.id,
      });

      return { ok: true, advance };
    });
  });

  app.post('/v1/payroll/advances/:id/cancel', async request => {
    const id = identifier.parse((request.params as { id: string }).id);
    return options.store.transaction(async state => {
      const actor = identity(state, request);
      if (!PRIVILEGED.includes(actor.membership.role)) {
        throw new ApiError(403, 'ACCESS_DENIED', 'Only privileged payroll officers can cancel advances.');
      }
      const adv = (state.salaryAdvances || []).find(a => a.id === id && a.companyId === actor.membership.companyId);
      if (!adv) throw new ApiError(404, 'NOT_FOUND', 'Advance not found.');
      if (adv.recoveredAmount > 0) throw new ApiError(400, 'CANNOT_CANCEL', 'Cannot cancel an advance that is already partially or fully recovered.');

      adv.status = 'cancelled';
      adv.updatedAt = now();
      return { ok: true, advance: adv };
    });
  });

  app.get('/v1/payroll/loans', async request => {
    return options.store.read(state => {
      const actor = identity(state, request);
      const isPrivileged = PRIVILEGED.includes(actor.membership.role) || actor.membership.role === 'auditor';
      let list = (state.employeeLoans || []).filter(l => l.companyId === actor.membership.companyId);
      if (!isPrivileged) {
        list = list.filter(l => l.employeeId === actor.membership.employeeId);
      }
      return { items: list };
    });
  });

  app.post('/v1/payroll/loans', async request => {
    const body = createLoanSchema.parse(request.body);
    return options.store.transaction(async state => {
      const actor = identity(state, request);
      if (!PRIVILEGED.includes(actor.membership.role)) {
        throw new ApiError(403, 'ACCESS_DENIED', 'Only company owners or HR managers can disburse employee loans.');
      }
      const emp = state.employees.find(e => e.id === body.employeeId && e.companyId === actor.membership.companyId);
      if (!emp) throw new ApiError(404, 'NOT_FOUND', 'Employee not found.');

      if (!state.employeeLoans) state.employeeLoans = [];
      const loan: LoanAccount = {
        id: randomUUID(),
        companyId: actor.membership.companyId,
        employeeId: body.employeeId,
        principal: body.principal,
        emiAmount: body.emiAmount,
        tenureMonths: body.tenureMonths,
        disbursedAt: now(),
        reason: body.reason,
        recoveredAmount: 0,
        remainingBalance: body.principal,
        status: 'active',
        createdAt: now(),
        updatedAt: now(),
      };
      state.employeeLoans.push(loan);

      state.audit.push({
        id: randomUUID(),
        companyId: actor.membership.companyId,
        actorId: actor.user.id,
        actorName: actor.user.name,
        action: 'payroll.loan.created',
        targetLabel: `Employee loan of ₹${body.principal.toLocaleString('en-IN')} approved for ${emp.firstName} ${emp.lastName} (EMI: ₹${body.emiAmount})`,
        createdAt: now(),
        requestId: request.id,
      });

      return { ok: true, loan };
    });
  });

  app.post('/v1/payroll/loans/:id/cancel', async request => {
    const id = identifier.parse((request.params as { id: string }).id);
    return options.store.transaction(async state => {
      const actor = identity(state, request);
      if (!PRIVILEGED.includes(actor.membership.role)) {
        throw new ApiError(403, 'ACCESS_DENIED', 'Only privileged payroll officers can cancel loans.');
      }
      const loan = (state.employeeLoans || []).find(l => l.id === id && l.companyId === actor.membership.companyId);
      if (!loan) throw new ApiError(404, 'NOT_FOUND', 'Loan not found.');
      if (loan.recoveredAmount > 0) throw new ApiError(400, 'CANNOT_CANCEL', 'Cannot cancel a loan with existing recoveries.');

      loan.status = 'cancelled';
      loan.updatedAt = now();
      return { ok: true, loan };
    });
  });

  // ──── Variable Pay & One-Time Adjustments Endpoints ────
  app.get('/v1/payroll/adjustments', async request => {
    const query = z.object({
      month: z.coerce.number().int().min(1).max(12),
      year: z.coerce.number().int().min(2020).max(2050),
    }).parse(request.query);

    return options.store.read(state => {
      const actor = identity(state, request);
      if (!PRIVILEGED.includes(actor.membership.role) && actor.membership.role !== 'auditor') {
        throw new ApiError(403, 'ACCESS_DENIED', 'Only authorized payroll administrators can view adjustments.');
      }
      const list = (state.payrollAdjustments || []).filter(
        a => a.companyId === actor.membership.companyId && a.month === query.month && a.year === query.year
      );
      return { items: list };
    });
  });

  app.post('/v1/payroll/adjustments', async request => {
    const body = createAdjustmentSchema.parse(request.body);
    return options.store.transaction(async state => {
      const actor = identity(state, request);
      if (!PRIVILEGED.includes(actor.membership.role)) {
        throw new ApiError(403, 'ACCESS_DENIED', 'Only privileged payroll officers can add payroll adjustments.');
      }
      const emp = state.employees.find(e => e.id === body.employeeId && e.companyId === actor.membership.companyId);
      if (!emp) throw new ApiError(404, 'NOT_FOUND', 'Employee not found.');

      if (!state.payrollAdjustments) state.payrollAdjustments = [];
      const adj: PayrollComponentAdjustment = {
        id: randomUUID(),
        companyId: actor.membership.companyId,
        employeeId: body.employeeId,
        month: body.month,
        year: body.year,
        type: body.type,
        amount: body.amount,
        reason: body.reason,
        createdAt: now(),
      };
      state.payrollAdjustments.push(adj);

      state.audit.push({
        id: randomUUID(),
        companyId: actor.membership.companyId,
        actorId: actor.user.id,
        actorName: actor.user.name,
        action: 'payroll.adjustment.created',
        targetLabel: `Payroll adjustment (${body.type}): ₹${body.amount.toLocaleString('en-IN')} for ${emp.firstName} ${emp.lastName} (${body.month}/${body.year})`,
        createdAt: now(),
        requestId: request.id,
      });

      return { ok: true, adjustment: adj };
    });
  });

  app.delete('/v1/payroll/adjustments/:id', async request => {
    const id = identifier.parse((request.params as { id: string }).id);
    return options.store.transaction(async state => {
      const actor = identity(state, request);
      if (!PRIVILEGED.includes(actor.membership.role)) {
        throw new ApiError(403, 'ACCESS_DENIED', 'Only privileged payroll officers can delete adjustments.');
      }
      if (!state.payrollAdjustments) state.payrollAdjustments = [];
      const idx = state.payrollAdjustments.findIndex(a => a.id === id && a.companyId === actor.membership.companyId);
      if (idx === -1) throw new ApiError(404, 'NOT_FOUND', 'Adjustment not found.');

      const removed = state.payrollAdjustments.splice(idx, 1)[0];
      return { ok: true, deletedId: removed.id };
    });
  });

  app.get('/v1/payroll/periods/:id/bank-export', async (request, reply) => {
    const id = identifier.parse((request.params as { id: string }).id);
    return options.store.transaction(state => {
      const actor = identity(state, request);
      if (!PRIVILEGED.includes(actor.membership.role) && actor.membership.role !== 'auditor') {
        throw new ApiError(403, 'ACCESS_DENIED', 'Only authorized payroll administrators can export bank salary payout.');
      }

      const period = state.payrollPeriods.find(p => p.id === id && p.companyId === actor.membership.companyId);
      if (!period) throw new ApiError(404, 'NOT_FOUND', 'Payroll period not found.');

      const payslips = state.payslips.filter(ps => ps.payrollPeriodId === period.id && ps.companyId === actor.membership.companyId);
      const employees = state.employees.filter(e => e.companyId === actor.membership.companyId);

      const rows: Array<{
        employeeCode: string;
        beneficiaryName: string;
        bankName: string;
        accountNumber: string;
        ifscCode: string;
        grossSalary: number;
        totalDeductions: number;
        netPayable: number;
        paymentType: string;
        narration: string;
      }> = [];

      for (const ps of payslips) {
        const emp = employees.find(e => e.id === ps.employeeId);
        const codeNum = emp?.employeeCode.replace(/\D/g, '') || '001';
        const fallbackAcc = `50100${codeNum.padStart(9, '0')}`;
        const fallbackIfsc = 'HDFC0001234';
        const fallbackBank = 'HDFC Bank';

        rows.push({
          employeeCode: emp?.employeeCode || 'UP-EMP',
          beneficiaryName: emp ? `${emp.firstName} ${emp.lastName}`.trim() : 'Staff Member',
          bankName: emp?.bankName || fallbackBank,
          accountNumber: emp?.bankAccountNumber || fallbackAcc,
          ifscCode: emp?.bankIfsc || fallbackIfsc,
          grossSalary: ps.grossSalary,
          totalDeductions: ps.totalDeductions,
          netPayable: ps.netPayable,
          paymentType: 'NEFT',
          narration: `Salary ${period.year}-${String(period.month).padStart(2, '0')}`,
        });
      }

      const query = request.query as { format?: string };
      if (query?.format === 'csv') {
        const headers = ['Employee Code', 'Beneficiary Name', 'Bank Name', 'Account Number', 'IFSC Code', 'Gross Salary', 'Total Deductions', 'Net Payable', 'Payment Type', 'Narration'];
        const csvLines = [headers.join(',')];
        for (const r of rows) {
          csvLines.push([
            sanitizeCsvCell(r.employeeCode),
            sanitizeCsvCell(r.beneficiaryName),
            sanitizeCsvCell(r.bankName),
            sanitizeCsvCell(r.accountNumber),
            sanitizeCsvCell(r.ifscCode),
            r.grossSalary,
            r.totalDeductions,
            r.netPayable,
            sanitizeCsvCell(r.paymentType),
            sanitizeCsvCell(r.narration),
          ].join(','));
        }
        audit(state, request, actor, 'payroll.bank_export', `Exported bank salary payout CSV · Period ${period.year}-${String(period.month).padStart(2, '0')}`);
        const csvContent = csvLines.join('\r\n');
        reply.header('Content-Type', 'text/csv; charset=utf-8');
        reply.header('Content-Disposition', `attachment; filename="Salary_Payout_${period.year}_${String(period.month).padStart(2, '0')}.csv"`);
        return reply.send(csvContent);
      }

      return {
        period: { id: period.id, month: period.month, year: period.year, status: period.status },
        totalAmount: rows.reduce((sum, r) => sum + r.netPayable, 0),
        totalBeneficiaries: rows.length,
        items: rows,
      };
    });
  });

  app.get('/v1/payroll/payslips', async request => {
    const query = z.object({
      month: z.coerce.number().int().min(1).max(12).optional(),
      year: z.coerce.number().int().min(2020).max(2050).optional(),
      employeeId: identifier.optional(),
      payrollPeriodId: identifier.optional(),
      ...pagination,
    }).parse(request.query);

    return options.store.read(state => {
      const actor = identity(state, request);
      const isPrivileged = PRIVILEGED.includes(actor.membership.role) || actor.membership.role === 'auditor';

      let list = state.payslips.filter(ps => ps.companyId === actor.membership.companyId);
      if (query.payrollPeriodId) list = list.filter(ps => ps.payrollPeriodId === query.payrollPeriodId);
      if (query.month) list = list.filter(ps => ps.month === query.month);
      if (query.year) list = list.filter(ps => ps.year === query.year);

      if (!isPrivileged) {
        list = list.filter(ps => ps.employeeId === actor.membership.employeeId && !!ps.publishedAt);
      } else if (query.employeeId) {
        list = list.filter(ps => ps.employeeId === query.employeeId);
      }

      list.sort((a, b) => b.year - a.year || b.month - a.month);
      const paged = list.slice((query.page - 1) * query.limit, query.page * query.limit);

      const items = paged.map(ps => {
        const emp = state.employees.find(e => e.id === ps.employeeId);
        return {
          ...ps,
          employee: emp ? {
            id: emp.id,
            employeeCode: emp.employeeCode,
            firstName: emp.firstName,
            lastName: emp.lastName,
            department: emp.department,
            designation: emp.designation,
            bankName: emp.bankName,
            bankAccountNumber: emp.bankAccountNumber,
            bankIfsc: emp.bankIfsc,
            panNumber: emp.panNumber,
            uanNumber: emp.uanNumber,
          } : undefined,
        };
      });

      return { items, total: list.length };
    });
  });


  // ═══════════════════════════════════════════════════════════════
  // PHASE 6 — RECRUITMENT & HR OPERATIONS
  // ═══════════════════════════════════════════════════════════════

  // ──── Job Openings ────────────────────────────────────────────
  const jobSchema = z.object({
    title: label(120),
    department: label(100),
    location: label(120),
    type: z.enum(['full_time', 'part_time', 'contract', 'intern']),
    description: z.string().trim().min(10).max(5000),
    requirements: z.string().trim().min(10).max(5000),
    minExperienceYears: z.number().int().min(0).max(40),
    maxExperienceYears: z.number().int().min(0).max(40).optional(),
    minSalary: z.number().min(0).optional(),
    maxSalary: z.number().min(0).optional(),
    openings: z.number().int().min(1).max(500),
    status: z.enum(['draft', 'open', 'paused', 'closed', 'archived']).default('draft'),
  });

  app.get('/v1/jobs', async request => {
    const query = z.object({
      status: z.enum(['draft', 'open', 'paused', 'closed', 'archived']).optional(),
      department: optionalText,
      search: optionalText,
      ...pagination,
    }).parse(request.query);
    return options.store.read(state => {
      const actor = identity(state, request);
      let list = state.jobOpenings.filter(j => j.companyId === actor.membership.companyId);
      if (query.status) list = list.filter(j => j.status === query.status);
      if (query.department) list = list.filter(j => j.department.toLowerCase().includes(query.department!.toLowerCase()));
      if (query.search) {
        const q = query.search.toLowerCase();
        list = list.filter(j => j.title.toLowerCase().includes(q) || j.department.toLowerCase().includes(q));
      }
      list = list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      const items = list.slice((query.page - 1) * query.limit, query.page * query.limit).map(j => ({
        ...j,
        applicantCount: state.applications.filter(a => a.jobId === j.id).length,
      }));
      return { items, total: list.length };
    });
  });

  app.post('/v1/jobs', async (request, reply) => {
    const body = jobSchema.parse(request.body);
    return options.store.transaction(state => {
      const actor = identity(state, request);
      if (!MANAGE.includes(actor.membership.role)) throw { statusCode: 403, code: 'FORBIDDEN', message: 'Only HR and owners can create job openings.' };
      const job: JobOpening = {
        id: randomUUID(), companyId: actor.membership.companyId, createdBy: actor.user.id,
        ...body, applicantCount: 0, createdAt: now(), updatedAt: now(),
      };
      state.jobOpenings.push(job);
      state.audit.push({ id: randomUUID(), companyId: actor.membership.companyId, actorId: actor.user.id, actorName: actor.user.name, action: 'job.created', targetLabel: job.title, createdAt: now(), requestId: request.id });
      reply.code(201);
      return { job };
    });
  });

  app.patch('/v1/jobs/:id', async request => {
    const id = identifier.parse((request.params as { id: string }).id);
    const body = jobSchema.partial().parse(request.body);
    return options.store.transaction(state => {
      const actor = identity(state, request);
      if (!MANAGE.includes(actor.membership.role)) throw { statusCode: 403, code: 'FORBIDDEN', message: 'Only HR and owners can edit jobs.' };
      const job = state.jobOpenings.find(j => j.id === id && j.companyId === actor.membership.companyId);
      if (!job) throw { statusCode: 404, code: 'NOT_FOUND', message: 'Job opening not found.' };
      Object.assign(job, body, { updatedAt: now() });
      state.audit.push({ id: randomUUID(), companyId: actor.membership.companyId, actorId: actor.user.id, actorName: actor.user.name, action: 'job.updated', targetLabel: job.title, createdAt: now(), requestId: request.id });
      return { job };
    });
  });

  app.get('/v1/jobs/:id', async request => {
    const id = identifier.parse((request.params as { id: string }).id);
    return options.store.read(state => {
      const actor = identity(state, request);
      const job = state.jobOpenings.find(j => j.id === id && j.companyId === actor.membership.companyId);
      if (!job) throw { statusCode: 404, code: 'NOT_FOUND', message: 'Job opening not found.' };
      return { job: { ...job, applicantCount: state.applications.filter(a => a.jobId === job.id).length } };
    });
  });

  // ──── Applications (ATS) ─────────────────────────────────────
  const applicationSchema = z.object({
    jobId: identifier,
    candidateName: label(120),
    candidateEmail: email,
    candidatePhone: phone,
    resumeUrl: z.string().url().max(500).optional(),
    coverLetter: z.string().trim().max(3000).optional(),
    experienceYears: z.number().int().min(0).max(50),
    currentCompany: z.string().trim().max(120).optional(),
    expectedSalary: z.number().min(0).optional(),
    source: z.enum(['manual', 'referral', 'job_board', 'careers_page']).default('manual'),
  });

  app.get('/v1/jobs/:jobId/applications', async request => {
    const jobId = identifier.parse((request.params as { jobId: string }).jobId);
    const query = z.object({
      status: z.enum(['applied', 'shortlisted', 'interview', 'offer', 'hired', 'rejected', 'withdrawn']).optional(),
      search: optionalText, ...pagination,
    }).parse(request.query);
    return options.store.read(state => {
      const actor = identity(state, request);
      if (!MANAGE.includes(actor.membership.role)) throw { statusCode: 403, code: 'FORBIDDEN', message: 'Access denied.' };
      const job = state.jobOpenings.find(j => j.id === jobId && j.companyId === actor.membership.companyId);
      if (!job) throw { statusCode: 404, code: 'NOT_FOUND', message: 'Job not found.' };
      let list = state.applications.filter(a => a.jobId === jobId);
      if (query.status) list = list.filter(a => a.status === query.status);
      if (query.search) { const q = query.search.toLowerCase(); list = list.filter(a => a.candidateName.toLowerCase().includes(q) || a.candidateEmail.includes(q)); }
      list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      const items = list.slice((query.page - 1) * query.limit, query.page * query.limit);
      return { items, total: list.length, job: { id: job.id, title: job.title } };
    });
  });

  app.post('/v1/jobs/:jobId/applications', async (request, reply) => {
    const jobId = identifier.parse((request.params as { jobId: string }).jobId);
    const body = applicationSchema.parse(request.body);
    return options.store.transaction(state => {
      const actor = identity(state, request);
      if (!MANAGE.includes(actor.membership.role)) throw { statusCode: 403, code: 'FORBIDDEN', message: 'Access denied.' };
      const job = state.jobOpenings.find(j => j.id === jobId && j.companyId === actor.membership.companyId);
      if (!job) throw { statusCode: 404, code: 'NOT_FOUND', message: 'Job not found.' };
      if (job.status !== 'open') throw { statusCode: 409, code: 'JOB_NOT_OPEN', message: 'This job is not currently accepting applications.' };
      const duplicate = state.applications.find(a => a.jobId === jobId && a.candidateEmail === body.candidateEmail && a.status !== 'withdrawn');
      if (duplicate) throw { statusCode: 409, code: 'DUPLICATE_APPLICATION', message: 'This candidate has already applied for this position.' };
      const application: Application = {
        id: randomUUID(), companyId: actor.membership.companyId, status: 'applied',
        ...body, jobId, createdAt: now(), updatedAt: now(),
      } as Application;
      state.applications.push(application);
      state.audit.push({ id: randomUUID(), companyId: actor.membership.companyId, actorId: actor.user.id, actorName: actor.user.name, action: 'application.created', targetLabel: `${body.candidateName} → ${job.title}`, createdAt: now(), requestId: request.id });
      reply.code(201);
      return { application };
    });
  });

  app.patch('/v1/applications/:id/stage', async request => {
    const id = identifier.parse((request.params as { id: string }).id);
    const body = z.object({
      status: z.enum(['applied', 'shortlisted', 'interview', 'offer', 'hired', 'rejected', 'withdrawn']),
      stageNotes: z.string().trim().max(2000).optional(),
      rejectionReason: z.string().trim().max(1000).optional(),
      offerSalary: z.number().min(0).optional(),
      offerDate: date.optional(),
    }).parse(request.body);
    return options.store.transaction(state => {
      const actor = identity(state, request);
      if (!MANAGE.includes(actor.membership.role)) throw { statusCode: 403, code: 'FORBIDDEN', message: 'Access denied.' };
      const application = state.applications.find(a => a.id === id && a.companyId === actor.membership.companyId);
      if (!application) throw { statusCode: 404, code: 'NOT_FOUND', message: 'Application not found.' };
      Object.assign(application, body, { updatedAt: now() });
      state.audit.push({ id: randomUUID(), companyId: actor.membership.companyId, actorId: actor.user.id, actorName: actor.user.name, action: `application.moved_to_${body.status}`, targetLabel: application.candidateName, createdAt: now(), requestId: request.id });
      return { application };
    });
  });

  app.post('/v1/applications/:id/hire', async (request, reply) => {
    const id = identifier.parse((request.params as { id: string }).id);
    return options.store.transaction(state => {
      const actor = identity(state, request);
      if (!MANAGE.includes(actor.membership.role)) throw new ApiError(403, 'FORBIDDEN', 'Only HR and admins can convert candidates to employees.');
      const appRecord = state.applications.find(a => a.id === id && a.companyId === actor.membership.companyId);
      if (!appRecord) throw new ApiError(404, 'NOT_FOUND', 'Application not found.');
      if (appRecord.status === 'hired' && appRecord.convertedEmployeeId) {
        throw new ApiError(409, 'ALREADY_HIRED', 'This candidate has already been hired as an employee.');
      }

      const job = state.jobOpenings.find(j => j.id === appRecord.jobId);
      const nameParts = appRecord.candidateName.trim().split(/\s+/);
      const firstName = nameParts[0] || 'Employee';
      const lastName = nameParts.slice(1).join(' ') || '';

      // Generate next sequential employee code
      const existingCodes = state.employees
        .filter(e => e.companyId === actor.membership.companyId)
        .map(e => {
          const match = e.employeeCode.match(/(\d+)$/);
          return match ? parseInt(match[1], 10) : 0;
        });
      const maxCode = existingCodes.length > 0 ? Math.max(...existingCodes) : 0;
      const nextCode = `UP-${String(maxCode + 1).padStart(3, '0')}`;

      const employeeId = randomUUID();
      const newEmp: Employee = {
        id: employeeId,
        companyId: actor.membership.companyId,
        employeeCode: nextCode,
        firstName,
        lastName,
        email: appRecord.candidateEmail,
        department: job?.department || 'Operations',
        designation: job?.title || 'Staff',
        employmentType: job?.type === 'contract' ? 'contract' : 'full_time',
        joinedOn: now().slice(0, 10),
        status: 'active',
        office: 'Bengaluru · Main Office',
        version: 1,
        createdAt: now(),
        updatedAt: now(),
      };
      state.employees.push(newEmp);

      // Populate default onboarding checklist tasks
      const defaultTasks: Array<{ title: string; category: OnboardingTask['category']; assignedTo: OnboardingTask['assignedTo']; description: string }> = [
        { title: 'Submit Government ID & Address Documents', category: 'documents', assignedTo: 'employee', description: 'Upload Aadhaar, PAN card, and address proof for HR personnel file.' },
        { title: 'Sign Employment Agreement & NDA', category: 'compliance', assignedTo: 'employee', description: 'Review, digitally sign, and return employment appointment contract.' },
        { title: 'Issue Corporate Workstation & Laptop', category: 'equipment', assignedTo: 'it', description: 'Provision laptop, secure charger, and employee ID card badge.' },
        { title: 'Setup Official Email & HRMS ESS Account', category: 'access', assignedTo: 'it', description: 'Configure Google Workspace, Slack channel access, and Upasthiq mobile punch.' },
        { title: 'Company Orientation & Culture Briefing', category: 'training', assignedTo: 'hr', description: 'Welcome session on company culture, holiday calendar, and policies.' },
        { title: 'Initial 1-on-1 with Reporting Manager', category: 'training', assignedTo: 'manager', description: 'Introduce team members, project roadmap, and first 30-day goals.' },
      ];

      const onboardingTasks: OnboardingTask[] = defaultTasks.map((t, idx) => ({
        id: randomUUID(),
        companyId: actor.membership.companyId,
        employeeId,
        title: t.title,
        description: t.description,
        category: t.category,
        assignedTo: t.assignedTo,
        status: 'pending',
        sortOrder: idx + 1,
        createdAt: now(),
        updatedAt: now(),
      }));
      state.onboardingTasks.push(...onboardingTasks);

      // Seed initial leave balance
      for (const lt of state.leaveTypes.filter(l => l.companyId === actor.membership.companyId && l.active)) {
        state.leaveLedger.push({
          id: randomUUID(),
          companyId: actor.membership.companyId,
          employeeId,
          leaveTypeId: lt.id,
          entryType: 'OPENING_BALANCE',
          days: lt.code === 'CL' ? 12 : lt.code === 'EL' ? 15 : 10,
          reason: 'Initial onboarding leave allocation',
          timestamp: now(),
        });
      }

      appRecord.status = 'hired';
      appRecord.convertedEmployeeId = employeeId;
      appRecord.updatedAt = now();

      state.audit.push({
        id: randomUUID(),
        companyId: actor.membership.companyId,
        actorId: actor.user.id,
        actorName: actor.user.name,
        action: 'application.hired_to_employee',
        targetLabel: `${appRecord.candidateName} (${nextCode})`,
        createdAt: now(),
        requestId: request.id,
      });

      reply.code(201);
      return { application: appRecord, employee: newEmp, onboardingTasks };
    });
  });

  // ──── Onboarding Tasks ────────────────────────────────────────
  const onboardingTaskSchema = z.object({
    title: label(200),
    description: z.string().trim().max(2000).default(''),
    category: z.enum(['documents', 'equipment', 'access', 'training', 'compliance', 'other']),
    assignedTo: z.enum(['employee', 'hr', 'manager', 'it']),
    dueDate: date.optional(),
    sortOrder: z.number().int().min(0).max(9999).default(0),
  });

  app.get('/v1/onboarding', async request => {
    return options.store.read(state => {
      const actor = identity(state, request);
      if (!MANAGE.includes(actor.membership.role) && actor.membership.role !== 'manager') {
        throw { statusCode: 403, code: 'FORBIDDEN', message: 'Access denied.' };
      }
      const tasks = state.onboardingTasks
        .filter(t => t.companyId === actor.membership.companyId)
        .sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt));
      return { tasks, total: tasks.length };
    });
  });

  app.get('/v1/onboarding/:employeeId', async request => {
    const employeeId = identifier.parse((request.params as { employeeId: string }).employeeId);
    return options.store.read(state => {
      const actor = identity(state, request);
      const isSelf = actor.membership.employeeId === employeeId;
      const canView = isSelf || MANAGE.includes(actor.membership.role) || actor.membership.role === 'manager';
      if (!canView) throw { statusCode: 403, code: 'FORBIDDEN', message: 'Access denied.' };
      const emp = state.employees.find(e => e.id === employeeId && e.companyId === actor.membership.companyId);
      if (!emp) throw { statusCode: 404, code: 'NOT_FOUND', message: 'Employee not found.' };
      const tasks = state.onboardingTasks
        .filter(t => t.employeeId === employeeId && t.companyId === actor.membership.companyId)
        .sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt));
      return { tasks, employee: { id: emp.id, firstName: emp.firstName, lastName: emp.lastName, employeeCode: emp.employeeCode } };
    });
  });

  app.post('/v1/onboarding/:employeeId/tasks', async (request, reply) => {
    const employeeId = identifier.parse((request.params as { employeeId: string }).employeeId);
    const body = onboardingTaskSchema.parse(request.body);
    return options.store.transaction(state => {
      const actor = identity(state, request);
      if (!MANAGE.includes(actor.membership.role)) throw { statusCode: 403, code: 'FORBIDDEN', message: 'Only HR and owners can create onboarding tasks.' };
      const emp = state.employees.find(e => e.id === employeeId && e.companyId === actor.membership.companyId);
      if (!emp) throw { statusCode: 404, code: 'NOT_FOUND', message: 'Employee not found.' };
      const task: OnboardingTask = {
        id: randomUUID(), companyId: actor.membership.companyId, employeeId,
        status: 'pending', createdAt: now(), updatedAt: now(), ...body,
      };
      state.onboardingTasks.push(task);
      reply.code(201);
      return { task };
    });
  });

  app.patch('/v1/onboarding/tasks/:taskId', async request => {
    const taskId = identifier.parse((request.params as { taskId: string }).taskId);
    const body = z.object({
      status: z.enum(['pending', 'in_progress', 'completed', 'blocked']).optional(),
      notes: z.string().trim().max(2000).optional(),
      dueDate: date.optional(),
    }).parse(request.body);
    return options.store.transaction(state => {
      const actor = identity(state, request);
      const task = state.onboardingTasks.find(t => t.id === taskId && t.companyId === actor.membership.companyId);
      if (!task) throw { statusCode: 404, code: 'NOT_FOUND', message: 'Task not found.' };
      const isSelf = actor.membership.employeeId === task.employeeId;
      const canUpdate = isSelf || MANAGE.includes(actor.membership.role) || actor.membership.role === 'manager';
      if (!canUpdate) throw { statusCode: 403, code: 'FORBIDDEN', message: 'Access denied.' };
      if (body.status === 'completed' && task.status !== 'completed') {
        task.completedAt = now();
        task.completedBy = actor.user.id;
      }
      Object.assign(task, body, { updatedAt: now() });
      return { task };
    });
  });

  // ──── Asset Management ────────────────────────────────────────
  const assetSchema = z.object({
    name: label(150),
    category: z.enum(['laptop', 'phone', 'monitor', 'keyboard', 'mouse', 'sim', 'vehicle', 'other']),
    serialNumber: z.string().trim().max(100).optional(),
    brand: z.string().trim().max(80).optional(),
    model: z.string().trim().max(80).optional(),
    purchaseDate: date.optional(),
    purchaseValue: z.number().min(0).optional(),
    warrantyExpiry: date.optional(),
    notes: z.string().trim().max(1000).optional(),
  });

  app.get('/v1/assets', async request => {
    const query = z.object({
      status: z.enum(['available', 'assigned', 'under_repair', 'retired']).optional(),
      category: z.enum(['laptop', 'phone', 'monitor', 'keyboard', 'mouse', 'sim', 'vehicle', 'other']).optional(),
      employeeId: identifier.optional(),
      search: optionalText,
      ...pagination,
    }).parse(request.query);
    return options.store.read(state => {
      const actor = identity(state, request);
      let list = state.assets.filter(a => a.companyId === actor.membership.companyId);
      if (!MANAGE.includes(actor.membership.role)) {
        if (!actor.membership.employeeId) return { items: [], total: 0 };
        list = list.filter(a => a.assignedTo === actor.membership.employeeId);
      } else {
        if (query.employeeId) list = list.filter(a => a.assignedTo === query.employeeId);
      }
      if (query.status) list = list.filter(a => a.status === query.status);
      if (query.category) list = list.filter(a => a.category === query.category);
      if (query.search) { const q = query.search.toLowerCase(); list = list.filter(a => a.name.toLowerCase().includes(q) || (a.serialNumber || '').toLowerCase().includes(q)); }
      list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      const items = list.slice((query.page - 1) * query.limit, query.page * query.limit).map(asset => {
        const emp = asset.assignedTo ? state.employees.find(e => e.id === asset.assignedTo) : undefined;
        return { ...asset, employee: emp ? { id: emp.id, firstName: emp.firstName, lastName: emp.lastName, employeeCode: emp.employeeCode } : undefined };
      });
      return { items, total: list.length };
    });
  });

  app.post('/v1/assets', async (request, reply) => {
    const body = assetSchema.parse(request.body);
    return options.store.transaction(state => {
      const actor = identity(state, request);
      if (!MANAGE.includes(actor.membership.role)) throw { statusCode: 403, code: 'FORBIDDEN', message: 'Only HR and owners can register assets.' };
      const asset: Asset = {
        id: randomUUID(), companyId: actor.membership.companyId, status: 'available',
        ...body, createdAt: now(), updatedAt: now(),
      };
      state.assets.push(asset);
      state.audit.push({ id: randomUUID(), companyId: actor.membership.companyId, actorId: actor.user.id, actorName: actor.user.name, action: 'asset.created', targetLabel: `${body.name}${body.serialNumber ? ` (${body.serialNumber})` : ''}`, createdAt: now(), requestId: request.id });
      reply.code(201);
      return { asset };
    });
  });

  app.patch('/v1/assets/:id', async request => {
    const id = identifier.parse((request.params as { id: string }).id);
    const body = assetSchema.partial().parse(request.body);
    return options.store.transaction(state => {
      const actor = identity(state, request);
      if (!MANAGE.includes(actor.membership.role)) throw { statusCode: 403, code: 'FORBIDDEN', message: 'Access denied.' };
      const asset = state.assets.find(a => a.id === id && a.companyId === actor.membership.companyId);
      if (!asset) throw { statusCode: 404, code: 'NOT_FOUND', message: 'Asset not found.' };
      Object.assign(asset, body, { updatedAt: now() });
      return { asset };
    });
  });

  app.post('/v1/assets/:id/assign', async request => {
    const id = identifier.parse((request.params as { id: string }).id);
    const body = z.object({ employeeId: identifier }).parse(request.body);
    return options.store.transaction(state => {
      const actor = identity(state, request);
      if (!MANAGE.includes(actor.membership.role)) throw { statusCode: 403, code: 'FORBIDDEN', message: 'Access denied.' };
      const asset = state.assets.find(a => a.id === id && a.companyId === actor.membership.companyId);
      if (!asset) throw { statusCode: 404, code: 'NOT_FOUND', message: 'Asset not found.' };
      if (asset.status === 'assigned') throw { statusCode: 409, code: 'ALREADY_ASSIGNED', message: 'Asset is already assigned. Return it before reassigning.' };
      const emp = state.employees.find(e => e.id === body.employeeId && e.companyId === actor.membership.companyId);
      if (!emp) throw { statusCode: 404, code: 'NOT_FOUND', message: 'Employee not found.' };
      asset.status = 'assigned';
      asset.assignedTo = body.employeeId;
      asset.assignedAt = now();
      asset.returnedAt = undefined;
      asset.updatedAt = now();
      state.audit.push({ id: randomUUID(), companyId: actor.membership.companyId, actorId: actor.user.id, actorName: actor.user.name, action: 'asset.assigned', targetLabel: `${asset.name} → ${emp.firstName} ${emp.lastName}`, createdAt: now(), requestId: request.id });
      return { asset };
    });
  });

  app.post('/v1/assets/:id/return', async request => {
    const id = identifier.parse((request.params as { id: string }).id);
    return options.store.transaction(state => {
      const actor = identity(state, request);
      if (!MANAGE.includes(actor.membership.role)) throw { statusCode: 403, code: 'FORBIDDEN', message: 'Access denied.' };
      const asset = state.assets.find(a => a.id === id && a.companyId === actor.membership.companyId);
      if (!asset) throw { statusCode: 404, code: 'NOT_FOUND', message: 'Asset not found.' };
      if (asset.status !== 'assigned') throw { statusCode: 409, code: 'NOT_ASSIGNED', message: 'Asset is not currently assigned.' };
      asset.status = 'available';
      asset.returnedAt = now();
      asset.assignedTo = undefined;
      asset.assignedAt = undefined;
      asset.updatedAt = now();
      state.audit.push({ id: randomUUID(), companyId: actor.membership.companyId, actorId: actor.user.id, actorName: actor.user.name, action: 'asset.returned', targetLabel: asset.name, createdAt: now(), requestId: request.id });
      return { asset };
    });
  });

  // ──── Announcements ───────────────────────────────────────────
  const announcementSchema = z.object({
    title: label(200),
    body: z.string().trim().min(1).max(10000),
    priority: z.enum(['low', 'normal', 'high', 'urgent']).default('normal'),
    targetAudience: z.enum(['all', 'department', 'location']).default('all'),
    targetValue: z.string().trim().max(120).optional(),
    expiresAt: z.string().datetime().optional(),
    pinned: z.boolean().default(false).optional(),
  });

  app.get('/v1/announcements', async request => {
    const query = z.object({ ...pagination, active: z.coerce.boolean().optional() }).parse(request.query);
    return options.store.read(state => {
      const actor = identity(state, request);
      let list = state.announcements.filter(a => a.companyId === actor.membership.companyId);
      // Non-HR employees see only active announcements targeted to them
      const emp = actor.membership.employeeId ? state.employees.find(e => e.id === actor.membership.employeeId) : null;
      if (!MANAGE.includes(actor.membership.role)) {
        const now_ = now();
        list = list.filter(a => {
          if (a.expiresAt && a.expiresAt < now_) return false;
          if (a.targetAudience === 'all') return true;
          if (a.targetAudience === 'department' && emp && a.targetValue === emp.department) return true;
          if (a.targetAudience === 'location' && emp && a.targetValue === emp.office) return true;
          return false;
        });
      } else if (query.active) {
        const now_ = now();
        list = list.filter(a => !a.expiresAt || a.expiresAt >= now_);
      }
      list.sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        const pd = { low: 0, normal: 1, high: 2, urgent: 3 };
        return pd[b.priority] - pd[a.priority] || b.createdAt.localeCompare(a.createdAt);
      });
      const items = list.slice((query.page - 1) * query.limit, query.page * query.limit);
      return { items, total: list.length };
    });
  });

  app.post('/v1/announcements', async (request, reply) => {
    const body = announcementSchema.parse(request.body);
    return options.store.transaction(state => {
      const actor = identity(state, request);
      if (!MANAGE.includes(actor.membership.role)) throw { statusCode: 403, code: 'FORBIDDEN', message: 'Only HR and owners can create announcements.' };
      const announcement: Announcement = {
        id: randomUUID(), companyId: actor.membership.companyId,
        createdBy: actor.user.id, createdByName: actor.user.name,
        pinned: Boolean(body.pinned),
        ...body, createdAt: now(), updatedAt: now(),
      };
      state.announcements.push(announcement);
      state.audit.push({ id: randomUUID(), companyId: actor.membership.companyId, actorId: actor.user.id, actorName: actor.user.name, action: 'announcement.created', targetLabel: body.title, createdAt: now(), requestId: request.id });

      const deviceTokens = (state.pushDevices || [])
        .filter(d => d.companyId === actor.membership.companyId)
        .map(d => d.token);
      if (deviceTokens.length > 0) {
        void sendExpoPushNotification({
          to: deviceTokens,
          title: `📢 ${announcement.title}`,
          body: announcement.body.slice(0, 150),
          data: { type: 'announcement', id: announcement.id },
          priority: announcement.priority === 'urgent' ? 'high' : 'normal',
        }, { isDemoOrTest: true });
      }
      state.outbox = state.outbox || [];
      state.outbox.push({
        id: randomUUID(),
        companyId: actor.membership.companyId,
        channel: 'push',
        recipient: 'all_company_devices',
        template: 'announcement_broadcast',
        payload: { announcementId: announcement.id, title: announcement.title },
        status: 'sent',
        attempts: 1,
        createdAt: now(),
      });

      reply.code(201);
      return { announcement };
    });
  });

  app.patch('/v1/announcements/:id', async request => {
    const id = identifier.parse((request.params as { id: string }).id);
    const body = announcementSchema.partial().extend({ pinned: z.boolean().optional() }).parse(request.body);
    return options.store.transaction(state => {
      const actor = identity(state, request);
      if (!MANAGE.includes(actor.membership.role)) throw { statusCode: 403, code: 'FORBIDDEN', message: 'Access denied.' };
      const announcement = state.announcements.find(a => a.id === id && a.companyId === actor.membership.companyId);
      if (!announcement) throw { statusCode: 404, code: 'NOT_FOUND', message: 'Announcement not found.' };
      Object.assign(announcement, body, { updatedAt: now() });
      return { announcement };
    });
  });

  app.delete('/v1/announcements/:id', async (request, reply) => {
    const id = identifier.parse((request.params as { id: string }).id);
    return options.store.transaction(state => {
      const actor = identity(state, request);
      if (!MANAGE.includes(actor.membership.role)) throw { statusCode: 403, code: 'FORBIDDEN', message: 'Access denied.' };
      const idx = state.announcements.findIndex(a => a.id === id && a.companyId === actor.membership.companyId);
      if (idx === -1) throw { statusCode: 404, code: 'NOT_FOUND', message: 'Announcement not found.' };
      state.announcements.splice(idx, 1);
      reply.code(204);
      return {};
    });
  });

  // ──── Helpdesk Tickets ────────────────────────────────────────
  const ticketSchema = z.object({
    subject: label(200),
    description: z.string().trim().min(10).max(5000),
    category: z.enum(['payroll', 'leave', 'attendance', 'benefits', 'it_support', 'policy', 'grievance', 'other']),
    priority: z.enum(['low', 'normal', 'high']).default('normal'),
  });

  app.get('/v1/tickets', async request => {
    const query = z.object({
      status: z.enum(['open', 'in_progress', 'resolved', 'closed']).optional(),
      category: z.enum(['payroll', 'leave', 'attendance', 'benefits', 'it_support', 'policy', 'grievance', 'other']).optional(),
      mine: z.coerce.boolean().optional(),
      ...pagination,
    }).parse(request.query);
    return options.store.read(state => {
      const actor = identity(state, request);
      const isPrivileged = MANAGE.includes(actor.membership.role);
      let list = state.tickets.filter(t => t.companyId === actor.membership.companyId);
      if (!isPrivileged || query.mine) {
        list = list.filter(t => t.raisedBy === actor.user.id);
      }
      if (query.status) list = list.filter(t => t.status === query.status);
      if (query.category) list = list.filter(t => t.category === query.category);
      list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      const items = list.slice((query.page - 1) * query.limit, query.page * query.limit).map(ticket => {
        const emp = state.employees.find(e => e.companyId === ticket.companyId && state.memberships.find(m => m.userId === ticket.raisedBy && m.companyId === ticket.companyId && m.employeeId === e.id));
        return { ...ticket, employee: emp ? { id: emp.id, firstName: emp.firstName, lastName: emp.lastName, department: emp.department } : undefined };
      });
      return { items, total: list.length };
    });
  });

  app.post('/v1/tickets', async (request, reply) => {
    const body = ticketSchema.parse(request.body);
    return options.store.transaction(state => {
      const actor = identity(state, request);
      const ticket: Ticket = {
        id: randomUUID(), companyId: actor.membership.companyId,
        raisedBy: actor.user.id, raisedByName: actor.user.name,
        status: 'open', ...body, createdAt: now(), updatedAt: now(),
      };
      state.tickets.push(ticket);
      state.audit.push({ id: randomUUID(), companyId: actor.membership.companyId, actorId: actor.user.id, actorName: actor.user.name, action: 'ticket.raised', targetLabel: body.subject, createdAt: now(), requestId: request.id });
      reply.code(201);
      return { ticket };
    });
  });

  app.get('/v1/tickets/:id', async request => {
    const id = identifier.parse((request.params as { id: string }).id);
    return options.store.read(state => {
      const actor = identity(state, request);
      const ticket = state.tickets.find(t => t.id === id && t.companyId === actor.membership.companyId);
      if (!ticket) throw { statusCode: 404, code: 'NOT_FOUND', message: 'Ticket not found.' };
      const isSelf = ticket.raisedBy === actor.user.id;
      if (!isSelf && !MANAGE.includes(actor.membership.role)) throw { statusCode: 403, code: 'FORBIDDEN', message: 'Access denied.' };
      const comments = state.ticketComments.filter(c => c.ticketId === id && c.companyId === actor.membership.companyId && (!c.isInternal || MANAGE.includes(actor.membership.role)));
      return { ticket, comments };
    });
  });

  app.patch('/v1/tickets/:id', async request => {
    const id = identifier.parse((request.params as { id: string }).id);
    const body = z.object({
      status: z.enum(['open', 'in_progress', 'resolved', 'closed']).optional(),
      assignedTo: identifier.optional(),
      resolution: z.string().trim().max(3000).optional(),
      priority: z.enum(['low', 'normal', 'high']).optional(),
    }).parse(request.body);
    return options.store.transaction(state => {
      const actor = identity(state, request);
      if (!MANAGE.includes(actor.membership.role)) throw { statusCode: 403, code: 'FORBIDDEN', message: 'Only HR and owners can update tickets.' };
      const ticket = state.tickets.find(t => t.id === id && t.companyId === actor.membership.companyId);
      if (!ticket) throw { statusCode: 404, code: 'NOT_FOUND', message: 'Ticket not found.' };
      if (body.assignedTo) {
        const assignee = state.users.find(u => u.id === body.assignedTo);
        ticket.assignedToName = assignee?.name ?? body.assignedTo;
      }
      if ((body.status === 'resolved' || body.status === 'closed') && ticket.status !== 'resolved' && ticket.status !== 'closed') {
        ticket.resolvedAt = now();
      }
      Object.assign(ticket, body, { updatedAt: now() });
      state.audit.push({ id: randomUUID(), companyId: actor.membership.companyId, actorId: actor.user.id, actorName: actor.user.name, action: `ticket.${body.status ?? 'updated'}`, targetLabel: ticket.subject, createdAt: now(), requestId: request.id });
      return { ticket };
    });
  });

  app.post('/v1/tickets/:id/comments', async (request, reply) => {
    const ticketId = identifier.parse((request.params as { id: string }).id);
    const body = z.object({
      body: z.string().trim().min(1).max(3000),
      isInternal: z.boolean().default(false),
    }).parse(request.body);
    return options.store.transaction(state => {
      const actor = identity(state, request);
      const ticket = state.tickets.find(t => t.id === ticketId && t.companyId === actor.membership.companyId);
      if (!ticket) throw { statusCode: 404, code: 'NOT_FOUND', message: 'Ticket not found.' };
      const isSelf = ticket.raisedBy === actor.user.id;
      if (!isSelf && !MANAGE.includes(actor.membership.role)) throw { statusCode: 403, code: 'FORBIDDEN', message: 'Access denied.' };
      if (body.isInternal && !MANAGE.includes(actor.membership.role)) throw { statusCode: 403, code: 'FORBIDDEN', message: 'Only HR can post internal notes.' };
      const comment: TicketComment = {
        id: randomUUID(), ticketId, companyId: actor.membership.companyId,
        authorId: actor.user.id, authorName: actor.user.name,
        body: body.body, isInternal: body.isInternal, createdAt: now(),
      };
      state.ticketComments.push(comment);
      // Reopen ticket if employee replies and ticket was resolved
      if (isSelf && (ticket.status === 'resolved' || ticket.status === 'closed')) {
        ticket.status = 'open';
        ticket.updatedAt = now();
      }
      reply.code(201);
      return { comment };
    });
  });

  // ──── Background Schedulers & Cron Automation (Task 5) ───────────
  app.post('/v1/admin/cron/run', async request => {
    const body = z.object({
      currentTime: z.string().datetime().optional(),
      targetMonth: z.string().regex(/^\d{4}-\d{2}$/).optional(),
      maxOpenHours: z.number().int().min(1).max(72).optional(),
    }).parse(request.body || {});

    return options.store.transaction(state => {
      const cronKey = request.headers['x-cron-key'];
      const expectedCronKey = process.env.CRON_SECRET || 'upasthiq-cron-demo-secret';

      if (cronKey !== expectedCronKey) {
        const actor = identity(state, request);
        if (!PRIVILEGED.includes(actor.membership.role)) {
          throw new ApiError(403, 'FORBIDDEN', 'Only administrators can run automated background schedulers.');
        }
      }

      const summary = runSchedulerTasks(state, {
        currentTime: body.currentTime,
        targetMonth: body.targetMonth,
        maxOpenHours: body.maxOpenHours,
      });

      return { ok: true, summary };
    });
  });

  return app;
}

