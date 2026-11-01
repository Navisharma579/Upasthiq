export type Role = 'owner' | 'hr' | 'manager' | 'employee' | 'auditor';
export interface TaxDeclaration {
  id: string; companyId: string; employeeId: string; financialYear: string; regime: 'new' | 'old';
  grossAnnualSalary: number; epfContribution: number; ppf: number; elss: number; lifeInsurance: number;
  homeLoanPrincipal: number; tuitionFees: number; mediclaimSelf: number; mediclaimParents: number;
  parentsSenior: boolean; nps: number; homeLoanInterest: number; monthlyRent: number; isMetro: boolean;
  landlordPan: string; educationLoanInterest: number; version: number; updatedAt: string;
}
export type EmployeeStatus = 'invited' | 'active' | 'on_leave' | 'suspended' | 'exited';
export type EmploymentType = 'full_time' | 'part_time' | 'contract' | 'intern';
export type SubscriptionStatus = 'trial' | 'active' | 'past_due' | 'suspended' | 'cancelled';
export interface CompanySubscription {
  status: SubscriptionStatus;
  planId: 'starter' | 'professional' | 'enterprise';
  trialEndsAt?: string;
  currentPeriodEnd?: string;
  maxEmployees: number;
  features: string[];
}
export interface Company { id: string; name: string; timezone: string; currency: string; subscription?: CompanySubscription; }
export interface BulkEmployeeRow {
  employeeCode: string;
  firstName: string;
  lastName: string;
  email: string;
  department?: string;
  designation?: string;
  employmentType?: EmploymentType;
  joinedOn?: string;
  status?: EmployeeStatus;
  office?: string;
}
export interface BulkImportError {
  row: number;
  employeeCode?: string;
  field: string;
  message: string;
}
export interface BulkImportResult {
  dryRun: boolean;
  totalRows: number;
  acceptedCount: number;
  rejectedCount: number;
  errors: BulkImportError[];
  createdEmployees?: Employee[];
}
export interface User { id: string; name: string; email: string; role: Role; employeeId?: string; mfaEnabled: boolean; }
export interface Session { user: User; company: Company; csrfToken: string; expiresAt: string; token?: string; mfaRequired?: boolean; }
export interface EmployeeInput {
  employeeCode: string; firstName: string; lastName: string; email: string;
  department: string; designation: string; employmentType: EmploymentType;
  joinedOn: string; status: EmployeeStatus; office: string; managerId?: string;
  shiftId?: string;
  phone?: string;
  address?: string;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  bankAccountNumber?: string;
  bankIfsc?: string;
  bankName?: string;
  panNumber?: string;
  uanNumber?: string;
  monthlySalary?: number;
  role?: Role;
  password?: string;
}

export interface Employee extends EmployeeInput { id: string; companyId: string; version: number; createdAt: string; updatedAt: string; hasAccount?: boolean; invitationPending?: boolean; }
export interface AuditEvent { id: string; action: string; actorName: string; targetLabel: string; createdAt: string; requestId: string; }
export interface Dashboard {
  totalEmployees: number; activeEmployees: number; departments: number; pendingInvitations: number;
  recentEmployees: Employee[]; departmentCounts: { name: string; count: number }[];
  recentActivity: AuditEvent[];
}
export interface Invitation { id: string; employeeId: string; email: string; role?: Role; status: 'pending' | 'accepted' | 'revoked'; expiresAt: string; activationUrl?: string; previewUrl?: string; }
export interface ApiErrorBody { code: string; message: string; details?: Record<string, string>; requestId: string; }

export interface OfficeLocationInput {
  name: string;
  branch?: string;
  address: string;
  latitude: number;
  longitude: number;
  radiusMeters: number;
  allowedModes?: WorkMode[];
  active?: boolean;
}
export interface OfficeLocation extends OfficeLocationInput { id: string; companyId: string; active: boolean; createdAt: string; updatedAt: string; }

export type ShiftType = 'fixed' | 'flexible' | 'rotational';
export interface ShiftInput { name: string; code: string; type: ShiftType; startTime: string; endTime: string; graceMinutes: number; halfDayMinutes: number; fullDayMinutes: number; isOvernight: boolean; active?: boolean; }
export interface Shift extends ShiftInput { id: string; companyId: string; active: boolean; createdAt: string; updatedAt: string; }

