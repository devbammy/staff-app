// Typed access to required environment variables. Read lazily (at call time)
// so tests and scripts can set process.env before first use.

const required = (name: string): string => {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable ${name}`);
  return value;
};

export const env = {
  get jwtSecret(): string {
    return required('JWT_SECRET');
  },
  get mongoUri(): string {
    return required('MONGO_URI');
  },
  get isProduction(): boolean {
    return process.env.NODE_ENV === 'production';
  },
  /** Whether attendance jobs (absences, penalties) may run in this process. */
  get runJobs(): boolean {
    const flag = process.env.RUN_JOBS;
    if (flag === 'true') return true;
    if (flag === 'false') return false;
    return process.env.NODE_ENV === 'production';
  },
  get isTest(): boolean {
    return process.env.NODE_ENV === 'test';
  },
};
