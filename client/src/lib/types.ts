// API shapes used by the client. Kept in sync by hand with server/controllers.

export type StaffRole = 'admin' | 'manager' | 'staff' | 'siwes';
export type AdminRole = 'super_admin' | 'hr_admin' | 'finance';
export type Permission =
  | 'staff:read'
  | 'staff:manage'
  | 'staff:sensitive'
  | 'documents:manage'
  | 'departments:manage'
  | 'attendance:read'
  | 'attendance:manage'
  | 'leave:approve'
  | 'leave:manage'
  | 'payroll:read'
  | 'payroll:manage'
  | 'reviews:manage'
  | 'recruitment:manage'
  | 'recruitment:approve'
  | 'tasks:manage'
  | 'tickets:manage'
  | 'announcements:manage'
  | 'engagement:manage'
  | 'assets:manage'
  | 'reports:read'
  | 'insights:read'
  | 'audit:read'
  | 'settings:manage'
  | 'privacy:manage'
  | 'roles:manage';

export interface DepartmentRef {
  _id: string;
  name: string;
}

export interface Staff {
  _id: string;
  name: string;
  email: string;
  phone?: string;
  role: StaffRole;
  adminRole?: AdminRole | null;
  twoFactorEnabled?: boolean;
  department?: DepartmentRef | string | null;
  gender?: string;
  salary?: number;
  status?: 'active' | 'terminated';
  documents?: string[];
  mustChangePassword?: boolean;
  createdAt?: string;
  // Employment details [3.1]
  jobTitle?: string | null;
  grade?: string | null;
  employmentType?: EmploymentType | null;
  startDate?: string | null;
  probationEndDate?: string | null;
  employmentStage?: EmploymentStage | null;
  manager?: { _id: string; name: string; jobTitle?: string | null } | string | null;
  workLocation?: string | null;
  schedule?: string | null;
  // [ID cards]
  staffNumber?: string | null;
  photoVersion?: number | null;
}

export type EmploymentType = 'full_time' | 'part_time' | 'contract' | 'intern';
export type EmploymentStage = 'probation' | 'confirmed' | 'suspended';

export interface Session {
  user: Staff;
  permissions: Permission[];
  isAdmin: boolean;
  isTeamLead: boolean;
  mustChangePassword: boolean;
  twoFactorEnabled?: boolean;
}

export type AttendanceStatus =
  'present' | 'late' | 'absent' | 'pending' | 'weekend' | 'leave' | 'holiday';

export interface AttendanceRecord {
  _id: string;
  date: string;
  status: AttendanceStatus;
  clockInTime?: string;
  clockOutTime?: string;
  workedHours?: number;
  staff?: { _id: string; name: string; email?: string; role?: StaffRole } | string;
  // [3.2]
  mode?: 'office' | 'kiosk' | 'remote' | null;
  autoClockedOut?: boolean;
  overtimeMinutes?: number;
  overtimeStatus?: 'pending' | 'approved' | 'rejected' | null;
  corrected?: boolean;
}

export interface ClockWindow {
  opensAt: string;
  lateAt: string;
  closesAt: string;
  absentAt: string;
  endsAt?: string;
}

export type DayMode = 'office' | 'remote' | 'off';

/** The signed-in person's day [3.2] */
export interface DayInfo {
  kind: 'work' | 'rest' | 'holiday';
  mode: 'office' | 'remote' | null;
  holiday: { name: string } | null;
  schedule: string;
}

export interface TodayState {
  status: AttendanceStatus | 'none' | 'completed';
  canClockIn: boolean;
  canClockOut: boolean;
  window?: ClockWindow;
  day?: DayInfo;
  mode?: AttendanceRecord['mode'];
  overtimeMinutes?: number;
}

