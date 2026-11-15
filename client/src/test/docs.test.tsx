import { describe, expect, it } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DocsPage } from '@/features/docs/DocsPage';
import { parseDoc } from '@/features/docs/parseDoc';
import { allItems } from '@/components/shell/nav';
import { mockApi, renderAt, session } from './utils';

const docs = (fullAccess = false) => ({
  success: true,
  fullAccess,
  groups: ['Getting started', 'Leave'],
  sections: [
    {
      id: 'sign-in',
      group: 'Getting started',
      title: 'Signing in',
      summary: 'Passwords and lockouts.',
      body: 'After **5 wrong passwords** the account is locked.\n\n> Save your recovery codes.',
    },
    {
      id: 'leave',
      group: 'Leave',
      title: 'Requesting leave',
      summary: 'Balances and approvals.',
      link: { to: '/staff/leave', label: 'Open Leave' },
      body: '1. Tap **Request leave**.\n2. Your team lead approves first.\n\n| Type | Days |\n|---|---|\n| Sick | 10 |',
    },
  ],
});

describe('docs page [Phase 4]', () => {
  it('shows the sections the server sends, with contents and links', async () => {
    mockApi(({ path }) => (path === '/docs' ? { body: docs() } : undefined));
    renderAt(<DocsPage />, { path: '/docs' });
    expect(
      await screen.findByRole('heading', { name: 'Requesting leave' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/You see the sections for the screens you can use/),
    ).toBeVisible();
    // Formatting: bold, numbered steps, table, tip
    expect(screen.getByText('5 wrong passwords').tagName).toBe('STRONG');
    expect(screen.getByRole('columnheader', { name: 'Type' })).toBeInTheDocument();
    expect(screen.getByText('Save your recovery codes.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open Leave' })).toHaveAttribute(
      'href',
      '/staff/leave',
    );
    const toc = screen.getAllByRole('navigation', { name: 'Contents' })[0];
    expect(within(toc).getByRole('link', { name: 'Signing in' })).toHaveAttribute(
      'href',
      '#sign-in',
    );
  });

  it('searches across titles and text', async () => {
    mockApi(({ path }) => (path === '/docs' ? { body: docs(true) } : undefined));
    renderAt(<DocsPage />, { path: '/docs' });
    expect(await screen.findByText(/You can read all sections/)).toBeInTheDocument();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Search the docs'), 'team lead');
    expect(screen.getByRole('heading', { name: 'Requesting leave' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Signing in' })).not.toBeInTheDocument();
    await user.clear(screen.getByLabelText('Search the docs'));
    await user.type(screen.getByLabelText('Search the docs'), 'payslip');
    expect(screen.getByText('Nothing matches “payslip”')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Clear the search' }));
    expect(screen.getByRole('heading', { name: 'Signing in' })).toBeInTheDocument();
  });

  it('is in everyone’s menu', () => {
    expect(allItems(session()).map((i) => i.to)).toContain('/docs');
    const adminOnly = session({
      user: { _id: 'a', name: 'Admin', email: 'a@x', role: 'admin', salary: 0 },
      isAdmin: true,
      permissions: ['settings:manage'],
    });
    expect(allItems(adminOnly).map((i) => i.to)).toContain('/docs');
  });

  it('parses lists, tables and paragraphs', () => {
    expect(
      parseDoc('Intro line\nmore\n\n- a\n- b\n\n| x | y |\n|---|---|\n| 1 | 2 |'),
    ).toEqual([
      { kind: 'p', text: 'Intro line more' },
      { kind: 'ul', items: ['a', 'b'] },
      { kind: 'table', head: ['x', 'y'], rows: [['1', '2']] },
    ]);
  });
});
