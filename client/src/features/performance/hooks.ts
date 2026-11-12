import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '@/lib/api';

/** Performance management [3.5]: cycles, reviews, goals, 360 feedback, plans. */

export type Stage = 'self' | 'manager' | 'calibration' | 'done';
export type CycleStatus = 'draft' | 'open' | 'calibration' | 'closed';

export interface Competency {
  key: string;
  name: string;
  description?: string;
}
export interface ReviewTemplate {
  _id: string;
  name: string;
  competencies: Competency[];
  selfReview: boolean;
  includeGoals: boolean;
  peerFeedback: boolean;
}
export interface Ref {
  _id: string;
  name: string;
  jobTitle?: string;
}
export interface ReviewCycle {
  _id: string;
  name: string;
  kind: 'quarterly' | 'annual' | 'custom';
  periodStart: string;
  periodEnd: string;
  selfDue?: string | null;
  managerDue?: string | null;
  status: CycleStatus;
  template: string | { _id: string; name: string };
  templateSnapshot?: Omit<ReviewTemplate, '_id'>;
  departments: Array<{ _id: string; name: string }> | string[];
  stages?: Partial<Record<Stage, number>>;
  launchedAt?: string;
  closedAt?: string;
}
export interface RatingEntry {
  key: string;
  rating: number;
  comment?: string | null;
}
export interface Evidence {
  tasks: { total: number; completed: number; onTimeRate: number | null; overdue: number };
  attendance: {
    present: number;
    late: number;
    absent: number;
    leave: number;
    punctualityRate: number | null;
  };
}
export interface GoalLite {
  _id: string;
  title: string;
  progress: number;
  status: Goal['status'];
  dueDate?: string | null;
  weight?: number;
}
export interface Appraisal {
  _id: string;
  cycle:
    | string
    | Pick<
        ReviewCycle,
        '_id' | 'name' | 'kind' | 'periodStart' | 'periodEnd' | 'selfDue' | 'status'
      >;
  staff: string | Ref;
  manager?: string | Ref | null;
  stage: Stage;
  self?: { ratings?: RatingEntry[]; summary?: string; submittedAt?: string };
  managerReview?: {
    ratings?: RatingEntry[];
    summary?: string;
    overall?: number;
    by?: { name?: string };
    submittedAt?: string;
  };
  peers?: Array<{
    _id?: string;
    reviewer?: string;
    strengths?: string;
    improvements?: string;
    submittedAt?: string | null;
  }>;
  goalsSnapshot?: GoalLite[];
  inputs?: Evidence;
  calibration?: {
    finalRating?: number;
    note?: string;
    by?: { name?: string };
    at?: string;
  };
  acknowledgedAt?: string;
  employeeComment?: string;
}
export interface AppraisalView {
  appraisal: Appraisal;
  cycle: ReviewCycle;
  staff: Ref & { department?: { name: string } | null };
  manager: Ref | null;
  role: 'self' | 'manager' | 'hr' | 'peer';
  inputs?: Evidence;
  goals?: GoalLite[];
  peerNames?: Record<string, string>;
}
export interface KeyResult {
  _id?: string;
  title: string;
  target: number;
  current: number;
  unit?: string | null;
}
export interface Goal {
  _id: string;
  staff: string;
  title: string;
  description?: string;
  keyResults: KeyResult[];
  progress: number;
  weight: number;
  dueDate?: string | null;
  status: 'active' | 'done' | 'dropped';
}
export type PipStatus = 'active' | 'passed' | 'extended' | 'failed' | 'cancelled';
export interface Pip {
  _id: string;
  staff: string | Ref;
  manager?: string | Ref | null;
  reason: string;
  startDate: string;
  endDate: string;
  objectives: Array<{
    _id: string;
    title: string;
    measure?: string;
    status: 'open' | 'met' | 'not_met';
  }>;
  checkIns: Array<{ _id: string; date: string; note: string; by?: { name?: string } }>;
  status: PipStatus;
  outcomeNote?: string;
  closedAt?: string;
}
export interface FeedbackRequest {
  appraisal: string;
  cycle: { _id: string; name: string };
  staff: Ref;
  submittedAt: string | null;
}

