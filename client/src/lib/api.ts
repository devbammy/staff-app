/**
 * Thin fetch client for the StarTech API. Uses the httpOnly session cookie
 * (credentials: 'include'); no tokens are stored in the browser. Throws
 * ApiError on non-2xx so TanStack Query treats failures as errors.
 */
const BASE_URL = (import.meta.env.VITE_BACKEND_URL ?? '').replace(/\/$/, '');

if (!BASE_URL && import.meta.env.DEV) {
  console.warn('VITE_BACKEND_URL is not set. API calls will fail.');
}

/** A full API address, for <img src> and links the browser loads itself. */
export const apiUrl = (path: string) => `${BASE_URL}${path}`;

/**
 * A person's photo. `v` makes each new photo a new address, so the browser
 * can keep each one cached for good. s = 128px, m = 320px, l = 800px.
 */
export const photoUrl = (id: string, version: number, size: 's' | 'm' | 'l' = 's') =>
  apiUrl(`/people/${id}/photo?size=${size}&v=${version}`);

export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly fields?: Array<{ field: string; message: string }>;

  constructor(
    message: string,
    status: number,
    code?: string,
    fields?: Array<{ field: string; message: string }>,
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

/** Fired on 401 (outside auth endpoints) so the app can return to sign-in. */
export const SESSION_EXPIRED_EVENT = 'startech:session-expired';
/** Fired when the server requires a password change first. */
export const PASSWORD_CHANGE_EVENT = 'startech:password-change-required';
/** An admin page needs two-step sign-in turned on first [Phase 4]. */
export const TWO_FACTOR_SETUP_EVENT = 'startech:two-factor-setup-required';

type Query = Record<string, string | number | boolean | null | undefined>;

const withQuery = (path: string, query?: Query) => {
  if (!query) return path;
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v !== undefined && v !== null && v !== '') params.set(k, String(v));
  }
  const qs = params.toString();
  return qs ? `${path}?${qs}` : path;
};

async function request<T>(
  method: string,
  path: string,
  { body, query, signal }: { body?: unknown; query?: Query; signal?: AbortSignal } = {},
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${BASE_URL}${withQuery(path, query)}`, {
      method,
      credentials: 'include',
      signal,
      headers:
        body instanceof FormData ? undefined : { 'Content-Type': 'application/json' },
      body:
        body === undefined
          ? undefined
          : body instanceof FormData
            ? body
            : JSON.stringify(body),
    });
  } catch (error) {
    if ((error as Error).name === 'AbortError') throw error;
    throw new ApiError("Can't reach the server. Check your connection and try again.", 0);
  }

  const contentType = res.headers.get('content-type') ?? '';
  // The API never answers with a web page. One means the address is wrong
  // (VITE_BACKEND_URL unset, so Vite serves index.html with 200) or a proxy
  // page got in the way. Fail here, or every caller gets a Blob as "data".
  if (contentType.includes('text/html')) {
    if (import.meta.env.DEV) {
      console.error(
        `Got a web page instead of the API from ${res.url}. Set VITE_BACKEND_URL in client/.env (see client/.env.example) and restart Vite.`,
      );
    }
    throw new ApiError("Can't reach the server. Check your connection and try again.", 0);
  }
  const isJson = contentType.includes('application/json');
  const data = isJson ? await res.json().catch(() => ({})) : undefined;

  if (!res.ok) {
    const message =
      (data as { message?: string } | undefined)?.message ||
      (res.status >= 500
        ? 'Something went wrong on our side. Try again.'
        : 'Request failed');
    const code = (data as { code?: string } | undefined)?.code;
    if (res.status === 401 && !path.startsWith('/auth/')) {
      window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
    }
    if (code === 'PASSWORD_CHANGE_REQUIRED') {
      window.dispatchEvent(new Event(PASSWORD_CHANGE_EVENT));
    }
    if (code === 'TWO_FACTOR_SETUP_REQUIRED') {
      window.dispatchEvent(new Event(TWO_FACTOR_SETUP_EVENT));
    }
    throw new ApiError(
      message,
      res.status,
      code,
      (data as { errors?: Array<{ field: string; message: string }> } | undefined)
        ?.errors,
    );
  }

  return (data ?? (await res.blob())) as T;
}

export const api = {
  get: <T>(path: string, query?: Query, signal?: AbortSignal) =>
    request<T>('GET', path, { query, signal }),
  post: <T>(path: string, body?: unknown) => request<T>('POST', path, { body }),
  put: <T>(path: string, body?: unknown) => request<T>('PUT', path, { body }),
  patch: <T>(path: string, body?: unknown) => request<T>('PATCH', path, { body }),
  delete: <T>(path: string) => request<T>('DELETE', path),
  /** For file downloads (e.g. Excel export). */
  blob: async (path: string, query?: Query): Promise<Blob> => {
    const res = await fetch(`${BASE_URL}${withQuery(path, query)}`, {
      credentials: 'include',
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new ApiError(
        (data as { message?: string }).message || 'Download failed',
        res.status,
      );
    }
    return res.blob();
  },
};
