import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { Deductions, Leave, Notification, Payroll, Task } from '@/lib/types';

export const useMyTasks = () =>
  useQuery({
    queryKey: ['tasks', 'mine'],
    queryFn: async () => (await api.get<{ tasks: Task[] }>('/tasks/my-tasks')).tasks,
  });

export const useMyLeaves = () =>
  useQuery({
    queryKey: ['leave', 'mine'],
    queryFn: async () => (await api.get<{ leaves: Leave[] }>('/leave/my-leaves')).leaves,
  });

export const useMyNotifications = () =>
  useQuery({
    queryKey: ['notifications', 'mine'],
    queryFn: async () =>
      (await api.get<{ data: Notification[] }>('/notifications/get-notification')).data,
  });

export const useMyDeductions = (month?: string) =>
  useQuery({
    queryKey: ['payroll', 'deductions', month ?? 'current'],
    queryFn: () => api.get<Deductions>('/payroll/me/deductions', { month }),
  });

export const useMyPayrolls = () =>
  useQuery({
    queryKey: ['payroll', 'mine'],
    queryFn: async () => (await api.get<{ payrolls: Payroll[] }>('/payroll/me')).payrolls,
  });
