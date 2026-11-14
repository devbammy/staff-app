import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'sonner';
import { TooltipProvider } from '@radix-ui/react-tooltip';
import { router } from '@/app/router';
import { initTheme } from '@/lib/theme';
import { ApiError } from '@/lib/api';
import '@/styles/globals.css';

initTheme();

// Installable app (add to home screen) for quick clock-in [Phase 4].
// Production only, so the Vite dev server is never cached.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => undefined);
  });
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: true,
      // Don't retry client errors (403/404/validation); do retry flaky networks
      retry: (count, error) =>
        !(error instanceof ApiError && error.status >= 400 && error.status < 500) &&
        count < 2,
    },
  },
});

// Staging builds say so everywhere, so nobody mistakes them for the real
// thing (set VITE_APP_ENV=staging on the staging Vercel project) [Phase 4]
const STAGING = import.meta.env.VITE_APP_ENV === 'staging';
if (STAGING) document.title = `[Staging] ${document.title}`;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {STAGING ? (
      <div
        role="note"
        className="bg-late py-1 text-center text-xs font-[560] text-white"
      >
        Staging: test data. Emails go to the test inbox.
      </div>
    ) : null}
    <QueryClientProvider client={queryClient}>
      <TooltipProvider delayDuration={300}>
        <RouterProvider router={router} />
        <Toaster
          position="top-center"
          toastOptions={{
            className: 'font-sans',
            style: {
              background: 'var(--surface)',
              color: 'var(--ink)',
              border: '1px solid var(--line)',
              borderRadius: '12px',
            },
          }}
        />
      </TooltipProvider>
    </QueryClientProvider>
  </StrictMode>,
);
