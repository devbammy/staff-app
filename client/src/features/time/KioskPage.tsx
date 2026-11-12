import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Brand } from '@/components/shell/Brand';

/**
 * Reception kiosk screen [3.2]. Opened once on the tablet with the link HR
 * got when adding the kiosk (#token=…); the token is kept on this device.
 * Shows a QR code that changes every 30 seconds. Scanning it opens the app
 * on the person's phone, which offers "Clock in at reception".
 */
const STORAGE_KEY = 'startech:kiosk-token';
const BASE_URL = (import.meta.env.VITE_BACKEND_URL ?? '').replace(/\/$/, '');

const readToken = (): string | null => {
  const fromHash = new URLSearchParams(window.location.hash.slice(1)).get('token');
  try {
    if (fromHash) {
      localStorage.setItem(STORAGE_KEY, fromHash);
      // Keep the token out of the address bar and history
      window.history.replaceState(null, '', window.location.pathname);
      return fromHash;
    }
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return fromHash;
  }
};

interface CodeResponse {
  name: string;
  code: string;
  expiresAt: string;
  stepSeconds: number;
}

export const KioskPage = () => {
  const [token] = useState(readToken);
  const [state, setState] = useState<
    | { kind: 'loading' }
    | { kind: 'error'; message: string }
    | { kind: 'ready'; name: string; svg: string; expiresAt: number; step: number }
  >({ kind: 'loading' });
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    document.title = 'Clock in at reception';
    if (!token) {
      setState({
        kind: 'error',
        message: 'This screen isn’t set up. Open the kiosk link from HR on this device.',
      });
      return;
    }
    let timer: number;
    let cancelled = false;
    const load = async () => {
      try {
        const res = await fetch(`${BASE_URL}/kiosk/code`, {
          headers: { 'X-Kiosk-Token': token },
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) {
          setState({
            kind: 'error',
            message: body.message ?? 'This kiosk can’t show a code right now.',
          });
          if (res.status !== 401) timer = window.setTimeout(load, 15_000);
          return;
        }
        const data = body as CodeResponse;
        const url = `${window.location.origin}/staff?kiosk=${encodeURIComponent(data.code)}`;
        const svg = await QRCode.toString(url, {
          type: 'svg',
          margin: 1,
          errorCorrectionLevel: 'M',
        });
        if (cancelled) return;
        const expiresAt = new Date(data.expiresAt).getTime();
        setState({
          kind: 'ready',
          name: data.name,
          svg,
          expiresAt,
          step: data.stepSeconds,
        });
        timer = window.setTimeout(load, Math.max(1_000, expiresAt - Date.now() + 300));
      } catch {
        setState({ kind: 'error', message: 'Can’t reach the server. Retrying…' });
        timer = window.setTimeout(load, 10_000);
      }
    };
    void load();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [token]);

  // Countdown, and keep the screen awake where the browser allows it
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1_000);
    let lock: { release: () => Promise<void> } | undefined;
    const nav = navigator as Navigator & {
      wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> };
    };
    nav.wakeLock
      ?.request('screen')
      .then((l) => (lock = l))
      .catch(() => {});
    return () => {
      window.clearInterval(id);
      void lock?.release().catch(() => {});
    };
  }, []);

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-8 bg-paper p-6 text-center">
      <Brand />
      {state.kind === 'loading' ? (
        <p className="text-muted">Loading the code…</p>
      ) : state.kind === 'error' ? (
        <p role="alert" className="max-w-md text-lg">
          {state.message}
        </p>
      ) : (
        <>
          <div className="flex flex-col gap-1">
            <h1 className="text-3xl font-bold">Scan to clock in</h1>
            <p className="text-muted">{state.name}</p>
          </div>
          <div
            className="size-[min(70vw,24rem)] rounded-sheet bg-white p-4 shadow-float [&_svg]:size-full"
            role="img"
            aria-label="Clock-in QR code"
            // QR markup is generated locally from our own URL
            dangerouslySetInnerHTML={{ __html: state.svg }}
          />
          <div className="flex w-[min(70vw,24rem)] flex-col gap-2">
            <div className="h-1.5 overflow-hidden rounded-full bg-line" aria-hidden>
              <div
                className="h-full bg-adire transition-[width] duration-1000 ease-linear"
                style={{
                  width: `${Math.max(0, Math.min(100, ((state.expiresAt - now) / (state.step * 1000)) * 100))}%`,
                }}
              />
            </div>
            <p className="text-muted">
              Open your phone camera and point it at the code. It changes every{' '}
              {state.step} seconds.
            </p>
          </div>
        </>
      )}
    </main>
  );
};
