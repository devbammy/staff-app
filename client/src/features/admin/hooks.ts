import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { Staff } from '@/lib/types';

export interface Department {
  _id: string;
  name: string;
  teamLead?: { _id: string; name: string; email?: string } | null;
  members: Array<{ _id: string; name: string; email?: string; role?: string }>;
  schedule?: string | null;
}

export const useDepartments = (enabled = true) =>
  useQuery({
    queryKey: ['admin', 'departments'],
    queryFn: async () =>
      (await api.get<{ data: Department[] }>('/departments/get-all')).data,
    enabled,
    staleTime: 60_000,
  });

/** Every active person (for pickers). */
export const useStaffOptions = (enabled = true) =>
  useQuery({
    queryKey: ['admin', 'staff', 'all'],
    queryFn: async () =>
      (await api.get<{ staff: Staff[] }>('/admin/get-all-staff')).staff,
    enabled,
    staleTime: 60_000,
  });

export const deptName = (d: Staff['department']) =>
  typeof d === 'object' && d ? d.name : null;

export const ROLE_LABEL: Record<string, string> = {
  staff: 'Staff',
  manager: 'Team lead',
  siwes: 'SIWES',
  admin: 'System',
};

export const ADMIN_ROLE_LABEL: Record<string, string> = {
  super_admin: 'Super admin',
  hr_admin: 'HR',
  finance: 'Finance',
};

/** Save a Blob as a file download. */
export const downloadBlob = (blob: Blob, filename: string) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
};
