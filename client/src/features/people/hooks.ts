import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { sentence } from '@/lib/format';
import type {
  ChangeRequest,
  DirectoryPerson,
  DocumentCategory,
  EmployeeDocument,
  EmployeeProfile,
  EmploymentEvent,
  EmploymentEventType,
  EmploymentStage,
  EmploymentType,
  ExitReason,
  PeopleAlerts,
  Staff,
} from '@/lib/types';

// ---------- labels (sentence case, plain words) ----------

export const EMPLOYMENT_TYPE_LABEL: Record<EmploymentType, string> = {
  full_time: 'Full time',
  part_time: 'Part time',
  contract: 'Contract',
  intern: 'Intern',
};

export const STAGE_LABEL: Record<EmploymentStage, string> = {
  probation: 'On probation',
  confirmed: 'Confirmed',
  suspended: 'Suspended',
};

export const EVENT_LABEL: Record<EmploymentEventType, string> = {
  hired: 'Joined',
  confirmed: 'Confirmed',
  probation_extended: 'Probation extended',
  promoted: 'Promoted',
  transferred: 'Transferred',
  salary_change: 'Salary changed',
  suspended: 'Suspended',
  reinstated: 'Reinstated',
  exited: 'Left',
  rejoined: 'Rejoined',
};

export const EXIT_REASON_LABEL: Record<ExitReason, string> = {
  resignation: 'Resigned',
  termination: 'Terminated',
  end_of_contract: 'End of contract',
  retirement: 'Retired',
  other: 'Other',
};

export const DOCUMENT_CATEGORY_LABEL: Record<DocumentCategory, string> = {
  offer_letter: 'Offer letter',
  contract: 'Contract',
  id: 'ID',
  certificate: 'Certificate',
  policy: 'Signed policy',
  other: 'Other',
};

export const FIELD_LABEL: Record<string, string> = {
  jobTitle: 'Job title',
  grade: 'Grade',
  salary: 'Salary',
  department: 'Department',
  manager: 'Manager',
  workLocation: 'Work location',
  employmentStage: 'Stage',
  employmentType: 'Employment type',
  probationEndDate: 'Probation ends',
  status: 'Status',
  // profile fields (change requests)
  dateOfBirth: 'Date of birth',
  maritalStatus: 'Marital status',
  nationality: 'Nationality',
  stateOfOrigin: 'State of origin',
  personalEmail: 'Personal email',
  address: 'Home address',
  emergencyContacts: 'Emergency contacts',
  nextOfKin: 'Next of kin',
  bank: 'Bank details',
  pension: 'Pension',
  taxId: 'Tax ID (TIN)',
  nhfNumber: 'NHF number',
};

// ---------- queries ----------

export const usePersonProfile = (id: string, reveal = false) =>
  useQuery({
    queryKey: ['admin', 'people', id, 'profile', { reveal }],
    queryFn: async () =>
      (
        await api.get<{ profile: EmployeeProfile }>(`/people/${id}/profile`, {
          reveal: reveal ? 1 : undefined,
        })
      ).profile,
    // Revealed numbers aren't kept around
    gcTime: reveal ? 0 : undefined,
    staleTime: reveal ? 0 : 30_000,
  });

export const usePersonEvents = (id: string) =>
  useQuery({
    queryKey: ['admin', 'people', id, 'events'],
    queryFn: async () =>
      (await api.get<{ events: EmploymentEvent[] }>(`/people/${id}/events`)).events,
  });

export const usePersonDocuments = (id: string, enabled = true) =>
  useQuery({
    queryKey: ['admin', 'people', id, 'documents'],
    queryFn: async () =>
      (await api.get<{ documents: EmployeeDocument[] }>(`/people/${id}/documents`))
        .documents,
    enabled,
  });

export const usePeopleAlerts = (enabled = true) =>
  useQuery({
    queryKey: ['admin', 'people', 'alerts'],
    queryFn: () => api.get<PeopleAlerts>('/people/alerts'),
    enabled,
    staleTime: 60_000,
  });

export const useChangeRequests = (status: string, enabled = true) =>
  useQuery({
    queryKey: ['admin', 'people', 'change-requests', status],
    queryFn: async () =>
      (
        await api.get<{ requests: ChangeRequest[] }>('/people/change-requests', {
          status,
        })
      ).requests,
    enabled,
  });

export const useDirectory = () =>
  useQuery({
    queryKey: ['directory'],
    queryFn: async () =>
      (await api.get<{ people: DirectoryPerson[] }>('/people/directory')).people,
    staleTime: 5 * 60_000,
  });

export interface MyProfile {
  employment: Staff;
  profile: EmployeeProfile;
}

export const useMyProfile = () =>
  useQuery({
    queryKey: ['me', 'hr-profile'],
    queryFn: () => api.get<MyProfile>('/people/me/profile'),
  });

export const useMyChangeRequests = () =>
  useQuery({
    queryKey: ['me', 'change-requests'],
    queryFn: async () =>
      (await api.get<{ requests: ChangeRequest[] }>('/people/me/change-requests'))
        .requests,
  });

export const useMyDocuments = () =>
  useQuery({
    queryKey: ['me', 'documents'],
    queryFn: async () =>
      (await api.get<{ documents: EmployeeDocument[] }>('/people/me/documents'))
        .documents,
  });

export const useMyEvents = () =>
  useQuery({
    queryKey: ['me', 'events'],
    queryFn: async () =>
      (await api.get<{ events: EmploymentEvent[] }>('/people/me/events')).events,
  });

/**
 * Download a document through a short-lived signed link. The link is an
 * attachment, so the browser downloads it without leaving the page (and a
 * pop-up blocker can't stop it, unlike window.open after an await).
 */
export const openDocument = async (id: string) => {
  const { url } = await api.get<{ url: string }>(`/people/documents/${id}/download`);
  window.location.assign(url);
};

export const managerName = (m: Staff['manager']) =>
  typeof m === 'object' && m ? m.name : null;

export const formatBytes = (n?: number) =>
  n == null
    ? ''
    : n < 1024 * 1024
      ? `${Math.max(1, Math.round(n / 1024))} KB`
      : `${(n / 1024 / 1024).toFixed(1)} MB`;

export const newPassword = () => {
  // Readable temporary password: two words + digits (person changes it at first sign-in)
  const words = [
    'river',
    'kola',
    'harmattan',
    'zuma',
    'niger',
    'adire',
    'baobab',
    'jollof',
    'savanna',
    'eko',
  ];
  const pick = () => words[crypto.getRandomValues(new Uint32Array(1))[0] % words.length];
  const n = 100 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900);
  return `${sentence(pick())}-${pick()}-${n}`;
};
