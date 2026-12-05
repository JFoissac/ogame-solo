import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

const r = (p: string) => fileURLToPath(new URL(p, import.meta.url));

const alias = {
  '@ogame/data': r('./packages/data/src/index.ts'),
  '@ogame/sim': r('./packages/sim/src/index.ts'),
};

export default defineConfig({
  resolve: { alias },
  test: {
    projects: [
      {
        resolve: { alias },
        test: {
          name: 'node',
          include: ['packages/*/test/**/*.test.ts', 'apps/server/test/**/*.test.ts', 'apps/mcp/test/**/*.test.ts'],
          environment: 'node',
          // Les gros rattrapages (30/90/365 j) sont sensibles à la charge du
          // VPS : le timeout protège des blocages, il ne mesure pas la perf.
          testTimeout: 90_000,
        },
      },
      {
        resolve: { alias },
        test: {
          name: 'web',
          include: ['apps/web/test/**/*.test.{ts,tsx}'],
          environment: 'jsdom',
          setupFiles: ['apps/web/test/setup.ts'],
          testTimeout: 90_000,
        },
      },
    ],
  },
});
