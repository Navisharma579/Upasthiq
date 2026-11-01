import { mkdir, open, readFile, rename, unlink, type FileHandle } from 'node:fs/promises';
import { dirname } from 'node:path';
import { MongoClient, type Collection } from 'mongodb';
import type {
  AuditEvent, Company, Employee, Invitation, Role, OfficeLocation, Shift, AttendancePolicy, PunchEvent, DailyAttendance,
  AttendanceRegularization, LeaveType, LeaveLedgerEntry, LeaveRequest, PayrollPeriod, Payslip, NotificationOutboxRecord,
  WorkSession, BreakSession, JobOpening, Application, OnboardingTask, Asset, Announcement, Ticket, TicketComment,
  CompanyHoliday, EmployeeDocument, TaxDeclaration, PushDevice,
  SalaryAdvance, LoanAccount, PayrollComponentAdjustment, CompanyPayrollSettings,
} from '@upasthiq/contracts';



export interface UserRecord { id: string; name: string; email: string; passwordHash: string; active: boolean; mfaSecret?: string; pendingMfaSecret?: string; pendingMfaExpiresAt?: string; lastMfaStep?: number; resetTokenHash?: string; resetTokenExpiresAt?: string; }
export interface Membership { id: string; companyId: string; userId: string; role: Role; employeeId?: string; active: boolean; }
export interface SessionRecord { id: string; tokenHash: string; userId: string; companyId: string; client: 'web' | 'mobile'; csrfToken: string; expiresAt: string; mfaVerified: boolean; }
export interface InvitationRecord extends Omit<Invitation, 'activationUrl'> { companyId: string; tokenHash: string; }
export interface AuditRecord extends AuditEvent { companyId: string; actorId: string; }
export interface CompanyRecord extends Company { active: boolean; }
export interface State {
  schemaVersion: 1;
  companies: CompanyRecord[];
  users: UserRecord[];
  memberships: Membership[];
  employees: Employee[];
  sessions: SessionRecord[];
  invitations: InvitationRecord[];
  audit: AuditRecord[];
  locations: OfficeLocation[];
  shifts: Shift[];
  attendancePolicies: AttendancePolicy[];
  punches: PunchEvent[];
  workSessions: WorkSession[];
  breakSessions: BreakSession[];
  dailyAttendance: DailyAttendance[];
  regularizations: AttendanceRegularization[];
  leaveTypes: LeaveType[];
  leaveLedger: LeaveLedgerEntry[];
  leaveRequests: LeaveRequest[];
  payrollPeriods: PayrollPeriod[];
  payslips: Payslip[];
  outbox: NotificationOutboxRecord[];
  // Phase 6
  jobOpenings: JobOpening[];
  applications: Application[];
  onboardingTasks: OnboardingTask[];
  assets: Asset[];
  announcements: Announcement[];
  tickets: Ticket[];
  ticketComments: TicketComment[];
  holidays: CompanyHoliday[];
  documents: EmployeeDocument[];
  taxDeclarations?: TaxDeclaration[];
  pushDevices?: PushDevice[];
  salaryAdvances?: SalaryAdvance[];
  employeeLoans?: LoanAccount[];
  payrollAdjustments?: PayrollComponentAdjustment[];
  payrollSettings?: CompanyPayrollSettings[];
}

export const emptyState = (): State => ({
  schemaVersion: 1,
  companies: [],
  users: [],
  memberships: [],
  employees: [],
  sessions: [],
  invitations: [],
  audit: [],
  locations: [],
  shifts: [],
  attendancePolicies: [],
  punches: [],
  workSessions: [],
  breakSessions: [],
  dailyAttendance: [],
  regularizations: [],
  leaveTypes: [],
  leaveLedger: [],
  leaveRequests: [],
  payrollPeriods: [],
  payslips: [],
  outbox: [],
  // Phase 6
  jobOpenings: [],
  applications: [],
  onboardingTasks: [],
  assets: [],
  announcements: [],
  tickets: [],
  ticketComments: [],
  holidays: [],
  documents: [],
  pushDevices: [],
  salaryAdvances: [],
  employeeLoans: [],
  payrollAdjustments: [],
  payrollSettings: [],
});



/** Transactions operate on private clones; failed validation/persistence cannot partially mutate state. */
export class StoreConflictError extends Error {
  constructor() { super('Another device updated the workspace. Refresh and try again.'); }
}
interface StateDocument { _id: string; state: State; revision?: number }
export class MemoryStore {
  constructor(state: State = emptyState()) {
    return new Store(state);
  }
}
const proxyCache = new WeakMap<object, object>();

