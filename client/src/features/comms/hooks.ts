import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import type { PageMeta } from '@/lib/types';

/** Engagement and communication [3.7]. */

export type Category =
  | 'approvals'
  | 'announcements'
  | 'leave'
  | 'pay'
  | 'performance'
  | 'hiring'
  | 'helpdesk'
  | 'policies'
  | 'celebrations';

export interface InboxItem {
  _id: string;
  category: Category;
  title: string;
  body?: string;
  link?: string;
  readAt: string | null;
  createdAt: string;
}
export interface Preferences {
  channels: Record<Category, { inApp: boolean; email: boolean }>;
  showBirthday: boolean;
  labels: Record<Category, string>;
  alwaysInApp: Category[];
}

export interface AnnouncementItem {
  _id: string;
  title: string;
  body: string;
  pinned: boolean;
  requiresAck: boolean;
  sender?: { name?: string };
  senderKind: 'hr' | 'team';
  createdAt: string;
  readAt: string | null;
  acknowledgedAt: string | null;
}
export interface AnnouncementStats {
  total: number;
  read: number;
  acknowledged: number;
  people: Array<{
    _id: string;
    name: string;
    department: string | null;
    readAt: string | null;
    ackAt: string | null;
  }>;
  departments: Array<{ name: string; total: number; read: number }>;
}
export interface ManagedAnnouncement {
  _id: string;
  title: string;
  audience: 'all' | 'departments' | 'roles';
  departments: Array<{ _id: string; name: string }>;
  roles: string[];
  requiresAck: boolean;
  pinned: boolean;
  status: 'published' | 'withdrawn';
  sender?: { name?: string };
  senderKind: 'hr' | 'team';
  createdAt: string;
  total: number;
  read: number;
  acknowledged: number;
}

export interface PolicyItem {
  _id: string;
  title: string;
  summary?: string;
  url?: string;
  file?: { bytes?: number } | null;
  version: number;
  versionNote?: string;
  requiresAck: boolean;
  publishedAt: string;
  acknowledgedAt: string | null;
  previouslyAcknowledged: boolean;
}
export interface PolicyReportRow {
  _id: string;
  title: string;
  version: number;
  publishedAt: string;
  requiresAck: boolean;
  total: number;
  acknowledged: number;
  waiting: Array<{ _id: string; name: string; department: string | null }>;
}

export type TicketStatus = 'open' | 'in_progress' | 'waiting' | 'resolved' | 'closed';
export type Priority = 'low' | 'normal' | 'high' | 'urgent';
export interface TicketMessage {
  _id?: string;
  senderRole: 'admin' | 'staff';
  message: string;
  author?: { id?: string; name?: string };
  internal?: boolean;
  createdAt: string;
}
export interface HelpTicket {
  _id: string;
  title: string;
  category: string;
  priority: Priority;
  status: TicketStatus;
  createdBy?: { _id: string; name: string; email?: string } | string;
  assignee?: { _id: string; name: string } | string | null;
  messages: TicketMessage[];
  responseDueAt?: string;
  resolveDueAt?: string;
  firstResponseAt?: string;
  resolvedAt?: string;
  responseBreached: boolean;
  resolveBreached: boolean;
  createdAt: string;
  updatedAt: string;
}

