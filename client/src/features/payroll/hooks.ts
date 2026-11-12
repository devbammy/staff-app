import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type {
  DeptReportRow,
  Loan,
  PayItem,
  PayStructure,
  Payroll,
  PayrollConfig,
  PayrollRun,
  StatutoryReport,
} from '@/lib/types';

export const payrollKeys = {
  runs: ['payroll', 'runs'] as const,
  run: (id: string) => ['payroll', 'runs', id] as const,
  report: (id: string) => ['payroll', 'runs', id, 'report'] as const,
  config: ['payroll', 'config'] as const,
  loans: (status: string) => ['payroll', 'loans', status] as const,
  items: (month: string) => ['payroll', 'items', month] as const,
  structure: (id: string) => ['payroll', 'structure', id] as const,
};

export const useRuns = () =>
  useQuery({
    queryKey: payrollKeys.runs,
    queryFn: async () => (await api.get<{ runs: PayrollRun[] }>('/payroll/runs')).runs,
  });

export const useRun = (id: string) =>
  useQuery({
    queryKey: payrollKeys.run(id),
    queryFn: () =>
      api.get<{
        run: PayrollRun;
        payslips: Payroll[];
        rules: { version: number; newerVersion: number | null };
      }>(`/payroll/runs/${id}`),
  });

export const useRunReport = (id: string, enabled = true) =>
  useQuery({
    queryKey: payrollKeys.report(id),
    queryFn: () =>
      api.get<{ byDepartment: DeptReportRow[]; statutory: StatutoryReport | null }>(
        `/payroll/runs/${id}/report`,
      ),
    enabled,
  });

export const usePayrollConfig = () =>
  useQuery({
    queryKey: payrollKeys.config,
    queryFn: async () =>
      (await api.get<{ versions: PayrollConfig[] }>('/payroll/config')).versions,
  });

export const useLoans = (status: string) =>
  useQuery({
    queryKey: payrollKeys.loans(status),
    queryFn: async () =>
      (await api.get<{ loans: Loan[] }>('/payroll/loans', { status })).loans,
  });

export const usePayItems = (month: string, enabled = true) =>
  useQuery({
    queryKey: payrollKeys.items(month),
    queryFn: async () =>
      (await api.get<{ items: PayItem[] }>('/payroll/items', { month })).items,
    enabled,
  });

export const useStructure = (staffId: string, enabled = true) =>
  useQuery({
    queryKey: payrollKeys.structure(staffId),
    queryFn: () =>
      api.get<{ structure: PayStructure; derived: boolean; total: number }>(
        `/payroll/structure/${staffId}`,
      ),
    enabled,
  });

export const RUN_STATUS_LABEL: Record<PayrollRun['status'], string> = {
  draft: 'Draft',
  review: 'In review',
  approved: 'Approved',
  locked: 'Paid',
};

export const RUN_STATUS_TONE = {
  draft: 'neutral',
  review: 'late',
  approved: 'adire',
  locked: 'ontime',
} as const;

export const PAY_ITEM_LABEL: Record<PayItem['kind'], string> = {
  bonus: 'Bonus',
  reimbursement: 'Reimbursement',
  allowance: 'Allowance',
  deduction: 'Deduction',
};

/** 0.075 → '7.5%' */
export const pct = (r: number) => `${Math.round(r * 10000) / 100}%`;

/** Download a payslip PDF (or any file) through the API. */
export const downloadFile = async (
  path: string,
  filename: string,
  query?: Record<string, string>,
) => {
  const blob = await api.blob(path, query);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
};
