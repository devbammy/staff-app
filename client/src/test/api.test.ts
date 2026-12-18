import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError } from '@/lib/api';

const respond = (body: BodyInit, contentType: string, status = 200) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(body, { status, headers: { 'Content-Type': contentType } })),
  );

describe('api client', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('rejects a web page instead of handing it back as data', async () => {
    // What Vite answers when VITE_BACKEND_URL is unset: index.html with 200
    vi.spyOn(console, 'error').mockImplementation(() => {});
    respond('<!doctype html><div id="root"></div>', 'text/html');
    const error = await api.get('/auth/me').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(0);
  });

  it('still returns JSON and file downloads', async () => {
    respond(JSON.stringify({ success: true, user: { _id: 'u1' } }), 'application/json');
    await expect(api.get('/auth/me')).resolves.toMatchObject({ user: { _id: 'u1' } });

    respond('a,b\n1,2', 'text/csv; charset=utf-8');
    await expect(api.get('/assets/export')).resolves.toBeInstanceOf(Blob);
  });
});
