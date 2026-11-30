/**
 * Vérifie qu'une sauvegarde est restaurable sur une copie isolée.
 *
 *   1. ouvre la sauvegarde en lecture seule et relève seq/hash/gameMs ;
 *   2. la copie dans un répertoire temporaire (jamais la prod, jamais
 *      `world.sqlite` du serveur en cours) ;
 *   3. démarre le vrai serveur sur cette copie, horloge figée à l'instant de
 *      sauvegarde, et compare `/api/world` et `/api/health` ;
 *   4. ferme le serveur et détruit la copie.
 *
 * Usage : pnpm verify:restore -- <chemin-vers-sauvegarde>
 */
import { copyFileSync, existsSync, mkdtempSync, rmSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createGameServer } from '../../apps/server/src/server.ts';

const input = process.argv.slice(2).find((item) => !item.startsWith('--'));
if (input === undefined) {
  process.stderr.write(
    'Usage : pnpm verify:restore -- <sauvegarde.sqlite>\n' +
      'Exemple : pnpm verify:restore -- data/backups/world-20260101-120000-000.sqlite\n',
  );
  process.exit(1);
}

const backup = resolve(input);
const liveDb = resolve(process.env['PROD_DB'] ?? '/opt/apps/ogame-solo/data/world.sqlite');
if (!existsSync(backup)) {
  process.stderr.write(`Sauvegarde absente : ${backup}\n`);
  process.exit(1);
}
if (backup === liveDb || basename(backup) === 'world.sqlite') {
  throw new Error(
    `Refus de tester ${backup} : fournir une sauvegarde, jamais la base de production en écriture.`,
  );
}

const hadWal = existsSync(`${backup}-wal`);
const hadShm = existsSync(`${backup}-shm`);
const source = new DatabaseSync(backup, { readOnly: true });
const integrity = source.prepare('PRAGMA integrity_check').get();
if (integrity?.integrity_check !== 'ok') {
  source.close();
  throw new Error(`Sauvegarde corrompue : ${String(integrity?.integrity_check)}`);
}
const expected = source
  .prepare('SELECT seq, hash, game_ms, updated_at, save_version FROM world WHERE id = 1')
  .get() as
  | { seq: number; hash: string; game_ms: number; updated_at: number; save_version: number }
  | undefined;
const startedRow = source.prepare("SELECT value FROM meta WHERE key = 'started'").get() as
  | { value: string }
  | undefined;
source.close();
if (!hadWal) {
  try {
    unlinkSync(`${backup}-wal`);
  } catch {
    // absent
  }
}
if (!hadShm) {
  try {
    unlinkSync(`${backup}-shm`);
  } catch {
    // absent
  }
}
if (expected === undefined) throw new Error('Table world absente de la sauvegarde.');
const expectedStarted = startedRow?.value === '1';

const workDir = mkdtempSync(join(tmpdir(), 'ogame-restore-'));
const restoredPath = join(workDir, 'world.sqlite');
let server: ReturnType<typeof createGameServer> | null = null;
let result: Record<string, unknown>;
try {
  // Une sauvegarde brute en WAL peut avoir des sidecars non checkpointés :
  // les copier évite de valider un état tronqué.
  for (const suffix of ['-wal', '-shm']) {
    const sidecar = `${backup}${suffix}`;
    if (existsSync(sidecar)) copyFileSync(sidecar, `${restoredPath}${suffix}`);
  }
  copyFileSync(backup, restoredPath);
  server = createGameServer({
    port: 0,
    host: '127.0.0.1',
    dataDir: workDir,
    dbPath: restoredPath,
    password: 'restore-check-only',
    openAccess: true,
    timeScale: 1,
    allowedOrigins: ['http://127.0.0.1'],
    secureCookie: false,
    now: () => expected.updated_at,
  });
  const port = await server.listen();
  const base = `http://127.0.0.1:${port}`;
  const health = (await (await fetch(`${base}/api/health`)).json()) as {
    ok: boolean;
    seq: number;
    hash: string;
    gameMs: number;
  };
  const world = (await (await fetch(`${base}/api/world`)).json()) as {
    started: boolean;
    seq: number;
    hash: string;
    gameMs: number;
    saveVersion: number;
  };
  const matches =
    health.ok === true &&
    health.seq === expected.seq &&
    health.hash === expected.hash &&
    health.gameMs === expected.game_ms &&
    world.started === expectedStarted &&
    world.seq === expected.seq &&
    world.hash === expected.hash &&
    world.gameMs === expected.game_ms &&
    world.saveVersion === expected.save_version;
  result = {
    backup,
    started: world.started,
    seq: world.seq,
    hash: world.hash,
    gameMs: world.gameMs,
    saveVersion: world.saveVersion,
    matches,
  };
  if (!matches) throw new Error(`Monde restauré incohérent : ${JSON.stringify(result)}`);
  process.stdout.write(
    `${JSON.stringify({ level: 'info', event: 'restore.ok', ...result })}\n`,
  );
} finally {
  if (server !== null) await server.close().catch(() => undefined);
  rmSync(workDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
}
