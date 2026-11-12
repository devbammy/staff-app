import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AppraisalPage } from '@/features/performance/AppraisalPage';
import { MyPerformancePage } from '@/features/performance/StaffPages';
import { CyclePage } from '@/features/performance/AdminPages';
import { mockApi, renderAt, session } from './utils';

const competencies = [
  { key: 'quality', name: 'Quality of work' },
  { key: 'delivery', name: 'Delivery' },
];
const cycle = {
  _id: 'c1',
  name: 'Q1 2030',
  kind: 'quarterly',
  periodStart: '2030-01-01T00:00:00Z',
  periodEnd: '2030-03-31T00:00:00Z',
  selfDue: '2030-04-07T00:00:00Z',
  status: 'open',
  template: 't1',
  departments: [],
  templateSnapshot: {
    name: 'Standard',
    competencies,
    selfReview: true,
    includeGoals: true,
    peerFeedback: false,
  },
};
const evidence = {
  tasks: { total: 4, completed: 3, onTimeRate: 67, overdue: 1 },
  attendance: { present: 50, late: 5, absent: 1, leave: 3, punctualityRate: 91 },
};

describe('performance [3.5]', () => {
  it('lists my current review, feedback asked of me and goals', async () => {
    mockApi(({ path }) => {
      if (path === '/auth/me') return { body: { success: true, ...session() } };
      if (path === '/review/my-reviews') return { body: { reviews: [] } };
      if (path === '/performance/mine')
        return {
          body: {
            reviews: [{ _id: 'a1', cycle, stage: 'self', staff: 'u1' }],
            feedbackRequests: [
              {
                appraisal: 'a2',
                cycle: { _id: 'c1', name: 'Q1 2030' },
                staff: { _id: 'u2', name: 'Kemi Alabi' },
                submittedAt: null,
              },
            ],
            goals: [
              {
                _id: 'g1',
                staff: 'u1',
                title: 'Ship the kiosk',
                keyResults: [{ title: 'Offices live', target: 4, current: 2 }],
                progress: 50,
                weight: 1,
                status: 'active',
              },
            ],
            pips: [],
          },
        };
    });
    renderAt(<MyPerformancePage />, { path: '/staff/reviews' });
    expect(
      await screen.findByRole('link', { name: 'Start your self-review' }),
    ).toHaveAttribute('href', '/reviews/a1');
    expect(screen.getByText('Kemi Alabi')).toBeInTheDocument();
    expect(
      screen.getByRole('progressbar', { name: 'Ship the kiosk progress' }),
    ).toHaveAttribute('aria-valuenow', '50');
  });

  it('a self-review needs every area rated before it can be sent', async () => {
    const calls = mockApi(({ path, method }) => {
      if (path === '/auth/me') return { body: { success: true, ...session() } };
      if (path === '/performance/appraisals/a1' && method === 'GET')
        return {
          body: {
            appraisal: { _id: 'a1', cycle: 'c1', staff: 'u1', stage: 'self' },
            cycle,
            staff: { _id: 'u1', name: 'Chidi Obi' },
            manager: { _id: 'm1', name: 'Ada Lead' },
            role: 'self',
            goals: [],
          },
        };
      if (path === '/performance/appraisals/a1/self') return { body: { appraisal: {} } };
    });
    const user = userEvent.setup();
    renderAt(<AppraisalPage />, { path: '/reviews/:id', route: '/reviews/a1' });
    const send = await screen.findByRole('button', { name: 'Send self-review' });
    expect(send).toBeDisabled();
    await user.click(
      within(screen.getByRole('radiogroup', { name: 'Quality of work' })).getByRole(
        'radio',
        {
          name: '4: Exceeds',
        },
      ),
    );
    expect(send).toBeDisabled();
    await user.click(
      within(screen.getByRole('radiogroup', { name: 'Delivery' })).getByRole('radio', {
        name: '3: Meets',
      }),
    );
    expect(send).toBeEnabled();
    await user.click(send);
    await waitFor(() =>
      expect(
        calls.find((c) => c.path === '/performance/appraisals/a1/self')?.body,
      ).toMatchObject({
        submit: true,
        ratings: [
          { key: 'quality', rating: 4 },
          { key: 'delivery', rating: 3 },
        ],
      }),
    );
  });

  it('the manager sees the self-rating and evidence, and must give an overall rating', async () => {
    mockApi(({ path }) => {
      if (path === '/auth/me')
        return { body: { success: true, ...session({ isTeamLead: true }) } };
      if (path === '/people/directory') return { body: { people: [] } };
      if (path === '/performance/appraisals/a1')
        return {
          body: {
            appraisal: {
              _id: 'a1',
              cycle: 'c1',
              staff: 'u2',
              stage: 'manager',
              self: {
                ratings: [
                  { key: 'quality', rating: 5, comment: 'Shipped kiosk' },
                  { key: 'delivery', rating: 4 },
                ],
                summary: 'Big quarter',
                submittedAt: '2030-04-02T10:00:00Z',
              },
              peers: [],
            },
            cycle,
            staff: { _id: 'u2', name: 'Kemi Alabi' },
            manager: { _id: 'u1', name: 'Chidi Obi' },
            role: 'manager',
            inputs: evidence,
            goals: [],
          },
        };
    });
    renderAt(<AppraisalPage />, { path: '/reviews/:id', route: '/reviews/a1' });
    expect(await screen.findByText(/Kemi sent a self-review/)).toBeInTheDocument();
    expect(screen.getByText(/“Shipped kiosk”/)).toBeInTheDocument();
    expect(screen.getByText('3 of 4')).toBeInTheDocument();
    expect(screen.getByText('91%')).toBeInTheDocument();
    expect(
      screen.getByRole('radiogroup', { name: 'Overall rating' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send for calibration' })).toBeDisabled();
  });

  it('HR sees the rating spread and can set a final rating during calibration', async () => {
    const calls = mockApi(({ path }) => {
      if (path === '/auth/me')
        return {
          body: {
            success: true,
            ...session({ isAdmin: true, permissions: ['reviews:manage'] }),
          },
        };
      if (path === '/performance/cycles/c1')
        return {
          body: {
            cycle: { ...cycle, status: 'calibration' },
            appraisals: [
              {
                _id: 'a1',
                staff: { _id: 'u2', name: 'Kemi Alabi', department: { name: 'Ops' } },
                manager: { _id: 'u1', name: 'Chidi Obi' },
                stage: 'calibration',
                managerReview: { overall: 5 },
              },
              {
                _id: 'a2',
                staff: { _id: 'u3', name: 'Tunde Bello' },
                manager: null,
                stage: 'manager',
              },
            ],
            distribution: [1, 2, 3, 4, 5].map((rating) => ({
              rating,
              proposed: rating === 5 ? 1 : 0,
              final: 0,
            })),
          },
        };
      if (path === '/performance/appraisals/a1/calibrate')
        return { body: { appraisal: {} } };
    });
    const user = userEvent.setup();
    renderAt(<CyclePage />, {
      path: '/admin/reviews/cycles/:id',
      route: '/admin/reviews/cycles/c1',
    });
    expect(await screen.findByText('Kemi Alabi')).toBeInTheDocument();
    // One review still with a manager, so the cycle can't close yet
    expect(screen.getByRole('button', { name: 'Close cycle' })).toBeDisabled();
    expect(screen.getByText(/1 review still needs/)).toBeInTheDocument();
    await user.selectOptions(screen.getByRole('combobox', { name: 'Final rating' }), '4');
    await waitFor(() =>
      expect(
        calls.find((c) => c.path === '/performance/appraisals/a1/calibrate')?.body,
      ).toEqual({
        finalRating: 4,
      }),
    );
  });
});
