import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { AttendancePolicy, AttendanceRecord, TodayState } from '@/lib/types';

export const attendanceKeys = {
  today: ['attendance', 'today'] as const,
  policy: ['attendance', 'policy'] as const,
  mine: (month?: string) => ['attendance', 'mine', month ?? 'all'] as const,
  day: (date: string) => ['attendance', 'day', date] as const,
};

export const useTodayAttendance = () =>
  useQuery({
    queryKey: attendanceKeys.today,
    queryFn: () => api.get<TodayState>('/attendance/today'),
    refetchInterval: 60_000, // the window opens and closes on its own
  });

export const useAttendancePolicy = () =>
  useQuery({
    queryKey: attendanceKeys.policy,
    queryFn: () => api.get<AttendancePolicy>('/attendance/policy'),
    staleTime: 5 * 60_000,
  });

/** month: 'YYYY-MM' */
export const useMyAttendance = (month?: string) =>
  useQuery({
    queryKey: attendanceKeys.mine(month),
    queryFn: () => {
      const [year, m] = month ? month.split('-') : [];
      return api.get<{ attendances: AttendanceRecord[] }>('/attendance/my-attendance', {
        year,
        month: m ? Number(m) : undefined,
      });
    },
  });

/** Everyone's records for one day (admin, attendance:read). */
export const useDayAttendance = (date: string, enabled = true) =>
  useQuery({
    queryKey: attendanceKeys.day(date),
    queryFn: () =>
      api.get<{ attendances: AttendanceRecord[]; count: number }>(
        '/attendance/attendances',
        {
          date,
        },
      ),
    enabled,
    refetchInterval: 60_000,
  });

const geolocationMessages: Record<number, string> = {
  1: 'Location access is blocked. Allow location for this site in your browser settings, then try again.',
  2: "Your location couldn't be found. Turn on location services and try again.",
  3: 'Finding your location took too long. Try again.',
};

const currentPosition = () =>
  new Promise<{ lat: number; lng: number; accuracy: number }>((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(
        new Error(
          "This browser can't share your location, so clock-in isn't possible here.",
        ),
      );
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) =>
        resolve({
          lat: coords.latitude,
          lng: coords.longitude,
          accuracy: coords.accuracy,
        }),
      (err) =>
        reject(
          new Error(geolocationMessages[err.code] ?? "Your location couldn't be read."),
        ),
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 0 },
    );
  });

export interface ClockResponse {
  message: string;
  state?: { status?: string };
  attendance: AttendanceRecord;
}

/**
 * Clock in. What the server needs depends on the day [3.2]:
 * - a reception kiosk code (scanned QR) needs nothing else
 * - remote days and network-only offices need no location
 * - "location or network" tries location but goes ahead without it
 * - otherwise the device location is required
 */
export const useClockIn = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (
      opts: { kiosk?: string; policy?: Pick<AttendancePolicy, 'clockIn'> } = {},
    ) => {
      if (opts.kiosk) {
        return api.post<ClockResponse>('/attendance/clock-in', { kiosk: opts.kiosk });
      }
      const rules = opts.policy?.clockIn;
      if (rules && !rules.needsLocation) {
        return api.post<ClockResponse>('/attendance/clock-in', {});
      }
      if (rules?.method === 'location_or_network') {
        const position = await currentPosition().catch(() => ({}));
        return api.post<ClockResponse>('/attendance/clock-in', position);
      }
      return api.post<ClockResponse>('/attendance/clock-in', await currentPosition());
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['attendance'] }),
  });
};

export const useClockOut = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<ClockResponse>('/attendance/clock-out'),
    onSettled: () => qc.invalidateQueries({ queryKey: ['attendance'] }),
  });
};
