import { readdirSync, readFileSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import { buildWeb, startStaticServer } from './perf-utils.ts';

const DIST = 'apps/web/dist';
const ENTRY_BUDGET_BYTES = 165_000;
const LOAD_BUDGET_MS = 5_000;

if (process.env['PERF_SKIP_BUILD'] !== '1') buildWeb();

const assets = readdirSync(join(DIST, 'assets'));
const entryName = assets.find((name) => /^index-.*\.js$/.test(name));
if (entryName === undefined) throw new Error('Chunk d’entrée introuvable');
const entryBytes = statSync(join(DIST, 'assets', entryName)).size;
const entryGzip = gzipSync(readFileSync(join(DIST, 'assets', entryName)), { level: 9 }).length;
console.log(`Entrée ${entryName}: ${entryBytes} octets, gzip -9 ${entryGzip} octets (budget ${ENTRY_BUDGET_BYTES})`);

const server = await startStaticServer(DIST);
const browser = await chromium.launch();
try {
  const context = await browser.newContext({ baseURL: server.url });
  const page = await context.newPage();
  const requests: string[] = [];
  const consoleErrors: string[] = [];
  const consoleWarnings: string[] = [];
  page.on('request', (request) => requests.push(request.url()));
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
    if (message.type() === 'warning') consoleWarnings.push(message.text());
  });
  page.on('pageerror', (error) => consoleErrors.push(error.message));
  page.on('requestfailed', (request) => consoleErrors.push(`requête échouée: ${request.url()}`));

  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 150,
    downloadThroughput: 1_600_000 / 8,
    uploadThroughput: 750_000 / 8,
    connectionType: 'cellular4g',
  });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });

  const started = performance.now();
  await page.goto(`${server.url}/`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('heading', { name: 'Dirigez votre empire parmi les étoiles' }).waitFor({
    timeout: 30_000,
  });
  const welcomeMs = performance.now() - started;
  await page.getByRole('button', { name: 'Fonder mon empire' }).click();
  await page.getByRole('heading', { name: 'Tableau de bord' }).waitFor({ timeout: 30_000 });
  const playableMs = performance.now() - started;

  const navigation = await page.evaluate(() => {
    const entry = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    return entry === undefined
      ? null
      : {
          domContentLoaded: entry.domContentLoadedEventEnd,
          load: entry.loadEventEnd,
          transferSize: entry.transferSize,
        };
  });

  const lazy = requests.filter((url) => /GalaxyMap3D|CombatScene|three\.module/.test(url));
  const failed = consoleErrors;
  console.log(`Accueil visible: ${welcomeMs.toFixed(0)} ms`);
  console.log(`Écran jouable: ${playableMs.toFixed(0)} ms (budget ${LOAD_BUDGET_MS} ms)`);
  console.log(`Requêtes initiales: ${requests.length}`);
  if (navigation !== null) {
    console.log(
      `Navigation: DCL ${navigation.domContentLoaded.toFixed(0)} ms, load ${navigation.load.toFixed(0)} ms, transfert ${navigation.transferSize} octets`,
    );
  }
  console.log(`Chunks 3D chargés au démarrage: ${lazy.length === 0 ? 'aucun' : lazy.join(', ')}`);
  console.log(`Erreurs console/réseau: ${failed.length === 0 ? 'aucune' : failed.join(' | ')}`);
  console.log(`Warnings console: ${consoleWarnings.length === 0 ? 'aucun' : consoleWarnings.join(' | ')}`);

  const failures: string[] = [];
  if (playableMs > LOAD_BUDGET_MS) failures.push(`chargement ${playableMs.toFixed(0)} ms > ${LOAD_BUDGET_MS} ms`);
  if (entryGzip > ENTRY_BUDGET_BYTES) failures.push(`entrée gzip ${entryGzip} > ${ENTRY_BUDGET_BYTES}`);
  if (lazy.length > 0) failures.push(`chunks 3D chargés au démarrage: ${lazy.length}`);
  if (failed.length > 0) failures.push(`${failed.length} erreur(s) console`);
  if (consoleWarnings.length > 0) failures.push(`${consoleWarnings.length} warning(s) console`);
  if (failures.length > 0) {
    console.error(`\nFAIL: ${failures.join(' ; ')}`);
    process.exitCode = 1;
  } else {
    console.log('\nPASS: chargement sous 5 s, entrée dans le budget, aucune erreur, 3D paresseuse.');
  }
} finally {
  await browser.close();
  await server.close();
}
