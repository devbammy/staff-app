import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TodayPage } from '@/features/staff/TodayPage';
import { AttendancePage } from '@/features/staff/AttendancePage';
import { TimesheetPage } from '@/features/time/TimesheetPage';
import { TeamApprovalsPage } from '@/features/time/ApprovalsPage';
import { allItems } from '@/components/shell/nav';
import { mockApi, renderAt, session } from './utils';

const WINDOW = {
  opensAt: '2030-01-07T07:30:00.000Z',
  lateAt: '2030-01-07T08:15:00.000Z',
  closesAt: '2030-01-07T08:30:00.000Z',
  absentAt: '2030-01-07T09:00:00.000Z',
  endsAt: '2030-01-07T16:00:00.000Z',
};

const policy = (over: Record<string, unknown> = {}) => ({
  workDate: '2030-01-07',
  isWeekend: false,
  now: '2030-01-07T07:50:00.000Z',
  window: WINDOW,
  times: {
    clockInOpens: '08:30',
    lateAfter: '09:15',
    clockInCloses: '09:30',
    absentJobAt: '10:00',
    endsAt: '17:00',
  },
  penalties: { late: 500, absent: 500 },
  offices: [{ name: 'Head office', radiusMeters: 1000 }],
  leave: { backdatableTypes: [], maxBackdateDays: 14, maxRequestDays: 120 },
  day: { kind: 'work', mode: 'office', holiday: null, schedule: 'Standard hours' },
  clockIn: { method: 'location', needsLocation: true, kiosk: true },
  ...over,
});

/** Answers for everything the Today page loads. */
const todayApi =
  (p: ReturnType<typeof policy>, today: Record<string, unknown>) =>
  ({ path, method }: { path: string; method: string }) => {
    if (path === '/auth/me') return { body: { success: true, ...session() } };
    if (path === '/attendance/today') return { body: { window: WINDOW, ...today } };
    if (path === '/attendance/policy') return { body: p };
    if (path === '/attendance/my-attendance') return { body: { attendances: [] } };
    if (path === '/attendance/clock-in' && method === 'POST')
      return {
        status: 201,
        body: {
          message: 'ok',
          attendance: {
            _id: 'a',
            date: '2030-01-07',
            status: 'present',
            clockInTime: '2030-01-07T07:52:00Z',
          },
        },
      };
    if (path === '/tasks/my-tasks') return { body: { tasks: [] } };
    if (path === '/leave/my-leaves') return { body: { leaves: [] } };
    if (path === '/notifications/get-notification') return { body: { data: [] } };
    if (path === '/payroll/me/deductions') return { body: { total: 0, items: [] } };
    return undefined;
  };

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Today: the day plan [3.2]', () => {
  it('says so on a public holiday and offers no clock-in', async () => {
    mockApi(
      todayApi(
        policy({
          day: {
            kind: 'holiday',
            mode: null,
            holiday: { name: 'Democracy Day' },
            schedule: 'Standard hours',
          },
        }),
        { status: 'holiday', canClockIn: false, canClockOut: false },
      ),
    );
    renderAt(<TodayPage />, { path: '/staff' });
    expect(
      await screen.findByText('Today is Democracy Day. No clock-in needed.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Clock in' })).not.toBeInTheDocument();
  });

  it('clocks in on a remote day without asking for location', async () => {
    const geo = vi.fn();
    vi.stubGlobal('navigator', {
      ...navigator,
      geolocation: { getCurrentPosition: geo },
    });
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2030-01-07T07:50:00Z'));
    const calls = mockApi(
      todayApi(
        policy({
          day: { kind: 'work', mode: 'remote', holiday: null, schedule: 'Hybrid' },
          clockIn: { method: 'location', needsLocation: false, kiosk: false },
        }),
        { status: 'none', canClockIn: true, canClockOut: false },
      ),
    );
    renderAt(<TodayPage />, { path: '/staff' });
    expect(await screen.findByText(/remote day in your schedule/)).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Clock in' }));
    await waitFor(() =>
      expect(calls.find((c) => c.path === '/attendance/clock-in')?.body).toEqual({}),
    );
    expect(geo).not.toHaveBeenCalled();
  });

  it('clocks in with a scanned reception code', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2030-01-07T07:50:00Z'));
    const calls = mockApi(
      todayApi(policy(), { status: 'none', canClockIn: true, canClockOut: false }),
    );
    renderAt(<TodayPage />, { path: '/staff', route: '/staff?kiosk=abc.CODE123456' });
    await userEvent
      .setup()
      .click(await screen.findByRole('button', { name: 'Clock in at reception' }));
    await waitFor(() =>
      expect(calls.find((c) => c.path === '/attendance/clock-in')?.body).toEqual({
        kiosk: 'abc.CODE123456',
      }),
    );
  });
});

