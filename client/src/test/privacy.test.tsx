import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { YourData } from '@/features/people/YourData';
import { mockApi, renderAt } from './utils';

describe('your data [Phase 4]', () => {
  it('sends a request to HR and lists answers', async () => {
    const calls = mockApi(({ path, method }) => {
      if (path === '/privacy/me/requests' && method === 'GET')
        return {
          body: {
            requests: [
              {
                _id: 'r1',
                type: 'access',
                status: 'done',
                dueAt: '2026-12-01T00:00:00Z',
                createdAt: '2026-11-01T09:00:00Z',
                response: 'Sent to your work email',
              },
            ],
          },
        };
      if (path === '/privacy/me/requests' && method === 'POST')
        return { status: 201, body: { request: {} } };
      return undefined;
    });
    renderAt(<YourData />);
    expect(await screen.findByText('HR: Sent to your work email')).toBeInTheDocument();
    const user = userEvent.setup();
    await user.selectOptions(screen.getByLabelText('Ask HR for'), 'deletion');
    await user.type(screen.getByLabelText('Your request'), 'Remove my old home address');
    await user.click(screen.getByRole('button', { name: 'Send to HR' }));
    // Cleared once sent
    await expect
      .poll(() => (screen.getByLabelText('Your request') as HTMLTextAreaElement).value)
      .toBe('');
    expect(
      calls.find((c) => c.method === 'POST' && c.path === '/privacy/me/requests')?.body,
    ).toEqual({ type: 'deletion', details: 'Remove my old home address' });
  });
});
