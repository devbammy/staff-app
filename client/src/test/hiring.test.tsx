import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RequisitionPage } from '@/features/hiring/HiringPages';
import { ApplicationPage } from '@/features/hiring/ApplicationPage';
import { ChecklistPage } from '@/features/hiring/ChecklistPage';
import { CareerJobPage } from '@/features/hiring/CareersPages';
import { mockApi, renderAt, session } from './utils';

const requisition = {
  _id: 'r1',
  title: 'Backend engineer',
  department: { _id: 'd1', name: 'Engineering' },
  hiringManager: { _id: 'm1', name: 'Emeka Nwosu' },
  headcount: 1,
  employmentType: 'full_time',
  salaryMin: 400000,
  salaryMax: 600000,
  reason: 'new_role',
  status: 'pending',
  public: false,
  hired: 0,
  requestedBy: { id: 'm1', name: 'Emeka Nwosu' },
};

describe('hiring [3.6]', () => {
  it('an approver approves a pending request to hire', async () => {
    const calls = mockApi(({ path }) => {
      if (path === '/auth/me')
        return {
          body: {
            success: true,
            ...session({ isAdmin: true, permissions: ['recruitment:approve'] }),
          },
        };
      if (path === '/recruitment/requisitions/r1')
        return {
          body: {
            requisition,
            applications: [],
            canManage: false,
            canRun: false,
            canApprove: true,
          },
        };
      if (path === '/recruitment/requisitions/r1/decision')
        return { body: { requisition: { ...requisition, status: 'approved' } } };
    });
    const user = userEvent.setup();
    renderAt(<RequisitionPage />, { path: '/hiring/jobs/:id', route: '/hiring/jobs/r1' });
    expect(await screen.findByText(/Waiting for an approver/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Approve' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/₦400,000/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Approve' }));
    await waitFor(() =>
      expect(
        calls.find((c) => c.path === '/recruitment/requisitions/r1/decision')?.body,
      ).toEqual({
        decision: 'approved',
        note: null,
      }),
    );
  });

  it('an interviewer scores on their own: others’ scorecards stay hidden until they send', async () => {
    const calls = mockApi(({ path }) => {
      if (path === '/auth/me') return { body: { success: true, ...session() } };
      if (path === '/recruitment/applications/a1')
        return {
          body: {
            application: { _id: 'a1', stage: 'interview' },
            requisition: { ...requisition, status: 'open' },
            candidate: {
              _id: 'c1',
              name: 'Amina Yusuf',
              email: 'amina@example.com',
              source: 'careers',
              cv: null,
            },
            interviews: [
              {
                _id: 'i1',
                application: 'a1',
                title: 'First interview',
                scheduledAt: '2030-03-04T09:00:00Z',
                durationMinutes: 45,
                mode: 'video',
                interviewers: [
                  { _id: 'u1', name: 'Chidi Obi' },
                  { _id: 'm1', name: 'Emeka Nwosu' },
                ],
                scorecards: [],
                hiddenScorecards: 1,
                status: 'scheduled',
              },
            ],
            offers: [],
            otherApplications: [],
            canRun: false,
            canManage: false,
          },
        };
      if (path === '/recruitment/interviews/i1/scorecard') return { body: {} };
    });
    const user = userEvent.setup();
    renderAt(<ApplicationPage />, {
      path: '/hiring/applications/:id',
      route: '/hiring/applications/a1',
    });
    expect(await screen.findByText(/1 other scorecard sent/)).toBeInTheDocument();
    // Not running the hiring: no stage controls or notes
    expect(
      screen.queryByRole('heading', { name: 'Move to another stage' }),
    ).not.toBeInTheDocument();
    const send = screen.getByRole('button', { name: 'Send scorecard' });
    expect(send).toBeDisabled();
    for (const c of [
      'Skills for the role',
      'Problem solving',
      'Communication',
      'Team fit',
    ]) {
      await user.click(
        within(screen.getByRole('radiogroup', { name: c })).getByRole('radio', {
          name: `${c}: 4 of 5`,
        }),
      );
    }
    await user.click(screen.getByRole('radio', { name: 'Yes' }));
    await user.click(send);
    await waitFor(() =>
      expect(
        calls.find((c) => c.path === '/recruitment/interviews/i1/scorecard')?.body,
      ).toMatchObject({
        recommendation: 'yes',
        ratings: expect.arrayContaining([{ criterion: 'Team fit', rating: 4 }]),
      }),
    );
  });

  it('checklist items can only be ticked by their owner', async () => {
    const calls = mockApi(({ path }) => {
      if (path === '/auth/me') return { body: { success: true, ...session() } };
      if (path === '/recruitment/checklists/k1')
        return {
          body: {
            canManage: false,
            checklist: {
              _id: 'k1',
              kind: 'onboarding',
              staff: { _id: 'u1', name: 'Chidi Obi' },
              date: '2030-02-03T00:00:00Z',
              status: 'open',
              items: [
                {
                  _id: 'x1',
                  title: 'Read the staff handbook',
                  owner: 'employee',
                  done: false,
                  canTick: true,
                },
                {
                  _id: 'x2',
                  title: 'Set up laptop',
                  owner: 'it',
                  done: false,
                  canTick: false,
                },
              ],
            },
          },
        };
      if (path === '/recruitment/checklists/k1/items/x1') return { body: {} };
    });
    const user = userEvent.setup();
    renderAt(<ChecklistPage />, { path: '/checklists/:id', route: '/checklists/k1' });
    expect(
      await screen.findByRole('heading', { name: 'Your first weeks' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Set up laptop' })).toBeDisabled();
    await user.click(screen.getByRole('checkbox', { name: 'Read the staff handbook' }));
    await waitFor(() =>
      expect(
        calls.find((c) => c.path === '/recruitment/checklists/k1/items/x1')?.body,
      ).toEqual({ done: true }),
    );
  });

  it('the public careers page takes an application', async () => {
    const calls = mockApi(({ path, method }) => {
      if (path === '/careers/backend-abc' && method === 'GET')
        return {
          body: {
            company: 'StarTech One Nigeria Limited',
            job: {
              title: 'Backend engineer',
              department: { name: 'Engineering' },
              employmentType: 'full_time',
              description: 'Build the HR app.',
              slug: 'backend-abc',
            },
          },
        };
      if (path === '/careers/backend-abc/apply')
        return { status: 201, body: { message: 'Application received' } };
    });
    const user = userEvent.setup();
    renderAt(<CareerJobPage />, {
      path: '/careers/:slug',
      route: '/careers/backend-abc',
    });
    expect(
      await screen.findByRole('heading', { name: 'Backend engineer' }),
    ).toBeInTheDocument();
    await user.type(screen.getByLabelText('Full name'), 'Amina Yusuf');
    await user.type(screen.getByLabelText('Email'), 'amina@example.com');
    await user.click(screen.getByRole('button', { name: 'Send application' }));
    expect(await screen.findByText(/We’ve got your application/)).toBeInTheDocument();
    const body = calls.find((c) => c.path === '/careers/backend-abc/apply')
      ?.body as FormData;
    expect(body.get('name')).toBe('Amina Yusuf');
    expect(body.get('website')).toBeNull();
  });
});
