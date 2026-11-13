import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { useDirectory } from '@/features/people/hooks';

/** Recruitment, onboarding and offboarding [3.6]. */

export type ReqStatus =
  | 'draft'
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'open'
  | 'on_hold'
  | 'filled'
  | 'closed';
export type Stage =
  'applied' | 'screening' | 'interview' | 'offer' | 'hired' | 'rejected' | 'withdrawn';
export type EmploymentType = 'full_time' | 'part_time' | 'contract' | 'intern';

export interface NamedRef {
  _id: string;
  name: string;
}
export interface Requisition {
  _id: string;
  title: string;
  department: NamedRef | string;
  hiringManager?: NamedRef | string | null;
  headcount: number;
  employmentType: EmploymentType;
  grade?: string;
  salaryMin?: number | null;
  salaryMax?: number | null;
  location?: string;
  reason: 'new_role' | 'replacement';
  justification?: string;
  description?: string;
  requirements?: string;
  status: ReqStatus;
  decision?: { by?: { name?: string }; at?: string; note?: string };
  public: boolean;
  slug?: string;
  postedAt?: string;
  hired: number;
  requestedBy?: { id?: string; name?: string };
  stages?: Partial<Record<Stage, number>>;
  updatedAt?: string;
}
export interface Candidate {
  _id: string;
  name: string;
  email: string;
  phone?: string;
  source: 'careers' | 'referral' | 'agency' | 'direct' | 'internal';
  referredBy?: NamedRef | string | null;
  profileUrl?: string;
  cv?: { originalName?: string; bytes?: number } | null;
}
export interface ApplicationRow {
  _id: string;
  candidate: Candidate;
  stage: Stage;
  updatedAt: string;
  createdAt: string;
}
export interface Scorecard {
  interviewer: string;
  interviewerName?: string;
  ratings: Array<{ criterion: string; rating: number }>;
  recommendation: 'strong_yes' | 'yes' | 'no' | 'strong_no';
  notes?: string;
  submittedAt: string;
}
export interface Interview {
  _id: string;
  application: string;
  title: string;
  scheduledAt: string;
  durationMinutes: number;
  mode: 'in_person' | 'video' | 'phone';
  location?: string;
  interviewers: NamedRef[];
  scorecards: Scorecard[];
  hiddenScorecards: number;
  status: 'scheduled' | 'completed' | 'cancelled';
}
export interface Offer {
  _id: string;
  jobTitle: string;
  department: string;
  grade?: string;
  employmentType: EmploymentType;
  salary: number;
  startDate: string;
  probationMonths: number;
  manager?: NamedRef | string | null;
  location?: string;
  expiresAt?: string | null;
  terms?: string;
  status: 'draft' | 'sent' | 'accepted' | 'declined' | 'withdrawn';
  sentAt?: string;
  respondedAt?: string;
  responseNote?: string;
  hiredStaff?: string | null;
}
export interface ApplicationDetail {
  application: {
    _id: string;
    stage: Stage;
    coverNote?: string;
    rejectionReason?: string;
    history?: Array<{ stage: Stage; at: string; by?: { name?: string }; note?: string }>;
    notes?: Array<{ _id: string; text: string; by?: { name?: string }; at: string }>;
    createdAt?: string;
  };
  requisition: Requisition;
  candidate: Candidate;
  interviews: Interview[];
  offers: Offer[];
  otherApplications: Array<{
    _id: string;
    stage: Stage;
    requisition: { _id: string; title: string };
  }>;
  canRun: boolean;
  canManage: boolean;
}
export interface MyInterview {
  _id: string;
  application: string;
  title: string;
  scheduledAt: string;
  durationMinutes: number;
  mode: Interview['mode'];
  location?: string;
  status: Interview['status'];
  candidate: NamedRef;
  requisition: { _id: string; title: string };
  scorecardSent: boolean;
}
export type ItemOwner = 'hr' | 'it' | 'manager' | 'buddy' | 'employee' | 'finance';
export interface ChecklistItem {
  _id: string;
  title: string;
  description?: string;
  owner: ItemOwner;
  dueDate?: string;
  done: boolean;
  doneAt?: string;
  doneBy?: { name?: string };
  note?: string;
  canTick: boolean;
}
export interface Checklist {
  _id: string;
  kind: 'onboarding' | 'offboarding';
  staff: NamedRef & { jobTitle?: string; email?: string };
  date: string;
  manager?: NamedRef | null;
  buddy?: NamedRef | null;
  reason?: string | null;
  items: ChecklistItem[];
  status: 'open' | 'complete' | 'cancelled';
  exitInterview?: {
    reasons?: string[];
    comments?: string;
    wouldRecommend?: boolean;
    wouldReturn?: boolean;
    by?: { name?: string };
    at?: string;
  };
}
export interface ChecklistRow {
  _id: string;
  kind: Checklist['kind'];
  staff: NamedRef & { jobTitle?: string };
  buddy?: NamedRef | null;
  date: string;
  reason?: string | null;
  status: Checklist['status'];
  total: number;
  done: number;
  overdue: number;
}
export interface ChecklistTemplate {
  _id: string;
  kind: Checklist['kind'];
  name: string;
  items: Array<{
    _id?: string;
    title: string;
    description?: string;
    owner: ItemOwner;
    dueOffsetDays: number;
  }>;
}
export interface OpenJob {
  _id: string;
  title: string;
  department: NamedRef;
  employmentType: EmploymentType;
  location?: string;
  description?: string;
  requirements?: string;
  postedAt?: string;
  public: boolean;
  slug?: string;
}

