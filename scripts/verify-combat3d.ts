/// <reference lib="dom" />
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium, type Browser, type CDPSession, type Page } from '@playwright/test';
import { catalog, DEFENSE_IDS, RESEARCH_IDS, SHIP_IDS } from '../packages/data/src/index.ts';
import { createCombatJournal, resolveCombat } from '../packages/sim/src/combat.ts';
import { createRng } from '../packages/sim/src/rng.ts';
import { dismissDailyGift } from '../apps/web/e2e/helpers.ts';
import type {
  CombatJournal,
  CombatRecord,
  DefenseCounts,
  ResearchLevels,
  ShipCounts,
} from '../packages/sim/src/types.ts';

/**
 * Mesure honnête du combat 3D (phase 8, GN-10).
 *
 * - génère un combat réel avec `resolveCombat` et son journal ;
 * - l'injecte dans une partie locale de mesure (build `VITE_EXPOSE_GAME=1`) ;
 * - ouvre la visionneuse 3D dans Chromium headless (SwiftShader sur ce VPS) ;
 * - mesure fps, draw calls, triangles et mémoire, sans arrondir vers le haut.
 *
 * Le 60 fps à 500 unités et le 30 fps à 1 000 ne peuvent être prouvés sur un
 * VPS sans GPU. La même commande, lancée sur un desktop avec GPU, tranche :
 *
 *   COMBAT3D_FPS_SECONDS=12 pnpm exec tsx scripts/verify-combat3d.ts
 *   pnpm exec tsx scripts/verify-combat3d.ts --mounts 5
 */

const PORT = Number(process.env.COMBAT3D_PORT ?? 4184);
const ORIGIN = `http://127.0.0.1:${PORT}`;
const FPS_SECONDS = Number(process.env.COMBAT3D_FPS_SECONDS ?? 10);
const mountsArg = process.argv.indexOf('--mounts');
const MOUNTS = mountsArg === -1 ? 3 : Number(process.argv[mountsArg + 1] ?? 3);

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForServer(url: string, timeoutMs = 120_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      /* pas encore prêt */
    }
    await sleep(500);
  }
  throw new Error(`Serveur indisponible : ${url}`);
}

function ships(counts: Partial<Record<string, number>> = {}): ShipCounts {
  const out = {} as ShipCounts;
  for (const id of SHIP_IDS) out[id] = counts[id] ?? 0;
  return out;
}

function defenses(counts: Partial<Record<string, number>> = {}): DefenseCounts {
  const out = {} as DefenseCounts;
  for (const id of DEFENSE_IDS) out[id] = counts[id] ?? 0;
  return out;
}

function research(levels: Partial<ResearchLevels> = {}): ResearchLevels {
  const out = {} as ResearchLevels;
  for (const id of RESEARCH_IDS) out[id] = levels[id] ?? 0;
  return out;
}

function makeFixture(id: number, total: number): { journal: CombatJournal; record: CombatRecord } {
  const attackerCount = Math.floor(total / 2);
  const defenseCount = 64;
  const defenderCount = total - attackerCount - defenseCount;
  const attackerShips = ships({
    lightFighter: Math.floor(attackerCount * 0.8),
    cruiser: Math.floor(attackerCount * 0.12),
    battleship: Math.max(
      0,
      attackerCount - Math.floor(attackerCount * 0.8) - Math.floor(attackerCount * 0.12),
    ),
  });
  const defenderShips = ships({
    lightFighter: Math.floor(defenderCount * 0.78),
    heavyFighter: Math.floor(defenderCount * 0.15),
    battleship: Math.max(
      0,
      defenderCount - Math.floor(defenderCount * 0.78) - Math.floor(defenderCount * 0.15),
    ),
  });
  const defenderDefenses = defenses({ rocketLauncher: 40, lightLaser: 20, gaussCannon: 4 });
  const attackerResearch = research({
    weaponsTechnology: 5,
    shieldingTechnology: 4,
    armourTechnology: 4,
  });
  const defenderResearch = research({
    weaponsTechnology: 4,
    shieldingTechnology: 4,
    armourTechnology: 4,
  });
  const journal = createCombatJournal();
  const result = resolveCombat(
    catalog,
    { ships: attackerShips, research: attackerResearch },
    { ships: defenderShips, defenses: defenderDefenses, research: defenderResearch },
    createRng(Math.floor(id * 7919)),
    { journal },
  );
  const record: CombatRecord = {
    id,
    at: 2_000_000,
    seed: Math.floor(id * 7919),
    attackerId: 0,
    defenderId: 1,
    planetId: 2,
    winner: result.winner,
    rounds: result.rounds,
    attackerShipsBefore: attackerShips,
    defenderShipsBefore: defenderShips,
    defenderDefensesBefore: defenderDefenses,
    attackerResearch,
    defenderResearch,
    attackerShipLosses: result.attackerShipsLost,
    defenderShipLosses: result.defenderShipsLost,
    defenderDefenseLosses: result.defenderDefensesLost,
    debris: result.debris,
    loot: { metal: 0, crystal: 0, deuterium: 0 },
    lootCredited: { metal: 0, crystal: 0, deuterium: 0 },
  };
  return { journal, record };
}

