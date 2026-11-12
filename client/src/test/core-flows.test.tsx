import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  formatNaira,
  formatRange,
  formatTime,
  periodLabel,
  sentence,
} from '@/lib/format';
import { DayRibbon } from '@/features/attendance/DayRibbon';
import { SignInPage } from '@/features/auth/pages';
import { TodayPage } from '@/features/staff/TodayPage';
import { LeavePage } from '@/features/staff/LeavePage';
import { PayrollPage } from '@/features/admin/PayrollPage';
import { render } from '@testing-library/react';
import { mockApi, renderAt, session } from './utils';

const WINDOW = {
  opensAt: '2030-01-07T07:30:00.000Z',
  lateAt: '2030-01-07T08:15:00.000Z',
  closesAt: '2030-01-07T08:30:00.000Z',
  absentAt: '2030-01-07T09:00:00.000Z',
};

const policy = {
  workDate: '2030-01-07',
  isWeekend: false,
  now: '2030-01-07T07:50:00.000Z',
  window: WINDOW,
  times: {
    clockInOpens: '08:30',
    lateAfter: '09:15',
    clockInCloses: '09:30',
    absentJobAt: '10:00',
  },
  penalties: { late: 500, absent: 500 },
  offices: [{ name: 'Head office', radiusMeters: 1000 }],
  leave: { backdatableTypes: ['sick leave'], maxBackdateDays: 14, maxRequestDays: 120 },
};

describe('formatting (Lagos time, naira, sentence case)', () => {
  it('formats in Africa/Lagos regardless of the device', () => {
    expect(formatTime('2030-01-07T08:15:00Z')).toBe('09:15');
    expect(formatNaira(5084500)).toBe('₦5,084,500');
    expect(sentence('annual leave')).toBe('Annual leave');
    expect(formatRange('2030-01-07', '2030-01-07')).toBe('7 Jan 2030');
    expect(formatRange('2030-01-07', '2030-01-09')).toBe('7 Jan to 9 Jan 2030');
    expect(periodLabel('2030-01')).toBe('January 2030');
    expect(periodLabel('Q1-2030')).toBe('Q1 2030');
  });
});

describe('DayRibbon', () => {
  it('describes the window, now and the clock-in for screen readers', () => {
    render(
      <DayRibbon
        window={WINDOW}
        now={new Date('2030-01-07T07:50:00Z')}
        clockIn="2030-01-07T07:52:00Z"
      />,
    );
    const img = screen.getByRole('img');
    expect(img).toHaveAccessibleName(
      /Clock-in is open, on time\. Opens 08:30, late from 09:15, closes 09:30, absence recorded at 10:00\. You clocked in at 08:52\./,
    );
  });
});

describe('sign in', () => {
  it('shows the server error for bad credentials', async () => {
    mockApi(({ path }) =>
      path === '/auth/login'
        ? { status: 401, body: { message: 'Invalid email or password' } }
        : path === '/auth/me'
          ? { status: 401, body: {} }
          : undefined,
    );
    renderAt(<SignInPage />, { path: '/login' });
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Work email'), 'chidi@startech.demo');
    await user.type(screen.getByLabelText('Password'), 'wrong-pass-1');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Invalid email or password',
    );
  });

  it('validates before calling the server', async () => {
    const calls = mockApi(({ path }) =>
      path === '/auth/me' ? { status: 401 } : undefined,
    );
    renderAt(<SignInPage />, { path: '/login' });
    await userEvent.setup().click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Enter your work email')).toBeInTheDocument();
    expect(calls.some((c) => c.path === '/auth/login')).toBe(false);
  });

  it('signs in and leaves the page', async () => {
    mockApi(({ path }) =>
      path === '/auth/login'
        ? { body: { success: true, message: 'Welcome', ...session() } }
        : path === '/auth/me'
          ? { status: 401 }
          : undefined,
    );
    renderAt(<SignInPage />, { path: '/login' });
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Work email'), 'chidi@startech.demo');
    await user.type(screen.getByLabelText('Password'), 'Demo-pass1');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Navigated away')).toBeInTheDocument();
  });
});

