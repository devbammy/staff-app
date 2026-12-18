import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, PASSWORD_CHANGE_EVENT, SESSION_EXPIRED_EVENT } from '@/lib/api';
import type { Permission, Session } from '@/lib/types';

const SESSION_KEY = ['session'] as const;

/** Current signed-in user, or null. Backed by the httpOnly session cookie. */
export const useSession = () =>
  useQuery({
    queryKey: SESSION_KEY,
    queryFn: async (): Promise<Session | null> => {
      try {
        const { success: _s, ...session } = await api.get<Session & { success: boolean }>(
          '/auth/me',
        );
        return session;
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) return null;
        throw error;
      }
    },
    staleTime: 5 * 60_000,
    retry: (count, error) =>
      !(error instanceof ApiError && error.status < 500) && count < 2,
  });

type SignInResult =
  | (Session & { message: string; twoFactorRequired?: undefined })
  | { twoFactorRequired: true };

/** Password step. With two-step sign-in on, no session yet: ask for a code. */
export const useSignIn = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { email: string; password: string }) =>
      api.post<SignInResult>('/auth/login', body),
    onSuccess: (res) => {
      if (res.twoFactorRequired) return;
      const { message: _m, ...session } = res;
      qc.clear();
      qc.setQueryData(SESSION_KEY, session);
    },
  });
};

/** Code step after a correct password [Phase 4]. */
export const useVerifyTwoFactor = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { code: string }) =>
      api.post<Session & { message: string }>('/auth/2fa/verify', body),
    onSuccess: ({ message: _m, ...session }) => {
      qc.clear();
      qc.setQueryData(SESSION_KEY, session);
    },
  });
};

export const useSignOut = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post('/auth/logout'),
    onSettled: () => {
      qc.clear();
      qc.setQueryData(SESSION_KEY, null);
    },
  });
};

export const useChangePassword = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { currentPassword: string; newPassword: string }) =>
      api.post<Session & { message: string }>('/auth/change-password', body),
    onSuccess: ({ message: _m, ...session }) => qc.setQueryData(SESSION_KEY, session),
  });
};

/** Re-check the session when the API reports it expired or needs a password change. */
export const useSessionEvents = () => {
  const qc = useQueryClient();
  useEffect(() => {
    const refresh = () => qc.invalidateQueries({ queryKey: SESSION_KEY });
    window.addEventListener(SESSION_EXPIRED_EVENT, refresh);
    window.addEventListener(PASSWORD_CHANGE_EVENT, refresh);
    return () => {
      window.removeEventListener(SESSION_EXPIRED_EVENT, refresh);
      window.removeEventListener(PASSWORD_CHANGE_EVENT, refresh);
    };
  }, [qc]);
};

export const can = (session: Session | null | undefined, permission: Permission) =>
  Boolean(session?.permissions?.includes(permission));

/** Seeded system admin accounts have no staff self-service (no clock-in, pay…). */
export const isEmployee = (session: Session | null | undefined) =>
  Boolean(session && session?.user?.role !== 'admin');