describe('Attendance: fixing a day [3.2]', () => {
  it('sends a correction for a day marked absent', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2030-01-08T09:00:00Z'));
    const calls = mockApi(({ path, method }) => {
      if (path === '/auth/me') return { body: { success: true, ...session() } };
      if (path === '/attendance/policy') return { body: policy() };
      if (path === '/attendance/my-attendance')
        return {
          body: {
            attendances: [
              { _id: 'd1', date: '2030-01-07T00:00:00.000Z', status: 'absent' },
              {
                _id: 'd0',
                date: '2030-01-03T00:00:00.000Z',
                status: 'present',
                clockInTime: '2030-01-03T07:55:00Z',
                clockOutTime: '2030-01-03T17:30:00Z',
                overtimeMinutes: 90,
                overtimeStatus: 'pending',
              },
            ],
          },
        };
      if (path === '/attendance/corrections/mine') return { body: { corrections: [] } };
      if (path === '/attendance/holidays') return { body: { holidays: [] } };
      if (path === '/attendance/corrections' && method === 'POST')
        return { status: 201, body: { success: true } };
      return undefined;
    });
    renderAt(<AttendancePage />, { path: '/staff/my-attendance' });
    expect(await screen.findByText('Overtime 1 h 30 min, waiting')).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /Fix .*7 Jan/ }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText(/Arrived at/), '08:50');
    await user.type(
      within(dialog).getByLabelText('What happened'),
      'Phone died at the gate',
    );
    await user.click(within(dialog).getByRole('button', { name: 'Send for approval' }));
    await waitFor(() =>
      expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
        date: '2030-01-07',
        clockIn: '08:50',
        reason: 'Phone died at the gate',
      }),
    );
  });
});

describe('timesheets and approvals [3.2]', () => {
  it('shows the timesheet only to contract and part-time staff', () => {
    const items = (type?: string) =>
      allItems(
        session({ user: { ...session().user, employmentType: type as never } }),
      ).map((i) => i.to);
    expect(items('contract')).toContain('/staff/timesheets');
    expect(items('full_time')).not.toContain('/staff/timesheets');
  });

  it('sends the week’s hours for approval', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2030-01-09T17:00:00Z'));
    const calls = mockApi(({ path, method }) => {
      if (path === '/auth/me') return { body: { success: true, ...session() } };
      if (path === '/timesheets/mine' && method === 'GET')
        return {
          body: {
            timesheet: {
              weekStart: '2030-01-07T00:00:00.000Z',
              entries: [{ date: '2030-01-07T00:00:00.000Z', hours: 6 }],
              totalHours: 6,
              status: 'new',
            },
          },
        };
      if (path === '/timesheets/mine' && method === 'PUT')
        return { body: { success: true, message: 'Sent for approval' } };
      return undefined;
    });
    renderAt(<TimesheetPage />, { path: '/staff/timesheets' });
    expect(await screen.findByText('6 hours')).toBeInTheDocument();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/Hours on Tue/), '7.5');
    await user.click(screen.getByRole('button', { name: 'Send for approval' }));
    await waitFor(() =>
      expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({
        weekStart: '2030-01-07',
        submit: true,
        entries: [
          { date: '2030-01-07', hours: 6 },
          { date: '2030-01-08', hours: 7.5 },
        ],
      }),
    );
    // Future days can't be filled in
    expect(screen.getByLabelText(/Hours on Thu/)).toBeDisabled();
  });

  it('a team lead approves a fix', async () => {
    const lead = session({
      isTeamLead: true,
      user: { ...session().user, role: 'manager' },
    });
    const calls = mockApi(({ path, method }) => {
      if (path === '/auth/me') return { body: { success: true, ...lead } };
      if (path === '/attendance/approvals')
        return { body: { corrections: 1, overtime: 0, timesheets: 0 } };
      if (path === '/leave/queue') return { body: { leaves: [] } };
      if (path === '/leave/policies') return { body: { policies: [] } };
      if (path === '/attendance/corrections' && method === 'GET')
        return {
          body: {
            corrections: [
              {
                _id: 'c1',
                staff: { _id: 's1', name: 'Kemi Alabi' },
                date: '2030-01-07T00:00:00.000Z',
                clockIn: '08:50',
                reason: 'Phone died',
                status: 'pending',
                current: { status: 'absent' },
                createdAt: '2030-01-08T08:00:00Z',
              },
            ],
          },
        };
      if (path === '/attendance/corrections/c1/decision')
        return {
          body: { success: true, message: 'Correction approved. The day is updated.' },
        };
      return undefined;
    });
    renderAt(<TeamApprovalsPage />, { path: '/staff/team-approvals' });
    // Leave is the first tab for team leads
    await userEvent.setup().click(await screen.findByRole('tab', { name: /Fixes/ }));
    expect(await screen.findByText(/Marked absent, no clock-in/)).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Approve fix' }));
    await waitFor(() =>
      expect(
        calls.find((c) => c.path === '/attendance/corrections/c1/decision')?.body,
      ).toEqual({
        decision: 'approved',
      }),
    );
  });
});
