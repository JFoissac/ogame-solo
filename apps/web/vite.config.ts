import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const r = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const apiTarget = process.env.VITE_PROXY_TARGET ?? 'http://127.0.0.1:8787';
const wsTarget = apiTarget.replace(/^http/, 'ws');

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@ogame/data': r('../../packages/data/src/index.ts'),
      '@ogame/sim': r('../../packages/sim/src/index.ts'),
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': apiTarget,
      '/ws': { target: wsTarget, ws: true },
    },
  },
  build: {
    sourcemap: false,
    rollupOptions: { input: { main: r('index.html'), admin: r('admin.html') } },
  },
});
