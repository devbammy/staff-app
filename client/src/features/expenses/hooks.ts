import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '@/lib/api';

/** Expense claims [3.8]. */

export type ClaimStatus =
  'draft' | 'pending' | 'approved' | 'rejected' | 'paid' | 'cancelled';
export interface ClaimLine {
  _id: string;
  date: string;
  category: string;
  description: string;
  amount: number;
  receipt: { originalName?: string; bytes?: number } | null;
}
export interface Claim {
  _id: string;
  staff: string | { _id: string; name: string; jobTitle?: string };
  title: string;
  lines: ClaimLine[];
  total: number;
  status: ClaimStatus;
  stage: 'manager' | 'finance' | null;
  manager?: string | { _id: string; name: string } | null;
  approvals: Array<{
    level: 'manager' | 'finance';
    decision: 'approved' | 'rejected';
    by?: { name?: string };
    note?: string;
    at: string;
  }>;
  submittedAt?: string;
  payMonth?: string | null;
  paidAt?: string;
  createdAt: string;
}
export type ClaimRow = Pick<
  Claim,
  | '_id'
  | 'staff'
  | 'title'
  | 'total'
  | 'status'
  | 'stage'
  | 'submittedAt'
  | 'payMonth'
  | 'paidAt'
  | 'manager'
  | 'createdAt'
>;

export const EXPENSE_CATEGORY: Record<string, string> = {
  transport: 'Transport',
  travel: 'Travel',
  accommodation: 'Accommodation',
  meals: 'Meals',
  phone_internet: 'Phone and internet',
  supplies: 'Office supplies',
  training: 'Training',
  client_entertainment: 'Client entertainment',
  other: 'Other',
};

export const expenseKeys = {
  all: ['expenses'] as const,
  mine: ['expenses', 'mine'] as const,
  team: ['expenses', 'team'] as const,
  claim: (id: string) => ['expenses', 'claim', id] as const,
  list: (status: string, month: string) => ['expenses', 'all', status, month] as const,
};

export const useMyClaims = () =>
  useQuery({
    queryKey: expenseKeys.mine,
    queryFn: async () => (await api.get<{ claims: Claim[] }>('/expenses/mine')).claims,
  });

export const useTeamClaims = (enabled = true) =>
  useQuery({
    queryKey: expenseKeys.team,
    queryFn: async () => (await api.get<{ claims: ClaimRow[] }>('/expenses/team')).claims,
    enabled,
  });

export const useClaim = (id: string) =>
  useQuery({
    queryKey: expenseKeys.claim(id),
    queryFn: () =>
      api.get<{
        claim: Claim;
        canDecide: boolean;
        isFinance: boolean;
        nextMonth: string | null;
      }>(`/expenses/${id}`),
  });

export const useAllClaims = (status: string, month: string) =>
  useQuery({
    queryKey: expenseKeys.list(status, month),
    queryFn: () =>
      api.get<{
        claims: ClaimRow[];
        totals: Record<string, { count: number; total: number }>;
        canDecide: boolean;
      }>('/expenses', { status, month: month || undefined }),
  });

export const useExpenseMutation = <V, R = unknown>(
  fn: (vars: V) => Promise<R>,
  success?: string | ((vars: V, result: R) => string),
  onDone?: (result: R) => void,
) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (result, vars) => {
      qc.invalidateQueries({ queryKey: expenseKeys.all });
      qc.invalidateQueries({ queryKey: ['payroll'] });
      if (success)
        toast.success(typeof success === 'function' ? success(vars, result) : success);
      onDone?.(result);
    },
    onError: (e) => toast.error(e.message),
  });
};
