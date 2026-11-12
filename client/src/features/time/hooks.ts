import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type {
  ApprovalCounts,
  AttendanceCorrection,
  DayMode,
  Holiday,
  Kiosk,
  OvertimeItem,
  ScheduleTimes,
  Timesheet,
  WorkSchedule,
} from '@/lib/types';

export const timeKeys = {
  holidays: (year: number) => ['time', 'holidays', year] as const,
  myCorrections: ['time', 'corrections', 'mine'] as const,
  corrections: (status: string) => ['time', 'corrections', 'review', status] as const,
  overtime: (status: string) => ['time', 'overtime', status] as const,
  myTimesheet: (week: string) => ['time', 'timesheet', 'mine', week] as const,
  timesheets: (status: string) => ['time', 'timesheets', status] as const,
  approvals: ['time', 'approvals'] as const,
  schedules: ['time', 'schedules'] as const,
  kiosks: ['time', 'kiosks'] as const,
};

export const useHolidays = (year: number) =>
  useQuery({
    queryKey: timeKeys.holidays(year),
    queryFn: async () =>
      (await api.get<{ holidays: Holiday[] }>('/attendance/holidays', { year })).holidays,
    staleTime: 10 * 60_000,
  });

export const useMyCorrections = () =>
  useQuery({
    queryKey: timeKeys.myCorrections,
    queryFn: async () =>
      (
        await api.get<{ corrections: AttendanceCorrection[] }>(
          '/attendance/corrections/mine',
        )
      ).corrections,
  });

export const useCorrectionQueue = (status: string, enabled = true) =>
  useQuery({
    queryKey: timeKeys.corrections(status),
    queryFn: async () =>
      (
        await api.get<{ corrections: AttendanceCorrection[] }>(
          '/attendance/corrections',
          {
            status,
          },
        )
      ).corrections,
    enabled,
  });

export const useOvertimeQueue = (status: string, enabled = true) =>
  useQuery({
    queryKey: timeKeys.overtime(status),
    queryFn: async () =>
      (await api.get<{ overtime: OvertimeItem[] }>('/attendance/overtime', { status }))
        .overtime,
    enabled,
  });

export const useMyTimesheet = (week: string, enabled = true) =>
  useQuery({
    queryKey: timeKeys.myTimesheet(week),
    queryFn: async () =>
      (await api.get<{ timesheet: Timesheet }>('/timesheets/mine', { week })).timesheet,
    enabled,
  });

export const useTimesheetQueue = (status: string, enabled = true) =>
  useQuery({
    queryKey: timeKeys.timesheets(status),
    queryFn: async () =>
      (await api.get<{ timesheets: Timesheet[] }>('/timesheets', { status })).timesheets,
    enabled,
  });

/** What's waiting for this team lead or HR person. */
export const useApprovalCounts = (enabled = true) =>
  useQuery({
    queryKey: timeKeys.approvals,
    queryFn: () => api.get<ApprovalCounts>('/attendance/approvals'),
    enabled,
    staleTime: 60_000,
  });

export const useSchedules = (enabled = true) =>
  useQuery({
    queryKey: timeKeys.schedules,
    queryFn: () =>
      api.get<{
        default: ScheduleTimes & { name: string; week: DayMode[] };
        schedules: WorkSchedule[];
      }>('/attendance/schedules'),
    enabled,
  });

export const useKiosks = (enabled = true) =>
  useQuery({
    queryKey: timeKeys.kiosks,
    queryFn: async () =>
      (await api.get<{ kiosks: Kiosk[] }>('/attendance/kiosks')).kiosks,
    enabled,
  });

export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
export const WEEKDAY_NAMES = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

/** 'Mon–Fri office, Wed remote' style summary of a week. */
export const describeWeek = (week: DayMode[]) => {
  const groups = (mode: DayMode) =>
    week
      .map((m, i) => (m === mode ? WEEKDAYS[i] : null))
      .filter(Boolean)
      .join(', ');
  const office = groups('office');
  const remote = groups('remote');
  return (
    [office && `Office ${office}`, remote && `Remote ${remote}`]
      .filter(Boolean)
      .join('. ') || 'No working days'
  );
};

/** '75 min' or '1 h 15 min' */
export const formatMinutes = (m: number) =>
  m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