export interface AttendancePolicy {
  workDate: string;
  isWeekend: boolean;
  now: string;
  window: ClockWindow;
  times: {
    clockInOpens: string;
    lateAfter: string;
    clockInCloses: string;
    absentJobAt: string;
    endsAt?: string;
  };
  day?: DayInfo;
  clockIn?: { method: ClockInMethod; needsLocation: boolean; kiosk?: boolean };
  penalties: { late: number; absent: number };
  offices: Array<{ name: string; radiusMeters: number }>;
  leave: {
    backdatableTypes: LeaveType[];
    maxBackdateDays: number;
    maxRequestDays: number;
  };
}

export type LeaveType =
  'annual leave' | 'sick leave' | 'casual leave' | 'unpaid leave' | 'emergency leave';

export interface Leave {
  _id: string;
  /** A leave policy code ('annual leave', 'maternity leave', …) [3.3] */
  leaveType: string;
  startDate: string;
  endDate: string;
  /** Days counted against the balance */
  days?: number;
  reason?: string;
  status: 'pending' | 'approved' | 'rejected' | 'cancelled';
  /** While pending: who decides next */
  stage?: 'manager' | 'hr' | null;
  approvals?: Array<{
    level: 'manager' | 'hr';
    decision: 'approved' | 'rejected';
    by?: { name?: string };
    at: string;
    note?: string;
  }>;
  attachment?: { originalName?: string; bytes?: number; format?: string } | null;
  cancelledAt?: string;
  recalledAt?: string;
  originalEndDate?: string;
  staff?:
    | { _id: string; name: string; email?: string; department?: DepartmentRef | null }
    | string;
  reviewedByEmail?: string;
  reviewedAt?: string;
  createdAt: string;
}

export interface LeavePolicy {
  _id: string;
  code: string;
  name: string;
  active: boolean;
  accrual: 'yearly' | 'monthly' | 'none';
  entitlementDays: number;
  carryOverMax: number;
  carryOverExpiryMonth: number | null;
  afterProbationOnly: boolean;
  gender: 'any' | 'female' | 'male';
  paid: boolean;
  countCalendarDays: boolean;
  attachmentRequiredOverDays: number | null;
  backdatable: boolean;
  /** For the signed-in person (GET /leave/policies) */
  ok?: boolean;
  reason?: string;
}

export interface LeaveBalance {
  leaveType: string;
  name: string;
  accrual: string;
  year: number;
  credited: number;
  carriedOver: number;
  carryExpiresAt: string | null;
  used: number;
  pending: number;
  available: number;
  balance: number;
  eligible?: boolean;
  reason?: string;
}

export interface LeaveClash {
  name: string;
  startDate: string;
  endDate: string;
  status: 'approved' | 'pending';
}

export interface LeavePreview {
  ok: boolean;
  message?: string;
  days?: number;
  countsCalendarDays?: boolean;
  needsAttachment?: boolean;
  balances?: Array<{ year: number; available: number }>;
  clashes?: LeaveClash[];
}

export interface LeaveQueueItem extends Leave {
  clashes: LeaveClash[];
  balance: { available: number; balance: number } | null;
  canDecide: boolean;
}

export interface LeaveCalendarItem {
  _id: string;
  staff: { _id: string; name: string };
  startDate: string;
  endDate: string;
  status: 'approved' | 'pending';
  leaveType: string | null;
}

export interface LedgerEntry {
  _id: string;
  kind:
    'accrual' | 'usage' | 'reversal' | 'adjustment' | 'carry_in' | 'carry_out' | 'expiry';
  days: number;
  date: string;
  note?: string;
  by?: { name?: string };
}

export type TaskStatus = 'pending' | 'in-progress' | 'completed';

export interface Task {
  _id: string;
  title: string;
  description?: string;
  status: TaskStatus;
  dueDate?: string;
  assignedBy: 'Admin' | 'Manager';
  assignedByName?: string;
  assignedTo?: { _id: string; name: string } | string;
  department?: DepartmentRef | string;
  comments?: Array<{ text: string; author?: string; createdAt: string }>;
  createdAt: string;
}

