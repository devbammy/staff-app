import { afterEach, describe, expect, it, vi } from 'vitest';
import { env } from '../config/env.js';

afterEach(() => vi.unstubAllEnvs());

describe('env.runJobs: scheduled jobs are opt-in', () => {
  it('is off for a local dev server by default', () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('RUN_JOBS', '');
    expect(env.runJobs).toBe(false);
  });

  it('is on in production (Render) by default', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('RUN_JOBS', '');
    expect(env.runJobs).toBe(true);
  });

  it('RUN_JOBS overrides either way', () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('RUN_JOBS', 'true');
    expect(env.runJobs).toBe(true);
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('RUN_JOBS', 'false');
    expect(env.runJobs).toBe(false);
  });
});
