import { defineConfig } from '@playwright/test';

// Ports configurables : la production locale occupe 8787, donc le serveur de
// test écoute par défaut sur 8790. VITE_PROXY_TARGET est transmis au client
// Vite pour que /api et /ws atteignent ce serveur de test.
const serverPort = process.env.E2E_SERVER_PORT ?? '8790';
const webPort = process.env.E2E_WEB_PORT ?? '5174';
const webOrigin = `http://127.0.0.1:${webPort}`;

export default defineConfig({
  testDir: 'apps/web/e2e',
  testMatch: ['server.spec.ts', 'players.spec.ts'],
  timeout: 90_000,
  use: {
    baseURL: webOrigin,
    viewport: { width: 1440, height: 900 },
  },
  webServer: [
    {
      command: 'pnpm --filter @ogame/server dev',
      url: `http://127.0.0.1:${serverPort}/api/health`,
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        GAME_PASSWORD: 'test-password',
        PORT: serverPort,
        // Dossier neuf à chaque run : le test peut prouver l'écran de nouvelle
        // partie au lieu d'hériter d'un monde déjà fondé.
        DATA_DIR: `out/e2e-server-${Date.now()}`,
        DEFAULT_PLAYER_PSEUDO: 'jeff',
        GAME_TIME_SCALE: '1',
        PUBLIC_ORIGIN: webOrigin,
      },
    },
    {
      command: `pnpm --filter @ogame/web dev --host 127.0.0.1 --port ${webPort} --bypass-lock`,
      url: webOrigin,
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        VITE_GAME_MODE: 'server',
        VITE_PROXY_TARGET: `http://127.0.0.1:${serverPort}`,
      },
    },
  ],
});
