import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MyProfilePage } from '@/features/people/MyProfilePage';
import { PersonPage } from '@/features/people/PersonPage';
import { PeoplePage } from '@/features/admin/PeoplePage';
import type { EmployeeProfile } from '@/lib/types';
import { allItems } from '@/components/shell/nav';
import { mockApi, renderAt, session } from './utils';

const profile = (over: Partial<EmployeeProfile> = {}): EmployeeProfile => ({
  dateOfBirth: '1994-03-02T00:00:00.000Z',
  maritalStatus: 'single',
  nationality: 'Nigerian',
  stateOfOrigin: 'Enugu',
  personalEmail: null,
  address: { line: '12 Adeola Odeku St', city: 'Lagos', state: 'Lagos' },
  emergencyContacts: [{ name: 'Bisi Obi', relationship: 'Sister', phone: '08030000000' }],
  nextOfKin: null,
  bank: { bankName: 'GTBank', accountName: 'Chidi Obi', accountNumber: '0123456789' },
  pension: null,
  taxId: null,
  nhfNumber: null,
  hasSensitive: true,
  revealed: true,
  updatedAt: '2030-01-02T10:00:00.000Z',
  ...over,
});

const employment = {
  _id: 'u1',
  name: 'Chidi Obi',
  email: 'chidi@startech.demo',
  role: 'staff',
  jobTitle: 'Developer',
  department: { _id: 'd1', name: 'Engineering' },
  manager: { _id: 'm1', name: 'Emeka Nwosu' },
  startDate: '2025-01-06T00:00:00.000Z',
  employmentStage: 'probation',
  probationEndDate: '2025-07-06T00:00:00.000Z',
};

describe('navigation', () => {
  it('gives staff a way to their profile and the directory', () => {
    const items = allItems(session()).map((i) => i.to);
    expect(items).toContain('/staff/profile');
    expect(items).toContain('/directory');
  });
});

describe('my profile (staff)', () => {
  it('masks own numbers on screen and sends only what changed to HR', async () => {
    const user = userEvent.setup();
    const calls = mockApi(({ path, method }) => {
      if (path === '/auth/me') return { body: { success: true, ...session() } };
      if (path === '/people/me/profile')
        return { body: { employment, profile: profile() } };
      if (path === '/people/me/change-requests' && method === 'GET')
        return { body: { requests: [] } };
      if (path === '/people/me/change-requests' && method === 'POST')
        return { status: 201, body: { success: true, request: {} } };
      if (path === '/people/me/documents') return { body: { documents: [] } };
      if (path === '/people/me/events') return { body: { events: [] } };
      return undefined;
    });
    renderAt(<MyProfilePage />, { path: '/staff/profile' });

    expect(await screen.findByText('•••• 6789')).toBeInTheDocument();
    expect(screen.queryByText('0123456789')).not.toBeInTheDocument();
    expect(screen.getByText('On probation until 6 Jul 2025')).toBeInTheDocument();
    expect(screen.getByText('Emeka Nwosu')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Request a change' }));
    const dialog = await screen.findByRole('dialog');
    const nationality = within(dialog).getByLabelText('Nationality');
    await user.clear(nationality);
    await user.type(nationality, 'Ghanaian');
    await user.click(within(dialog).getByRole('button', { name: 'Send to HR' }));

    await waitFor(() =>
      expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
        nationality: 'Ghanaian',
      }),
    );
  });

  it('checks a bank account number before sending', async () => {
    const user = userEvent.setup();
    const calls = mockApi(({ path, method }) => {
      if (path === '/auth/me') return { body: { success: true, ...session() } };
      if (path === '/people/me/profile')
        return { body: { employment, profile: profile() } };
      if (path === '/people/me/change-requests' && method === 'GET')
        return { body: { requests: [] } };
      if (path === '/people/me/documents') return { body: { documents: [] } };
      if (path === '/people/me/events') return { body: { events: [] } };
      return undefined;
    });
    renderAt(<MyProfilePage />, { path: '/staff/profile' });
    await user.click(await screen.findByRole('button', { name: 'Request a change' }));
    const dialog = await screen.findByRole('dialog');
    const account = within(dialog).getByLabelText('Account number (NUBAN)');
    await user.clear(account);
    await user.type(account, '12345');
    await user.click(within(dialog).getByRole('button', { name: 'Send to HR' }));
    expect(
      await within(dialog).findByText('Account number must be 10 digits'),
    ).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });
});