export interface Payroll {
  _id: string;
  staff?:
    | { _id: string; name: string; email?: string; department?: DepartmentRef | null }
    | string;
  month: string;
  baseSalary: number;
  totalDeductions: number;
  deductionBreakdown?: Array<{ date: string; reason: string; amount: number }>;
  netSalary: number;
  status: 'pending' | 'paid';
  paidAt?: string;
  paymentMethod?: string;
  // Payroll runs [3.4]
  run?: string | null;
  locked?: boolean;
  earnings?: PayLine[];
  deductions?: PayLine[];
  employer?: PayLine[];
  paye?: number;
  pension?: number;
  nhf?: number;
  taxableMonthly?: number;
  warnings?: string[];
  snapshot?: {
    name?: string;
    jobTitle?: string;
    department?: string;
    bankName?: string;
    accountLast4?: string;
  };
}

export interface PayLine {
  code: string;
  label: string;
  amount: number;
  taxable?: boolean;
}

export interface Deductions {
  month: string;
  total: number;
  items: Array<{ date: string; amount: number; reason: string }>;
}

export interface Ticket {
  _id: string;
  title: string;
  category: string;
  // [3.7] adds in_progress and waiting
  status: 'open' | 'in_progress' | 'waiting' | 'resolved' | 'closed';
  createdBy?: { _id: string; name: string; email?: string } | string;
  messages: Array<{ senderRole: 'admin' | 'staff'; message: string; createdAt: string }>;
  createdAt: string;
}

/** An announcement as listed on Today [3.7] */
export interface Notification {
  _id: string;
  title: string;
  message: string;
  isRead?: boolean;
  createdAt: string;
}

export interface PageMeta {
  page: number;
  limit: number;
  total: number;
  pages: number;
}

// ---------- Core HR [3.1] ----------

export interface Contact {
  name: string;
  relationship?: string | null;
  phone: string;
}

export interface EmployeeProfile {
  dateOfBirth: string | null;
  maritalStatus: 'single' | 'married' | 'divorced' | 'widowed' | null;
  nationality: string | null;
  stateOfOrigin: string | null;
  personalEmail: string | null;
  address: { line?: string | null; city?: string | null; state?: string | null } | null;
  emergencyContacts: Contact[];
  nextOfKin: (Contact & { address?: string | null }) | null;
  /** Identifiers are masked ('•••• 1234') unless `revealed` */
  bank: {
    bankName: string | null;
    accountName: string | null;
    accountNumber: string | null;
  } | null;
  pension: { pfa: string | null; rsaPin: string | null } | null;
  taxId: string | null;
  nhfNumber: string | null;
  hasSensitive: boolean;
  revealed: boolean;
  updatedAt: string | null;
}

export type EmploymentEventType =
  | 'hired'
  | 'confirmed'
  | 'probation_extended'
  | 'promoted'
  | 'transferred'
  | 'salary_change'
  | 'suspended'
  | 'reinstated'
  | 'exited'
  | 'rejoined';

export type ExitReason =
  'resignation' | 'termination' | 'end_of_contract' | 'retirement' | 'other';

export interface EmploymentEvent {
  _id: string;
  type: EmploymentEventType;
  effectiveDate: string;
  changes: Array<{
    field: string;
    from: unknown;
    to: unknown;
    fromLabel?: string;
    toLabel?: string;
  }>;
  exitReason?: ExitReason | null;
  note?: string;
  recordedBy?: { id?: string; name?: string };
  createdAt: string;
}

export interface ChangeRequest {
  _id: string;
  staff: { _id: string; name: string; email?: string } | string;
  changes: Record<string, unknown>;
  fields: string[];
  note?: string;
  status: 'pending' | 'approved' | 'rejected' | 'cancelled';
  reviewedBy?: { name?: string };
  reviewedAt?: string;
  reviewNote?: string;
  createdAt: string;
}

