/**
 * Sauvegarde puis restauration par l'API admin, sur copie jetable.
 *
 *   1. serveur A (DATA_DIR temporaire) : entrée du joueur par défaut, une commande ;
 *   2. POST /api/admin/worlds/<slug>/backup puis GET /api/admin/backups/<fichier> ;
 *   3. PRAGMA integrity_check = ok sur le fichier téléchargé (lecture seule) ;
 *   4. serveur B sur un autre dossier, le fichier placé comme `world.sqlite` :
 *      /api/health répond et seq/hash égalent ceux de A au moment de la sauvegarde.
 *
 * Usage : pnpm verify:admin:restore   (code 1 au premier échec)
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { ServerConfig } from '../../apps/server/src/config.ts';
import { createGameServer, type GameServer } from '../../apps/server/src/server.ts';

const SLUG = 'jeff';
const adminPassword = process.env['ADMIN_PASSWORD']?.trim() || 'verify-admin-restore-only';
const sourceDir = mkdtempSync(join(tmpdir(), 'ogame-admin-backup-'));
const restoreDir = mkdtempSync(join(tmpdir(), 'ogame-admin-restore-'));

function config(dataDir: string, now?: () => number): ServerConfig {
  return {
    port: 0,
    host: '127.0.0.1',
    dataDir,
    dbPath: join(dataDir, 'world.sqlite'),
    password: 'verify-admin-restore-game',
    timeScale: 1,
    allowedOrigins: ['http://127.0.0.1'],
    secureCookie: false,
    ...(now === undefined ? {} : { now }),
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
}

function check(condition: boolean, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function post(base: string, path: string, body: unknown, cookie = ''): Promise<Response> {
  return fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(cookie === '' ? {} : { Cookie: cookie }) },
    body: JSON.stringify(body),
  });
}

const servers: GameServer[] = [];
let failed = false;
try {
  const source = createGameServer(config(sourceDir));
  servers.push(source);
  const base = `http://127.0.0.1:${await source.listen()}`;
  check((await post(base, '/api/player/enter', { pseudo: SLUG })).status === 200, 'entrée du joueur refusée');
  const login = await post(base, '/api/admin/login', { password: adminPassword });
  check(login.status === 200, `login admin : HTTP ${login.status}`);
  const cookie = (login.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
  const get = async <T>(path: string): Promise<T> => {
    const response = await fetch(`${base}${path}`, { headers: { Cookie: cookie } });
    check(response.status === 200, `${path} : HTTP ${response.status}`);
    return (await response.json()) as T;
  };

  const summary = await get<{ planets: { id: number }[] }>(`/api/admin/worlds/${SLUG}/summary`);
  const planetId = summary.planets[0]?.id;
  check(planetId !== undefined, 'aucune planète joueur');
  const command = await post(
    base,
    `/api/admin/worlds/${SLUG}/command`,
    { command: { type: 'enqueueBuilding', planetId, buildingId: 'metalMine' } },
    cookie,
  );
  check(command.status === 200 && ((await command.json()) as { ok: boolean }).ok, 'commande refusée');

  const backup = await post(base, `/api/admin/worlds/${SLUG}/backup`, {}, cookie);
  check(backup.status === 200, `backup : HTTP ${backup.status}`);
  const file = ((await backup.json()) as { file: string }).file;
  const expected = (await get<{ world: { seq: number; hash: string } }>(`/api/admin/worlds/${SLUG}`)).world;
  const download = await fetch(`${base}/api/admin/backups/${encodeURIComponent(file)}`, {
    headers: { Cookie: cookie },
  });
  check(download.status === 200, `téléchargement : HTTP ${download.status}`);
  const restoredPath = join(restoreDir, 'world.sqlite');
  writeFileSync(restoredPath, Buffer.from(await download.arrayBuffer()));
  await source.close();
  servers.pop();

  const db = new DatabaseSync(restoredPath, { readOnly: true });
  const integrity = db.prepare('PRAGMA integrity_check').get()?.['integrity_check'];
  const row = db.prepare('SELECT seq, hash, updated_at FROM world WHERE id = 1').get() as
    | { seq: number; hash: string; updated_at: number }
    | undefined;
  db.close();
  check(integrity === 'ok', `integrity_check : ${String(integrity)}`);
  check(row !== undefined, 'table world absente');
  check(row.seq === expected.seq && row.hash === expected.hash, 'seq/hash du fichier ≠ monde source');

  // Horloge figée à la sauvegarde : aucun rattrapage ne modifie le hash.
  const restored = createGameServer(config(restoreDir, () => row.updated_at));
  servers.push(restored);
  const restoredBase = `http://127.0.0.1:${await restored.listen()}`;
  const healthResponse = await fetch(`${restoredBase}/api/health`);
  check(healthResponse.status === 200, `/api/health restauré : HTTP ${healthResponse.status}`);
  const health = (await healthResponse.json()) as { seq: number; hash: string };
  check(
    health.seq === expected.seq && health.hash === expected.hash,
    `monde restauré incohérent : ${JSON.stringify({ expected, health })}`,
  );
  process.stdout.write(
    `${JSON.stringify({
      level: 'info',
      event: 'admin_restore.ok',
      file,
      sizeBytes: Number(download.headers.get('content-length')),
      integrity,
      seq: health.seq,
      hash: health.hash,
    })}\n`,
  );
} catch (error) {
  failed = true;
  process.stderr.write(`verify:admin:restore : ${error instanceof Error ? error.message : String(error)}\n`);
} finally {
  for (const server of servers) await server.close().catch(() => undefined);
  for (const dir of [sourceDir, restoreDir]) rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
}
process.exit(failed ? 1 : 0);
