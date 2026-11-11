import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    exclude: ['src/legacy/**', 'node_modules/**'],
    setupFiles: ['src/test/setup.ts'],
    env: { VITE_BACKEND_URL: 'http://api.test/api', TZ: 'Africa/Lagos' },
    css: false,
  },
});
