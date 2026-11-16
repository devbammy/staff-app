import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes, MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Avatar } from '@/components/ui/misc';
import { MyIdCard, PersonIdCard, PrintCardsDialog } from '@/features/people/IdCard';
import { VerifyPage } from '@/features/people/VerifyPage';
import type { IdCardView } from '@/lib/types';
import { mockApi, renderAt } from './utils';

const view = (over: Partial<NonNullable<IdCardView['card']>> = {}): IdCardView => ({
  person: {
    _id: 'p1',
    name: 'Ngozi Eze',
    jobTitle: 'Product designer',
    department: 'Design',
    staffNumber: 'STO-0042',
    photoVersion: 2,
    status: 'active',
  },
  company: 'StarTech One Nigeria Limited',
  returnAddress: 'Suite 29, Zabham Plaza, along NUJ, Lokoja, Kogi State, Nigeria',
  card: {
    _id: 'c1',
    version: 1,
    status: 'active',
    issuedAt: '2026-11-16T10:00:00Z',
    issuedBy: 'Tunde Bakare',
    printedAt: null,
    printedBy: null,
    asset: null,
    endedAt: null,
    endReason: null,
    verifyUrl: 'https://staff.test/verify/abcdefghijklmnopqrstuvwx',
    changes: [],
    ...over,
  },
});

describe('photos [ID cards]', () => {
  it('shows the photo when there is one, initials otherwise', async () => {
    const { container, rerender } = render(<Avatar name="Ngozi Eze" />);
    expect(await screen.findByText('NE')).toBeInTheDocument();
    expect(container.querySelector('img')).toBeNull();
    // Radix only renders the image once it has loaded; check the address it asks for
    const loads: string[] = [];
    vi.stubGlobal(
      'Image',
      class {
        onload: (() => void) | null = null;
        set src(v: string) {
          loads.push(v);
        }
        addEventListener() {}
        removeEventListener() {}
      },
    );
    rerender(<Avatar name="Ngozi Eze" photo={{ id: 'p1', version: 3 }} />);
    expect(loads.some((u) => u.endsWith('/people/p1/photo?size=s&v=3'))).toBe(true);
    vi.unstubAllGlobals();
  });
});

