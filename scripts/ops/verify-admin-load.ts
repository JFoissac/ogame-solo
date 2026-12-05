/**
 * Charge en lecture sur l'API admin, serveur local jetable.
 *
 *   1. prépare un DATA_DIR temporaire avec 3 mondes joueurs fermés ;
 *   2. démarre le serveur (admin actif), se connecte ;
 *   3. 50 req/s pendant 20 s, 20 connexions, rotation sur 4 routes GET ;
 *   4. compte les `-wal` ouverts avant/après 20 GET /api/admin/worlds ;
 *   5. code 1 si erreurs > 0,5 %, p95 > 500 ms, RSS +200 Mo ou WAL en hausse.
 *
 * Usage : ADMIN_PASSWORD=<mot de passe de test> pnpm verify:admin:load
 */
import { mkdtempSync, readdirSync, readlinkSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ServerConfig } from '../../apps/server/src/config.ts';
import { createGameServer, type GameServer } from '../../apps/server/src/server.ts';

const RATE = 50;
const DURATION_MS = 20_000;
const CONNECTIONS = 20;
const ROUTES = ['/api/admin/health', '/api/admin/worlds', '/api/admin/audit', '/api/admin/worlds/jeff'];
const adminPassword = process.env['ADMIN_PASSWORD']?.trim() || 'verify-admin-load-only';

const dataDir = mkdtempSync(join(tmpdir(), 'ogame-admin-load-'));
const config: ServerConfig = {
  port: 0,
  host: '127.0.0.1',
  dataDir,
  dbPath: join(dataDir, 'world.sqlite'),
  password: 'verify-admin-load-game',
  timeScale: 1,
  allowedOrigins: ['http://127.0.0.1'],
  secureCookie: false,
  admin: {
    enabled: true,
    password: adminPassword,
    apiToken: null,
    production: false,
    appEnv: 'development',
    allowWorldDelete: false,
    allowTimeWarp: false,
    devGrant: false,
    allowAdminCommands: false,
    sessionTtlMs: 3_600_000,
  },
};

function openWalCount(): number {
  let count = 0;
  for (const fd of readdirSync('/proc/self/fd')) {
    try {
      if (readlinkSync(`/proc/self/fd/${fd}`).endsWith('-wal')) count += 1;
    } catch {
      // fd fermé entre readdir et readlink
    }
  }
  return count;
}

const percentile = (sorted: number[], p: number): number =>
  sorted.length === 0 ? 0 : (sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] ?? 0);

async function listen(server: GameServer): Promise<string> {
  return `http://127.0.0.1:${await server.listen()}`;
}

let server: GameServer | null = null;
let failed = false;
try {
  // Mondes sur disque mais fermés : la liste ne doit pas les ouvrir.
  const setup = createGameServer(config);
  const setupBase = await listen(setup);
  for (const pseudo of ['charge-a', 'charge-b', 'charge-c']) {
    const response = await fetch(`${setupBase}/api/player/enter`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pseudo }),
    });
    if (response.status !== 200) throw new Error(`entrée ${pseudo} : HTTP ${response.status}`);
  }
  await setup.close();

  server = createGameServer(config);
  const base = await listen(server);
  const loginResponse = await fetch(`${base}/api/admin/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: adminPassword }),
  });
  if (loginResponse.status !== 200) throw new Error(`login admin : HTTP ${loginResponse.status}`);
  const cookie = (loginResponse.headers.get('set-cookie') ?? '').split(';')[0] ?? '';

  const rssBefore = process.memoryUsage().rss;
  const latencies: number[] = [];
  let errors = 0;
  let sent = 0;
  const startedAt = performance.now();
  const interval = (1000 * CONNECTIONS) / RATE;
  // Le serveur plafonne à 300 req/min par IP ; derrière loopback il lit
  // X-Forwarded-For : chaque connexion simule donc un client distinct.
  await Promise.all(
    Array.from({ length: CONNECTIONS }, async (_, worker) => {
      for (let k = 0; ; k += 1) {
        const due = startedAt + worker * (interval / CONNECTIONS) + k * interval;
        if (due - startedAt >= DURATION_MS) return;
        const wait = due - performance.now();
        if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
        const path = ROUTES[(worker + k) % ROUTES.length] ?? ROUTES[0];
        sent += 1;
        const t0 = performance.now();
        try {
          const response = await fetch(`${base}${path}`, {
            headers: { Cookie: cookie, 'X-Forwarded-For': `10.0.0.${worker + 1}` },
          });
          await response.arrayBuffer();
          if (response.status !== 200) errors += 1;
        } catch {
          errors += 1;
        }
        latencies.push(performance.now() - t0);
      }
    }),
  );
  const elapsedS = (performance.now() - startedAt) / 1000;
  const rssAfter = process.memoryUsage().rss;

  const walBefore = openWalCount();
  for (let i = 0; i < 20; i += 1) {
    const response = await fetch(`${base}/api/admin/worlds`, { headers: { Cookie: cookie } });
    await response.arrayBuffer();
    if (response.status !== 200) errors += 1;
  }
  const walAfter = openWalCount();

  latencies.sort((a, b) => a - b);
  const p95 = percentile(latencies, 95);
  const errorRate = sent === 0 ? 1 : errors / sent;
  const rssDeltaMb = (rssAfter - rssBefore) / 1_048_576;
  const summary = {
    requests: sent,
    reqPerS: Number((sent / elapsedS).toFixed(1)),
    p50Ms: Number(percentile(latencies, 50).toFixed(1)),
    p95Ms: Number(p95.toFixed(1)),
    maxMs: Number((latencies.at(-1) ?? 0).toFixed(1)),
    errors,
    errorPct: Number((errorRate * 100).toFixed(2)),
    rssBeforeMb: Math.round(rssBefore / 1_048_576),
    rssAfterMb: Math.round(rssAfter / 1_048_576),
    walBefore,
    walAfter,
  };
  const problems = [
    errorRate > 0.005 ? 'erreurs > 0,5 %' : null,
    p95 > 500 ? 'p95 > 500 ms' : null,
    rssDeltaMb > 200 ? 'RSS +200 Mo' : null,
    walAfter > walBefore ? 'la liste des mondes ouvre des bases' : null,
  ].filter((item): item is string => item !== null);
  failed = problems.length > 0;
  process.stdout.write(
    `${JSON.stringify({ level: failed ? 'error' : 'info', event: 'admin_load.summary', ...summary, problems })}\n`,
  );
} catch (error) {
  failed = true;
  process.stderr.write(`verify:admin:load : ${error instanceof Error ? error.message : String(error)}\n`);
} finally {
  if (server !== null) await server.close().catch(() => undefined);
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
}
process.exit(failed ? 1 : 0);
