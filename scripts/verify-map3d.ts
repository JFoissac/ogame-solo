/// <reference lib="dom" />
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium, type Browser, type CDPSession, type Page } from '@playwright/test';

/**
 * Mesure honnête de la carte 3D (phase 7) :
 * - fps échantillonné sur la page réelle (pas une déclaration) ;
 * - draw calls via `renderer.info` exposé par `window.__map3d` ;
 * - option `--soak-minutes N` pour un test de fuite mémoire.
 *
 * Le build mesuré est un build de production avec `VITE_EXPOSE_GAME=1` (le
 * hook `window.__game` sert à débloquer les menus du scénario ; il n'est PAS
 * exposé dans le build déployé, construit sans cette variable).
 */

const PORT = Number(process.env.MAP3D_PORT ?? 4183);
const ORIGIN = `http://127.0.0.1:${PORT}`;
const soakArg = process.argv.indexOf('--soak-minutes');
const SOAK_MINUTES = soakArg === -1 ? 0 : Number(process.argv[soakArg + 1] ?? 0);
const FPS_SECONDS = Number(process.env.MAP3D_FPS_SECONDS ?? 12);

interface Info {
  fps: number;
  calls: number;
  sceneCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  quality: 'high' | 'low';
}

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

async function readInfo(page: Page): Promise<Info | null> {
  return page.evaluate(() => {
    const map = (window as unknown as { __map3d?: { info(): Info } }).__map3d;
    return map === undefined ? null : map.info();
  });
}

async function forceGc(cdp: CDPSession): Promise<void> {
  try {
    await cdp.send('HeapProfiler.collectGarbage');
  } catch {
    /* protocole indisponible : on lit quand même la mémoire */
  }
}

async function heapMb(page: Page): Promise<number | null> {
  return page.evaluate(() => {
    const performanceMemory = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
    return performanceMemory === undefined ? null : performanceMemory.usedJSHeapSize / (1024 * 1024);
  });
}