export type WorkMode = 'office' | 'remote' | 'field';
export interface AttendancePolicy {
  id: string;
  companyId: string;
  name: string;
  allowedModes: WorkMode[];
  geofenceEnforced: boolean;
  selfieRequired: boolean;
  overtimeEnabled: boolean;
  cutoffDay: number;
  maxAccuracyMeters?: number;
  maxStaleSeconds?: number;
  paidBreakMinutes?: number;
  maxPastDaysAllowed?: number;
  maxMonthlyRegularizations?: number;
  version?: number;
  active: boolean;
}

export type PunchType = 'punch_in' | 'punch_out' | 'break_start' | 'break_end';
export type BreakType = 'lunch' | 'tea' | 'custom';
export type GeofenceVerificationResult = 'VERIFIED_INSIDE' | 'VERIFIED_OUTSIDE' | 'LOW_ACCURACY' | 'STALE_LOCATION' | 'LOCATION_UNAVAILABLE' | 'EXCEPTION_REQUIRED' | 'REMOTE_APPROVED' | 'FIELD_APPROVED';
export type VerificationMethod = 'GPS' | 'MANUAL_OVERRIDE' | 'SYSTEM' | 'OFFLINE_RECONCILIATION';

export interface PunchLocation {
  latitude: number;
  longitude: number;
  accuracyMeters?: number;
  distanceMeters?: number;
  insideGeofence?: boolean;
  officeLocationId?: string;
  gpsTimestamp?: string;
  verificationResult?: GeofenceVerificationResult;
  verificationMethod?: VerificationMethod;
  address?: string;
}

export interface PunchEvent {
  id: string;
  companyId: string;
  employeeId: string;
  workSessionId?: string;
  shiftId?: string;
  type: PunchType;
  breakType?: BreakType;
  isPaidBreak?: boolean;
  timestamp: string;
  deviceTimestamp?: string;
  gpsTimestamp?: string;
  timezone?: string;
  workMode?: WorkMode;
  source?: 'WEB' | 'ANDROID' | 'IOS' | 'KIOSK' | 'SYSTEM' | 'BIOMETRIC';
  status?: 'CONFIRMED' | 'PENDING_SYNC' | 'REJECTED' | 'FLAGGED_REVIEW';
  policyVersion?: number;
  location?: PunchLocation;
  client: 'web' | 'mobile';
  deviceId?: string;
  idempotencyKey?: string;
  receiptToken: string;
  isOfflineSync?: boolean;
  selfieImage?: string;
}

export interface WorkSession {
  id: string;
  companyId: string;
  employeeId: string;
  date: string;
  shiftId?: string;
  workMode: WorkMode;
  punchInEventId: string;
  punchOutEventId?: string;
  inTime: string;
  outTime?: string;
  inLocation?: PunchLocation;
  outLocation?: PunchLocation;
  totalElapsedSeconds: number;
  paidBreakSeconds: number;
  unpaidBreakSeconds: number;
  payableMinutes: number;
  status: 'active' | 'completed';
  createdAt: string;
  updatedAt: string;
}

export interface BreakSession {
  id: string;
  companyId: string;
  employeeId: string;
  workSessionId: string;
  breakType: BreakType;
  isPaid: boolean;
  startTime: string;
  endTime?: string;
  durationSeconds: number;
  startEventId: string;
  endEventId?: string;
  status: 'active' | 'completed';
}

export type AttendanceState = 'idle' | 'clocked_in' | 'on_break' | 'clocked_out';
export interface AttendanceLiveState {
  state: AttendanceState;
  currentShift?: Shift;
  activeWorkSession?: WorkSession;
  activeBreakSession?: BreakSession;
  lastPunch?: PunchEvent;
  sessionStart?: string;
  breakStart?: string;
  totalWorkedSeconds: number;
  totalBreakSeconds: number;
  todayPunches: PunchEvent[];
}