describe('person page (HR and finance)', () => {
  it('shows identifiers masked and reveals them on request', async () => {
    const user = userEvent.setup();
    const finance = session({
      isAdmin: true,
      permissions: ['staff:read', 'staff:sensitive', 'payroll:read'],
      user: {
        _id: 'f1',
        name: 'Ngozi Eze',
        email: 'n@x',
        role: 'manager',
        adminRole: 'finance',
      },
    });
    const calls = mockApi(({ path, url }) => {
      if (path === '/auth/me') return { body: { success: true, ...finance } };
      if (path === '/admin/get-staff/u1')
        return { body: { ...employment, salary: 280000, status: 'active' } };
      if (path === '/people/u1/events') return { body: { events: [] } };
      if (path === '/people/u1/profile')
        return {
          body: {
            profile: url.includes('reveal=1')
              ? profile()
              : profile({
                  revealed: false,
                  bank: {
                    bankName: 'GTBank',
                    accountName: 'Chidi Obi',
                    accountNumber: '•••• 6789',
                  },
                }),
          },
        };
      return undefined;
    });

    renderAt(<PersonPage />, {
      path: '/admin/staff/:id',
      route: '/admin/staff/u1?tab=personal',
    });
    expect(await screen.findByText('•••• 6789')).toBeInTheDocument();
    // Finance can't edit or record changes
    expect(
      screen.queryByRole('button', { name: 'Record a change' }),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Show numbers' }));
    expect(await screen.findByText('0123456789')).toBeInTheDocument();
    expect(calls.some((c) => c.url.includes('reveal=1'))).toBe(true);
    expect(screen.getByText(/recorded in the audit log/)).toBeInTheDocument();
  });
});

describe('people import (HR)', () => {
  it('checks the file first and lists the rows to fix', async () => {
    const user = userEvent.setup();
    const hr = session({
      isAdmin: true,
      permissions: ['staff:read', 'staff:manage', 'documents:manage', 'payroll:read'],
      user: {
        _id: 'h1',
        name: 'Tunde Bakare',
        email: 't@x',
        role: 'manager',
        adminRole: 'hr_admin',
      },
    });
    const calls = mockApi(({ path, method }) => {
      if (path === '/auth/me') return { body: { success: true, ...hr } };
      if (path === '/admin/get-all-staff')
        return { body: { staff: [], meta: { page: 1, limit: 25, total: 0, pages: 0 } } };
      if (path === '/departments/get-all') return { body: { data: [] } };
      if (path === '/people/alerts')
        return { body: { days: 30, probation: [], documents: [], changeRequests: 2 } };
      if (path === '/people/import' && method === 'POST')
        return {
          body: {
            success: true,
            applied: false,
            dryRun: true,
            created: 0,
            total: 2,
            valid: 1,
            failed: 1,
            rows: [
              { row: 2, name: 'Ada', email: 'ada@x.ng', errors: [] },
              {
                row: 3,
                name: 'Bad',
                email: 'bad@x.ng',
                errors: ['No department called "Nowhere"'],
              },
            ],
          },
        };
      return undefined;
    });
    renderAt(<PeoplePage />, { path: '/admin/staff' });
    // Pending change requests show on the tab
    expect(
      await screen.findByRole('tab', { name: /Change requests\s*2/ }),
    ).toBeInTheDocument();

    await user.click(await screen.findByRole('button', { name: 'Import' }));
    const dialog = await screen.findByRole('dialog');
    const file = new File(['Name,Email\nAda,ada@x.ng\n'], 'people.csv', {
      type: 'text/csv',
    });
    await user.upload(within(dialog).getByLabelText('File'), file);
    await user.click(within(dialog).getByRole('button', { name: 'Check file' }));

    expect(
      await within(dialog).findByText(/No department called "Nowhere"/),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Add people' })).toBeDisabled();
    const sent = calls.find((c) => c.path === '/people/import')!.body as FormData;
    expect(sent.get('dryRun')).toBe('true');
  });
});
