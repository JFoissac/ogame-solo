import { chromium } from '@playwright/test';
import { buildWeb, startStaticServer } from './perf-utils.ts';
import { grantFullUnlocks, injectCombat, newGame } from '../apps/web/e2e/helpers.ts';
import { makeCombatFixture } from '../apps/web/e2e/combatFixture.ts';

const DURATION_MS = Number(process.env['SOAK_DURATION_MS'] ?? 2 * 60 * 60 * 1000);
const CYCLE_MS = Number(process.env['SOAK_CYCLE_MS'] ?? 60_000);
const GROWTH_BUDGET_BYTES = 64 * 1024 * 1024;
const DIST = 'apps/web/dist';

if (process.env['PERF_SKIP_BUILD'] !== '1') buildWeb({ VITE_EXPOSE_GAME: '1' });

const median = (values: number[]): number => {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2
    : (sorted[middle] ?? 0);
};

const server = await startStaticServer(DIST);
const browser = await chromium.launch({
  args: [
    '--js-flags=--expose-gc',
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--ignore-gpu-blocklist',
    '--enable-webgl',
  ],
});
const samples: number[] = [];
const problems: string[] = [];
const warnings: string[] = [];
try {
  const context = await browser.newContext({ baseURL: server.url, viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(`console: ${message.text()}`);
    if (message.type() === 'warning') warnings.push(message.text());
  });
  page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
  page.on('requestfailed', (request) => problems.push(`requête échouée: ${request.url()}`));

  const cdp = await context.newCDPSession(page);
  await cdp.send('Performance.enable');
  await cdp.send('HeapProfiler.enable');
  const heap = async (): Promise<number> => {
    await cdp.send('HeapProfiler.collectGarbage');
    const result = await cdp.send('Performance.getMetrics');
    return result.metrics.find((metric) => metric.name === 'JSHeapUsedSize')?.value ?? 0;
  };

  await newGame(page);
  await grantFullUnlocks(page);
  await injectCombat(page, makeCombatFixture(9_301));
  const routes = ['today', 'empire', 'buildings', 'research', 'fleet', 'reports', 'diplomacy', 'settings', 'moon'];

  let cycles = 0;
  const cycle = async (): Promise<void> => {
    cycles += 1;
    for (const route of routes) {
      await page.evaluate((next) => {
        window.location.hash = `#/${next}`;
      }, route);
      await page.waitForTimeout(200);
    }
    // Toutes les dix minutes, on remonte la carte 3D et la visionneuse de combat.
    if (cycles % 10 === 0) {
      await page.evaluate(() => {
        window.location.hash = '#/galaxy';
      });
      await page.waitForTimeout(500);
      const canvas = page.locator('[data-map-mode="3d"] canvas');
      if ((await canvas.count()) > 0) {
        await canvas.waitFor({ timeout: 15_000 }).catch(() => undefined);
        await page.waitForTimeout(500);
        const list = page.getByRole('button', { name: 'Liste 2D' });
        if ((await list.count()) > 0) {
          await list.click();
          await page.waitForTimeout(200);
          await page.getByRole('button', { name: 'Carte 3D' }).click();
          await page.locator('[data-map-mode="3d"] canvas').waitFor({ timeout: 15_000 }).catch(() => undefined);
          const mode = await page.evaluate(
            () =>
              (window as unknown as { __viewport3d?: { info(): { mode: string } } }).__viewport3d?.info()
                .mode ?? null,
          );
          if (mode !== 'galaxy') problems.push(`3D galaxie non montée (${String(mode)})`);
        }
      }
      await page.evaluate(() => {
        window.location.hash = '#/reports';
      });
      await page.waitForTimeout(300);
      const detail = page.getByRole('button', { name: 'Détail' }).first();
      if ((await detail.count()) > 0) {
        await detail.click();
        await page.waitForTimeout(200);
        const replay = page.getByRole('button', { name: 'Rejouer en 3D' });
        if ((await replay.count()) > 0) {
          await replay.click();
          await page
            .locator('canvas[data-viewport3d="combat"]')
            .waitFor({ timeout: 15_000 })
            .catch(() => undefined);
          await page.waitForTimeout(500);
          const mode = await page.evaluate(
            () =>
              (window as unknown as { __viewport3d?: { info(): { mode: string } } }).__viewport3d?.info()
                .mode ?? null,
          );
          if (mode !== 'combat') problems.push(`3D combat non montée (${String(mode)})`);
          const hide = page.getByRole('button', { name: 'Journal 2D' });
          if ((await hide.count()) > 0) await hide.click();
        }
      }
    }
  };

  const started = Date.now();
  let nextCycle = started;
  let lastPrint = started;
  while (Date.now() - started < DURATION_MS) {
    if (Date.now() >= nextCycle) {
      await cycle();
      nextCycle += CYCLE_MS;
      const bytes = await heap();
      samples.push(bytes);
    } else {
      await page.waitForTimeout(5_000);
    }
    if (Date.now() - lastPrint > 10 * 60_000) {
      lastPrint = Date.now();
      const elapsed = ((Date.now() - started) / 60_000).toFixed(1);
      const last = samples[samples.length - 1] ?? 0;
      console.log(`t=${elapsed} min heap=${(last / 1024 / 1024).toFixed(1)} Mo cycles=${cycles}`);
    }
  }

  const early = samples.slice(0, Math.max(1, Math.floor(samples.length * 0.2)));
  const late = samples.slice(Math.floor(samples.length * 0.8));
  const baseline = median(early);
  const final = median(late);
  const growth = final - baseline;
  const appWarnings = warnings.filter((warning) => !/GL Driver Message|GPU stall|WebGL-/i.test(warning));
  console.log(`\nCycles: ${cycles}, échantillons: ${samples.length}`);
  console.log(`Mémoire médiane début: ${(baseline / 1024 / 1024).toFixed(1)} Mo`);
  console.log(`Mémoire médiane fin: ${(final / 1024 / 1024).toFixed(1)} Mo`);
  console.log(`Croissance: ${(growth / 1024 / 1024).toFixed(1)} Mo (budget ${(GROWTH_BUDGET_BYTES / 1024 / 1024).toFixed(0)} Mo)`);
  console.log(`Problèmes console/réseau: ${problems.length === 0 ? 'aucun' : problems.slice(0, 10).join(' | ')}`);
  console.log(`Warnings applicatifs: ${appWarnings.length === 0 ? 'aucun' : appWarnings.slice(0, 10).join(' | ')}`);
  if (warnings.length > appWarnings.length) console.log(`Warnings pilote GL headless ignorés: ${warnings.length - appWarnings.length}`);

  if (growth > GROWTH_BUDGET_BYTES) {
    console.error(`FAIL: croissance mémoire ${(growth / 1024 / 1024).toFixed(1)} Mo > budget`);
    process.exitCode = 1;
  } else if (problems.length > 0) {
    console.error(`FAIL: ${problems.length} problème(s) console/réseau`);
    process.exitCode = 1;
  } else if (appWarnings.length > 0) {
    console.error(`FAIL: ${appWarnings.length} warning(s) console applicatif`);
    process.exitCode = 1;
  } else {
    console.log('PASS: soak temps réel 2 h sans erreur ni croissance anormale.');
  }
} finally {
  await browser.close();
  await server.close();
}
