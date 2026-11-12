import { describe, expect, it } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PayrollPage } from '@/features/admin/PayrollPage';
import { RunPage } from '@/features/payroll/RunPage';
import { PayPage } from '@/features/staff/PayPage';
import { mockApi, renderAt, session } from './utils';

const finance = session({
  isAdmin: true,
  permissions: ['payroll:read', 'payroll:manage', 'staff:read', 'staff:sensitive'],
  user: {
    _id: 'f1',
    name: 'Ngozi Eze',
    email: 'n@x',
    role: 'manager',
    adminRole: 'finance',
  },
});

const totals = {
  headcount: 2,
  gross: 800000,
  paye: 90000,
  pension: 64000,
  nhf: 10000,
  otherDeductions: 1000,
  net: 635000,
  employerPension: 80000,
  nsitf: 8000,
  employerCost: 888000,
};

const config = {
  _id: 'c1',
  version: 1,
  effectiveFrom: '2026-01',
  taxLawLabel: 'Nigeria Tax Act 2025 (from January 2026)',
  payeBands: [
    { upTo: 800000, rate: 0 },
    { upTo: 3000000, rate: 0.15 },
    { upTo: null, rate: 0.25 },
  ],
  reliefs: {
    pensionDeductible: true,
    nhfDeductible: true,
    rentReliefRate: 0.2,
    rentReliefCap: 500000,
  },
  pension: { enabled: true, employeeRate: 0.08, employerRate: 0.1 },
  nhf: { enabled: true, rate: 0.025 },
  nsitf: { enabled: true, employerRate: 0.01 },
  overtime: { enabled: false, multiplier: 1.5, hoursPerDay: 8 },
  defaultSplit: { basic: 0.5, housing: 0.3, transport: 0.2 },
  createdAt: '2026-01-01T00:00:00Z',
};

describe('payroll (finance) [3.4]', () => {
  it('starts a month’s payroll', async () => {
    const calls = mockApi(({ path, method }) => {
      if (path === '/auth/me') return { body: { success: true, ...finance } };
      if (path === '/payroll/runs' && method === 'GET') return { body: { runs: [] } };
      if (path === '/payroll/runs' && method === 'POST')
        return { status: 201, body: { success: true, run: { _id: 'r1' } } };
      return undefined;
    });
    renderAt(<PayrollPage />, { path: '/admin/payroll' });
    await userEvent
      .setup()
      .click(await screen.findByRole('button', { name: /Start payroll for/ }));
    await waitFor(() =>
      expect(calls.find((c) => c.method === 'POST')?.body).toMatchObject({
        month: expect.stringMatching(/^\d{4}-\d{2}$/),
      }),
    );
    expect(await screen.findByText('Navigated away')).toBeInTheDocument();
  });

  it('warns until an accountant has confirmed the tax rules', async () => {
    mockApi(({ path }) => {
      if (path === '/auth/me') return { body: { success: true, ...finance } };
      if (path === '/payroll/config') return { body: { versions: [config] } };
      if (path === '/payroll/runs') return { body: { runs: [] } };
      return undefined;
    });
    renderAt(<PayrollPage />, {
      path: '/admin/payroll',
      route: '/admin/payroll?tab=rules',
    });
    expect(
      await screen.findByText('Version 1 hasn’t been confirmed'),
    ).toBeInTheDocument();
    expect(screen.getByText('First ₦800,000')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Confirm these rules' }),
    ).toBeInTheDocument();
  });

  it('approves a run in review and opens a payslip', async () => {
    const calls = mockApi(({ path }) => {
      if (path === '/auth/me') return { body: { success: true, ...finance } };
      if (path === '/payroll/runs/r1')
        return {
          body: {
            run: {
              _id: 'r1',
              month: '2030-01',
              status: 'review',
              configVersion: 1,
              totals,
              warnings: ['Musa Ibrahim has no salary account on record'],
              createdBy: { name: 'Yemi Lawal' },
              submittedBy: { name: 'Yemi Lawal' },
            },
            payslips: [
              {
                _id: 'p1',
                month: '2030-01',
                run: 'r1',
                locked: false,
                baseSalary: 500000,
                paye: 64175,
                pension: 40000,
                nhf: 6250,
                totalDeductions: 110425,
                netSalary: 389575,
                status: 'pending',
                snapshot: { name: 'Chidi Obi', department: 'Engineering' },
                earnings: [
                  { code: 'basic', label: 'Basic salary', amount: 250000, taxable: true },
                ],
                deductions: [{ code: 'paye', label: 'PAYE tax', amount: 64175 }],
                employer: [
                  {
                    code: 'pension_employer',
                    label: 'Pension (employer)',
                    amount: 50000,
                  },
                ],
              },
            ],
            rules: { version: 1, newerVersion: null },
          },
        };
      if (path === '/payroll/runs/r1/approve')
        return { body: { success: true, message: 'Payroll approved' } };
      return undefined;
    });
    renderAt(<RunPage />, {
      path: '/admin/payroll/runs/:id',
      route: '/admin/payroll/runs/r1',
    });
    expect(await screen.findByText('Payroll for January 2030')).toBeInTheDocument();
    expect(screen.getByText('1 thing to check')).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Approve payroll' }));
    await waitFor(() =>
      expect(calls.some((c) => c.path === '/payroll/runs/r1/approve')).toBe(true),
    );

    await user.click(screen.getByText('Chidi Obi'));
    expect(await screen.findByText('PAYE tax')).toBeInTheDocument();
    expect(screen.getByText('Draft: figures can still change.')).toBeInTheDocument();
  });
});

describe('pay (staff) [3.4]', () => {
  it('shows an itemised payslip with a PDF download', async () => {
    mockApi(({ path }) => {
      if (path === '/auth/me') return { body: { success: true, ...session() } };
      if (path === '/payroll/me/deductions')
        return { body: { month: '2030-02', total: 0, items: [] } };
      if (path === '/payroll/me')
        return {
          body: {
            payrolls: [
              {
                _id: 'p1',
                month: '2030-01',
                run: 'r1',
                locked: true,
                baseSalary: 280000,
                totalDeductions: 40000,
                netSalary: 240000,
                status: 'paid',
                paidAt: '2030-02-01T09:00:00Z',
                paymentMethod: 'Bank Transfer',
                earnings: [
                  { code: 'basic', label: 'Basic salary', amount: 140000, taxable: true },
                  { code: 'reimbursement', label: 'Fuel', amount: 10000, taxable: false },
                ],
                deductions: [
                  { code: 'pension', label: 'Pension (employee)', amount: 20800 },
                ],
                employer: [],
              },
            ],
          },
        };
      return undefined;
    });
    renderAt(<PayPage />, { path: '/staff/payroll' });
    await userEvent.setup().click(await screen.findByText('January 2030'));
    expect(await screen.findByText('Pension (employee)')).toBeInTheDocument();
    expect(screen.getByText('Not taxed')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download PDF' })).toBeInTheDocument();
  });
});