export type AttendanceDayStatus = 'present' | 'late' | 'half_day' | 'absent' | 'on_leave';
export interface DailyAttendance {
  id: string; companyId: string; employeeId: string; date: string;
  shiftId?: string; firstPunchIn?: string; lastPunchOut?: string;
  firstPunchInLocation?: PunchLocation; lastPunchOutLocation?: PunchLocation;
  totalWorkMinutes: number; payableMinutes: number; breakMinutes: number;
  status: AttendanceDayStatus; overtimeMinutes: number;
  lockStatus?: 'open' | 'locked';
}

export interface OfflinePunchInput {
  eventId: string;
  type: PunchType;
  breakType?: BreakType;
  deviceTimestamp: string;
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  deviceId?: string;
  clientSignature?: string;
  workMode?: WorkMode;
}

export interface OfflineSyncResult {
  eventId: string;
  status: 'CONFIRMED' | 'REJECTED' | 'REVIEW_REQUIRED';
  reason?: string;
  receiptToken?: string;
  timestamp?: string;
}

export interface OfflineSyncResponse {
  results: OfflineSyncResult[];
  summary: {
    total: number;
    confirmed: number;
    rejected: number;
    reviewRequired: number;
  };
}

export type RegularizationType = 'missed_punch_in' | 'missed_punch_out' | 'geofence_exception' | 'on_duty';
export type RegularizationStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';

export interface AttendanceRegularizationInput {
  date: string;
  type: RegularizationType;
  requestedIn?: string;
  requestedOut?: string;
  reason: string;
  attachmentUrl?: string;
}

export interface AttendanceRegularization extends AttendanceRegularizationInput {
  id: string;
  companyId: string;
  employeeId: string;
  status: RegularizationStatus;
  approverId?: string;
  decisionReason?: string;
  decisionTimestamp?: string;
  createdAt: string;
  updatedAt: string;
  employee?: {
    id: string;
    employeeCode: string;
    firstName: string;
    lastName: string;
    department: string;
  };
}

export interface RegularizationDecisionInput {
  decision: 'approve' | 'reject';
  reason?: string;
}

export interface BulkRegularizationDecisionInput {
  ids: string[];
  decision: 'approve' | 'reject';
  reason?: string;
}

export interface RegularizationQuota {
  usedThisMonth: number;
  maxAllowedPerMonth: number;
  remainingThisMonth: number;
  maxDaysWindow: number;
}

export interface LeaveType {
  id: string;
  companyId: string;
  name: string;
  code: string;
  annualQuota: number;
  carryForwardLimit: number;
  sandwichRule: boolean;
  encashable: boolean;
  active: boolean;
}

export type LeaveLedgerEntryType =
  | 'OPENING_BALANCE'
  | 'ACCRUAL'
  | 'CARRY_FORWARD'
  | 'ADJUSTMENT'
  | 'RESERVATION'
  | 'CONSUMPTION'
  | 'CANCELLATION'
  | 'EXPIRY';

export interface LeaveLedgerEntry {
  id: string;
  companyId: string;
  employeeId: string;
  leaveTypeId: string;
  entryType: LeaveLedgerEntryType;
  days: number;
  referenceId?: string;
  reason?: string;
  timestamp: string;
}

export type LeaveRequestStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';

export interface LeaveRequestInput {
  leaveTypeId: string;
  startDate: string;
  endDate: string;
  reason: string;
  dayType?: 'full' | 'first_half' | 'second_half';
}

export interface LeaveRequest extends LeaveRequestInput {
  id: string;
  companyId: string;
  employeeId: string;
  requestedDays: number;
  status: LeaveRequestStatus;
  approverId?: string;
  decisionReason?: string;
  decisionTimestamp?: string;
  createdAt: string;
  updatedAt: string;
  employee?: {
    id: string;
    employeeCode: string;
    firstName: string;
    lastName: string;
    department: string;
    designation?: string;
  };
  leaveType?: {
    name: string;
    code: string;
  };
}

export interface LeaveBalanceSummary {
  leaveTypeId: string;
  name: string;
  code: string;
  annualQuota: number;
  accrued: number;
  consumed: number;
  reserved: number;
  available: number;
}

