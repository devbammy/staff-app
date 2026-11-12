import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    setupFiles: ['tests/setup.ts'],
    // One in-memory mongod per test file; files run in separate workers
    testTimeout: 30000,
    // Each file starts its own in-memory replica set; too many at once makes
    // startup flaky on smaller machines and CI runners
    maxWorkers: 4,
    minWorkers: 1,
    hookTimeout: 120000,
    env: {
      NODE_ENV: 'test',
      JWT_SECRET: 'test-secret',
      ADMIN_EMAIL: 'admin@test.local',
      ADMIN_PASSWORD: 'admin-pass',
      // 32 bytes, base64 (test-only key)
      FIELD_ENCRYPTION_KEY: 'MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=',
    },
  },
});
