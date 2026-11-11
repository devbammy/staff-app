// API shapes used by the client. Kept in sync by hand with server/controllers.

export type StaffRole = 'admin' | 'manager' | 'staff' | 'siwes';
export type AdminRole = 'super_admin' | 'hr_admin' | 'finance';
export type Permission =
  | 'staff:read'
  | 'staff:manage'
  | 'departments:manage'
  | 'attendance:read'
  | 'leave:approve'
  | 'payroll:read'
  | 'payroll:manage'
  | 'reviews:manage'
  | 'tasks:manage'
  | 'tickets:manage'
  | 'announcements:manage'
  | 'reports:read'
  | 'insights:read'
  | 'audit:read'
  | 'settings:manage'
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
  department?: DepartmentRef | string | null;
  gender?: string;
  salary?: number;
  status?: 'active' | 'terminated';
  documents?: string[];
  mustChangePassword?: boolean;
  createdAt?: string;
}

export interface Session {
  user: Staff;
  permissions: Permission[];
  isAdmin: boolean;
  isTeamLead: boolean;
  mustChangePassword: boolean;
}

export type AttendanceStatus =
  'present' | 'late' | 'absent' | 'pending' | 'weekend' | 'leave';

export interface AttendanceRecord {
  _id: string;
  date: string;
  status: AttendanceStatus;
  clockInTime?: string;
  clockOutTime?: string;
  workedHours?: number;
  staff?: { _id: string; name: string; email?: string; role?: StaffRole } | string;
}

export interface ClockWindow {
  opensAt: string;
  lateAt: string;
  closesAt: string;
  absentAt: string;
}

export interface TodayState {
  status: AttendanceStatus | 'none' | 'completed';
  canClockIn: boolean;
  canClockOut: boolean;
  window?: ClockWindow;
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
  };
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
  leaveType: LeaveType;
  startDate: string;
  endDate: string;
  reason?: string;
  status: 'pending' | 'approved' | 'rejected';
  staff?:
    | { _id: string; name: string; email?: string; department?: DepartmentRef | null }
    | string;
  reviewedByEmail?: string;
  reviewedAt?: string;
  createdAt: string;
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
  status: 'open' | 'resolved' | 'closed';
  createdBy?: { _id: string; name: string; email?: string } | string;
  messages: Array<{ senderRole: 'admin' | 'staff'; message: string; createdAt: string }>;
  createdAt: string;
}

export interface Notification {
  _id: string;
  title: string;
  message: string;
  senderRole: 'Admin' | 'Manager';
  isRead?: boolean;
  createdAt: string;
}

export interface PageMeta {
  page: number;
  limit: number;
  total: number;
  pages: number;
}
