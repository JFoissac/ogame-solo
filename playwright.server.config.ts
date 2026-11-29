import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'apps/web/e2e',
  testMatch: 'server.spec.ts',
  timeout: 90_000,
  use: {
    baseURL: 'http://127.0.0.1:5174',
    viewport: { width: 1440, height: 900 },
  },
  webServer: [
    {
      command: 'pnpm --filter @ogame/server dev',
      url: 'http://127.0.0.1:8787/api/health',
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        GAME_PASSWORD: 'test-password',
        PORT: '8787',
        // Dossier neuf à chaque run : le test peut prouver l'écran de nouvelle
        // partie au lieu d'hériter d'un monde déjà fondé.
        DATA_DIR: `out/e2e-server-${Date.now()}`,
        GAME_TIME_SCALE: '1',
      },
    },
    {
      command: 'pnpm --filter @ogame/web dev --host 127.0.0.1 --port 5174 --bypass-lock',
      url: 'http://127.0.0.1:5174',
      reuseExistingServer: false,
      timeout: 60_000,
      env: { VITE_GAME_MODE: 'server' },
    },
  ],
});
