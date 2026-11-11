import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// Libraries change rarely; keeping them in their own chunks means a deploy
// only re-downloads the app code (staff are often on mobile data).
const vendorGroups: Record<string, RegExp> = {
  react: /node_modules[\\/](react|react-dom|scheduler)[\\/]/,
  router: /node_modules[\\/](react-router|react-router-dom|@remix-run)[\\/]/,
  data: /node_modules[\\/](@tanstack)[\\/]/,
  ui: /node_modules[\\/](@radix-ui|cmdk|sonner|lucide-react|@floating-ui)[\\/]/,
  forms: /node_modules[\\/](react-hook-form|@hookform|zod)[\\/]/,
};

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          for (const [name, test] of Object.entries(vendorGroups)) {
            if (test.test(id)) return `vendor-${name}`;
          }
          return undefined;
        },
      },
    },
  },
});