export function normalizeState(state: State): State {
  if (!state || typeof state !== 'object') return emptyState();
  const keys: (keyof State)[] = [
    'companies', 'users', 'memberships', 'employees', 'sessions', 'invitations', 'audit',
    'locations', 'shifts', 'attendancePolicies', 'punches', 'workSessions', 'breakSessions',
    'dailyAttendance', 'regularizations', 'leaveTypes', 'leaveLedger', 'leaveRequests',
    'payrollPeriods', 'payslips', 'outbox', 'jobOpenings', 'applications', 'onboardingTasks',
    'assets', 'announcements', 'tickets', 'ticketComments', 'holidays', 'documents',
    'pushDevices', 'taxDeclarations', 'salaryAdvances', 'employeeLoans', 'payrollAdjustments',
    'payrollSettings'
  ];
  for (const k of keys) {
    if (!Array.isArray(state[k])) {
      (state as unknown as Record<string, unknown>)[k] = [];
    }
  }
  return state;
}

export function createReadOnlyProxy<T extends object>(target: T): T {
  if (target === null || typeof target !== 'object') return target;
  let proxy = proxyCache.get(target);
  if (proxy) return proxy as T;

  proxy = new Proxy(target, {
    get(obj, prop, receiver) {
      if (Array.isArray(obj)) {
        if (['sort', 'reverse', 'push', 'pop', 'shift', 'unshift', 'splice', 'fill', 'copyWithin'].includes(prop as string)) {
          return function () {
            throw new TypeError(`Cannot call mutating method '${String(prop)}()' on read-only state during Store.read(). Use a non-mutating copy first (e.g. .slice() or .filter()).`);
          };
        }
      }
      const val = Reflect.get(obj, prop, receiver);
      if (val !== null && typeof val === 'object') {
        return createReadOnlyProxy(val);
      }
      return val;
    },
    set(_obj, prop) {
      throw new TypeError(`Cannot mutate property '${String(prop)}' on read-only state during Store.read(). Mutations require Store.transaction().`);
    },
    deleteProperty(_obj, prop) {
      throw new TypeError(`Cannot delete property '${String(prop)}' on read-only state during Store.read().`);
    },
    defineProperty() {
      throw new TypeError('Cannot define property on read-only state during Store.read().');
    },
    setPrototypeOf() {
      throw new TypeError('Cannot set prototype on read-only state during Store.read().');
    },
  });

  proxyCache.set(target, proxy);
  return proxy as T;
}

export class Store {
  private tail: Promise<void> = Promise.resolve();
  private lock?: FileHandle;
  private mongoClient?: MongoClient;
  private stateCollection?: Collection<StateDocument>;
  
  constructor(private state: State = emptyState(), private readonly file?: string) {}

  static async openMongo(uri: string, initial: () => Promise<State>): Promise<Store> {
    const client = new MongoClient(uri, {
      maxPoolSize: 10,
      minPoolSize: 0,
      maxIdleTimeMS: 10000,
      serverSelectionTimeoutMS: 5000,
      socketTimeoutMS: 30000,
    });
    await client.connect();
    const db = client.db();
    const collection = db.collection<StateDocument>('app_state');
    
    const doc = await collection.findOne({ _id: 'global_state' });
    let state: State;
    if (!doc) {
      try {
        const localState = JSON.parse(await readFile('./data/development.json', 'utf8')) as State;
        state = localState;
        console.log("Migrated state from local file to MongoDB.");
      } catch {
        state = await initial();
      }
      await collection.updateOne({ _id: 'global_state' }, { $setOnInsert: { state, revision: 0 } }, { upsert: true });
      const persisted = await collection.findOne({ _id: 'global_state' });
      if (!persisted) throw new Error('Workspace initialization failed.');
      state = normalizeState(persisted.state as State);
    } else {
      state = normalizeState(doc.state as State);
    }
    const store = new Store(state);
    store.mongoClient = client;
    store.stateCollection = collection;
    return store;
  }

