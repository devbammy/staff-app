import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Conversation } from '@/features/helpdesk/Conversation';
import type { Ticket } from '@/lib/types';

const ticket: Ticket = {
  _id: 't1',
  title: 'Clock-in says I am outside the office',
  category: 'technical',
  status: 'open',
  messages: [
    {
      senderRole: 'staff',
      message: 'It said 1.2 km away.',
      createdAt: '2030-03-04T08:40:00Z',
    },
  ],
  createdAt: '2030-03-04T08:40:00Z',
};

const original = HTMLElement.prototype.scrollIntoView;
afterEach(() => {
  HTMLElement.prototype.scrollIntoView = original;
});

describe('help desk conversation', () => {
  it('opens and closes when scrollIntoView returns a Promise (newer Chrome)', () => {
    // Newer browsers return a Promise; an effect that returned it crashed
    // with "destroy is not a function" when the ticket closed or changed
    HTMLElement.prototype.scrollIntoView = vi.fn(() => Promise.resolve()) as never;
    const errors: unknown[] = [];
    const onError = (e: ErrorEvent) => {
      errors.push(e.error ?? e.message);
      e.preventDefault();
    };
    window.addEventListener('error', onError);
    const consoleError = vi.spyOn(console, 'error').mockImplementation((...a) => {
      errors.push(a.join(' '));
    });
    const { unmount, rerender } = render(
      <Conversation ticket={ticket} viewer="staff" onReply={() => {}} />,
    );
    expect(screen.getByText('It said 1.2 km away.')).toBeInTheDocument();
    rerender(
      <Conversation
        ticket={{
          ...ticket,
          messages: [
            ...ticket.messages,
            {
              senderRole: 'admin',
              message: 'Try again now.',
              createdAt: '2030-03-04T09:00:00Z',
            },
          ],
        }}
        viewer="staff"
        onReply={() => {}}
      />,
    );
    unmount();
    window.removeEventListener('error', onError);
    consoleError.mockRestore();
    expect(
      errors.map(String).filter((e) => /destroy|useEffect must not return/.test(e)),
    ).toEqual([]);
  });
});
