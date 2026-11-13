import { describe, expect, it } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  HrAnalyticsPage,
  DepartmentReportPage,
} from '@/features/analytics/AnalyticsPages';
import { mockApi, renderAt, session } from './utils';

const months = ['2030-01', '2030-02', '2030-03'];
const attendance = months.map((month, i) => ({
  month,
  present: 40,
  late: 5,
  absent: 2,
  leave: 3,
  attendanceRate: [95.7, 93, 90][i],
  punctuality: [88.9, 90, 91][i],
}));

describe('analytics [3.9]', () => {
  it('HR sees headline figures, charts with a table view, and draft payroll marked', async () => {
    mockApi(({ path }) => {
      if (path === '/auth/me')
        return {
          body: {
            success: true,
            ...session({ isAdmin: true, permissions: ['reports:read', 'payroll:read'] }),
          },
        };
      if (path === '/analytics/hr')
        return {
          body: {
            months,
            year: 2030,
            snapshot: {
              headcount: 16,
              byDepartment: [{ name: 'Engineering', count: 6 }],
              byType: [],
              byGender: [],
              onProbation: 2,
              probationEndingSoon: [],
              averageTenureYears: 1.8,
            },
            people: months.map((month, i) => ({
              month,
              headcount: [14, 15, 16][i],
              hires: [0, 1, 1][i],
              exits: 0,
              voluntaryExits: 0,
              turnover: 0,
            })),
            turnover: { exits: 1, averageHeadcount: 15, rate: 6.7 },
            attendance,
            leave: [
              { leaveType: 'annual leave', credited: 120, used: 30, utilisation: 25 },
            ],
            payroll: months.map((month, i) => ({
              month,
              status: i === 2 ? 'draft' : 'locked',
              final: i !== 2,
              headcount: 16,
              gross: 5_000_000,
              net: 4_000_000,
              employerCost: 5_600_000,
              paye: 400_000,
            })),
          },
        };
    });
    const user = userEvent.setup();
    renderAt(<HrAnalyticsPage />);
    expect(await screen.findByText('6.7%')).toBeInTheDocument();
    expect(
      screen.getByText('Outlined months are drafts and can still change.'),
    ).toBeInTheDocument();
    // Every chart has a table alternative
    const headcount = screen.getByRole('figure', { name: 'Headcount' });
    await user.click(within(headcount).getByRole('button', { name: 'Show as table' }));
    expect(within(headcount).getByRole('cell', { name: '16' })).toBeInTheDocument();
    const cost = screen.getByRole('figure', { name: 'Payroll cost' });
    await user.click(within(cost).getByRole('button', { name: 'Show as table' }));
    expect(within(cost).getByText('(not final)')).toBeInTheDocument();
    expect(screen.getByText('Annual leave')).toBeInTheDocument();
  });

  it('hides pay from people without payroll access', async () => {
    mockApi(({ path }) => {
      if (path === '/auth/me')
        return {
          body: {
            success: true,
            ...session({ isAdmin: true, permissions: ['reports:read'] }),
          },
        };
      if (path === '/analytics/hr')
        return {
          body: {
            months,
            year: 2030,
            snapshot: {
              headcount: 3,
              byDepartment: [],
              byType: [],
              byGender: [],
              onProbation: 0,
              probationEndingSoon: [],
              averageTenureYears: 1,
            },
            people: months.map((month) => ({
              month,
              headcount: 3,
              hires: 0,
              exits: 0,
              voluntaryExits: 0,
              turnover: 0,
            })),
            turnover: { exits: 0, averageHeadcount: 3, rate: 0 },
            attendance,
            leave: [],
            payroll: null,
          },
        };
    });
    renderAt(<HrAnalyticsPage />);
    await screen.findByRole('figure', { name: 'Headcount' });
    expect(
      screen.queryByRole('figure', { name: 'Payroll cost' }),
    ).not.toBeInTheDocument();
  });

  it('a team lead sees today and each person on their team', async () => {
    mockApi(({ path }) => {
      if (path === '/auth/me')
        return { body: { success: true, ...session({ isTeamLead: true }) } };
      if (path === '/analytics/departments/d1')
        return {
          body: {
            department: {
              _id: 'd1',
              name: 'Engineering',
              teamLead: { name: 'Emeka Nwosu' },
            },
            months,
            year: 2030,
            snapshot: {
              headcount: 2,
              byDepartment: [],
              byType: [],
              byGender: [],
              onProbation: 0,
              probationEndingSoon: [],
              averageTenureYears: 2,
            },
            today: { present: 1, late: 1, absent: 0, leave: 0, notIn: 0 },
            attendance,
            leave: [],
            onLeave: [],
            tasks: { open: 4, overdue: 1, completedThisMonth: 6 },
            people: [
              {
                _id: 'u1',
                name: 'Chidi Obi',
                jobTitle: 'Engineer',
                today: 'late',
                late: 2,
                absent: 0,
                attendanceRate: 100,
                leaveDaysThisYear: 3,
                openTasks: 2,
                overdueTasks: 1,
              },
            ],
          },
        };
    });
    renderAt(<DepartmentReportPage />, {
      path: '/reports/departments/:id',
      route: '/reports/departments/d1',
    });
    expect(
      await screen.findByRole('heading', { name: 'Engineering: team report' }),
    ).toBeInTheDocument();
    const row = screen.getByRole('row', { name: /Chidi Obi/ });
    expect(within(row).getByText('Late')).toBeInTheDocument();
    expect(within(row).getByText('(1 late)')).toBeInTheDocument();
  });
});