export interface LeaveRosterItem {
  employee: {
    id: string;
    employeeCode: string;
    firstName: string;
    lastName: string;
    department: string;
    designation?: string;
  };
  balances: LeaveBalanceSummary[];
}

export type PayrollStatus = 'draft' | 'calculating' | 'review' | 'approved' | 'finalized' | 'published' | 'paid';

export interface PayrollPeriod {
  id: string;
  companyId: string;
  month: number;
  year: number;
  startDate: string;
  endDate: string;
  status: PayrollStatus;
  totalGross: number;
  totalNet: number;
  totalPayableDays: number;
  totalEmployees?: number;
  totalDeductions?: number;
  totalPf?: number;
  totalEsi?: number;
  totalPt?: number;
  totalTds?: number;
  approvedAt?: string;
  approvedBy?: string;
  finalizedAt?: string;
  finalizedBy?: string;
  disbursedAt?: string;
}

export interface Payslip {
  id: string;
  companyId: string;
  employeeId: string;
  payrollPeriodId: string;
  month: number;
  year: number;
  calendarDays: number;
  payableDays: number;
  lopDays: number;
  overtimeMinutes: number;
  basicSalary: number;
  hra: number;
  specialAllowance: number;
  grossSalary: number;
  pfDeduction: number;
  taxDeduction: number;
  totalDeductions: number;
  netPayable: number;
  esiDeduction?: number;
  ptDeduction?: number;
  tdsDeduction?: number;
  loanRecovery?: number;
  advanceRecovery?: number;
  otherDeductions?: number;
  bonus?: number;
  incentive?: number;
  arrears?: number;
  employerPf?: number;
  employerEsi?: number;
  paymentStatus?: 'pending' | 'submitted' | 'processed' | 'failed';
  paymentReference?: string;
  disbursedAt?: string;
  componentBreakdown?: Array<{ name: string; category: 'earning' | 'deduction' | 'statutory' | 'employer'; amount: number }>;
  publishedAt?: string;
  employee?: Partial<Employee>;
}

export interface SalaryAdvance {
  id: string;
  companyId: string;
  employeeId: string;
  amount: number;
  disbursedAt: string;
  reason: string;
  recoveryMonth: number;
  recoveryYear: number;
  recoveredAmount: number;
  status: 'pending' | 'approved' | 'active' | 'recovered' | 'cancelled';
  createdAt: string;
  updatedAt: string;
}

export interface LoanAccount {
  id: string;
  companyId: string;
  employeeId: string;
  principal: number;
  emiAmount: number;
  tenureMonths: number;
  disbursedAt: string;
  reason: string;
  recoveredAmount: number;
  remainingBalance: number;
  status: 'active' | 'closed' | 'cancelled';
  createdAt: string;
  updatedAt: string;
}

export interface PayrollComponentAdjustment {
  id: string;
  companyId: string;
  employeeId: string;
  month: number;
  year: number;
  type: 'bonus' | 'incentive' | 'arrear' | 'recovery';
  amount: number;
  reason: string;
  createdAt: string;
}

export interface CompanyPayrollSettings {
  id: string;
  companyId: string;
  epfWageCeiling: number; // ₹25,000 statutory ceiling effective Sep 2026, or ₹15,000 legacy
  epfEnabled: boolean;
  esiWageCeiling: number; // ₹21,000
  esiEnabled: boolean;
  ptState: string; // 'Karnataka' | 'Maharashtra' | 'Delhi' | 'Tamil Nadu' | 'West Bengal' | 'Other'
  ptEnabled: boolean;
  taxRegimeDefault: 'new' | 'old';
  updatedAt: string;
}

export interface ComplianceSummary {
  period: { month: number; year: number; id: string };
  epf: {
    totalEmployees: number;
    totalWages: number;
    employeeShare: number;
    employerEpf: number;
    employerEps: number;
    edliAdmin: number;
    totalChallan: number;
  };
  esi: {
    totalEligibleEmployees: number;
    totalGrossWages: number;
    employeeShare: number;
    employerShare: number;
    totalChallan: number;
  };
  pt: {
    totalEmployees: number;
    totalDeducted: number;
    state: string;
  };
  tds: {
    totalEmployeesDeducted: number;
    totalTaxDeducted: number;
    section: string;
  };
}