  static async open(file: string, initial: () => Promise<State>): Promise<Store> {
    await mkdir(dirname(file), { recursive: true });
    // A second API process must not silently overwrite the same development database.
    const lockPath = `${file}.lock`;
    let lock: FileHandle;
    try {
      lock = await open(lockPath, 'wx', 0o600);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'EEXIST') {
        let isStale = false;
        try {
          const content = await readFile(lockPath, 'utf8');
          const pid = Number.parseInt(content.trim(), 10);
          if (Number.isInteger(pid)) {
            try {
              process.kill(pid, 0);
            } catch (killError) {
              if ((killError as NodeJS.ErrnoException).code === 'ESRCH') {
                isStale = true;
              }
            }
          }
        } catch {
          // If reading failed, do not assume stale
        }
        if (isStale) {
          await unlink(lockPath).catch(() => undefined);
          lock = await open(lockPath, 'wx', 0o600);
        } else {
          throw err;
        }
      } else {
        throw err;
      }
    }
    try {
      await lock.writeFile(String(process.pid));
      let state: State;
      try {
        state = JSON.parse(await readFile(file, 'utf8')) as State;
        if (state.schemaVersion !== 1 || !['companies', 'users', 'memberships', 'employees', 'sessions', 'invitations', 'audit'].every(key => Array.isArray(state[key as keyof State]))) {
          throw new Error('Unsupported or invalid development store. Preserve the file and investigate.');
        }
        state.locations = Array.isArray(state.locations) ? state.locations : [];
        state.shifts = Array.isArray(state.shifts) ? state.shifts : [];
        state.attendancePolicies = Array.isArray(state.attendancePolicies) ? state.attendancePolicies : [];
        state.punches = Array.isArray(state.punches) ? state.punches : [];
        state.workSessions = Array.isArray(state.workSessions) ? state.workSessions : [];
        state.breakSessions = Array.isArray(state.breakSessions) ? state.breakSessions : [];
        state.dailyAttendance = Array.isArray(state.dailyAttendance) ? state.dailyAttendance : [];
        state.regularizations = Array.isArray(state.regularizations) ? state.regularizations : [];
        state.leaveTypes = Array.isArray(state.leaveTypes) ? state.leaveTypes : [];
        state.leaveLedger = Array.isArray(state.leaveLedger) ? state.leaveLedger : [];
        state.leaveRequests = Array.isArray(state.leaveRequests) ? state.leaveRequests : [];
        state.payrollPeriods = Array.isArray(state.payrollPeriods) ? state.payrollPeriods : [];
        state.payslips = Array.isArray(state.payslips) ? state.payslips : [];
        state.outbox = Array.isArray(state.outbox) ? state.outbox : [];
        // Phase 6 migrations
        state.jobOpenings = Array.isArray(state.jobOpenings) ? state.jobOpenings : [];
        state.applications = Array.isArray(state.applications) ? state.applications : [];
        state.onboardingTasks = Array.isArray(state.onboardingTasks) ? state.onboardingTasks : [];
        state.assets = Array.isArray(state.assets) ? state.assets : [];
        state.announcements = Array.isArray(state.announcements) ? state.announcements : [];
        state.tickets = Array.isArray(state.tickets) ? state.tickets : [];
        state.ticketComments = Array.isArray(state.ticketComments) ? state.ticketComments : [];
        state.holidays = Array.isArray(state.holidays) ? state.holidays : [];
        state.documents = Array.isArray(state.documents) ? state.documents : [];
        state.pushDevices = Array.isArray(state.pushDevices) ? state.pushDevices : [];


      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        state = await initial();
      }
      const store = new Store(state, file);
      store.lock = lock;
      await store.transaction(() => undefined);
      return store;
    } catch (error) {
      await lock.close();
      await unlink(lockPath).catch(() => undefined);
      throw error;
    }
  }

  async read<T>(reader: (state: State) => T): Promise<T> {
    await this.tail;
    if (this.stateCollection) {
      const document = await this.stateCollection.findOne({ _id: 'global_state' });
      if (!document) throw new Error('Workspace state is unavailable.');
      return reader(createReadOnlyProxy(normalizeState(document.state as State)));
    }
    return reader(createReadOnlyProxy(normalizeState(this.state)));
  }

  transaction<T>(writer: (state: State) => T | Promise<T>): Promise<T> {
    const transaction = this.tail.then(async () => {
      const document = this.stateCollection ? await this.stateCollection.findOne({ _id: 'global_state' }) : undefined;
      if (this.stateCollection && !document) throw new Error('Workspace state is unavailable.');
      const baseState = document?.state ? normalizeState(document.state as State) : normalizeState(this.state);
      const next = structuredClone(baseState);
      const result = await writer(next);
      if (this.file) {
        const temporary = `${this.file}.tmp`;
        const handle = await open(temporary, 'w', 0o600);
        try { await handle.writeFile(JSON.stringify(next, null, 2)); await handle.sync(); }
        finally { await handle.close(); }
        await rename(temporary, this.file);
      }
      if (this.stateCollection) {
        const revision = document?.revision;
        const result = await this.stateCollection.updateOne(
          { _id: 'global_state', revision: revision === undefined ? { $exists: false } : revision },
          { $set: { state: next }, $inc: { revision: 1 } },
        );
        // Do not repeat callbacks: they can send notifications.
        if (result.matchedCount !== 1) throw new StoreConflictError();
      }
      this.state = next;
      return result;
    });
    this.tail = transaction.then(() => undefined, () => undefined);
    return transaction;
  }

  async close(): Promise<void> {
    await this.tail;
    if (this.lock && this.file) {
      await this.lock.close();
      await unlink(`${this.file}.lock`);
      this.lock = undefined;
    }
    if (this.mongoClient) {
      await this.mongoClient.close();
      this.mongoClient = undefined;
    }
  }
}