describe('ID card on the profile [ID cards]', () => {
  it('shows both sides, the return address and the staff number', async () => {
    mockApi(({ path }) => (path === '/people/me/id-card' ? { body: view() } : undefined));
    renderAt(<MyIdCard />);
    expect(
      await screen.findByLabelText('Front of Ngozi Eze’s ID card'),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Back of Ngozi Eze’s ID card')).toBeInTheDocument();
    expect(screen.getByText('STO-0042')).toBeInTheDocument();
    expect(screen.getByText(/Zabham Plaza/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download' })).toBeInTheDocument();
    expect(screen.getByText('Not printed yet')).toBeInTheDocument();
  });

  it('says when it’s out of date and hides the download', async () => {
    mockApi(({ path }) =>
      path === '/people/me/id-card' ? { body: view({ changes: ['photo'] }) } : undefined,
    );
    renderAt(<MyIdCard />);
    expect(
      await screen.findByText(/The photo changed since this card was issued/),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Download' })).not.toBeInTheDocument();
  });

  it('asks HR for a new card', async () => {
    const calls = mockApi(({ path, method }) => {
      if (path === '/people/me/id-card') return { body: view() };
      if (path === '/people/me/id-card/replace' && method === 'POST')
        return { status: 201, body: { ticket: { _id: 't1' } } };
      return undefined;
    });
    renderAt(<MyIdCard />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Lost or damaged?' }));
    await user.selectOptions(screen.getByLabelText('What happened'), 'stolen');
    await user.click(screen.getByRole('button', { name: 'Ask HR' }));
    await waitFor(() =>
      expect(calls.find((c) => c.path === '/people/me/id-card/replace')?.body).toEqual({
        reason: 'stolen',
        details: null,
      }),
    );
  });
});

describe('ID card for HR [ID cards]', () => {
  it('asks to reissue an out-of-date card before printing', async () => {
    const calls = mockApi(({ path, method }) => {
      if (path === '/people/p1/id-card' && method === 'GET')
        return { body: view({ changes: ['job title'] }) };
      if (path === '/people/p1/id-card/reissue')
        return { body: { ...view({ version: 2 }), history: [] } };
      return undefined;
    });
    renderAt(<PersonIdCard personId="p1" canManage />);
    expect(await screen.findByText(/The job title changed/)).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Download PDF' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Mark as printed' }),
    ).not.toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Reissue' }));
    await user.click(screen.getByRole('button', { name: 'Issue new card' }));
    await waitFor(() =>
      expect(calls.some((c) => c.path === '/people/p1/id-card/reissue')).toBe(true),
    );
    expect(await screen.findByText(/Version 2, issued/)).toBeInTheDocument();
  });

  it('only shows actions to people who can manage staff', async () => {
    mockApi(({ path }) => (path === '/people/p1/id-card' ? { body: view() } : undefined));
    renderAt(<PersonIdCard personId="p1" canManage={false} />);
    expect(await screen.findByText(/Version 1, issued/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reissue' })).not.toBeInTheDocument();
  });

  it('downloads an A4 sheet of the cards waiting to be printed', async () => {
    const card = (id: string, name: string, changes: string[] = []) => ({
      staff: { ...view().person, _id: id, name },
      card: { _id: `c-${id}`, version: 1, issuedAt: '2026-11-16T10:00:00Z' },
      changes,
    });
    const calls = mockApi(({ path }) => {
      if (path === '/people/id-cards')
        return {
          body: {
            cards: [
              card('a', 'Ada Okafor'),
              card('b', 'Emeka Nwosu'),
              card('c', 'Kemi Alabi', ['photo']),
            ],
          },
        };
      if (path === '/people/id-cards/sheet.pdf') return { body: {} };
      return undefined;
    });
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    renderAt(<PrintCardsDialog open onOpenChange={() => undefined} />);
    expect(await screen.findByText('Kemi Alabi')).toBeInTheDocument();
    expect(screen.getByText('Reissue first')).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Download sheet (2)' }));
    await waitFor(() => {
      const sheet = calls.find((c) => c.path === '/people/id-cards/sheet.pdf');
      expect(sheet?.url).toContain('ids=a%2Cb');
    });
    expect(
      await screen.findByRole('button', { name: 'Mark 2 cards as printed' }),
    ).toBeInTheDocument();
  });
});

describe('verify page [ID cards]', () => {
  const renderVerify = () =>
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={['/verify/abcdefghijklmnopqrstuvwx']}>
          <Routes>
            <Route path="/verify/:token" element={<VerifyPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

  it('shows who the card belongs to when it’s valid', async () => {
    mockApi(({ path }) =>
      path === '/verify/abcdefghijklmnopqrstuvwx'
        ? {
            body: {
              card: {
                valid: true,
                company: 'StarTech One Nigeria Limited',
                name: 'Ngozi Eze',
                jobTitle: 'Product designer',
                department: 'Design',
                hasPhoto: true,
                photoVersion: 2,
              },
            },
          }
        : undefined,
    );
    renderVerify();
    expect(await screen.findByRole('heading', { name: 'Ngozi Eze' })).toBeInTheDocument();
    expect(screen.getByText('Current staff member')).toBeInTheDocument();
    expect(screen.getByAltText('Photo of Ngozi Eze')).toHaveAttribute(
      'src',
      expect.stringContaining('/verify/abcdefghijklmnopqrstuvwx/photo'),
    );
  });

  it('says an invalid card isn’t valid, without personal details', async () => {
    mockApi(() => ({
      body: { card: { valid: false, company: 'StarTech One Nigeria Limited' } },
    }));
    renderVerify();
    expect(
      await screen.findByRole('heading', { name: 'This card isn’t valid' }),
    ).toBeInTheDocument();
  });

  it('handles an unknown code', async () => {
    mockApi(() => ({ status: 404, body: { message: 'This card wasn’t found' } }));
    renderVerify();
    expect(
      await screen.findByRole('heading', { name: 'We couldn’t find this card' }),
    ).toBeInTheDocument();
  });
});