export interface NotificationOutboxRecord {
  id: string;
  companyId: string;
  channel: 'email' | 'push' | 'in_app';
  recipient: string;
  template: string;
  payload: Record<string, unknown>;
  status: 'pending' | 'sent' | 'failed';
  attempts: number;
  createdAt: string;
}

export interface PushDevice {
  id: string;
  userId: string;
  companyId: string;
  token: string;
  platform: 'android' | 'ios' | 'web';
  updatedAt: string;
}

export interface InAppNotification {
  id: string;
  companyId: string;
  userId: string;
  title: string;
  body: string;
  type: 'leave' | 'attendance' | 'announcement' | 'payroll' | 'general';
  read: boolean;
  data?: Record<string, unknown>;
  createdAt: string;
}

// ─── Phase 6: Recruitment & HR Operations ────────────────────────────────────

export type JobStatus = 'draft' | 'open' | 'paused' | 'closed' | 'archived';
export type JobType = 'full_time' | 'part_time' | 'contract' | 'intern';
export interface JobOpeningInput {
  title: string;
  department: string;
  location: string;
  type: JobType;
  description: string;
  requirements: string;
  minExperienceYears: number;
  maxExperienceYears?: number;
  minSalary?: number;
  maxSalary?: number;
  openings: number;
  status: JobStatus;
}
export interface JobOpening extends JobOpeningInput {
  id: string;
  companyId: string;
  createdBy: string;
  applicantCount: number;
  createdAt: string;
  updatedAt: string;
}

export type ApplicationStatus = 'applied' | 'shortlisted' | 'interview' | 'offer' | 'hired' | 'rejected' | 'withdrawn';
export interface ApplicationInput {
  jobId: string;
  candidateName: string;
  candidateEmail: string;
  candidatePhone?: string;
  resumeUrl?: string;
  coverLetter?: string;
  experienceYears: number;
  currentCompany?: string;
  expectedSalary?: number;
  source: 'manual' | 'referral' | 'job_board' | 'careers_page';
}
export interface Application extends ApplicationInput {
  id: string;
  companyId: string;
  status: ApplicationStatus;
  stageNotes?: string;
  assignedTo?: string;
  rejectionReason?: string;
  offerDate?: string;
  offerSalary?: number;
  convertedEmployeeId?: string;
  createdAt: string;
  updatedAt: string;
  job?: { title: string; department: string };
}