interface CombatState {
  currentRound: number;
  totalRounds: number;
  playing: boolean;
  speed: number;
}

interface Info {
  mode: 'galaxy' | 'system' | 'combat';
  fps: number;
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  combat: CombatState | null;
}

async function readInfo(page: Page): Promise<Info | null> {
  return page.evaluate(() => {
    const viewer = (window as unknown as { __viewport3d?: { info(): Info } }).__viewport3d;
    return viewer === undefined ? null : viewer.info();
  });
}

async function reopenViewer(page: Page, id: number): Promise<void> {
  await page
    .locator('nav')
    .getByRole('button', { name: /^Rapports/ })
    .click();
  await page
    .getByRole('row')
    .filter({ hasText: String(id) })
    .first()
    .getByRole('button', { name: 'Détail' })
    .click();
  await page.getByRole('button', { name: 'Rejouer en 3D' }).click();
  await page.locator('canvas[data-viewport3d="combat"]').waitFor({ timeout: 30_000 });
  await page.waitForFunction(
    () => {
      const viewer = (window as unknown as { __viewport3d?: { info(): Info } }).__viewport3d;
      const info = viewer?.info();
      return info?.mode === 'combat' && (info.combat?.totalRounds ?? 0) > 0;
    },
    null,
    { timeout: 30_000 },
  );
}

async function forceGc(cdp: CDPSession): Promise<void> {
  try {
    await cdp.send('HeapProfiler.collectGarbage');
  } catch {
    /* protocole indisponible */
  }
}

async function heapMb(page: Page): Promise<number | null> {
  return page.evaluate(() => {
    const memory = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
    return memory === undefined ? null : memory.usedJSHeapSize / (1024 * 1024);
  });
}

function percentiles(values: number[]): { median: number; p95: number; min: number; max: number } {
  const sorted = [...values].sort((a, b) => a - b);
  return {
    median: sorted[Math.floor(sorted.length / 2)] ?? 0,
    p95: sorted[Math.floor(sorted.length * 0.95)] ?? sorted[sorted.length - 1] ?? 0,
    min: sorted[0] ?? 0,
    max: sorted[sorted.length - 1] ?? 0,
  };
}

async function sample(
  page: Page,
  seconds: number,
): Promise<{
  fps: { median: number; p95: number; min: number; max: number };
  drawCalls: number;
  triangles: number;
  round: number;
  rounds: number;
}> {
  const fps: number[] = [];
  let drawCalls = 0;
  let triangles = 0;
  let round = 0;
  let rounds = 0;
  let seen = false;
  const end = Date.now() + seconds * 1_000;
  while (Date.now() < end) {
    const info = await readInfo(page);
    if (info !== null) {
      seen = true;
      if (info.mode !== 'combat') throw new Error(`scène inattendue : ${info.mode}`);
      if (info.fps > 0) fps.push(info.fps);
      drawCalls = Math.max(drawCalls, info.drawCalls);
      triangles = Math.max(triangles, info.triangles);
      round = info.combat?.currentRound ?? round;
      rounds = info.combat?.totalRounds ?? rounds;
    }
    await sleep(400);
  }
  if (!seen) throw new Error('__viewport3d absent : la 3D unifiée n’a pas monté');
  if (fps.length === 0) throw new Error('aucune mesure fps : la 3D ne rend pas');
  return { fps: percentiles(fps), drawCalls, triangles, round, rounds };
}

async function createGame(page: Page): Promise<void> {
  await page.goto(ORIGIN, { waitUntil: 'networkidle' });
  const fonder = page.getByRole('button', { name: 'Fonder mon empire' });
  if ((await fonder.count()) > 0) await fonder.click();
  await page.getByRole('heading', { name: 'Tableau de bord' }).waitFor({ timeout: 30_000 });
  await page.waitForTimeout(150);
  await dismissDailyGift(page);
}