export type DocumentCategory =
  'offer_letter' | 'contract' | 'id' | 'certificate' | 'policy' | 'other';

export interface EmployeeDocument {
  _id: string;
  category: DocumentCategory;
  title: string;
  format?: string;
  bytes?: number;
  originalName?: string;
  expiresAt: string | null;
  visibleToEmployee: boolean;
  uploadedBy?: { name?: string };
  archivedAt: string | null;
  createdAt: string;
}

export interface DirectoryPerson {
  _id: string;
  name: string;
  email: string;
  jobTitle: string | null;
  role: StaffRole;
  workLocation: string | null;
  department: DepartmentRef | null;
  managerId: string | null;
  managerSource: 'explicit' | 'team_lead' | null;
  photoVersion?: number | null;
}

/** A staff ID card and what changed since it was issued [ID cards] */
export interface IdCardInfo {
  _id: string;
  version: number;
  status: 'active' | 'replaced' | 'revoked';
  issuedAt: string;
  issuedBy: string | null;
  printedAt: string | null;
  printedBy: string | null;
  asset: string | null;
  endedAt: string | null;
  endReason: string | null;
}

export interface IdCardView {
  person: {
    _id: string;
    name: string;
    jobTitle: string | null;
    department: string | null;
    staffNumber: string | null;
    photoVersion: number | null;
    status: 'active' | 'terminated';
  };
  company: string;
  returnAddress: string;
  card: (IdCardInfo & { verifyUrl: string; changes: string[] }) | null;
  history?: IdCardInfo[];
}

export interface PeopleAlerts {
  days: number;
  probation: Array<{
    _id: string;
    name: string;
    probationEndDate: string;
    jobTitle?: string;
  }>;
  documents: Array<{
    _id: string;
    title: string;
    category: DocumentCategory;
    expiresAt: string;
    staff: { _id: string; name: string } | null;
  }> | null;
  changeRequests: number | null;
}

export interface ImportResult {
  applied: boolean;
  dryRun: boolean;
  created: number;
  total: number;
  valid: number;
  failed: number;
  rows: Array<{ row: number; name: string; email: string; errors: string[] }>;
}

// ---------- Attendance and time [3.2] ----------

export type ClockInMethod =
  'location' | 'network' | 'location_or_network' | 'location_and_network';

export interface ScheduleTimes {
  clockInOpens: string;
  lateAfter: string;
  clockInCloses: string;
  absentJobAt: string;
  endsAt: string;
}

export interface WorkSchedule extends ScheduleTimes {
  _id: string;
  name: string;
  week: DayMode[];
  people: number;
  departments: string[];
}

export interface Holiday {
  _id: string;
  date: string;
  name: string;
}

export interface Kiosk {
  _id: string;
  name: string;
  lastSeenAt?: string;
  createdAt: string;
  createdBy?: { name?: string };
}

type Person = { _id: string; name: string; email?: string };

export interface AttendanceCorrection {
  _id: string;
  staff: Person | string;
  date: string;
  clockIn?: string;
  clockOut?: string;
  reason: string;
  status: 'pending' | 'approved' | 'rejected' | 'cancelled';
  reviewedBy?: { name?: string };
  reviewNote?: string;
  outcome?: {
    statusBefore?: string;
    statusAfter?: string;
    penaltiesReversed?: number;
    penaltiesAdded?: number;
  };
  current?: {
    status: AttendanceStatus;
    clockInTime?: string;
    clockOutTime?: string;
  } | null;
  createdAt: string;
}

export interface OvertimeItem {
  _id: string;
  staff: Person;
  date: string;
  clockInTime?: string;
  clockOutTime?: string;
  scheduledEnd?: string;
  overtimeMinutes: number;
  overtimeStatus: 'pending' | 'approved' | 'rejected';
  overtimeReviewedBy?: { name?: string };
}

export interface TimesheetEntry {
  date: string;
  hours: number;
  note?: string | null;
}

