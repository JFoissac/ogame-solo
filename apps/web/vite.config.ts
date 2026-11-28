import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const r = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@ogame/data': r('../../packages/data/src/index.ts'),
      '@ogame/sim': r('../../packages/sim/src/index.ts'),
    },
  },
  server: { port: 5173 },
  build: { sourcemap: false },
});
