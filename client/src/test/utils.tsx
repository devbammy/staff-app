import type { ReactElement } from 'react';
import { render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { vi } from 'vitest';
import type { Session } from '@/lib/types';

type Handler = (req: { method: string; path: string; body: unknown; url: string }) =>
  | {
      status?: number;
      body?: unknown;
    }
  | undefined;

/**
 * Fake the API at the fetch level. Handlers get method + path (without the
 * base URL and query) plus the full url, and return { status, body };
 * unmatched calls → 404.
 * Returns the list of calls for assertions.
 */
export const mockApi = (handler: Handler) => {
  const calls: Array<{ method: string; path: string; body: unknown; url: string }> = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const path = url.replace('http://api.test/api', '').split('?')[0];
      const method = init?.method ?? 'GET';
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body;
      calls.push({ method, path, body, url });
      const res = handler({ method, path, body, url }) ?? {
        status: 404,
        body: { message: 'Not found' },
      };
      return new Response(JSON.stringify(res.body ?? {}), {
        status: res.status ?? 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }),
  );
  return calls;
};

export const session = (overrides: Partial<Session> = {}): Session => ({
  user: {
    _id: 'u1',
    name: 'Chidi Obi',
    email: 'chidi@startech.demo',
    role: 'staff',
    salary: 280000,
  },
  permissions: [],
  isAdmin: false,
  isTeamLead: false,
  mustChangePassword: false,
  ...overrides,
});

/** Render at a route with a fresh query client (no retries). */
export const renderAt = (
  ui: ReactElement,
  { path = '/', route }: { path?: string; route?: string } = {},
) => {
  route ??= path;
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[route]}>
        <Routes>
          <Route path={path} element={ui} />
          <Route path="*" element={<p>Navigated away</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
};
