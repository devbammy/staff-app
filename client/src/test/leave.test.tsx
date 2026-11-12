import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LeavePage } from '@/features/staff/LeavePage';
import { TeamApprovalsPage } from '@/features/time/ApprovalsPage';
import { mockApi, renderAt, session } from './utils';

afterEach(() => vi.useRealTimers());

const policies = [
  { _id: 'p1', code: 'annual leave', name: 'Annual leave', ok: true, backdatable: false },
  {
    _id: 'p2',
    code: 'sick leave',
    name: 'Sick leave',
    ok: true,
    backdatable: true,
    attachmentRequiredOverDays: 2,
  },
  {
    _id: 'p3',
    code: 'maternity leave',
    name: 'Maternity leave',
    ok: false,
    reason: 'Not available',
  },
];

describe('leave (staff) [3.3]', () => {
  it('shows balances, previews the working days and clashes, and needs a sick note', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2030-03-04T09:00:00Z'));
    const calls = mockApi(({ path, method }) => {
      if (path === '/auth/me') return { body: { success: true, ...session() } };
      if (path === '/leave/my-leaves') return { body: { leaves: [] } };
      if (path === '/attendance/policy')
        return {
          body: {
            leave: { backdatableTypes: [], maxBackdateDays: 14, maxRequestDays: 120 },
          },
        };
      if (path === '/leave/policies') return { body: { policies } };
      if (path === '/leave/balances/me')
        return {
          body: {
            balances: [
              {
                leaveType: 'annual leave',
                name: 'Annual leave',
                accrual: 'monthly',
                year: 2030,
                credited: 10,
                carriedOver: 5,
                carryExpiresAt: '2030-04-01T00:00:00.000Z',
                used: 2,
                pending: 1,
                available: 7,
                balance: 8,
                eligible: true,
              },
            ],
          },
        };
      if (path === '/leave/preview')
        return {
          body: {
            ok: true,
            days: 3,
            needsAttachment: true,
            balances: [{ year: 2030, available: 12 }],
            clashes: [
              {
                name: 'Kemi Alabi',
                startDate: '2030-03-05T00:00:00Z',
                endDate: '2030-03-06T00:00:00Z',
                status: 'approved',
              },
            ],
          },
        };
      if (path === '/leave/apply' && method === 'POST')
        return {
          status: 201,
          body: { success: true, message: 'Request sent to your team lead' },
        };
      return undefined;
    });
    renderAt(<LeavePage />, { path: '/staff/leave' });
    expect(
      await screen.findByText(/from last year, to use by 1 Apr 2030/),
    ).toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(
      (await screen.findAllByRole('button', { name: 'Request leave' }))[0],
    );
    const dialog = await screen.findByRole('dialog');
    await user.selectOptions(
      within(dialog).getByLabelText('Type of leave'),
      await within(dialog).findByRole('option', { name: 'Sick leave' }),
    );
    // Not-yet-available types can't be chosen
    expect(
      within(dialog).getByRole('option', { name: /Maternity leave/ }),
    ).toBeDisabled();
    await user.type(within(dialog).getByLabelText('First day'), '2030-03-04');
    await user.type(within(dialog).getByLabelText('Last day'), '2030-03-06');
    await user.type(within(dialog).getByLabelText('Reason'), 'Malaria');

    expect(await within(dialog).findByText('3 working days')).toBeInTheDocument();
    expect(within(dialog).getByText(/Also off then: Kemi Alabi/)).toBeInTheDocument();
    const send = within(dialog).getByRole('button', { name: 'Send request' });
    expect(send).toBeDisabled();

    await user.upload(
      within(dialog).getByLabelText('Supporting document'),
      new File(['x'], 'note.jpg', { type: 'image/jpeg' }),
    );
    await user.click(send);
    await waitFor(() => {
      const body = calls.find((c) => c.path === '/leave/apply')?.body as
        FormData | undefined;
      expect(body?.get('leaveType')).toBe('sick leave');
      expect((body?.get('attachment') as File)?.name).toBe('note.jpg');
    });
  });
});

describe('leave approvals (team lead) [3.3]', () => {
  it('approves a request, seeing the balance and who else is off', async () => {
    const lead = session({
      isTeamLead: true,
      user: { ...session().user, role: 'manager' },
    });
    const calls = mockApi(({ path }) => {
      if (path === '/auth/me') return { body: { success: true, ...lead } };
      if (path === '/attendance/approvals')
        return { body: { corrections: 0, overtime: 0, timesheets: 0 } };
      if (path === '/leave/policies') return { body: { policies } };
      if (path === '/leave/queue')
        return {
          body: {
            leaves: [
              {
                _id: 'l1',
                staff: {
                  _id: 's1',
                  name: 'Musa Ibrahim',
                  department: { _id: 'd', name: 'Engineering' },
                },
                leaveType: 'annual leave',
                startDate: '2030-03-11T00:00:00Z',
                endDate: '2030-03-13T00:00:00Z',
                days: 3,
                status: 'pending',
                stage: 'manager',
                reason: 'Family wedding',
                createdAt: '2030-03-01T09:00:00Z',
                clashes: [
                  {
                    name: 'Chidi Obi',
                    startDate: '2030-03-12T00:00:00Z',
                    endDate: '2030-03-12T00:00:00Z',
                    status: 'pending',
                  },
                ],
                balance: { available: 9, balance: 10 },
                canDecide: true,
              },
            ],
          },
        };
      if (path === '/leave/l1/decision')
        return {
          body: {
            success: true,
            message: 'Approved. It now goes to HR for the final decision.',
          },
        };
      return undefined;
    });
    renderAt(<TeamApprovalsPage />, { path: '/staff/team-approvals' });
    expect(await screen.findByText('Musa Ibrahim')).toBeInTheDocument();
    expect(screen.getByText(/10 before this request/)).toBeInTheDocument();
    expect(screen.getByText(/Also off then: Chidi Obi/)).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Approve leave' }));
    await waitFor(() =>
      expect(calls.find((c) => c.path === '/leave/l1/decision')?.body).toEqual({
        decision: 'approved',
      }),
    );
  });
});