export type QuestionKind = 'scale' | 'enps' | 'choice' | 'text';
export interface SurveyQuestion {
  key: string;
  kind: QuestionKind;
  text: string;
  options: string[];
  required: boolean;
}
export interface MySurvey {
  _id: string;
  title: string;
  intro?: string;
  anonymous: boolean;
  closesAt?: string | null;
  questions: SurveyQuestion[];
  answered: boolean;
}
export interface SurveyRow {
  _id: string;
  title: string;
  anonymous: boolean;
  audience: 'all' | 'departments';
  status: 'draft' | 'open' | 'closed';
  opensAt?: string;
  closesAt?: string | null;
  invited: number;
  questionCount: number;
  createdAt: string;
}
export interface SurveyResults {
  survey: {
    _id: string;
    title: string;
    status: string;
    anonymous: boolean;
    questions: SurveyQuestion[];
  };
  invited: number;
  responses: number;
  minimum: number;
  hidden: boolean;
  questions?: Array<{
    key: string;
    kind: QuestionKind;
    text: string;
    answered: number;
    average?: number | null;
    enps?: number;
    counts?: Array<{ value: number | string; count: number }>;
    comments?: string[];
  }>;
  departments?: Array<{
    name: string;
    responses: number;
    hidden: boolean;
    averages: Array<{ key: string; average: number | null }>;
  }>;
}
export interface FeedbackThread {
  topic: string;
  message: string;
  day: string;
  status: 'new' | 'read' | 'answered' | 'closed';
  replies: Array<{ from: 'hr' | 'sender'; message: string; by?: string; day: string }>;
}
export interface FeedbackRow extends FeedbackThread {
  _id: string;
}
export interface Celebration {
  staff: {
    _id: string;
    name: string;
    jobTitle?: string | null;
    department?: string | null;
  };
  kind: 'birthday' | 'anniversary';
  date: string;
  years?: number;
  today: boolean;
}

export const commsKeys = {
  all: ['comms'] as const,
  inbox: ['comms', 'inbox'] as const,
  unread: ['comms', 'inbox', 'unread'] as const,
  prefs: ['comms', 'prefs'] as const,
  feed: ['comms', 'announcements', 'mine'] as const,
  announcement: (id: string) => ['comms', 'announcement', id] as const,
  manage: ['comms', 'announcements', 'manage'] as const,
  policies: ['comms', 'policies'] as const,
  policyReport: ['comms', 'policies', 'report'] as const,
  myTickets: ['comms', 'tickets', 'mine'] as const,
  ticket: (id: string) => ['comms', 'ticket', id] as const,
  queue: (f: object) => ['comms', 'tickets', 'queue', f] as const,
  agents: ['comms', 'tickets', 'agents'] as const,
  mySurveys: ['comms', 'surveys', 'mine'] as const,
  surveys: ['comms', 'surveys'] as const,
  results: (id: string) => ['comms', 'surveys', 'results', id] as const,
  feedback: (status: string) => ['comms', 'feedback', status] as const,
  celebrations: ['comms', 'celebrations'] as const,
};

export const useUnreadCount = () =>
  useQuery({
    queryKey: commsKeys.unread,
    queryFn: async () =>
      (await api.get<{ unread: number }>('/notifications/inbox/unread-count')).unread,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });

export const useInbox = (enabled = true) =>
  useQuery({
    queryKey: commsKeys.inbox,
    queryFn: () =>
      api.get<{ items: InboxItem[]; unread: number }>('/notifications/inbox', {
        limit: 50,
      }),
    enabled,
  });

export const usePreferences = () =>
  useQuery({
    queryKey: commsKeys.prefs,
    queryFn: () => api.get<Preferences>('/notifications/preferences'),
  });

export const useAnnouncementFeed = () =>
  useQuery({
    queryKey: commsKeys.feed,
    queryFn: async () =>
      (await api.get<{ announcements: AnnouncementItem[] }>('/announcements/mine'))
        .announcements,
  });

export const useAnnouncement = (id: string) =>
  useQuery({
    queryKey: commsKeys.announcement(id),
    queryFn: () =>
      api.get<{
        announcement: AnnouncementItem & { status: string; audience: string };
        stats: AnnouncementStats | null;
        recipient: boolean;
      }>(`/announcements/${id}`),
  });

export const useManagedAnnouncements = () =>
  useQuery({
    queryKey: commsKeys.manage,
    queryFn: async () =>
      (await api.get<{ announcements: ManagedAnnouncement[] }>('/announcements/manage'))
        .announcements,
  });

export const usePolicies = () =>
  useQuery({
    queryKey: commsKeys.policies,
    queryFn: async () =>
      (await api.get<{ policies: PolicyItem[] }>('/policies')).policies,
  });

export const usePolicyReport = () =>
  useQuery({
    queryKey: commsKeys.policyReport,
    queryFn: async () =>
      (await api.get<{ policies: PolicyReportRow[] }>('/policies/report')).policies,
  });