describe('clock in (Today)', () => {
  it('sends the device location and confirms', async () => {
    vi.stubGlobal('navigator', {
      ...navigator,
      geolocation: {
        getCurrentPosition: (ok: PositionCallback) =>
          ok({
            coords: { latitude: 9.0567, longitude: 7.4969, accuracy: 12 },
          } as GeolocationPosition),
      },
    });
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2030-01-07T07:50:00Z'));
    const calls = mockApi(({ path, method }) => {
      if (path === '/auth/me') return { body: { success: true, ...session() } };
      if (path === '/attendance/today')
        return {
          body: { status: 'none', canClockIn: true, canClockOut: false, window: WINDOW },
        };
      if (path === '/attendance/policy') return { body: policy };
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
    });
    renderAt(<TodayPage />, { path: '/staff' });
    expect(
      await screen.findByText('Clock in by 09:15 to be on time'),
    ).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Clock in' }));
    await waitFor(() =>
      expect(calls.find((c) => c.path === '/attendance/clock-in')).toBeTruthy(),
    );
    expect(calls.find((c) => c.path === '/attendance/clock-in')!.body).toEqual({
      lat: 9.0567,
      lng: 7.4969,
      accuracy: 12,
    });
    vi.useRealTimers();
  });
});

describe('leave request', () => {
  it('blocks an end date before the start date', async () => {
    const calls = mockApi(({ path }) => {
      if (path === '/leave/my-leaves') return { body: { leaves: [] } };
      if (path === '/attendance/policy') return { body: policy };
      if (path === '/leave/policies')
        return {
          body: {
            policies: [
              {
                _id: 'p1',
                code: 'annual leave',
                name: 'Annual leave',
                ok: true,
                backdatable: false,
              },
            ],
          },
        };
      if (path === '/leave/balances/me') return { body: { balances: [] } };
      return undefined;
    });
    renderAt(<LeavePage />, { path: '/staff/leave' });
    const user = userEvent.setup();
    await user.click(
      (await screen.findAllByRole('button', { name: 'Request leave' }))[0],
    );
    await user.selectOptions(
      screen.getByLabelText('Type of leave'),
      await screen.findByRole('option', { name: 'Annual leave' }),
    );
    await user.type(screen.getByLabelText('First day'), '2030-02-10');
    await user.type(screen.getByLabelText('Last day'), '2030-02-05');
    await user.type(screen.getByLabelText('Reason'), 'Family trip');
    await user.click(screen.getByRole('button', { name: 'Send request' }));
    expect(
      await screen.findByText('End date must be on or after the start date'),
    ).toBeInTheDocument();
    expect(calls.some((c) => c.path === '/leave/apply')).toBe(false);
  });
});

describe('payroll (finance)', () => {
  it('generates payroll for a person who has none this month', async () => {
    const finance = session({
      permissions: ['payroll:read', 'payroll:manage', 'staff:read'],
      isAdmin: true,
    });
    let generated = false;
    const calls = mockApi(({ path, method }) => {
      if (path === '/auth/me') return { body: { success: true, ...finance } };
      if (path === '/admin/get-all-staff')
        return {
          body: {
            staff: [
              {
                _id: 's1',
                name: 'Kemi Alabi',
                email: 'k@x',
                role: 'staff',
                salary: 290000,
                department: { _id: 'd', name: 'Design' },
              },
            ],
          },
        };
      if (path === '/payroll/all')
        return {
          body: {
            payrolls: generated
              ? [
                  {
                    _id: 'p1',
                    staff: { _id: 's1', name: 'Kemi Alabi' },
                    month: '2030-01',
                    baseSalary: 290000,
                    totalDeductions: 1000,
                    netSalary: 289000,
                    status: 'pending',
                  },
                ]
              : [],
          },
        };
      if (path === '/payroll/generate' && method === 'POST') {
        generated = true;
        return { status: 201, body: { success: true } };
      }
      return undefined;
    });
    renderAt(<PayrollPage />, { path: '/admin/payroll' });
    await userEvent
      .setup()
      .click(await screen.findByRole('button', { name: 'Generate' }));
    await waitFor(() =>
      expect(calls.find((c) => c.path === '/payroll/generate')?.body).toMatchObject({
        staffId: 's1',
      }),
    );
    expect(await screen.findByRole('button', { name: 'Mark paid' })).toBeInTheDocument();
  });
});