export type OnboardingTaskStatus = 'pending' | 'in_progress' | 'completed' | 'blocked';
export interface OnboardingTask {
  id: string;
  companyId: string;
  employeeId: string;
  title: string;
  description: string;
  category: 'documents' | 'equipment' | 'access' | 'training' | 'compliance' | 'other';
  assignedTo: 'employee' | 'hr' | 'manager' | 'it';
  dueDate?: string;
  status: OnboardingTaskStatus;
  completedAt?: string;
  completedBy?: string;
  notes?: string;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export type AssetStatus = 'available' | 'assigned' | 'under_repair' | 'retired';
export interface AssetInput {
  name: string;
  category: 'laptop' | 'phone' | 'monitor' | 'keyboard' | 'mouse' | 'sim' | 'vehicle' | 'other';
  serialNumber?: string;
  brand?: string;
  model?: string;
  purchaseDate?: string;
  purchaseValue?: number;
  warrantyExpiry?: string;
  notes?: string;
}
export interface Asset extends AssetInput {
  id: string;
  companyId: string;
  status: AssetStatus;
  assignedTo?: string;
  assignedAt?: string;
  returnedAt?: string;
  createdAt: string;
  updatedAt: string;
  employee?: { id: string; firstName: string; lastName: string; employeeCode: string };
}

export interface AnnouncementInput {
  title: string;
  body: string;
  priority: 'low' | 'normal' | 'high' | 'urgent';
  targetAudience: 'all' | 'department' | 'location';
  targetValue?: string;
  expiresAt?: string;
}
export interface Announcement extends AnnouncementInput {
  id: string;
  companyId: string;
  createdBy: string;
  createdByName: string;
  pinned: boolean;
  createdAt: string;
  updatedAt: string;
}

export type TicketStatus = 'open' | 'in_progress' | 'resolved' | 'closed';
export type TicketCategory = 'payroll' | 'leave' | 'attendance' | 'benefits' | 'it_support' | 'policy' | 'grievance' | 'other';
export interface TicketInput {
  subject: string;
  description: string;
  category: TicketCategory;
  priority: 'low' | 'normal' | 'high';
}
export interface Ticket extends TicketInput {
  id: string;
  companyId: string;
  raisedBy: string;
  raisedByName: string;
  assignedTo?: string;
  assignedToName?: string;
  status: TicketStatus;
  resolution?: string;
  resolvedAt?: string;
  createdAt: string;
  updatedAt: string;
  employee?: { id: string; firstName: string; lastName: string; department: string };
}
export interface TicketComment {
  id: string;
  ticketId: string;
  companyId: string;
  authorId: string;
  authorName: string;
  body: string;
  isInternal: boolean;
  createdAt: string;
}

// ─── Employee Self-Service (ESS) & Permissions ───────────────────────────────

export type Permission =
  | 'attendance.self.read'
  | 'attendance.self.punch'
  | 'attendance.self.regularization.create'
  | 'attendance.team.read'
  | 'attendance.all.read'
  | 'attendance.regularization.approve'
  | 'attendance.policy.manage'
  | 'attendance.other.modify'
  | 'shift.self.read'
  | 'shift.team.read'
  | 'shift.manage'
  | 'leave.self.read'
  | 'leave.self.request.create'
  | 'leave.self.request.cancel'
  | 'leave.team.read'
  | 'leave.request.approve'
  | 'leave.policy.manage'
  | 'payroll.self.payslip.read'
  | 'payroll.process'
  | 'payroll.salary.manage'
  | 'document.self.read'
  | 'document.self.upload'
  | 'profile.self.read'
  | 'profile.self.update_limited'
  | 'request.self.create'
  | 'request.self.read'
  | 'announcement.employee.read'
  | 'announcement.manage'
  | 'helpdesk.self.create'
  | 'helpdesk.self.read'
  | 'helpdesk.manage'
  | 'employee.self.read'
  | 'employee.team.read'
  | 'employee.all.read'
  | 'employee.create'
  | 'employee.update'
  | 'employee.delete'
  | 'employee.archive'
  | 'company.settings.manage'
  | 'role.create'
  | 'role.assign'
  | 'user.manage'
  | 'platform.admin.access'
  | 'audit.read';

export interface CompanyHoliday {
  id: string;
  companyId: string;
  name: string;
  date: string; // YYYY-MM-DD
  dayOfWeek: string;
  type: 'national' | 'regional' | 'company' | 'optional';
  isFloating?: boolean;
}

export interface EmployeeDocument {
  id: string;
  companyId: string;
  employeeId: string;
  title: string;
  category: 'appointment' | 'id_proof' | 'education' | 'payslip' | 'tax' | 'handbook' | 'other';
  fileName: string;
  fileSize: number;
  uploadedAt: string;
  downloadUrl: string;
}

export type SelfServiceRequestType =
  | 'regularization'
  | 'leave'
  | 'shift_change'
  | 'wfh'
  | 'on_duty'
  | 'document'
  | 'profile_correction'
  | 'helpdesk';

export type SelfServiceRequestStatus =
  | 'pending'
  | 'open'
  | 'in_progress'
  | 'approved'
  | 'rejected'
  | 'resolved'
  | 'closed'
  | 'cancelled';

export interface SelfServiceRequest {
  id: string;
  type: SelfServiceRequestType;
  title: string;
  date: string;
  status: SelfServiceRequestStatus;
  details: string;
  approverName?: string;
  decisionReason?: string;
  updatedAt: string;
}


export interface EmployeeDashboardData {
  employee: Employee;
  timezone: string;
  serverTime: string;
  liveAttendance: AttendanceLiveState;
  shift: Shift;
  leaveBalances: LeaveBalanceSummary[];
  upcomingHolidays: CompanyHoliday[];
  pendingRequestsCount: number;
  recentRequests: SelfServiceRequest[];
  latestPayslip?: Payslip;
  announcements: Announcement[];
}