export const useMyTickets = () =>
  useQuery({
    queryKey: commsKeys.myTickets,
    queryFn: async () =>
      (await api.get<{ tickets: HelpTicket[] }>('/tickets/mine')).tickets,
  });

export const useTicket = (id: string | null) =>
  useQuery({
    queryKey: commsKeys.ticket(id ?? ''),
    queryFn: () => api.get<{ ticket: HelpTicket; canManage: boolean }>(`/tickets/${id}`),
    enabled: Boolean(id),
  });

export interface QueueFilter {
  status: string;
  assignee: string;
  category: string;
  overdue: boolean;
  page: number;
}
export const useTicketQueue = (f: QueueFilter, enabled = true) =>
  useQuery({
    queryKey: commsKeys.queue(f),
    queryFn: () =>
      api.get<{
        tickets: HelpTicket[];
        meta: PageMeta;
        summary: { open: number; overdue: number; unassigned: number; mine: number };
      }>('/tickets', {
        status: f.status,
        assignee: f.assignee || undefined,
        category: f.category || undefined,
        overdue: f.overdue ? '1' : undefined,
        page: f.page,
        limit: 20,
      }),
    enabled,
  });

export const useAgents = (enabled = true) =>
  useQuery({
    queryKey: commsKeys.agents,
    queryFn: async () =>
      (await api.get<{ agents: Array<{ _id: string; name: string }> }>('/tickets/agents'))
        .agents,
    enabled,
    staleTime: 5 * 60_000,
  });

export const useMySurveys = () =>
  useQuery({
    queryKey: commsKeys.mySurveys,
    queryFn: async () =>
      (await api.get<{ surveys: MySurvey[] }>('/engagement/surveys/mine')).surveys,
  });

export const useSurveys = () =>
  useQuery({
    queryKey: commsKeys.surveys,
    queryFn: async () =>
      (await api.get<{ surveys: SurveyRow[] }>('/engagement/surveys')).surveys,
  });

export const useSurveyResults = (id: string) =>
  useQuery({
    queryKey: commsKeys.results(id),
    queryFn: () => api.get<SurveyResults>(`/engagement/surveys/${id}/results`),
  });

export const useFeedbackInbox = (status: string) =>
  useQuery({
    queryKey: commsKeys.feedback(status),
    queryFn: async () =>
      (await api.get<{ feedback: FeedbackRow[] }>('/engagement/feedback', { status }))
        .feedback,
  });

export const useCelebrations = (days = 14) =>
  useQuery({
    queryKey: [...commsKeys.celebrations, days],
    queryFn: async () =>
      (
        await api.get<{ celebrations: Celebration[] }>('/engagement/celebrations', {
          days,
        })
      ).celebrations,
    staleTime: 10 * 60_000,
  });

/** A mutation that refreshes comms queries (and the old staff notification key) and toasts. */
export const useCommsMutation = <V, R = unknown>(
  fn: (vars: V) => Promise<R>,
  success?: string | ((vars: V, result: R) => string),
  onDone?: (result: R) => void,
) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (result, vars) => {
      qc.invalidateQueries({ queryKey: commsKeys.all });
      qc.invalidateQueries({ queryKey: ['notifications'] });
      if (success)
        toast.success(typeof success === 'function' ? success(vars, result) : success);
      onDone?.(result);
    },
    onError: (e) => toast.error(e.message),
  });
};

export const CATEGORY_LABEL: Record<string, string> = {
  it: 'IT and equipment',
  hr: 'HR question',
  payroll: 'Pay and payslips',
  leave: 'Leave',
  facilities: 'Office and facilities',
  idea: 'Idea',
  feedback: 'Feedback',
  complaint: 'Complaint',
  other: 'Something else',
  // Older tickets
  technical: 'IT and equipment',
  displeasure: 'Complaint',
  others: 'Something else',
};
export const PRIORITY_LABEL: Record<Priority, string> = {
  low: 'Low',
  normal: 'Normal',
  high: 'High',
  urgent: 'Urgent',
};
export const STATUS_LABEL: Record<TicketStatus, string> = {
  open: 'Open',
  in_progress: 'In progress',
  waiting: 'Waiting on requester',
  resolved: 'Resolved',
  closed: 'Closed',
};
