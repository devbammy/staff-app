import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type {
  LeaveBalance,
  LeaveCalendarItem,
  LeavePolicy,
  LeavePreview,
  LeaveQueueItem,
  LedgerEntry,
} from '@/lib/types';

export const leaveKeys = {
  policies: ['leave', 'policies'] as const,
  allPolicies: ['leave', 'policies', 'all'] as const,
  myBalances: (year: number) => ['leave', 'balances', 'me', year] as const,
  staffBalances: (id: string, year: number) => ['leave', 'balances', id, year] as const,
  overview: (type: string, year: number) =>
    ['leave', 'balances', 'overview', type, year] as const,
  preview: (type: string, start: string, end: string) =>
    ['leave', 'preview', type, start, end] as const,
  queue: ['leave', 'queue'] as const,
  calendar: (month: string, dept: string) => ['leave', 'calendar', month, dept] as const,
  ledger: (staff: string, type: string, year: number) =>
    ['leave', 'ledger', staff, type, year] as const,
};

export const useLeavePolicies = () =>
  useQuery({
    queryKey: leaveKeys.policies,
    queryFn: async () =>
      (await api.get<{ policies: LeavePolicy[] }>('/leave/policies')).policies,
    staleTime: 5 * 60_000,
  });

export const useAllLeavePolicies = (enabled = true) =>
  useQuery({
    queryKey: leaveKeys.allPolicies,
    queryFn: async () =>
      (await api.get<{ policies: LeavePolicy[] }>('/leave/policies/all')).policies,
    enabled,
  });

export const useMyBalances = (year: number) =>
  useQuery({
    queryKey: leaveKeys.myBalances(year),
    queryFn: async () =>
      (await api.get<{ balances: LeaveBalance[] }>('/leave/balances/me', { year }))
        .balances,
  });

export const useStaffBalances = (id: string, year: number, enabled = true) =>
  useQuery({
    queryKey: leaveKeys.staffBalances(id, year),
    queryFn: async () =>
      (await api.get<{ balances: LeaveBalance[] }>(`/leave/balances/${id}`, { year }))
        .balances,
    enabled: enabled && Boolean(id),
  });

export interface OverviewRow {
  staff: { _id: string; name: string; department?: { name: string } | null };
  credited: number;
  carriedOver: number;
  used: number;
  pending: number;
  available: number;
  balance: number;
}

export const useBalanceOverview = (type: string, year: number, enabled = true) =>
  useQuery({
    queryKey: leaveKeys.overview(type, year),
    queryFn: () =>
      api.get<{ name: string; rows: OverviewRow[] }>('/leave/balances', {
        leaveType: type,
        year,
      }),
    enabled: enabled && Boolean(type),
  });

export const useLeavePreview = (type: string, start: string, end: string) =>
  useQuery({
    queryKey: leaveKeys.preview(type, start, end),
    queryFn: () =>
      api.get<LeavePreview>('/leave/preview', {
        leaveType: type,
        startDate: start,
        endDate: end,
      }),
    enabled: Boolean(type && start && end && end >= start),
    staleTime: 30_000,
  });

export const useLeaveQueue = (enabled = true) =>
  useQuery({
    queryKey: leaveKeys.queue,
    queryFn: async () =>
      (await api.get<{ leaves: LeaveQueueItem[] }>('/leave/queue')).leaves,
    enabled,
  });

export const useLeaveCalendar = (month: string, department = '') =>
  useQuery({
    queryKey: leaveKeys.calendar(month, department),
    queryFn: async () =>
      (
        await api.get<{ leaves: LeaveCalendarItem[] }>('/leave/calendar', {
          month,
          department: department || undefined,
        })
      ).leaves,
  });

export const useLedger = (staff: string, type: string, year: number, enabled = true) =>
  useQuery({
    queryKey: leaveKeys.ledger(staff, type, year),
    queryFn: async () =>
      (
        await api.get<{ entries: LedgerEntry[] }>('/leave/ledger', {
          staffId: staff || undefined,
          leaveType: type,
          year,
        })
      ).entries,
    enabled: enabled && Boolean(type),
  });

/** 2.5 → '2.5', 3 → '3', 1.67 → '1.67' */
export const formatDays = (n: number) => String(Math.round(n * 100) / 100);

export const daysLabel = (n: number) => `${formatDays(n)} day${n === 1 ? '' : 's'}`;

export const STAGE_TEXT = { manager: 'With your team lead', hr: 'With HR' } as const;

export const LEDGER_LABEL: Record<LedgerEntry['kind'], string> = {
  accrual: 'Earned',
  usage: 'Taken',
  reversal: 'Given back',
  adjustment: 'Adjusted by HR',
  carry_in: 'Carried over',
  carry_out: 'Carried into next year',
  expiry: 'Lapsed',
};