async function main(): Promise<void> {
  mkdirSync('out', { recursive: true });
  let server: ChildProcess | undefined;
  let browser: Browser | undefined;
  try {
    console.log(`Build de mesure (VITE_EXPOSE_GAME=1)…`);
    const build = spawn('pnpm', ['--filter', '@ogame/web', 'build'], {
      stdio: 'inherit',
      env: { ...process.env, VITE_EXPOSE_GAME: '1' },
    });
    await new Promise<void>((resolve, reject) => {
      build.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`build ${code}`))));
    });
    console.log(`Serveur de prévisualisation sur ${ORIGIN}…`);
    server = spawn('pnpm', ['--filter', '@ogame/web', 'preview', '--host', '127.0.0.1', '--port', String(PORT)], {
      stdio: 'ignore',
    });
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
    await page.goto(ORIGIN, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Fonder mon empire' }).click();
    await page.getByRole('heading', { name: 'Tableau de bord' }).waitFor({ timeout: 30_000 });
    await page.evaluate(async () => {
      const game = (window as unknown as {
        __game?: {
          getView(): {
            world: {
              planets: {
                id: number;
                ownerId: number;
                resources: { metal: number; crystal: number; deuterium: number };
                buildings: Record<string, number>;
                ships: Record<string, number>;
              }[];
              empires: { relations: Record<string, unknown>; research: Record<string, number> }[];
            };
            playerEmpireId: number;
            selectedPlanetId: number;
          };
          command(command: { type: 'selectPlanet'; planetId: number }): Promise<{ ok: boolean }>;
        };
      }).__game;
      if (game === undefined) throw new Error('__game absent : build sans VITE_EXPOSE_GAME');
      const view = game.getView();
      const planet = view.world.planets.find((item) => item.id === view.selectedPlanetId);
      if (planet === undefined) throw new Error('planète absente');
      planet.resources = { metal: 500_000_000, crystal: 500_000_000, deuterium: 500_000_000 };
      planet.buildings.metalStorage = 12;
      planet.buildings.crystalStorage = 12;
      planet.buildings.deuteriumTank = 12;
      planet.buildings.roboticsFactory = 2;
      planet.buildings.shipyard = 2;
      planet.buildings.researchLab = 1;
      planet.ships.lightFighter = 2;
      const empire = view.world.empires[view.playerEmpireId];
      if (empire !== undefined) {
        empire.research.energyTechnology = 1;
        empire.research.combustionDrive = 1;
        empire.research.computerTechnology = 1;
        empire.relations['1'] = {
          state: 'peace',
          score: 10,
          grudge: 0,
          lastChangeAt: 0,
          warsDeclared: 0,
          peaceOffers: 1,
          lastBetrayalAt: null,
          proposal: null,
        };
      }
      await game.command({ type: 'selectPlanet', planetId: planet.id });
    });
    await page.locator('nav').getByRole('button', { name: /^Galaxie/ }).click();
    await page.locator('[data-map-mode="3d"] canvas').waitFor({ timeout: 30_000 });
    await page.waitForFunction(() => {
      const map = (window as unknown as { __map3d?: { info(): Info } }).__map3d;
      return map !== undefined && map.info().fps > 0;
    }, null, { timeout: 30_000 });
    await sleep(3_000);

    const sample = async (seconds: number): Promise<{ fps: number[]; calls: number[]; triangles: number[] }> => {
      const fps: number[] = [];
      const calls: number[] = [];
      const triangles: number[] = [];
      const end = Date.now() + seconds * 1_000;
      while (Date.now() < end) {
        const info = await readInfo(page);
        if (info !== null) {
          if (info.fps > 0) fps.push(info.fps);
          calls.push(info.calls);
          triangles.push(info.triangles);
        }
        await sleep(500);
      }
      return { fps, calls, triangles };
    };

    const median = (values: number[]): number => {
      const sorted = [...values].sort((a, b) => a - b);
      return sorted[Math.floor(sorted.length / 2)] ?? 0;
    };
    const percentiles = (values: number[]): { median: number; p95: number; min: number; max: number } => {
      const sorted = [...values].sort((a, b) => a - b);
      return {
        median: median(values),
        p95: sorted[Math.floor(sorted.length * 0.95)] ?? sorted[sorted.length - 1] ?? 0,
        min: sorted[0] ?? 0,
        max: sorted[sorted.length - 1] ?? 0,
      };
    };

    const setQuality = async (quality: 'high' | 'low'): Promise<void> => {
      await page.evaluate((value) => {
        const map = (window as unknown as { __map3d?: { setQuality(q: 'high' | 'low'): void } }).__map3d;
        map?.setQuality(value);
      }, quality);
      await sleep(1_500);
    };

    const galaxyHigh = await sample(FPS_SECONDS);
    const galaxyHighInfo = await readInfo(page);
    await setQuality('low');
    const galaxyLow = await sample(FPS_SECONDS);
    const galaxyLowInfo = await readInfo(page);
    await setQuality('high');

    // Ouvre le premier système via le panneau (picking accessible).
    await page.locator('.map3d__system').first().click();
    await page.getByRole('heading', { name: /Système \d+/ }).waitFor();
    await sleep(2_000);
    const systemHigh = await sample(FPS_SECONDS);
    const systemHighInfo = await readInfo(page);
    await setQuality('low');
    const systemLow = await sample(FPS_SECONDS);
    const systemLowInfo = await readInfo(page);

    const result = {
      measuredAt: new Date().toISOString(),
      mode: 'chromium headless, SwiftShader (pas de GPU sur le VPS)',
      viewport: '1440x900',
      galaxyHigh: {
        fps: percentiles(galaxyHigh.fps),
        calls: percentiles(galaxyHigh.calls),
        triangles: percentiles(galaxyHigh.triangles),
        sample: galaxyHighInfo,
      },
      galaxyLow: {
        fps: percentiles(galaxyLow.fps),
        calls: percentiles(galaxyLow.calls),
        triangles: percentiles(galaxyLow.triangles),
        sample: galaxyLowInfo,
      },
      systemHigh: {
        fps: percentiles(systemHigh.fps),
        calls: percentiles(systemHigh.calls),
        triangles: percentiles(systemHigh.triangles),
        sample: systemHighInfo,
      },
      systemLow: {
        fps: percentiles(systemLow.fps),
        calls: percentiles(systemLow.calls),
        triangles: percentiles(systemLow.triangles),
        sample: systemLowInfo,
      },
    };
    writeFileSync('out/map3d-perf.json', `${JSON.stringify(result, null, 2)}\n`);
    console.log(JSON.stringify(result, null, 2));

    const maxCalls = Math.max(
      result.galaxyHigh.calls.max,
      result.galaxyLow.calls.max,
      result.systemHigh.calls.max,
      result.systemLow.calls.max,
    );
    if (maxCalls >= 150) throw new Error(`Budget draw calls dépassé : ${maxCalls} ≥ 150`);

    if (SOAK_MINUTES > 0) {
      console.log(`Soak mémoire ${SOAK_MINUTES} min…`);
      const cdp = await context.newCDPSession(page);
      await forceGc(cdp);
      const startInfo = await readInfo(page);
      const startHeap = await heapMb(page);
      const samples: {
        atMinute: number;
        geometries: number;
        textures: number;
        heapMb: number | null;
        calls: number;
      }[] = [];
      const started = Date.now();
      const end = started + SOAK_MINUTES * 60_000;
      let toggle = 0;
      let nextSample = started;
      // Le soak commence toujours dans la vue galaxie.
      await page.locator('.map3d__toolbar').getByRole('button', { name: 'Galaxie', exact: true }).click();
      await page.locator('.map3d__system').first().waitFor();
      while (Date.now() < end) {
        await page.locator('.map3d__system').first().click();
        await page.getByRole('heading', { name: /Système \d+/ }).waitFor();
        await sleep(1_500);
        await page.getByRole('button', { name: '← Galaxie' }).click();
        await sleep(1_500);
        if (toggle % 4 === 0) {
          await page.getByRole('button', { name: 'Liste 2D' }).click();
          await sleep(500);
          await page.getByRole('button', { name: 'Carte 3D' }).click();
          await page.locator('[data-map-mode="3d"] canvas').waitFor();
        }
        toggle += 1;
        if (Date.now() >= nextSample) {
          nextSample = Date.now() + 30_000;
          await forceGc(cdp);
          const info = await readInfo(page);
          const heap = await heapMb(page);
          samples.push({
            atMinute: Number(((Date.now() - started) / 60_000).toFixed(2)),
            geometries: info?.geometries ?? 0,
            textures: info?.textures ?? 0,
            heapMb: heap === null ? null : Number(heap.toFixed(2)),
            calls: info?.calls ?? 0,
          });
          console.log(`  +${samples[samples.length - 1]?.atMinute} min`, samples[samples.length - 1]);
        }
      }
      await forceGc(cdp);
      const endInfo = await readInfo(page);
      const endHeap = await heapMb(page);
      const soak = {
        minutes: SOAK_MINUTES,
        start: { geometries: startInfo?.geometries ?? 0, textures: startInfo?.textures ?? 0, heapMb: startHeap },
        end: { geometries: endInfo?.geometries ?? 0, textures: endInfo?.textures ?? 0, heapMb: endHeap },
        samples,
      };
      writeFileSync('out/map3d-soak.json', `${JSON.stringify(soak, null, 2)}\n`);
      console.log(JSON.stringify(soak, null, 2));
      const geometriesLeak = soak.end.geometries - soak.start.geometries;
      const texturesLeak = soak.end.textures - soak.start.textures;
      if (geometriesLeak > 20 || texturesLeak > 5) {
        throw new Error(`Fuite probable : +${geometriesLeak} géométries, +${texturesLeak} textures`);
      }
      if (soak.start.heapMb !== null && soak.end.heapMb !== null && soak.end.heapMb - soak.start.heapMb > 80) {
        throw new Error(`Heap JS en hausse de ${(soak.end.heapMb - soak.start.heapMb).toFixed(1)} Mo`);
      }
    }
  } finally {
    await browser?.close();
    server?.kill('SIGTERM');
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