export interface Timesheet {
  _id?: string;
  staff?: (Person & { employmentType?: string }) | string;
  weekStart: string;
  entries: TimesheetEntry[];
  totalHours: number;
  status: 'new' | 'draft' | 'submitted' | 'approved' | 'rejected';
  reviewNote?: string;
  reviewedBy?: { name?: string };
  submittedAt?: string;
}

export interface ApprovalCounts {
  corrections: number;
  overtime: number;
  timesheets: number;
}

// ---------- Payroll [3.4] ----------

export interface RunTotals {
  headcount: number;
  gross: number;
  paye: number;
  pension: number;
  nhf: number;
  otherDeductions: number;
  net: number;
  employerPension: number;
  nsitf: number;
  employerCost: number;
}

type Who = { id?: string; name?: string };

export interface PayrollRun {
  _id: string;
  month: string;
  status: 'draft' | 'review' | 'approved' | 'locked';
  configVersion: number;
  totals: RunTotals;
  warnings: string[];
  calculatedAt?: string;
  createdBy?: Who;
  submittedBy?: Who;
  submittedAt?: string;
  approvedBy?: Who;
  approvedAt?: string;
  lockedBy?: Who;
  lockedAt?: string;
  paymentMethod?: string;
  sentBackNote?: string;
}

export interface TaxBand {
  upTo: number | null;
  rate: number;
}

export interface PayrollRules {
  payeBands: TaxBand[];
  reliefs: {
    pensionDeductible: boolean;
    nhfDeductible: boolean;
    rentReliefRate: number;
    rentReliefCap: number;
  };
  pension: { enabled: boolean; employeeRate: number; employerRate: number };
  nhf: { enabled: boolean; rate: number };
  nsitf: { enabled: boolean; employerRate: number };
  overtime: { enabled: boolean; multiplier: number; hoursPerDay: number };
  defaultSplit: { basic: number; housing: number; transport: number };
}

export interface PayrollConfig extends PayrollRules {
  _id: string;
  version: number;
  effectiveFrom: string;
  taxLawLabel?: string;
  confirmedBy?: Who;
  confirmedAt?: string;
  confirmationNote?: string;
  createdBy?: Who;
  createdAt: string;
}

export interface Loan {
  _id: string;
  staff: { _id: string; name: string } | string;
  kind: 'loan' | 'advance';
  description?: string;
  principal: number;
  monthlyInstalment: number;
  startMonth: string;
  balance: number;
  status: 'active' | 'repaid' | 'cancelled';
  repayments: Array<{ month: string; amount: number }>;
}

export interface PayItem {
  _id: string;
  staff: { _id: string; name: string } | string;
  month: string;
  kind: 'bonus' | 'reimbursement' | 'allowance' | 'deduction';
  label: string;
  amount: number;
  taxable: boolean;
}

export interface PayStructure {
  basic: number;
  housing: number;
  transport: number;
  allowances: Array<{ name: string; amount: number; taxable?: boolean }>;
  annualRent?: number;
}

export interface DeptReportRow {
  department: string;
  headcount: number;
  gross: number;
  paye: number;
  pension: number;
  nhf: number;
  other: number;
  net: number;
  employerPension: number;
  nsitf: number;
  employerCost: number;
}

export interface StatutoryReport {
  month: string;
  paye: {
    total: number;
    rows: Array<{
      name: string;
      tin: string | null;
      state: string | null;
      taxable: number;
      paye: number;
    }>;
  };
  pension: {
    employee: number;
    employer: number;
    byPfa: Array<{ pfa: string; people: number; employee: number; employer: number }>;
    rows: Array<{
      name: string;
      pfa: string | null;
      rsaPin: string | null;
      employee: number;
      employer: number;
    }>;
  };
  nhf: {
    total: number;
    rows: Array<{ name: string; nhfNumber: string | null; amount: number }>;
  };
  nsitf: { total: number };
}
