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

/** My announcements, in the shape Today uses [3.7] */
export const useMyNotifications = () =>
  useQuery({
    queryKey: ['notifications', 'mine'],
    queryFn: async (): Promise<Notification[]> =>
      (
        await api.get<{
          announcements: Array<{
            _id: string;
            title: string;
            body: string;
            readAt: string | null;
            createdAt: string;
          }>;
        }>('/announcements/mine')
      ).announcements.map((a) => ({
        _id: a._id,
        title: a.title,
        message: a.body,
        isRead: Boolean(a.readAt),
        createdAt: a.createdAt,
      })),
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