// ---------- labels ----------

export const REQ_LABEL: Record<ReqStatus, string> = {
  draft: 'Draft',
  pending: 'Waiting for approval',
  approved: 'Approved',
  rejected: 'Not approved',
  open: 'Open',
  on_hold: 'On hold',
  filled: 'Filled',
  closed: 'Closed',
};
export const STAGE_LABEL: Record<Stage, string> = {
  applied: 'Applied',
  screening: 'Screening',
  interview: 'Interview',
  offer: 'Offer',
  hired: 'Hired',
  rejected: 'Rejected',
  withdrawn: 'Withdrawn',
};
export const PIPELINE: Stage[] = ['applied', 'screening', 'interview', 'offer', 'hired'];
export const TYPE_LABEL: Record<EmploymentType, string> = {
  full_time: 'Full-time',
  part_time: 'Part-time',
  contract: 'Contract',
  intern: 'Internship',
};
export const OWNER_LABEL: Record<ItemOwner, string> = {
  hr: 'HR',
  it: 'IT',
  manager: 'Manager',
  buddy: 'Buddy',
  employee: 'New starter',
  finance: 'Finance',
};
export const RECOMMENDATION_LABEL: Record<Scorecard['recommendation'], string> = {
  strong_yes: 'Strong yes',
  yes: 'Yes',
  no: 'No',
  strong_no: 'Strong no',
};
export const SOURCE_LABEL: Record<Candidate['source'], string> = {
  careers: 'Careers page',
  referral: 'Referral',
  agency: 'Agency',
  direct: 'Added by HR',
  internal: 'Internal',
};

export const nameOf = (v: unknown) =>
  typeof v === 'object' && v && 'name' in v ? String((v as NamedRef).name) : '';
export const idOf = (v: unknown) =>
  typeof v === 'object' && v && '_id' in v
    ? String((v as NamedRef)._id)
    : String(v ?? '');

// ---------- queries ----------

export const hiringKeys = {
  all: ['hiring'] as const,
  requisitions: ['hiring', 'requisitions'] as const,
  requisition: (id: string) => ['hiring', 'requisition', id] as const,
  application: (id: string) => ['hiring', 'application', id] as const,
  interviews: ['hiring', 'interviews'] as const,
  jobs: ['hiring', 'jobs'] as const,
  checklists: (kind: string, status: string) =>
    ['hiring', 'checklists', kind, status] as const,
  myChecklists: ['hiring', 'checklists', 'mine'] as const,
  checklist: (id: string) => ['hiring', 'checklist', id] as const,
  templates: ['hiring', 'templates'] as const,
};