export const STAGE_LABEL: Record<Stage, string> = {
  self: 'Self-review',
  manager: 'Manager review',
  calibration: 'Calibration',
  done: 'Finished',
};
export const CYCLE_LABEL: Record<CycleStatus, string> = {
  draft: 'Draft',
  open: 'Open',
  calibration: 'Calibration',
  closed: 'Closed',
};
export const RATING_LABEL = [
  '',
  'Below expectations',
  'Partly meets',
  'Meets',
  'Exceeds',
  'Outstanding',
];

export const nameOf = (v: unknown) =>
  typeof v === 'object' && v && 'name' in v ? String((v as Ref).name) : '';
export const idOf = (v: unknown) =>
  typeof v === 'object' && v && '_id' in v ? String((v as Ref)._id) : String(v ?? '');

export const perfKeys = {
  all: ['performance'] as const,
  mine: ['performance', 'mine'] as const,
  team: ['performance', 'team'] as const,
  appraisal: (id: string) => ['performance', 'appraisal', id] as const,
  cycles: ['performance', 'cycles'] as const,
  cycle: (id: string) => ['performance', 'cycle', id] as const,
  templates: ['performance', 'templates'] as const,
  pips: ['performance', 'pips'] as const,
  pip: (id: string) => ['performance', 'pip', id] as const,
  goals: (staff: string) => ['performance', 'goals', staff] as const,
};

export const useMyPerformance = () =>
  useQuery({
    queryKey: perfKeys.mine,
    queryFn: () =>
      api.get<{
        reviews: Appraisal[];
        feedbackRequests: FeedbackRequest[];
        goals: Goal[];
        pips: Pip[];
      }>('/performance/mine'),
  });

export const useTeamPerformance = () =>
  useQuery({
    queryKey: perfKeys.team,
    queryFn: () =>
      api.get<{ people: Ref[]; reviews: Appraisal[]; goals: Goal[]; pips: Pip[] }>(
        '/performance/team',
      ),
  });

export const useAppraisal = (id: string) =>
  useQuery({
    queryKey: perfKeys.appraisal(id),
    queryFn: () => api.get<AppraisalView>(`/performance/appraisals/${id}`),
    enabled: Boolean(id),
  });

export const useCycles = () =>
  useQuery({
    queryKey: perfKeys.cycles,
    queryFn: async () =>
      (await api.get<{ cycles: ReviewCycle[] }>('/performance/cycles')).cycles,
  });

export interface CycleRow {
  _id: string;
  staff: Ref & { department?: { name: string } | null };
  manager?: Ref | null;
  stage: Stage;
  self?: { submittedAt?: string };
  managerReview?: { overall?: number; submittedAt?: string };
  calibration?: { finalRating?: number; note?: string };
  peers?: Array<{ submittedAt?: string }>;
  acknowledgedAt?: string;
}
export const useCycle = (id: string) =>
  useQuery({
    queryKey: perfKeys.cycle(id),
    queryFn: () =>
      api.get<{
        cycle: ReviewCycle;
        appraisals: CycleRow[];
        distribution: Array<{ rating: number; proposed: number; final: number }>;
      }>(`/performance/cycles/${id}`),
  });

export const useTemplates = (enabled = true) =>
  useQuery({
    queryKey: perfKeys.templates,
    queryFn: async () =>
      (await api.get<{ templates: ReviewTemplate[] }>('/performance/templates'))
        .templates,
    enabled,
  });

export const usePips = () =>
  useQuery({
    queryKey: perfKeys.pips,
    queryFn: async () => (await api.get<{ pips: Pip[] }>('/performance/pips')).pips,
  });

export const usePip = (id: string) =>
  useQuery({
    queryKey: perfKeys.pip(id),
    queryFn: () => api.get<{ pip: Pip; canManage: boolean }>(`/performance/pips/${id}`),
  });

/** A mutation that refreshes every performance query and toasts. */
export const usePerfMutation = <V>(
  fn: (vars: V) => Promise<unknown>,
  success?: string | ((vars: V) => string),
  onDone?: () => void,
) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (_r, vars) => {
      qc.invalidateQueries({ queryKey: perfKeys.all });
      if (success) toast.success(typeof success === 'function' ? success(vars) : success);
      onDone?.();
    },
    onError: (e) => toast.error(e.message),
  });
};
