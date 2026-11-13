import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

/** Reports and analytics [3.9]. */

export interface PeopleMonth {
  month: string;
  headcount: number;
  hires: number;
  exits: number;
  voluntaryExits: number;
  turnover: number | null;
}
export interface AttendanceMonth {
  month: string;
  present: number;
  late: number;
  absent: number;
  leave: number;
  attendanceRate: number | null;
  punctuality: number | null;
}
export interface LeaveRow {
  leaveType: string;
  credited: number;
  used: number;
  utilisation: number | null;
}
export interface PayrollMonth {
  month: string;
  status: string | null;
  final: boolean;
  headcount: number;
  gross: number;
  net: number;
  employerCost: number;
  paye: number;
}
export interface Snapshot {
  headcount: number;
  byDepartment: Array<{ name: string; count: number }>;
  byType: Array<{ name: string; count: number }>;
  byGender: Array<{ name: string; count: number }>;
  onProbation: number;
  probationEndingSoon: Array<{ _id: string; name: string; date: string }>;
  averageTenureYears: number;
}
export interface HrReport {
  months: string[];
  year: number;
  snapshot: Snapshot;
  people: PeopleMonth[];
  turnover: { exits: number; averageHeadcount: number; rate: number | null };
  attendance: AttendanceMonth[];
  leave: LeaveRow[];
  payroll: PayrollMonth[] | null;
}
export interface DepartmentReport {
  department: { _id: string; name: string; teamLead?: { name?: string } | null };
  months: string[];
  year: number;
  snapshot: Snapshot;
  today: { present: number; late: number; absent: number; leave: number; notIn: number };
  attendance: AttendanceMonth[];
  leave: LeaveRow[];
  onLeave: Array<{ name: string; leaveType: string; startDate: string; endDate: string }>;
  tasks: { open: number; overdue: number; completedThisMonth: number };
  people: Array<{
    _id: string;
    name: string;
    jobTitle: string | null;
    today: string | null;
    late: number;
    absent: number;
    attendanceRate: number | null;
    leaveDaysThisYear: number;
    openTasks: number;
    overdueTasks: number;
  }>;
}
export interface Schedule {
  _id: string;
  name: string;
  report: 'hr' | 'department';
  department?: { _id: string; name: string } | null;
  frequency: 'weekly' | 'monthly';
  weekday: number;
  monthDay: number;
  months: number;
  format: 'xlsx' | 'pdf';
  recipients: Array<{ _id: string; name: string }>;
  lastSentAt?: string;
}

export const useHrReport = (months: number) =>
  useQuery({
    queryKey: ['analytics', 'hr', months],
    queryFn: () => api.get<HrReport>('/analytics/hr', { months }),
  });

export const useMyDepartments = () =>
  useQuery({
    queryKey: ['analytics', 'departments'],
    queryFn: async () =>
      (
        await api.get<{ departments: Array<{ _id: string; name: string }> }>(
          '/analytics/departments',
        )
      ).departments,
  });

export const useDepartmentReport = (id: string, months: number) =>
  useQuery({
    queryKey: ['analytics', 'department', id, months],
    queryFn: () => api.get<DepartmentReport>(`/analytics/departments/${id}`, { months }),
    enabled: Boolean(id),
  });

export const useSchedules = () =>
  useQuery({
    queryKey: ['analytics', 'schedules'],
    queryFn: async () =>
      (await api.get<{ schedules: Schedule[] }>('/analytics/schedules')).schedules,
  });

/** 'YYYY-MM' → 'May 2026' (tooltips and tables) */
export const longMonth = (key: string) => {
  const [y, m] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleString('en-GB', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
};

/**
 * Axis label: 'May', with the year (Jan ’26) on January and on the first
 * month when the range crosses years. Never 'May 26', which reads as a date.
 */
export const axisMonth = (key: string, index: number, crossYear: boolean) => {
  const [y, m] = key.split('-').map(Number);
  const name = new Date(Date.UTC(y, m - 1, 1)).toLocaleString('en-GB', {
    month: 'short',
    timeZone: 'UTC',
  });
  return crossYear && (m === 1 || index === 0) ? `${name} ’${String(y).slice(2)}` : name;
};
