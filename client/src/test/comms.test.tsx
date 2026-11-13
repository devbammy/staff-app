import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NotificationBell } from '@/features/comms/NotificationBell';
import { AnnouncementPage } from '@/features/comms/AnnouncementPages';
import { PoliciesPage } from '@/features/comms/PoliciesPage';
import { FeedbackPage, SurveyPage } from '@/features/comms/EngagementPages';
import { HelpDeskAdminPage } from '@/features/helpdesk/AdminHelpDeskPage';
import { mockApi, renderAt, session } from './utils';

describe('engagement and communication [3.7]', () => {
  it('the bell shows unread notifications and marks them all read', async () => {
    const calls = mockApi(({ path }) => {
      if (path === '/notifications/inbox/unread-count') return { body: { unread: 2 } };
      if (path === '/notifications/inbox')
        return {
          body: {
            unread: 2,
            items: [
              {
                _id: 'n1',
                category: 'approvals',
                title: 'Kemi asked for casual leave',
                link: '/staff/team-approvals',
                readAt: null,
                createdAt: '2030-03-04T09:00:00Z',
              },
              {
                _id: 'n2',
                category: 'pay',
                title: 'Your payslip is ready',
                readAt: null,
                createdAt: '2030-03-03T09:00:00Z',
              },
            ],
          },
        };
      if (path === '/notifications/inbox/read') return { body: { updated: 2 } };
    });
    const user = userEvent.setup();
    renderAt(<NotificationBell />);
    const bell = await screen.findByRole('button', { name: 'Notifications, 2 unread' });
    await user.click(bell);
    expect(await screen.findByText('Kemi asked for casual leave')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Mark all read' }));
    await waitFor(() =>
      expect(calls.find((c) => c.path === '/notifications/inbox/read')?.body).toEqual({
        all: true,
      }),
    );
  });

  it('a recipient confirms an announcement that asks for it', async () => {
    const calls = mockApi(({ path }) => {
      if (path === '/auth/me') return { body: { success: true, ...session() } };
      if (path === '/announcements/a1')
        return {
          body: {
            recipient: true,
            stats: null,
            announcement: {
              _id: 'a1',
              title: 'New kiosk at reception',
              body: 'Use the code at reception.',
              requiresAck: true,
              acknowledgedAt: null,
              status: 'published',
              sender: { name: 'Tunde Bakare' },
              createdAt: '2030-03-04T09:00:00Z',
            },
          },
        };
      if (path === '/announcements/a1/acknowledge') return { body: {} };
    });
    const user = userEvent.setup();
    renderAt(<AnnouncementPage />, {
      path: '/announcements/:id',
      route: '/announcements/a1',
    });
    await user.click(await screen.findByRole('button', { name: 'I’ve read this' }));
    await waitFor(() =>
      expect(calls.some((c) => c.path === '/announcements/a1/acknowledge')).toBe(true),
    );
  });

  it('policies show which need accepting, and accepting is one click', async () => {
    const calls = mockApi(({ path }) => {
      if (path === '/policies')
        return {
          body: {
            policies: [
              {
                _id: 'p1',
                title: 'Rules and regulations 2026',
                url: '/Rules.pdf',
                version: 2,
                versionNote: 'Dress code',
                requiresAck: true,
                publishedAt: '2030-01-01T00:00:00Z',
                acknowledgedAt: null,
                previouslyAcknowledged: true,
              },
              {
                _id: 'p2',
                title: 'HR policy guide',
                url: '/Guide.pdf',
                version: 1,
                requiresAck: true,
                publishedAt: '2030-01-01T00:00:00Z',
                acknowledgedAt: '2030-01-05T00:00:00Z',
                previouslyAcknowledged: false,
              },
            ],
          },
        };
      if (path === '/policies/p1/acknowledge') return { body: {} };
    });
    const user = userEvent.setup();
    renderAt(<PoliciesPage />);
    expect(await screen.findByText('Updated: please accept again')).toBeInTheDocument();
    expect(screen.getByText(/1 policy needs you/)).toBeInTheDocument();
    // Only the outstanding one has the button
    expect(
      screen.getAllByRole('button', { name: 'I’ve read and accept it' }),
    ).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'I’ve read and accept it' }));
    await waitFor(() =>
      expect(calls.some((c) => c.path === '/policies/p1/acknowledge')).toBe(true),
    );
  });

  it('a survey explains anonymity and needs the required answers', async () => {
    const calls = mockApi(({ path }) => {
      if (path === '/engagement/surveys/mine')
        return {
          body: {
            surveys: [
              {
                _id: 's1',
                title: 'November pulse',
                anonymous: true,
                answered: false,
                questions: [
                  {
                    key: 'q1',
                    kind: 'scale',
                    text: 'I have what I need',
                    options: [],
                    required: true,
                  },
                  {
                    key: 'q2',
                    kind: 'text',
                    text: 'Anything else?',
                    options: [],
                    required: false,
                  },
                ],
              },
            ],
          },
        };
      if (path === '/engagement/surveys/s1/respond') return { body: {} };
    });
    const user = userEvent.setup();
    renderAt(<SurveyPage />, { path: '/surveys/:id', route: '/surveys/s1' });
    expect(
      await screen.findByText(
        /We record that you took part, separately from your answers/,
      ),
    ).toBeInTheDocument();
    const send = screen.getByRole('button', { name: 'Send answers' });
    expect(send).toBeDisabled();
    await user.click(
      within(screen.getByRole('radiogroup', { name: 'I have what I need' })).getByRole(
        'radio',
        { name: '4' },
      ),
    );
    await user.click(send);
    await waitFor(() =>
      expect(
        calls.find((c) => c.path === '/engagement/surveys/s1/respond')?.body,
      ).toEqual({
        answers: [{ key: 'q1', value: 4 }],
      }),
    );
  });

  it('anonymous feedback shows the private code once', async () => {
    mockApi(({ path }) => {
      if (path === '/engagement/feedback')
        return { status: 201, body: { code: 'K7Q2XW9A' } };
    });
    const user = userEvent.setup();
    renderAt(<FeedbackPage />);
    await user.type(screen.getByLabelText('Your message'), 'Meetings run late');
    await user.click(screen.getByRole('button', { name: 'Send anonymously' }));
    expect(await screen.findByText('K7Q2XW9A')).toBeInTheDocument();
  });

  it('agents can add an internal note to a ticket', async () => {
    const ticket = {
      _id: 't1',
      title: 'Laptop won’t boot',
      category: 'it',
      priority: 'high',
      status: 'open',
      createdBy: { _id: 'u2', name: 'Musa Ibrahim' },
      assignee: null,
      messages: [
        {
          senderRole: 'staff',
          message: 'Black screen',
          createdAt: '2030-03-04T08:00:00Z',
        },
      ],
      responseDueAt: '2030-03-04T12:00:00Z',
      resolveDueAt: '2030-03-05T08:00:00Z',
      responseBreached: false,
      resolveBreached: false,
      createdAt: '2030-03-04T08:00:00Z',
      updatedAt: '2030-03-04T08:00:00Z',
    };
    const calls = mockApi(({ path, method }) => {
      if (path === '/auth/me')
        return {
          body: {
            success: true,
            ...session({ isAdmin: true, permissions: ['tickets:manage'] }),
          },
        };
      if (path === '/tickets' && method === 'GET')
        return {
          body: {
            tickets: [ticket],
            meta: { page: 1, limit: 20, total: 1, pages: 1 },
            summary: { open: 1, overdue: 0, unassigned: 1, mine: 0 },
          },
        };
      if (path === '/tickets/agents')
        return { body: { agents: [{ _id: 'u1', name: 'Tunde Bakare' }] } };
      if (path === '/tickets/t1' && method === 'GET')
        return { body: { ticket, canManage: true } };
      if (path === '/tickets/t1/messages') return { body: { ticket } };
    });
    const user = userEvent.setup();
    renderAt(<HelpDeskAdminPage />, {
      path: '/admin/manage-tickets',
      route: '/admin/manage-tickets?open=t1',
    });
    await screen.findByText('Black screen');
    await user.click(screen.getByLabelText(/Internal note/));
    await user.type(
      screen.getByPlaceholderText('Only the help desk sees this'),
      'Probably the RAM',
    );
    await user.click(screen.getByRole('button', { name: 'Add note' }));
    await waitFor(() =>
      expect(calls.find((c) => c.path === '/tickets/t1/messages')?.body).toEqual({
        message: 'Probably the RAM',
        internal: true,
      }),
    );
  });
});