async function main(): Promise<void> {
  mkdirSync('out', { recursive: true });
  let server: ChildProcess | undefined;
  let browser: Browser | undefined;
  try {
    console.log('Build de mesure (VITE_EXPOSE_GAME=1)…');
    const build = spawn('pnpm', ['--filter', '@ogame/web', 'build'], {
      stdio: 'inherit',
      env: { ...process.env, VITE_EXPOSE_GAME: '1' },
    });
    await new Promise<void>((resolve, reject) => {
      build.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`build ${code}`))));
    });
    console.log(`Serveur de prévisualisation sur ${ORIGIN}…`);
    server = spawn(
      'pnpm',
      [
        '--filter',
        '@ogame/web',
        'preview',
        '--host',
        '127.0.0.1',
        '--port',
        String(PORT),
        '--bypass-lock',
      ],
      { stdio: 'ignore', detached: true },
    );
    await waitForServer(ORIGIN);

    browser = await chromium.launch({
      headless: true,
      args: [
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--ignore-gpu-blocklist',
        '--enable-webgl',
      ],
    });
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    await page.addInitScript(() => {
      localStorage.setItem('hs-tutorial-skip', '1');
    });
    await createGame(page);

    const fixtures = [makeFixture(9_500, 500), makeFixture(9_1000, 1_000)];
    const payload = fixtures.map((fixture) => ({
      journal: fixture.journal,
      record: {
        ...fixture.record,
        attackerId: 0,
      },
    }));
    await page.evaluate(async (data) => {
      const game = (
        window as unknown as {
          __game?: {
            getView(): { world: { combats: unknown[]; combatJournals: unknown[] } };
            advanceBy(ms: number): Promise<void>;
          };
        }
      ).__game;
      if (game === undefined) throw new Error('__game absent : build sans VITE_EXPOSE_GAME');
      const view = game.getView();
      for (const fixture of data) {
        view.world.combats.push(fixture.record);
        view.world.combatJournals.push({
          combatId: fixture.record.id,
          at: fixture.record.at,
          journal: fixture.journal,
        });
      }
      await game.advanceBy(0);
    }, payload);

    const results: Record<string, unknown> = {};

    for (const [index, fixture] of fixtures.entries()) {
      const id = fixture.record.id;
      await createGame(page);
      await reopenViewer(page, id);
      await sleep(2_500);
      const measured = await sample(page, FPS_SECONDS);
      results[String([500, 1_000][index])] = measured;
      console.log(
        `${[500, 1_000][index]} unités : rounds ${measured.round}/${measured.rounds}, ` +
          `fps médian ${measured.fps.median}, ${measured.drawCalls} draw calls max, ` +
          `${measured.triangles} triangles max`,
      );
    }

    // Plusieurs montages successifs : détecte une fuite de géométries/textures.
    const cdp = await context.newCDPSession(page);
    await forceGc(cdp);
    const mountStart = {
      info: await readInfo(page),
      heapMb: await heapMb(page),
    };
    const mountSamples: {
      mount: number;
      geometries: number;
      textures: number;
      heapMb: number | null;
    }[] = [];
    const lastId = fixtures[fixtures.length - 1]?.record.id ?? 0;
    for (let mount = 1; mount <= MOUNTS; mount += 1) {
      // Remontage complet : quitter la visionneuse puis rouvrir le même combat.
      await page
        .locator('nav')
        .getByRole('button', { name: /Tableau de bord/ })
        .click();
      await reopenViewer(page, lastId);
      await page.locator('canvas[data-viewport3d="combat"]').waitFor({ timeout: 30_000 });
      await sleep(1_200);
      await forceGc(cdp);
      const info = await readInfo(page);
      mountSamples.push({
        mount,
        geometries: info?.geometries ?? 0,
        textures: info?.textures ?? 0,
        heapMb: await heapMb(page),
      });
    }
    const mountEnd = { info: await readInfo(page), heapMb: await heapMb(page) };

    const maxCalls = Math.max(
      ...Object.values(results).map((value) => (value as { drawCalls: number }).drawCalls),
    );
    if (maxCalls >= 150) throw new Error(`Budget draw calls dépassé : ${maxCalls} ≥ 150`);

    const result = {
      measuredAt: new Date().toISOString(),
      mode: 'Chromium headless, SwiftShader (VPS partagé sans GPU)',
      viewport: '1440x900',
      command: `COMBAT3D_FPS_SECONDS=${FPS_SECONDS} pnpm exec tsx scripts/verify-combat3d.ts --mounts ${MOUNTS}`,
      desktopMethod:
        'Relancer la même commande avec un Chromium headless ou headed sur une machine à GPU ; le script mesure les mêmes deux combats.',
      results,
      mounts: {
        start: {
          geometries: mountStart.info?.geometries ?? 0,
          textures: mountStart.info?.textures ?? 0,
          heapMb: mountStart.heapMb === null ? null : Number(mountStart.heapMb.toFixed(2)),
        },
        samples: mountSamples,
        end: {
          geometries: mountEnd.info?.geometries ?? 0,
          textures: mountEnd.info?.textures ?? 0,
          heapMb: mountEnd.heapMb === null ? null : Number(mountEnd.heapMb.toFixed(2)),
        },
      },
    };
    writeFileSync('out/combat3d-perf.json', `${JSON.stringify(result, null, 2)}\n`);
    console.log(JSON.stringify(result, null, 2));

    const geometryLeak = (mountEnd.info?.geometries ?? 0) - (mountStart.info?.geometries ?? 0);
    const textureLeak = (mountEnd.info?.textures ?? 0) - (mountStart.info?.textures ?? 0);
    if (geometryLeak > 20 || textureLeak > 5) {
      throw new Error(`Fuite probable : +${geometryLeak} géométries, +${textureLeak} textures`);
    }
  } finally {
    await browser?.close();
    if (server?.pid !== undefined) {
      try {
        process.kill(-server.pid, 'SIGTERM');
      } catch {
        server.kill('SIGTERM');
      }
    }
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