export const useRequisitions = (enabled = true) =>
  useQuery({
    queryKey: hiringKeys.requisitions,
    queryFn: () =>
      api.get<{ requisitions: Requisition[]; canApprove: boolean; canManage: boolean }>(
        '/recruitment/requisitions',
      ),
    enabled,
  });

export const useRequisition = (id: string) =>
  useQuery({
    queryKey: hiringKeys.requisition(id),
    queryFn: () =>
      api.get<{
        requisition: Requisition;
        applications: ApplicationRow[];
        canManage: boolean;
        canRun: boolean;
        canApprove: boolean;
      }>(`/recruitment/requisitions/${id}`),
  });

export const useApplication = (id: string) =>
  useQuery({
    queryKey: hiringKeys.application(id),
    queryFn: () => api.get<ApplicationDetail>(`/recruitment/applications/${id}`),
  });

export const useMyInterviews = () =>
  useQuery({
    queryKey: hiringKeys.interviews,
    queryFn: async () =>
      (await api.get<{ interviews: MyInterview[] }>('/recruitment/interviews/mine'))
        .interviews,
  });

export const useOpenJobs = () =>
  useQuery({
    queryKey: hiringKeys.jobs,
    queryFn: async () => (await api.get<{ jobs: OpenJob[] }>('/recruitment/jobs')).jobs,
  });

export const useChecklists = (kind: string, status = 'open', enabled = true) =>
  useQuery({
    queryKey: hiringKeys.checklists(kind, status),
    queryFn: async () =>
      (
        await api.get<{ checklists: ChecklistRow[] }>('/recruitment/checklists', {
          kind,
          status,
        })
      ).checklists,
    enabled,
  });

export const useMyChecklists = () =>
  useQuery({
    queryKey: hiringKeys.myChecklists,
    queryFn: async () =>
      (await api.get<{ checklists: Checklist[] }>('/recruitment/checklists/mine'))
        .checklists,
  });

export const useChecklist = (id: string) =>
  useQuery({
    queryKey: hiringKeys.checklist(id),
    queryFn: () =>
      api.get<{ checklist: Checklist; canManage: boolean }>(
        `/recruitment/checklists/${id}`,
      ),
  });

export const useChecklistTemplates = (enabled = true) =>
  useQuery({
    queryKey: hiringKeys.templates,
    queryFn: async () =>
      (
        await api.get<{ templates: ChecklistTemplate[] }>(
          '/recruitment/checklist-templates',
        )
      ).templates,
    enabled,
  });

/** A mutation that refreshes all hiring queries and toasts. */
export const useHiringMutation = <V, R = unknown>(
  fn: (vars: V) => Promise<R>,
  success?: string | ((vars: V, result: R) => string),
  onDone?: (result: R) => void,
) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (result, vars) => {
      qc.invalidateQueries({ queryKey: hiringKeys.all });
      if (success)
        toast.success(typeof success === 'function' ? success(vars, result) : success);
      onDone?.(result);
    },
    onError: (e) => toast.error(e.message),
  });
};

/** People and departments from the directory (readable by everyone signed in). */
export const usePeopleAndDepartments = () => {
  const dir = useDirectory();
  return useMemo(() => {
    const people = (dir.data ?? []).map((p) => ({ _id: p._id, name: p.name }));
    const depts = new Map<string, string>();
    for (const p of dir.data ?? []) {
      if (p.department && typeof p.department === 'object')
        depts.set(p.department._id, p.department.name);
    }
    return {
      people,
      departments: [...depts]
        .map(([_id, name]) => ({ _id, name }))
        .sort((a, b) => a.name.localeCompare(b.name)),
      loading: dir.isPending,
    };
  }, [dir.data, dir.isPending]);
};
