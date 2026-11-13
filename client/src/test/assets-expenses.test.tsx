import { describe, expect, it } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MyAssetsPage } from '@/features/assets/AssetPages';
import { ClaimPage } from '@/features/expenses/ExpensePages';
import { mockApi, renderAt, session } from './utils';

const claim = (over: object = {}) => ({
  _id: 'c1',
  staff: { _id: 'u1', name: 'Chidi Obi' },
  title: 'Abuja client visit',
  lines: [
    {
      _id: 'l1',
      date: '2030-03-02T00:00:00Z',
      category: 'travel',
      description: 'Flight',
      amount: 45000,
      receipt: { originalName: 'ticket.pdf' },
    },
  ],
  total: 45000,
  status: 'draft',
  stage: null,
  approvals: [],
  createdAt: '2030-03-02T09:00:00Z',
  ...over,
});

describe('assets and expenses [3.8]', () => {
  it('staff confirm they have equipment assigned to them', async () => {
    const calls = mockApi(({ path }) => {
      if (path === '/assets/mine')
        return {
          body: {
            assets: [
              {
                _id: 'a1',
                tag: 'STO-LAP-0001',
                name: 'MacBook Air',
                category: 'laptop',
                serialNumber: 'C02X1',
                condition: 'good',
                status: 'assigned',
                assignedAt: '2030-03-01T09:00:00Z',
              },
            ],
          },
        };
      if (path === '/assets/a1/received') return { body: { asset: {} } };
    });
    const user = userEvent.setup();
    renderAt(<MyAssetsPage />);
    await user.click(await screen.findByRole('button', { name: 'I have it' }));
    await waitFor(() =>
      expect(calls.some((c) => c.path === '/assets/a1/received')).toBe(true),
    );
  });

  it('a draft claim adds an expense with its receipt and is sent for approval', async () => {
    const calls = mockApi(({ path }) => {
      if (path === '/auth/me') return { body: { success: true, ...session() } };
      if (path === '/expenses/c1')
        return {
          body: { claim: claim(), canDecide: false, isFinance: false, nextMonth: null },
        };
      if (path === '/expenses/c1/lines') return { body: { claim: claim() } };
      if (path === '/expenses/c1/submit')
        return { body: { claim: claim({ status: 'pending', stage: 'manager' }) } };
    });
    const user = userEvent.setup();
    renderAt(<ClaimPage />, { path: '/expenses/:id', route: '/expenses/c1' });
    expect(await screen.findByText('Flight')).toBeInTheDocument();
    await user.type(screen.getByLabelText('What for'), 'Taxi to hotel');
    await user.type(screen.getByLabelText('Amount (₦)'), '6500');
    await user.upload(
      screen.getByLabelText('Receipt'),
      new File(['x'], 'taxi.jpg', { type: 'image/jpeg' }),
    );
    await user.click(screen.getByRole('button', { name: 'Add expense' }));
    await waitFor(() => {
      const body = calls.find((c) => c.path === '/expenses/c1/lines')?.body as FormData;
      expect(body.get('description')).toBe('Taxi to hotel');
      expect(body.get('amount')).toBe('6500');
      expect((body.get('receipt') as File).name).toBe('taxi.jpg');
    });
    await user.click(screen.getByRole('button', { name: 'Send for approval' }));
    await user.click(await screen.findByRole('button', { name: 'Send for approval' }));
    await waitFor(() =>
      expect(calls.some((c) => c.path === '/expenses/c1/submit')).toBe(true),
    );
  });

  it('finance approves into a payroll month; rejecting needs a reason', async () => {
    const calls = mockApi(({ path }) => {
      if (path === '/auth/me')
        return {
          body: {
            success: true,
            ...session({
              user: {
                _id: 'f1',
                name: 'Ngozi Eze',
                email: 'n@x',
                role: 'manager',
                salary: 1,
              },
              isAdmin: true,
              permissions: ['payroll:manage', 'payroll:read'],
            }),
          },
        };
      if (path === '/expenses/c1')
        return {
          body: {
            claim: claim({ status: 'pending', stage: 'finance' }),
            canDecide: true,
            isFinance: true,
            nextMonth: '2030-03',
          },
        };
      if (path === '/expenses/c1/decision')
        return { body: { claim: claim({ status: 'approved', payMonth: '2030-03' }) } };
    });
    const user = userEvent.setup();
    renderAt(<ClaimPage />, { path: '/expenses/:id', route: '/expenses/c1' });
    expect(await screen.findByRole('button', { name: 'Reject' })).toBeDisabled();
    expect(screen.getByLabelText('Pay with salary for')).toHaveValue('2030-03');
    await user.click(screen.getByRole('button', { name: /Approve ₦45,000/ }));
    await waitFor(() =>
      expect(calls.find((c) => c.path === '/expenses/c1/decision')?.body).toEqual({
        decision: 'approved',
        note: null,
        payMonth: '2030-03',
      }),
    );
  });
});
